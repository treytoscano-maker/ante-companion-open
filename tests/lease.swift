import Foundation
import Darwin

@main struct TransferCheck {
    static let fm=FileManager.default
    static let pixels=Data([137,80,78,71,13,10,26,10,0,1,2,3]),caption="Fictional instructions"
    static func test(_ value: @autoclosure () throws -> Bool,_ name:String) throws {
        guard try value() else{print("FAIL",name);throw CocoaError(.fileReadCorruptFile)}
        print("PASS",name)
    }
    static func main() throws {
        let args=CommandLine.arguments
        let folder=URL(fileURLWithPath:args[1],isDirectory:true)
        guard args.count>1,folder.lastPathComponent.hasPrefix("LeaseTest-") else{throw CocoaError(.fileNoSuchFile)}
        if args.count>2 {
            if args[2]=="write" {
                let one=ProcessInfo.processInfo.environment["ANTE_BREAK_AFTER_WRITE"]=="Kodo.png"
                _=try TransferLease(pixels,text:one ? nil:caption,in:folder)
                _exit(1)
            }
            // Drop the process with live locks. Do not perform any teardown.
            let a=try TransferLease(pixels,text:caption,in:folder),b=try TransferLease(pixels,text:nil,in:folder)
            withExtendedLifetime((a,b)){_exit(0)}
        }
        try fm.createDirectory(at:folder,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let later=Date(timeIntervalSinceNow:3600)
        let list={try fm.contentsOfDirectory(atPath:folder.path).sorted()}
        let child={ (s:String) in folder.appendingPathComponent(s) }
        let age={TransferLease.recover(in:folder,now:later)}
        let active=try TransferLease(pixels,text:caption,in:folder)
        try test(active.urls.count==2 && age()==0 && (try Data(contentsOf:active.urls[0]))==pixels,"locked pair survives an hour")
        try test(try String(contentsOf:active.urls[1],encoding:.utf8)==caption,"unmodified UTF-8")
        try test(try fm.contentsOfDirectory(atPath:active.urls[0].deletingLastPathComponent().path).sorted()==["Kodo-edited.png","instructions.txt"],"receipt kept outside the pair")
        active.remove()
        try test(try list().isEmpty,"explicit dismissal")
        let failed=try? TransferLease(Data(),text:caption,in:folder)
        try test(failed==nil && (try list()).isEmpty,"early write failure cleaned")
        let failed2=try? TransferLease(pixels,text:"",in:folder)
        try test(failed2==nil && (try list()).isEmpty,"late write failure cleaned")
        let process=Process()
        process.executableURL=URL(fileURLWithPath:args[0]).standardizedFileURL
        process.arguments=[args[1],"crash"]
        try process.run();process.waitUntilExit()
        try test(process.terminationStatus==0 && (try list()).count==4,"abrupt process stop leaves two identifiable transfers")
        try test(TransferLease.recover(in:folder,now:Date().addingTimeInterval(590))==0 && (try list()).count==4,"recent crash files retained")
        try test(TransferLease.recover(in:folder,now:Date().addingTimeInterval(608))==2 && (try list()).isEmpty,"expired unlocked pair and drag reclaimed once")
        func interrupt(_ name:String) throws {
            let p=Process()
            p.executableURL=URL(fileURLWithPath:args[0]).standardizedFileURL
            p.arguments=[args[1],"write"]
            p.environment=ProcessInfo.processInfo.environment.merging(["ANTE_BREAK_AFTER_WRITE":name]){_,value in value}
            try p.run();p.waitUntilExit()
            try test(p.terminationStatus==27,"interrupted after "+name)
        }
        for name in ["Kodo-edited.png","instructions.txt","Kodo.png"]{
            try interrupt(name)
            let before=try list()
            try test(!before.isEmpty && TransferLease.recover(in:folder)==0 && (try list())==before,"keep recent interrupted stage")
            guard age()==1,try list().isEmpty else{print("FAIL interrupted stage left after",name);exit(1)}
            print("PASS expired interrupted stage after",name)
        }
        let unrelated=child("foreign.txt")
        try pixels.write(to:unrelated)
        for reason in ["edit","truncate","replace","link","empty-part","journal","receipt","extra"]{
            let before=Set(try list())
            try interrupt("Kodo-edited.png")
            let added=Set(try list()).subtracting(before)
            guard let tag=added.first(where:{UUID(uuidString:$0) != nil}),added.count==3 else{throw TransferError.invalid}
            let root=child(tag),image=root.appendingPathComponent("Kodo-edited.png")
            switch reason{
            case "edit":
                var data=pixels;data[0]=0;try data.write(to:image)
            case "truncate":try pixels.prefix(5).write(to:image)
            case "replace":
                try fm.moveItem(at:image,to:child("original-stage"))
                try pixels.write(to:image)
                try fm.setAttributes([.posixPermissions:0o600],ofItemAtPath:image.path)
            case "link":try fm.linkItem(at:image,to:child("alias-stage"))
            case "empty-part":try Data("later".utf8).write(to:root.appendingPathComponent("instructions.txt"))
            case "journal":try Data("{}".utf8).write(to:child(tag+".pending"))
            case "receipt":try Data("wrong".utf8).write(to:child(tag+".lease"))
            default:try pixels.write(to:root.appendingPathComponent("extra.png"))
            }
            let inventory=try list(),imageBytes=try Data(contentsOf:image)
            let children=try fm.contentsOfDirectory(atPath:root.path).sorted()
            try test(age()==0 && (try list())==inventory && (try Data(contentsOf:image))==imageBytes &&
                (try fm.contentsOfDirectory(atPath:root.path).sorted())==children,"refuse interrupted "+reason)
        }
        let reserved=try list().count-1
        let bogus=child("Kodo-"+UUID().uuidString)
        try fm.createDirectory(at:bogus,withIntermediateDirectories:false)
        try pixels.write(to:bogus.appendingPathComponent("Kodo-edited.png"))
        let foreign=child(UUID().uuidString+".lease")
        try Data("invalid".utf8).write(to:foreign)
        try test(age()==0 && (try list()).count==3+reserved,"legacy and malformed files intact")
        for name in ["symlink","hardlink","nested","extra","replace","edit","perms","moved","manifest","stale-name","bad-owner","hard-record","link-record","empty","link-folder","rewritten"] {
            var transfer:TransferLease?=try TransferLease(pixels,text:caption,in:folder)
            let urls=transfer!.urls,parent=urls[0].deletingLastPathComponent()
            let side=child(parent.lastPathComponent+".lease")
            let output=urls[0]
            switch name {
            case "symlink":try fm.removeItem(at:output);try fm.createSymbolicLink(at:output,withDestinationURL:unrelated)
            case "hardlink":try fm.linkItem(at:output,to:child("second-link"))
            case "nested":try fm.createDirectory(at:parent.appendingPathComponent("nested"),withIntermediateDirectories:false)
            case "extra":try pixels.write(to:parent.appendingPathComponent("extra.png"))
            case "replace":try fm.moveItem(at:output,to:child("old-png"));try pixels.write(to:output)
            case "edit":try pixels.write(to:urls[1])
            case "perms":try fm.setAttributes([.posixPermissions:0o644],ofItemAtPath:urls[1].path)
            case "moved":try fm.moveItem(at:parent,to:child("moved"))
            case "manifest":try Data("{}".utf8).write(to:side)
            case "stale-name":try fm.moveItem(at:side,to:child(UUID().uuidString+".lease"))
            case "bad-owner":
                var r=try JSONSerialization.jsonObject(with:Data(contentsOf:side)) as! [String:Any]
                r["owner"]=UInt(geteuid())+1
                try JSONSerialization.data(withJSONObject:r).write(to:side)
            case "hard-record":try fm.linkItem(at:side,to:child("alias"))
            case "link-record":
                let moved=child("moved-receipt")
                try fm.moveItem(at:side,to:moved);try fm.createSymbolicLink(at:side,withDestinationURL:moved)
            case "empty":try Data().write(to:urls[1])
            case "link-folder":
                let moved=child("relocated")
                try fm.moveItem(at:parent,to:moved);try fm.createSymbolicLink(at:parent,withDestinationURL:moved)
            case "rewritten":try Data(repeating:21,count:pixels.count).write(to:output)
            default:throw CocoaError(.fileReadCorruptFile)
            }
            let inventory={try fm.subpathsOfDirectory(atPath:folder.path).sorted()}
            let before=try inventory()
            transfer?.remove();transfer=nil
            let reclaimed=age()
            try test(reclaimed==0 && (try inventory())==before && (try Data(contentsOf:unrelated))==pixels,"refuse "+name)
        }
        let dir=child("other")
        try fm.createDirectory(at:dir,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let other=try TransferLease(pixels,text:caption,in:dir)
        let saved=child("moved-root")
        try fm.moveItem(at:dir,to:saved)
        try fm.createSymbolicLink(at:dir,withDestinationURL:saved)
        let attempted=try? TransferLease(pixels,text:caption,in:dir)
        other.remove()
        try test(attempted==nil && TransferLease.recover(in:dir,now:later)==0 && (try fm.contentsOfDirectory(atPath:saved.path)).count==2,"ignore linked root")
        try test(age()==0 && (try Data(contentsOf:unrelated))==pixels,"idempotent recovery leaves unknowns intact")
    }
}
