import Cocoa
import WebKit
import UniformTypeIdentifiers
import ImageIO

enum TransferError: Error { case invalid, canceled, busy, instructionsTooLong, pairChanged }
enum Still {
    static let maxBytes = 24_000_000
    static func validate(_ data: Data, limit: Int = maxBytes) throws -> (CGImageSource, String) {
        guard data.count <= limit,
              let src = CGImageSourceCreateWithData(data as CFData, nil),
              let type = CGImageSourceGetType(src) as String?,
              let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString:Any],
              let w = props[kCGImagePropertyPixelWidth] as? Int,
              let h = props[kCGImagePropertyPixelHeight] as? Int,
              (1...6000).contains(w), (1...6000).contains(h), w*h <= 16_000_000 else {throw TransferError.invalid}
        return (src,type)
    }
    static func url(_ data: Data) throws -> String {
        let (src,uti) = try validate(data, limit: 70_000_000)
        if uti == UTType.tiff.identifier {
            guard let image = CGImageSourceCreateImageAtIndex(src, 0, nil),
                  let png = NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:]) else {throw TransferError.invalid}
            return try url(png)
        }
        guard data.count <= maxBytes, [UTType.png.identifier,UTType.jpeg.identifier,UTType.webP.identifier].contains(uti),
              let mime=UTType(uti)?.preferredMIMEType else {throw TransferError.invalid}
        return "data:"+mime+";base64,"+data.base64EncodedString()
    }
    static func read(_ file: URL) throws -> String {
        try url(fileData(file))
    }
    static func fileData(_ file: URL) throws -> Data {
        guard file.isFileURL else {throw TransferError.invalid}
        let props=try file.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey,.isSymbolicLinkKey])
        guard props.isRegularFile==true, props.isSymbolicLink != true, let size=props.fileSize,
              (1...maxBytes).contains(size) else {throw TransferError.invalid}
        return try Data(contentsOf:file,options:.mappedIfSafe)
    }
    static func pasted(_ board:NSPasteboard) throws -> String {
        guard board.pasteboardItems?.count==1 else {throw TransferError.invalid}
        for type in [NSPasteboard.PasteboardType.png,.init("public.jpeg"),.init("org.webmproject.webp"),.tiff] {
            if let data=board.data(forType:type) {return try url(data)}
        }
        throw TransferError.invalid
    }
    static func png(_ value:String) throws -> Data {
        let prefix="data:image/png;base64,"
        guard value.hasPrefix(prefix), value.utf8.count<=128_000_000,
              let data=Data(base64Encoded:String(value.dropFirst(prefix.count))),
              try validate(data,limit:96_000_000).1==UTType.png.identifier else {throw TransferError.invalid}
        return data
    }
    static func text(_ value:Any?) throws -> String {
        guard let str=value as? String, str.utf16.count<=24000,
              !str.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {throw TransferError.invalid}
        return str
    }
    // Check the complete attachment before presenting a bubble. Never drop
    // project guidance or clip the user's wording to make it fit.
    static func preparedText(_ prompt:String,_ guidance:String) throws -> String {
        guard prompt.utf16.count+guidance.utf16.count<=24000 else{throw TransferError.instructionsTooLong}
        return try text(prompt+guidance)
    }
    static func files(_ images:[String], _ prompt:String, in folder:URL) throws -> URL {
        guard (1...2).contains(images.count),folder.isFileURL else {throw TransferError.invalid}
        let text=try self.text(prompt), data=try images.map(png)
        let tag=UUID().uuidString, dir=folder.appendingPathComponent(".kodo-"+tag,isDirectory:true)
        let out=folder.appendingPathComponent("Ante review "+String(tag.prefix(8)),isDirectory:true)
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        do {
            try Data(text.utf8).write(to:dir.appendingPathComponent("prompt.txt"), options:.withoutOverwriting)
            for (i,bytes) in data.enumerated(){
                try bytes.write(to:dir.appendingPathComponent(i==0 ? "Kodo-clean.png":"Kodo-direction.png"),options:.withoutOverwriting)
            }
            try FileManager.default.moveItem(at:dir,to:out)
            return out
        } catch {
            // Only our newly created private staging folder is ever discarded.
            try? FileManager.default.removeItem(at:dir)
            throw error
        }
    }
}

@MainActor final class QuickEdit: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    lazy var keys=OverlayKeys{[weak self] id in self?.routeShortcut(id)}
    let pet=DeskPet()
    let capsule=PasteCapsule()
    var reviewerTask:Task<SyntheticReview.Result,Error>?
    var reviewerToken=UUID()
    var designTask:Task<String,Error>?
    var designToken=UUID()
    func cancelDesignReview(){
        designToken=UUID()
        designTask?.cancel();designTask=nil
    }
    var book=ProjectBook()
    var memoryFile:URL?
    var recognitionID=UUID()
    var headingToken=UUID()
    var headingRequest:UUID?
    var headingPermit:HeadingPermit?
    var headingExpiry:Task<Void,Never>?
    // UUIDs only, shared across editor windows. Fail closed at the session limit.
    static var headingRequests=Set<UUID>()
    var headingWatch:DispatchSourceFileSystemObject? {
        willSet {headingWatch?.cancel()}
    }
    var headingEpoch=0
    #if KODO_TEST
    var allowFixtureApproval=false
    var fixtureAreaRequests=0
    var fixtureHeadingMilliseconds=120_000
    #endif
    private var pairRequest:(token:String,clipboard:Int)?
    var contextVersion=UUID().uuidString {
        didSet {
            pairRequest=nil
            retireHeading()
        }
    }
    var countedCapture=false
    var anchor:NSRect?
    var expanded=false
    var strip:NSPanel!
    var stripView:ToolView!
    var stripReady=false
    var lastState:[String:Any]?
    var areaPanels=[NSPanel]()
    var stripURL:URL!
    var window:NSWindow!
    var web:WKWebView!
    private(set) var ready=false
    var gettingArea=false
    var statusItem:NSStatusItem?
    private var document:URL!
    var isEditorDocument:Bool {
        guard let document=document,let current=web?.url else{return false}
        return current.standardizedFileURL==document.standardizedFileURL
    }
    var board:NSPasteboard = .general

    func applicationDidFinishLaunching(_ note:Notification){
        guard let url=Bundle.main.url(forResource:"Quick-Edit",withExtension:"html") else {NSApp.terminate(nil);return}
        setup(url,show:false)
        pet.setup(self,resources:url.deletingLastPathComponent(),show:true)
        startProjects()
        enableKeys()
        configureMenu()
        // Even an old pair might have been dropped immediately before a crash.
        // Give the receiver its full read window before inspecting stale leases.
        #if !KODO_TEST
        DispatchQueue.global(qos:.utility).asyncAfter(deadline:.now()+TransferLease.dragGrace){
            TransferLease.recover(in:TransferLease.root)
        }
        #endif
    }
    private func makeEditor(_ screen:NSSize)->WKWebView{
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        // Only the offline editor receives family names. Keep files, paths and
        // font data out of the web view, saved projects and chat attachments.
        let names=NSFontManager.shared.availableFontFamilies.filter {
            $0.range(of:"^[A-Za-z][A-Za-z0-9 -]{0,55}$",options:.regularExpression) != nil
        }.sorted()
        if let data=try? JSONEncoder().encode(names),let json=String(data:data,encoding:.utf8){
            config.userContentController.addUserScript(WKUserScript(
                source:"window.kodoFamilies="+json+";",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"kodo")
        let size=NSSize(width:min(1110,screen.width*0.78),height:min(840,screen.height*0.82))
        let view=ToolView(frame:NSRect(origin:.zero,size:size),configuration:config)
        view.navigationDelegate=self;view.uiDelegate=self
        return view
    }
    func confirmSessionEnd(replacing:Bool)->Bool{
        guard anchor != nil else{return true}
        let a=NSAlert()
        a.messageText=replacing ? "Start a new session?" : "Delete this session?"
        a.informativeText=(replacing ? "Your current edit will close when the new capture succeeds. " : "This removes the current capture, edits and paste bubble. ") +
            "Unsaved edits and this session’s current clipboard item will be cleared. Saved files and project preferences stay on this Mac."
        a.addButton(withTitle:"Cancel")
        a.addButton(withTitle:replacing ? "New session":"Delete session")
        a.buttons.last?.hasDestructiveAction=true
        return a.runModal() == .alertSecondButtonReturn
    }
    @objc func deleteSession(){
        guard ready,anchor != nil,!gettingArea,window.attachedSheet==nil,
              confirmSessionEnd(replacing:false) else{return}
        discardSession()
    }
    func discardSession(){
        // A completely fresh, nonpersistent WebKit store also drops the bitmap cache and undo stack.
        cancelDesignReview()
        ready=false;recognitionID=UUID()
        pet.collapse();capsule.dismiss()
        anchor=nil;expanded=false;lastState=nil;countedCapture=false;contextVersion=UUID().uuidString
        tuck()
        web.configuration.userContentController.removeScriptMessageHandler(forName:"kodo",contentWorld:.page)
        web.navigationDelegate=nil;web.uiDelegate=nil
        web=makeEditor(window.screen?.visibleFrame.size ?? window.frame.size)
        window.contentView=web
        web.loadFileURL(document,allowingReadAccessTo:document)
    }
    func setup(_ url:URL,show:Bool){
        document=url
        web=makeEditor(NSScreen.main?.visibleFrame.size ?? NSSize(width:1440,height:960))
        let panel=OverlayPanel(contentRect:web.frame,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        panel.isFloatingPanel=true;panel.level = .floating;panel.hidesOnDeactivate=false
        panel.collectionBehavior=[.fullScreenAuxiliary,.moveToActiveSpace]
        panel.isOpaque=false;panel.backgroundColor = .clear;panel.hasShadow=false
        panel.isReleasedWhenClosed=false;panel.delegate=self;panel.isRestorable=false
        panel.title="Ante Companion";panel.contentView=web
        window=panel
        stripURL=url.deletingLastPathComponent().appendingPathComponent("Tools.html")
        installBar(stripURL)
        web.loadFileURL(url,allowingReadAccessTo:url)
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        guard action.targetFrame?.isMainFrame==true,
              action.request.url?.standardizedFileURL==(webView===stripView ? stripURL:document).standardizedFileURL,
              action.navigationType == .other, !(webView===stripView ? stripReady:ready) else {decisionHandler(.cancel);return}
        decisionHandler(.allow)
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
        if webView===stripView {stripReady=true;sendState();return}
        guard webView===web else{return}
        ready=true;refreshCommands()
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void){
        guard frame.isMainFrame else {completionHandler(nil);return}
        let p=NSOpenPanel();p.allowedContentTypes=[.png,.jpeg,.webP];p.allowsMultipleSelection=false
        p.beginSheetModal(for:window){result in completionHandler(result == .OK ? p.urls:nil)}
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows:Bool)->Bool{
        if anchor != nil {bringForward()} else {statusItem?.button?.performClick(nil)}
        return false
    }
    func windowShouldClose(_ sender:NSWindow)->Bool{tuck();return false}
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply{
        if gettingArea {return .terminateCancel}
        if !ready{return .terminateNow}
        web.evaluateJavaScript("!!(current().capture || doc.revision || inlineLayer || Review.active() || kodoOverlay.writing())"){[weak self] value,_ in
            if value as? Bool == false {sender.reply(toApplicationShouldTerminate:true);return}
            guard let self=self else {sender.reply(toApplicationShouldTerminate:false);return}
            self.bringForward()
            let a=NSAlert();a.messageText="Quit Ante Companion?"
            a.informativeText="This session is private. Save an editable copy from the Quick Edit menu before closing if you want to keep it."
            a.addButton(withTitle:"Keep editing");a.addButton(withTitle:"Close session")
            a.beginSheetModal(for:self.window){result in sender.reply(toApplicationShouldTerminate:result == .alertSecondButtonReturn)}
        }
        return .terminateLater
    }
    #if KODO_TEST
    var fixtureCapture:String?
    #endif
    func save(_ props:[String:Any]) async throws -> Bool {
        let formats=["clean":("Kodo-clean.png","image/png"),"marked":("Kodo-direction.png","image/png"),
                      "editable":("Quick Edit.kodo","application/json"),"reply":("Kodo-reply.zip","application/zip")]
        guard let kind=props["kind"] as? String,let fmt=formats[kind],let encoded=props["data"] as? String,
              encoded.utf8.count<=172_000_000 else {throw TransferError.invalid}
        let prefix="data:"+fmt.1+";base64,"
        guard encoded.hasPrefix(prefix),let bytes=Data(base64Encoded:String(encoded.dropFirst(prefix.count))),!bytes.isEmpty
              else {throw TransferError.invalid}
        let p=NSSavePanel();p.nameFieldStringValue=fmt.0;p.canCreateDirectories=true
        if kind=="editable" {p.message="Editable copies include original images and private notes. Use Done for the two shareable files."}
        guard await p.beginSheetModal(for:window) == .OK,let file=p.url else{return false}
        try bytes.write(to:file,options:.atomic)
        return true
    }
    func handle(_ props:[String:Any]) async throws -> Any {
        switch props["op"] as? String {
        case "tuck":tuck();return true
        case "capture":
            guard ready,window.isVisible,!gettingArea,window.attachedSheet==nil else{throw TransferError.busy}
            #if KODO_TEST
            fixtureAreaRequests+=1
            #else
            selectArea()
            #endif
            return true
        case "paste":return try Still.pasted(board)
        case "contextVersion":
            if props["preparePair"] as? Bool==true {
                guard !gettingArea,window.isVisible,window.attachedSheet==nil,anchor != nil else{throw TransferError.busy}
                guard permitsHandoff() else{throw TransferError.pairChanged}
                let token=UUID().uuidString
                pairRequest=(token,board.changeCount)
                return token
            }
            return contextVersion
        case "creativeContext":
            // No name, goal, rules, counts, document contents or paths cross this bridge.
            var info:[String:Any]=["context":contextVersion,"hasProject":book.current != nil,
                                   "personal":(book.personalMode ?? .partner).rawValue]
            if let mode=book.current?.creativeMode {info["projectMode"]=mode.rawValue}
            if book.current?.heading != nil {info["hasHeading"]=true}
            if let style=book.current?.design,style.version==1 {
                if let tracking=style.tracking {info["tracking"]=tracking}
                info["hug"]=style.hug
            }
            return info
        case "beginHeading","requestHeading","checkHeading","approveHeading","endHeading":
            return try await headingResponse(props)
        case "cancelDesignReview":
            cancelDesignReview();return true
        case "rankDesign":
            guard props["context"] as? String==contextVersion,anchor != nil,window.isVisible,!gettingArea,
                  let flags=props["flags"] as? [String],let modeKey=props["mode"] as? String,
                  let mode=CreativeMode(rawValue:modeKey),mode != .assistant else{throw TransferError.invalid}
            let context=contextVersion
            cancelDesignReview()
            let token=designToken
            let task=Task{try await SyntheticReview.confirmedRank(flags,mode)}
            designTask=task
            defer {if token==designToken {designTask=nil}}
            let pick:String?
            do {pick=try await task.value}
            catch SyntheticReview.Failure.disagreement {pick=nil}
            guard token==designToken,context==contextVersion,anchor != nil,!gettingArea,window.isVisible else{throw TransferError.busy}
            guard let pick else{return ["agreed":false,"context":context] as [String:Any]}
            return ["pick":pick,"model":SyntheticReview.model,"context":context]
        case "reviewRole":
            let role=ReviewRole.effective(book.personalReviewer,book.current?.reviewer,nil)
            return ["role":role.rawValue,"scope":book.current?.reviewer==nil ? "Personal":"Project","context":contextVersion,"model":SyntheticReview.model]
        case "cancelReviewTrial":
            reviewerToken=UUID();reviewerTask?.cancel();reviewerTask=nil;return true
        case "reviewTrial":
            guard props["kind"] as? String=="text",props["context"] as? String==contextVersion,
                  let key=props["role"] as? String,let role=ReviewRole(rawValue:key),role != .manual else{throw TransferError.invalid}
            let token=UUID(),context=contextVersion
            reviewerToken=token;reviewerTask?.cancel()
            let task=Task{try await SyntheticReview.run(role)}
            reviewerTask=task
            defer{if reviewerToken==token{reviewerTask=nil}}
            let result=try await task.value
            guard token==reviewerToken,context==contextVersion else{throw TransferError.busy}
            return ["correct":result.correct,"milliseconds":result.milliseconds,"model":SyntheticReview.model,
                    "answer":result.correct ? result.answer:"Unsupported answer"]
        case "designDefaults":
            var result:[String:Any]=["context":contextVersion]
            if let design=book.current?.design,design.version==1 {
                result["hug"]=design.hug
                if let spacing=design.tracking {result["tracking"]=spacing}
            }
            return result
        case "packet":
            guard let request=pairRequest,props["context"] as? String==request.token else{throw TransferError.pairChanged}
            pairRequest=nil
            guard !gettingArea,window.isVisible,window.attachedSheet==nil,anchor != nil else{throw TransferError.busy}
            let (png,prompt)=try PairApproval.read(props,token:request.token)
            guard permitsHandoff() else{throw TransferError.pairChanged}
            let guidance=props["custom"] as? Bool==false ? book.current?.guidance ?? "" : ""
            guard board.changeCount==request.clipboard else{throw TransferError.pairChanged}
            try capsule.present(png,try Still.preparedText(prompt,guidance),owner:self,expectedClipboard:request.clipboard)
            if !countedCapture,props["movedLabel"] as? Bool==true,book.current?.learn==true {
                countedCapture=true
                var next=book;next.noteMove()
                if next.current != book.current {store(next)}
            }
            return true
        case "copyPNG":
            let data=try Still.png(props["image"] as? String ?? "")
            board.prepareForNewContents(with:.currentHostOnly)
            guard board.setData(data,forType:.png) else{return false}
            capsule.rememberReviewCopy(from:self);return true
        case "copyPrompt":
            let prompt=try Still.text(props["text"])
            board.prepareForNewContents(with:.currentHostOnly)
            guard board.setString(prompt,forType:.string) else{return false}
            capsule.rememberReviewCopy(from:self);return true
        case "save":return try await save(props)
        case "saveFiles":
            guard let images=props["images"] as? [String] else{throw TransferError.invalid}
            let text=try Still.text(props["text"])
            let p=NSOpenPanel();p.canChooseDirectories=true;p.canChooseFiles=false;p.canCreateDirectories=true
            p.prompt="Save files";p.message="Create a new folder with your reviewed PNGs and prompt.txt."
            guard await p.beginSheetModal(for:window) == .OK,let dir=p.url else{return false}
            let result=try Still.files(images,text,in:dir)
            NSWorkspace.shared.activateFileViewerSelecting([result.appendingPathComponent("Kodo-clean.png")])
            return true
        case "state":
            guard let state=props["state"] as? [String:Any] else {throw TransferError.invalid}
            lastState=state;sendState()
            return true
        default:throw TransferError.invalid
        }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping (Any?,String?)->Void){
        if message.webView === stripView {
            guard message.frameInfo.isMainFrame,stripReady,stripView.url?.standardizedFileURL==stripURL.standardizedFileURL,
                  let id=message.body as? String else {replyHandler(nil,"Unavailable");return}
            runAction(id);replyHandler(true,nil);return
        }
        guard message.frameInfo.isMainFrame, message.webView === web, ready,
              web.url?.standardizedFileURL==document.standardizedFileURL,
              let props=message.body as? [String:Any] else {replyHandler(nil,"Unavailable");return}
        Task { @MainActor in
            guard message.webView===web,ready else{replyHandler(nil,"Session closed");return}
            do {let value=try await handle(props);replyHandler(value,nil)}
            catch TransferError.instructionsTooLong {replyHandler(nil,"Instructions and project guidance exceed the 24,000-unit limit. Shorten the text in Review.")}
            catch TransferError.pairChanged {replyHandler(nil,"The edit, project or clipboard changed. Check the edit and press Done again.")}
            catch {replyHandler(nil,"No image or file transferred.")}
        }
    }
}
#if !KODO_TEST
@main struct KodoApp {
    @MainActor static func main(){
        let app=NSApplication.shared,delegate=QuickEdit()
        if let id=Bundle.main.bundleIdentifier,
           let running=NSRunningApplication.runningApplications(withBundleIdentifier:id).first(where:{
             $0.processIdentifier != ProcessInfo.processInfo.processIdentifier && $0.isFinishedLaunching
           }) {
            running.activate(options:[])
            return
        }
        app.setActivationPolicy(.accessory);app.delegate=delegate
        withExtendedLifetime(delegate){app.run()}
    }
}
#endif
