import WebKit
import AppKit

final class ToolView:WKWebView {
    override func acceptsFirstMouse(for event:NSEvent?)->Bool { true }
}
extension QuickEdit {
    func installBar(_ file:URL) {
        let cfg=WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        cfg.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"kodo")
        let size=NSSize(width:636,height:50)
        stripView=ToolView(frame:NSRect(origin:.zero,size:size),configuration:cfg)
        stripView.navigationDelegate=self;stripView.underPageBackgroundColor = .white
        stripView.wantsLayer=true
        stripView.layer?.cornerRadius=15;stripView.layer?.masksToBounds=true
        strip=NSPanel(contentRect:stripView.frame,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        strip.backgroundColor = .clear;strip.isOpaque=false;strip.hasShadow=true
        strip.contentView=stripView;strip.isReleasedWhenClosed=false;strip.hidesOnDeactivate=false
        strip.level = .floating;strip.collectionBehavior = [.fullScreenAuxiliary,.moveToActiveSpace]
        stripView.loadFileURL(file,allowingReadAccessTo:file)
    }
    func attachControls() {
        guard window.isVisible,anchor != nil else{return}
        let area=(window.screen ?? NSScreen.main)?.visibleFrame ?? window.frame
        strip.setFrame(Placement.bar(window.frame,in:area),display:true)
        if strip.parent==nil {window.addChildWindow(strip,ordered:.above)}
        strip.orderFrontRegardless()
        sendState()
    }
    func sendState(){
        guard stripReady,let value=lastState else{return}
        stripView.callAsyncJavaScript("applyState(state)",arguments:["state":value],in:nil,in:.page,completionHandler:nil)
    }
    func fail(_ text:String) {
        let alert=NSAlert();alert.messageText="Ante Companion";alert.informativeText=text
        if window.isVisible {alert.beginSheetModal(for:window)}
        else {alert.runModal()}
    }
    func configureMenu(){
        let item=NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
        statusItem=item
        item.button?.title=" Quick Edit"
        item.button?.image=NSImage(systemSymbolName:"viewfinder",accessibilityDescription:"Ante Companion")
        item.button?.imagePosition = .imageLeading
        item.button?.toolTip="Ante Companion · Edit a selected area"
        refreshCommands()
    }
    @objc func togglePetMotion(){pet.toggleMotion()}
    func refreshCommands(){
        pet.refreshActions()
        let menu=NSMenu()
        func add(_ title:String,_ icon:String,_ action:Selector,_ enabled:Bool=true){
            let it=menu.addItem(withTitle:title,action:action,keyEquivalent:"")
            it.target=self;it.image=NSImage(systemSymbolName:icon,accessibilityDescription:nil)
            it.isEnabled=enabled
        }
        menu.autoenablesItems=false
        let ver=(Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String) ?? "0.16"
        let bld=(Bundle.main.object(forInfoDictionaryKey:"CFBundleVersion") as? String) ?? ""
        let header=NSMenuItem(title:"Ante Companion · \(ver) (\(bld))",action:nil,keyEquivalent:"")
        header.isEnabled=false
        menu.addItem(header)
        menu.addItem(.separator())
        projectMenu(menu)
        menu.addItem(.separator())
        add("Show companion here","circle.dotted",#selector(findPet))
        add(pet.motionsOff ? "Enable companion motion":"Pause companion motion", "figure.walk", #selector(togglePetMotion))
        add("Hide companion","eye.slash",#selector(hidePet))
        menu.addItem(.separator())
        add(shortcutsActive ? "New session…     ⌥⌘K":"New session…","viewfinder",#selector(selectArea),ready && !gettingArea)
        add("Open Screenshot…","photo",#selector(openScreenshot),ready && !gettingArea)
        if anchor==nil {add("Try Field notes","capsule",#selector(fieldExample),ready && !gettingArea)}
        add("Try landscape example","photo",#selector(example),ready && !gettingArea && anchor==nil)
        if anchor != nil {
            menu.addItem(.separator())
            add((window.isVisible ? "Hide edit":"Resume edit")+(shortcutsActive ? "     ⌥⌘J":""),"eye",#selector(toggleOverlay),!gettingArea)
            add("Ante design check…","sparkles",#selector(anteDesignCheck))
            add("Review instructions…","text.magnifyingglass",#selector(reviewInstructions))
            add("Save editable copy…","square.and.arrow.down",#selector(saveCopy))
            add("Delete session…","trash",#selector(deleteSession),!gettingArea)
        }
        menu.addItem(.separator())
        add(DisplayCapture.allowed ? "Test screen capture…":"Enable Screen Recording…","display",#selector(checkRecording),ready && !gettingArea)
        if keys.registrationFailed {
            add("Shortcuts unavailable · Use New session above","exclamationmark.triangle",#selector(toggleKeys),false)
        }
        add(OverlayKeys.label(active:shortcutsActive,failed:keys.registrationFailed),"keyboard",#selector(toggleKeys))
        add("Quit Ante Companion","power",#selector(quit))
        statusItem?.menu=menu
    }
    @objc func quit(){NSApp.terminate(nil)}
    @objc func toggleOverlay(){if window.isVisible {tuck()} else {bringForward()}}
    @objc func anteDesignCheck(){bringForward();runAction("ante")}
    @objc func reviewInstructions(){bringForward();runAction("review")}
    @objc func saveCopy(){bringForward();runAction("save")}
    func tuck(){
        guard window.attachedSheet==nil else{return}
        retireHeading()
        if ready {web.evaluateJavaScript("window.Ante?.hideHeading()")}
        if strip.parent==window {window.removeChildWindow(strip)}
        strip.orderOut(nil);window.orderOut(nil);refreshCommands()
    }
    func bringForward(){
        guard let window=window,anchor != nil,!gettingArea else{return}
        pet.collapse()
        capsule.hide()
        let visible=NSScreen.screens.contains(where:{$0.frame.contains(window.frame)})
        if !visible,let screen=NSScreen.main {
            window.setFrame(OverlayPanel.frame(in:screen.visibleFrame,preferred:window.frame.size),display:true)
        }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        attachControls();refreshCommands()
    }
    @objc func example(){sample("Landscape",1024,620)}
    @objc func fieldExample(){sample("Field",405,304)}
    func sample(_ name:String,_ w:CGFloat,_ h:CGFloat){
        pet.collapse()
        guard ready,anchor==nil,!gettingArea,window.attachedSheet==nil,
              let screen=pet.panel.screen ?? NSScreen.main,let url=Bundle.main.url(forResource:name,withExtension:"png"),
              let data=try? Still.read(url) else{return}
        let size=screen.visibleFrame.size
        let scale=min(1,(size.width-60)/w,(size.height-144)/h)
        let box=OverlayPanel.frame(in:screen.visibleFrame,preferred:NSSize(width:floor(w*scale),height:floor(h*scale)))
        Task { @MainActor in
            do {try await display(data,at:box)}
            catch {fail("Finish your comment, type edit or review before opening the example.")}
        }
    }
    // Swift checks the active request before scheduling the callback.
    // WebKit can run it after timeout, an explicit replacement or a new
    // capture, so check the actual page again at the point of mutation.
    static var recognitionReply:String {
        "if(!Photo.waiting || current().capture?.ref!==capture)return false;Photo.install(JSON.parse(payload));return true"
    }
    func display(_ data:String,at rect:NSRect) async throws {
        gettingArea=true
        defer {gettingArea=false;refreshCommands()}
        let result:Any? = try await withCheckedThrowingContinuation { continuation in
            web.callAsyncJavaScript("return await InPlace.load(image) ? current().capture.ref : null",arguments:["image":data],in:nil,in:.page){continuation.resume(with:$0)}
        }
        guard let capture=result as? String,!capture.isEmpty else {throw TransferError.busy}
        if anchor != nil {capsule.hide(clearCopy:true)}
        contextVersion=UUID().uuidString
        anchor=rect;expanded=false;countedCapture=false
        let token=UUID()
        recognitionID=token
        if let png=try? Still.png(data) {
            Task { @MainActor [weak self] in
                let geometry=await Task.detached(priority:.userInitiated){ Recognition.analyze(png) }.value
                guard let self=self,self.recognitionID==token,self.ready,self.anchor != nil else{return}
                self.web.callAsyncJavaScript(Self.recognitionReply,
                    arguments:["payload":geometry,"capture":capture],in:nil,in:.page,completionHandler:nil)
            }
        }
        window.setFrame(rect,display:true)
        gettingArea=false
        bringForward()
    }
    func runAction(_ cmd:String){
        guard !gettingArea,anchor != nil,ready,window.attachedSheet==nil else{return}
        if cmd=="hide"{tuck();return}
        guard ["select","group","inside","region","text","color","ink","arrow","comment","undo","redo","compare","zoom","done","review","ante","expand","save"].contains(cmd) else{return}
        web.callAsyncJavaScript("return InPlace.perform(action)",arguments:["action":cmd],in:nil,in:.page){[weak self] result in
            guard let self=self,case .success(let value)=result,value as? Bool==true else{return}
            if cmd=="done"{return}
            if cmd=="expand",let rect=self.anchor,let screen=self.window.screen ?? NSScreen.main {
                self.expanded.toggle()
                let full=OverlayPanel.frame(in:screen.visibleFrame.insetBy(dx:8,dy:60),preferred:NSSize(width:1150,height:820))
                self.window.setFrame(self.expanded ? full:rect,display:true)
                self.attachControls()
            }
            self.window.makeKey()
            self.window.makeFirstResponder(self.web)
        }
    }
    func applicationDidChangeScreenParameters(_ notification:Notification){
        if !areaPanels.isEmpty {areaPanels.forEach{$0.orderOut(nil)};areaPanels.removeAll();gettingArea=false;capsule.cancelCapture();pet.restore();refreshCommands()}
        if window?.isVisible==true {tuck()}
        if pet.panel.isVisible {pet.keepOnScreen()}
    }
    func applicationWillTerminate(_ notification:Notification){
        keys.stop();pet.timer?.invalidate()
        if let statusItem=statusItem {NSStatusBar.system.removeStatusItem(statusItem)}
    }
}
