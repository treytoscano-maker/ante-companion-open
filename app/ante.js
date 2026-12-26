'use strict';
// A read-only view of the current selection. A model can choose one key
// from the visible concerns. Measurements, copy and edits stay in the editor.
window.Ante=(()=>{
  const panel=document.createElement('dialog');
  panel.id='anteCheck';panel.setAttribute('aria-labelledby','anteTitle');
  document.body.append(panel);
  let live=null,serial=0,run=0;
  const by=id=>panel.querySelector('#'+id);
  const send=NativeChannel.send;
  const stamp=()=>[doc.id,doc.revision,activeId,widthOf(current()),current().capture?.ref].join('/');
  const valid=s=>live===s&&panel.open&&s.board===current()&&s.stamp===stamp();
  function cancel(){
    ++run;
    if(live?.waiting){
      live.waiting=false;clearTimeout(live.rankTimer);
      send('cancelDesignReview')?.catch(()=>{});
    }
  }
  function close(){
    cancel();clearHeading(live);clearTrial(live);++serial;live=null;
    if(panel.open)panel.close();
    panel.replaceChildren();art.focus({preventScroll:true});
    InPlace.update();
  }
  function invalidate(){
    if(!panel.open)return;
    close();toast('The project changed. Open Ante again to check the current edit.');
  }
  function element(tag,text,cls){
    const el=document.createElement(tag);if(cls)el.className=cls;el.textContent=text;return el;
  }
  function collect(board){
    const selected=Select.members().filter(o=>!o.direction&&!o.privateNote&&!o.hidden&&o.role!=='source');
    const source=selected.length?selected:board.items.filter(o=>!o.direction&&!o.privateNote&&!o.hidden&&o.role!=='source');
    const g=document.createElement('canvas').getContext('2d');
    const items=source.map((o,i)=>{
      const layer=o.id?projected(o):o;
      const area=o.id&&layer.r?bounds([layer]):layer;
      const d=o.design||{},kind=d.mode==='pill'||o.lift?.kind==='button'?'button':o.kind;
      const item={id:i,kind,x:area.x,y:area.y,w:area.w,h:area.h,tracking:o.id?o.tracking:undefined,
        repair:!!o.lift?.repair,overlap:o.lift?.clipped||o.clipped?'back':o.lift?.flat?.[3]||o.flat?.[3],
        photo:!!(o.lift?.photoMask||o.lift?.matte||o.photo==='subject'),
        approximate:!!(o.lift&&o.kind==='text'&&!o.explicitFont||d.label&&!d.explicitFont)};
      if(o.lift?.scene)item.scene=Scene.measure(board,o);
      if(kind==='button'&&d.ink&&o.opacity===1)item.pair={ink:d.ink,fill:d.tone||d.base};
      if(o.id&&kind==='text'&&o.text&&o.fitType)item.fit=layoutType(g,layer).reduce((v,line)=>Math.min(v,line.factor),1);
      return item;
    });
    const chosen=selected.length===1?selected[0]:null;
    const authored=chosen?.id?(chosen.kind==='text'?chosen.text:chosen.design?.label):undefined;
    const spacing=selected.length>1&&selected.length===Select.members().length&&selected.every(o=>o.id)?
      DesignCheck.spacing(selected.map(o=>projected(o))):null;
    return {source,items,authored,spacing,selection:!!selected.length};
  }
  // Only a single authored text object qualifies. OCR guesses, temporary
  // previews, hidden layers and a button's embedded label do not.
  function headingSnapshot(){
    const s=live,o=s?.source[0],list=Select.members();
    if(!s||!valid(s)||!s.ctx.hasProject||!s.selection||list.length!==1||
       list[0]!==o||!o?.id||o.kind!=='text'||!current().items.includes(o)||
       o.hidden||o.lock||o.direction||o.privateNote||o.role==='source'||o.opacity===0||
       o.ocr||o.evidence==='ocr'||o.evidence==='screenshot'||o.preview||
       inlineLayer||before||document.hidden||!safeText(o.text)||o.text!==s.authored||
       current().items.filter(item=>item.id===o.id).length!==1)return null;
    return JSON.stringify({document:doc.id,board:activeId,capture:current().capture.ref,layer:o.id,
      revision:doc.revision,generation:serial,text:o.text,mode:by('anteMode').value});
  }
  // Compare a single current grant, not a project name. Both native and
  // browser deadlines apply. Wall time covers wake from sleep in WebKit.
  const lifetime=120000;
  const startTime=()=>({wall:Date.now(),tick:performance.now()});
  const elapsed=t=>Math.max(Date.now()-t.wall,performance.now()-t.tick);
  const exactKeys=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
    Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
  const bindingKeys=['project','layer','revision','mode','digest','sourceId','sourceVersion','epoch'];
  const replyKeys=['protocol','requestId','binding','status','before','after','reason','sourceLabel','action'];
  const safeText=value=>typeof value==='string'&&!!value.trim()&&Array.from(value).length<=1024&&
    !/[\u0000-\u0008\u000b-\u001f\ud800-\udfff]/u.test(value);
  function bindingOK(b,snapshot){
    return exactKeys(b,bindingKeys)&&typeof b.project==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(b.project)&&
      b.layer===snapshot.layer&&Number.isSafeInteger(b.revision)&&b.revision>=0&&b.revision===snapshot.revision&&
      b.mode===snapshot.mode&&typeof b.digest==='string'&&/^[a-f0-9]{64}$/.test(b.digest)&&
      b.sourceId==='heading'&&Number.isSafeInteger(b.sourceVersion)&&b.sourceVersion>=1&&
      Number.isSafeInteger(b.epoch)&&b.epoch>=0;
  }
  function answerOK(answer,id,binding,snapshot){
    if(!exactKeys(answer,replyKeys)||answer.protocol!=='ante.heading.v1'||answer.requestId!==id||
       !bindingOK(answer.binding,snapshot)||!bindingKeys.every(k=>binding[k]===answer.binding[k])||
       answer.sourceLabel!=='Approved hero heading'||answer.before!==snapshot.text||!safeText(answer.after))return false;
    const same=answer.before===answer.after;
    return answer.status===(same?'match':'different')&&answer.action===(same?'none':'edit-manually')&&
      answer.reason===(same?'The heading matches the approved wording.':'The heading differs from the approved wording.');
  }
  function clearHeading(s){
    const grant=s?.grant;
    if(!grant)return;
    s.grant=null;clearTimeout(grant.timer);
    const slot=by('anteHeading');
    if(slot){slot.hidden=true;slot.replaceChildren()}
    send('endHeading',{context:s.ctx.context,requestId:grant.id})?.catch(()=>{});
  }
  function expireHeading(id){
    const s=live;
    if(!s?.grant||s.grant.id!==id)return;
    clearHeading(s);
    const button=by('anteRecheck');
    if(button){
      button.textContent='Check saved heading again';
      button.disabled=false;button.hidden=false;
    }
    by('anteMemoryNote').textContent='Comparison ended.';
  }
  function clearTrial(s){
    if(!s?.trial)return;
    clearTimeout(s.trial.timer);s.trial=null;s.override=null;
  }
  function setMode(s,mode,expired=false){
    if(!valid(s))return invalidate();
    clearHeading(s);clearTrial(s);++serial;
    if(mode){
      s.override=mode;
      const trial=s.trial=startTime();
      trial.timer=setTimeout(()=>{if(live===s&&s.trial===trial)setMode(s,null,true)},lifetime);
    }
    render(s);refreshHeading(s,expired);
    if(expired)by('anteOrigin').textContent='Temporary mode ended · Saved mode restored';
  }
  function trialActive(s){
    if(!s.trial||elapsed(s.trial)<lifetime)return true;
    setMode(s,null,true);return false;
  }
  function refreshHeading(s,manual=false){
    const slot=by('anteHeading'),memory=by('anteMemory');
    by('anteApprove')?.remove();memory.replaceChildren();memory.hidden=true;
    slot.hidden=true;slot.replaceChildren();
    const frozen=headingSnapshot();
    s.heading=frozen;
    if(!frozen||!globalThis.crypto?.randomUUID)return;
    const snapshot=JSON.parse(frozen);
    const currentCheck=()=>live===s&&s.heading===frozen&&headingSnapshot()===frozen;
    const approve=element('button','Remember this heading…','ac-preview');
    approve.type='button';approve.id='anteApprove';
    by('anteExact').append(approve);
    approve.onclick=async()=>{
      if(!currentCheck()||!trialActive(s))return;
      clearHeading(s);
      approve.disabled=true;
      try{
        const ok=await send('approveHeading',{context:s.ctx.context,requestId:crypto.randomUUID()});
        if(ok===true&&currentCheck())close();
      }catch{if(currentCheck())toast('Unable to remember the heading. Your edit is unchanged.')}
      finally{if(currentCheck()){approve.disabled=false;refreshHeading(s,true)}}
    };
    if(s.ctx.hasHeading!==true)return;
    const again=element('button','Check saved heading','ac-preview');
    again.id='anteRecheck';again.type='button';
    const note=element('span','');note.id='anteMemoryNote';note.setAttribute('role','status');
    memory.append(note,again);memory.hidden=false;
    async function compare(explicit){
      if(!currentCheck()||!trialActive(s)||s.grant)return;
      const id=crypto.randomUUID(),props={context:s.ctx.context,requestId:id};
      const grant=s.grant={id,start:startTime(),limit:10000};
      const alive=()=>s.grant===grant&&currentCheck()&&trialActive(s)&&elapsed(grant.start)<grant.limit;
      const arm=()=>{
        clearTimeout(grant.timer);
        grant.timer=setTimeout(()=>expireHeading(id),Math.max(0,grant.limit-elapsed(grant.start)));
      };
      arm();again.disabled=true;again.hidden=true;note.textContent=explicit?'Checking…':'';
      try{
        const permit=await send(explicit?'requestHeading':'beginHeading',props);
        if(!alive()||!exactKeys(permit,['binding','validForMs'])||!bindingOK(permit.binding,snapshot)||
           !Number.isSafeInteger(permit.validForMs)||permit.validForMs<1||permit.validForMs>lifetime)throw Error();
        const binding={...permit.binding};
        grant.limit=Math.min(grant.limit,permit.validForMs);
        if(!alive())throw Error();
        arm();
        const answer=await send('checkHeading',props);
        if(!alive()||!answerOK(answer,id,binding,snapshot))throw Error();
        grant.limit=permit.validForMs;arm();
        note.textContent='';
        slot.append(element('strong',answer.sourceLabel));
        if(answer.status==='match')slot.append(element('p',answer.reason));
        else{
          slot.append(element('p','Selected  “'+answer.before+'”'),element('p','Approved  “'+answer.after+'”'));
          const edit=element('button','Edit manually','ac-preview');
          edit.type='button';
          edit.onclick=()=>{if(alive()){close();TypeEditor.open(s.source[0])}else expireHeading(id)};
          slot.append(edit);
        }
        const hide=element('button','Dismiss','ac-preview');hide.type='button';
        hide.onclick=()=>{
          if(s.grant!==grant)return;
          clearHeading(s);again.hidden=false;again.disabled=false;again.focus();
        };
        slot.append(hide);slot.hidden=false;
      }catch{
        if(s.grant!==grant)return;
        clearHeading(s);
        if(!currentCheck())return;
        again.disabled=false;
        if(explicit){again.hidden=false;note.textContent='No current match for this layer.'}
        else memory.hidden=true;
      }
    }
    again.onclick=()=>compare(true);
    if(!manual&&snapshot.mode!=='assistant')compare(false);
  }
  function selectionChanged(){
    if(live&&live.heading&&live.heading!==headingSnapshot())close();
  }
  function hideHeading(){if(panel.open)close()}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hideHeading()});
  function exactPanel(s){
    const root=by('anteExact');
    if(typeof s.authored!=='string'){root.remove();return}
    root.querySelector('input').oninput=async e=>{
      const required=e.target.value,result=root.querySelector('output');
      if(!required){result.textContent='';return}
      const outcome=DesignCheck.exact(required,s.authored,'authored');
      if(!valid(s))return invalidate();
      result.textContent=outcome==='unknown'?'Unable to check this label.':
        outcome==='passed'?'Exact match, including punctuation.':'Different wording. The layer reads “'+s.authored+'”.';
    };
  }
  function row(s,a,parent,index){
    const li=element('li',''),copy=element('div','');
    const label=element('b',a.title),detail=element('p',a.description);
    copy.append(label,detail);
    li.append(element('span',index,'ac-index'),copy);
    const item=s.source[a.id];
    if(a.scene&&s.selection&&s.source.length===1&&item&&!item.lock&&SceneView.eligible(item)){
      const inspect=element('button','Review scene','ac-preview');
      inspect.onclick=()=>{
        if(!valid(s)||Select.members()[0]!==item)return invalidate();
        close();SceneView.open(false);
      };
      copy.append(inspect);
    }
    if(a.previewInk&&s.selection&&s.source.length===1&&item&&!item.lock){
      const swatch=element('button',a.previewFill?'Try '+index:'Preview color','ac-preview');
      const sample=element('span','Aa');
      sample.style.background=a.previewFill||s.items[a.id].pair.fill;sample.style.color=a.previewInk;
      swatch.prepend(sample);
      swatch.onclick=()=>{
        if(!valid(s)||Select.members()[0]!==item)return invalidate();
        close();Appearance.open(item,a.previewInk,a.previewFill);
      };
      copy.append(swatch);
    }
    if(item?.id&&!item.lock&&!item.hidden&&!item.direction&&!item.privateNote&&!s.selection){
      const pick=element('button','Select','ac-pick');
      pick.onclick=()=>{
        if(!valid(s)||!current().items.includes(item)||item.hidden||item.privateNote||item.lock)return invalidate();
        close();setTool('select');Select.assign([item]);
      };
      li.append(pick);
    }
    parent.append(li);
    return li;
  }
  function render(s){
    if(!valid(s))return invalidate();
    cancel();
    const result=DesignCheck.inspect(s.items,size(s.board,widthOf(s.board)),s.ctx,s.override);
    const {measures,issues,directions,mode}=result;
    const assistant=mode==='assistant';
    by('anteMode').value=mode;
    const ideas=by('anteConcepts'),findings=by('anteFindings');
    if(mode==='director'&&!issues.some(a=>a.priority>=95))findings.before(ideas);
    else findings.after(ideas);
    if(by('anteExact'))by('anteExact').open=false;
    const single=measures.length===1?measures[0]:null;
    const title=single?(single.kind==='button'?'Button':single.kind==='text'?'Lettering':single.kind==='image'?'Image':'Selection'):
      measures.length?measures.length+(s.selection?' selected layers':' edited layers'):'Select something to check';
    by('anteTitle').textContent=title;
    by('anteMetrics').textContent=single?single.w+' × '+single.h+' px  ·  x '+single.x+'  y '+single.y+(single.contrast!=null?'  ·  '+(single.estimated?'≈ ':'')+single.contrast+':1':''):
      measures.length?'Current image  ·  '+s.board.width+' × '+s.board.height+' px':'Click a label, button or image, then open Ante.';
    const layout=by('anteSpacing');layout.replaceChildren();layout.hidden=!s.spacing;
    if(s.spacing){
      layout.append(element('p',s.spacing.label));
      if(!assistant&&!s.spacing.equal&&s.spacing.suggested!==null){
        const preview=element('button','Preview '+s.spacing.suggested+' px gaps','ac-preview');
        preview.onclick=()=>{
          if(!valid(s)||!trialActive(s)||!s.source.every(o=>Select.members().includes(o))||
              Select.members().length!==s.source.length)return invalidate();
          close();InPlace.tryLayout(false,true);
        };
        layout.append(preview);
      }
    }
    panel.dataset.mode=mode;panel.scrollTop=0;
    by('anteReset').hidden=!s.override;
    const scope=s.override?'This check · 2 min':s.ctx.projectMode?'Project mode':s.ctx.hasProject?'Using personal mode':'Personal mode';
    by('anteOrigin').textContent=scope+' · '+(s.ctx.hasProject?'Project active':'No project');
    by('anteEngine').textContent='Local checks only';
    const list=by('anteRows');list.replaceChildren();
    const lead=by('anteLead');lead.hidden=!measures.length;
    lead.textContent=assistant?'Only your edit. No design suggestions.':issues.length?'Check first':'No flags in the measured details.';
    if((assistant||!issues.length)&&!single){
      for(const m of measures.slice(0,6))row(s,{id:m.id,title:m.kind[0].toUpperCase()+m.kind.slice(1),
        description:m.w+' × '+m.h+' px at ('+m.x+', '+m.y+')'},list,String(m.id+1).padStart(2,'0'));
    }
    const flagRows=new Map();
    for(const [i,a] of issues.entries()){
      const li=row(s,a,list,String(i+1).padStart(2,'0'));
      if(!flagRows.has(a.key))flagRows.set(a.key,li);
    }
    const routes=by('anteRoutes');routes.replaceChildren();by('anteIdeas').hidden=!directions.length;
    directions.forEach((a,i)=>row(s,a,routes,i?'B':'A'));
    const local=by('anteLocal'),rank=by('anteRank'),note=by('anteResult'),flags=[...flagRows.keys()];
    local.hidden=!s.ctx.context||flags.length<2;
    const info='Only issue names go to Qwen on this Mac. Your copy and image stay in Ante.';
    note.textContent=info;rank.disabled=false;rank.textContent='Ask Qwen what to check first';
    rank.onclick=async()=>{
      if(!valid(s))return invalidate();
      if(!trialActive(s))return;
      if(s.waiting){cancel();note.textContent='Canceled. Your edit is unchanged.';rank.textContent='Try again';return}
      const id=++run;s.waiting=true;note.textContent='Checking both orders with local Qwen…';rank.textContent='Cancel';
      s.rankTimer=setTimeout(()=>{
        if(id!==run||live!==s||!s.waiting)return;
        cancel();
        note.textContent='Local review took too long. You can still use the checks above.';
        rank.textContent='Try again';
      },12000);
      try{
        const answer=await send('rankDesign',{context:s.ctx.context,mode,flags});
        if(id!==run||live!==s||!trialActive(s))return;
        if(!valid(s)||answer?.context!==s.ctx.context)return invalidate();
        if(answer?.agreed===false){
          note.textContent='Qwen chose differently when the order changed. Use the checks above.';
          rank.textContent='Try again';
          return;
        }
        const li=flagRows.get(answer?.pick);
        if(!li)throw Error();
        const critical=issues.find(i=>i.priority>=95);
        const first=critical?flagRows.get(critical.key):li;
        first.classList.add('ac-choice');
        const title=first.querySelector('b').textContent;
        by('anteEngine').textContent='Local checks + Qwen';
        note.textContent=first===li?'Qwen recommends “'+title+'” first.':
          'Start with “'+title+'”. Qwen also flagged “'+li.querySelector('b').textContent+'”.';
        rank.textContent='Show first check';
        rank.onclick=()=>{
          if(!valid(s))return invalidate();
          first.tabIndex=-1;first.focus({preventScroll:true});
          first.scrollIntoView({block:'center',behavior:'instant'});
        };
      }catch{
        if(id===run){note.textContent='No verified response. Check that local Qwen is running. You can still use the checks above.';rank.textContent='Try again'}
      }finally{if(id===run){clearTimeout(s.rankTimer);s.waiting=false}}
    };
  }
  async function open(){
    if(panel.open||!current()?.capture||InPlace.busy())return;
    const token=++serial,board=current(),version=stamp();
    panel.replaceChildren(element('p','Checking this edit…'));panel.showModal();InPlace.update();
    let ctx={};
    try{
      if(NativeChannel.available())ctx=await send('creativeContext');
      await document.fonts.ready;
      if(token!==serial||!panel.open)return;
      if(board!==current()||version!==stamp())return invalidate();
      const gathered=collect(board);
      if(gathered.selection&&gathered.items.length===1&&!gathered.items[0].pair){
        const o=gathered.source[0];
        if(gathered.items[0].kind==='button'||o.faint){
          gathered.items[0].pair=await Appearance.previewPair(o);
          if(token!==serial||!panel.open)return;
          if(board!==current()||version!==stamp()||Select.members()[0]!==o)return invalidate();
        }
      }
      if(gathered.items.some(a=>a.kind==='button'&&a.pair)){
        const colors=Appearance.sampledColors(board);
        for(const a of gathered.items)if(a.pair)a.palette=colors;
      }
      const s=live={board,ctx,stamp:version,...gathered};
      panel.innerHTML='<header><strong><span aria-hidden="true">✦</span> Ante</strong>'+
       '<select id="anteMode" aria-label="Creative mode for this check"></select>'+
       '<button id="anteClose" aria-label="Close design check">×</button></header>'+
       '<section><div id="anteScope"><div id="anteOrigin"></div><button id="anteReset" hidden>Reset mode</button></div><h2 id="anteTitle"></h2><p id="anteMetrics"></p><div id="anteSpacing" hidden></div>'+
       '<div id="anteHeading" role="status" hidden></div><div id="anteMemory" hidden></div>'+
       '<details id="anteExact"><summary>Check exact wording</summary><label for="anteCopy">Approved copy</label>'+
       '<input id="anteCopy" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="1024" placeholder="Enter the approved copy">'+
       '<output aria-live="polite"></output></details>'+
       '<div id="anteFindings"><h3 id="anteLead"></h3><ol id="anteRows"></ol></div><div id="anteConcepts"><h3 id="anteIdeas">Two directions to try</h3><ol id="anteRoutes"></ol></div>'+
       '<p id="anteEngine"></p><div id="anteLocal"><button id="anteRank"></button><p id="anteResult" role="status"></p></div></section>'+
       '<footer><button id="anteReview">Review instructions</button><button id="anteBack">Back to edit</button></footer>';
      for(const [key,label] of Object.entries(DesignCheck.profiles))by('anteMode').add(new Option(label,key));
      by('anteMode').onchange=e=>setMode(s,e.target.value);
      by('anteReset').onclick=()=>setMode(s,null);
      by('anteClose').onclick=by('anteBack').onclick=close;
      by('anteReview').onclick=()=>{if(!valid(s))return invalidate();close();InPlace.perform('review')};
      exactPanel(s);render(s);refreshHeading(s);by('anteMode').focus({preventScroll:true});
    }catch{
      if(token===serial){close();toast('Unable to check this selection. Your edit is unchanged.')}
    }
  }
  panel.addEventListener('cancel',e=>{e.preventDefault();close()});
  panel.addEventListener('keydown',e=>e.stopPropagation());
  return {open,invalidate,headingSnapshot,hideHeading,expireHeading,selectionChanged,get active(){return panel.open}};
})();
