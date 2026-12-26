import AppKit
import Darwin
import CryptoKit
import ImageIO

// An in-memory integrity check for one request from the approved editor.
// This isn't an identity credential or a third file on the pasteboard.
enum PairApproval {
    static func digest(_ token:String,_ w:Int,_ h:Int,_ custom:Bool,_ marked:Bool,_ moved:Bool,
                       _ image:String,_ text:String)->String{
        let flags=[custom,marked,moved].map{$0 ? "1":"0"}.joined()
        var hash=SHA256()
        hash.update(data:Data("ante-pair-v1\n\(token)\n\(w)x\(h)\n\(flags)\n".utf8))
        hash.update(data:Data(image.utf8))
        hash.update(data:Data(("\n"+text).utf8))
        return hash.finalize().map{String(format:"%02x",$0)}.joined()
    }
    static func read(_ message:[String:Any],token:String) throws -> (Data,String) {
        guard let approval=message["approval"] as? [String:Any],
              let width=approval["width"] as? Int,let height=approval["height"] as? Int,
              let expected=approval["digest"] as? String,expected.utf8.count==64,
              let custom=message["custom"] as? Bool,let marked=message["marked"] as? Bool,
              let moved=message["movedLabel"] as? Bool,let image=message["image"] as? String,
              let text=try? Still.text(message["text"]),let png=try? Still.png(image),
              expected==digest(token,width,height,custom,marked,moved,image,text),
              let src=CGImageSourceCreateWithData(png as CFData,nil),
              CGImageSourceGetCount(src)==1,CGImageSourceGetStatus(src) == .statusComplete,
              let decoded=CGImageSourceCreateImageAtIndex(src,0,[kCGImageSourceShouldCacheImmediately:true] as CFDictionary),
              CGImageSourceGetStatusAtIndex(src,0) == .statusComplete,
              decoded.width==width,decoded.height==height else{throw TransferError.pairChanged}
        return (png,text)
    }
}

// Keep a small locked receipt beside the attachment directory. Only the two
// documents are ever offered to a receiver. A crash closes the lock. Legacy
// folders without a receipt are never candidates for cleanup.
final class TransferLease {
    static let root=FileManager.default.temporaryDirectory.appendingPathComponent("Ante-Transfers-v1",isDirectory:true)
    static let grace:TimeInterval=60
    static let dragGrace:TimeInterval=600
    private static let single=["Kodo.png"]
    private static let both=["Kodo-edited.png","instructions.txt"]
    private struct Identity:Codable,Equatable {
        let device:dev_t
        let inode:ino_t
        let birth:Int
        init(_ s:stat){device=s.st_dev;inode=s.st_ino;birth=s.st_birthtimespec.tv_sec}
    }
    private struct Part:Codable,Equatable {
        let name:String
        let id:Identity
        let size:off_t
        let seconds:Int
        let nanos:Int
        let changed:Int
        let changedNanos:Int
        init(_ name:String,_ s:stat){
            self.name=name;id=Identity(s);size=s.st_size
            seconds=s.st_mtimespec.tv_sec;nanos=s.st_mtimespec.tv_nsec
            changed=s.st_ctimespec.tv_sec;changedNanos=s.st_ctimespec.tv_nsec
        }
    }
    private struct Receipt:Codable,Equatable {
        let version:Int
        let uuid:String
        let owner:uid_t
        let root,folder,record:Identity
        let parts:[Part]
    }
    // Record the empty inodes and planned byte digests before the first
    // sensitive write. This brief journal contains no image or prompt.
    private struct Pending:Codable {
        let marker:Identity
        let empty:Receipt
        let digests:[Data]
    }
    private enum Problem:Error {case unknown}
    private let rootURL:URL
    private let lock:FileHandle
    private let receipt:Receipt
    private var removed=false
    let urls:[URL]
    private static func encoded(_ receipt:some Encodable) throws -> Data {
        let encoder=JSONEncoder()
        encoder.outputFormatting=[.sortedKeys]
        return try encoder.encode(receipt)
    }

    private static func safe(_ s:stat,directory:Bool)->Bool {
        let fileType=directory ? mode_t(S_IFDIR):mode_t(S_IFREG)
        return s.st_uid==geteuid() && s.st_mode & S_IFMT==fileType &&
            s.st_mode & 0o7777==(directory ? 0o700:0o600) && (directory || s.st_nlink==1)
    }
    private static func attrs(_ fd:Int32,_ name:String,directory:Bool=false) throws -> stat {
        var s=stat()
        guard fstatat(fd,name,&s,AT_SYMLINK_NOFOLLOW)==0,safe(s,directory:directory) else{throw Problem.unknown}
        return s
    }
    private static func info(_ fd:Int32,directory:Bool=false) throws -> stat {
        var s=stat()
        guard fstat(fd,&s)==0,safe(s,directory:directory) else{throw Problem.unknown}
        return s
    }
    private static func folder(_ root:Int32,_ name:String,create:Bool=false) throws -> FileHandle {
        if create && mkdirat(root,name,0o700) != 0 && errno != EEXIST {throw Problem.unknown}
        let fd=openat(root,name,O_RDONLY|O_NOFOLLOW|O_DIRECTORY|O_CLOEXEC)
        guard fd>=0 else{throw Problem.unknown}
        let handle=FileHandle(fileDescriptor:fd,closeOnDealloc:true)
        _=try info(fd,directory:true)
        return handle
    }
    private static func names(_ fd:Int32,limit:Int) throws -> [String] {
        let independent=openat(fd,".",O_RDONLY|O_DIRECTORY|O_CLOEXEC)
        guard independent>=0 else{throw Problem.unknown}
        guard let stream=fdopendir(independent) else{close(independent);throw Problem.unknown}
        defer{closedir(stream)}
        var result=[String]()
        while true{
            errno=0
            guard let entry=readdir(stream) else{
                if errno != 0 {throw Problem.unknown}
                return result
            }
            let name=withUnsafePointer(to:&entry.pointee.d_name){
                $0.withMemoryRebound(to:CChar.self,capacity:Int(entry.pointee.d_namlen)+1){String(validatingUTF8:$0)}
            }
            guard let name else{throw Problem.unknown}
            if name=="." || name==".." {continue}
            guard result.count<limit else{throw Problem.unknown}
            result.append(name)
        }
    }
    private static func opened(_ fd:Int32,_ name:String,create:Bool) throws -> FileHandle {
        let flags=O_NOFOLLOW|O_CLOEXEC|O_NONBLOCK|(create ? O_CREAT|O_EXCL|O_RDWR:O_RDONLY)
        let file=openat(fd,name,flags,0o600)
        guard file>=0 else{throw Problem.unknown}
        let handle=FileHandle(fileDescriptor:file,closeOnDealloc:true)
        _=try info(file)
        return handle
    }
    private static func read(_ handle:FileHandle,limit:Int) throws -> Data {
        let size=try info(handle.fileDescriptor).st_size
        guard size>0 && size<=limit else{throw Problem.unknown}
        try handle.seek(toOffset:0)
        guard let bytes=try handle.read(upToCount:Int(size)+1),bytes.count==size else{throw Problem.unknown}
        return bytes
    }
    init(_ image:Data,text:String?,in root:URL) throws {
        guard root.isFileURL else{throw Problem.unknown}
        let parent=try Self.folder(AT_FDCWD,root.path,create:true)
        defer{try? parent.close()}
        let fd=parent.fileDescriptor,tag=UUID().uuidString,side=tag+".lease"
        let record=try Self.opened(fd,side,create:true)
        guard flock(record.fileDescriptor,LOCK_EX|LOCK_NB)==0 else{throw Problem.unknown}
        let payload=[image]+(text.map{[Data($0.utf8)]} ?? [])
        let names=text==nil ? Self.single:Self.both
        var created=[String:Identity]()
        var newDirectory:Identity?
        do {
            guard mkdirat(fd,tag,0o700)==0 else{throw Problem.unknown}
            let directory=try Self.folder(fd,tag)
            defer{try? directory.close()}
            let d=directory.fileDescriptor
            let identity=Identity(try Self.info(d,directory:true))
            newDirectory=identity
            var files=[FileHandle](),parts=[Part]()
            defer{for file in files {try? file.close()}}
            for name in names{
                let file=try Self.opened(d,name,create:true)
                files.append(file)
                let part=Part(name,try Self.info(file.fileDescriptor))
                created[name]=part.id
                parts.append(part)
            }
            let start=Receipt(version:1,uuid:tag,owner:geteuid(),root:Identity(try Self.info(fd,directory:true)),
                              folder:identity,record:Identity(try Self.info(record.fileDescriptor)),parts:parts)
            let journal=try Self.opened(fd,tag+".pending",create:true)
            let marker=Identity(try Self.info(journal.fileDescriptor))
            defer{
                if let attr=try? Self.attrs(fd,tag+".pending"),Identity(attr)==marker{_=unlinkat(fd,tag+".pending",0)}
                try? journal.close()
            }
            let planned=Pending(marker:marker,empty:start,digests:payload.map{Data(SHA256.hash(data:$0))})
            try journal.write(contentsOf:Self.encoded(planned))
            try journal.synchronize()
            for (i,file) in files.enumerated(){
                let bytes=payload[i],name=names[i]
                try file.write(contentsOf:bytes)
                #if KODO_TEST
                if ProcessInfo.processInfo.environment["ANTE_BREAK_AFTER_WRITE"]==name{_exit(27)}
                #endif
                guard try Self.read(file,limit:bytes.count)==bytes else{throw Problem.unknown}
                parts[i]=Part(name,try Self.info(file.fileDescriptor))
            }
            let saved=Receipt(version:1,uuid:tag,owner:geteuid(),root:start.root,
                              folder:identity,record:start.record,parts:parts)
            try record.write(contentsOf:Self.encoded(saved))
            guard try Self.validated(fd,tag,record)==saved else{throw Problem.unknown}
            rootURL=root;lock=record;receipt=saved
            urls=names.map{root.appendingPathComponent(tag,isDirectory:true).appendingPathComponent($0)}
        }catch{
            if let id=newDirectory,let dir=try? Self.folder(fd,tag),
               let current=try? Self.info(dir.fileDescriptor,directory:true),Identity(current)==id {
                defer{try? dir.close()}
                for (name,owned) in created {
                    if let item=try? Self.attrs(dir.fileDescriptor,name),Identity(item)==owned {
                        _=unlinkat(dir.fileDescriptor,name,0)
                    }
                }
                _=unlinkat(fd,tag,AT_REMOVEDIR)
            }
            if let a=try? Self.attrs(fd,side),let b=try? Self.info(record.fileDescriptor),Identity(a)==Identity(b){
                _=unlinkat(fd,side,0)
            }
            throw error
        }
    }
    private static func validated(_ fd:Int32,_ tag:String,_ file:FileHandle,interrupted:Part?=nil) throws -> Receipt {
        let r:Receipt
        var digests=[Data]()
        if let interrupted {
            let marker=try opened(fd,interrupted.name,create:false)
            defer{try? marker.close()}
            let data=try read(marker,limit:4096)
            let plan=try JSONDecoder().decode(Pending.self,from:data)
            guard Part(interrupted.name,try info(marker.fileDescriptor))==interrupted,plan.marker==interrupted.id,
                  data==(try encoded(plan)),plan.empty.parts.count==plan.digests.count else{throw Problem.unknown}
            r=plan.empty;digests=plan.digests
        }else{
            let data=try read(file,limit:4096)
            r=try JSONDecoder().decode(Receipt.self,from:data)
            guard data==(try encoded(r)) else{throw Problem.unknown}
        }
        let files=r.parts.map{$0.name}
        guard UUID(uuidString:tag)?.uuidString==tag,r.uuid==tag,r.version==1,r.owner==geteuid(),
              files==single || files==both,r.root==Identity(try info(fd,directory:true)),
              r.record==Identity(try info(file.fileDescriptor)),r.record==Identity(try attrs(fd,tag+".lease")),
              r.folder==Identity(try attrs(fd,tag,directory:true)) else{throw Problem.unknown}
        let directory=try folder(fd,tag)
        defer{try? directory.close()}
        let d=directory.fileDescriptor
        guard r.folder==Identity(try info(d,directory:true)),try names(d,limit:2).sorted()==files.sorted() else{throw Problem.unknown}
        var observed=[Part]()
        for (i,part) in r.parts.enumerated() {
            let actual=Part(part.name,try attrs(d,part.name))
            if interrupted != nil && actual.size>0{
                let item=try opened(d,part.name,create:false)
                defer{try? item.close()}
                guard part.size==0,actual.id==part.id,try Part(part.name,info(item.fileDescriptor))==actual,
                      Data(SHA256.hash(data:try read(item,limit:96_000_000)))==digests[i] else{throw Problem.unknown}
            }else{
                guard (interrupted==nil ? part.size>0:part.size==0),part==actual else{throw Problem.unknown}
            }
            observed.append(actual)
        }
        guard interrupted != nil else{return r}
        let saved=Receipt(version:1,uuid:tag,owner:r.owner,root:r.root,folder:r.folder,record:r.record,parts:observed)
        if try info(file.fileDescriptor).st_size>0{
            guard try encoded(saved).starts(with:read(file,limit:4096)) else{throw Problem.unknown}
        }
        return saved
    }
    private static func erase(_ fd:Int32,_ saved:Receipt,_ record:FileHandle,interrupted:Part?=nil) throws {
        let tag=saved.uuid
        guard try validated(fd,tag,record,interrupted:interrupted)==saved else{throw Problem.unknown}
        let directory=try folder(fd,tag)
        defer{try? directory.close()}
        let d=directory.fileDescriptor
        guard saved.folder==Identity(try info(d,directory:true)) else{throw Problem.unknown}
        for part in saved.parts {
            guard try Part(part.name,attrs(d,part.name))==part,unlinkat(d,part.name,0)==0 else{throw Problem.unknown}
        }
        guard saved.folder==Identity(try attrs(fd,tag,directory:true)),unlinkat(fd,tag,AT_REMOVEDIR)==0,
              saved.record==Identity(try attrs(fd,tag+".lease")),unlinkat(fd,tag+".lease",0)==0 else{throw Problem.unknown}
        if let interrupted,try Part(interrupted.name,attrs(fd,interrupted.name))==interrupted{
            _=unlinkat(fd,interrupted.name,0)
        }
    }
    func remove(){
        guard !removed else{return}
        removed=true
        defer{try? lock.close()}
        if let root=try? Self.folder(AT_FDCWD,rootURL.path){
            defer{try? root.close()}
            try? Self.erase(root.fileDescriptor,receipt,lock)
        }
    }
    @discardableResult static func recover(in root:URL,now:Date=Date())->Int{
        guard root.isFileURL,let parent=try? folder(AT_FDCWD,root.path) else{return 0}
        defer{try? parent.close()}
        let fd=parent.fileDescriptor
        guard let all=try? names(fd,limit:2048) else{return 0}
        var removed=0
        let entries=Set(all)
        for name in all where name.hasSuffix(".lease"){
            let tag=String(name.dropLast(6))
            guard UUID(uuidString:tag)?.uuidString==tag,let s=try? attrs(fd,name),s.st_size<=4096,
                  let file=try? opened(fd,name,create:false) else{continue}
            defer{try? file.close()}
            guard flock(file.fileDescriptor,LOCK_EX|LOCK_NB)==0,
                  let stamp=try? info(file.fileDescriptor),Identity(stamp)==Identity(s),
                  now.timeIntervalSince1970-Double(stamp.st_mtimespec.tv_sec+1)>=dragGrace else{continue}
            do {
                let marker=tag+".pending"
                let interrupted=entries.contains(marker) ? Part(marker,try attrs(fd,marker)):nil
                let saved=try validated(fd,tag,file,interrupted:interrupted)
                let recent=([interrupted].compactMap{$0}+saved.parts).contains{
                    now.timeIntervalSince1970-Double(max($0.seconds,$0.changed)+1)<dragGrace
                }
                if recent{continue}
                try erase(fd,saved,file,interrupted:interrupted)
                removed+=1
            }catch{continue}
        }
        return removed
    }
}

// Give file receivers a distinct item for each attachment. Advertising text or
// raw pixels alongside a pair lets a composer select just one representation.
@MainActor final class AttachmentFiles {
    private let lease:TransferLease
    var urls:[URL] {lease.urls}
    private(set) var items=[NSPasteboardItem]()
    private var expiry:Timer?
    private var removed=false
    #if KODO_TEST
    private var scheduledLifetime:TimeInterval?
    func advanceTestClock(to elapsed:TimeInterval){
        if let due=scheduledLifetime,elapsed>=due {expiry?.fire()}
    }
    #endif

    init(_ edited:Data,instructions:String?=nil,root:URL=TransferLease.root) throws {
        lease=try TransferLease(edited,text:instructions,in:root)
        do {
            for url in urls {
                let item=NSPasteboardItem()
                guard item.setString(url.absoluteString,forType:.fileURL) else{throw TransferError.invalid}
                // The individual thumbnail drag still supports raw PNG consumers.
                if instructions == nil && !item.setData(edited,forType:.png){throw TransferError.invalid}
                items.append(item)
            }
            NotificationCenter.default.addObserver(self,selector:#selector(terminating(_:)),
                name:NSApplication.willTerminateNotification,object:nil)
        } catch {
            remove()
            throw error
        }
    }
    func finish(accepted:Bool,lifetime:TimeInterval=TransferLease.dragGrace){
        // Let an asynchronous receiver finish opening the files.
        items.removeAll()
        guard accepted else {remove();return}
        guard !removed,expiry==nil else{return}
        #if KODO_TEST
        scheduledLifetime=lifetime
        #endif
        expiry=Timer.scheduledTimer(withTimeInterval:lifetime,repeats:false){ [self] _ in
            MainActor.assumeIsolated {remove()}
        }
    }
    @objc private func terminating(_ note:Notification){remove()}
    func remove(){
        guard !removed else{return}
        removed=true
        expiry?.invalidate();expiry=nil
        NotificationCenter.default.removeObserver(self)
        lease.remove()
    }
}

@MainActor final class PasteTile:NSImageView,NSDraggingSource {
    weak var capsule:PasteCapsule?
    var part=PasteCapsule.Part.image
    override func hitTest(_ point:NSPoint)->NSView?{
        super.hitTest(point) == nil ? nil : self
    }
    private var start:NSPoint?
    private var transfer:AttachmentFiles?
    override var mouseDownCanMoveWindow:Bool {false}
    override func acceptsFirstMouse(for event:NSEvent?)->Bool {true}
    override func resetCursorRects(){addCursorRect(bounds,cursor:.openHand)}
    override func mouseDown(with event:NSEvent){start=event.locationInWindow}
    override func mouseUp(with event:NSEvent){
        defer {start=nil}
        if start != nil && bounds.contains(convert(event.locationInWindow,from:nil)){
            capsule?.publish(part)
        }
    }
    override func mouseDragged(with event:NSEvent){
        guard let point=start,transfer==nil else{return}
        let p=event.locationInWindow
        guard hypot(p.x-point.x,p.y-point.y)>3 else{return}
        start=nil
        var items=[NSDraggingItem]()
        if part == .text {
            guard let text=capsule?.prepareTextDrag(),let image=image else{return}
            let item=NSDraggingItem(pasteboardWriter:text)
            item.setDraggingFrame(bounds,contents:image)
            items.append(item)
        } else {
            guard let drag=capsule?.prepareDrag(both:part == .both) else{return}
            transfer=drag
            let origin=convert(p,from:nil)
            for (index,writer) in drag.items.enumerated(){
                let item=NSDraggingItem(pasteboardWriter:writer)
                let frame=NSRect(x:origin.x-22+CGFloat(index)*14,y:origin.y-18,width:36,height:36)
                let preview=part == .both ? NSWorkspace.shared.icon(forFile:drag.urls[index].path) : image
                item.setDraggingFrame(part == .both ? frame : bounds,contents:preview)
                items.append(item)
            }
        }
        beginDraggingSession(with:items,event:event,source:self)
    }
    func draggingSession(_ session:NSDraggingSession,sourceOperationMaskFor context:NSDraggingContext)->NSDragOperation{
        context == .outsideApplication ? .copy : []
    }
    func draggingSession(_ session:NSDraggingSession,endedAt screenPoint:NSPoint,operation:NSDragOperation){
        transfer?.finish(accepted:operation.contains(.copy))
        transfer=nil
    }
}
