'use strict';
// The same editor and document stay mounted when switching between canvas and full controls.
window.InPlace=(()=>{
  let packaging=false,anchor=null, previous='', expanded=false, colorMode=false;
  const root=document.documentElement;
  const active=()=>!!anchor&&!expanded&&activeId===anchor;
  window.inkStyle={color:'#e11d48',size:3.5};
  const inkBar=document.createElement('div');
  inkBar.id='inkBar';inkBar.hidden=true;inkBar.setAttribute('role','toolbar');inkBar.setAttribute('aria-label','Draw color and size');
  const inkColors=[['#e11d48','Red'],['#111827','Black'],['#ffffff','White'],['#2563eb','Blue'],['#facc15','Yellow']];
  const inkSizes=[[2,'Thin'],[3.5,'Medium'],[7,'Bold']];
  inkBar.innerHTML=inkColors.map(([c,n])=>'<button type="button" class="ink-swatch" data-ink-color="'+c+'" title="'+n+'" aria-label="'+n+' ink" aria-pressed="'+(c==='#e11d48')+'" style="--c:'+c+'"></button>').join('')+
    '<i></i>'+inkSizes.map(([s,n])=>'<button type="button" class="ink-size" data-ink-size="'+s+'" title="'+n+' stroke" aria-label="'+n+' stroke" aria-pressed="'+(s===3.5)+'"><span style="width:'+Math.max(4,s*1.5)+'px;height:'+Math.max(4,s*1.5)+'px"></span></button>').join('')+
    '<i></i><button type="button" class="ink-done" data-ink-done title="Done drawing · Esc">Done</button>';
  document.body.append(inkBar);
  inkBar.addEventListener('click',e=>{
    const c=e.target.closest('[data-ink-color]');
    if(c){
      window.inkStyle.color=c.dataset.inkColor;
      for(const el of inkBar.querySelectorAll('[data-ink-color]'))el.setAttribute('aria-pressed',String(el===c));
      art.focus({preventScroll:true});return;
    }
    const sz=e.target.closest('[data-ink-size]');
    if(sz){
      window.inkStyle.size=Number(sz.dataset.inkSize);
      for(const el of inkBar.querySelectorAll('[data-ink-size]'))el.setAttribute('aria-pressed',String(el===sz));
      art.focus({preventScroll:true});return;
    }
    if(e.target.closest('[data-ink-done]')){setTool('select');art.focus({preventScroll:true});update();}
  });
  const chooser=document.createElement('dialog');
  chooser.id='layerChooser';chooser.setAttribute('aria-label','Layers at selection');
  chooser.innerHTML='<header><strong>Layers</strong><button type="button" aria-label="Close layers">×</button></header><div></div>';
  document.body.append(chooser);
  chooser.querySelector('button').onclick=()=>chooser.close();
  const choices=chooser.lastChild;
  let thumbnails;
  chooser.onclose=()=>{
    if(chooser.open)return;
    thumbnails?.disconnect();thumbnails=null;
    chooser.querySelector('[data-keep]')?.remove();
    chooser.querySelector('.memberTools')?.remove();
    chooser.classList.remove('groupList');
    Select.previewLayer(null);choices.replaceChildren();art.focus({preventScroll:true});update();
  };
  function layerName(a){
    const surface=a.lift?.surface||a.surface;
    if(surface)return surface.shape==='button'?'Button background':surface.shape==='card'?'Card background':a.name||'Background';
    if(a.id)return a.kind==='text'?'Edited text':a.design?.mode==='pill'?'Edited button':a.name||'Edited layer';
    if(a.unit&&a.name)return a.name;
    if(a.parentButton)return 'Label';
    if(a.photo)return a.photo==='line'?'Text line':a.photo==='word'?'Word':a.name||'Object';
    if(a.kind==='button')return a.pill?'Whole pill':'Whole button';
    return a.name||({text:'Text',image:'Image',shape:'Shape',group:'Group',manual:'Selected area'}[a.kind]||'Selection');
  }
  function layers(a){
    const {hits,index}=Select.layersAt(a),list=choices;
    chooser.querySelector('strong').textContent=a.hostId||a.lift?.parentId?'Object › '+layerName(a):'Layers';
    list.replaceChildren();
    const board=current();
    for(const [i,hit] of hits.entries()){
      const row=document.createElement('button'),name=document.createElement('span'),size=document.createElement('small');
      row.type='button';row.dataset.layer=String(i);row.setAttribute('aria-pressed',String(i===index));
      const text=hit.kind==='text'?hit.text||Photo.guess(hit):'';
      name.textContent=layerName(hit)+(text?' · '+text.slice(0,45):'');
      size.textContent=Math.round(hit.w)+' × '+Math.round(hit.h);
      row.append(name,size);
      row.onpointerenter=row.onfocus=()=>{if(board===current())Select.previewLayer(hit)};
      row.onclick=()=>{
        chooser.close();
        if(board===current()&&(hit.id?board.items.includes(hit):!Picker.conflict(hit)))Select.assign([hit]);
      };
      list.append(row);
    }
    chooser.setAttribute('aria-label','Layers at selection');
    showLayers(index);
  }
  function miniature(hit,board){
    const shape=hit.id?projected(hit):hit;
    const img=hit.id?hit.src&&picture(hit.src):board.capture&&picture(board.items[0].src);
    if(!img?.naturalWidth||!shape.w||!shape.h)return;
    const out=document.createElement('canvas');out.width=84;out.height=40;
    out.setAttribute('aria-hidden','true');
    const ratio=Math.min(out.width/shape.w,out.height/shape.h),s=board.capture?.scale||1;
    const w=shape.w*ratio,h=shape.h*ratio;
    const crop=hit.id?[0,0,img.naturalWidth,img.naturalHeight]:[hit.x*s,hit.y*s,hit.w*s,hit.h*s];
    out.getContext('2d').drawImage(img,...crop,(out.width-w)/2,(out.height-h)/2,w,h);
    return out;
  }
  function groupMembers(){
    const board=current(),rev=doc.revision,items=Select.members();
    if(items.length<2)return;
    // OCR boxes along a single baseline can differ by a pixel or two.
    // Keep a row together so its layer list reads from left to right.
    const rows=items.slice().sort((a,b)=>a.y-b.y||a.x-b.x);
    for(let i=0;i<rows.length;){
      let j=i+1;
      while(j<rows.length&&rows[j].y-rows[i].y<=Math.min(3,rows[i].h*.25,rows[j].h*.25))j++;
      if(j>i+1)rows.splice(i,j-i,...rows.slice(i,j).sort((a,b)=>a.x-b.x));
      i=j;
    }
    const keep=new Set(items),list=choices;
    list.replaceChildren();
    chooser.classList.add('groupList');
    chooser.setAttribute('aria-label','Selected layers');
    chooser.querySelector('strong').textContent='Selected layers';
    const apply=document.createElement('button');
    apply.type='button';apply.dataset.keep='';
    const refresh=()=>{
      apply.disabled=!keep.size;
      apply.textContent=keep.size?'Keep '+keep.size+(keep.size===1?' layer':' layers'):'Choose at least one layer';
    };
    const matches=[];
    // One large selection can have hundreds of members. Decode previews
    // only for the rows that can actually be seen.
    if(rows.length>24&&window.IntersectionObserver){
      thumbnails=new IntersectionObserver(entries=>{
        if(!chooser.open||board!==current())return;
        for(const {target,isIntersecting} of entries){
          if(!isIntersecting)continue;
          thumbnails?.unobserve(target);
          const thumb=miniature(rows[Number(target.dataset.member)],board);
          if(thumb)target.insertBefore(thumb,target.children[1]);
        }
      },{root:list,rootMargin:'72px'});
    }
    for(const [i,hit] of rows.entries()){
      const row=document.createElement('button'),mark=document.createElement('i'),name=document.createElement('span'),where=document.createElement('small');
      row.type='button';row.dataset.member=String(i);row.setAttribute('aria-pressed','true');
      mark.setAttribute('aria-hidden','true');mark.textContent='✓';
      const text=hit.kind==='text'?hit.text||Photo.guess(hit):'';
      const label=layerName(hit)||'Layer';
      const hint=!hit.id&&hit.kind==='button'?Photo.guess(hit.label||hit):'';
      name.textContent=(text||hint||hit.caption||label).slice(0,36);
      name.title=label+' at '+Math.round(hit.x)+', '+Math.round(hit.y);
      where.textContent=hit===warning?'May leave a gap':Math.round(hit.x)+', '+Math.round(hit.y);
      if(hit===warning)where.classList.add('risky');
      row.append(mark);
      if(thumbnails)thumbnails.observe(row);
      else{
        const thumb=miniature(hit,board);
        if(thumb)row.append(thumb);
      }
      row.append(name,where);
      row.onpointerenter=row.onfocus=()=>{if(current()===board)Select.previewLayer(hit)};
      const set=value=>{
        if(value===keep.has(hit))return;
        if(value)keep.add(hit);else keep.delete(hit);
        row.setAttribute('aria-pressed',String(value));
        mark.textContent=value?'✓':'';
      };
      matches.push({row,set,text:[name.textContent,label,hit.lift?.kind||hit.kind,where.textContent].join(' ').toLowerCase()});
      row.onclick=()=>{set(!keep.has(hit));refresh()};
      list.append(row);
    }
    if(rows.length>=6){
      const tools=document.createElement('section');
      tools.className='memberTools';
      tools.innerHTML='<input type="search" aria-label="Find selected layers" placeholder="Find layers">'+
        '<button title="Select all shown layers">All</button><button title="Clear shown layers">Clear</button>'+
        '<button title="Keep only matching layers" hidden>Only</button><small hidden>No matching layers</small>';
      const query=tools.firstChild,[all,clear,only]=tools.querySelectorAll('button');
      query.oninput=()=>{
        const q=query.value.trim().toLowerCase();
        let n=0;
        for(const a of matches){
          a.row.hidden=!a.text.includes(q);
          if(!a.row.hidden)n++;
        }
        list.scrollTop=0;Select.previewLayer(null);
        tools.lastChild.hidden=n>0;only.hidden=!q;
        only.disabled=all.disabled=clear.disabled=!n;
      };
      for(const button of [all,clear,only])button.onclick=()=>{
        for(const a of matches){
          if(button===only)a.set(!a.row.hidden);
          else if(!a.row.hidden)a.set(button===all);
        }
        refresh();
      };
      chooser.insertBefore(tools,list);
    }
    apply.onclick=()=>{
      if(!keep.size)return;
      chooser.close();
      const live=new Set(Select.members());
      if(board!==current()||doc.revision!==rev||items.length!==live.size||items.some(o=>!live.has(o)))return;
      if(keep.size<items.length)Select.assign(items.filter(o=>keep.has(o)));
    };
    chooser.append(apply);refresh();showLayers(Math.max(0,rows.indexOf(warning)),items);
  }
  function showLayers(index,items){
    const list=choices;
    const r=pop.getBoundingClientRect();
    chooser.style.maxHeight='';
    chooser.showModal();
    const w=chooser.offsetWidth,h=chooser.offsetHeight;
    let left=r.left+r.width/2-w/2,top=r.bottom+8+h<=innerHeight?r.bottom+8:r.top-h-8;
    if(items){
      // The palette is hidden while this dialog is open. Anchor to the
      // selected artwork, which stays put when the palette disappears.
      const box=bounds(items.map(o=>o.id?projected(o):{...o,r:0,px:.5,py:.5}));
      const b=current(),x=cam.x+(b.left+box.x)*cam.z,y=cam.y+(b.top+box.y)*cam.z;
      const right=x+box.w*cam.z,bottom=y+box.h*cam.z;
      const above=y-20,below=innerHeight-bottom-20;
      left=(x+right-w)/2;
      if(right+20+w<=innerWidth||x>=w+20){
        left=right+20+w<=innerWidth?right+14:x-w-14;
        top=(y+bottom-h)/2;
      }else if(Math.max(above,below)>=Math.min(h,items.length>=6?276:142)){
        const height=Math.min(h,Math.max(above,below));
        chooser.style.maxHeight=height+'px';
        top=below>=above?bottom+14:y-height-14;
      }
    }
    chooser.style.left=clamp(left,6,innerWidth-w-6)+'px';
    chooser.style.top=clamp(top,6,innerHeight-chooser.offsetHeight-6)+'px';
    list.children[index]?.focus({preventScroll:true});
    list.children[index]?.scrollIntoView({block:'nearest'});
    update();
  }
  const trial=document.createElement('dialog');
  trial.id='layoutPreview';trial.setAttribute('aria-label','Try a layout');
  trial.innerHTML=`<div class="layoutModes">
    <button data-mode="original">Original</button><button data-mode="row">Row</button><button data-mode="column">Column</button>
    <button data-order title="Reverse order" aria-label="Reverse order">⇄</button></div>
    <label>Gap <input type="range" min="0" max="64" value="16"><output></output></label>
    <div class="layoutContext" hidden><span data-copy-note hidden>Previewing copies · Originals stay in place</span>
      <span data-measure></span><button data-even hidden></button></div>
    <div role="status"></div><footer><button data-cancel>Cancel</button><button data-apply>Apply</button></footer>`;
  document.body.append(trial);
  const gap=trial.querySelector('input'),apply=trial.querySelector('[data-apply]');
  let draft=null,mode,reverse;
  function renderTrial(){
    if(!draft)return;
    const message=draft.preview(mode,Number(gap.value),reverse);
    for(const el of trial.querySelectorAll('[data-mode]'))el.setAttribute('aria-pressed',String(el.dataset.mode===mode));
    const flip=trial.querySelector('[data-order]');
    flip.setAttribute('aria-pressed',String(reverse));
    flip.disabled=gap.disabled=mode==='original';
    trial.querySelector('output').textContent=gap.value+' px';
    trial.querySelector('[role=status]').textContent=message;
    trial.querySelector('[data-even]').disabled=mode===draft.spacing?.axis&&Number(gap.value)===draft.spacing?.suggested;
    apply.disabled=!!message||mode==='original';
    paint();
  }
  function tryLayout(copies=false,even=false){
    if(busy())return;
    let blocked;
    draft=Select.layoutTrial(copies,o=>{blocked=o});
    if(!draft){
      if(copies)toast('Choose separate layers to preview copies.');
      else if(blocked){
        warn(blocked);
        toast('Moving these layers could leave a gap. Try a layout on copies.');
      }else toast('Choose separate layers that can move without a repair.');
      return;
    }
    const info=draft.spacing,option=trial.querySelector('[data-even]');
    trial.querySelector('.layoutContext').hidden=!copies&&!info;
    trial.querySelector('[data-copy-note]').hidden=!copies;
    trial.querySelector('[data-measure]').textContent=info?'Original · '+info.label:'';
    option.hidden=info?.suggested==null;
    option.textContent=option.hidden?'':(info.equal?'Use ':'Even to ')+info.suggested+' px';
    apply.textContent=copies?'Add copies':'Apply';
    mode=even&&info?.suggested!=null?info.axis:copies?draft.copyAxis(16):'original';
    reverse=false;gap.value=mode!=='original'&&info?.suggested!=null?String(info.suggested):'16';
    const r=pop.getBoundingClientRect();
    trial.classList.toggle('atTop',r.top>innerHeight/2);
    trial.showModal();renderTrial();
  }
  trial.onclick=e=>{
    const button=e.target.closest('button');
    if(!button||!draft)return;
    if(button.hasAttribute('data-apply')){
      if(!draft.apply()){trial.querySelector('[role=status]').textContent='Could not apply. Close and select again.';apply.disabled=true;return}
      trial.close();return;
    }
    if(button.hasAttribute('data-cancel')){trial.close();return}
    if(button.hasAttribute('data-even')&&draft.spacing?.suggested!=null){
      mode=draft.spacing.axis;gap.value=String(draft.spacing.suggested);
    }else if(button.dataset.mode)mode=button.dataset.mode;
    else if(button.hasAttribute('data-order'))reverse=!reverse;
    renderTrial();
  };
  gap.oninput=renderTrial;
  trial.onclose=()=>{draft=null;art.focus({preventScroll:true});paint()};
  // Fit the preview clear of the controls without changing the user's zoom.
  function trialView(x,y,z,w,h){
    const r=trial.getBoundingClientRect(),top=trial.classList.contains('atTop');
    const start=top?r.bottom+8:8,end=top?h-8:r.top-8;
    const a=draft.area;
    if(!a||end<=start||w<=16)return {x,y,z};
    z=Math.min(z,(end-start)/a.h,(w-16)/a.w);
    x=clamp(x,8-a.x*z,w-8-(a.x+a.w)*z);
    y=clamp(y,start-a.y*z,end-(a.y+a.h)*z);
    return {x,y,z};
  }
  const busy=()=>!!(SceneView.active||MaskEditor.active||Ante.active||chooser.open||trial.open||Appearance.active||packaging||Lens.drawing||inlineLayer||drag||sheet.open||Refine.active||kodoOverlay.writing());
  const present=(op,body={})=>{
    if(window.inPlaceDemo)return window.inPlaceDemo(op,body);
    if(NativeChannel.available())NativeChannel.send(op,body).catch(()=>{});
  };
  // The strip is a separate native panel. Keep the contextual controls in
  // the editor so they're anchored to the actual selection at every zoom.
  const pop=document.createElement('div');
  pop.id='quickSize';pop.hidden=true;pop.setAttribute('role','group');
  pop.setAttribute('aria-label','Selection controls');document.body.append(pop);
  let warning=null,owner=null,signature='';
  const hint=document.createElement('div');
  hint.id='selectionHint';hint.hidden=true;hint.setAttribute('role','status');
  document.body.append(hint);
  function toolHint(){
    const box=drag?.kind==='selection'&&drag.mode==='marquee'&&drag.rect;
    let text='';
    if(active()&&!before&&!Lens.armed){
      if(box){
        const count=drag.matches.length;
        text=count===0?'Drag around the layers':count===1?'1 layer':count+' layers';
        if(drag.edge)text+=' · Dashed item excluded';
      }else if(!busy()){
        if(tool==='group')text='Box the layers, then drag inside the selection to move them';
        if(tool==='region')text='Drag to select one rectangle of pixels';
        if(tool==='inside')text='Click a detail inside a control or image';
        if(colorMode)text='Click any button, word, or area to change its color · Esc to exit';
        if(Select.multi)text=Select.members().length+' selected · Click to toggle. Drag to add. Finish to move.';
      }
    }
    const showInk=active()&&!before&&!Lens.armed&&!busy()&&tool==='ink';
    if(inkBar.hidden===showInk)inkBar.hidden=!showInk;
    if(hint.hidden===Boolean(text))hint.hidden=!text;
    if(hint.textContent!==text)hint.textContent=text;
    if(hint.style.top&&(!Select.multi||box||!text))hint.style.removeProperty('top');
    hint.classList.toggle('low',!!box&&cam.y+(current().top+box.y)*cam.z<52);
  }
  const multi='<button data-quick="edge" title="Include the dashed item" hidden></button><button data-quick="multi" title="Click more layers to add or remove them" aria-label="Select multiple layers">Add more</button>';
  function showMulti(){
    const el=pop.querySelector('[data-quick=multi]');
    pop.classList.toggle('adding',!!el&&Select.multi);
    if(!el)return;
    const edge=pop.querySelector('[data-quick=edge]'),near=Select.neighbor(Select.members());
    if(edge.hidden===!!near)edge.hidden=!near;
    if(near){
      const copy=near.menu?'Add menu':near.unit==='symbol'?'Add icon':'Add button';
      if(edge.textContent!==copy)edge.textContent=copy;
    }
    el.setAttribute('aria-pressed',String(Select.multi));
    const label=Select.multi?'Finish':'Add more';
    if(el.textContent!==label)el.textContent=label;
    el.title=Select.multi?'Finish selecting layers':'Click more layers to add or remove them';
    el.setAttribute('aria-label',el.title);
  }
  // Dock Finish outside the capture if possible. In a full-width
  // capture, leave the selected row free for another click. Avoid
  // chasing the pointer as items are added or removed.
  let dock;
  function parkCollector(list,box){
    if(!Select.multi||!pop.classList.contains('adding')){dock=null;return false}
    const b=current(),w=pop.offsetWidth,h=pop.offsetHeight,z=cam.z;
    const l=cam.x+b.left*z,t=cam.y+b.top*z;
    const right=Math.max(4,innerWidth-w-6),bottom=Math.max(4,innerHeight-h-6);
    const middle=Math.max(4,(innerWidth-w)/2),top=Math.min(bottom,20+hint.offsetHeight);
    const points=[[middle,bottom],[right,bottom],[6,bottom],[middle,top],[right,top],[6,top]];
    const area=(x,y,r,pad=0,width=w,height=h)=>Math.max(0,Math.min(x+width,l+(r.x+r.w)*z+pad)-Math.max(x,l+r.x*z-pad))*
      Math.max(0,Math.min(y+height,t+(r.y+r.h)*z+pad)-Math.max(y,t+r.y*z-pad));
    let members;
    function obscured(x,y,width,height){
      const overlap=area(x,y,box,8,width,height);
      if(!overlap||list.length===1)return overlap;
      members??=list.map(o=>o.id?bounds([projected(o)]):o);
      return members.reduce((n,o)=>n+area(x,y,o,8,width,height),0);
    }
    const capture=b.capture&&{x:0,y:0,w:b.capture.width,h:b.capture.height};
    let best=Infinity,place=0;
    for(const [i,[x,y]] of points.entries()){
      const covered=obscured(x,y,w,h);
      const surface=capture?area(x,y,capture):0;
      const score=(covered?2+covered/(w*h):0)+surface/(w*h);
      if(score<best||score===best&&dock?.id===b.id&&dock?.index===i){place=i;best=score}
    }
    dock={id:b.id,index:place};
    pop.style.left=points[place][0]+'px';pop.style.top=points[place][1]+'px';
    // The hint lets clicks through, but it can hide the controls being
    // toggled. Leave it at the top unless the other end is clearer.
    const hw=hint.offsetWidth,hh=hint.offsetHeight,hx=(innerWidth-hw)/2;
    const barAtBottom=points[place][1]===bottom;
    const lower=(barAtBottom?bottom-8:innerHeight-12)-hh;
    const hidden=obscured(hx,12,hw,hh);
    const room=lower>(barAtBottom?12:top+h+8);
    hint.style.top=hidden&&room&&obscured(hx,lower,hw,hh)<hidden?lower+'px':'';
    return true;
  }
  function warn(a){
    if(!active())return false;
    warning=a;update();return true;
  }
  function toolbar(){
    toolHint();
    if(tool==='group'){pop.hidden=true;return}
    const list=active()&&Select.enabled()?Select.members():[],a=list.length===1?list[0]:null;
    if(list.length>1&&!busy()&&!Lens.armed){
      const real=list.every(o=>o.id&&!o.direction&&!o.r);
      const blocked=warning&&list.includes(warning);
      if(!blocked)warning=null;
      const swap=Select.canSwap(list);
      const key=(blocked?'groupWarning':real?'group':'regionGroup')+(swap?'Swap':'');
      if(signature!==key){
        signature=key;owner=null;
        pop.innerHTML='<button data-quick="members" title="Choose which layers to keep" aria-label="Review selected layers">'+ico('layers')+'<span data-count></span>⌄</button>'+multi+
          (swap?'<button data-quick="swap" title="Exchange the two whole cards without repairing the background">Swap</button>':'')+(blocked?
          '<button data-quick="lift" title="Inspect each background before moving the group">Preview move</button><button data-quick="copyLayout" title="Try a row or column without removing any original pixels">Preview copies</button>'+
          '<button data-quick="duplicate" title="Keep the originals and move a copy of this selection">Duplicate group</button>':
          '<button data-quick="shrinkGroup" aria-label="Shrink group" title="Shrink group by 10%">−</button>'+
          '<button data-quick="growGroup" aria-label="Enlarge group" title="Enlarge group by 10%">+</button>'+'<button data-quick="layout" title="Try a row or column">Layout</button>')+
          (real?'<button data-quick="left">Align left</button><button data-quick="top">Align top</button>'+
          '<button data-quick="horizontal">Space X</button><button data-quick="vertical">Space Y</button>'+
          '<button data-quick="link">Link color</button>':'')+'<button data-quick="clear" aria-label="Deselect">×</button>';
      }
      showMulti();
      // A WebKit press can end on the text node inside this button.
      // Replacing it on pointerup can swallow the subsequent click.
      const count=pop.querySelector('[data-count]'),text=list.length+' selected';
      if(count.textContent!==text)count.textContent=text;
      const fixed=list.some(o=>o.direction||o.r);
      for(const el of pop.querySelectorAll('[data-quick=layout],[data-quick=shrinkGroup],[data-quick=growGroup]'))el.disabled=fixed;
      if(real){
        const link=pop.querySelector('[data-quick=link]');
        const hide=!list.every(o=>o.kind==='text'&&!o.lock&&!o.lift?.photoMask);
        // Rewriting hidden would trigger the toolbar's observer indefinitely.
        if(link.hidden!==hide)link.hidden=hide;
      }
      for(const el of pop.querySelectorAll('[data-quick=horizontal],[data-quick=vertical]'))el.disabled=list.length<3;
      const box=bounds(list.map(o=>o.id?projected(o):{...o,r:0,px:.5,py:.5})),b=current();
      pop.hidden=false;
      if(parkCollector(list,box))return;
      pop.style.left=clamp(cam.x+(b.left+box.x+box.w/2)*cam.z-pop.offsetWidth/2,4,innerWidth-pop.offsetWidth-4)+'px';
      const top=cam.y+(b.top+box.y)*cam.z-pop.offsetHeight-14;
      pop.style.top=clamp(top>=4?top:cam.y+(b.top+box.y+box.h)*cam.z+14,4,innerHeight-pop.offsetHeight-4)+'px';return;
    }
    if(list.length>1){pop.hidden=true;return}
    if(!a||a!==owner){if(a!==warning)warning=null;owner=a}
    if(!warning&&!drag)SceneView.forget();
    if(!a||busy()||Lens.armed){pop.hidden=true;return}
    const b=current(),box=a.id?bounds([projected(a)]):a;
    const x=cam.x+(b.left+box.x)*cam.z,y=cam.y+(b.top+box.y)*cam.z;
    const w=box.w*cam.z,h=box.h*cam.z;
    if(x+w<0||y+h<0||x>innerWidth||y>innerHeight){pop.hidden=true;return}
    const pill=a.kind==='button'&&a.label?a:a.parentButton;
    const overlap=!a.id&&Picker.conflict(a);
    const center={x:a.x+a.w/2,y:a.y+a.h/2};
    const subject=a.hostId?current().items.find(t=>t.id===a.hostId):a.photo&&a.photo!=='subject'?Photo.subjectAt(center):null;
    const scene=SceneView.eligible(a);
    const key=a.unit==='card'&&a.background?'wholeCard':a.surface?.shape==='card'?'card':!a.lift&&a.id&&a.kind!=='text'?'object':overlap?'overlap':warning===a?'warning':pill?(a===pill?'pill':'label'):a.photo?a.photo+!!a.line+!!subject:a.manual?'manual':a.lift?.kind==='text'||a.kind==='text'?'lettering':scene?'scene':'size';
    const shadow=!overlap&&Picker.shadowCard(a);
    const nextKey=key+':'+scene+':'+!!shadow;
    if(nextKey!==signature){
      signature=nextKey;
      const control=(id,label,title)=>'<button type="button" data-quick="'+id+'" title="'+title+'" aria-label="'+title+'">'+label+'</button>';
      const area=control('region','Redraw','Draw another area');
      const question=warning===a&&Picker.fillChoice(a);
      const cut=question?.corners?control('lift','Preview move','Choose how the corners look on the new background'):
        question?.fill?control('lift','Choose opacity','Compare the fill on its new background'):
        control('lift','Preview fill','Check the background and move this layer');
      const inspect=scene?control('scene','Scene','Review the layer and its background'):'';
      const close=control('clear','×','Deselect');
      const parts=control('whole','Pill','Select whole pill')+control('label','Label','Select label only')+
        (key==='label'?control('edit','Edit text','Replace pill lettering'):'');
      const photoParts=control('refine','Refine','Add or remove selected pixels')+(a.line?control('line','Line','Select full text line'):'')+
        (subject?control('subject','Object','Select the whole object'):'')+
        (a.kind==='text'?control('edit','Edit text','Replace this lettering'):'');
      const style=control('style','Style','Colors and lettering');
      const pick=control('layers',ico('layers'),'Choose layer');
      const sizes=control('smaller','−','Shrink selection')+'<output></output>'+control('larger','+','Enlarge selection');
      const card=key==='card'?control('all','Whole card','Select card and contents'):
        key==='wholeCard'?control('background','Background','Select only the card background'):
        shadow?control('shadow','Include shadow','Select the full card and fading shadow'):'';
      pop.innerHTML=pick+'<span data-picked></span>'+card+(warning===a?'':multi)+(key==='object'?'':overlap?'<span>Overlaps an edit</span>'+area:
        warning===a?(question?.corners?'<span>Check corners</span>':question?.fill?'<span>Fill unknown</span>':'<span>Check background</span>')+cut+style+area:
        (pill?parts:a.photo?photoParts:key==='lettering'?control('edit','Edit text','Replace lettering'):a.manual?area+control('edit','Edit text','Replace text in this area'):'')+inspect+style+sizes)+close;
    }
    showMulti();
    const picked=pop.querySelector('[data-picked]');
    const label=warning===a?'':a.unit?layerName(a):key==='card'?'Background':a.manual?'Pixels':'';
    if(picked.textContent!==label)picked.textContent=label;
    if(key==='pill'||key==='label'){
      pop.querySelector('[data-quick=whole]').setAttribute('aria-pressed',String(a===pill));
      pop.querySelector('[data-quick=label]').setAttribute('aria-pressed',String(a!==pill));
    }
    const size=pop.querySelector('output');
    if(size)size.textContent=Math.round(a.w)+' × '+Math.round(a.h);
    pop.hidden=false;
    if(parkCollector(list,box))return;
    // Above or below a printed mark is often the very next mark. Keep
    // those clicks clear when the toolbar can fit alongside the product.
    const lift=a.lift;
    const host=subject||(lift?.parentId?b.items.find(t=>t.id===lift.parentId):
      lift?.photoMask&&(lift.kind==='text'||lift.detail)?Photo.subjectAt(center):null);
    if(host){
      const frame=host.id?bounds([projected(host)]):host;
      const edge=cam.x+(b.left+frame.x)*cam.z;
      const left=Math.min(edge,x)-14-pop.offsetWidth,right=Math.max(edge+frame.w*cam.z,x+w)+14;
      if(left>=4||right+pop.offsetWidth<=innerWidth-4){
        pop.style.left=(left>=4?left:right)+'px';
        pop.style.top=clamp(y+(h-pop.offsetHeight)/2,4,innerHeight-pop.offsetHeight-4)+'px';
        return;
      }
    }
    const top=y-pop.offsetHeight-14,bottom=y+h+14;
    pop.style.left=clamp(x+w/2-pop.offsetWidth/2,4,innerWidth-pop.offsetWidth-4)+'px';
    pop.style.top=clamp(top>=4?top:bottom,4,innerHeight-pop.offsetHeight-4)+'px';
  }
  pop.addEventListener('click',e=>{
    const op=e.target.closest('button')?.dataset.quick;
    if(!op||!active()||busy())return;
    if(op==='lift'||op==='scene'){SceneView.open(op==='lift');return}
    if(op==='edge'){Select.includeEdge();art.focus({preventScroll:true});return}
    if(op==='multi'){Select.toggleMulti();art.focus({preventScroll:true});return}
    if(op==='members'){groupMembers();return}
    if(op==='swap'){Select.swapCards();art.focus({preventScroll:true});return}
    if(op==='layout'){tryLayout();return}
    if(op==='copyLayout'){tryLayout(true);return}
    if(op==='shrinkGroup'||op==='growGroup'){
      Select.scaleGroup(op==='growGroup'?1.1:.9);art.focus({preventScroll:true});return;
    }
    if(op==='link'){
      const list=Select.members();
      if(list.length>1&&list.every(o=>o.id&&o.kind==='text'&&!o.lock&&!o.hidden&&!o.direction&&!o.lift?.photoMask)){
        const group=uid();edit(()=>{for(const o of list)o.colorLink=group});toast('Color linked for '+list.length+' labels');
      }
      return;
    }
    if(['left','top','horizontal','vertical'].includes(op)){Select.arrange(op);return}
    const a=Select.members()[0],p=a?.parentButton||a;
    if(!a)return;
    warning=null;
    if(op==='shadow'){
      const card=Picker.shadowCard(a);
      if(card)Select.assign([card]);
      art.focus({preventScroll:true});update();return;
    }
    if(op==='duplicate'){Select.duplicatePending();art.focus({preventScroll:true});update();return}
    if(op==='layers'){layers(a);return}
    if(op==='refine'){MaskEditor.open(a);return}
    if(op==='style'){Appearance.open(a);return}
    if(op==='region')perform('region');
    else if(op==='clear')Select.assign([]);
    else if(op==='line'&&a.line)Select.assign([a.line]);
    else if(op==='subject'){
      const subject=a.hostId?current().items.find(t=>t.id===a.hostId):Photo.subjectAt({x:a.x+a.w/2,y:a.y+a.h/2});
      if(subject)Select.assign([subject]);
    }
    else if(op==='edit'){if(a.id&&a.kind==='text')TypeEditor.open(a);else Picker.act('edit');update();return}
    else if(op==='whole')Select.assign([p]);
    else if(op==='label')Select.assign([{...p.label,kind:'text',background:p.backdrop,parentButton:p}]);
    else Picker.act(op);
    art.focus({preventScroll:true});update();
  });
  function update(){
    toolbar();
    if(!anchor)return;
    const [back,forward]=timeline.state();
    const state={lens:Lens.armed,zoom:Lens.factor,tool,before,color:colorMode||Appearance.active,appearance:Appearance.active,undo:!!back&&(!active()||!!timeline.previous()?.boards.some(b=>b.id===activeId)),redo:!!forward,expanded,busy:busy(),same:activeId===anchor};
    const s=JSON.stringify(state);
    if(s!==previous){previous=s;present('state',{state})}
  }
  function align(){
    // The text editor temporarily frames the selection clear of its controls.
    if(!active()||inlineLayer)return;
    Lens.align(current());
  }
  function layout(full){
    Lens.reset();expanded=full;
    if(!full&&activeId!==anchor){
      if(!doc.boards.some(b=>b.id===anchor))return;
      activeId=anchor;selected=[];before=false;Picker.clear();Select.reset();tool='select';
    }
    root.toggleAttribute('data-in-place',!full);
    cam.fit='board';sync();art.focus({preventScroll:true});update();
  }
  function bindCapture(b,native){
    Picker.clear();Select.reset();Photo.begin(b,native);
    SceneView.forget();warning=owner=null;signature='';
    anchor=b.id;previous='';tool='select';marks=true;dir=false;
  }
  // A validated saved document can replace the board of an existing
  // Quick Edit session. Its layers are ready, its old OCR is not.
  function reopen(){
    if(!anchor||!current()?.capture)return;
    Lens.reset();
    bindCapture(current(),false);
  }
  async function load(data){
    if(busy()||!data.startsWith('data:image/png;base64,'))return false;
    const bin=Uint8Array.from(atob(data.split(',')[1]),x=>x.charCodeAt(0));
    const frame=await Capture.decode(new Blob([bin],{type:'image/png'}),'manual');
    if(busy())return false;
    const b=await Capture.adopt(frame,false,()=>!busy(),true);
    bindCapture(b,NativeChannel.available());
    layout(false);
    return true;
  }
  async function finish(){
    packaging=true;update();
    const inert=art.inert;art.inert=true;
    try{
      const pending=Review.prepare();
      const demo=window.inPlaceDemo;
      const context=demo?null:await NativeChannel.send('contextVersion',{preparePair:true});
      if(!demo&&(typeof context!=='string'||!context))throw Error('Check the edit and press Done again.');
      const packet=await pending.render(context);
      pending.check();
      if(before||activeId!==anchor||drag||inlineLayer||sheet.open||kodoOverlay.writing())throw Error('Finish the edit before using Done.');
      if(demo!==window.inPlaceDemo)throw Error('The destination changed. Press Done again.');
      const ok=demo?await demo('packet',packet):await NativeChannel.send('packet',{context,...packet});
      if(!ok)throw Error('Unable to prepare paste. Open Review from the Quick Edit menu.');
    }catch(err){toast(err?.message||(typeof err==='string'?err:'Unable to prepare paste. Press Done again.'))}
    finally{art.inert=inert;packaging=false;update()}
  }
  function perform(id){
    if(id==='color'&&anchor&&Appearance.active){Appearance.close();colorMode=false;update();return true}
    if(!anchor||busy())return false;
    if(id!=='color')colorMode=false;
    if(tool==='group'&&id!=='group')setTool('select');
    if(id==='zoom'&&active()){Lens.activate();return true}
    if(Lens.armed)Lens.reset();
    if(id==='expand'){layout(!expanded);return true}
    if(before&&id!=='compare')return false;
    if(id==='color'&&activeId===anchor){
      const list=Select.members();
      if(list.length===1){colorMode=false;Appearance.open(list[0]);update();return true}
      colorMode=!colorMode;
      if(colorMode&&tool!=='select')setTool('select');
      if(!busy())art.focus({preventScroll:true});
      update();return true;
    }
    if(id==='ante'&&activeId===anchor){Ante.open();return true}
    if(id==='done'&&activeId===anchor){finish();return true}
    if(id==='group'){
      $('toast').classList.remove('show');
      setTool(tool==='group'?'select':'group');
    }
    else if(id==='region'){
      selected=[];setTool('region');art.style.cursor='crosshair';
    }
    else if(['select','inside','text','ink','arrow'].includes(id))setTool(id);
    else if(['undo','redo','review','compare','comment','save'].includes(id))act(id);
    else return false;
    if(!busy())art.focus({preventScroll:true});
    update();return true;
  }
  window.addEventListener('keydown',e=>{
    if(packaging){e.preventDefault();e.stopImmediatePropagation();return}
    if(active()&&Lens.drawing){Lens.key(e,e.key.toLowerCase());return}
    if(!active()||busy()||e.target.matches('textarea,input,select,[contenteditable]'))return;
    const k=e.key.toLowerCase();
    if(Lens.key(e,k))return;
    if(['h','i','k','o'].includes(k)||k===' '&&Lens.factor===1){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat)toast('Open the full editor for more tools.');
    }
    if(k==='escape'&&tool==='ink'){
      e.preventDefault();e.stopImmediatePropagation();setTool('select');update();return;
    }
    if(k==='escape'&&colorMode){
      e.preventDefault();e.stopImmediatePropagation();colorMode=false;update();return;
    }
    if(k==='escape'&&!before&&tool==='select'&&!Select.members().length){
      e.preventDefault();e.stopImmediatePropagation();present('tuck');
    }
  },true);
  for(const evt of ['pointerup','pointercancel','keyup'])window.addEventListener(evt,e=>{
    if(evt!=='pointerup'||!pop.contains(e.target))queueMicrotask(update);
  });
  new MutationObserver(entries=>{if(entries.some(e=>!pop.contains(e.target)))update()}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open','hidden']});
  return {get colorMode(){return colorMode},exitColor(){if(colorMode){colorMode=false;update()}},warn,active,align,update,load,reopen,perform,busy,layout,trialView,tryLayout,
    trialBoard:b=>trial.open&&draft?.board===b?draft.shown:null};
})();
