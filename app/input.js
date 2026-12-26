'use strict';
function mouse(e){
  let r=art.getBoundingClientRect(),sx=e.clientX-r.left,sy=e.clientY-r.top;
  return {sx,sy,x:(sx-cam.x)/cam.z,y:(sy-cam.y)/cam.z};
}
function local(m,b=current()){return {x:m.x-b.left,y:m.y-b.top}}
function insideBoard(b,p){
  const w=widthOf(b);return p.x>=0&&p.y>=0&&p.x<=w&&p.y<=size(b,w).height;
}
function boardAt(m){
  const boards=doc.boards.slice().reverse().filter(b=>visibleBoard(b)&&(!isolated||b===current()));
  return boards.find(b=>insideBoard(b,local(m,b)))||
    boards.find(b=>itemAt(local(m,b),b,true))||
    boards.find(b=>{
      const p=local(m,b);return p.y<0&&p.y>=-33/cam.z&&p.x>=0&&p.x<=widthOf(b);
    });
}
function itemAt(p,b=current(),outside=!insideBoard(b,p)){
  const items=b.items.slice().reverse().filter(o=>!o.hidden&&(!outside||spills(b,o))&&Select.onShape(project(b,o,false,widthOf(b)),p,b.capture?.scale||1));
  const throughArrow=tool==='direct'||tool==='text';
  const top=(marks&&items.find(o=>o.direction&&(!throughArrow||o.kind!=='arrow')))||items.find(o=>!o.direction);
  if(top?.lift?.surface&&b===current()&&!outside){
    const guess=Picker.candidate(p);
    if(guess&&!guess.surface)return b.items[0];
  }
  return top;
}
function storeObject(raw,val){Object.assign(raw,project(current(),val,true,widthOf(current())))}
function startDrag(e){
  if(e.button===2||e.isPrimary===false)return;
  if(drag?.kind==='selection'&&drag.pointerId===e.pointerId)finishDrag(true);
  if(drag)return;
  if(inlineLayer){e.preventDefault();TypeEditor.pointer(e);return}
  art.focus({preventScroll:true});
  const m=mouse(e);
  art.setPointerCapture(e.pointerId);
  if(space||tool==='hand'||e.button===1||before){
    drag={kind:'pan',m,cam:{...cam}};return;
  }
  const prev=clone(doc),origSel=selected.slice();
  if(Refine.active){Picker.grab({prev,origSel,m,p:local(m)},null,e);return}
  const b=boardAt(m);
  if(b&&b!==current()&&!itemAt(local(m))){
    Select.reset();Picker.clear();
    selected=[];activeId=b.id;cam.fit=null;Picker.refresh();
  }
  if(Select.enabled()){
    if(tool!=='group'&&b&&local(m).y<0&&!itemAt(local(m))&&local(m).y>=-33/cam.z&&!Select.members().length){
      drag={kind:'board',prev,origSel,m,left:b.left,top:b.top};cam.fit=null;return;
    }
    return Select.down(e,m,prev,origSel);
  }
  if(!b){Picker.clear();selected=[];sync();return}
  const p=local(m,b);
  let hitObj=itemAt(p);
  if(tool==='comment'&&window.kodoOverlay){
    if(insideBoard(b,p))window.kodoOverlay.place(p);
    return;
  }
  if(tool==='direct'||tool==='text'){
    if(TypeEditor.direct(hitObj,p,e)){e.preventDefault();return}
    if(hitObj?.role==='source'&&Photo.waiting){
      toast('Finding words and objects…');return;
    }
    if(tool==='direct'){
      tool='select';renderTools();return Select.down(e,m,prev,origSel);
    }
  }
  const base={prev,origSel,m,p};
  if(Picker.grab(base,hitObj,e))return;
  if(tool==='region'){toast('Draw within the source image.');return}
  if(tool!=='select'){
    const target=hitObj&&!hitObj.direction&&hitObj.role!=='source'?hitObj.id:undefined;
    const isMark=dir||['arrow','note'].includes(tool);
    const inkColor=window.inkStyle?.color||'#e11d48',inkSize=window.inkStyle?.size||3.5;
    let o=object(tool,{rect:'Rectangle',ellipse:'Ellipse',ink:'Drawing',note:'Direction note',arrow:'Arrow',text:'New text'}[tool],p.x,p.y,1,1,{
      direction:isMark,target:isMark?target:undefined,fill:isMark?(tool==='note'?'#624ee0':'#b6a2ff'):tool==='ink'?inkColor:'#faf3e8',
      size:tool==='text'?46:tool==='note'?21:tool==='ink'?inkSize:4,text:tool==='text'?'New text':tool==='note'?'Add a note':'',points:tool==='ink'?[[.5,.5],[.5,.5]]:tool==='arrow'?[[0,0],[1,1]]:undefined
    });
    b.items.push(o);if(tool!=='ink')selected=[o.id];else selected=[];
    drag={...base,kind:'draw',o,pts:[[p.x,p.y]]};return;
  }
}
function moveDrag(e){
  if(e.isPrimary===false)return;
  if(inlineLayer)return TypeEditor.move(e);
  const m=mouse(e),d=drag;
  if(!d){
    if(tool==='comment'||tool==='ink'){art.style.cursor='crosshair';return}
    if(tool==='direct'||tool==='text'){
      const p=local(m),o=boardAt(m)===current()&&itemAt(p);
      const text=TypeEditor.hover(o,p,e.shiftKey);
      art.style.cursor=text||tool==='text'?'text':'default';
      return;
    }
    if(Select.enabled())art.style.cursor=Select.hover(local(m),e);
    else if(Refine.active)art.style.cursor=Picker.gripAt(local(m))?'nwse-resize':'move';
    return;
  }
  if(d.kind==='selection'){
    if(e.pointerId!==d.pointerId)return;
    return Select.move(e,m);
  }
  if(d.kind==='pan'){
    cam.fit=null;cam.x=d.cam.x+m.sx-d.m.sx;cam.y=d.cam.y+m.sy-d.m.sy;paint();return
  }
  const b=current(),dx=m.x-d.m.x,dy=m.y-d.m.y,p=local(m);
  if(d.kind.startsWith('pick-')&&Picker.adjust(d,p))return;
  if(d.kind==='board'){b.left=d.left+dx;b.top=d.top+dy}
  if(d.kind==='draw'){
    const a={...d.o,x:Math.min(d.p.x,p.x),y:Math.min(d.p.y,p.y),w:Math.max(1,Math.abs(dx)),h:Math.max(1,Math.abs(dy))};
    if(d.o.points){
      if(tool==='ink'){
        const prev=d.pts.at(-1);
        if(!prev||Math.hypot(p.x-prev[0],p.y-prev[1])*cam.z>=1.5)d.pts.push([p.x,p.y]);
      }else d.pts[1]=[p.x,p.y];
      const xs=d.pts.map(pt=>pt[0]),ys=d.pts.map(pt=>pt[1]);
      a.x=Math.min(...xs);a.y=Math.min(...ys);a.w=Math.max(1,Math.max(...xs)-a.x);a.h=Math.max(1,Math.max(...ys)-a.y);
      a.points=d.pts.map(([x,y])=>[(x-a.x)/a.w,(y-a.y)/a.h]);
    }
    if(e.shiftKey&&['rect','ellipse'].includes(tool))a.h=a.w;
    a.size=tool==='text'?46:tool==='note'?21:tool==='ink'?(window.inkStyle?.size||3.5):4;
    storeObject(d.o,a);
  }
  paint();
}
// Direction arrows can finish a little short of small type. Prefer the
// visible foreground over a card, but never over another precise hit.
function arrowTarget([x,y]){
  const b=current(),items=b.items.slice().reverse().filter(o=>!o.hidden&&!o.direction&&o.role!=='source');
  const exact=items.find(o=>hit(projected(o),x,y));
  if(!b.capture||exact&&!exact.lift?.surface)return exact;
  const suggestion=Picker.candidate({x,y});
  if(suggestion&&!suggestion.surface)return;
  let best=exact,limit=Math.min(13,11/cam.z);
  for(const item of items){
    if(item.kind!=='text'&&item.lift?.kind!=='text')continue;
    const a=projected(item),q=pivot(a),d=rotate(x-q.x,y-q.y,-a.r);
    const gap=Math.hypot(Math.max(0,-d.x-a.px*a.w,d.x-(1-a.px)*a.w),Math.max(0,-d.y-a.py*a.h,d.y-(1-a.py)*a.h));
    if(gap<limit){best=item;limit=gap}
  }
  return best;
}
function finishDrag(cancel=false){
  const d=drag;if(!d)return;drag=null;guides=[];
  if(d.kind==='selection')return Select.finish(d,cancel);
  if(d.kind.startsWith('pick-'))return Picker.finish(d,cancel);
  if(cancel){
    if(d.prev){doc=d.prev;selected=d.origSel}
    if(d.suggestion)Picker.resume(d.suggestion);
    if(d.cam)cam=d.cam;
    sync();return
  }
  if(d.kind==='pan')return;
  if(d.kind==='draw'){
    let o=d.o;
    if(o.w<=2&&o.h<=2){
      if(o.kind==='ink')storeObject(o,{...o,x:o.x-2,y:o.y-2,w:4,h:4,points:[[.5,.5],[.55,.5]]});
      else storeObject(o,{...o,w:tool==='text'||tool==='note'?246:132,h:tool==='text'?60:96});
    }
    if(tool==='note'){o.h=Math.max(o.h,92);o.w=Math.max(o.w,180)}
    if(tool==='arrow'&&d.pts.length>1){
      // Freehand arrows refer to their tip, never to an unrelated prior selection.
      const tip=d.pts.at(-1);
      const target=arrowTarget(tip);
      const frame=projected(o);
      Object.assign(o,project(current(),{...frame,target:target?.id},true,widthOf(current())));
      if(!target&&current().capture){
        const region=Picker.candidate({x:tip[0],y:tip[1]});
        if(region)o.regionKind=region.kind;
      }
    }
    if(o.kind==='ink'){selected=[];}else{tool='select';dir=o.direction;}
    if(o.kind==='text'){
      current().items=current().items.filter(a=>a!==o);selected=d.origSel;
      sync();TypeEditor.open(o,null,'all',null,true);return;
    }
    if(o.kind==='note'){rightOpen=true;if(compact.matches)leftOpen=false}
  }
  commit(d.prev);
  if(d.kind==='draw'&&d.o.kind==='note')focusText();
}
function focusText(){
  const o=editable()[0];
  if(!o||before||!['text','note'].includes(o.kind))return;
  if(o.kind==='note'){
    rightOpen=true;if(compact.matches)leftOpen=false;focused=false;sync();
    let field=document.querySelector('textarea[data-key="text"]');field?.focus();field?.select();return;
  }
  if(compact.matches){leftOpen=rightOpen=false;sync()}
  TypeEditor.open(o);
}
art.addEventListener('pointerdown',startDrag);
art.addEventListener('pointermove',moveDrag);
art.addEventListener('pointerleave',()=>{
  if(drag)return;
  if(Select.multi)Select.previewLayer(null);
  Picker.move(null,null);
});
art.addEventListener('pointerup',e=>{
  if(inlineLayer)return TypeEditor.release(e);
  if(e.isPrimary===false)return;
  if(drag?.kind==='selection'){
    if(e.pointerId!==drag.pointerId)return;
    // WebKit may coalesce the final drag into pointerup. Resolve the last
    // position for moves and handles too. Preserve a non-moving click.
    const m=mouse(e),last=drag.last||drag.m;
    if(drag.mode==='marquee'||Math.hypot(last.sx-m.sx,last.sy-m.sy)>.25)Select.move(e,m);
  }
  finishDrag();
});
art.addEventListener('pointercancel',e=>{if(inlineLayer)TypeEditor.release(e,true);else if(e.isPrimary!==false)finishDrag(true)});
// A release outside the panel can lose capture without a click. Roll
// back an interrupted transform. Normal pointerup has already cleared drag.
art.addEventListener('lostpointercapture',e=>{
  if(drag?.kind==='selection'&&e.pointerId===drag.pointerId){
    finishDrag(!!drag.moved||!!e.buttons);
    window.InPlace?.update();
  }
});
// A completed WebKit click can arrive without pointerup. Release a pending
// selection in that case so the contextual controls don't remain busy.
art.addEventListener('click',e=>{
  if(e.isTrusted&&e.detail>0&&e.button===0&&!e.buttons&&!inlineLayer&&drag?.kind==='selection'){
    finishDrag();
    window.InPlace?.update();
  }
});
art.addEventListener('dblclick',e=>{
  if(inlineLayer||before||Refine.active||e.metaKey||e.ctrlKey||e.shiftKey)return;
  if(current().capture&&Select.enabled()){
    const p=local(mouse(e)),items=Select.members();
    if(items.length>1)return;
    const a=items[0];
    if(a?.id&&a.kind==='text'){TypeEditor.open(a,p,'word');return}
    // Keep single-click and drag on the whole card. Resolve a double-click
    // against the original OCR boxes through the current card transform.
    if(a?.id&&a.lift?.kind==='group'){
      const label=Photo.printAt(a,p,true)[0];
      if(label)TypeEditor.flat(label,p,'word');
      return;
    }
    // A row of arrows often has a single, inaccurate OCR string.
    // Keep that alternate available in Inside without typing over a symbol.
    if(tool==='select'&&a?.signal&&!a.label)return;
    const word=Photo.wordAt(p);
    if(word&&!a?.id){TypeEditor.flat(word,p,'word');return}
    if(a&&!a.id){
      const label=a.label;
      if(label&&p.x>=label.x&&p.x<=label.x+label.w&&p.y>=label.y&&p.y<=label.y+label.h)
        TypeEditor.flat({...label,kind:'text',background:a.backdrop,parentButton:a},p);
      else if(a.kind==='text')TypeEditor.flat(a,p);
      return;
    }
    if(tool==='inside')return;
  }
  if(Picker.pending){
    if(Picker.pending.kind==='text')TypeEditor.flat(Picker.pending,local(mouse(e)));
    return;
  }
  if(current().capture&&chosen().length===1&&chosen()[0].kind==='text'){focusText();return}
  let b=boardAt(mouse(e));if(!b||before)return;
  activeId=b.id;
  if(!isolated)isolation();
  else if(chosen().length)focusText();
  else isolation();
});
art.addEventListener('wheel',e=>{
  e.preventDefault();if(drag||inlineLayer)return;
  if(e.ctrlKey||e.metaKey||!e.deltaX&&!e.shiftKey){
    let m=mouse(e);zoom(cam.z*Math.exp(-e.deltaY*(e.ctrlKey?.01:.002)),m.sx,m.sy);
  }else{cam.fit=null;cam.x-=e.shiftKey?e.deltaY:e.deltaX;cam.y-=e.shiftKey?0:e.deltaY;paint()}
},{passive:false});
window.addEventListener('keydown',e=>{
  if(window.SceneView?.active||window.Ante?.active||window.MaskEditor?.active||window.Appearance?.active||$('fontLibrary')?.open||$('layerChooser')?.open||$('layoutPreview')?.open)return;
  if(window.kodoOverlay?.writing())return;
  if(directEdit&&!$('intake').hidden){
    if(!sheet.open&&!e.repeat&&(e.key.toLowerCase()==='k'||((e.metaKey||e.ctrlKey)&&e.key==='o'))){
      e.preventDefault();Capture.open();
    }
    return;
  }
  if(Refine.active){
    if(drag&&e.key==='Escape'){e.preventDefault();finishDrag(true)}
    else if(!drag)Refine.key(e);
    return;
  }
  if(pilot&&e.key.toLowerCase()==='k'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.repeat&&!e.isComposing&&
    !drag&&!inlineLayer&&!e.target.matches('textarea,input:not([type=range]):not([type=checkbox]),[contenteditable]')){
    if(sheet.open&&!$('take'))return;
    e.preventDefault();
    if(sheet.open)$('take').click();else Capture.open();
    return;
  }
  if(sheet.open)return;
  const k=e.key.toLowerCase(),cmd=e.metaKey||e.ctrlKey;
  if(e.target.matches('input,textarea,select')){
    if(k==='escape'||(k==='enter'&&(!e.target.matches('textarea')||cmd))){e.preventDefault();e.target.blur();art.focus()}
    return;
  }
  if(!drag&&Select.key(e,k,cmd)){e.preventDefault();return}
  if(k==='escape'){
    if(drag)finishDrag(true);
    else if(Picker.pending){Picker.clear();paint()}
    else if(before)act('compare');
    else if(compact.matches&&(rightOpen||leftOpen)){rightOpen=leftOpen=false;sync()}
    else if(tool!=='select')setTool('select');
    else if(isolated)isolation();
    else if(focused)act('focus');
    else{selected=[];sync()}
    return;
  }
  if(drag)return;
  if(cmd){
    if(k==='enter'&&e.target===art&&!before&&!e.repeat){e.preventDefault();act('review');return}
    let op={z:e.shiftKey?'redo':'undo',y:'redo',s:'save',d:'copy',o:'open'}[k];
    if(op){e.preventDefault();act(op)}
    return
  }
  if(e.target.matches('button')&&[' ','enter'].includes(k))return;
  if(k===' '){space=true;e.preventDefault();art.style.cursor='grab';return}
  if(k==='f'&&e.shiftKey){e.preventDefault();act('focus');return}
  if(!before&&current().capture&&!e.altKey&&!e.isComposing){
    if(k==='c'&&window.kodoOverlay){e.preventDefault();window.kodoOverlay.toggle();return}
    if(k==='enter'&&tool==='comment'){e.preventDefault();window.kodoOverlay.place();return}
    if(k==='['||k===']'){e.preventDefault();Picker.browse(k===']'?1:-1);return}
    if(k==='s'&&$('pickPercent')){e.preventDefault();$('pickPercent').focus();$('pickPercent').select();return}
    if(k==='e'&&Picker.pending){e.preventDefault();Picker.act('adjust');return}
    if(k==='m'&&e.shiftKey){e.preventDefault();setTool('region');art.focus({preventScroll:true});return}
    if(k==='enter'&&tool==='region'&&!Picker.pending){e.preventDefault();Picker.startBox();return}
  }
  if(k==='enter'){e.preventDefault();if(Picker.pending)Picker.act('lift');else focusText();return}
  const op={v:'tool-select',a:e.shiftKey?'tool-arrow':'tool-inside',d:'tool-direct',h:'tool-hand',t:'tool-text',p:'tool-ink',r:'tool-rect',m:'tool-rect',l:'tool-ellipse',o:'tool-ellipse',n:'tool-note',i:'tool-image',f:'fit',0:'all',delete:'trash',backspace:'trash','+':'plus','=':'plus','-':'minus'}[k];
  if(op){e.preventDefault();act(op);return}
  if(k.startsWith('arrow')&&selected.length){
    e.preventDefault();const step=e.shiftKey?10:1;
    edit(()=>editable().forEach(o=>{
      const a=projected(o);
      a.x+=(k==='arrowleft'?-1:k==='arrowright'?1:0)*step;
      a.y+=(k==='arrowup'?-1:k==='arrowdown'?1:0)*step;storeObject(o,a)
    }));
  }
});
window.addEventListener('keyup',e=>{if(e.key===' '){space=false;art.style.cursor='default'}});
window.addEventListener('blur',()=>{space=false;if(drag)finishDrag(true)});
let panelAt=null,grip=null,stretch=null;
function panelPosition(){
  const pane=$('inspector');
  if(!atlas||compact.matches||!panelAt){pane.style.cssText='';return}
  pane.style.left=clamp(panelAt.x,5,innerWidth-pane.offsetWidth-5)+'px';
  pane.style.top=clamp(panelAt.y,6,Math.max(6,$('workspace').clientHeight-pane.offsetHeight-8))+'px';
  pane.style.right='auto';
}
$('inspector').addEventListener('pointerdown',e=>{
  if(!e.target.matches('.handle'))return;
  let pane=$('inspector');pane.setPointerCapture(e.pointerId);
  grip={dx:e.clientX-pane.offsetLeft,dy:e.clientY-pane.offsetTop};
});
$('inspector').addEventListener('pointermove',e=>{
  if(grip){panelAt={x:e.clientX-grip.dx,y:e.clientY-grip.dy};panelPosition()}
});
$('inspector').onlostpointercapture=()=>grip=null;
window.addEventListener('resize',panelPosition);
const edge=$('edge');
edge.onpointerdown=e=>{
  edge.setPointerCapture(e.pointerId);
  stretch={x:e.clientX,w:widthOf(current()),z:cam.z,mode:cam.fit};
};
edge.onpointermove=e=>{
  if(!stretch)return;
  widths[activeId]=clamp(Math.round(stretch.w+(e.clientX-stretch.x)/stretch.z),320,2400);
  $('widthVal').value=widthOf(current());$('widthSlide').value=widthOf(current());
  cam.fit=null;paint();
};
edge.onlostpointercapture=()=>{
  if(stretch){cam.fit=stretch.mode;stretch=null;sync()}
};
edge.onclick=e=>{if(e.detail===0)$('widthVal')?.focus()};
function panMap(e){
  const m=mapTransform,r=$('map').getBoundingClientRect();
  cam.fit=null;cam.x=art.clientWidth/2-((e.clientX-r.left)*2-m.x)/m.z*cam.z;
  cam.y=art.clientHeight/2-((e.clientY-r.top)*2-m.y)/m.z*cam.z;paint();
}
$('map').onpointerdown=e=>{$('map').setPointerCapture(e.pointerId);panMap(e)};
$('map').onpointermove=e=>{if(e.buttons===1)panMap(e)};
if(pilot)Capture.init().catch(Capture.failure);
else try{
  let raw=localStorage.getItem(key);
  if(raw){const state=JSON.parse(raw);loadState(state);stamp=state.stamp;saved='Saved locally'}
}catch{saved='Export a copy'}
Docks.load(true);
sync();
// An embedded frame can cross the compact breakpoint while its inline
// scripts are still being parsed. Observe only after the full UI is ready.
compact.onchange=()=>{Docks.load();sync()};
new ResizeObserver(()=>cam.fit?fit(cam.fit):paint()).observe(art);
Promise.all(fonts.map(f=>document.fonts.load('600 30px "'+f+'"'))).then(()=>{paint();thumbs()});
