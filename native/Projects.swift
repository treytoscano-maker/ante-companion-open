import AppKit
import CryptoKit

// Only explicit project entries and opt-in aggregate counts are durable.
// Captures, free-form comments, chat IDs and clipboard contents are never stored.
struct DesignPreferences:Codable,Equatable {
    var version=1
    var hug=false
    var tracking:Double?
    var hint:String {
        var parts=[String]()
        if hug {parts.append("Preserve button padding and arrow gaps when space permits.")}
        if let tracking {parts.append("Prefer letter spacing of \(tracking) px for new text.")}
        return parts.joined(separator:" ")
    }
}
struct Project:Codable,Equatable {
    let id:UUID
    var name:String
    var goal:String
    var rules:String
    var share:Bool
    var learn:Bool
    var design:DesignPreferences?
    var reviewer:ReviewRole?
    var creativeMode:CreativeMode?
    var heading:HeadingRule?
    var headingVersion:Int?
    var moves=0
    var resolved=false
    static let suggestion="Keep the original text size when repositioning labels."
    var canSuggest:Bool {learn && moves>=3 && !resolved && !rules.contains(Self.suggestion)}
    var guidance:String{
        guard share else{return ""}
        let joined=[goal,rules,design?.hint ?? ""].filter{!$0.isEmpty}.joined(separator:" ")
        return joined.isEmpty ? "" : " Project guidance unless the edit overrides it. "+joined
    }
}

struct ProjectBook:Codable {
    var personalReviewer:ReviewRole?
    var personalMode:CreativeMode?
    var effectiveMode:CreativeMode {current?.creativeMode ?? personalMode ?? .partner}
    var list:[Project]=[]
    var active:UUID?
    var current:Project? {list.first{$0.id==active}}
    // Counters and review roles never change the approved outgoing material.
    func sameHandoff(as other:ProjectBook)->Bool {
        let a=current,b=other.current
        return active==other.active && a?.id==b?.id && a?.share==b?.share &&
            (a?.guidance ?? "").utf8.elementsEqual((b?.guidance ?? "").utf8)
    }
    mutating func select(_ project:Project){
        list.removeAll{$0.id==project.id}
        list.insert(project,at:0);active=project.id
    }
    mutating func forget(){
        list.removeAll{$0.id==active};active=nil
    }
    mutating func noteMove(){
        guard var p=current,p.learn,!p.resolved,p.moves<3 else{return}
        p.moves+=1;select(p)
    }
    mutating func resolve(accept:Bool){
        guard var p=current,p.canSuggest else{return}
        p.resolved=true
        if accept {p.rules=[p.rules,Project.suggestion].filter{!$0.isEmpty}.joined(separator:" ")}
        select(p)
    }
    func save(at file:URL) throws{
        let dir=file.deletingLastPathComponent()
        try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        try JSONEncoder().encode(self).write(to:file,options:.atomic)
        try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:file.path)
    }
    static func load(at file:URL)throws->Self{
        guard FileManager.default.fileExists(atPath:file.path) else{return ProjectBook()}
        return try JSONDecoder().decode(Self.self,from:Data(contentsOf:file))
    }
}

extension QuickEdit {
    func startProjects(){
        #if !KODO_TEST
        guard let base=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask).first else{return}
        let file=base.appendingPathComponent("Kodo Precision/Projects.json")
        do {book=try ProjectBook.load(at:file);memoryFile=file}
        catch {fail("Could not read project memory. It has been left untouched.")}
        #endif
    }
    func adopt(_ updated:ProjectBook){
        if !book.sameHandoff(as:updated){capsule.retireProject()}
        book=updated;contextVersion=UUID().uuidString
        cancelDesignReview()
        if ready {web.evaluateJavaScript("window.Ante?.invalidate()")}
        refreshCommands();sendState()
    }
    // Another local window may have revoked sharing since the bubble opened.
    // Check on delivery, including a repeat copy after clipboard replacement.
    func permitsHandoff()->Bool{
        guard let file=memoryFile else{return book.active==nil}
        guard let saved=try? ProjectBook.load(at:file) else{
            capsule.retireProject()
            contextVersion=UUID().uuidString
            return false
        }
        guard book.sameHandoff(as:saved) else{adopt(saved);return false}
        return true
    }
    func store(_ changed:ProjectBook){
        guard let file=memoryFile else{return}
        do {
            // A stale preference or move counter must not republish a forgotten rule.
            let disk=try ProjectBook.load(at:file)
            let encoder=JSONEncoder()
            encoder.outputFormatting=[.sortedKeys]
            guard try encoder.encode(disk)==encoder.encode(book) else{
                adopt(disk)
                if ready {web.evaluateJavaScript("toast('Project changed. Check your settings and try again.')")}
                return
            }
            try changed.save(at:file)
            adopt(changed)
        } catch {fail("Project memory could not be saved. Your earlier choices are still active.")}
    }
    func projectMenu(_ menu:NSMenu){
        let title=book.current.map{"Project · "+$0.name} ?? "Project memory"
        let root=menu.addItem(withTitle:title,action:nil,keyEquivalent:"")
        let sub=NSMenu();root.submenu=sub
        func add(_ text:String,_ action:Selector,_ id:String?=nil)->NSMenuItem{
            let item=sub.addItem(withTitle:text,action:action,keyEquivalent:"")
            item.target=self;item.representedObject=id
            return item
        }
        let off=add("No project",#selector(chooseProject(_:)))
        off.state=book.current==nil ? .on:.off
        for project in book.list{
            let row=add(project.name,#selector(chooseProject(_:)),project.id.uuidString)
            row.state=book.active==project.id ? .on:.off
        }
        sub.addItem(.separator())
        _=add("New project…",#selector(newProject))
        func modes(_ project:Bool){
            let row=sub.addItem(withTitle:project ? "Project creative mode" : "Personal creative mode",action:nil,keyEquivalent:"")
            let choices=NSMenu();choices.autoenablesItems=false;row.submenu=choices
            let chosen=project ? book.current?.creativeMode:book.personalMode ?? .partner
            func choice(_ mode:CreativeMode?){
                let item=choices.addItem(withTitle:mode?.title ?? "Use personal default",action:#selector(chooseMode(_:)),keyEquivalent:"")
                item.target=self;item.state=chosen==mode ? .on:.off
                item.representedObject=CreativeChoice(context:contextVersion,project:project,mode:mode)
            }
            if project {choice(nil)}
            for mode in CreativeMode.allCases {choice(mode)}
        }
        modes(false)
        if book.current != nil {modes(true)}
        _=add("Sample reviewer…",#selector(reviewRoles))
        if let p=book.current{
            _=add("Edit goal and preferences…",#selector(editProject))
            if p.heading != nil {
                let forget=add("Forget approved heading",#selector(forgetHeading(_:)))
                forget.representedObject=contextVersion
            }
            _=add("Design defaults…",#selector(designDefaults))
            _=add("Export approved preferences…",#selector(exportPreferences))
            if p.canSuggest{
                _=add("Review a suggested preference…",#selector(preference))
            }
            _=add("Forget this project…",#selector(forgetProject))
        }
        if book.current?.canSuggest==true {root.title+=" · Suggestion"}
        root.isEnabled=memoryFile != nil && !gettingArea
        statusItem?.button?.title=book.current.map{" Quick Edit · "+String($0.name.prefix(14))} ?? " Quick Edit"
    }
    @objc func chooseProject(_ sender:NSMenuItem){
        var next=book;next.active=(sender.representedObject as? String).flatMap(UUID.init(uuidString:))
        store(next)
    }
    @objc func chooseMode(_ item:NSMenuItem){
        guard let change=item.representedObject as? CreativeChoice,change.context==contextVersion else{return}
        var next=book
        if change.project {
            guard var p=next.current else{return}
            p.creativeMode=change.mode;next.select(p)
        } else {next.personalMode=change.mode}
        store(next)
    }
    @objc func reviewRoles(){
        let alert=NSAlert();alert.messageText="Review roles"
        alert.informativeText="Choose your personal reviewer and an optional project override. Review can override it once. Qwen trials use a fixed local text example only."
        let fields=NSView(frame:NSRect(x:0,y:0,width:380,height:110))
        func role(_ label:String,_ y:Int,_ selected:ReviewRole?,allowDefault:Bool)->NSPopUpButton{
            let title=NSTextField(labelWithString:label)
            title.frame=NSRect(x:0,y:y+28,width:380,height:18);fields.addSubview(title)
            let picker=NSPopUpButton(frame:NSRect(x:0,y:y,width:374,height:26))
            if allowDefault{picker.addItem(withTitle:"Use personal default")}
            picker.addItems(withTitles:ReviewRole.allCases.map{$0.title})
            if let selected{picker.selectItem(withTitle:selected.title)}
            fields.addSubview(picker);return picker
        }
        let personal=role("Personal default",58,book.personalReviewer,allowDefault:false)
        let group=role(book.current?.name ?? "No active project",2,book.current?.reviewer,allowDefault:true)
        group.isEnabled=book.current != nil
        alert.accessoryView=fields;alert.addButton(withTitle:"Save");alert.addButton(withTitle:"Cancel")
        guard alert.runModal() == .alertFirstButtonReturn else{return}
        var next=book
        next.personalReviewer=ReviewRole.allCases.first{$0.title==personal.titleOfSelectedItem}
        if var p=next.current {p.reviewer=ReviewRole.allCases.first{$0.title==group.titleOfSelectedItem};next.select(p)}
        store(next)
    }
    @objc func designDefaults(){
        guard var p=book.current else{return}
        let a=NSAlert();a.messageText="Design defaults · "+p.name
        a.informativeText="Use these choices as a starting point. Each edit can override them. Sharing still follows this project’s setting."
        let view=NSView(frame:NSRect(x:0,y:0,width:385,height:94))
        let hug=NSButton(checkboxWithTitle:"Grow new button labels when space allows",target:nil,action:nil)
        hug.state=p.design?.hug==true ? .on:.off
        hug.frame=NSRect(x:0,y:66,width:380,height:24);view.addSubview(hug)
        let title=NSTextField(labelWithString:"New text spacing in pixels · leave blank for automatic")
        title.frame=NSRect(x:0,y:34,width:380,height:22);view.addSubview(title)
        let spacing=NSTextField(string:p.design?.tracking.map{String($0)} ?? "")
        spacing.frame=NSRect(x:2,y:4,width:160,height:24);view.addSubview(spacing)
        a.accessoryView=view;a.addButton(withTitle:"Save");a.addButton(withTitle:"Cancel")
        let id=p.id
        guard a.runModal() == .alertFirstButtonReturn,book.current?.id==id else{return}
        let text=spacing.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
        let value=Double(text)
        guard text.isEmpty || value.map({(-2...20).contains($0)})==true else{fail("Use a spacing from −2 to 20 pixels.");return}
        p.design=DesignPreferences(hug:hug.state == .on,tracking:value)
        var next=book;next.select(p);store(next)
    }
    @objc func exportPreferences(){
        guard let p=book.current else{return}
        let file=NSSavePanel();file.nameFieldStringValue="Design preferences.txt"
        guard file.runModal() == .OK,let url=file.url else{return}
        do {try [p.goal,p.rules,p.design?.hint ?? ""].filter{!$0.isEmpty}.joined(separator:"\n").write(to:url,atomically:true,encoding:.utf8)}
        catch {fail("Could not save these preferences.")}
    }
    @objc func newProject(){configureProject(nil)}
    @objc func editProject(){configureProject(book.current)}
    private func configureProject(_ previous:Project?){
        let alert=NSAlert();alert.messageText=previous==nil ? "Remember a project":"Project memory"
        alert.informativeText="Stored on this Mac. Select the project from the Quick Edit menu when you change work. Chat switching never changes your project."
        let fields=NSView(frame:NSRect(x:0,y:0,width:400,height:234))
        func field(_ label:String,_ value:String?,_ y:Int,_ hint:String)->NSTextField{
            let l=NSTextField(labelWithString:label)
            l.frame=NSRect(x:0,y:y+26,width:400,height:18);fields.addSubview(l)
            let f=NSTextField(string:value ?? "");f.placeholderString=hint
            f.frame=NSRect(x:0,y:y,width:400,height:24);fields.addSubview(f)
            return f
        }
        let name=field("Project name · private",previous?.name,184,"Field guide")
        let goal=field("Design goal",previous?.goal,126,"Make trail information easy to scan.")
        let rules=field("Approved preferences",previous?.rules,68,"Keep the type scale and warm palette.")
        let share=NSButton(checkboxWithTitle:"Include goal and preferences in Done instructions",target:nil,action:nil)
        let learn=NSButton(checkboxWithTitle:"Count text moves locally to suggest a preference",target:nil,action:nil)
        share.state=previous?.share==true ? .on:.off
        learn.state=previous?.learn==true ? .on:.off
        share.frame=NSRect(x:0,y:30,width:400,height:22);learn.frame=NSRect(x:0,y:4,width:400,height:22)
        fields.addSubview(share);fields.addSubview(learn)
        alert.accessoryView=fields;alert.addButton(withTitle:"Save");alert.addButton(withTitle:"Cancel")
        alert.window.initialFirstResponder=name;name.nextKeyView=goal;goal.nextKeyView=rules
        NSApp.activate(ignoringOtherApps:true)
        guard alert.runModal() == .alertFirstButtonReturn else{return}
        let value=name.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !value.isEmpty,value.count<=50,goal.stringValue.count<=360,rules.stringValue.count<=1200,
              !book.list.contains(where:{$0.id != previous?.id && $0.name.caseInsensitiveCompare(value) == .orderedSame})
        else {fail("Use a unique project name up to 50 characters, a goal up to 360 and preferences up to 1,200.");return}
        var next=book
        next.select(Project(id:previous?.id ?? UUID(),name:value,goal:goal.stringValue,rules:rules.stringValue,
          share:share.state == .on,learn:learn.state == .on,design:previous?.design,reviewer:previous?.reviewer,creativeMode:previous?.creativeMode,heading:previous?.heading,headingVersion:previous?.headingVersion,moves:learn.state == .on ? previous?.moves ?? 0 : 0,resolved:previous?.resolved ?? false))
        store(next)
    }
    @objc func preference(){
        guard let p=book.current,p.canSuggest else{return}
        let a=NSAlert();a.messageText="Remember this for "+p.name+"?"
        a.informativeText="You moved lettering without resizing it in three captures. "+Project.suggestion +
            (p.share ? " If saved, this will appear in Done instructions." : " It will stay private.")
        a.addButton(withTitle:"Save preference");a.addButton(withTitle:"Dismiss");a.addButton(withTitle:"Later")
        let result=a.runModal();if result == .alertThirdButtonReturn{return}
        var next=book;next.resolve(accept:result == .alertFirstButtonReturn);store(next)
    }
    @objc func forgetProject(){
        guard let p=book.current else{return}
        let a=NSAlert();a.messageText="Forget "+p.name+"?"
        a.informativeText="Removes the goal, approved heading, preferences and move count. Closes this project’s paste bubble and clears its current copy. Other clipboard items and pastes are unchanged."
        a.addButton(withTitle:"Cancel");a.addButton(withTitle:"Forget")
        if a.runModal() == .alertSecondButtonReturn {var next=book;next.forget();store(next)}
    }
}

// An approval belongs to one project and one persistent text object.
// The project name, OCR and the text itself are never lookup keys.
struct HeadingRule:Codable,Equatable {
    let document:String, board:String, capture:String, layer:String, text:String
    func applies(to s:HeadingSelection)->Bool {
        document==s.document && board==s.board && capture==s.capture && layer==s.layer
    }
}
struct HeadingSelection:Codable {
    let document:String, board:String, capture:String, layer:String, text:String, mode:String
    let revision:Int, generation:Int
    static let maximum=9_007_199_254_740_991
    static func allowed(_ value:String)->Bool {
        let scalars=value.unicodeScalars
        return scalars.count<=1024 && !value.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty &&
            scalars.allSatisfy{$0.value>=32 || $0.value==9 || $0.value==10}
    }
    var valid:Bool {
        [document,board,capture,layer].allSatisfy{
            $0.range(of:"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}\\z",options:.regularExpression) != nil
        } && Self.allowed(text) && CreativeMode(rawValue:mode) != nil &&
        (0...Self.maximum).contains(revision) && (0...Self.maximum).contains(generation)
    }
    var approval:HeadingRule {HeadingRule(document:document,board:board,capture:capture,layer:layer,text:text)}
    func digest()throws->String{
        let encoder=JSONEncoder()
        encoder.outputFormatting=[.sortedKeys]
        return SHA256.hash(data:try encoder.encode(self)).map{String(format:"%02x",$0)}.joined()
    }
    // Native equivalent of the measured, deterministic ante.heading.v1
    // exchange. Only host state supplies project, scope, version and wording.
    func binding(project:Project,epoch:Int)throws->[String:Any] {
        guard valid,let rule=project.heading,rule.applies(to:self),Self.allowed(rule.text),
              let version=project.headingVersion,(1...Self.maximum).contains(version),
              (0...Self.maximum).contains(epoch) else {throw TransferError.invalid}
        return ["project":project.id.uuidString,"layer":layer,"revision":revision,
            "digest":try digest(),"epoch":epoch,"sourceId":"heading","sourceVersion":version,"mode":mode]
    }
    func compare(project:Project,epoch:Int,requestID:String)throws->[String:Any] {
        let binding=try binding(project:project,epoch:epoch)
        guard let rule=project.heading else{throw TransferError.invalid}
        let same=text.utf8.elementsEqual(rule.text.utf8)
        return ["protocol":"ante.heading.v1","requestId":requestID,"binding":binding,
            "status":same ? "match":"different","before":text,"after":rule.text,
            "sourceLabel":"Approved hero heading",
            "reason":same ? "The heading matches the approved wording.":"The heading differs from the approved wording.",
            "action":same ? "none":"edit-manually"]
    }
}

struct HeadingPermit {
    let project:UUID, version:Int, digest:String, epoch:Int
    let deadline:ContinuousClock.Instant
    var consumed=false
    func isFresh(at now:ContinuousClock.Instant = .now)->Bool {now<deadline}
}

extension QuickEdit {
    // Read the trusted editor directly, never use text or a layer ID supplied
    // as a message argument. A session or project switch cancels every read.
    func headingSelection() async throws -> HeadingSelection {
        guard ready,anchor != nil,window.isVisible,!gettingArea,
              isEditorDocument,
              let value=try await web.evaluateJavaScript("window.Ante?.headingSnapshot()") as? String,
              value.utf8.count<=8192 else {throw TransferError.busy}
        let s=try JSONDecoder().decode(HeadingSelection.self,from:Data(value.utf8))
        guard s.valid else{throw TransferError.invalid}
        return s
    }
    func currentHeadingSource(_ context:String)throws->Project {
        guard context==contextVersion,anchor != nil,window.isVisible,!gettingArea,
              let file=memoryFile,let project=book.current else{throw TransferError.busy}
        // A reply may read the new file before DispatchSource delivers the
        // change. Reconcile here too, or cancelling the old watcher on error
        // would leave the first editor displaying an obsolete comparison.
        guard let diskBook=try? ProjectBook.load(at:file) else {
            contextVersion=UUID().uuidString
            if ready {web.evaluateJavaScript("window.Ante?.invalidate()")}
            throw TransferError.busy
        }
        guard let disk=diskBook.current,disk==project,diskBook.effectiveMode==book.effectiveMode,
              disk.heading?.text.utf8.elementsEqual(project.heading?.text.utf8 ?? "".utf8) ?? (project.heading==nil)
              else {adopt(diskBook);throw TransferError.busy}
        return project
    }
    // Watch the authorized file before the last disk check. Atomic replacements
    // retire this descriptor. A later comparison opens the replacement afresh.
    func watchHeading(_ context:String)throws{
        guard let file=memoryFile else{throw TransferError.busy}
        let fd=Darwin.open(file.path,O_EVTONLY)
        guard fd >= 0 else{throw TransferError.busy}
        let source=DispatchSource.makeFileSystemObjectSource(fileDescriptor:fd,
            eventMask:[.delete,.write,.rename,.revoke],queue:.main)
        let token=headingToken
        source.setCancelHandler {Darwin.close(fd)}
        source.setEventHandler { [weak self] in
            guard let self,self.headingToken==token,self.contextVersion==context else{return}
            if let latest=try? ProjectBook.load(at:file){
                self.adopt(latest)
            }else{
                self.contextVersion=UUID().uuidString
                self.web.evaluateJavaScript("window.Ante?.invalidate()")
            }
        }
        headingWatch=source
        source.resume()
    }
    func retireHeading() {
        headingExpiry?.cancel()
        headingExpiry=nil
        headingWatch=nil
        headingRequest=nil
        headingPermit=nil
        headingToken=UUID()
        if headingEpoch<=HeadingSelection.maximum {headingEpoch+=1}
    }
    private func expireHeading(_ id:UUID,token:UUID) {
        guard token==headingToken,headingRequest==id else{return}
        retireHeading()
        // Only the UUID parsed by Foundation is interpolated. A late timer
        // cannot dismiss a more recent comparison in the same document.
        if ready {web.evaluateJavaScript("window.Ante?.expireHeading('\(id.uuidString.lowercased())')")}
    }
    private func finishHeading(_ context:String,id:UUID,request:String) async throws -> Any {
        guard var permit=headingPermit,headingRequest==id,contextVersion==context,
              !permit.consumed,permit.epoch==headingEpoch else{throw TransferError.busy}
        // Claim before the first suspension, including for a rejected answer.
        permit.consumed=true
        headingPermit=permit
        let token=headingToken
        do {
            guard permit.isFresh(),try currentHeadingSource(context).id==permit.project else{throw TransferError.busy}
            let latest=try await headingSelection()
            let project=try currentHeadingSource(context)
            guard token==headingToken,headingRequest==id,headingEpoch==permit.epoch,
                  project.id==permit.project,project.headingVersion==permit.version,
                  try latest.digest()==permit.digest,permit.isFresh() else{throw TransferError.busy}
            return try latest.compare(project:project,epoch:permit.epoch,requestID:request)
        } catch {
            if token==headingToken {retireHeading()}
            throw error
        }
    }
    func headingResponse(_ props:[String:Any]) async throws -> Any {
        guard props.count==3,let context=props["context"] as? String,
              let request=props["requestId"] as? String,let id=UUID(uuidString:request),
              let op=props["op"] as? String else{throw TransferError.invalid}
        if op=="endHeading" {
            guard context==contextVersion,headingRequest==id else{return false}
            retireHeading()
            return true
        }
        if op=="checkHeading" {return try await finishHeading(context,id:id,request:request)}
        let project=try currentHeadingSource(context)
        guard ["beginHeading","requestHeading","approveHeading"].contains(op),
              Self.headingRequests.count<65536,Self.headingRequests.insert(id).inserted else{throw TransferError.invalid}
        retireHeading()
        let token=headingToken,start=ContinuousClock.now
        headingRequest=id
        defer {if headingToken==token && headingPermit==nil {retireHeading()}}
        let selection=try await headingSelection()
        let frozen=try selection.digest()
        guard token==headingToken,try currentHeadingSource(context)==project else{throw TransferError.busy}
        if op=="approveHeading" {
            #if KODO_TEST
            guard allowFixtureApproval else{throw TransferError.busy}
            #else
            let prompt=NSAlert()
            prompt.messageText="Remember this heading for "+project.name+"?"
            prompt.informativeText="“"+selection.text+"”\n\nThis replaces any saved heading for this project. Only this text layer will be checked. The wording stays on this Mac."
            prompt.addButton(withTitle:"Remember heading")
            prompt.addButton(withTitle:"Cancel")
            guard await prompt.beginSheetModal(for:window) == .alertFirstButtonReturn else{return false}
            #endif
        }else{
            guard op=="requestHeading" || selection.mode != "assistant",
                  project.heading?.applies(to:selection)==true else{throw TransferError.busy}
            try watchHeading(context)
        }
        let latest=try await headingSelection()
        guard token==headingToken,try latest.digest()==frozen,
              try currentHeadingSource(context)==project,
              ContinuousClock.now < start.advanced(by:.seconds(op=="approveHeading" ? 90:10)) else{throw TransferError.busy}
        if op=="approveHeading" {
            try changeHeading(selection.approval,context:context)
            return true
        }
        // A grant contains no copy. Only finishHeading can return the approved
        // wording, once, after reading the current selection and disk again.
        let binding=try latest.binding(project:project,epoch:headingEpoch)
        guard let version=project.headingVersion else{throw TransferError.invalid}
        #if KODO_TEST
        let milliseconds=fixtureHeadingMilliseconds
        #else
        let milliseconds=120_000
        #endif
        let deadline=start.advanced(by:.milliseconds(milliseconds))
        guard ContinuousClock.now<deadline else{throw TransferError.busy}
        headingPermit=HeadingPermit(project:project.id,version:version,digest:frozen,epoch:headingEpoch,deadline:deadline)
        headingExpiry=Task { [weak self] in
            do {try await Task.sleep(until:deadline,clock:.continuous)} catch {return}
            self?.expireHeading(id,token:token)
        }
        return ["binding":binding,"validForMs":milliseconds] as [String:Any]
    }
    func changeHeading(_ value:HeadingRule?,context:String)throws{
        var project=try currentHeadingSource(context)
        let previous=project.headingVersion ?? 0
        guard (0..<HeadingSelection.maximum).contains(previous) else{throw TransferError.busy}
        project.headingVersion=previous+1
        project.heading=value
        var next=book
        next.select(project)
        store(next)
        guard book.current?.id==project.id,book.current?.heading==value,book.current?.headingVersion==previous+1 else{throw TransferError.busy}
    }
    @objc func forgetHeading(_ sender:NSMenuItem){
        guard let context=sender.representedObject as? String else{return}
        do {try changeHeading(nil,context:context)}
        catch {fail("The project changed. Reopen Project memory to try again.")}
    }
}
