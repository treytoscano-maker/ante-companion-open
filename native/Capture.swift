import AppKit
import ScreenCaptureKit
import UniformTypeIdentifiers

enum CaptureProblem:Error {
    case access, changed, noWindow, wrongImage
    var message:String {
        switch self {
        case .access: return "Allow Ante Companion in Screen & System Audio Recording, then quit and reopen it."
        case .changed: return "The display or active app changed during capture. Choose the area again."
        case .noWindow: return "No visible app window was available in that area. Try a larger area inside the window, or check Screen Recording in Quick Edit."
        case .wrongImage: return "The selected window didn’t return a usable image. Try Test screen capture in Quick Edit."
        }
    }
}

// AppKit uses desktop points from the lower left. A display filter needs points
// from the upper left of the particular display where the drag ended.
struct CaptureRegion {
    let frame, rect:CGRect
    let id:CGDirectDisplayID
    let top:CGFloat
    var local:CGRect {
        CGRect(x:rect.minX-frame.minX,y:frame.maxY-rect.maxY,width:rect.width,height:rect.height)
    }
    var global:CGRect {Placement.displayRect(rect,primaryTop:top)}
    func accepts(_ bounds:CGRect,layer:Int,visible:Bool,owner:pid_t?,own:pid_t)->Bool {
        guard let owner=owner,owner != own,visible,layer>=0 else{return false}
        let overlap=global.intersection(bounds)
        return overlap.width>=2 && overlap.height>=2
    }
    @MainActor static func id(of screen:NSScreen)->CGDirectDisplayID? {
        (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
    }
    @MainActor var current:Bool {
        NSScreen.screens.first?.frame.maxY==top && NSScreen.screens.contains {
            Self.id(of:$0)==id && $0.frame==frame && $0.frame.contains(rect)
        }
    }
}

@MainActor enum DisplayCapture {
    static var allowed:Bool {
        #if KODO_TEST
        return true
        #else
        return CGPreflightScreenCaptureAccess()
        #endif
    }
    static func read(_ target:CaptureRegion,previous:pid_t?,testWindow:CGWindowID?=nil) async throws ->CGImage {
        guard allowed else {throw CaptureProblem.access}
        func match()->Bool {
            target.current && (testWindow != nil || NSWorkspace.shared.frontmostApplication?.processIdentifier==previous)
        }
        guard match() else {throw CaptureProblem.changed}
        let content=try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true)
        guard match(),let display=content.displays.first(where:{$0.displayID==target.id}) else{throw CaptureProblem.changed}
        let own=ProcessInfo.processInfo.processIdentifier
        let windows=content.windows.filter { w in
            if let testWindow=testWindow {
                // The built-in test can only read its own temporary color card.
                return w.windowID==testWindow && w.owningApplication?.processID==own
            }
            return target.accepts(w.frame,layer:w.windowLayer,visible:w.isOnScreen,owner:w.owningApplication?.processID,own:own)
        }
        guard !windows.isEmpty else {throw CaptureProblem.noWindow}
        let filter=SCContentFilter(display:display,including:windows)
        let config=SCStreamConfiguration()
        config.sourceRect=target.local
        config.showsCursor=false
        config.capturesAudio=false
        config.ignoreShadowsDisplay=true
        let scale=CGFloat(filter.pointPixelScale)
        config.width=Int((target.rect.width*scale).rounded())
        config.height=Int((target.rect.height*scale).rounded())
        guard config.width>0,config.height>0,config.width<=6000,config.height<=6000,
              config.width*config.height<=16_000_000 else {throw TransferError.invalid}
        let image=try await SCScreenshotManager.captureImage(contentFilter:filter,configuration:config)
        guard match() else {throw CaptureProblem.changed}
        guard image.width==config.width,image.height==config.height else{throw CaptureProblem.wrongImage}
        return image
    }

    // Exercise the real display filter without opening or saving any user content.
    static func test(_ screen:NSScreen) async throws {
        guard let id=CaptureRegion.id(of:screen),let top=NSScreen.screens.first?.frame.maxY else{throw CaptureProblem.changed}
        let area=screen.visibleFrame
        let rect=CGRect(x:floor(area.minX+area.width*0.19),y:floor(area.minY+area.height*0.15),width:300,height:190)
        let target=CaptureRegion(frame:screen.frame,rect:rect,id:id,top:top)
        let card=NSPanel(contentRect:rect,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        card.isReleasedWhenClosed=false
        card.hasShadow=false;card.hidesOnDeactivate=false;card.ignoresMouseEvents=true
        card.level = .floating
        card.backgroundColor=NSColor(srgbRed:0.15,green:0.24,blue:0.92,alpha:1)
        let half=NSView(frame:NSRect(x:150,y:0,width:150,height:190))
        half.wantsLayer=true
        half.layer?.backgroundColor=NSColor(srgbRed:0.91,green:0.24,blue:0.14,alpha:1).cgColor
        card.contentView?.addSubview(half)
        card.orderFrontRegardless()
        defer {card.orderOut(nil)}
        try await Task.sleep(nanoseconds:250_000_000)
        let image=try await read(target,previous:nil,testWindow:CGWindowID(card.windowNumber))
        let rep=NSBitmapImageRep(cgImage:image)
        guard let a=rep.colorAt(x:image.width/4,y:image.height/2)?.usingColorSpace(.sRGB),
              let b=rep.colorAt(x:3*image.width/4,y:image.height/2)?.usingColorSpace(.sRGB),
              a.blueComponent-a.redComponent>0.4,b.redComponent-b.blueComponent>0.4 else{throw CaptureProblem.wrongImage}
    }
}

extension QuickEdit {
    // Only an explicit permission action should start the macOS access flow.
    // The capture shortcut must stay useful even if system access is unavailable.
    func blockedCapture(){
        guard !gettingArea,NSApp.modalWindow==nil else{return}
        pet.collapse()
        let a=NSAlert()
        a.messageText="Screen capture is off"
        a.informativeText="Open a saved screenshot to edit it here. To select an area of another app, enable Screen Recording for Ante Companion."
        a.addButton(withTitle:"Open Screenshot…")
        a.addButton(withTitle:"Enable Screen Recording…")
        a.addButton(withTitle:"Cancel").keyEquivalent="\u{1b}"
        let choice=a.runModal()
        switch choice {
        case .alertFirstButtonReturn:openScreenshot()
        case .alertSecondButtonReturn:checkRecording()
        default:break
        }
    }
    @objc func openScreenshot(){
        guard ready,!gettingArea,window.attachedSheet==nil,NSApp.modalWindow==nil else{return}
        pet.collapse()
        let pick=NSOpenPanel()
        pick.title="Open Screenshot"
        pick.allowedContentTypes=[.png,.jpeg,.webP,.tiff]
        pick.canChooseDirectories=false
        pick.allowsMultipleSelection=false
        guard pick.runModal() == .OK,let file=pick.url,let screen=pet.panel.screen ?? NSScreen.main else{return}
        do {
            let item=try Self.screenshot(file,in:screen.visibleFrame)
            guard confirmSessionEnd(replacing:true) else{return}
            gettingArea=true
            Task { @MainActor in
                do {try await display(item.uri,at:item.rect)}
                catch {fail("Finish your edit or review, then open the screenshot again.")}
            }
        }catch{fail("Choose a PNG, JPEG, WebP or TIFF image up to 24 MB, 6,000 pixels per side and 16 megapixels.")}
    }
    static func screenshot(_ file:URL,in visible:NSRect)throws->(uri:String,rect:NSRect){
        let data=try Still.fileData(file)
        let (source,format)=try Still.validate(data)
        guard [UTType.png.identifier,UTType.jpeg.identifier,UTType.webP.identifier,UTType.tiff.identifier].contains(format) else {throw TransferError.invalid}
        let png:Data
        if format==UTType.png.identifier {png=data}
        else {
            let options=[kCGImageSourceCreateThumbnailFromImageAlways:true,
                         kCGImageSourceCreateThumbnailWithTransform:true,
                         kCGImageSourceThumbnailMaxPixelSize:6000] as CFDictionary
            guard let image=CGImageSourceCreateThumbnailAtIndex(source,0,options),
                  let result=NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:]) else{throw TransferError.invalid}
            png=result
        }
        guard let bitmap=NSBitmapImageRep(data:png) else{throw TransferError.invalid}
        let w=CGFloat(bitmap.pixelsWide),h=CGFloat(bitmap.pixelsHigh)
        let scale=min(1,(visible.width-54)/w,(visible.height-144)/h)
        let size=NSSize(width:max(300,(w*scale).rounded()),height:max(210,(h*scale).rounded()))
        return (try Still.url(png),OverlayPanel.frame(in:visible,preferred:size))
    }
    private func requestRecording()->Bool {
        if DisplayCapture.allowed {return true}
        #if !KODO_TEST
        if CGRequestScreenCaptureAccess() && DisplayCapture.allowed {return true}
        // Don't put a second modal dialog on top of macOS Settings.
        if NSWorkspace.shared.frontmostApplication?.bundleIdentifier != "com.apple.systempreferences" {
            permissionHelp()
        }
        #endif
        return false
    }
    func permissionHelp(){
        let a=NSAlert()
        a.messageText="Ante Companion needs Screen Recording access"
        a.informativeText=CaptureProblem.access.message+" If it’s already enabled, remove the old entry and add this app again."
        a.addButton(withTitle:"Open Settings")
        a.addButton(withTitle:"Show App in Finder")
        a.addButton(withTitle:"Cancel")
        switch a.runModal(){
        case .alertFirstButtonReturn:
            if let url=URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"){NSWorkspace.shared.open(url)}
        case .alertSecondButtonReturn:
            NSWorkspace.shared.activateFileViewerSelecting([Bundle.main.bundleURL])
        default:break
        }
    }
    func captureFailure(_ error:Error) {
        let e=error as NSError
        if (error as? CaptureProblem) == .access || (e.domain==SCStreamErrorDomain && e.code == -3801) || !DisplayCapture.allowed {
            if gettingArea {permissionHelp()} else {blockedCapture()}
        }else if let problem=error as? CaptureProblem {
            fail(problem.message)
        }else if (error as? TransferError) == .canceled {
            fail(CaptureProblem.changed.message)
        }else{
            fail("Capture didn’t finish. Try a smaller area on one display. If this continues, choose Test screen capture in Quick Edit.")
        }
    }
    @objc func checkRecording(){
        guard ready,!gettingArea,window.attachedSheet==nil else{return}
        guard requestRecording() else {refreshCommands();return}
        gettingArea=true
        Task { @MainActor in
            defer {gettingArea=false;refreshCommands()}
            do {
                let screens=NSScreen.screens
                for screen in screens {try await DisplayCapture.test(screen)}
                fail("Capture passed on \(screens.count) display(s). Only Ante Companion’s test colors were checked. Press ⌥⌘K to select a window area.")
            }catch{captureFailure(error)}
        }
    }
}
