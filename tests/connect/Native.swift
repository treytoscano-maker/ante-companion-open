import AppKit
import WebKit
import Carbon.HIToolbox

@main struct NativeCheck {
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
        k.window.alphaValue=0
        k.window.orderFront(nil)
        k.window.makeFirstResponder(k.web)
        Task { @MainActor in
            do{
                try await run(k,pb,image,out)
                pb.releaseGlobally()
                print("PASS  Isolated native WebKit session finished")
                exit(0)
            }catch{
                print("FAIL",error)
                pb.releaseGlobally()
                exit(1)
            }
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+32){print("FAIL  Native timeout");exit(1)}
        app.run()
    }
    @MainActor static func run(_ k:QuickEdit,_ pb:NSPasteboard,_ image:URL,_ out:URL) async throws{
        let view=k.web!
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
        func wait(_ expr:String) async throws {
            for _ in 0..<75{
                if (try? await js("return !!("+expr+")")) as? Bool == true {return}
                try await Task.sleep(nanoseconds:65_000_000)
            }
            let status=try? await js("return [window.logs,document.querySelector('#sharedHint')?.textContent,document.querySelector('#toast')?.textContent, current().capture?.width,Picker.status().status,document.visibilityState]")
            print("Timed out",expr,status as Any);throw TransferError.busy
        }
        func screenshot(_ name:String)async throws{
            let still=try await view.takeSnapshot(configuration:nil)
            guard let data=still.tiffRepresentation, let png=NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:])
              else{throw TransferError.invalid}
            try png.write(to:out.appendingPathComponent(name+".png"))
        }
        func tap(_ selector:String) async throws {
            let r=try await js("const b=document.querySelector('"+selector+"').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];") as! [Double]
            let pos=NSPoint(x:r[0],y:view.frame.height-r[1])
            for type in [NSEvent.EventType.leftMouseDown,.leftMouseUp]{
                let ev=NSEvent.mouseEvent(with:type,location:pos,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
                    windowNumber:k.window.windowNumber,context:nil,eventNumber:1,clickCount:1,pressure:1)!
                if type == .leftMouseDown {view.mouseDown(with:ev)} else {view.mouseUp(with:ev)}
                try await Task.sleep(nanoseconds:55_000_000)
            }
        }
        try await wait("window.kodoTransfer && document.readyState==='complete' && $('trySample')")
        _=try await js("window.logs=[];for(const e of ['click','pointerdown','pointerup'])document.addEventListener(e,event=>logs.push(event.target.id+' '+event.isTrusted+' '+event.type),true);window.addEventListener('error',e=>logs.push(e.message));await document.fonts.ready;return true")
        try verify(try await js("return kodoHost.sourceState().mac&&!current().capture&&document.querySelectorAll('[data-transfer]').length===2") as? Bool==true,"App starts empty with paste and area buttons")
        try verify(k.window is OverlayPanel && k.window.level == .floating &&
            k.window.collectionBehavior.isSuperset(of:[.moveToActiveSpace,.fullScreenAuxiliary]) &&
            k.window.styleMask.contains(.nonactivatingPanel),"Floating nonactivating panel can join a full-screen space")
        for visible in [NSRect(x:-1720,y:240,width:1720,height:1040),NSRect(x:1600,y:-1180,width:880,height:1150)]{
            let box=OverlayPanel.frame(in:visible,preferred:NSSize(width:1280,height:900))
            try verify(visible.contains(box)&&abs(box.midX-visible.midX)<1&&abs(box.midY-visible.midY)<1,
                       "Panel centered inside offset display work area")
        }
        _=try await js("kodoOverlay.keys(true,true);return true")
        try await screenshot("Mac-home")
        let data=try Data(contentsOf:image),uri=try Still.read(image)
        try verify(uri.hasPrefix("data:image/png;base64,") && (try? Still.url(Data("invalid".utf8)))==nil,"Local source validated")
        pb.clearContents();pb.setData(data,forType:.png)
        let pasted=try Still.pasted(pb)
        try verify(uri==pasted,"Named pasteboard returns the original PNG")
        _=try await js("return await kodoTransfer.request('paste')")
        try await wait("$('sharedFrame')?.firstChild?.width===1182")
        try await screenshot("Mac-confirm")
        _=try await js("$('skipShared').click();return true")
        try verify(try await js("return !sheet.open&&!current().capture") as? Bool==true,"Cancel leaves no capture")
        k.tuck()
        try verify(!k.window.isVisible,"Hide keeps the companion available")
        var delivered=[UInt32]()
        let probe=OverlayKeys{id in delivered.append(id)}
        probe.register()
        for id:UInt32 in [1,2]{
            var event:EventRef?
            var key=EventHotKeyID(signature:0x4b444f56,id:id)
            CreateEvent(nil,OSType(kEventClassKeyboard),UInt32(kEventHotKeyPressed),0,0,&event)
            SetEventParameter(event,EventParamName(kEventParamDirectObject),EventParamType(typeEventHotKeyID),MemoryLayout<EventHotKeyID>.size,&key)
            SendEventToEventTarget(event,GetApplicationEventTarget())
            ReleaseEvent(event)
        }
        print("Assigned shortcuts during test",probe.enabled.sorted())
        probe.stop()
        try verify(delivered==[1,2] && probe.enabled.isEmpty,"App-target hotkey events dispatched and registrations released")
        k.fixtureCapture=uri
        k.keys.perform(1)
        try await wait("$('useShared')&&!$('useShared').disabled")
        try await tap("#useShared")
        try await wait("current().capture?.width===1182 && Picker.status().status==='ready'")
        let commenting=try await js("return tool==='comment'") as? Bool
        try verify(k.window.isVisible && commenting==true,"Capture command opens the selection in comment mode")
        try await tap("#art")
        try await wait("$('commentBox').open")
        _=try await js("$('commentBody').value='Reduce this gap';$('commentBody').dispatchEvent(new Event('input'));return true")
        try await screenshot("Mac-comment")
        k.tuck();k.keys.perform(2)
        try await wait("$('commentBody').value==='Reduce this gap'&&$('commentBox').open")
        try verify(k.window.isVisible,"Resume preserves the unfinished comment")
        try await tap("#addComment")
        try await wait("Changes.marks(current()).length===1")
        try await tap("#bar [data-do=review]")
        try await wait("$('replyText')?.value.includes('Reduce this gap')&&!$('saveReply').disabled")
        try await tap("#markedTab")
        try await screenshot("Mac-comment-review")
        try await tap("#cancelReview")
        try await wait("!sheet.open")
        _=try await js("step(false);setTool('select');return true")
        try verify(try await js("return current().items.length===1") as? Bool==true,"Undo removes one complete comment")
        _=try await js("""
        const p={x:462,y:335};
        if(!TypeEditor.flat(Picker.candidate(p),p,'word'))throw new Error('Word missing');
        const field=$('inlineType');field.value='Payouts';field.dispatchEvent(new Event('input',{bubbles:true}));
        $('typeDone').click();act('review');return true
        """)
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
        let two=try FileManager.default.contentsOfDirectory(atPath:marked.path)
        try verify(Set(two)==Set(["prompt.txt","Kodo-clean.png","Kodo-direction.png"]),"Two-image package restricted to three fixed names")
        let bad=try? Still.files([current,"not an image"],text,in:out)
        try verify(bad==nil&&((try? Still.text("  "))==nil),"Malformed images and blank prompts rejected")
        try verify(try await js("return await kodoTransfer.receive('invalid')") as? Bool==false,"Open review resists a second incoming item")
    }
}
