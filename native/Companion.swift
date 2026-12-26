import AppKit
import QuartzCore

// Frame numbers refer to the single transparent Ante atlas, ten tiles per row.
enum AnteGesture:CaseIterable {
    case rest, helmet, dash, paper, draw
    var frames:Range<Int>{
        switch self {
        case .rest: return 0..<48
        case .helmet: return 48..<88
        case .dash: return 88..<164
        case .paper: return 164..<212
        case .draw: return 212..<230
        }
    }
    var rate:Double {self == .rest ? 12 : self == .draw ? 42 : 25}
    func frame(at seconds:Double)->Int{
        let offset=Int(max(0,seconds)*rate)
        return frames.lowerBound + (self == .rest ? offset % frames.count : min(offset,frames.count-1))
    }
}

@MainActor final class FloatingArt:NSView {
    private(set) var sheet:NSImage?
    private(set) var gesture:AnteGesture = .rest
    private(set) var frameIndex=0
    // The source artwork draws to the right. Keep the same dominant side
    // through the idle, draw and return poses, including in reduced motion.
    var facesLeft=false {didSet{if facesLeft != oldValue {needsDisplay=true}}}
    private var since=0.0, due=0.0
    private var previous:AnteGesture?
    private var start=NSPoint.zero
    private var origin=NSPoint.zero
    private var moved=false
    private var held=false
    var click:(()->Void)?
    var reposition:(()->Void)?
    func load(_ resources:URL) {
        guard let atlas=NSImage(contentsOf:resources.appendingPathComponent("Ante.png")),
              atlas.size.width*23 == atlas.size.height*10 else {return}
        sheet=atlas
        play(.rest)
    }
    func play(_ action:AnteGesture,at now:TimeInterval=CACurrentMediaTime()){
        gesture=action; since=now; due=now+Double.random(in:26...59)
        if action != .rest && action != .draw {previous=action}
        show(action.frames.lowerBound)
    }
    private func show(_ frame:Int){
        guard frame != frameIndex else{return}
        frameIndex=frame;needsDisplay=true
    }
    override func acceptsFirstMouse(for event:NSEvent?)->Bool {true}
    override func accessibilityPerformPress()->Bool{click?();return true}
    override func mouseDown(with event:NSEvent){
        start=NSEvent.mouseLocation; origin=window?.frame.origin ?? .zero;moved=false;held=true
        play(.rest)
    }
    override func mouseDragged(with event:NSEvent){
        let p=NSEvent.mouseLocation
        let dx=p.x-start.x,dy=p.y-start.y
        if !moved && hypot(dx,dy)<4{return}
        moved=true
        window?.setFrameOrigin(NSPoint(x:origin.x+dx,y:origin.y+dy))
        reposition?()
    }
    override func mouseUp(with event:NSEvent){held=false;if !moved{click?()}else{reposition?()}}
    func advance(at now:TimeInterval,quiet:Bool,reduce:Bool){
        if reduce || held || (quiet && gesture != .draw) {
            if gesture != .rest || frameIndex != 0 {play(.rest,at:now)}
            due=now+35
            return
        }
        if gesture != .rest && now-since >= Double(gesture.frames.count)/gesture.rate {
            play(.rest,at:now)
        }
        if gesture == .rest && now>=due {
            let idle:[AnteGesture]=[.helmet,.helmet,.dash,.paper]
            play(idle.filter{$0 != previous}.randomElement() ?? .helmet,at:now)
        }
        show(gesture.frame(at:now-since))
    }
    override func draw(_ rect:NSRect){
        guard let image=sheet else{
            NSImage(systemSymbolName:"viewfinder",accessibilityDescription:"Capture")?.draw(in:bounds.insetBy(dx:14,dy:14))
            return
        }
        NSGraphicsContext.saveGraphicsState()
        defer { NSGraphicsContext.restoreGraphicsState() }
        if facesLeft, let ctx=NSGraphicsContext.current?.cgContext {
            ctx.translateBy(x:bounds.minX+bounds.maxX,y:0)
            ctx.scaleBy(x:-1,y:1)
        }
        NSGraphicsContext.current?.imageInterpolation = .high
        let w=image.size.width/10,h=image.size.height/23
        let slice=NSRect(x:CGFloat(frameIndex%10)*w,y:CGFloat(22-frameIndex/10)*h,width:w,height:h)
        image.draw(in:bounds,from:slice,operation:.sourceOver,fraction:1)
    }
}

@MainActor final class DeskPet:NSObject {
    let art=FloatingArt(frame:NSRect(x:0,y:0,width:80,height:80))
    let panel=NSPanel(contentRect:NSRect(x:0,y:0,width:80,height:80),styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    let tray=NSPanel(contentRect:NSRect(x:0,y:0,width:332,height:50),styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    weak var owner:QuickEdit?
    var timer:Timer?
    let snap=NSButton(), demo=NSButton()
    let resume=NSButton(), remove=NSButton()
    func setup(_ app:QuickEdit, resources:URL, show:Bool){
        owner=app
        for p in [panel,tray]{
            p.backgroundColor = .clear;p.isOpaque=false;p.hasShadow=false;p.hidesOnDeactivate=false;p.isReleasedWhenClosed=false
            p.level = .floating;p.collectionBehavior=[.fullScreenAuxiliary,.canJoinAllSpaces,.ignoresCycle]
        }
        art.load(resources)
        panel.contentView=art
        art.setAccessibilityElement(true)
        art.setAccessibilityRole(.button)
        art.setAccessibilityLabel("Ante Companion tools")
        art.toolTip="Ante · Click for tools · Drag to move"
        art.click={[weak self] in self?.toggle()}
        art.reposition={[weak self] in self?.place()}
        let glass=NSVisualEffectView(frame:NSRect(x:0,y:0,width:332,height:50))
        glass.blendingMode = .behindWindow;glass.material = .popover;glass.state = .active;glass.wantsLayer=true
        glass.layer?.cornerRadius=22;glass.layer?.masksToBounds=true;glass.layer?.borderWidth=0.7
        glass.layer?.borderColor=NSColor.white.withAlphaComponent(0.38).cgColor
        tray.contentView=glass;tray.hasShadow=true
        func add(_ button:NSButton,_ title:String,_ icon:String,_ action:Selector,_ x:CGFloat,_ width:CGFloat,_ label:String){
            button.frame=NSRect(x:x,y:6,width:width,height:38)
            button.title=title;button.toolTip=label;button.setAccessibilityLabel(label)
            button.bezelStyle = .inline;button.isBordered=false;button.font=NSFont.systemFont(ofSize:13,weight:.medium)
            button.image=NSImage(systemSymbolName:icon,accessibilityDescription:label)
            button.imagePosition=title.isEmpty ? .imageOnly:.imageLeading;button.target=self;button.action=action
            glass.addSubview(button)
        }
        add(snap," New session","viewfinder",#selector(snapshot),4,120,"New session")
        add(demo," Sample","photo",#selector(example),124,86,"Try Field notes")
        add(resume," Resume","play",#selector(resumeEdit),124,86,"Resume session")
        add(remove,"","trash",#selector(deleteEdit),210,39,"Delete session")
        add(NSButton(),"","sparkles",#selector(next),249,39,"Play a gesture")
        add(NSButton(),"","xmark",#selector(collapse),288,39,"Collapse")
        refreshActions()
        timer=Timer.scheduledTimer(timeInterval:1.0/30,target:self,selector:#selector(step),userInfo:nil,repeats:true)
        timer?.tolerance=0.005
        resetPosition()
        if show {panel.orderFrontRegardless()}
    }
    func resetPosition(){
        guard let r=NSScreen.main?.visibleFrame else{return}
        panel.setFrameOrigin(NSPoint(x:r.maxX-122,y:r.minY+68));place()
    }
    static func placement(_ pet:NSRect,on screen:NSRect)->NSRect{
        let w=min(332,screen.width-8)
        let right=pet.midX>screen.midX
        let x=right ? pet.minX-w:pet.maxX
        let fits=x>=screen.minX && x+w<=screen.maxX
        let y=fits ? pet.midY-25:(pet.midY>screen.midY ? pet.minY-52:pet.maxY+2)
        return NSRect(x:min(max(fits ? x:pet.midX-w/2,screen.minX),screen.maxX-w),
                      y:min(max(y,screen.minY),screen.maxY-50),width:w,height:50)
    }
    // On a narrow display the tray can sit above or below the pet.
    // Aim toward New session, including when the tray itself is centered.
    static func facesLeft(_ pet:NSRect,tray:NSRect,button:NSRect)->Bool{
        tray.minX + button.midX * tray.width / 332 < pet.midX
    }
    func place(){
        guard let r=panel.screen?.visibleFrame ?? NSScreen.main?.visibleFrame else{return}
        let frame=Self.placement(panel.frame,on:r)
        art.facesLeft=Self.facesLeft(panel.frame,tray:frame,button:snap.frame)
        tray.setFrame(frame,display:true)
        tray.contentView?.bounds=NSRect(x:0,y:0,width:332,height:50)
    }
    func keepOnScreen(){
        if !NSScreen.screens.contains(where:{$0.visibleFrame.intersects(panel.frame)}){resetPosition()}
        place()
    }
    var motionsOff:Bool {UserDefaults.standard.bool(forKey:"AnteQuietCompanion")}
    @objc func toggleMotion(){
        UserDefaults.standard.set(!motionsOff,forKey:"AnteQuietCompanion")
        art.play(.rest);owner?.refreshCommands()
    }
    @objc func step(){
        guard panel.isVisible else{return}
        let quiet=tray.isVisible || owner?.anchor != nil || owner?.gettingArea == true
        art.advance(at:CACurrentMediaTime(),quiet:quiet,reduce:motionsOff || NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
    }
    func refreshActions(){
        let empty=owner?.anchor==nil
        demo.isHidden = !empty;resume.isHidden=empty
        let enabled=owner?.ready==true && owner?.gettingArea==false
        snap.isEnabled=enabled;demo.isEnabled=enabled
        resume.isEnabled=enabled && !empty
        remove.isEnabled=enabled && !empty
    }
    func toggle(){
        if tray.isVisible{collapse();return}
        place();refreshActions()
        tray.alphaValue=1
        tray.orderFrontRegardless()
        guard !motionsOff,!NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,
              let layer=tray.contentView?.layer else{return}
        art.play(.draw)
        // Reveal outwards from the character without moving the buttons' hit areas.
        let reveal=CAShapeLayer()
        let r=layer.bounds
        reveal.frame=r
        let stacked=tray.frame.minY>=panel.frame.maxY || tray.frame.maxY<=panel.frame.minY
        let startX=stacked ? min(max(panel.frame.midX-tray.frame.minX,1),r.width-1) : (art.facesLeft ? r.maxX-1 : 1)
        let startY=stacked ? r.midY : r.midY + (layer.isGeometryFlipped ? 17 : -17)
        let first=CGRect(x:startX-1,y:startY-2,width:2,height:4)
        let last=r.insetBy(dx:-2,dy:-2)
        let animation=CABasicAnimation(keyPath:"path")
        animation.fromValue=CGPath(roundedRect:first,cornerWidth:1,cornerHeight:1,transform:nil)
        reveal.path=CGPath(roundedRect:last,cornerWidth:20,cornerHeight:20,transform:nil)
        animation.toValue=reveal.path;animation.duration=0.21
        animation.timingFunction=CAMediaTimingFunction(name:.easeOut)
        layer.mask=reveal
        // Start as the katana turns out of its sheath, before the tip reaches the edge.
        animation.beginTime=reveal.convertTime(CACurrentMediaTime(),from:nil)+8/AnteGesture.draw.rate
        animation.fillMode = .backwards
        reveal.add(animation,forKey:"draw")
    }
    @objc func collapse(){
        tray.contentView?.layer?.mask=nil;tray.orderOut(nil);art.play(.rest)
    }
    @objc func next(){
        collapse()
        guard !motionsOff,!NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,owner?.anchor==nil else{return}
        art.play([AnteGesture.helmet,.dash,.paper].randomElement() ?? .helmet)
    }
    @objc func snapshot(){
        collapse()
        guard let k=owner,k.ready,!k.gettingArea else{return}
        k.selectArea()
    }
    @objc func resumeEdit(){collapse();owner?.bringForward()}
    @objc func deleteEdit(){collapse();owner?.deleteSession()}
    @objc func example(){collapse();owner?.fieldExample()}
    func hide(){collapse();panel.orderOut(nil)}
    func restore(){panel.orderFrontRegardless()}
}
extension QuickEdit {
    @objc func findPet(){pet.resetPosition();pet.restore()}
    @objc func cyclePet(){pet.next()}
    @objc func hidePet(){pet.hide()}
}
