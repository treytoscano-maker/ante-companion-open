import AppKit
import ScreenCaptureKit

enum Placement {
    static func displayRect(_ rect:NSRect, primaryTop:CGFloat) -> CGRect {
        CGRect(x:rect.minX, y:primaryTop-rect.maxY, width:rect.width, height:rect.height)
    }
    static func bar(_ anchor:NSRect, in screen:NSRect) -> NSRect {
        let w=min(636,screen.width-12), h:CGFloat=50
        let x=min(max(anchor.midX-w/2,screen.minX+6),screen.maxX-w-6)
        let below=anchor.minY-h-10, above=anchor.maxY+10
        let y=below>=screen.minY+6 ? below : above+h<=screen.maxY-6 ? above : screen.minY+8
        return NSRect(x:floor(x),y:floor(y),width:w,height:h)
    }
    static func valid(_ rect:NSRect,on screen:NSRect)->Bool{
        screen.contains(rect) && rect.width>=260 && rect.height>=180
    }
    static func bubble(in area:NSRect,avoiding companion:NSRect?)->NSRect {
        let w=min(326,area.width),h:CGFloat=99
        let x=max(area.minX,area.maxX-w-18),y=max(area.minY,min(area.minY+18,area.maxY-h))
        let usual=NSRect(x:x,y:y,width:w,height:h)
        guard let pet=companion,pet.intersects(usual.insetBy(dx:-4,dy:-4)) else{return usual}
        for position in [NSPoint(x:x,y:min(area.minY+160,area.maxY-h)),
                         NSPoint(x:area.minX+18,y:y),NSPoint(x:x,y:area.maxY-h-6),NSPoint(x:x,y:area.minY)] {
            let frame=NSRect(origin:position,size:usual.size)
            if area.contains(frame) && !frame.intersects(pet){return frame}
        }
        return usual
    }
}

final class OverlayPanel:NSPanel {
    #if KODO_TEST
    // The invisible fixture sends events directly to WebKit. Never take real keyboard input.
    override var canBecomeKey:Bool {false}
    #else
    override var canBecomeKey:Bool {true}
    #endif
    override var canBecomeMain:Bool {false}
    override func performKeyEquivalent(with e:NSEvent)->Bool {
        if e.modifierFlags.intersection(.deviceIndependentFlagsMask)==[.command] && e.charactersIgnoringModifiers=="w" {
            _ = delegate?.windowShouldClose?(self);return true
        }
        return super.performKeyEquivalent(with:e)
    }
    static func frame(in area:NSRect, preferred:NSSize)->NSRect{
        let w=min(area.width-20,preferred.width), h=min(area.height-20,preferred.height)
        return NSRect(x:floor(area.midX-w/2),y:floor(area.midY-h/2),width:w,height:h)
    }
}

// Shown only during an explicit menu action. No key monitors or desktop sampling.
final class AreaView:NSView {
    private var start:NSPoint?
    private var box=NSRect.zero
    var finish:((NSRect?)->Void)?
    override var acceptsFirstResponder:Bool{true}
    override func acceptsFirstMouse(for event:NSEvent?)->Bool{true}
    override func resetCursorRects(){addCursorRect(bounds,cursor:.crosshair)}
    override func mouseDown(with event:NSEvent){
        window?.makeKey()
        start=convert(event.locationInWindow,from:nil)
        box = .zero
        needsDisplay=true
    }
    override func mouseDragged(with event:NSEvent){
        guard let a=start else{return}
        let p=convert(event.locationInWindow,from:nil)
        box=NSRect(x:min(a.x,p.x),y:min(a.y,p.y),width:abs(a.x-p.x),height:abs(a.y-p.y)).intersection(bounds).integral
        needsDisplay=true
    }
    override func mouseUp(with event:NSEvent){
        guard start != nil else{return}
        mouseDragged(with:event)
        start=nil
        let result=window?.convertToScreen(box)
        if box.width<260 || box.height<180 {box = .zero;needsDisplay=true;return}
        finish?(result)
    }
    override func rightMouseDown(with event:NSEvent){finish?(nil)}
    override func cancelOperation(_ sender:Any?){finish?(nil)}
    override func keyDown(with event:NSEvent){if event.keyCode==53 {finish?(nil)}}
    override func draw(_ dirtyRect:NSRect){
        NSColor.black.withAlphaComponent(0.23).setFill();bounds.fill()
        if !box.isEmpty {
            NSColor.clear.setFill();box.fill(using:.copy)
            NSColor.white.setStroke();NSBezierPath(rect:box.insetBy(dx:-0.5,dy:-0.5)).stroke()
        }
        let valid=box.width>=260 && box.height>=180
        let label = box.isEmpty ? "Drag around a mockup   ·   260 × 180 minimum   ·   Right-click to cancel" :
            (valid ? "\(Int(box.width)) × \(Int(box.height))   ·   Release to edit" : "Choose a larger area   ·   260 × 180 minimum")
        let text=NSAttributedString(string:label,attributes:[.font:NSFont.systemFont(ofSize:13,weight:.medium),.foregroundColor:NSColor.labelColor])
        let size=text.size()
        let y=box.isEmpty ? bounds.maxY-100 : max(14,box.minY-50)
        let r=NSRect(x:floor(bounds.midX-size.width/2-17),y:y,width:size.width+34,height:35)
        NSColor.windowBackgroundColor.setFill();NSBezierPath(roundedRect:r,xRadius:17,yRadius:17).fill()
        text.draw(at:NSPoint(x:r.minX+17,y:r.midY-size.height/2))
    }
}

extension QuickEdit {
    var captureProcess:pid_t? {
        #if KODO_TEST
        // A generated screenshot has a synthetic owner. Do not inspect the
        // user's frontmost process or race with real chat switches in tests.
        return 123
        #else
        return NSWorkspace.shared.frontmostApplication?.processIdentifier
        #endif
    }
    @objc func selectArea(){chooseArea("select")}
    func chooseArea(_ tool:String){
        guard ["select","ink","comment"].contains(tool) else{return}
        guard ready,!gettingArea,window.attachedSheet==nil else {return}
        web.evaluateJavaScript("InPlace.busy()"){[weak self] busy,_ in
            guard let self=self,self.ready,!self.gettingArea,self.window.attachedSheet==nil,NSApp.modalWindow==nil else{return}
            guard busy as? Bool==false else{
                self.bringForward()
                self.web.evaluateJavaScript("toast('Finish this edit before choosing another area.')")
                return
            }
            guard DisplayCapture.allowed else {self.blockedCapture();return}
            guard self.confirmSessionEnd(replacing:true) else{return}
            self.beginArea(tool)
        }
    }
    func beginArea(_ tool:String){
        capsule.pauseForCapture()
        pet.hide()
        let restore=window.isVisible
        gettingArea=true
        tuck()
        let previous=captureProcess
        let primary=NSScreen.screens.first?.frame.maxY ?? 0
        for screen in NSScreen.screens {
            let panel=OverlayPanel(contentRect:screen.frame,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
            panel.level = .screenSaver
            panel.isOpaque=false;panel.backgroundColor = .clear;panel.hasShadow=false
            panel.collectionBehavior=[.fullScreenAuxiliary,.moveToActiveSpace]
            panel.hidesOnDeactivate=false;panel.isReleasedWhenClosed=false
            let view=AreaView(frame:NSRect(origin:.zero,size:screen.frame.size))
            view.finish={[weak self] rect in
                self?.finishArea(rect,screen:screen,top:primary,restore:restore,previous:previous,tool:tool)
            }
            panel.contentView=view
            areaPanels.append(panel)
            panel.orderFrontRegardless();panel.makeFirstResponder(view)
        }
        (areaPanels.first(where:{$0.frame.contains(NSEvent.mouseLocation)}) ?? areaPanels.first)?.makeKey()
    }
    func finishArea(_ rect:NSRect?,screen:NSScreen,top:CGFloat,restore:Bool,previous:pid_t?,tool:String="select"){
        guard !areaPanels.isEmpty else{return}
        areaPanels.forEach{$0.orderOut(nil)}
        areaPanels.removeAll()
        guard let rect=rect, Placement.valid(rect,on:screen.frame) else{
            if pet.owner != nil { pet.restore() }
            gettingArea=false;if restore {bringForward()} else {capsule.cancelCapture();refreshCommands()};return
        }
        let frame=screen.frame
        let displayID=CaptureRegion.id(of:screen)
        Task { @MainActor in
            do {
                try await Task.sleep(nanoseconds:150_000_000)
                guard NSScreen.screens.contains(screen),screen.frame==frame,CaptureRegion.id(of:screen)==displayID,
                      NSScreen.screens.first?.frame.maxY==top,
                      captureProcess==previous else {throw TransferError.canceled}
                #if KODO_TEST
                guard let uri=fixtureCapture else {throw TransferError.canceled}
                #else
                guard let displayID=displayID else {throw CaptureProblem.changed}
                let target=CaptureRegion(frame:frame,rect:rect,id:displayID,top:top)
                let image=try await DisplayCapture.read(target,previous:previous)
                guard let bytes=NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:]) else {throw TransferError.invalid}
                let uri=try Still.url(bytes)
                #endif
                try await display(uri,at:rect)
                if tool=="comment" || tool=="ink" {runAction(tool)}
                if pet.owner != nil {pet.restore()}
            }catch{
                if pet.owner != nil {pet.restore()}
                gettingArea=false
                if restore {bringForward()} else {capsule.cancelCapture();refreshCommands()}
                #if KODO_TEST
                print("Fixture capture failed",error)
                #else
                captureFailure(error)
                #endif
            }
        }
    }
}
