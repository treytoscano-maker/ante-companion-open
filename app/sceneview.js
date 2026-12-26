'use strict';
// Work on a single draft, including all members of a blocked group. Close,
// Escape and delayed file reads cannot commit a half-applied placement.
window.SceneView=(()=>{
  let trial,last,revision=0,view='after',busy=false,focus=false;
  const dialog=document.createElement('dialog');
  dialog.id='sceneReview';dialog.setAttribute('aria-labelledby','sceneTitle');
  dialog.innerHTML=`
    <header><strong id="sceneTitle">Scene</strong><span data-summary></span><button data-action="details" aria-expanded="false">Settings</button>
      <button data-action="close" aria-label="Close scene">×</button></header>
    <div class="scene-body">
      <div class="scene-image">
        <nav aria-label="Preview">
          <button data-view="original">Original</button><button data-view="cut">Cutout</button>
          <button data-view="ground">Background</button>
          <button data-view="after">Result</button>
          <button data-action="focus">Zoom in</button>
        </nav>
        <figure><canvas tabindex="0" aria-label="Layer preview"></canvas></figure>
        <div data-transparency hidden>
          <label for="sceneOpacity">Fill opacity</label>
          <input id="sceneOpacity" type="range" min="1" max="100" step="1" data-field="opacity" aria-describedby="opacityReason">
          <output for="sceneOpacity"></output>
          <small id="opacityReason"></small>
          <div data-corners role="group" aria-label="Corner pixels, magnified" hidden>
            <button data-corner="blend"><img alt="">Blend</button>
            <button data-corner="solid"><img alt="">Keep solid</button>
          </div>
        </div>
      </div>
      <section aria-label="Layer settings">
        <label data-layers>Layer<select data-field="layers"></select></label>
        <label>Layer name<input type="text" data-field="name" maxlength="72" autocomplete="off"></label>
        <small data-role></small>
        <div class="scene-divider"></div>
        <label>Background<select data-field="mode"></select></label>
        <p data-method></p>
        <button class="scene-file" data-action="choose">Use clean image…</button>
        <input hidden type="file" accept="image/png,image/webp,image/jpeg" data-field="file" aria-label="Choose a matching clean background">
        <label class="scene-check"><input data-field="round" type="checkbox">Round the ends</label>
        <label class="scene-check"><input data-field="shadow" type="checkbox">Move contact shadow</label>
        <button data-action="ground" class="scene-file" hidden>Place on floor</button>
        <label class="scene-check"><input data-field="words" type="checkbox">Keep page text fixed</label>
      </section>
    </div>
    <footer><span data-status role="status" aria-live="polite"></span>
      <button data-action="cancel">Cancel</button><button data-action="apply">Apply move</button></footer>`;
  document.body.append(dialog);
  const get=k=>dialog.querySelector(k),field=k=>get('[data-field="'+k+'"]');
  const button=k=>get('[data-action="'+k+'"]'),canvas=get('canvas');
  const state=()=>trial.rows[trial.index];
  const msg=t=>{get('[data-status]').textContent=t};
  function remember(list,dx,dy,handle,shift,alt){
    last={board:current(),rev:doc.revision,list:list.slice(),dx,dy,handle,shift,alt};
  }
  const availability=new WeakMap();
  function eligible(a){
    if(a.id)return !!(a.lift?.scene||a.lift?.repair)&&!!a.src&&!a.lift.cover&&!a.lift.overlay;
    const b=current();
    if(a.photo)return Photo.hasScene(a,b);
    if(a.kind!=='button'||a.labelIds||a.manual||a.surface||a.track||a.correction||
      !b.capture||a.w*a.h*b.capture.scale**2>180000||Picker.conflict(a))return false;
    // Test one small button once, before offering a pre-drag scene review.
    const old=availability.get(a);
    if(old?.rev===doc.revision&&old.board===b)return old.result;
    const lift=Picker.makeCut(a,true,true)?.lift;
    const result=!!(lift?.scene||lift?.repair&&!lift.grid&&!lift.matte&&!lift.tabRail);
    availability.set(a,{rev:doc.revision,board:b,result});
    return result;
  }
  function options(select,pairs,value){
    select.replaceChildren(...pairs.map(([key,label])=>new Option(label,key)));
    select.value=value;
  }
  function fields(){
    const row=state(),a=row.item.lift,q=a.scene;
    get('[data-layers]').hidden=trial.rows.length===1;
    options(field('layers'),trial.rows.map(({item},i)=>[i,(i+1)+' · '+item.name]),trial.index);
    const name=field('name');name.value=row.item.name;
    const open=Backdrop.sparse(q.stencil);
    dialog.toggleAttribute('data-ask-fill',!!row.fill);
    get('[data-transparency]').hidden=!row.fill;
    get('[data-corners]').hidden=!row.fill?.ambiguousCorners;
    for(const b of dialog.querySelectorAll('[data-corner]'))
      b.setAttribute('aria-pressed',String((b.dataset.corner==='solid')===!!row.solid));
    if(row.fill){
      const range=field('opacity');
      range.min=row.fill.floor;range.value=q.fillOpacity;
      range.setAttribute('aria-valuetext',q.fillOpacity+' percent');
      get('output').textContent=q.fillOpacity+'%';
      const count=trial.rows.filter(r=>r.fill?.ambiguousCorners).length;
      get('#opacityReason').textContent=row.fill.ambiguousCorners?
        (count>1?'Choose corners for '+count+' matching buttons.':'Choose how the corners meet the new background.'):row.fill.outline?
        'The fill matched the original background. Adjust it here. The border and text stay in place.':row.fill.opacity!=null?
        'Estimated from the rim. Adjust the circle while the menu bars stay solid.':
        'The original background hid the opacity. Compare the fill here. Lettering stays solid.';
    }
    const role=row.fill?.outline?'Button outline and label':row.fill?.opacity!=null?'Menu and circular fill':open?'Outline and contents':q.manual?'Your outline':a.photoMask?'Masked subject':a.kind==='button'?'Button and label':'Pixel selection';
    const shell=row.item.capsule;
    get('[data-role]').textContent=role+' · '+a.w+' × '+a.h+(shell?' · '+shell.fill+'% fill':'');
    const choices=[];
    if(q.plan)choices.push(['studio','Wall and floor']);
    else if(a.photoMask)choices.push(['texture','Photo texture']);
    choices.push(['photo',a.photoMask?'Smooth fill':'Nearby texture']);
    if(row.plate)choices.push(['source','Clean image']);
    options(field('mode'),choices,q.mode);
    field('mode').parentElement.hidden=choices.length===1;
    get('[data-method]').textContent=q.mode==='source'?
      'The visible edge matches. Check the hidden area. Only covered pixels are saved.':
      q.veil?'Estimated from the rim and lettering. Check both positions. A clean photo can restore hidden texture.':
      q.mode==='studio'?'Estimated from visible edges, light and reflections.':row.fill?.outline?
      'The outline and lettering move together. The original position uses the surrounding color.':open?
      'The outline and any lettering or symbols move. The photo stays visible through the openings.':
      q.mode==='texture'?'Estimated from nearby patterns. Check for repeated details and leftover shadows.':
      'Estimated from nearby pixels. A clean image can restore hidden detail.';
    button('choose').textContent=row.plate?'Replace clean image…':'Use clean image…';
    field('round').parentElement.hidden=!row.canRound||!!row.plate;
    field('round').checked=!!q.radius;
    field('shadow').parentElement.hidden=(!q.plan&&!q.cast)||q.mode==='photo';
    field('shadow').checked=!!q.shadow;
    const gap=Scene.measure(trial.draft,row.item)?.rise;
    const place=button('ground');
    place.hidden=!gap||trial.items.length!==1;
    if(gap)place.textContent='Lower to floor · '+gap+' px';
    const words=field('words');
    words.parentElement.hidden=!q.words?.length;
    words.checked=!q.followInk;
    get('[data-summary]').textContent=trial.resize?'Preview resize':trial.moved?'Preview move':trial.items.length>1?'Group':'Layer details';
    button('apply').textContent=trial.resize?'Apply resize':trial.moved?'Apply move':trial.list.some(a=>!a.id)?'Keep layer':'Apply';
    button('focus').textContent=focus?'Fit':'Zoom in';
    button('focus').setAttribute('aria-pressed',String(focus));
    for(const el of dialog.querySelectorAll('[data-view]'))el.setAttribute('aria-pressed',String(el.dataset.view===view));
  }
  function lock(on,varying=false){
    busy=on;
    for(const el of dialog.querySelectorAll('[data-action="choose"],[data-action="apply"],[data-action="ground"],[data-corner],select,input'))
      if(!varying||el!==field('opacity'))el.disabled=on;
  }
  // Keep the rendered frame while panning. Zooming into a nearly full-frame
  // object must still reveal its edge, without making another scene pass.
  let frame,pan;
  function renderAt(x,y){
    if(!frame)return;
    const {w,h,W,H,rendered}=frame;
    frame.x=clamp(Math.round(x),0,W-w);frame.y=clamp(Math.round(y),0,H-h);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    const c=canvas.getContext('2d');
    c.fillStyle='#525966';c.fillRect(0,0,w,h);
    c.drawImage(rendered,frame.x,frame.y,w,h,0,0,w,h);
  }
  // Show actual source pixels over the destination. Magnify the corner
  // whose two possible interpretations have the largest visible difference.
  function cornerSamples(b,img){
    const {item,variants}=state();
    if(!variants)return;
    const ground=Picker.composite(b,b.items[0],true)||img,s=b.capture.scale;
    const {w,h}=item.lift,patch=Backdrop.make(5,5),ctx=patch.getContext('2d',{willReadFrequently:true});
    let high=-1,detail;
    for(const right of [0,1])for(const bottom of [0,1]){
      const x=Math.round((item.x+right*item.w)*s)-right,y=Math.round((item.y+bottom*item.h)*s)-bottom;
      if(x<0||x>=ground.width||y<0||y>=ground.height)continue;
      const pair=variants.map(image=>{
        ctx.clearRect(0,0,5,5);ctx.drawImage(ground,2-x,2-y);
        ctx.drawImage(image,2-right*(w*s-1),2-bottom*(h*s-1));
        return ctx.getImageData(0,0,5,5);
      });
      const diff=Math.max(...[48,49,50].map(k=>Math.abs(pair[0].data[k]-pair[1].data[k])));
      if(diff>high){high=diff;detail=pair}
    }
    for(const [i,el] of dialog.querySelectorAll('[data-corner] img').entries()){
      el.hidden=!detail;
      if(detail){ctx.putImageData(detail[i],0,0);el.src=patch.toDataURL()}
    }
  }
  function preview(){
    const b=trial.draft,s=b.capture.scale;
    const item=state().item,lift=item.lift;
    const img=picture(b.items[0].src);
    if(state().fill?.ambiguousCorners)cornerSamples(b,img);
    let rendered,W=img.naturalWidth,H=img.naturalHeight;
    if(view==='original')rendered=img;
    else if(view==='cut'){
      const part=picture(item.src),pad=clamp(Math.round(part.naturalWidth*.08),10,64);
      W=part.naturalWidth+2*pad;H=part.naturalHeight+2*pad;
      rendered=Backdrop.make(W,H);
      rendered.getContext('2d').drawImage(part,pad,pad);
    }else if(view==='ground')rendered=Picker.composite(b,b.items[0],true)||img;
    else{
      rendered=Backdrop.make(W,H);
      const c=rendered.getContext('2d');c.scale(s,s);renderBoard(c,b,b.width);
    }
    const box=view==='cut'?{x:0,y:0,w:W/s,h:H/s}:view==='after'?bounds([projected(item)]):lift;
    const w=focus?Math.ceil(Math.min(W/2,Math.max(160,box.w*s*1.42))):W;
    const h=focus?Math.ceil(Math.min(H/2,Math.max(106,box.h*s*2))):H;
    pan=null;frame={rendered,w,h,W,H};
    renderAt((box.x+box.w/2)*s-w/2,(box.y+box.h/2)*s-h/2);
    canvas.toggleAttribute('data-zoom',focus);
    const label={cut:'Cutout on gray',after:'Proposed edit',ground:'Reconstructed background',original:'Original capture'};
    canvas.setAttribute('aria-label',label[view]+(focus?'. Drag or use arrow keys to pan.':'. Click or press Enter to zoom.'));
  }
  function zoom(){
    focus=!focus;trial.check();fields();preview();
  }
  canvas.onpointerdown=e=>{
    if(busy||!trial||!frame||e.button!==0||!e.isPrimary)return;
    const {left,top,width,height}=canvas.getBoundingClientRect();
    const {w,h,x,y}=frame,k=Math.min(width/w,height/h);
    if(!k)return;
    const dx=(e.clientX-left-width/2)/k,dy=(e.clientY-top-height/2)/k;
    if(Math.abs(dx)>w/2||Math.abs(dy)>h/2)return;
    if(!focus){
      try{zoom();renderAt((w-frame.w)/2+dx,(h-frame.h)/2+dy)}catch(err){fail(err)}
      return;
    }
    pan={id:e.pointerId,x,y,sx:e.clientX,sy:e.clientY,k};
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(!busy&&pan?.id===e.pointerId)renderAt(pan.x+(pan.sx-e.clientX)/pan.k,pan.y+(pan.sy-e.clientY)/pan.k);
  };
  canvas.onlostpointercapture=()=>{pan=null};
  canvas.onkeydown=e=>{
    if(busy||!frame||!trial)return;
    const step={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
    if(!step&&!['Enter',' '].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    try{
      if(!step)zoom();
      else if(focus)renderAt(frame.x+step[0]*frame.w*.15,frame.y+step[1]*frame.h*.15);
    }catch(err){fail(err)}
  };
  function fail(error){
    lock(false);button('apply').disabled=true;msg(error.message||'Could not preview this move.');
  }
  async function refresh(message='',varying=false){
    if(!trial)return;
    const id=++revision;
    // Disabling a live range input drops keyboard focus and pointer capture.
    lock(true,varying);msg('Preparing preview…');fields();
    try{
      const {draft,rows}=trial;
      const ready=draft.items.filter(o=>o.src&&!o.hidden).map(o=>picture(o.src).decode());
      for(const row of rows)if(row.fill?.ambiguousCorners&&row.percent!==row.item.lift.scene.fillOpacity){
        row.percent=row.item.lift.scene.fillOpacity;
        row.variants=[false,true].map(solid=>picture(row.fill.render(row.percent,solid)));
        ready.push(...row.variants.map(img=>img.decode()));
      }
      await Promise.all(ready);
      if(!trial||id!==revision)return;
      trial.check();
      const img=picture(draft.items[0].src);
      for(const row of rows)if(!Scene.assets(img,row.item.lift,draft.capture.scale))
        throw Error('No surrounding pixels to sample. Choose a smaller area or duplicate it.');
      preview();lock(false);
      msg(message||(state().item.lift.scene.mode==='source'?'Check the alignment before applying.':
        state().fill?.ambiguousCorners?'The original corners could be solid or blended.':
        state().fill?'Check the fill on the new background.':'Estimated fill · Check the original position.'));
    }catch(e){if(trial&&id===revision)fail(e)}
  }
  function close(){
    revision++;frame=pan=trial=null;busy=false;field('file').value='';
    dialog.close();canvas.width=canvas.height=1;
    field('name').value='';field('layers').replaceChildren();
    art.focus({preventScroll:true});InPlace.update();
  }
  function open(useDrag){
    if(trial||before||!InPlace.active()||InPlace.busy())return;
    try{
      const t=Select.sceneDraft();
      if(!t)throw Error('Choose separate layers or duplicate the selection.');
      const pending=useDrag&&last&&last.board===t.board&&last.rev===doc.revision&&
        last.list.length===t.list.length&&last.list.every((a,i)=>t.list[i]===a);
      const dx=pending?last.dx:0,dy=pending?last.dy:0;
      t.rows=[];t.index=0;t.moved=!!(dx||dy);
      for(let i=0;i<t.items.length;i++){
        const item=t.items[i],hit=t.list[i];
        let a=item.lift;
        const canRound=!!(a?.repair||a?.scene?.radius)&&['manual','button','shape'].includes(a?.kind)&&
          item.kind==='image'&&a.w>=a.h&&a.h*t.draft.capture.scale>=20&&a.h*t.draft.capture.scale<=512&&
          a.w*a.h*t.draft.capture.scale**2<=1600000&&!a.carriesText;
        Scene.provisional(t.draft,item,hit,canRound);
        // A blocked drag may offer an estimated cutout. The estimate only
        // changes this review draft and still needs an explicit Apply.
        if(!hit.id&&a?.kind==='button'&&a.scene&&!hit.manual&&!hit.correction){
          const separated=AnteCapsule.recover(t.draft,item,picture(t.draft.items[0].src));
          if(separated){Object.assign(item,separated);a=item.lift}
        }
        if(a?.scene&&!a.cover&&!a.overlay){
          const fill=a.scene.fillOpacity==null?null:Backdrop.flatFill(picture(t.draft.items[0].src),a,t.draft.capture.scale);
          const solid=fill?.ambiguousCorners&&item.src===fill.render(a.scene.fillOpacity,true);
          t.rows.push({item,plate:a.scene.plate,canRound:canRound&&!a.scene.stencil,fill,solid});
        }
      }
      t.resize=pending&&!!last.handle;
      if(t.moved)t.place(last);
      if(!t.rows.length)throw Error('This selection has no separate background to inspect.');
      if(t.rows.some(row=>row.fill)){
        const corner=t.rows.findIndex(row=>row.fill?.ambiguousCorners);
        t.index=corner<0?t.rows.findIndex(row=>row.fill):corner;
      }
      trial=t;focus=false;view=!t.moved&&t.list.some(a=>!a.id)?'ground':'after';
      dialog.removeAttribute('data-details');button('details').textContent='Settings';
      button('details').setAttribute('aria-expanded','false');
      dialog.showModal();dialog.scrollTop=0;InPlace.update();refresh();
    }catch(e){if(trial)close();toast(e.message)}
  }
  async function choose(file){
    if(!file||!trial||busy)return;
    const id=++revision;
    lock(true);msg('Checking the image against the capture…');
    try{
      const {surface}=await Capture.decode(file);
      if(!trial||id!==revision)return;
      trial.check();
      const row=state(),b=trial.draft,a=row.item.lift;
      const img=picture(b.items[0].src);
      const recovered=AnteCapsule.recover(b,row.item,img,surface);
      if(recovered){
        Object.assign(row.item,recovered);row.plate=recovered.lift.scene.plate;
        row.canRound=false;view='ground';
        refresh('Matched the rim and label. Check the background and moved control.');return;
      }
      const spec={...a.scene,mode:a.scene.plan?'studio':a.photoMask?'texture':'photo'};delete spec.plate;
      const plate=Scene.reference(img,{...a,scene:spec},b.capture.scale,surface);
      row.plate=plate;a.scene={...spec,mode:'source',plate};
      view='ground';refresh();
    }catch(e){
      if(!trial||id!==revision)return;
      // A rejected file never substitutes a guess for an approved sample.
      if(!trial.valid())return fail(e);
      lock(false);msg(e.message||'Choose another image.');
    }
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  dialog.addEventListener('click',e=>{
    const el=e.target.closest('button');
    if(!el||!trial)return;
    const action=el.dataset.action;
    if(action==='close'||action==='cancel')return close();
    if(busy)return;
    if(action==='details'){
      const on=dialog.toggleAttribute('data-details');
      el.setAttribute('aria-expanded',String(on));el.textContent=on?'Preview':'Settings';dialog.scrollTop=0;
      return;
    }
    if(action==='choose'){field('file').click();return}
    if(el.dataset.corner)return setCorners(el.dataset.corner==='solid');
    if(action==='ground'){
      const rise=Scene.measure(trial.draft,state().item)?.rise;
      if(!rise||trial.items.length!==1)return;
      trial.place({dx:0,dy:rise});trial.moved=true;view='after';
      dialog.removeAttribute('data-details');button('details').textContent='Settings';
      button('details').setAttribute('aria-expanded','false');
      refresh('Lowered '+rise+' px to the estimated floor.');return;
    }
    if(action==='apply'){
      try{
        if(!trial.apply()&&trial.list.some(a=>!a.id))throw Error('No change was applied.');
        last=null;close();
      }catch(err){fail(err)}
      return;
    }
    if(action==='focus')focus=!focus;
    else if(el.dataset.view)view=el.dataset.view;
    else return;
    try{trial.check();fields();preview()}catch(err){fail(err)}
  });
  field('file').onchange=e=>{const f=e.target.files?.[0];e.target.value='';choose(f)};
  function setCorners(solid){
    if(!trial||busy||!state().fill?.ambiguousCorners)return;
    try{
      for(const row of trial.rows)if(row.fill?.ambiguousCorners){
        row.solid=solid;
        row.item.src=row.fill.render(row.item.lift.scene.fillOpacity,solid);
      }
      view='after';refresh(solid?'Corner pixels stay solid.':'Corners blend with the new background.');
    }catch(err){fail(err)}
  }
  field('opacity').oninput=e=>{
    if(!trial||!state().fill||e.target.disabled)return;
    const {item,fill}=state(),value=Number(e.target.value);
    try{
      const src=fill.render(value,state().solid);
      item.src=src;item.lift.scene.fillOpacity=value;
      if(fill.outline)item.lift.scene.outline=true;
      view='after';refresh(fill.opacity!=null?'Fill updated. The menu bars stay solid.':'Fill updated. The lettering stays solid.',true);
    }catch(err){fail(err)}
  };
  field('name').oninput=e=>{
    if(!trial||busy)return;
    const item=state().item;
    item.name=e.target.value.trim().slice(0,72)||'Layer';
    field('layers').options[trial.index].textContent=(trial.index+1)+' · '+item.name;
  };
  field('layers').onchange=e=>{trial.index=+e.target.value;refresh()};
  field('mode').onchange=e=>{
    const row=state(),q=row.item.lift.scene;
    q.mode=e.target.value;
    if(q.mode==='source')q.plate=row.plate;else delete q.plate;
    view='ground';refresh();
  };
  field('shadow').onchange=e=>{state().item.lift.scene.shadow=e.target.checked;view='after';refresh()};
  field('words').onchange=e=>{
    try{Scene.lettering(trial.draft,state().item,e.target.checked);view=view==='cut'?'cut':'after';refresh()}catch(err){fail(err)}
  };
  field('round').onchange=e=>{
    try{Scene.contour(trial.draft,state().item,e.target.checked);refresh()}catch(err){fail(err)}
  };
  return {get active(){return dialog.open},eligible,remember,open,forget(){last=null}};
})();
