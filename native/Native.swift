import AppKit
import WebKit
import Carbon.HIToolbox

@main struct NativeCheck {
    // Simulate filtering at the receiver, using only the named board. The host
    // can't know which attachments a third party retained after a paste.
    @MainActor static func receiverMatrix(_ capsule:PasteCapsule,_ files:[URL],_ board:NSPasteboard,
                                          _ expected:Data,_ prompt:String,_ out:URL) throws {
        let count=board.changeCount
        let payload=[expected,Data(prompt.utf8)]
        let initial=try files.map{try Data(contentsOf:$0)}
        guard initial==payload else{throw TransferError.invalid}
        var report=[[String:Any]]()
        for accepts in [[0,1],[0],[1],[]] {
            for draft in ["","Existing draft"] {
                let source=NSTextView(),destination=NSTextView()
                source.string="Source draft"
                destination.string=draft
                // Selection changes after preparation. Read only the chosen files.
                var received=[Int:Data]()
                for i in accepts {received[i]=try Data(contentsOf:files[i])}
                let first=received.count==2 && received[0]==expected && received[1]==payload[1]
                guard first==(accepts.count==2) else{throw TransferError.invalid}
                if received[0]==nil {
                    guard let drag=capsule.prepareDrag() else{throw TransferError.invalid}
                    defer{drag.finish(accepted:false)}
                    guard drag.urls.count==1 else{throw TransferError.invalid}
                    received[0]=try Data(contentsOf:drag.urls[0])
                }
                if received[1]==nil {
                    guard let drag=capsule.prepareTextDrag(),let text=drag.string(forType:.string),
                          drag.data(forType:.png)==nil else{throw TransferError.invalid}
                    received[1]=Data(text.utf8)
                }
                guard board.changeCount==count,source.string=="Source draft",destination.string==draft,
                      received.count==2,received[0]==expected,received[1]==payload[1] else{throw TransferError.invalid}
                report.append(["prefilled":!draft.isEmpty,"acceptedIndices":accepts,
                               "firstComplete":first,"offeredMissingParts":2-accepts.count,"live":false])
            }
        }
        let data=try JSONSerialization.data(withJSONObject:report,options:[.prettyPrinted,.sortedKeys])
        try data.write(to:out.appendingPathComponent("receiver-matrix.json"),options:.withoutOverwriting)
    }
    @MainActor static func main(){
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        let k=QuickEdit()
        // The app never becomes the delegate in this test. All native clipboard
        // operations use a temporary named pasteboard, never the user's board.
        let pb=NSPasteboard.withUniqueName()
        k.board=pb
        let args=CommandLine.arguments
        let panel=URL(fileURLWithPath:args[1]), image=URL(fileURLWithPath:args[2]), out=URL(fileURLWithPath:args[3])
        k.setup(panel,show:false)
        k.pet.panel.alphaValue=0
        k.pet.setup(k,resources:panel.deletingLastPathComponent(),show:false)
        precondition(k.pet.art.sheet != nil && !k.pet.panel.isVisible)
        precondition(k.pet.panel.styleMask.contains(.nonactivatingPanel))
        let art=k.pet.art
        let all=AnteGesture.allCases.flatMap{$0.frames}
        precondition(all == Array(0..<230))
        for gesture in AnteGesture.allCases {
            art.play(gesture,at:1)
            art.advance(at:1.22,quiet:false,reduce:false)
            precondition(gesture.frames.contains(art.frameIndex) && art.frameIndex>gesture.frames.lowerBound)
            art.advance(at:1.23,quiet:false,reduce:true)
            precondition(art.frameIndex==0)
        }
        art.play(.dash,at:1)
        art.advance(at:1.3,quiet:true,reduce:false)
        precondition(art.frameIndex==0)
        art.advance(at:66,quiet:false,reduce:false)
        precondition(art.gesture != .rest)
        art.play(.rest)
        print("PASS  Masked Ante · 230 frames, idle, gesture interruption and reduced motion")
        for r in [NSRect(x:-1720,y:240,width:1720,height:1040),NSRect(x:1600,y:-1180,width:880,height:1150),NSRect(x:0,y:0,width:320,height:620)] {
            for x in [r.minX,r.midX-40,r.maxX-80] {
                for y in [r.minY,r.midY-40,r.maxY-80] {
                    let pet=NSRect(x:x,y:y,width:80,height:80)
                    let tray=DeskPet.placement(pet,on:r)
                    precondition(r.contains(tray) && !tray.intersects(pet))
                    let left=DeskPet.facesLeft(pet,tray:tray,button:k.pet.snap.frame)
                    if tray.maxX<=pet.minX {precondition(left)}
                    else if tray.minX>=pet.maxX {precondition(!left)}
                    else {precondition(left == (x != r.minX))}
                }
            }
        }
        print("PASS  Ante Companion and 27 glass toolbar placements")
        // Render a real unsheathing frame at 2x and locate the blade tip.
        let original=art.facesLeft
        art.play(.draw,at:1)
        art.advance(at:1+12.5/AnteGesture.draw.rate,quiet:true,reduce:false)
        precondition(art.frameIndex==224)
        for left in [true,false] {
            art.facesLeft=left
            let rep=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:160,pixelsHigh:160,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
            NSGraphicsContext.saveGraphicsState()
            let ctx=NSGraphicsContext(bitmapImageRep:rep)!
            NSGraphicsContext.current=ctx
            ctx.cgContext.clear(CGRect(x:0,y:0,width:160,height:160))
            ctx.cgContext.scaleBy(x:2,y:2)
            art.draw(art.bounds)
            NSGraphicsContext.restoreGraphicsState()
            let name=left ? "blade-left.png" : "blade-right.png"
            try! rep.representation(using:.png,properties:[:])!.write(to:out.appendingPathComponent(name))
            func tipPixels(_ edge:Range<Int>)->Int{
                var total=0
                // The scabbard also reaches the border above row 120.
                for y in 120...124 {for x in edge {
                    if (rep.colorAt(x:x,y:y)?.alphaComponent ?? 0)>0.45 {total+=1}
                }}
                return total
            }
            let l=tipPixels(0..<16),r=tipPixels(144..<160)
            precondition(left ? (l>10 && r==0) : (r>10 && l==0))
        }
        art.facesLeft=original
        art.play(.rest)
        print("PASS  Rendered blade reaches only the button side in both directions")
        k.window.alphaValue=0;k.strip.alphaValue=0
        k.window.ignoresMouseEvents=true;k.strip.ignoresMouseEvents=true
        k.window.orderFront(nil)
        k.window.makeFirstResponder(k.web)
        Task { @MainActor in
            do{
                try await run(k,pb,image,out)
                try await pairedMemory(k,pb,out)
                pb.releaseGlobally()
                print("PASS  Isolated native WebKit session finished")
                exit(0)
            }catch{
                print("FAIL",error)
                pb.releaseGlobally()
                exit(1)
            }
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+90){print("FAIL  Native timeout");exit(1)}
        app.run()
    }
    @MainActor static func run(_ k:QuickEdit,_ pb:NSPasteboard,_ image:URL,_ out:URL) async throws{
        let memory=out.appendingPathComponent("private/Projects.json")
        var projects=ProjectBook()
        let one=Project(id:UUID(),name:"Journal",goal:"Keep labels level.",rules:"Use even gaps.",share:true,learn:true)
        let two=Project(id:UUID(),name:"Poster",goal:"Use asymmetry.",rules:"Private guidance",share:false,learn:false)
        projects.select(one);projects.noteMove();projects.noteMove()
        try projects.save(at:memory)
        projects=try ProjectBook.load(at:memory)
        try verify(projects.current?.moves==2 && projects.current?.canSuggest==false,"Reload keeps the approved project and two counts without a suggestion")
        projects.noteMove()
        try verify(projects.current?.canSuggest==true && projects.current?.rules==one.rules,"Repeated behavior only proposes a preference")
        projects.resolve(accept:true)
        try projects.save(at:memory)
        projects=try ProjectBook.load(at:memory)
        try verify(projects.current?.guidance.contains(Project.suggestion)==true,"Explicit acceptance updates project guidance across reload")
        projects.select(two);projects.noteMove()
        try verify(projects.current?.guidance=="" && projects.current?.moves==0,"Other project is private with independent tracking disabled")
        projects.forget()
        try projects.save(at:memory)
        projects=try ProjectBook.load(at:memory)
        try verify(projects.current==nil && projects.list.count==1 && projects.list.first?.id==one.id,"Forgetting one project preserves the other and removes selection")
        try verify(ReviewRole.effective(.position,.color,.manual) == .manual &&
                   ReviewRole.effective(.position,.color,nil) == .color &&
                   ReviewRole.effective(.position,nil,nil) == .position,"Trial, project and personal assignments resolve in order")
        do {
            _=try await SyntheticReview.run(.position,kind:"image")
            throw TransferError.invalid
        } catch SyntheticReview.Failure.unsupported {
            try verify(true,"Text-only review refuses an image before connecting")
        }
        var modes=projects
        try verify(modes.effectiveMode == .partner,"New and legacy books default to Design Partner")
        modes.personalMode = .assistant
        var directed=one;directed.creativeMode = .director
        modes.select(directed)
        try modes.save(at:memory)
        modes=try ProjectBook.load(at:memory)
        try verify(modes.effectiveMode == .director && modes.personalMode == .assistant,"Project creative mode overrides personal mode after reload")
        modes.select(two)
        try verify(modes.effectiveMode == .assistant && modes.current?.guidance=="","Private project inherits the personal mode without sharing rules")
        modes.active=one.id;modes.forget()
        try verify(modes.effectiveMode == .assistant && modes.list.first?.id==two.id,"Forgetting a project removes its creative mode")
        let allowed=["contrast","fit"]
        let request=try SyntheticReview.rankRequest(allowed,.partner)
        var orders=[[String]]()
        let same=try await SyntheticReview.confirmedRank(allowed,.partner){flags,role in
            guard role == .partner else{throw TransferError.invalid}
            orders.append(flags)
            return "fit"
        }
        try verify(orders==[allowed,Array(allowed.reversed())] && same=="fit","Qwen must choose the same issue in both orders")
        var called=0
        do {
            _=try await SyntheticReview.confirmedRank(allowed,.director){flags,_ in called+=1;return flags[0]}
            throw TransferError.invalid
        } catch SyntheticReview.Failure.disagreement {
            try verify(called==2,"List-position bias produces no recommendation")
        }
        called=0
        do {
            _=try await SyntheticReview.confirmedRank(allowed,.director){_,_ in called+=1;return "other"}
            throw TransferError.invalid
        } catch SyntheticReview.Failure.unexpected {
            try verify(called==1,"Reject unmeasured output before a second request")
        }
        let stopAfterFirst=Task{
            try await SyntheticReview.confirmedRank(allowed,.partner){flags,_ in
                if flags != allowed {throw TransferError.invalid}
                withUnsafeCurrentTask{$0?.cancel()}
                return "fit"
            }
        }
        do {_=try await stopAfterFirst.value;throw TransferError.invalid}
        catch is CancellationError {try verify(true,"Canceled order check stops before sending again")}
        let userInput=(request["messages"] as? [[String:String]])?.last?["content"]
        try verify(userInput=="contrast, fit","Only confirmed issue categories are model inputs")
        for invalid in [[],["crop"],["fit","fit"],["type","Send private text"],["crop","tone"]] {
            do{_=try SyntheticReview.rankRequest(invalid,.director);throw TransferError.invalid}
            catch SyntheticReview.Failure.unsupported {}
        }
        let pick=try SyntheticReview.decodeRank(#"{"pick":"fit"}"#,allowed:allowed)
        try verify(pick=="fit","Rank parser accepts only a measured concern")
        for bad in [#"{"pick":"repair"}"#,#"{"pick":"fit","command":"apply"}"#,"change font"] {
            let chosen=try? SyntheticReview.decodeRank(bad,allowed:allowed)
            try verify(chosen==nil,"Unexpected model output cannot alter a design")
        }
        if ProcessInfo.processInfo.environment["ANTE_LOCAL_SYNTHETIC"]=="1" {
            let suggestion=try await SyntheticReview.rank(allowed,.partner)
            try verify(allowed.contains(suggestion),"Real on-device review returned a permitted issue from a synthetic pair")
        }
        var isolated=projects
        var first=one;first.design=DesignPreferences(hug:true,tracking:1.25)
        isolated.select(first);isolated.noteMove();isolated.noteMove();isolated.noteMove()
        isolated.resolve(accept:false)
        try isolated.save(at:memory)
        isolated=try ProjectBook.load(at:memory)
        try verify(isolated.current?.canSuggest==false && isolated.current?.design?.tracking==1.25 && isolated.current?.guidance.contains("1.25 px")==true,"Saved design defaults and dismissal survive reload")
        var hidden=two;hidden.design=DesignPreferences(hug:true,tracking:2)
        isolated.select(hidden);isolated.noteMove()
        try verify(isolated.current?.guidance=="" && isolated.current?.moves==0,"Private spacing stays out and learning off records no moves")
        isolated.active=one.id
        try verify(isolated.current?.design?.tracking==1.25 && isolated.current?.resolved==true,"Switching back restores scoped defaults")
        try projects.save(at:memory)
        let view=k.web!
        var eventID=0
        func js(_ code:String) async throws -> Any? {
            try await withCheckedThrowingContinuation { continuation in
                view.callAsyncJavaScript(code,arguments:[:],in:nil,in:.page){ result in
                    switch result {
                    case .success(let value): continuation.resume(returning:value)
                    case .failure(let error): continuation.resume(throwing:error)
                    }
                }
            }
        }
        func verify(_ ok:Bool,_ label:String)throws{
            guard ok else {print("FAIL  "+label);throw TransferError.invalid}
            print("PASS  "+label)
        }
        func wait(_ expr:String,attempts:Int=125) async throws {
            for _ in 0..<attempts{
                if (try? await js("return !!("+expr+")")) as? Bool == true {return}
                try await Task.sleep(nanoseconds:65_000_000)
            }
            let status=try? await js("return [window.logs,document.querySelector('#sharedHint')?.textContent,document.querySelector('#toast')?.textContent, current().capture?.width,Picker.status().status,document.visibilityState,document.hasFocus(),document.activeElement?.id,drag?.mode,tool,window.gridTrace?.slice(-22),Select.members().length]")
            print("Timed out",expr,status as Any,"window",k.window.isVisible,k.window.isOnActiveSpace,k.window.occlusionState.contains(.visible))
            throw TransferError.busy
        }
        func screenshot(_ name:String)async throws{
            let still=try await view.takeSnapshot(configuration:nil)
            guard let data=still.tiffRepresentation, let png=NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:])
              else{throw TransferError.invalid}
            try png.write(to:out.appendingPathComponent(name+".png"))
        }
        func tap(_ selector:String) async throws {
            // A dialog can still have a width during the first frame of a
            // window restore. Wait for its center to really take a hit.
            try await wait("""
            (()=>{
              const t=document.querySelector('\(selector)');
              if(document.visibilityState!=='visible'||!t?.offsetWidth||t.disabled)return false;
              const b=t.getBoundingClientRect();
              return t.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
            })()
            """)
            _=try await js("await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));return true")
            let r=try await js("const b=document.querySelector('"+selector+"').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];") as! [Double]
            let pos=NSPoint(x:r[0],y:view.frame.height-r[1])
            try await pointer(k.window,pos)
        }
        try await wait("window.kodoTransfer && document.readyState==='complete' && $('trySample')")
        _=try await js("window.logs=[];for(const e of ['click','pointerdown','pointerup'])document.addEventListener(e,event=>logs.push((event.target.id||event.target.dataset.quick||event.target.tagName)+' '+event.isTrusted+' '+event.type+' '+Math.round(event.clientX)+','+Math.round(event.clientY)),true);window.addEventListener('error',e=>logs.push(e.message));await document.fonts.ready;return true")
        try verify(try await js("return kodoHost.sourceState().mac&&!current().capture&&document.querySelectorAll('[data-transfer]').length===2") as? Bool==true,"App starts empty with paste and area buttons")
        try await tap("#intake [data-transfer=capture]")
        for _ in 0..<50 {
            if k.fixtureAreaRequests>0{break}
            try await Task.sleep(nanoseconds:10_000_000)
        }
        let clearForArea=try await js("return !sheet.open&&!current().capture") as? Bool
        try verify(k.fixtureAreaRequests==1 && !k.gettingArea && k.anchor==nil && clearForArea==true,
                   "Capture area routes once without a blocking file preview or live capture")
        let unit=k.pet
        func renderStudy(_ view:NSView,_ name:String)throws {
            guard let rep=view.bitmapImageRepForCachingDisplay(in:view.bounds) else{throw TransferError.invalid}
            view.cacheDisplay(in:view.bounds,to:rep)
            guard let data=rep.representation(using:.png,properties:[:]) else{throw TransferError.invalid}
            try data.write(to:out.appendingPathComponent(name+".png"))
        }
        unit.refreshActions()
        try verify(unit.snap.isEnabled && unit.resume.isHidden && !unit.demo.isHidden && !unit.remove.isEnabled,"New session and sample before the first edit")
        try verify(OverlayKeys.label(active:false,failed:true).hasPrefix("Retry") &&
                   OverlayKeys.label(active:false,failed:false).hasPrefix("Enable") &&
                   OverlayKeys.label(active:true,failed:false).hasPrefix("Pause"),
                   "The shortcut menu distinguishes failure, deliberate pause and registered keys")
        k.gettingArea=true;unit.refreshActions()
        k.routeShortcut(1);k.routeShortcut(2)
        try verify(k.areaPanels.isEmpty && !unit.tray.isVisible,"Shortcut callbacks cannot create a second overlay during capture")
        try verify(!unit.snap.isEnabled && !unit.demo.isEnabled,"Disable tools while capturing")
        k.gettingArea=false;unit.refreshActions()
        try renderStudy(unit.tray.contentView!,"Start")
        try verify(k.window is OverlayPanel && k.window.level == .floating &&
            k.window.styleMask.contains(.nonactivatingPanel) && !k.window.styleMask.contains(.titled) &&
            !k.window.isOpaque && !k.window.hasShadow,"Borderless transparent overlay")
        try verify(k.strip.styleMask.contains(.nonactivatingPanel) && !k.strip.isOpaque,"Separate white strip and no full-screen backdrop")
        for screen in [NSRect(x:-1280,y:-180,width:1280,height:864),NSRect(x:1490,y:0,width:320,height:200),
                       NSRect(x:125,y:-760,width:390,height:232),NSRect(x:40,y:1040,width:900,height:680)] {
            let selection=NSRect(x:screen.minX+7,y:screen.minY+9,width:260,height:180)
            let pet=NSRect(x:screen.maxX-80,y:screen.minY,width:80,height:80)
            let bubble=Placement.bubble(in:screen,avoiding:pet)
            try verify(screen.contains(bubble) && bubble.width>=316 && !pet.intersects(bubble) &&
                       screen.contains(Placement.bar(selection,in:screen)) &&
                       screen.contains(Placement.bubble(in:screen,avoiding:nil)),
                       "All bubble actions and toolbar fit a simulated \(Int(screen.width)) point display")
            let bounds=CaptureRegion(frame:screen,rect:selection,id:55,top:900)
            for scale:CGFloat in [1,2] {
                let raster=bounds.local.applying(.init(scaleX:scale,y:scale))
                let back=NSRect(x:screen.minX+raster.minX/scale,y:screen.maxY-raster.maxY/scale,
                                width:raster.width/scale,height:raster.height/scale)
                try verify(back==selection && Placement.displayRect(bounds.global,primaryTop:900)==selection,
                           "Simulated \(Int(scale))x crop round-trips with an offset screen origin")
            }
        }
        for screen in [NSRect(x:-1720,y:240,width:1720,height:1040),NSRect(x:1600,y:-1180,width:880,height:1150)] {
            let rect=NSRect(x:screen.minX+4,y:screen.minY+4,width:450,height:320)
            let top=NSRect(x:screen.maxX-460,y:screen.maxY-322,width:450,height:320)
            let bar=Placement.bar(rect,in:screen),other=Placement.bar(top,in:screen)
            try verify(screen.contains(bar) && !bar.intersects(rect) && screen.contains(other) && !other.intersects(top),"Strip avoids edges on offset display")
            let crop=CaptureRegion(frame:screen,rect:rect,id:55,top:900)
            try verify(crop.local==CGRect(x:4,y:screen.height-324,width:450,height:320),"Display-local crop uses the dragged monitor and top-left points")
            try verify(crop.accepts(crop.global,layer:0,visible:true,owner:333,own:222) &&
                       !crop.accepts(crop.global,layer:-1,visible:true,owner:333,own:222) &&
                       !crop.accepts(crop.global,layer:0,visible:false,owner:333,own:222) &&
                       !crop.accepts(crop.global,layer:0,visible:true,owner:222,own:222) &&
                       !crop.accepts(crop.global.offsetBy(dx:480,dy:0),layer:0,visible:true,owner:333,own:222),
                       "Capture includes visible artwork and excludes the desktop, Companion, hidden and unrelated windows")
            let flipped=Placement.displayRect(rect,primaryTop:900)
            try verify(flipped.origin.x==rect.minX && flipped.minY==900-rect.maxY,"Global Y inversion keeps X and negative offsets")
            try verify(!Placement.valid(NSRect(x:rect.minX,y:rect.minY,width:20,height:20),on:screen),"Tiny crop rejected")
        }
        // Synthetic lettering, no screenshot permissions or user content.
        let pale=NSImage(size:NSSize(width:760,height:200),flipped:false){r in
            NSColor(calibratedRed:0.987,green:0.978,blue:0.96,alpha:1).setFill();r.fill()
            let attrs:[NSAttributedString.Key:Any]=[.font:NSFont.boldSystemFont(ofSize:49),.foregroundColor:NSColor.white]
            ("Field notes" as NSString).draw(at:NSPoint(x:42,y:75),withAttributes:attrs)
            return true
        }
        guard let paleBytes=pale.tiffRepresentation else{throw TransferError.invalid}
        let paleJSON=await Task.detached{Recognition.analyze(paleBytes)}.value
        let paleResult=try JSONDecoder().decode(Recognition.Result.self,from:Data(paleJSON.utf8))
        try verify(paleResult.lines.filter{$0.guess.lowercased().contains("field notes")}.count==1,
                   "White lettering on cream resolves to one line without duplicate OCR")
        let data=try Data(contentsOf:image),uri=try Still.read(image)
        try verify(uri.hasPrefix("data:image/png;base64,") && (try? Still.url(Data("invalid".utf8)))==nil,"Local source validated")
        pb.clearContents();pb.setData(data,forType:.png)
        let pasted=try Still.pasted(pb)
        try verify(uri==pasted,"Named pasteboard returns the original PNG")
        let screen=NSScreen.main!
        let rect=OverlayPanel.frame(in:screen.visibleFrame,preferred:NSSize(width:591,height:362))
        k.tuck()
        k.areaPanels=[NSPanel()]
        k.gettingArea=true
        k.finishArea(nil,screen:screen,top:screen.frame.maxY,restore:false,previous:nil)
        try verify(!k.gettingArea && !k.window.isVisible && k.anchor==nil,"Cancel leaves no new screen or capture")
        k.pet.owner=nil
        k.fixtureCapture=uri
        k.areaPanels=[NSPanel()]
        k.gettingArea=true
        k.finishArea(rect,screen:screen,top:NSScreen.screens[0].frame.maxY,restore:false,previous:k.captureProcess)
        try await wait("current().capture?.width===1182 && Picker.status().status==='ready' && art.clientWidth===591 && cam.z===0.5")
        try verify(k.window.isVisible && k.strip.isVisible && k.stripReady && k.strip.parent==k.window && k.window.frame==rect,"Only the selected rectangle and toolbar visible")
        _=try await js("await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));return true")
        try verify(try await js("return InPlace.active()&&tool==='select'&&cam.z===0.5&&cam.x===0&&cam.y===0&&art.getBoundingClientRect().top===0&&$('bar').offsetHeight===0") as? Bool==true,"Retina artwork aligned with no canvas margins")
        try await screenshot("Mac-in-place")
        let capturedVersion=k.contextVersion
        for _ in 0..<5 {
            k.routeShortcut(2)
            try verify(!k.window.isVisible && !k.strip.isVisible && k.anchor==rect,"Editor callback tucks the single toolbar with its capture")
            k.routeShortcut(2)
            try verify(k.window.isVisible && k.strip.isVisible && k.strip.parent==k.window && k.contextVersion==capturedVersion,
                       "Editor callback restores the same capture and toolbar")
        }
        try await wait("!InPlace.busy()")
        try verify(try await js("return current().capture?.width===1182 && cam.z===.5") as? Bool==true,"Repeated callback preserves the original frame and zoom")
        func pointer(_ window:NSWindow,_ point:NSPoint,delta:CGFloat=0)async throws{
            // Simulate a pointer arriving at each control. WebKit can otherwise
            // route a later click to the last hovered node following a window restore.
            eventID+=1
            let movement:[NSEvent.EventType]=delta==0 ? [.mouseMoved,.leftMouseDown,.leftMouseUp] : [.mouseMoved,.leftMouseDown,.leftMouseDragged,.leftMouseUp]
            for type in movement{
                let pos=NSPoint(x:point.x+((type == .leftMouseDown || type == .mouseMoved) ? 0:delta),y:point.y)
                let event=NSEvent.mouseEvent(with:type,location:pos,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
                  windowNumber:window.windowNumber,context:nil,eventNumber:eventID,clickCount:type == .mouseMoved ? 0:1,pressure:type == .leftMouseDown ? 1:0)!
                if type == .mouseMoved { (window.contentView as? WKWebView)?.mouseMoved(with:event) }
                else {window.sendEvent(event)}
                try await Task.sleep(nanoseconds:100_000_000)
            }
        }
        func action(_ name:String)async throws{
            let script="(()=>{const b=document.querySelector('[data-id="+name+"]').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()"
            let r=try await k.stripView.evaluateJavaScript(script) as! [Double]
            try await pointer(k.strip,NSPoint(x:r[0],y:k.strip.frame.height-r[1]))
        }
        let savedRevision=try await js("return doc.revision") as? Int
        try await action("ante")
        try await wait("Ante.active && $('anteMode')?.value==='partner'")
        try await screenshot("Mac-Ante")
        _=try await js("$('anteMode').value='director';$('anteMode').dispatchEvent(new Event('change'));$('anteBack').click();return true")
        try await wait("!Ante.active")
        if ProcessInfo.processInfo.environment["ANTE_LOCAL_SYNTHETIC"]=="1" {
            _=try await js("""
              window.syntheticBefore=JSON.stringify(current().items);
              const o=object('image','Synthetic button',-9,64,144,36,{opacity:1,
                design:{mode:'pill',tone:'#faf7ed',base:'#faf7ed',ink:'#ffffff',label:'Synthetic',weight:700,family:'Hanken'}});
              current().items.push(o);Select.assign([o]);return true;
            """)
            try await action("ante")
            try await wait("Ante.active && $('anteRank') && !$('anteLocal').hidden")
            _=try await js("$('anteRank').scrollIntoView({block:'center'});return true")
            try await tap("#anteRank")
            try await wait("$('anteRank')?.textContent==='Show first check' && document.querySelector('#anteRows .ac-choice')",attempts:620)
            try await screenshot("Mac-Local-Choice")
            try await tap("#anteRank")
            try await wait("document.activeElement.matches('.ac-choice')")
            try await screenshot("Mac-Local-Focus")
            let localAnswer=try await js("""
              const unchanged=JSON.stringify(current().items.slice(0,-1))===window.syntheticBefore;
              const pinned=$('anteRows').querySelector('li b').textContent.includes('edge');
              const picked=$('anteResult').textContent.includes('Qwen');
              $('anteBack').click();Select.assign([]);current().items.pop();paint();
              return unchanged && pinned && picked && JSON.stringify(current().items)===window.syntheticBefore;
            """) as? Bool
            try verify(localAnswer==true,"Native star and review button reached Qwen on this Mac, kept the crop first and left the fixture untouched")
        }
        let checkedRevision=try await js("return doc.revision") as? Int
        try verify(savedRevision != nil && savedRevision==checkedRevision && k.book.effectiveMode == .partner,"Mode experiment closes without editing the capture or saving a preference")
        try await action("zoom")
        try await wait("Lens.armed")
        _=try await js("Lens.key(new KeyboardEvent('keydown',{key:'1'}),'1');return true")
        try await wait("cam.z===1")
        try await action("zoom")
        try await wait("!Lens.armed&&cam.z===0.5")
        try verify(k.window.frame==rect,"Zoom and full resolution keep the selected area anchored")
        k.tuck()
        k.pet.owner=k
        unit.refreshActions()
        try verify(unit.snap.isEnabled && !unit.resume.isHidden && unit.remove.isEnabled && unit.demo.isHidden,"New session, resume and delete stay distinct")
        try renderStudy(unit.tray.contentView!,"Session")
        unit.resumeEdit()
        try verify(k.window.isVisible && k.anchor==rect,"Resume uses the same mockup")
        k.routeShortcut(2)
        try verify(!k.window.isVisible && k.anchor==rect,"Show or hide tucks this edit")
        k.routeShortcut(2)
        try verify(k.window.isVisible && k.anchor==rect,"Show or hide restores this edit")
        try await action("ink")
        try await wait("tool==='ink'")
        try verify(k.anchor==rect,"Draw reaches the active mockup")
        try await action("inside")
        try await wait("tool==='inside'")
        try await action("select")
        try await wait("tool==='select'")
        try await action("expand")
        try await wait("!InPlace.active()&&art.clientWidth!==591")
        try await action("expand")
        try await wait("InPlace.active()&&art.clientWidth===591")
        try verify(k.window.frame==rect,"Expand and restore return to the selected area")
        try await action("comment")
        try await wait("tool==='comment'")
        try await tap("#art")
        try await wait("$('commentBox').open")
        _=try await js("$('commentBody').value='Reduce this gap';$('commentBody').dispatchEvent(new Event('input'));return true")
        try await screenshot("Mac-comment")
        k.tuck();k.bringForward()
        try await wait("$('commentBody').value==='Reduce this gap'&&$('commentBox').open")
        try verify(k.window.isVisible,"Resume preserves the unfinished comment")
        try await tap("#addComment")
        try await wait("Changes.marks(current()).length===1")
        k.runAction("review")
        try await wait("$('replyText')?.value.includes('Reduce this gap')&&!$('saveReply').disabled")
        _=try await js("$('markedTab').click();return true")
        try await screenshot("Mac-comment-review")
        _=try await js("$('cancelReview').click();return true")
        try await wait("!sheet.open")
        _=try await js("step(false);setTool('select');return true")
        try verify(try await js("return current().items.length===1") as? Bool==true,"Undo removes one complete comment")
        _=try await js("""
        const p={x:462,y:335};
        if(!TypeEditor.flat(Picker.candidate(p),p,'word'))throw new Error('Word missing');
        const field=$('inlineType');field.value='Payouts';field.dispatchEvent(new Event('input',{bubbles:true}));
        return true
        """)
        try verify(try await js("return !$('typeLayout').hidden&&document.querySelectorAll('[data-flow]').length===3&&$('typeTracking').type==='number'") as? Bool==true,"Text layout and spacing are available in the native editor")
        try await screenshot("Mac-type-flow")
        let faceCount=try await js("return localFaces.length") as? Int ?? 0
        print("Renderable local families beyond built-ins",faceCount)
        try verify(faceCount>8,"The offline WebKit editor can render additional local font families")
        try await tap("#browseType")
        try await wait("$('fontLibrary').open&&$('fontResults').children.length===fonts.length")
        try await screenshot("Mac-fonts")
        try verify(try await js("""
        const choice=localFaces.includes('Avenir Next')?'Avenir Next':localFaces[0];
        const search=$('fontSearch');search.value=choice;search.dispatchEvent(new Event('input'));
        const row=[...$('fontResults').children].find(o=>o.dataset.face===choice);
        if(!row)return false;
        row.click();
        return !$('fontLibrary').open&&inlineLayer.font===choice&&inlineLayer.explicitFont===true;
        """) as? Bool==true,"Choose a searchable Mac family for the replacement")
        try await tap("#typeDone")
        try await wait("!InPlace.busy()&&current().items.some(o=>o.text==='Payouts')")
        try verify(try await js("""
        const item=current().items.find(o=>o.text==='Payouts');
        KD.validateCopy(snapshot());
        if(!TypeEditor.open(item))return false;
        const input=$('inlineType');
        input.value='Another name';input.dispatchEvent(new Event('input'));
        const retained=item.font===inlineLayer.font&&localFaces.includes(item.font);
        $('typeCancel').click();
        return retained&&item.text==='Payouts'&&(await Review.packet()).text.includes(item.font);
        """) as? Bool==true,"Rewriting keeps the selected family and the reviewed instructions include it")
        k.runAction("review")
        try await wait("$('copyImage')&&!$('copyImage').disabled&&$('attachment').naturalWidth===1182")
        let current=try await js("return $('attachment').src") as! String
        let expected=try Still.png(current)
        try verify(try await js("return $('replyText').value.includes('Payouts')&&$('appendDraft').hidden&&$('saveSet')&&!$('saveSet').disabled") as? Bool==true,"Manual return with updated wording and no draft control")
        try await screenshot("Mac-review")
        try await tap("#copyImage")
        try await wait("$('returnStatus').textContent.includes('copied')")
        try verify(pb.data(forType:.png)==expected&&data != expected,"Copy image uses the exact edited review PNG")
        _=try await js("$('replyText').value+=' Extra instruction.';$('replyText').dispatchEvent(new Event('input'));$('copyPrompt').click();return true")
        let text=try await js("return $('replyText').value") as! String
        try await wait("$('returnStatus').textContent.includes('Prompt copied')")
        try verify(pb.string(forType:.string)==text&&text.hasSuffix(" Extra instruction."),"Copy prompt uses only reviewed text")
        let url=try Still.files([current],text,in:out)
        let actual=try Data(contentsOf:url.appendingPathComponent("Kodo-clean.png"))
        let saved=try String(contentsOf:url.appendingPathComponent("prompt.txt"),encoding:.utf8)
        let names=try FileManager.default.contentsOfDirectory(atPath:url.path)
        try verify(actual==expected&&text==saved&&names.count==2,"Selected-folder output matches, original excluded")
        let marked=try Still.files([current,uri],text,in:out)
        let fileNames=try FileManager.default.contentsOfDirectory(atPath:marked.path)
        try verify(Set(fileNames)==Set(["prompt.txt","Kodo-clean.png","Kodo-direction.png"]),"Two-image package restricted to three fixed names")
        let bad=try? Still.files([current,"not an image"],text,in:out)
        try verify(bad==nil&&((try? Still.text("  "))==nil),"Malformed images and blank prompts rejected")
        let longPrompt=String(repeating:"🦉",count:11254),suffix=String(repeating:"x",count:1492)
        let exact=try Still.preparedText(longPrompt,suffix)
        try verify(exact==longPrompt+suffix && exact.utf16.count==24000,"Prompt and guidance exactly fit the transfer limit")
        do {
            _ = try Still.preparedText(longPrompt,suffix+"x")
            try verify(false,"Prompt over the combined transfer limit rejected")
        }catch TransferError.instructionsTooLong {
            try verify(true,"Specific combined limit error, including non-BMP characters")
        }
        try verify(try await js("return await kodoTransfer.receive('invalid')") as? Bool==false,"Open review resists a second incoming item")
        _=try await js("$('cancelReview').click();return true")
        try await wait("!sheet.open")
        k.book=try ProjectBook.load(at:memory)
        k.memoryFile=memory
        projects.select(one);k.store(projects)
        // Work on an authored text layer inside this disposable WebKit view.
        try verify(try await js("""
        const item=current().items.find(o=>o.text==='Payouts');
        if(!item||item.kind!=='text')return false;
        Select.assign([item]);return true
        """) as? Bool==true,"Heading test selects an authored text layer")
        try await action("ante")
        try await wait("$('anteApprove') && Ante.headingSnapshot()")
        let denied=try? await k.handle(["op":"approveHeading","context":k.contextVersion,"requestId":UUID().uuidString])
        let afterDenial=try ProjectBook.load(at:memory)
        try verify(denied==nil && afterDenial.current?.heading==nil,"No heading is saved without confirmation")
        k.allowFixtureApproval=true
        _=try await js("$('anteApprove').click();return true")
        try await wait("!Ante.active")
        k.allowFixtureApproval=false
        let savedHeading=try ProjectBook.load(at:memory)
        try verify(savedHeading.current?.heading?.text=="Payouts" && savedHeading.current?.headingVersion==1,
                   "Explicit approval survives disk reload and binds one layer")
        k.book=try ProjectBook.load(at:memory)
        try await action("ante")
        try await wait("$('anteHeading') && !$('anteHeading').hidden")
        try verify(try await js("return $('anteHeading').textContent.includes('matches the approved wording')") as? Bool==true,
                   "The approved heading matches after a second reload")
        let selection=try await k.headingSelection()
        var unicode=one
        unicode.heading=HeadingRule(document:selection.document,board:selection.board,capture:selection.capture,
                                    layer:selection.layer,text:"Café")
        unicode.headingVersion=1
        let equivalent=HeadingSelection(document:selection.document,board:selection.board,capture:selection.capture,
            layer:selection.layer,text:"Cafe\u{301}",mode:"partner",revision:selection.revision,generation:selection.generation)
        let different=try equivalent.compare(project:unicode,epoch:1,requestID:UUID().uuidString)
        try verify(different["status"] as? String=="different","Canonical Unicode equivalents preserve distinct source bytes")
        let tokenBeforeHide=k.headingToken
        k.tuck();k.bringForward()
        try await wait("!Ante.active && !$('anteHeading')")
        try verify(tokenBeforeHide != k.headingToken,"Hide and return retires heading authorization in flight")
        try await action("ante")
        try await wait("$('anteHeading') && !$('anteHeading').hidden")
        let initialContext=k.contextVersion
        var namesake=two
        namesake.name=one.name
        var switched=savedHeading
        switched.select(namesake)
        k.store(switched)
        try await wait("!Ante.active")
        try await action("ante")
        try await wait("$('anteApprove') && Ante.headingSnapshot()")
        let absent=try? await k.handle(["op":"checkHeading","context":k.contextVersion,"requestId":UUID().uuidString])
        try verify(absent==nil,"A different project with the same name cannot retrieve the heading")
        let approved=selection.approval
        namesake.heading=HeadingRule(document:approved.document,board:approved.board,capture:approved.capture,
                                   layer:approved.layer,text:"Join the list")
        namesake.headingVersion=1
        var paired=savedHeading
        paired.select(namesake)
        paired.select(savedHeading.current!)
        k.store(paired)
        try await wait("!Ante.active")
        try await action("ante")
        try await wait("$('anteHeading') && !$('anteHeading').hidden")
        let oldRequest=try? await k.handle(["op":"checkHeading","context":initialContext,"requestId":UUID().uuidString])
        try verify(oldRequest==nil,"Switching back to a project does not revive the old check")
        // A peer forgets the heading after this editor already showed it.
        var peer=try ProjectBook.load(at:memory)
        var withdrawn=peer.current!
        withdrawn.heading=nil
        withdrawn.headingVersion=2
        peer.select(withdrawn)
        let beforePeer=k.contextVersion
        try peer.save(at:memory)
        let replay=try? await k.handle(["op":"checkHeading","context":beforePeer,"requestId":UUID().uuidString])
        try verify(replay==nil,"A fresh request detects a peer withdrawal on disk")
        try await wait("!Ante.active && !$('anteHeading')")
        try verify(try await js("return Select.members()[0].text==='Payouts'") as? Bool==true,
                   "Peer withdrawal removes the visible comparison without editing the layer")
        try verify(k.contextVersion != beforePeer && k.book.current?.heading==nil,
                   "Peer withdrawal retires the current context")
        // A separate stale copy still has the old wording when saving a preference.
        k.book=paired
        var stalePreferences=paired
        stalePreferences.personalMode = .director
        k.store(stalePreferences)
        let reread=try ProjectBook.load(at:memory)
        try verify(reread.current?.heading==nil && k.book.current?.heading==nil &&
                   reread.current?.headingVersion==2,"A stale preferences save cannot restore forgotten wording")
        var survivors=reread
        survivors.active=namesake.id
        k.store(survivors)
        try await action("ante")
        try await wait("$('anteHeading')?.textContent.includes('Join the list')")
        try verify(try await js("return Select.members()[0].text==='Payouts'") as? Bool==true,
                   "Second project retains its own reminder without applying it")
        k.store(savedHeading)
        try await action("ante")
        try await wait("$('anteHeading') && !$('anteHeading').hidden")
        _=try await js("const m=$('anteMode');m.value='director';m.dispatchEvent(new Event('change'));return true")
        try await wait("$('anteHeading') && !$('anteHeading').hidden")
        let currentSelection=try await k.headingSelection()
        try verify(currentSelection.generation>selection.generation && currentSelection.mode=="director",
                   "Changing mode requires a fresh measured selection")
        _=try await js("$('anteClose').click();Select.members()[0].text='Pay outs';return true")
        try await action("ante")
        try await wait("$('anteHeading') && !$('anteHeading').hidden")
        try verify(try await js("""
        const text=$('anteHeading').textContent;
        return text.includes('Pay outs') && text.includes('Payouts') && text.includes('Approved hero heading') && Select.members()[0].text==='Pay outs'
        """) as? Bool==true,"Approved and selected wording appear without replacing the edit")
        try await screenshot("Mac-heading")
        _=try await js("Select.assign([]);return true")
        try await wait("!Ante.active && !$('anteHeading')")
        try verify(try await js("""
        const a=current().items.find(o=>o.text==='Pay outs');
        const other={...a,id:crypto.randomUUID(),text:'Purchase'};
        current().items.push(other);Select.assign([other]);return true
        """) as? Bool==true,"A different object in the same project can still be selected")
        try await action("ante")
        try await wait("$('anteApprove') && Ante.headingSnapshot()")
        let wrong=try? await k.handle(["op":"checkHeading","context":k.contextVersion,"requestId":UUID().uuidString])
        try verify(wrong==nil,"A fresh request for a purchase label cannot return the hero heading")
        _=try await js("""
        $('anteClose').click();current().items.pop();
        const a=current().items.find(o=>o.text==='Pay outs');a.text='Payouts';Select.assign([a]);return true;
        """)
        try await action("ante")
        try await wait("$('anteHeading') && !$('anteHeading').hidden")
        _=try await js("const a=Select.members()[0];edit(()=>{a.text='Payouts today'});return true")
        try await wait("!Ante.active && !$('anteHeading')")
        try await action("ante")
        try await wait("$('anteHeading')?.textContent.includes('Payouts today')")
        _=try await js("step(false);return true")
        try await wait("!Ante.active && !$('anteHeading')")
        try verify(try await js("const a=current().items.find(o=>o.text==='Payouts');if(!a)return false;Select.assign([a]);return true") as? Bool==true,
                   "Undo clears the comparison and restores the selected wording")
        try await action("ante")
        try await wait("$('anteHeading') && !$('anteHeading').hidden")
        let granted=k.contextVersion
        try k.changeHeading(nil,context:granted)
        try await wait("!Ante.active && !$('anteHeading')")
        let forgotten=try ProjectBook.load(at:memory)
        try verify(forgotten.current?.heading==nil && forgotten.current?.headingVersion==2 &&
                   k.contextVersion != granted,"Forget removes the heading, advances authority and clears the panel")
        let lateHeading=try? await k.handle(["op":"checkHeading","context":granted,"requestId":UUID().uuidString])
        try verify(lateHeading==nil,"Withdrawn heading request cannot be replayed")
        k.book=try ProjectBook.load(at:memory)
        try await action("ante")
        try await wait("$('anteApprove') && Ante.headingSnapshot()")
        let afterReload=try? await k.handle(["op":"checkHeading","context":k.contextVersion,"requestId":UUID().uuidString])
        try verify(afterReload==nil,"A second reload cannot recover a forgotten heading")
        _=try await js("$('anteClose').click();return true")
        projects=forgotten
        let oldVersion=k.contextVersion
        func reviewedPair(_ prompt:String,wrongSize:Bool=false) async throws -> [String:Any] {
            guard let img=NSBitmapImageRep(data:expected),
                  let token=try await k.handle(["op":"contextVersion","preparePair":true]) as? String
                else{throw TransferError.invalid}
            let w=img.pixelsWide+(wrongSize ? 1:0),h=img.pixelsHigh
            let digest=PairApproval.digest(token,w,h,false,false,true,current,prompt)
            let approval:[String:Any]=["width":w,"height":h,"digest":digest]
            return ["op":"packet","context":token,"text":prompt,"image":current,"marked":false,
                    "movedLabel":true,"custom":false,"approval":approval]
        }
        let priorPair=try await reviewedPair("Prior project")
        let brief=try await k.handle(["op":"creativeContext"]) as? [String:Any]
        try verify(brief?["context"] as? String==oldVersion && brief?["personal"] as? String=="partner" && brief?.count==3,
                   "Creative context never includes project name, text or private rules")
        try await action("ante")
        try await wait("Ante.active && !!$('anteMode')")
        projects.select(two);k.store(projects)
        try await wait("!Ante.active")
        let expired=try? await k.handle(["op":"rankDesign","context":oldVersion,"flags":["fit","crop"],"mode":"partner"])
        try verify(expired==nil,"Switching projects closes a check and blocks stale model dispatch")
        let prior=pb.changeCount
        let stale=try? await k.handle(priorPair)
        try verify(stale==nil && pb.changeCount==prior,"A project change refuses an in-flight paste without touching the clipboard")
        projects.select(one);k.store(projects)
        // The edit and Undo above advanced the revision. A previously
        // customized instruction must remain blocked until confirmed.
        let beforeReview=pb.changeCount
        try await action("done")
        try await wait("$('toast').textContent.includes('Check your instructions in Review')")
        try verify(k.capsule.panel?.isVisible != true && pb.changeCount==beforeReview,
                   "Done refuses stale custom instructions after Undo without changing the pasteboard")
        k.runAction("review")
        try await wait("$('keepPrompt') && !$('keepPrompt').hidden && $('attachment').naturalWidth===1182")
        try verify(try await js("return $('replyText').value") as? String==text,"Review preserves custom wording for confirmation")
        _=try await js("$('keepPrompt').click();$('cancelReview').click();return true")
        try await wait("!sheet.open")
        let staging=out.appendingPathComponent("PairStaging",isDirectory:true)
        try FileManager.default.createDirectory(at:staging,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        k.capsule.fixtureRoot=staging
        for seconds in [TransferLease.grace,TransferLease.dragGrace] {
            let candidate=try AttachmentFiles(expected,instructions:text,root:staging)
            candidate.finish(accepted:true,lifetime:seconds)
            candidate.advanceTestClock(to:seconds-0.01)
            try verify(try Data(contentsOf:candidate.urls[0])==expected && Data(contentsOf:candidate.urls[1])==Data(text.utf8),
                       "Private files readable through \(seconds) second receiver grace")
            candidate.advanceTestClock(to:seconds)
            try verify(candidate.urls.allSatisfy{!FileManager.default.fileExists(atPath:$0.path)},
                       "Clock retired both files at \(seconds) seconds")
        }
        try await action("done")
        for _ in 0..<100 {
            if k.capsule.panel?.isVisible==true{break}
            try await Task.sleep(nanoseconds:30_000_000)
        }
        try verify(k.capsule.panel?.isVisible==true && !k.window.isVisible && !k.strip.isVisible,"Done replaces the editor with the paste bubble")
        // Use only the named board. Verify the disk bytes a file receiver
        // opens, independently of what the bubble claims is on the clipboard.
        func readPair(_ board:NSPasteboard,_ prompt:String,reviewed:Data?=nil) throws -> [URL] {
            let reviewedImage=reviewed ?? expected
            guard let items=board.pasteboardItems,items.count==2,
                  items.allSatisfy({$0.types.contains(.fileURL) && !$0.types.contains(.string) &&
                      !$0.types.contains(.png) && !$0.types.contains(.html) && !$0.types.contains(.rtfd)}),
                  let files=board.readObjects(forClasses:[NSURL.self],options:[.urlReadingFileURLsOnly:true]) as? [URL],
                  files.map({$0.lastPathComponent})==["Kodo-edited.png","instructions.txt"] else{throw TransferError.invalid}
            let directory=files[0].deletingLastPathComponent()
            let fm=FileManager.default
            guard files[1].deletingLastPathComponent()==directory,
                  try fm.contentsOfDirectory(atPath:directory.path).sorted()==["Kodo-edited.png","instructions.txt"],
                  try fm.attributesOfItem(atPath:directory.path)[.posixPermissions] as? Int==0o700,
                  try Data(contentsOf:files[0])==reviewedImage,reviewedImage != data,
                  try Data(contentsOf:files[1])==Data(prompt.utf8) else{throw TransferError.invalid}
            for f in files {
                guard try fm.attributesOfItem(atPath:f.path)[.posixPermissions] as? Int==0o600 else{throw TransferError.invalid}
            }
            return files
        }
        let initial=try readPair(pb,text)
        try verify(pb.string(forType:.string)==nil && pb.data(forType:.png)==nil,
                   "Done publishes two file URLs with exactly the reviewed PNG and UTF-8 instructions, original excluded")
        try receiverMatrix(k.capsule,initial,pb,expected,text,out)
        try verify(try readPair(pb,text)==initial,"Four receiver filters and two draft states preserve independent drag recovery")
        let samples=out.appendingPathComponent("CopyBoth",isDirectory:true)
        try FileManager.default.createDirectory(at:samples,withIntermediateDirectories:false)
        for f in initial {try FileManager.default.copyItem(at:f,to:samples.appendingPathComponent(f.lastPathComponent))}
        let button=k.capsule.panel?.contentView?.subviews.compactMap{$0 as? NSButton}.first{$0.title=="Copy both"}
        guard let button=button else{throw TransferError.invalid}
        k.capsule.pauseForCapture()
        try verify(k.capsule.prepareDrag(both:true)==nil,"Hidden bubble cannot prepare a file-pair drag")
        k.capsule.cancelCapture()
        try verify(try readPair(pb,text)==initial,"Cancelling capture keeps both prepared attachments")
        if let body=k.capsule.panel?.contentView {try renderStudy(body,"Bubble")}
        let pairBoard=NSPasteboard.withUniqueName()
        defer {pairBoard.releaseGlobally()}
        let pairVersion=pb.changeCount
        guard let pairDrag=k.capsule.prepareDrag(both:true),pairBoard.writeObjects(pairDrag.items) else{throw TransferError.invalid}
        let dragged=try readPair(pairBoard,text)
        pairDrag.finish(accepted:false)
        try verify(dragged != initial && !FileManager.default.fileExists(atPath:dragged[0].deletingLastPathComponent().path)
                    && pb.changeCount==pairVersion && (try readPair(pb,text))==initial,
                   "Dragging both files is independent and cancelling it leaves Copy both intact")
        try verify(k.capsule.publish(.rich),"Previous editable rich-text copy remains available")
        try verify(pb.pasteboardItems?.count==1 && pb.data(forType:.png)==expected && pb.string(forType:.string)==text,"One named pasteboard item carries the exact edited PNG and custom text")
        let html=pb.string(forType:.html) ?? ""
        try verify(html.contains(expected.base64EncodedString()) && NSImage(pasteboard:pb) != nil && pb.data(forType:.tiff) != nil,"Both native image and HTML readers get the edited image")
        let draft=NSTextView(frame:NSRect(x:0,y:0,width:500,height:200))
        draft.isRichText=true;draft.importsGraphics=true
        let before="Keep my draft.\n"
        draft.string=before
        draft.setSelectedRange(NSRange(location:before.utf16.count,length:0))
        try verify(pb.data(forType:.rtfd) != nil && pb.data(forType:.fileURL)==nil &&
                   draft.readSelection(from:pb),"One native rich-text paste with no file path on the clipboard")
        var attachments=[NSTextAttachment]()
        draft.textStorage?.enumerateAttribute(.attachment,in:NSRange(location:0,length:draft.string.utf16.count)){ value,_,_ in
            if let a=value as? NSTextAttachment {attachments.append(a)}
        }
        try verify(attachments.count==1 && attachments[0].fileWrapper?.regularFileContents==expected &&
                   draft.string==before+"\u{fffc}\n"+text,"Native draft keeps existing text, one exact screenshot and one copy of the directions")
        let copyVersion=pb.changeCount
        let drop=NSPasteboard.withUniqueName()
        defer {drop.releaseGlobally()}
        guard let directions=k.capsule.prepareTextDrag() else{throw TransferError.invalid}
        try verify(drop.writeObjects([directions]) && drop.string(forType:.string)==text &&
                   drop.data(forType:.fileURL)==nil && drop.data(forType:.png)==nil && drop.data(forType:.html)==nil &&
                   pb.changeCount==copyVersion,"Drag instructions alone preserves the PNG and the clipboard")
        drop.clearContents()
        guard let drag=k.capsule.prepareDrag() else{throw TransferError.invalid}
        defer {drag.remove()}
        try verify(drop.writeObjects(drag.items) && drop.string(forType:.string)==nil &&
                   drop.data(forType:.png)==expected,"Drag provides image data without repeating instructions")
        let files=drop.readObjects(forClasses:[NSURL.self],options:[.urlReadingFileURLsOnly:true]) as? [URL]
        let content=try Data(contentsOf:drag.urls[0])
        let mode=try FileManager.default.attributesOfItem(atPath:drag.urls[0].path)[.posixPermissions] as? Int
        try verify(files==[drag.urls[0]] && content==expected && mode==0o600 && pb.changeCount==copyVersion,
                   "File drop carries the same private PNG and leaves the combined paste untouched")
        drag.finish(accepted:true,lifetime:0.05)
        try verify(FileManager.default.fileExists(atPath:drag.urls[0].path),"Dropped PNG stays available to an asynchronous receiver")
        for _ in 0..<40 {
            if !FileManager.default.fileExists(atPath:drag.urls[0].path){break}
            try await Task.sleep(nanoseconds:10_000_000)
        }
        guard let cancelled=k.capsule.prepareDrag() else{throw TransferError.invalid}
        cancelled.finish(accepted:false)
        try verify(drag.urls[0] != cancelled.urls[0] && !FileManager.default.fileExists(atPath:drag.urls[0].deletingLastPathComponent().path)
                   && !FileManager.default.fileExists(atPath:cancelled.urls[0].deletingLastPathComponent().path),
                   "Cancelled and expired drags leave no temporary screenshot")
        let unsafe=PasteCapsule.richText(expected,"<script>&\n'quoted'")
        try verify(unsafe.contains("&lt;script&gt;&amp;<br>&#39;quoted&#39;") && !unsafe.contains("<script>"),"Rich representation escapes arbitrary instructions")
        try verify(k.capsule.frozenText==text,"Prepared instructions match the actual clipboard")
        k.capsule.pauseForCapture()
        try verify(k.capsule.panel?.isVisible==false && k.capsule.prepareDrag()==nil && k.capsule.prepareTextDrag()==nil,"A second capture hides and disables the previous thumbnail")
        k.capsule.cancelCapture()
        try verify(k.capsule.panel?.isVisible==true && k.capsule.frozenText==text,"Cancel restores the original package unchanged")
        try verify(k.capsule.publish(.image) && pb.data(forType:.rtfd)==nil && pb.data(forType:.html)==nil && pb.string(forType:.string)==nil && pb.data(forType:.png)==expected,"Image-only fallback")
        try verify(k.capsule.publish(.text) && pb.data(forType:.rtfd)==nil && pb.data(forType:.html)==nil && pb.data(forType:.tiff)==nil && pb.data(forType:.png)==nil && pb.string(forType:.string)==text,"Text-only fallback")
        pb.clearContents();pb.setString("other copy",forType:.string)
        let preserved=pb.changeCount
        k.capsule.fixtureRoot=image // an ordinary file, never a directory
        try verify(!k.capsule.publish(.both) && pb.changeCount==preserved && pb.string(forType:.string)=="other copy",
                   "A staging failure never replaces the clipboard with a partial pair")
        k.capsule.fixtureRoot=staging
        button.performClick(nil)
        let again=try readPair(pb,text)
        try verify(initial != again && pb.changeCount != preserved,"Copy both button restores two fresh files after a separate text copy")
        pb.clearContents();pb.setString("other copy",forType:.string)
        k.capsule.checkCounter()
        try verify(k.capsule.replaced,"Notice when another copy replaces the package")
        k.capsule.dismiss()
        try verify(pb.string(forType:.string)=="other copy" && k.capsule.panel?.isVisible==false && k.capsule.prepareDrag()==nil,"Dismiss preserves a later clipboard change and retires the thumbnail")
        k.bringForward()
        for kind in ["wording","empty","replacement","dimensions","marks","missing","ownership","newer"] {
            let approved=try await reviewedPair("Move this label.",wrongSize:kind=="dimensions")
            var altered=approved
            switch kind {
            case "wording":altered["text"]="Stale instructions"
            case "empty":altered["image"]="data:image/png;base64,"
            case "replacement":altered["image"]="data:image/png;base64,"+data.base64EncodedString()
            case "marks":altered["marked"]=true
            case "missing":altered.removeValue(forKey:"approval")
            case "ownership":pb.clearContents();pb.setString("Later copy",forType:.string)
            case "newer":_=try await reviewedPair("Later Done")
            default:break
            }
            let count=pb.changeCount
            let rejected=try? await k.handle(altered)
            let replay=try? await k.handle(approved)
            try verify(rejected==nil && replay==nil && pb.changeCount==count && k.capsule.frozenText==nil,
                       "Rejects \(kind) and consumed receipt without replacing clipboard")
        }
        _=try await k.handle(try await reviewedPair("Move this label."))
        let guided=try readPair(pb,"Move this label."+one.guidance)
        try verify(k.book.current?.moves==1,"Only opted-in project guidance accompanies generated instructions")
        k.bringForward()
        try verify(pb.pasteboardItems?.isEmpty != false && (try Data(contentsOf:guided[0]))==expected &&
                   (try Data(contentsOf:guided[1]))==Data(("Move this label."+one.guidance).utf8),
                   "Resume clears the owned URLs and allows an in-flight paste to finish reading both files")
        button.performClick(nil)
        try verify(pb.pasteboardItems?.isEmpty != false,"Hidden bubble cannot restore a retired attachment")
        _=try await k.handle(try await reviewedPair("Dismiss."))
        let dismissed=try readPair(pb,"Dismiss."+one.guidance)
        k.capsule.dismiss()
        try verify(pb.pasteboardItems?.isEmpty != false && !FileManager.default.fileExists(atPath:dismissed[0].deletingLastPathComponent().path),
                   "Explicit dismissal clears both files and their clipboard references immediately")
        k.bringForward()
        _=try await k.handle(try await reviewedPair("Move it."))
        let repeated=try readPair(pb,"Move it."+one.guidance)
        try verify(k.book.current?.moves==1,"Repeating Done on one capture counts only once")
        let previous=k.contextVersion
        k.areaPanels=[NSPanel()];k.gettingArea=true
        k.finishArea(nil,screen:screen,top:screen.frame.maxY,restore:false,previous:nil)
        try verify(k.contextVersion==previous && k.anchor==rect && k.capsule.frozenText != nil,"Cancel preserves the old session")
        let fieldFile=image.deletingLastPathComponent().appendingPathComponent("Field.png")
        let imported=try QuickEdit.screenshot(fieldFile,in:screen.visibleFrame)
        try verify(screen.visibleFrame.contains(imported.rect) && imported.uri==(try Still.read(fieldFile)),"Open Screenshot preserves source pixels without screen access")
        try await k.display(imported.uri,at:imported.rect)
        try await wait("Picker.status().status==='ready' && doc.boards.length===1 && current().capture.width===810")
        try verify(try await js("return !timeline.state()[0] && !Review.snapshot().length && !Changes.marks(current()).length && Picker.status().regions.some(a=>a.pill)") as? Bool==true,"Fresh session resets history, draft and comments and finds Field notes")
        try verify(k.contextVersion != previous && !k.countedCapture && k.capsule.frozenText==nil,"Earlier Done cannot reach the new session")
        try verify(pb.pasteboardItems?.isEmpty != false,"New session clears the old Kodo clipboard references")
        for _ in 0..<80 {
            if try FileManager.default.contentsOfDirectory(atPath:staging.path).isEmpty {break}
            try await Task.sleep(nanoseconds:10_000_000)
        }
        try verify(try FileManager.default.contentsOfDirectory(atPath:staging.path).isEmpty &&
                   !FileManager.default.fileExists(atPath:repeated[0].deletingLastPathComponent().path),
                   "Replaced and resumed attachment pairs expire after the receiver grace period")
        try verify(try await js("return [...images.keys()].every(k=>k===current().items[0].src)") as? Bool==true,"New session drops earlier cached artwork")
        // Exercise a complete dense drag through the WebKit view. The
        // generated lines intentionally fix OCR geometry for this test.
        let grid=try await js("""
        const c=document.createElement('canvas'),w=c.width=810,h=c.height=608;
        const t=c.getContext('2d');t.fillStyle='#faf8f5';t.fillRect(0,0,w,h);
        t.fillStyle='#111622';t.font='600 14px Arial';t.textBaseline='top';
        window.gridLines=[];
        for(let row=0;row<8;row++){
          const words=[],guesses=[],v=86+row*42;
          for(let j=0;j<12;j++){
            const u=40+j*60,text='A'+String(j+row*12).padStart(3,'0');
            t.fillText(text,u,v);
            words.push([(u+.05)/w,(v+.05)/h,37.9/w,16.9/h]);guesses.push(text);
          }
          gridLines.push({words,guesses,guess:guesses.join(' '),rect:[40/w,v/h,698/w,17/h]});
        }
        return c.toDataURL();
        """) as! String
        try await k.display(grid,at:imported.rect)
        try await wait("!Photo.waiting && current().capture.width===810 && Picker.status().status==='ready' && !Picker.status().regions.some(a=>a.pill)")
        let viewMap=try await js("""
        Photo.install({lines:gridLines});
        const r=art.getBoundingClientRect(),b=current();
        window.gridBase=JSON.stringify(b);
        window.gridTrace=[];
        for(const type of ['pointerdown','pointerup','gotpointercapture','lostpointercapture','pointercancel',
            'blur','focus','visibilitychange','pointermove']){
          window.addEventListener(type,e=>{
            if(e.type==='pointermove'&&!e.buttons)return;
            gridTrace.push([e.type,e.target.id||e.target.nodeName||'window',document.visibilityState,
              tool,drag?.mode||'-',drag?.matches?.length,Select.members().length,Photo.candidates().length].join('/'));
          },true);
        }
        return [r.left+cam.x+b.left*cam.z,r.top+cam.y+b.top*cam.z,cam.z];
        """) as! [Double]
        func sweep(_ x:Double,_ y:Double,_ dx:Double,_ dy:Double,cancel:Bool=false)async throws{
            // Do not start synthetic drags under the closing layer chooser.
            let startX=viewMap[0]+x*viewMap[2],startY=viewMap[1]+y*viewMap[2]
            try await wait("document.visibilityState==='visible' && document.elementFromPoint(\(startX),\(startY))===art")
            _=try await js("await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));return true")
            eventID+=1
            for n in -1...11{
                let phase:NSEvent.EventType=n<0 ? .mouseMoved : n==0 ? .leftMouseDown : n==11 ? .leftMouseUp : .leftMouseDragged
                let t=Double(min(10,max(0,n)))/10.0
                let p=NSPoint(x:viewMap[0]+(x+dx*t)*viewMap[2],y:view.frame.height-viewMap[1]-(y+dy*t)*viewMap[2])
                let e=NSEvent.mouseEvent(with:phase,location:p,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
                    windowNumber:k.window.windowNumber,context:nil,eventNumber:eventID,clickCount:n<0 ? 0:1,pressure:n==0 ? 1:0)!
                if n<0{view.mouseMoved(with:e)}else{k.window.sendEvent(e)}
                try await Task.sleep(nanoseconds:24_000_000)
                if n==0 {try await wait("drag?.kind==='selection'")}
                if cancel && n==10{
                    try await wait("drag?.pairs?.length===96")
                    _=try await js("art.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true")
                }
            }
        }
        let replyGuard=try await js("""
        const accept=(payload,capture)=>{\(QuickEdit.recognitionReply)};
        const id=current().capture.ref,old=JSON.stringify({lines:gridLines.slice(0,2)});
        const pending=JSON.stringify({lines:gridLines}),untouched=()=>JSON.stringify(current())===gridBase;
        if(Photo.candidates().length!==96||accept(old,id)||Photo.candidates().length!==96)return false;
        Photo.begin(current(),true);
        if(accept(old,'other-'+id)||!Photo.waiting||Photo.candidates().length!==0)return false;
        if(!accept(pending,id)||Photo.waiting||accept(old,id))return false;
        return Photo.candidates().length===96&&untouched()&&!timeline.state()[0];
        """)
        try verify(replyGuard as? Bool==true,"Recognition accepts one reply for this capture and ignores a superseded grid")
        try await action("group")
        try await wait("tool==='group'")
        try await sweep(25,70,740,345)
        try await wait("!drag && Select.members().length===96")
        try verify(try await js("return tool==='select'&&JSON.stringify(current())===gridBase&&!timeline.state()[0]") as? Bool==true,
                   "WebKit group selects 96 labels without editing the capture")
        try await tap("[data-quick=members]")
        try await wait("$('layerChooser').open && $('layerChooser').querySelectorAll('[data-member]').length===96")
        try await screenshot("Mac-Group-Layers")
        _=try await js("$('layerChooser').close();return true")
        try await wait("!$('layerChooser').open")
        try await sweep(58,94,18,14,cancel:true)
        try verify(try await js("return !drag&&Select.members().length===96&&JSON.stringify(current())===gridBase&&!timeline.state()[0]") as? Bool==true,
                   "Cancel during a dense Mac drag restores every member and the original pixels")
        try await sweep(58,94,18,14)
        try await wait("!drag && current().items.length===97")
        try verify(try await js("""
        KD.validateCopy(snapshot());
        return current().items.slice(1).every(o=>Math.abs(o.x-o.lift.x-18)<2&&Math.abs(o.y-o.lift.y-14)<2);
        """) as? Bool==true,"Repeated native drag moves all 96 labels together")
        try await screenshot("Mac-Group-Shift")
        try await action("undo")
        try await wait("JSON.stringify(current())===gridBase && !timeline.state()[0]")
        try verify(try await js("""
        const a=Photo.wordAt({x:56,y:94});
        if(!a||!TypeEditor.flat(a,{x:56,y:94},'word'))return false;
        const input=$('inlineType');
        input.value='Beta';input.dispatchEvent(new Event('input'));
        return !!inlineLayer;
        """) as? Bool==true,"One native Undo restores the row and exposes the first word for rewriting")
        try await tap("#typeDone")
        try await wait("!InPlace.busy() && current().items.some(o=>o.text==='Beta')")
        let rewrite=try await js("const p=await Review.packet();return [p.image,p.text]") as! [String]
        let revised=try Still.png(rewrite[0])
        try verify(revised != (try Still.png(grid)) && rewrite[1].contains("Beta") &&
                   rewrite[1].contains("Keep the original typeface") && !rewrite[1].contains("typeface Arial"),
                   "Native wording edit directs the receiver to keep the source type without guessing a family")
        try await action("done")
        for _ in 0..<100{
            if k.capsule.panel?.isVisible==true{break}
            try await Task.sleep(nanoseconds:30_000_000)
        }
        let revisedFiles=try readPair(pb,rewrite[1]+one.guidance,reviewed:revised)
        try verify(revisedFiles.count==2 && k.capsule.panel?.isVisible==true,
                   "The Mac bubble stages the edited lettering PNG and the matching source-type instructions together")
        k.capsule.dismiss()
        if let samples=ProcessInfo.processInfo.environment["PHOTO_EXAMPLES"]{
            let file=URL(fileURLWithPath:samples).appendingPathComponent("canChat.png")
            let chat=try QuickEdit.screenshot(file,in:NSRect(x:0,y:0,width:992,height:732))
            try verify(chat.rect.width==938 && chat.rect.height==588,"Open Screenshot fits a large mockup above the toolbar")
            try await k.display(chat.uri,at:NSRect(x:rect.minX,y:rect.minY,width:chat.rect.width,height:chat.rect.height))
            try await wait("art.clientWidth===938 && !Photo.waiting && !!Photo.wordAt({x:1330,y:790})")
            try verify(k.web.acceptsFirstMouse(for:nil) && k.stripView.acceptsFirstMouse(for:nil),"Both panels accept the first click")
            let label=NSPoint(x:466,y:310)
            try await pointer(k.window,label)
            try await wait("Select.members()[0]?.photo==='word'")
            try await screenshot("Can-word")
            try await tap("[data-quick=style]")
            try await wait("Appearance.active && $('phrase').value.toLowerCase()==='sway'")
            try await screenshot("Can-style")
            try await tap("#appearance header button")
            try await wait("!Appearance.active && !InPlace.busy() && Select.members()[0]?.photo==='word'")
            _=try await js("await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));return true")
            try verify(try await js("return current().items.length===1") as? Bool==true,"Style reads the label locally and cancel keeps original pixels")
            try await pointer(k.window,label,delta:11)
            try await wait("current().items.some(o=>o.lift?.kind==='text'&&o.lift.photoMask&&!o.lift.repair)")
            try verify(try await js("return (await Review.packet()).text.includes('lettering')") as? Bool==true,"Real pointer hit moves masked lettering in a Retina photo")
            try await action("undo")
            try await wait("current().items.length===1")
            try await pointer(k.window,NSPoint(x:470,y:225))
            try await wait("Select.members()[0]?.photo==='subject'")
            try await screenshot("Can-body")
            try verify(try await js("return Select.members()[0].h>690") as? Bool==true,"Body click selects the photo subject")
            let scene=try Still.read(URL(fileURLWithPath:samples).appendingPathComponent("home.png"))
            try await k.display(scene,at:rect)
            try await wait("current().capture.width===1536 && !Photo.waiting && Picker.status().status!=='searching'")
            let nearby=try await js("""
            const parts=[[.536,.60],[.915,.65],[.728,.595]].map(([x,y])=>Picker.candidate({x:x*1536,y:y*1024}));
            return new Set(parts).size===3 && parts.every(a=>a?.photo==='subject' && Picker.makeCut(a,true)?.lift?.photoMask);
            """)
            try verify(nearby as? Bool==true,"Mac mockup separates fruit, leaf and can with editable masks")
        }
        pb.clearContents();pb.setString("separate",forType:.string)
        k.discardSession()
        for _ in 0..<125 {
            if k.ready{break}
            try await Task.sleep(nanoseconds:65_000_000)
        }
        let clean=try await k.web.evaluateJavaScript("!current().capture && !timeline.state()[0] && !Review.snapshot().length")
        try verify(clean as? Bool==true && !k.window.isVisible && k.anchor==nil && k.web !== view && unit.resume.isHidden && unit.snap.isEnabled,"Delete disposes of the editor and offers a new session")
        try verify(k.book.current?.id==one.id && pb.string(forType:.string)=="separate","Delete preserves project memory and a later copy")
        try projectHandoffs(k,pb,out,expected)
    }

    @MainActor static func projectHandoffs(_ k:QuickEdit,_ pb:NSPasteboard,_ out:URL,_ png:Data) throws {
        let file=out.appendingPathComponent("two-scopes/Projects.json")
        let a=Project(id:UUID(),name:"First",goal:"Unique guidance A",rules:"",share:true,learn:true)
        let b=Project(id:UUID(),name:"Second",goal:"Unique guidance B",rules:"",share:true,learn:true)
        var start=ProjectBook()
        start.select(b);start.select(a)
        let initial=k.book,oldFile=k.memoryFile
        k.memoryFile=file
        defer{k.capsule.dismiss();k.memoryFile=oldFile;k.adopt(initial)}
        let clipboard="Later unrelated text"
        func present()throws{
            try start.save(at:file)
            k.adopt(start)
            try k.capsule.present(png,"Move the heading."+a.guidance,owner:k,expectedClipboard:pb.changeCount)
            guard k.capsule.frozenText?.contains(a.goal)==true,pb.pasteboardItems?.count==2 else{throw TransferError.invalid}
        }
        try present()
        var count=start;count.noteMove()
        k.store(count)
        guard k.capsule.frozenText != nil,k.capsule.prepareTextDrag() != nil,k.capsule.publish(.both) else{throw TransferError.invalid}
        print("PASS  An opt-in move count does not retire an approved pair")
        for part in [PasteCapsule.Part.text,.rich,.image] {
            for replaced in [true,false] {
                try present()
                guard k.capsule.publish(part) else{throw TransferError.invalid}
                let version=pb.changeCount
                k.capsule.hide() // Resume editing, keeping a single-part copy.
                k.store(count)
                guard pb.changeCount==version,k.capsule.frozenText==nil else{throw TransferError.invalid}
                if replaced {pb.clearContents();pb.setString(clipboard,forType:.string)}
                let current=pb.changeCount
                var next=count;next.forget();k.store(next)
                let intact=replaced ? pb.changeCount==current && pb.string(forType:.string)==clipboard :
                  pb.pasteboardItems?.isEmpty != false
                guard intact else{
                    print("FAIL  Forget after Resume",part,"replaced",replaced)
                    throw TransferError.invalid
                }
                print("PASS  Forget after Resume",part,"replaced",replaced)
            }
        }
        for reason in ["switch","forget","private","revise","peer","unreadable","own copy"]{
            try present()
            var next=start,entry=a
            if reason != "own copy" {
                pb.clearContents();pb.setString(clipboard,forType:.string)
                k.capsule.checkCounter()
            }
            let owner=pb.changeCount
            switch reason{
            case "switch": next.select(b);k.store(next)
            case "private": entry.share=false;next.select(entry);k.store(next)
            case "revise": entry.goal="Revised";next.select(entry);k.store(next)
            case "peer": next.forget();try next.save(at:file)
            case "unreadable": try Data("invalid".utf8).write(to:file,options:.atomic)
            default: next.forget();k.store(next)
            }
            let drag=k.capsule.prepareDrag(both:true)
            drag?.finish(accepted:false)
            let action=k.capsule.prepareTextDrag() != nil || k.capsule.publish(.both)
            let intact=reason=="own copy" ? pb.pasteboardItems?.isEmpty != false :
              pb.changeCount==owner && pb.string(forType:.string)==clipboard
            guard !action,drag==nil,intact,k.capsule.panel?.isVisible != true,k.capsule.frozenText==nil else{
                print("FAIL  Project handoff",reason,"drag",drag != nil,"copy",action,"clipboard safe",intact)
                throw TransferError.invalid
            }
            print("PASS  Previous bubble retired on",reason)
        }
    }

    // Independent real WebKit windows, one disposable project file. They use
    // the same saved board, without registering shortcuts or reading the screen.
    @MainActor static func pairedMemory(_ first:QuickEdit,_ pb:NSPasteboard,_ out:URL) async throws {
        let second=QuickEdit()
        let url=URL(fileURLWithPath:CommandLine.arguments[1])
        let file=out.appendingPathComponent("pair/Projects.json")
        let originalClipboard=pb.changeCount
        second.board=pb;second.setup(url,show:false)
        second.pet.panel.alphaValue=0
        second.pet.setup(second,resources:url.deletingLastPathComponent(),show:false)
        defer {
            for host in [first,second] {
                host.retireHeading();host.strip.orderOut(nil);host.window.orderOut(nil)
            }
        }
        func check(_ value:Bool,_ label:String)throws {
            guard value else {print("FAIL  "+label);throw TransferError.invalid}
            print("PASS  "+label)
        }
        func runScript(_ host:QuickEdit,_ script:String,_ arguments:[String:Any]=[:]) async throws -> Any? {
            try await withCheckedThrowingContinuation { continuation in
                host.web.callAsyncJavaScript(script,arguments:arguments,in:nil,in:.page) { result in
                    continuation.resume(with:result)
                }
            }
        }
        func isTrue(_ host:QuickEdit,_ expression:String) async throws -> Bool {
            try await host.web.evaluateJavaScript("!!("+expression+")") as? Bool==true
        }
        func wait(_ host:QuickEdit,_ expression:String) async throws {
            for _ in 0..<160 {
                if host.ready,(try? await isTrue(host,expression))==true{return}
                try await Task.sleep(for:.milliseconds(30))
            }
            print("Timeout",expression);throw TransferError.busy
        }
        func send(_ host:QuickEdit,_ op:String,_ id:String) async throws -> [String:Any] {
            let result=try await host.handle(["op":op,"context":host.contextVersion,"requestId":id])
            guard let reply=result as? [String:Any] else{throw TransferError.invalid}
            return reply
        }
        func snap(_ host:QuickEdit,_ label:String) async throws {
            let image=try await host.web.takeSnapshot(configuration:nil)
            guard let data=image.tiffRepresentation,let png=NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:])
                else{throw TransferError.invalid}
            try png.write(to:out.appendingPathComponent(label+".png"))
        }
        func open(_ host:QuickEdit) async throws {
            _=try await host.web.evaluateJavaScript("void Ante.open()")
            try await wait(host,"Ante.active && $('anteApprove') && Ante.headingSnapshot()")
        }
        var book=ProjectBook()
        let a=Project(id:UUID(),name:"Echo",goal:"",rules:"",share:false,learn:false)
        var b=Project(id:UUID(),name:"Echo",goal:"",rules:"",share:false,learn:false)
        book.select(a)
        try book.save(at:file)
        for host in [first,second] {
            host.window.alphaValue=0;host.strip.alphaValue=0
            host.window.ignoresMouseEvents=true;host.strip.ignoresMouseEvents=true
            host.window.setContentSize(NSSize(width:850,height:610))
            host.window.orderFront(nil)
            host.anchor=host.window.frame
            try await wait(host,"document.readyState==='complete' && window.Ante && !current().capture")
            host.book=try ProjectBook.load(at:file);host.memoryFile=file
            let loaded=try await runScript(host,"""
            const c=document.createElement('canvas');c.width=840;c.height=480;
            const g=c.getContext('2d');g.fillStyle='#f4ecdd';g.fillRect(0,0,840,480);
            g.fillStyle='#272521';g.font='bold 14px Arial';g.fillText('ECHO   /   03',44,60);
            g.fillRect(44,78,752,1);g.fillRect(44,398,752,1);g.fillText('SPRING CAMPAIGN',44,430);
            return await InPlace.load(c.toDataURL());
            """)
            guard loaded as? Bool==true else{throw TransferError.invalid}
            try await wait(host,"!!current().capture && Picker.status().status!=='searching'")
        }
        let view=first.web!
        let content=try await runScript(first,"""
        const o=object('text','Heading',40,148,680,106,{id:'hero-title',text:'Still Moving',size:84,fill:'#272521'});
        edit(()=>current().items.push(o));Select.assign([o]);
        return JSON.stringify(snapshot());
        """)
        guard let state=content as? String else{throw TransferError.invalid}
        _=try await runScript(second,"""
        loadState(JSON.parse(state));sync();Select.assign([current().items.find(o=>o.id==='hero-title')]);return true
        """,["state":state])
        try await open(first)
        let start=try await first.headingSelection()
        let approved=HeadingRule(document:start.document,board:start.board,capture:start.capture,layer:start.layer,text:"Still, Moving")
        b.heading=HeadingRule(document:start.document,board:start.board,capture:start.capture,layer:start.layer,text:"After Light")
        b.headingVersion=1
        try first.changeHeading(approved,context:first.contextVersion)
        try await wait(first,"!Ante.active")
        second.adopt(try ProjectBook.load(at:file))
        try await open(first);try await open(second)
        let present="$('anteHeading')?.textContent.includes('Still, Moving') && Select.members()[0].text==='Still Moving'"
        try await wait(first,present);try await wait(second,present)
        try await snap(first,"Echo-A")
        try check(first.window !== second.window && first.web !== second.web && first.headingRequest != second.headingRequest,
                  "Echo A shows the approved comma in two independent windows with distinct requests")
        guard let permit=first.headingPermit,let id=first.headingRequest?.uuidString else{throw TransferError.invalid}
        try check(permit.consumed && permit.isFresh(at:permit.deadline.advanced(by:.nanoseconds(-1))) &&
                  !permit.isFresh(at:permit.deadline) && !permit.isFresh(at:permit.deadline.advanced(by:.nanoseconds(1))),
                  "The comparison deadline is exclusive to one nanosecond")
        let repeated=try? await send(first,"checkHeading",id)
        let replay=try? await send(second,"beginHeading",id)
        try check(repeated==nil && replay==nil,"A consumed ID is refused in the same and the other window")
        for host in [first,second] {
            _=try await host.web.evaluateJavaScript("$('anteHeading').lastElementChild.click()")
            try await wait(host,"$('anteHeading').hidden && !$('anteRecheck').hidden")
        }
        let left=UUID().uuidString,right=UUID().uuidString
        let envelope=try await send(first,"beginHeading",left)
        _=try await send(second,"beginHeading",right)
        let crossed=try? await send(second,"checkHeading",left)
        let reply=try await send(second,"checkHeading",right)
        let response=try await send(first,"checkHeading",left)
        try check(envelope.count==2 && envelope["after"]==nil && envelope["before"]==nil &&
                  crossed==nil && reply["after"] as? String=="Still, Moving" && response["requestId"] as? String==left,
                  "Reservation omits copy and crossing requests leaves the correct replies valid")
        let old=UUID().uuidString,new=UUID().uuidString
        _=try await send(first,"beginHeading",old)
        _=try await send(first,"beginHeading",new)
        let late=try await first.handle(["op":"endHeading","context":first.contextVersion,"requestId":old])
        let fresh=try await send(first,"checkHeading",new)
        try check(late as? Bool==false && fresh["status"] as? String=="different",
                  "A late dismissal cannot retire a newer grant")
        let pending=UUID().uuidString
        _=try await send(first,"beginHeading",pending)
        try second.changeHeading(nil,context:second.contextVersion)
        let stale=try? await send(first,"checkHeading",pending)
        try await wait(first,"!Ante.active && !$('anteHeading')")
        try check(stale==nil && first.book.current?.heading==nil && first.headingPermit==nil,
                  "Forgetting in the second native window blocks the first pending request")
        for _ in 0..<2 {
            first.adopt(try ProjectBook.load(at:file))
            try await open(first)
            let retry=try? await send(first,"beginHeading",UUID().uuidString)
            try check(retry==nil && first.headingPermit==nil,"A fresh reopen still has no forgotten source")
            _=try await view.evaluateJavaScript("$('anteClose').click()")
        }
        try first.changeHeading(approved,context:first.contextVersion)
        try await open(first);try await wait(first,present)
        let older=try? await send(first,"checkHeading",pending)
        try check(older==nil && first.headingPermit?.version==3 && first.headingRequest?.uuidString != pending,
                  "Reapproving identical bytes needs a fresh request and a later source version")
        let previousA=first.contextVersion
        let restored=try ProjectBook.load(at:file)
        var sameName=restored;sameName.select(b)
        first.store(sameName)
        try await wait(first,"!Ante.active")
        try await open(first)
        try await wait(first,"$('anteHeading')?.textContent.includes('After Light')")
        try await snap(first,"Echo-B")
        try check(try await isTrue(first,"!$('anteHeading').textContent.includes('Still, Moving')") &&
                  first.headingPermit?.project==b.id,"Echo B exposes only its own approval")
        first.store(restored)
        try await wait(first,"!Ante.active")
        try await open(first);try await wait(first,present)
        try check(first.contextVersion != previousA && first.headingPermit?.project==a.id,
                  "Echo A after B uses a new context and its original project identity")
        _=try await view.evaluateJavaScript("const modeTest=$('anteMode');modeTest.value='assistant';modeTest.dispatchEvent(new Event('change'));true")
        try await wait(first,"!$('anteRecheck').hidden && $('anteHeading').hidden")
        let automatic=try? await send(first,"beginHeading",UUID().uuidString)
        try check(first.headingPermit==nil && automatic==nil,"Assistant refuses an automatic comparison at the native boundary")
        first.fixtureHeadingMilliseconds=750
        _=try await view.evaluateJavaScript("$('anteRecheck').click()")
        try await wait(first,present)
        try await snap(first,"Echo-Assistant")
        try await wait(first,"$('anteHeading').hidden && $('anteHeading').textContent==='' && !$('anteRecheck').hidden")
        for _ in 0..<50 {
            if first.headingPermit==nil {break}
            try await Task.sleep(for:.milliseconds(10))
        }
        try await snap(first,"Echo-Expired")
        try check(first.headingPermit==nil && first.headingWatch==nil && first.headingExpiry==nil && first.headingRequest==nil,
                  "Timed expiry clears the visible source, watcher and native request without another edit")
        first.fixtureHeadingMilliseconds=120_000
        _=try await view.evaluateJavaScript("$('anteRecheck').click()")
        try await wait(first,present)
        _=try await view.evaluateJavaScript("$('anteReset').click()")
        try await wait(first,"$('anteMode').value==='partner' && "+present)
        second.adopt(try ProjectBook.load(at:file))
        try second.changeHeading(nil,context:second.contextVersion)
        try await wait(first,"!Ante.active && !$('anteHeading')")
        let unchanged=try await view.evaluateJavaScript("JSON.stringify(snapshot())")
        try check((unchanged as? String)?.utf8.elementsEqual(state.utf8)==true && pb.changeCount==originalClipboard,
                  "Two windows, denial, switch, recheck and expiry preserve the board and the named pasteboard")
    }
}
