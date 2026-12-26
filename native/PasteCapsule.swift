import AppKit

// While visible, check only the change counter. Never read clipboard content.
// The receiving app chooses which data representations to accept.
@MainActor final class PasteCapsule: NSObject {
    private weak var owner: QuickEdit?
    private var package: (png:Data, text:String)?
    private(set) var panel:NSPanel?
    private var version:Int?
    private var pair:AttachmentFiles?
    #if KODO_TEST
    var fixtureRoot:URL?
    private let retirementLifetime:TimeInterval=0.1
    #else
    private let retirementLifetime=TransferLease.grace
    #endif
    private var attachmentRoot:URL {
        #if KODO_TEST
        if let fixtureRoot {return fixtureRoot}
        #endif
        return TransferLease.root
    }
    private let info=NSTextField(labelWithString:"")
    private let thumb=PasteTile()
    private let title=NSTextField(labelWithString:"")
    private var counterTimer:Timer?
    private(set) var replaced=false
    @objc func checkCounter(){
        guard panel?.isVisible==true,let board=owner?.board,board.changeCount != version else{return}
        retirePair()
        title.stringValue="Clipboard changed"
        info.stringValue="Copy again or drag both"
        replaced=true
        counterTimer?.invalidate();counterTimer=nil
    }
    private func watchCounter(){
        counterTimer?.invalidate()
        counterTimer=Timer.scheduledTimer(timeInterval:0.75,target:self,selector:#selector(checkCounter),userInfo:nil,repeats:true)
    }
    private var suspended=false
    func retireProject(){
        // Resume drops the preview but keeps a text, rich or image copy.
        // The version still identifies it until another app writes.
        if package != nil || version != nil {hide(clearCopy:true)}
    }
    private var approved:(png:Data,text:String)?{
        guard package != nil,owner?.permitsHandoff()==true else{return nil}
        return package
    }
    var frozenText:String? {approved?.text}
    func pauseForCapture(){
        suspended=panel?.isVisible==true
        if suspended {panel?.orderOut(nil)}
    }
    func cancelCapture(){
        if suspended && approved != nil {panel?.orderFrontRegardless()}
        suspended=false
    }
    private let menuButton=NSButton()
    private func makePanel(){
        let window=NSPanel(contentRect:NSRect(x:0,y:0,width:326,height:99),
          styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        window.level = .floating
        window.isReleasedWhenClosed=false;window.hidesOnDeactivate=false
        window.isOpaque=false;window.backgroundColor = .clear;window.hasShadow=true
        window.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary]
        window.isMovableByWindowBackground=true
        let body=NSVisualEffectView(frame:window.frame)
        body.material = .popover;body.state = .active;body.wantsLayer=true
        body.layer?.cornerRadius=20;body.layer?.masksToBounds=true
        window.contentView=body
        let note=PasteTile()
        note.part = .text
        note.image=NSImage(systemSymbolName:"text.alignleft",accessibilityDescription:"Instructions")?
            .withSymbolConfiguration(.init(pointSize:18,weight:.medium))
        for (tile,label,x) in [(thumb,"Image",12),(note,"Text",64)]{
            tile.frame=NSRect(x:x,y:44,width:46,height:48)
            tile.capsule=self
            tile.toolTip="Drag into the draft or click to copy just the "+label.lowercased()
            tile.setAccessibilityLabel(label+". Drag into chat or click to copy.")
            tile.imageScaling = .scaleProportionallyDown
            tile.imageAlignment = .alignTop
            tile.wantsLayer=true;tile.layer?.cornerRadius=7;tile.layer?.masksToBounds=true
            let caption=NSTextField(labelWithString:label)
            caption.font = .systemFont(ofSize:11,weight:.medium);caption.alignment = .center
            caption.frame=NSRect(x:0,y:0,width:46,height:15)
            tile.addSubview(caption)
            body.addSubview(tile)
        }
        let files=PasteTile()
        files.capsule=self;files.part = .both
        files.frame=NSRect(x:115,y:43,width:168,height:51)
        files.toolTip="Drag Kodo-edited.png and instructions.txt into one draft, or click to copy both files."
        files.setAccessibilityLabel("Edited PNG and instructions.txt. Drag or click to copy both files.")
        body.addSubview(files)
        title.lineBreakMode = .byTruncatingTail
        title.frame=NSRect(x:4,y:24,width:164,height:19)
        title.font = .systemFont(ofSize:13,weight:.semibold)
        files.addSubview(title)
        info.frame=NSRect(x:4,y:4,width:164,height:18)
        info.font = .systemFont(ofSize:12);info.textColor = .secondaryLabelColor
        files.addSubview(info)
        menuButton.frame=NSRect(x:282,y:50,width:34,height:36)
        menuButton.image=NSImage(systemSymbolName:"ellipsis.circle",accessibilityDescription:"Paste options")
        menuButton.title="";menuButton.isBordered=false;menuButton.target=self;menuButton.action=#selector(options)
        menuButton.toolTip="Copy both or separately, edit, review or dismiss"
        body.addSubview(menuButton)
        for (name,action,x,width) in [("Copy image",#selector(imageOnly),10,105),
                                      ("Copy text",#selector(textOnly),117,98),
                                      ("Copy both",#selector(both),217,99)] {
            let button=NSButton(title:name,target:self,action:action)
            button.bezelStyle = .rounded
            button.frame=NSRect(x:x,y:7,width:width,height:30)
            if action == #selector(both){button.toolTip="Copy the edited PNG and instructions.txt as two attachments"}
            body.addSubview(button)
        }
        panel=window
    }
    func present(_ data:Data,_ text:String,owner:QuickEdit,expectedClipboard:Int?=nil) throws {
        guard let img=NSImage(data:data) else{throw TransferError.invalid}
        if panel==nil {makePanel()}
        self.owner=owner;package=(data,text)
        publish(.both,expectedClipboard:expectedClipboard)
        guard package != nil else{throw TransferError.pairChanged}
        // Fit a preview above the caption, always transfer the full edited PNG.
        let size=img.size,ratio=min(44/size.width,30/size.height)
        let preview=NSSize(width:size.width*ratio,height:size.height*ratio)
        thumb.image=NSImage(size:preview,flipped:false){ rect in
            img.draw(in:rect);return true
        }
        let area=(owner.window.screen ?? NSScreen.main)?.visibleFrame ?? owner.window.frame
        panel?.setFrame(Placement.bubble(in:area,avoiding:owner.pet.panel.isVisible ? owner.pet.panel.frame:nil),display:true)
        owner.pet.collapse();owner.tuck()
        panel?.orderFrontRegardless()
    }
    static func richText(_ png:Data,_ text:String)->String{
        let safe=text.replacingOccurrences(of:"&",with:"&amp;")
            .replacingOccurrences(of:"<",with:"&lt;").replacingOccurrences(of:">",with:"&gt;")
            .replacingOccurrences(of:"\"",with:"&quot;").replacingOccurrences(of:"'",with:"&#39;")
            .replacingOccurrences(of:"\n",with:"<br>")
        return "<meta charset='utf-8'><img alt='Edited reference' src='data:image/png;base64,"+png.base64EncodedString()+"'><p>"+safe+"</p>"
    }
    // One native rich-text document can contain an actual PNG attachment and
    // editable directions. Keep the plain representations for other readers.
    static func document(_ png:Data,_ text:String)->Data?{
        let file=FileWrapper(regularFileWithContents:png)
        file.preferredFilename="Kodo.png"
        let value=NSMutableAttributedString(attachment:NSTextAttachment(fileWrapper:file))
        value.append(NSAttributedString(string:"\n"+text))
        return value.rtfd(from:NSRange(location:0,length:value.length),documentAttributes:[:])
    }
    func prepareTextDrag()->NSPasteboardItem?{
        guard let text=approved?.text,panel?.isVisible==true else{return nil}
        let item=NSPasteboardItem()
        return item.setString(text,forType:.string) ? item : nil
    }
    func prepareDrag(both:Bool=false)->AttachmentFiles?{
        guard let p=approved,panel?.isVisible==true else{return nil}
        do {return try AttachmentFiles(p.png,instructions:both ? p.text : nil,root:attachmentRoot)}
        catch {info.stringValue="Drag failed. Try copying.";return nil}
    }
    enum Part {case both, image, text, rich}
    // Only version controls clipboard ownership. Never inspect another copy.
    private func retirePair(){
        pair?.finish(accepted:true,lifetime:retirementLifetime)
        pair=nil
    }
    private func write(_ items:[NSPasteboardItem],to board:NSPasteboard,files:AttachmentFiles?=nil)->Bool{
        board.prepareForNewContents(with:.currentHostOnly)
        retirePair()
        guard board.writeObjects(items) else {
            files?.remove()
            title.stringValue="Couldn’t copy"
            info.stringValue="Try dragging both files"
            return false
        }
        version=board.changeCount;pair=files;replaced=false;watchCounter()
        return true
    }
    @discardableResult func publish(_ part:Part,expectedClipboard:Int?=nil)->Bool{
        guard let board=owner?.board,let p=approved else{return false}
        if part == .both {
            // Stage both files before touching the pasteboard. Do not silently
            // fall back to a partial or text-only copy if storage is unavailable.
            let files:AttachmentFiles
            do {
                files=try AttachmentFiles(p.png,instructions:p.text,root:attachmentRoot)
            } catch {
                title.stringValue="Files unavailable"
                info.stringValue="Use Copy image or text"
                return false
            }
            if let expectedClipboard,board.changeCount != expectedClipboard {
                files.remove()
                title.stringValue="Clipboard changed"
                info.stringValue="Copy both or drag here"
                return false
            }
            guard write(files.items,to:board,files:files) else{return false}
            title.stringValue="Paste 2 files with ⌘V"
            info.stringValue="Or drag both from here"
            return true
        }
        let item=NSPasteboardItem()
        if part != .text, !item.setData(p.png,forType:.png){return false}
        if part != .image, !item.setString(p.text,forType:.string){return false}
        // Let native image consumers and rich text composers read the same frozen reference.
        // Bound the optional encodings. The edited PNG and plain instructions are never truncated.
        if part != .text,let rep=NSBitmapImageRep(data:p.png),
           rep.pixelsWide*rep.pixelsHigh<=4_000_000,let tiff=rep.tiffRepresentation {
            item.setData(tiff,forType:.tiff)
        }
        if part == .rich,p.png.count<=Still.maxBytes,let doc=Self.document(p.png,p.text) {
            item.setData(doc,forType:.rtfd)
        }
        if part == .rich && p.png.count<=8_000_000 {
            item.setString(Self.richText(p.png,p.text),forType:.html)
        }
        guard write([item],to:board) else{return false}
        title.stringValue=part == .rich ? "Rich text copied" : part == .image ? "Image copied" : "Text copied"
        info.stringValue="⌘V or drag both from here"
        return true
    }
    @objc private func options(){
        let menu=NSMenu()
        func add(_ label:String,_ action:Selector){
            let item=menu.addItem(withTitle:label,action:action,keyEquivalent:"");item.target=self
        }
        add("Copy both as files",#selector(both))
        add("Copy as rich text",#selector(rich))
        add("Copy image",#selector(imageOnly))
        add("Copy instructions",#selector(textOnly))
        menu.addItem(.separator())
        add("Show prepared instructions…",#selector(inspect))
        add("Resume editing",#selector(resume));add("Edit instructions…",#selector(review))
        add("Dismiss and clear copy",#selector(dismiss))
        menu.popUp(positioning:nil,at:NSPoint(x:0,y:0),in:menuButton)
    }
    @objc private func both(){publish(.both)}
    @objc private func rich(){publish(.rich)}
    @objc private func imageOnly(){publish(.image)}
    @objc private func textOnly(){publish(.text)}
    @objc private func resume(){owner?.bringForward()}
    @objc private func review(){owner?.reviewInstructions()}
    @objc private func inspect(){
        guard let text=frozenText else{return}
        let a=NSAlert();a.messageText="Prepared instructions"
        let view=NSScrollView(frame:NSRect(x:0,y:0,width:410,height:190))
        let body=NSTextView(frame:view.bounds)
        body.isEditable=false;body.isSelectable=true;body.isVerticallyResizable=true
        body.font = .systemFont(ofSize:14);body.string=text;body.textContainerInset=NSSize(width:8,height:8)
        view.documentView=body;view.hasVerticalScroller=true
        a.accessoryView=view;a.addButton(withTitle:"Close");a.runModal()
    }
    func hide(clearCopy:Bool=false){
        // Invalidate our URLs immediately but allow an in-flight paste to open both files.
        if clearCopy || pair != nil {
            if let board=owner?.board,board.changeCount==version {board.clearContents()}
            version=nil
        }
        retirePair()
        counterTimer?.invalidate();counterTimer=nil;suspended=false
        panel?.orderOut(nil);package=nil;thumb.image=nil;title.stringValue=""
    }
    func rememberReviewCopy(from app:QuickEdit){
        retirePair();owner=app;version=app.board.changeCount
    }
    @objc func dismiss(){
        // Explicit deletion of the current package bypasses the grace period.
        pair?.remove();pair=nil
        hide(clearCopy:true)
    }
}
