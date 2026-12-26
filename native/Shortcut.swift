import Cocoa
import Carbon.HIToolbox

// Two registered key equivalents only. No event tap, input monitoring,
// accessibility permission, polling or inspection of the foreground app.
@MainActor final class OverlayKeys {
    private var handler: EventHandlerRef?
    private var keys=[EventHotKeyRef]()
    let perform:(UInt32)->Void
    private(set) var enabled=Set<UInt32>()
    private(set) var registrationFailed=false
    var paired:Bool {enabled == [1,2]}
    static func label(active:Bool,failed:Bool)->String{
        if active{return "Pause shortcuts"}
        return failed ? "Retry ⌥⌘K and ⌥⌘J":"Enable ⌥⌘K and ⌥⌘J"
    }
    init(_ perform:@escaping (UInt32)->Void){ self.perform=perform }
    func register(){
        guard handler==nil else{return}
        registrationFailed=false
        // Never leave a partial shortcut set. Retain the failure state so
        // the person knows why the shortcuts are missing from the menu.
        defer {if !paired {stop(); registrationFailed=true}}
        var kind=EventTypeSpec(eventClass:OSType(kEventClassKeyboard),eventKind:UInt32(kEventHotKeyPressed))
        let result=InstallEventHandler(GetApplicationEventTarget(),{ _,event,info in
            guard let event=event,let info=info else {return OSStatus(eventNotHandledErr)}
            var key=EventHotKeyID()
            guard GetEventParameter(event,EventParamName(kEventParamDirectObject),EventParamType(typeEventHotKeyID),
                                    nil,MemoryLayout<EventHotKeyID>.size,nil,&key)==noErr,
                  key.signature==0x4b445031 else {return OSStatus(eventNotHandledErr)}
            let target=Unmanaged<OverlayKeys>.fromOpaque(info).takeUnretainedValue(),id=key.id
            MainActor.assumeIsolated { target.perform(id) }
            return noErr
        },1,&kind,Unmanaged.passUnretained(self).toOpaque(),&handler)
        guard result==noErr else{return}
        for (value,code) in [(1,kVK_ANSI_K),(2,kVK_ANSI_J)] {
            let id=EventHotKeyID(signature:0x4b445031,id:UInt32(value))
            var ref:EventHotKeyRef?
            if RegisterEventHotKey(UInt32(code),UInt32(cmdKey|optionKey),id,GetApplicationEventTarget(),0,&ref)==noErr,let ref=ref {
                keys.append(ref);enabled.insert(id.id)
            }
        }
    }
    func stop(){
        registrationFailed=false
        keys.forEach{UnregisterEventHotKey($0)};keys.removeAll();enabled.removeAll()
        if let h=handler {RemoveEventHandler(h);handler=nil}
    }
}

extension QuickEdit {
    var shortcutsActive:Bool {keys.paired}
    @objc func toggleKeys(){
        if shortcutsActive {keys.stop()} else {enableKeys()}
        refreshCommands()
    }
    func enableKeys(){
        keys.register()
        pet.art.toolTip=keys.registrationFailed ? "Shortcuts unavailable · Click for tools or retry from Quick Edit" : "Ante · Click for tools · Drag to move"
    }
    func routeShortcut(_ id:UInt32){
        guard ready,!gettingArea,window.attachedSheet==nil,NSApp.modalWindow==nil else{return}
        if id==1 {selectArea()}
        if id==2 {
            if anchor != nil {toggleOverlay()}
            else {pet.restore();pet.toggle()}
        }
    }
}
