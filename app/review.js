'use strict';
const Review=(()=>{
  let drafts=new Map(),panel=null,ticket=0;
  const active=()=>!!(panel&&sheet.open&&$('reviewGrid'));
  const initial=()=>({rule:'',protect:'',exclusions:[],custom:null,basedOn:'',basedRevision:'',limited:false});
  const limit=24000;
  const sizeNotice='Instructions exceed the 24,000-unit limit. Shorten them in Review or send a smaller edit.';
  function load(records){
    drafts=new Map();
    if(!Array.isArray(records))return;
    for(const data of records.slice(0,60)){
      if(!data||!doc.boards.some(b=>b.id===data.id))continue;
      const d=initial();
      // The transfer budget is not a storage limit. The generated reference
      // can be longer than the user's wording, including after reopening.
      for(const key of ['custom','basedOn'])if(typeof data[key]==='string')d[key]=data[key];
      for(const key of ['rule','protect','basedRevision'])
        if(typeof data[key]==='string'&&data[key].length<=limit)d[key]=data[key];
      if(Array.isArray(data.exclusions))d.exclusions=data.exclusions.filter(x=>typeof x==='string'&&x.length<=80).slice(0,3000);
      if(data.generatedChoice===true)d.generatedChoice=true;
      if(data.imageOnly===true)d.imageOnly=true;
      d.limited=data.limited===true;drafts.set(data.id,d);
    }
  }
  function snapshot(){
    return Array.from(drafts,([id,d])=>({id,...d})).filter(x=>doc.boards.some(b=>b.id===x.id));
  }
  function selectedMarks(b,d){return Changes.marks(b).filter(o=>!d.exclusions.includes(o.id))}
  function exportMarks(b,marked){
    const d=drafts.get(b.id)||initial();
    return marked?selectedMarks(b,d).map(o=>o.id):[];
  }
  function revision(){
    return [doc.id,activeId,doc.revision,widthOf(current()),current().capture?.ref||'native'].join('.');
  }
  function prompt(b,base,width,d){
    const buttons=Picker.status().regions.filter(r=>r.kind==='button');
    const button=buttons.length===1&&!b.items.some(o=>o.lift?.kind==='button')?buttons[0]:null;
    return Changes.describe(b,base,width,{...d,button,markIds:selectedMarks(b,d).map(o=>o.id)});
  }
  function denied(b,d,text){
    // A formerly shared mark may since have become private. Never silently
    // reuse the corresponding private text in a manually edited prompt.
    return b.items.filter(o=>o.direction&&(o.hidden||o.privateNote||Changes.detached(b,o)||d.exclusions.includes(o.id)))
      .flatMap(o=>[o.text,o.instruction]).some(v=>v?.trim()&&Changes.tidy(text).includes(Changes.tidy(v)));
  }
  function brief(){
    const b=current(),d=drafts.get(b.id)||initial(),base=original.boards.find(v=>v.id===b.id);
    const auto=prompt(b,base,widthOf(b),d);
    // The standalone text shortcut follows the same decision as Review.
    // Never silently replace an edited prompt or export a now-private rule.
    if(d.custom!==null&&(auto!==d.basedOn||revision()!==d.basedRevision))return null;
    const text=d.custom??auto;
    return !text.trim()||denied(b,d,text)?null:text;
  }
  // Seal the edit at the click, before even asking the native host for context.
  // A rounded description alone cannot identify a subpixel move or a new mask.
  function prepare(){
    const b=current(),rev=revision(),text=brief(),d=drafts.get(b.id)||initial();
    if(d.custom?.length>limit)throw Error(sizeNotice);
    if(!b.capture||!text)throw Error('Check your instructions in Review with ⌘Enter.');
    const width=widthOf(b),edit=Changes.snapshot(b,exportMarks(b,true),width,rev);
    const {board,ids}=edit;
    const compact=()=>Changes.describe(board,original.boards.find(v=>v.id===b.id),width,
      {...d,compact:true,markIds:ids});
    const prompt=d.custom??compact();
    if(!prompt)throw Error('Make an edit or add a shared comment first.');
    if(denied(b,d,prompt))throw Error('Check the private notes in Review.');
    if(prompt.length>limit)throw Error(sizeNotice);
    const movedLabel=board.items.some(o=>!o.direction&&o.kind==='image'&&
      (o.lift?.kind==='text'||o.lift?.inkMask)&&o.w===o.lift.w&&o.h===o.lift.h&&!o.r&&
      (o.x!==o.lift.x||o.y!==o.lift.y));
    const custom=d.custom!==null&&!(d.generatedChoice&&(prompt===d.basedOn||prompt===compact()));
    const draft=JSON.stringify(d);
    function check(){
      if(b!==current()||revision()!==edit.record.revision||draft!==JSON.stringify(drafts.get(b.id)||initial())||
        !edit.matches(b,exportMarks(b,true))||brief()!==text||denied(b,d,prompt))
        throw Error('The edit changed. Press Done again.');
    }
    async function render(context=null){
      if(board.items.some(o=>o.typeLayout))await document.fonts.ready;
      await Promise.all(board.items.filter(o=>o.src).map(o=>picture(o.src).decode()));
      check();
      const screen=artwork(board,ids,width);
      const image=encode(screen,ids).url;
      const packet={image,text:prompt,movedLabel,marked:!!ids.length,custom};
      if(context!==null)packet.approval=await verifyPair(screen,packet,context);
      check();
      return packet;
    }
    return {render,check};
  }
  async function packet(){return prepare().render()}
  function artwork(b,ids,width,limited=false){
    const height=size(b,width).height;
    const scale=limited?Math.min(1,1440/Math.max(width,height)):b.capture?.scale||1;
    const w=Math.round(width*scale),h=Math.round(height*scale);
    if(w*h>26000000||w>15000||h>15000)throw Error('Choose a smaller preview width or reduce the image size.');
    for(const o of b.items)if(o.fixedLabel&&!o.hidden&&!AnteButtonFit.valid(project(b,o,false,width)))
      throw Error('The button label no longer fits. Enlarge the button or undo the style change.');
    const screen=document.createElement('canvas');screen.width=w;screen.height=h;
    const c=screen.getContext('2d');
    c.scale(w/width,h/height);
    renderBoard(c,Changes.layerSet(b,ids),width,ids.length>0);
    return screen;
  }
  function imagesFor(b,ids,width,limited){
    return encode(artwork(b,ids,width,limited),ids);
  }
  function encode(screen,ids){
    const {width:w,height:h}=screen;
    const url=screen.toDataURL('image/png');
    if(!url.startsWith('data:image/png;base64,'))throw Error('This preview could not be rendered.');
    return {url,w,h,size:Math.floor((url.length-22)*.75),name:ids.length?'Kodo-direction.png':'Kodo-clean.png'};
  }
  // Compare the decoded file to the actual approved render, one strip at a time.
  // Bind both fields to this one native operation. The receipt stays in memory.
  async function verifyPair(screen,p,token){
    const {width,height}=screen;
    if(width>6000||height>6000||width*height>16000000)
      throw Error('Choose a smaller area to paste. The maximum is 16 megapixels and 6000 pixels per side.');
    if(/[\ud800-\udfff]/u.test(p.text))throw Error('Check the characters in Review and press Done again.');
    const failed=()=>Error('Could not verify both files. Press Done again.');
    if(typeof token!=='string'||!token||!globalThis.crypto?.subtle)throw failed();
    const decoded=new Image();decoded.src=p.image;
    try{await decoded.decode()}catch{throw failed()}
    if(decoded.naturalWidth!==width||decoded.naturalHeight!==height)throw failed();
    const strip=document.createElement('canvas');
    strip.width=width;strip.height=Math.min(128,height);
    const a=screen.getContext('2d'),b=strip.getContext('2d',{willReadFrequently:true});
    b.globalCompositeOperation='copy';
    for(let y=0;y<height;y+=strip.height){
      const h=Math.min(strip.height,height-y);
      b.drawImage(decoded,0,y,width,h,0,0,width,h);
      const left=new Uint32Array(a.getImageData(0,y,width,h).data.buffer);
      const right=new Uint32Array(b.getImageData(0,0,width,h).data.buffer);
      for(let i=0;i<left.length;i++)if(left[i]!==right[i])throw failed();
    }
    const flags=[p.custom,p.marked,p.movedLabel].map(Number).join('');
    const frame=['ante-pair-v1',token,width+'x'+height,flags,p.image,p.text].join('\n');
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(frame));
    const digest=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
    return {width,height,digest};
  }
  const bytes=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
  const idButton=(id,text,style='')=>'<button type="button" class="'+style+'" id="'+id+'">'+text+'</button>';
  function preview(which){
    const p=panel;
    if(which==='difference'&&!p.diff){
      if(!p.original||!p.images[0]||p.loading)return;
      try{
        const a=artwork(p.base,[],p.width,p.draft.limited),b=artwork(p.board,[],p.width,p.draft.limited);
        p.diff=Fidelity.diff(a,b,Fidelity.allowed(p.board,p.base,p.width,b.width,b.height));
      }catch{$('attachmentInfo').textContent='Compare equal sizes or limit images to 1440 px.';return}
    }
    const file=which==='difference'?p.diff:which==='original'?p.original:which==='marked'?p.images[1]:p.images[0];
    if(!file)return;
    p.view=which;
    if($('copyImage')){
      $('copyImage').hidden=which==='original'||which==='difference';
      $('copyImage').textContent=which==='marked'?'Copy marked PNG':'Copy clean PNG';
    }
    $('attachment').src=file.url;
    $('attachment').alt=which==='original'?'Original for comparison only':file.name;
    $('attachmentInfo').textContent=(which==='original'?'Original · excluded':file.name)+' · '+file.w+' × '+file.h+' · '+bytes(file.size);
    if(which==='difference')$('attachmentInfo').textContent=file.count.toLocaleString()+' changed pixels · '+
      (file.spill?'Red marks '+file.spill.toLocaleString()+' outside expected areas. First at '+file.first.join(', '):'All within edit areas')+(p.draft.limited?' · Reduced preview':' · Preview only');
    for(const el of document.querySelectorAll('#viewTabs button'))el.setAttribute('aria-pressed',String(el.dataset.view===which));
  }
  function update(){
    if(!active())return;
    const p=panel,d=p.draft,b=p.board,body=$('replyText').value;
    const payload={text:body,images:p.images,revision:p.rev,destinationEpoch:p.destinationEpoch};
    const issue=window.kodoHost?.validate(payload)||'';
    const changed=p.rev!==revision(),needsConfirmation=p.stale&&!$('acceptFrozen')?.checked;
    const pending=p.busy||window.kodoHost?.snapshot().state==='pending';
    const extra=changed?'The board changed. Close and review the current revision.':
      p.loading?'Rendering images…':p.problem? p.problem:
      needsConfirmation?'The build changed. Confirm this earlier view before returning.':
      denied(b,d,body)?'Remove the excluded note from the prompt, behavior or protected choices.':
      p.outdated?'Your wording predates this edit. Review it or regenerate.':
      body.length>limit?sizeNotice:!body.trim()?'Write a prompt before returning.':issue;
    const host=window.kodoHost?.prepare(p.rev);
    const shifted=!!host&&p.destinationEpoch!==host.destinationEpoch;
    const manual=!host?.bound||!host.draft||!host.images||!host.text;
    const destination=$('replyDestination');
    destination.textContent=manual?'Manual return · no linked draft':
      'Local rehearsal · '+host.label+' · unsent';
    const message=extra||(shifted&&host.bound?'Chat changed. Close and reopen Review in the original chat.':
      host?.reason||'Copy the prompt and attach the saved PNGs to your draft.');
    $('returnStatus').textContent=message;
    $('returnStatus').classList.toggle('warning',!!extra);
    $('copyPrompt').disabled=pending||changed||needsConfirmation||body.length>limit||!body.trim()||denied(b,d,body)||p.outdated;
    $('saveReply').disabled=$('copyPrompt').disabled||p.loading||!!p.problem||!p.images.length;
    $('appendDraft').disabled=!!extra||pending||shifted||!host?.ready;
    $('appendDraft').hidden=!pilot||directEdit;
    $('appendDraft').textContent=host?.state==='added'?'Added to draft':pending?'Adding…':host?.state==='rejected'?'Retry draft':'Add to draft';
    $('keepPrompt').hidden=!p.outdated;
    $('cancelReview').disabled=pending;
    $('replyText').readOnly=!!pending;
    for(const el of sheet.querySelectorAll('input, #regenerate, #keepPrompt, #protectAction'))el.disabled=!!pending;
    for(const el of sheet.querySelectorAll('[data-save-image]'))el.disabled=changed||pending||needsConfirmation||p.loading||!!p.problem;
    if($('copyImage'))$('copyImage').disabled=$('saveReply').disabled;
    if($('saveSet'))$('saveSet').disabled=$('saveReply').disabled;
    p.payload=payload;
  }
  async function render(){
    const p=panel,seq=++ticket;
    p.diff=null;p.loading=true;p.problem='';p.images=[];p.original=null;
    $('attachment').removeAttribute('src');$('attachmentInfo').textContent='Rendering…';$('attachmentFiles').replaceChildren();
    const ids=selectedMarks(p.board,p.draft).map(o=>o.id);
    $('markedTab').hidden=!ids.length;
    $('originalTab').hidden=!p.base;$('diffTab').hidden=!p.base;
    update();
    try{
      await document.fonts.ready;
      const objects=p.board.items.concat(p.base?.items||[]);
      await Promise.all(objects.filter(o=>o.kind==='image'&&!o.hidden&&!o.privateNote).map(o=>picture(o.src).decode()));
      if(seq!==ticket||panel!==p||!active()||p.rev!==revision())return;
      p.images=[imagesFor(p.board,[],p.width,p.draft.limited)];
      if(ids.length)p.images.push(imagesFor(p.board,ids,p.width,p.draft.limited));
      if(p.base)p.original=imagesFor(p.base,[],p.width,p.draft.limited);
      $('attachmentFiles').innerHTML=p.images.map((img,i)=>'<button type="button" class="border" data-save-image="'+i+'" title="Save '+img.name+'">'+ico('import')+' Save '+(i?'marked':'clean')+' PNG</button>').join('');
      $('fileCount').textContent=p.images.length+(p.images.length===1?' image':' images')+' · '+bytes(p.images.reduce((n,i)=>n+i.size,0));
      preview(p.view==='marked'&&ids.length?'marked':'clean');
    }catch(err){
      if(seq!==ticket)return;
      p.problem='Image unavailable. '+(err instanceof DOMException?'Check the source or use smaller images.':err.message);
      $('attachmentInfo').textContent='No image ready.';
    }finally{if(seq===ticket&&active()){p.loading=false;update()}}
  }
  function wording(){
    const p=panel,d=p.draft,auto=prompt(p.board,p.base,p.width,d);
    p.generated=auto;
    p.outdated=d.custom!==null&&(d.basedOn!==auto||d.basedRevision!==p.rev);
    $('replyText').value=d.custom??auto;
    update();
  }
  function open(){
    const board=current(),base=original.boards.find(b=>b.id===board.id),width=widthOf(board);
    const d=clone(drafts.get(board.id)||initial());
    const detached=board.items.some(o=>o.direction&&!o.hidden&&!o.privateNote&&Changes.detached(board,o));
    const notes=Changes.marks(board),stale=Capture.isStale(board);
    const option=board.ticket||board.capture?.source==='preview'||board.items.some(o=>o.role==='button');
    const tag=board.capture?'Flat image · estimates':'Artboard · measured';
    panel={board,base,width,stale,draft:d,opened:JSON.stringify(d),rev:revision(),view:'clean',loading:true,images:[],original:null,
      destinationEpoch:window.kodoHost?.snapshot().destinationEpoch};
    sheet.innerHTML='<div class="reviewHead"><div><h2>Review changes</h2><small>'+esc(board.name)+' · Revision '+doc.revision+' · '+tag+'</small></div>'+
      '<div class="line"><strong id="replyDestination"></strong>'+idButton('cancelReview',ico('x')+' Cancel')+'</div></div>'+
      '<div id="reviewGrid"><section class="attachments"><div class="line">'+
      '<div id="viewTabs" role="group" aria-label="Compare attachments">'+
      '<button type="button" id="originalTab" data-view="original">Original</button>'+
      '<button type="button" data-view="clean">Clean</button>'+
      '<button type="button" id="diffTab" data-view="difference">Difference</button>'+
      '<button type="button" id="markedTab" data-view="marked">Marked</button></div><small id="fileCount"></small></div>'+
      '<div class="reviewImage"><img alt="Clean reference" id="attachment"></div>'+
      '<small id="attachmentInfo"></small><div class="reviewFiles" id="attachmentFiles"></div>'+
      idButton('saveReply',ico('import')+' Save reply ZIP','border')+
      '<label><input id="smallImage" type="checkbox" '+(d.limited?'checked':'')+'>Limit images to 1440 px</label>'+
      (stale?'<label class="warning"><input id="acceptFrozen" type="checkbox">Use this earlier build revision</label>':'')+
      (detached?'<small class="warning" id="missingTarget">A direction layer has a hidden or missing target. It stays out of the reply. Choose a target in the inspector to include it.</small>':'')+
      (notes.length?'<fieldset><legend>Include on the marked copy</legend>'+notes.map((o,i)=>{
        const t=board.items.find(a=>!a.hidden&&!a.privateNote&&a.id===o.target);
        return '<label><input type="checkbox" data-note="'+i+'" '+(!d.exclusions.includes(o.id)?'checked':'')+'><span>'+esc((t?Layers.name(t,board):o.regionKind?'Suggested '+o.regionKind:'Page')+' · '+(o.instruction||o.text||o.name))+'</span></label>';
      }).join('')+'</fieldset>':'')+'</section>'+
      '<section class="response"><div class="line"><h3>Editable prompt</h3>'+idButton('regenerate','Regenerate')+'</div>'+
      '<textarea spellcheck="true" id="replyText" aria-label="Editable prompt"></textarea>'+
      '<label>Behavior to build<input id="mobileRule" maxlength="900" placeholder="On phones, stack the date below the button." value="'+esc(d.rule)+'"></label>'+
      '<label>Keep unchanged<input id="protectedChoice" maxlength="900" placeholder="Name any protected choices" value="'+esc(d.protect)+'"></label>'+
      (option?idButton('protectAction','+ Keep navigation and ticket action','hintButton'):'')+
      '<small>Private notes and the original image stay out of this reply.</small></section></div>'+
      '<div class="reviewFooter"><span id="returnStatus" role="status"></span><div class="reviewFiles">'+
      idButton('keepPrompt','Keep my wording','border')+idButton('copyPrompt',ico('copy')+' Copy prompt','border')+
      idButton('appendDraft','Add to draft','solid')+'</div></div>';
    if(window.kodoTransfer){
      const transfer=window.kodoTransfer,container=document.createElement('div');
      container.className='reviewFiles externalActions';
      container.innerHTML=idButton('copyImage','Copy clean PNG','solid')+
        (transfer.saveSet?idButton('saveSet','Save files…','border'):'');
      $('attachmentInfo').after(container);
      if(window.InPlace?.active())$('copyPrompt').before($('copyImage'));
      window.kodoOverlay?.review();
      $('copyImage').onclick=async e=>{
        update();
        const p=panel,seq=ticket;
        if(!e.isTrusted||!active()||$('copyImage').disabled||p.view==='original')return;
        const file=p.images[p.view==='marked'?1:0];
        if(!file||$('attachment').getAttribute('src')!==file.url)return;
        const label=p.view==='marked'?'Marked':'Clean';
        const ok=await transfer.copyImage(file);
        if(p===panel&&seq===ticket&&active())$('returnStatus').textContent=ok?
          label+' image copied. Check the chat before pasting.':'Image copy unavailable. Use Save PNG instead.';
      };
      if($('saveSet'))$('saveSet').onclick=async e=>{
        update();
        if(!e.isTrusted||!active()||$('saveSet').disabled)return;
        const p=panel,seq=ticket,body=$('replyText').value;
        const ok=await transfer.saveSet(body,p.images);
        if(p===panel&&seq===ticket&&active()&&body===$('replyText').value)$('returnStatus').textContent=ok?
          'Reviewed files saved. Attach the PNGs and paste the instructions in the intended chat.':'No complete set saved. Try Save reply ZIP.';
      };
    }
    sheet.setAttribute('aria-label','Review changes');
    // Both revisions use the same width, maximum page height and top
    // origin. A responsive stack change must not silently change zoom.
    const comparisonHeight=Math.max(size(board,width).height,base?size(base,width).height:0);
    $('attachment').style.setProperty('--frame-ratio',String(width/comparisonHeight));
    if(!sheet.open)sheet.showModal();
    $('reviewGrid').onsubmit=e=>e.preventDefault();
    const session=panel;
    session.endTrials=Trials.attach($('regenerate'),()=>{
      if(panel!==session||session.rev!==revision()||session.busy||session.loading||session.problem||session.outdated||
         board!==current()||!active())return;
      const text=$('replyText').value;
      const alternative=Changes.describe(board,base,width,{...d,compact:true,markIds:selectedMarks(board,d).map(o=>o.id)});
      if(!text.trim()||!alternative||denied(board,d,text)||denied(board,d,alternative))return;
      const key=JSON.stringify([revision(),board.capture?.digest,d.rule,d.protect,d.exclusions,d.imageOnly,
        session.generated,alternative,board.items.map(o=>[o.id,o.x,o.y,o.w,o.h,o.r,o.hidden])]);
      return Object.freeze({key,text,alternative,custom:d.custom,generated:d.generatedChoice});
    },(text,generated)=>{
      if(generated)d.generatedChoice=true;else delete d.generatedChoice;
      d.custom=text;d.basedOn=text===null?'':session.generated;d.basedRevision=text===null?'':session.rev;wording();
    });
    $('cancelReview').onclick=()=>{if(!panel.busy)sheet.close()};
    $('replyText').oninput=()=>{
      delete d.generatedChoice;d.custom=$('replyText').value;
      if(!panel.outdated){d.basedOn=panel.generated;d.basedRevision=panel.rev}
      update();
    };
    $('keepPrompt').onclick=()=>{d.basedOn=panel.generated;d.basedRevision=panel.rev;wording()};
    $('regenerate').onclick=()=>{delete d.generatedChoice;d.custom=null;d.basedOn='';d.basedRevision='';wording()};
    if(board.capture&&(window.kodoOverlay||d.imageOnly)){
      const kind=document.createElement('select');
      kind.id='replyKind';kind.setAttribute('aria-label','Instructions for');
      kind.innerHTML='<option value="build">Build</option><option value="image">Image</option>';
      kind.value=d.imageOnly?'image':'build';
      $('regenerate').before(kind);
      const tune=()=>{
        const label=$('mobileRule').parentElement;
        label.firstChild.textContent=d.imageOnly?'Image instructions':'Behavior to build';
        $('mobileRule').placeholder=d.imageOnly?'Keep the lighting and framing.':'On phones, stack the date below the button.';
        if($('protectAction'))$('protectAction').hidden=!!d.imageOnly;
      };
      tune();
      kind.onchange=()=>{
        if(kind.value==='image')d.imageOnly=true;else delete d.imageOnly;
        tune();wording();
      };
    }
    $('mobileRule').oninput=()=>{d.rule=$('mobileRule').value;wording()};
    $('protectedChoice').oninput=()=>{d.protect=$('protectedChoice').value;wording()};
    if($('protectAction'))$('protectAction').onclick=()=>{
      const text='Keep navigation unchanged and the ticket action working.';
      if(!d.protect.includes(text)){
        d.protect=[d.protect,text].filter(Boolean).join(' ');$('protectedChoice').value=d.protect;wording();
      }
    };
    $('viewTabs').onclick=e=>{const el=e.target.closest('button');if(el)preview(el.dataset.view)};
    $('viewTabs').onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)||panel.busy||panel.loading)return;
      const tabs=[...$('viewTabs').querySelectorAll('button:not([hidden])')];
      const i=tabs.indexOf(e.target);if(i<0||!panel.images.length)return;
      const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      e.preventDefault();preview(tabs[next].dataset.view);tabs[next].focus();
    };
    $('smallImage').onchange=()=>{d.limited=$('smallImage').checked;render()};
    if(stale)$('acceptFrozen').onchange=update;
    for(const el of sheet.querySelectorAll('[data-note]'))el.onchange=()=>{
      const id=notes[+el.dataset.note].id;
      d.exclusions=d.exclusions.filter(k=>k!==id);if(!el.checked)d.exclusions.push(id);
      wording();render();
    };
    $('saveReply').onclick=async()=>{
      update();if($('saveReply').disabled)return;
      const p=panel,status=$('returnStatus'),seq=ticket;
      try{
        const blob=replyBundle(p.payload.text,p.payload.images);
        if(pilot&&window.kodoHost.snapshot().fileDownloads){
          const url=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(blob)});
          if(p!==panel||seq!==ticket||p.rev!==revision()||$('saveReply').disabled)return;
          if(await window.kodoHost.download({name:'Kodo-reply.zip',url}))return;
        }
        download('Kodo-reply.zip',blob);
        status.textContent='Reply prepared with prompt.txt and the reviewed PNGs.';
      }catch{status.textContent='Could not package this reply. Save the PNGs individually.'}
    };
    $('copyPrompt').onclick=async()=>{
      update();if($('copyPrompt').disabled)return;
      const el=$('replyText'),label=$('returnStatus');el.focus();el.select();
      let ok=false;
      try{
        if(window.kodoTransfer?.copyText)ok=await window.kodoTransfer.copyText(el.value);
        else{await navigator.clipboard.writeText(el.value);ok=true}
      }
      catch{try{ok=document.execCommand('copy')}catch{}}
      label.textContent=ok?'Prompt copied. The images are available separately.':'Prompt selected. Use ⌘C or Ctrl+C to copy.';
    };
    $('attachmentFiles').onclick=async e=>{
      const button=e.target.closest('button[data-save-image]');if(!button)return;
      update();if(button.disabled)return;
      const file=panel.images[+button.dataset.saveImage];if(!file)return;
      if(window.kodoHost?.download&&await window.kodoHost.download(file))return;
      const blob=new Blob([pngBytes(file.url)],{type:'image/png'});
      download(file.name,blob);
    };
    $('appendDraft').onclick=async e=>{
      const p=panel;update();
      if($('appendDraft').disabled||p.busy||p.rev!==revision())return;
      p.busy=true;update();
      try{await window.kodoHost.append(p.payload,e)}finally{p.busy=false;update()}
    };
    wording();render();
  }
  window.addEventListener('kodo-host',update);
  sheet.addEventListener('cancel',e=>{if(panel?.busy)e.preventDefault()});
  sheet.addEventListener('close',()=>{
    if(!panel||sheet.open)return;
    const {board,draft,opened}=panel;panel.endTrials?.();
    ticket++;panel=null;sheet.removeAttribute('aria-label');sheet.replaceChildren();
    if(JSON.stringify(draft)!==opened&&doc.boards.includes(board)){
      drafts.set(board.id,draft);save();
    }
    renderHeader();
  });
  return {prepare,packet,open,load,snapshot,brief,active,imagesFor,exportMarks};
})();
