'use strict';
const $=id=>document.getElementById(id),art=$('art'),sheet=$('sheet');
const key='kodo.design.quick.v1';
// A v1 file embeds both revisions, and a lifted image can add a third
// encoding. The still-image limit cannot also be the whole-document limit.
const copyLimit=128000000;
const icons={
 grip:'M9 6h.2M9 12h.2M9 18h.2M15 6h.2M15 12h.2M15 18h.2',
 collapseL:'m12 7-5 5 5 5m6-10-5 5 5 5',collapseR:'m6 7 5 5-5 5m6-10 5 5-5 5',sliders:'M3 7h4m5 0h9M3 17h9m5 0h4M7 4v6h5V4zM12 14v6h5v-6z',
 region:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M11 3h2M3 11v2M21 11v2M11 21h2',
 work:'M3 4h18v16H3z M9 4v16 M16 4v16',atlas:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 down:'m7 10 5 5 5-5',check:'m5 12 4 4L20 5',moon:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
 sun:'M16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 compare:'M3 5h18v14H3z M12 2v20 M6 9v6m3-6v6',export:'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',
 import:'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',focus:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
 layers:'m2 8 10-5 10 5-10 5z M2 12l10 5 10-5M2 16l10 5 10-5',prop:'M3 5h18v14H3zM15 5v14',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',undo:'M9 5 3 11l6 6M3 11h11q7 0 7 8',redo:'M15 5l6 6-6 6M21 11H10q-7 0-7 8',
 inside:'M3 6V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8Z',direct:'M4 3l7 17 2-7 7-2Z M14 14l6 6',select:'M5 3l15 10-7 1-4 7Z',hand:'M6 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v7q0 7-6 7-4 0-6-3l-3-5q0-3 3-1z',
 rect:'M4 4h16v16H4z',ellipse:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
 text:'M4 8V4h16v4m-8-4v16m-4 0h8',image:'M3 4h18v16H3z M4 18l6-7 4 4 3-4 4 5M16 8h.5',
 ink:'m4 16 12-12q2-2 4 1l1 2-13 13-5 1zM14 6l4 4',arrow:'M4 20 20 4M8 4h12v12',
 note:'M3 4h18v13H10l-6 4V4M8 9h8m-8 4h5',lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',
 unlock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0',eye:'M2 12q10-15 20 0-10 15-20 0zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 hidden:'M3 3l18 18M9 6q8-2 13 6l-3 4M5 8l-3 4q5 8 13 6',x:'M6 6l12 12M18 6 6 18',
 star:'m12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',heart:'M12 21C-8 9 6-2 12 7 18-2 32 9 12 21Z',
 copy:'M8 8h13v13H8zM3 16V3h13',trash:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3',
 up:'m5 12 7-7 7 7m-7-7v15',lower:'m5 12 7 7 7-7m-7 7V4',
 phone:'M6 3h12v18H6zM11 18h2',desktop:'M2 4h20v13H2zM12 17v4m-5 0h10',tablet:'M4 3h16v18H4zM11 18h2',
 back:'M20 12H4m7-7-7 7 7 7',fit:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M8 9h8v6H8z',save:'M4 3h13l4 4v14H4zM8 3v7h8V3M8 21v-7h8v7',more:'M5 12h1m6 0h1m6 0h1'
};
function esc(v){return String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')}
function ico(k){return icons[k]?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[k]+'"/></svg>':''}
function btn(id,k,title,label='',cls='',off=false){
  return '<button type="button" data-do="'+esc(id)+'" title="'+esc(title)+'" aria-label="'+esc(title)+'" class="'+cls+'" '+(off?'disabled':'')+'>'+ico(k)+label+'</button>';
}
function nameTag(s){return '<span class="labelText">'+esc(s)+'</span>'}
function opts(k,value,list){return '<select aria-label="'+k+'" data-key="'+k+'">'+list.map(v=>'<option '+(v==value?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select>'}
function field(k,t,v){return '<label class="field"><span>'+t+'</span><input aria-label="'+t+'" type="number" step="any" data-key="'+k+'" value="'+round(v)+'"></label>'}
function setHTML(id,html){const el=$(id),scroll=el.scrollTop;el.innerHTML=html;el.scrollTop=scroll}
let doc=pilot?Capture.blank():KD.demo(),original=clone(doc),timeline=KD.history(),activeId=doc.boards[0].id,selected=[],widths={};
let atlas=false,light=false,focused=false,isolated=false,dir=false,marks=true,before=false,tool='select',snapping=true;
let compact=matchMedia('(max-width:940px)'),leftOpen=!compact.matches,rightOpen=!compact.matches;
let cam={x:0,y:0,z:1,fit:'board'},oldCam=null,guides=[],drag=null,space=false,noticeTimer;
let saved='Local sample',stamp=null,inlineLayer=null;
const current=()=>doc.boards.find(b=>b.id===activeId)||doc.boards[0];
function widthOf(b){return b.mode==='Responsive'?widths[b.id]||b.width:b.width}
function chosen(){
  if(selected.length<16)return current().items.filter(o=>selected.includes(o.id));
  const ids=new Set(selected);return current().items.filter(o=>ids.has(o.id));
}
function attached(o){let t=current().ticket;return !!t&&(o.id===t.date||o.id===t.place)}
function editable(){return chosen().filter(o=>!o.lock&&!attached(o)&&!o.hidden)}
function projected(o){return project(current(),o,false,widthOf(current()))}
function box(){
  const items=chosen().filter(o=>!o.hidden&&(!o.direction||marks)).map(projected);
  return items.length>1?bounds(items):items[0];
}
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('toast').classList.remove('show'),3200)}
function checkState(s){
  KD.validateCopy(s);
  for(const file of [s.doc,s.original])for(const b of file.boards)for(const o of b.items)
    if(o.lift?.frameFill!==undefined)o.lift=KD.restoreLift(o.lift);
  if(!s.doc.boards.some(b=>b.id===s.activeId))s.activeId=s.doc.boards[0].id;
  return s;
}
function loadState(s,{fresh=false}={}){
  checkState(s);doc=s.doc;original=s.original;activeId=s.activeId;Review.load(s.reviews);
  selected=[];widths={};timeline=KD.history();tool='select';before=isolated=dir=false;marks=true;oldCam=null;cam.fit='board';
  if(!fresh)window.InPlace?.reopen();
}
function snapshot(){
  // Keep only the baselines still present, even after undoing an import.
  return {doc,original:{...original,boards:original.boards.filter(b=>doc.boards.some(a=>a.id===b.id))},activeId,reviews:Review.snapshot()}
}
function save(){
  if(pilot){saved="Session only";return}
  try{
    const stored=localStorage.getItem(key);
    if((stored?JSON.parse(stored).stamp:null)!==stamp){saved='Conflict · export';toast('A newer tab has changes. Export a copy to keep this revision.');return}
    const next=uid();
    localStorage.setItem(key,JSON.stringify({...snapshot(),stamp:next}));
    stamp=next;saved='Saved locally';
  }catch{saved='Save failed';toast('Local save failed. Use Export to save an editable copy.')}
}
function commit(prev){
  for(let b of doc.boards)KD.follow(b,prev.boards.find(o=>o.id===b.id));
  if(JSON.stringify(prev)===JSON.stringify(doc)){paint();return}
  try{validate(doc)}catch{doc=prev;toast('That change falls outside the document limits.');sync();return}
  if(!fitsCopy(snapshot())){
    doc=prev;activeId=current().id;selected=chosen().map(o=>o.id);
    toast('This edit would exceed the editable file limit. Save a copy and start a new document.');sync();return;
  }
  timeline.push(prev);doc.revision++;save();
  if(deferSync&&pendingControl){
    paint();thumbs();
    const value=$('bar').querySelector('.status');if(value)value.innerHTML=ico('save')+esc(saved);
  }else sync();
}
let deferSync=false,pendingControl=false;
document.addEventListener('pointerdown',e=>{pendingControl=!!e.target.closest('button,input,select,textarea,canvas')},true);
document.addEventListener('pointerup',()=>{pendingControl=false},true);
function edit(fn){
  if(before){toast('Return to Current to edit.');return}
  const prev=clone(doc);
  try{fn();commit(prev)}catch(err){doc=prev;toast(err.message);sync()}
}
function step(next=false){
  if(window.InPlace?.active()&&!next&&timeline.previous()&&!timeline.previous().boards.some(b=>b.id===activeId)){
    toast('Open the full editor to return to an earlier capture.');return
  }
  if(before)return;
  Select.reset();Picker.clear();
  const revision=doc.revision;
  let result=next?timeline.forward(doc):timeline.back(doc);
  if(result===doc)return;
  doc=result;doc.revision=revision+1;
  if(activeId!==current().id){activeId=current().id;cam.fit='board';isolated=false}
  selected=chosen().map(o=>o.id);save();sync();Select.revisit(next);
}
function fit(mode='board'){
  cam.fit=mode;
  const arr=mode==='all'?doc.boards:[current()];
  const x=Math.min(...arr.map(b=>b.left)),y=Math.min(...arr.map(b=>b.top));
  const w=Math.max(...arr.map(b=>b.left+widthOf(b)))-x,h=Math.max(...arr.map(b=>b.top+size(b,widthOf(b)).height))-y;
  const W=art.clientWidth,H=art.clientHeight,top=focused?87:99,bottom=W<=945?122:89;
  cam.z=clamp(Math.min((W-(W<530?34:84))/w,(H-top-bottom)/h),.025,4);
  cam.x=(W-w*cam.z)/2-x*cam.z;cam.y=top+(H-bottom-top-h*cam.z)/2-y*cam.z;paint();
}
function zoom(z,x=art.clientWidth/2,y=art.clientHeight/2){
  z=clamp(z,.025,12);
  cam.x=x-(x-cam.x)*z/cam.z;cam.y=y-(y-cam.y)*z/cam.z;cam.z=z;cam.fit=null;paint();
}
function gotoBoard(id,frame=true){
  if(id!==activeId){selected=[];activeId=id;before=false;isolated=false;oldCam=null}
  if(frame)cam.fit='board';
  if(compact.matches)leftOpen=false;sync()
}
function isolation(){
  if(isolated){cam=oldCam||cam;oldCam=null;isolated=false}
  else{oldCam={...cam};isolated=true;cam.fit='board'}
  sync();
}
function selectOne(id,add=false){
  selected=add?(selected.includes(id)?selected.filter(v=>v!==id):[...selected,id]):[id];
  if(chosen().some(o=>o.direction)){marks=true;dir=true}
}
function renderHeader(){
  const brand='<img alt="Ante Companion" class="brand" src="'+RES['assets/ante-mark.svg']+'">';
  if(pilot){
    setHTML('bar','<div class="flex">'+brand+'<i></i>'+btn('source','', 'Preview source','<span class="truncate">'+esc(Capture.description(current()))+'</span>'+ico('down'),'name source')+'</div>'+
      '<div class="flex">'+(window.kodoOverlay?.actions()||'')+btn('file','more','Document menu')+btn('compare','compare',before?'Show current':'Compare original',nameTag(before?'Current':'Compare'),before?'on':'')+
      btn('review','back','Review for draft · ⌘ or Ctrl + Enter','Review','solid primaryReview')+'</div>');
    return;
  }
  let name='<span class="truncate">'+esc(doc.name)+'</span>'+ico('down');
  setHTML('bar','<div class="flex"><img alt="Ante Companion" class="brand" src="'+RES['assets/ante-mark.svg']+'"><i></i>'+btn('file','','Document menu',name,'name')+'</div>'+
  '<div class="tabs">'+btn('bench','work','Workbench',nameTag('Workbench'),!atlas?'on':'')+btn('atlas','atlas','Atlas',nameTag('Atlas'),atlas?'on':'')+'</div>'+
  '<div class="flex">'+btn('save',saved==='Saved locally'?'check':'save','Save editable copy',esc(saved),'status')+
  btn('theme',light?'sun':'moon',light?'Graphite':'Porcelain')+btn('focus','focus','Focus',nameTag('Focus'),'smallFocus')+
  btn('compare','compare',before?'Show current':'Compare original',nameTag(before?'Current':'Compare'),before?'on':'',!original.boards.some(b=>b.id===activeId))+
  btn('export','export','Export',nameTag('Export'),'solid')+'</div>');
}
function renderTools(){
  const b=current(),w=widthOf(b),[back,fwd]=timeline.state();
  let narrow=b.mode==='Responsive';
  setHTML('ribbon',focused?btn('focus','back','Exit Focus','Exit Focus')+btn('fit','fit','Fit board'):
    btn('tree','layers','Artboards and layers','',leftOpen?'on':'')+
    (isolated?btn('isolate','back','Exit isolation',nameTag('Exit')):btn('fit','fit','Fit board',nameTag('Fit')))+
    btn('all','atlas','Fit all artboards',nameTag('All'))+'<i></i>'+
    (narrow?btn('width-'+b.width,'desktop','Desktop width','',w===b.width?'on':'')+btn('width-768','tablet','Tablet width','',w===768?'on':'')+btn('width-390','phone','Phone width','',w===390?'on':'')+
      '<input aria-label="Preview width slider" type="range" min="320" max="'+Math.max(1600,b.width)+'" value="'+w+'" id="widthSlide"><input type="number" aria-label="Preview width" min="320" max="2400" value="'+w+'" id="widthVal"><small class="optional">px</small>':'<small class="optional">Freeform</small>')+
    (b.capture?'<small id="pickInfo"></small>':'')+'<span class="grow"></span>'+btn('marks',marks?'eye':'hidden','Show or hide direction',nameTag('Direction'),marks&&b.items.some(o=>o.direction)?'on':'')+btn('prop','prop','Inspector','',rightOpen?'on':''));
  setHTML('viewport','<div class="float">'+btn('minus','minus','Zoom out')+btn('fit','','Fit active artboard','<span id="scale"></span>','scale')+btn('plus','plus','Zoom in')+'</div><div class="float">'+btn('undo','undo','Undo','','',!back||before)+btn('redo','redo','Redo','','',!fwd||before)+'</div>');
  $('directHint').hidden=!['direct','comment'].includes(tool);
  $('directHint').textContent=tool==='comment'?'Click to comment · V to select':matchMedia('(pointer:coarse)').matches?'Tap a word, then choose Letter':'Click a word · Shift-click a letter';
  const tools={select:'Select and move · Double-click text to edit',inside:'Select inside a button, object or group',text:'Type · T · Click a word or Shift-click a letter',hand:'Hand · H or hold Space',rect:'Rectangle · M',ellipse:'Ellipse · L',ink:'Draw · P',arrow:'Direction arrow · Shift A',note:'Direction note · N',image:'Place image · I',...(b.capture?{region:'Drag around the area to edit'}:{})};
  setHTML('tools',Object.entries(tools).map(([k,t])=>(k==='rect'||k==='ink'?'<i></i>':'')+btn('tool-'+k,k,t,'',(tool===k?'on ':'')+(dir?'mark':''),before&&!['select','hand'].includes(k))).join(''));
  for(const button of $('tools').querySelectorAll('button')){
    const k=button.dataset.do.slice(5);
    const active=tool===k||(tool==='direct'&&k==='text');
    button.setAttribute('aria-pressed',String(active));
    if(['select','inside','text'].includes(k)){
      const tag=document.createElement('span');tag.textContent={select:'V',inside:'A',text:'T'}[k];
      tag.className='toolKey';button.append(tag);
    }
  }
}
function renderTree(){
  // The Companion has its own picker. Rebuild the full sidebar on expand.
  if(window.InPlace?.active()){
    if($('tree').firstChild)$('tree').replaceChildren();
    return;
  }
  const b=current();
  setHTML('tree',Docks.treeHeader()+'<section class="group boards"><div class="line"><h3>Artboards</h3>'+btn('new','plus','New artboard')+'</div>'+
    doc.boards.map(a=>btn('board-'+a.id,'',a.name,'<canvas data-thumb="'+a.id+'" width="112" height="96"></canvas><div class="truncate"><b>'+esc(a.name)+'</b><span class="meta">'+a.width+' × '+a.height+'</span></div>','board '+(a===b?'on':''))).join('')+
    '</section><section class="group layers"><div class="line"><h3>Layers</h3><span class="meta">'+b.items.length+'</span></div>'+
    Layers.shown(b).map(Layers.row).join('')+'</section>');
  thumbs();
}
function group(title,body){return '<section class="group"><h3>'+esc(title)+'</h3>'+body+'</section>'}
function renderInspector(){
  const b=current(),o=chosen().at(-1),w=widthOf(b);
  let html='<div class="handle" aria-hidden="true"></div><div class="dockTitle"><div class="tabs" role="group" aria-label="Inspector tabs">'+btn('artwork','','Artwork','Artwork',!dir?'on':'')+btn('direction','','Direction','Direction',dir?'on':'')+'</div>'+btn('prop','collapseR','Collapse inspector')+'</div>';
  if(before){setHTML('inspector',group('Original','<small>Viewing the starting artwork at '+w+' px.</small>'+btn('compare','back','Show current','Return to current','solid')));return}
  if(dir)html+=group('Direction only','<small>These marks stay off the clean export.</small><div class="line">'+btn('tool-arrow','arrow','Add arrow','Arrow','border')+btn('tool-note','note','Pin a note','Note','border')+'</div>');
  if(o&&selected.length===1){
    const a=projected(o),typed=['note','text'].includes(o.kind);
    html+=group(Layers.name(o),Layers.controls(o));
    if(!o.lock&&!o.hidden&&o.role!=='source'&&!attached(o))html+='<div class="layerName"><label>Layer<input data-key="name" maxlength="100" aria-label="Layer name" value="'+esc(o.name)+'"></label></div>';
    if(!o.direction&&!o.hidden&&o.role!=='source')html+=group('Direction for '+Layers.name(o),
      '<textarea id="pinText" rows="2" aria-label="Direction for selection" placeholder="What should change here?"></textarea>'+
      btn('pin-note','note','Pin instruction to selection','Pin instruction','border'));
    if(o.direction)html+=group('Sharing','<label><input type="checkbox" data-key="privateNote" '+(o.privateNote?'checked':'')+'>Private note</label><small>Private marks stay on this editable board and out of reply images and text.</small>');
    if(o.role==='source')html+=group('Original image','<small>Select a region on the canvas to move its pixels. The original stays locked.</small>'+btn('tool-region','region','Cut a pixel region','Cut a pixel region','border'));
    else if(o.lock||attached(o))html+=group(o.lock?'Locked':'Linked to tickets',o.lock?btn('lock-'+o.id,'unlock','Unlock layer','Unlock layer','border'):btn('together','','Detach ticket details','Return to footer','border'));
    else{
      if(o.lift?.surface)html+=group('Background only',
        '<small>The flat fill and its edge move separately. Foreground controls stay in place. Shape and bounds are estimates.</small>'+
        btn('pick-restore','back','Restore original pixels','Restore original','wide'));
      else if(o.lift)html+=group(o.lift.repair?'Repair background':'Source patch',
        '<small>'+esc(o.lift.method==='manual'?'Manual selection':'Suggested '+o.lift.kind)+' · '+(o.lift.repair?'This fill is estimated. Check the original position or pick a cover color.':o.lift.scene?.mode==='source'&&!o.lift.cover?'Uses a local background sample.':o.lift.inkMask&&!o.lift.cover?'Estimated white lettering. Review the reconstructed background.':o.lift.estimated?'Estimated cover from nearby colors. Check the original area or choose a color.':'Reversible solid cover. Original pixels are retained.')+'</small>'+
        '<label><input type="color" id="patchColor" aria-label="Cover color" value="'+o.lift.fill+'">Cover color</label>'+
        (o.lift.repair?btn('patch','check','Use selected cover color','Use this cover','border'):'')+
        (o.kind==='image'?btn('pick-type','text','Replace with estimated type','Replace with type','wide'):'<small>Estimated type</small>')+btn('pick-restore','back','Restore original pixels','Restore original','wide'));
      html+=group('Transform','<div class="grid">'+['x','y','w','h','r','opacity'].map((k,i)=>field(k,['X','Y','W','H','Angle','Opacity'][i],a[k])).join('')+'</div><div class="grid">'+field('px','Pivot X',a.px)+field('py','Pivot Y',a.py)+'</div><small>'+(o.lift?'Drag the middle to move. Set the pivot above for Option-resize.':(Math.min(a.w,a.h)*cam.z<32)?'Zoom in to drag the pivot, or set it above.':'Drag the center point. Option-resize scales from it.')+'</small>');
      if(typed)html+=group(o.kind==='text'?'Typography':'Note',(o.kind==='text'?btn('edittext','text','Edit letters and words · D','Edit text','wide border')+(o.runs?'<small>Mixed type. Settings below apply to the whole layer.</small>':''):'')+'<textarea aria-label="Text content" data-key="text" rows="2">'+esc(a.text)+'</textarea>'+opts('font',a.font,fonts)+'<div class="grid">'+field('size','Size',a.size)+field('weight','Weight',a.weight)+field('tracking','Tracking',a.tracking)+field('leading','Leading',a.leading)+'</div>'+opts('align',a.align,['left','center','right'])+
        (o.kind==='text'?'<label><input type="checkbox" data-key="wrap" '+(o.wrap?'checked':'')+'>Wrap text to frame</label>':''));
      if(o.kind!=='image')html+=group('Appearance','<label><input type="color" aria-label="Fill color" data-key="fill" value="'+a.fill+'">'+esc(a.fill.toUpperCase())+'</label>'+(a.kind==='rect'?field('radius','Radius',a.radius):'')+(['arrow','ink'].includes(o.kind)?field('size','Stroke',a.size):''));
      if(o.direction){
        const missing=Changes.detached(b,o);
        html+=group('Instruction','<textarea data-key="instruction" aria-label="Instruction" placeholder="What should change?">'+esc(o.instruction||'')+'</textarea>'+
          (missing?'<small>Excluded from replies until the target is visible or you choose another target.</small>':'')+
          '<label>Target<select data-key="target">'+(missing?'<option disabled selected>Target unavailable</option>':'')+
          '<option value="">'+(o.regionKind?'Suggested '+esc(o.regionKind):'Artboard')+'</option>'+
          b.items.filter(i=>!i.direction&&i.role!=='source'&&!i.hidden).map(i=>'<option value="'+i.id+'" '+(o.target===i.id?'selected':'')+'>'+esc(Layers.name(i,b))+'</option>').join('')+'</select></label>');
      }
      if(b.mode==='Responsive')html+=group('Placement',opts('rule',a.rule,['Flow','Scale','Left','Right','Stretch','Center']));
    }
  }else if(selected.length>1){
    html+=group(selected.length+' selected','<div class="line">'+btn('copy','copy','Duplicate','Duplicate','border')+btn('trash','trash','Delete selection','Delete','border')+'</div><small>Drag or nudge to move this selection together.</small>');
  }
  if(!o&&b.capture){
    const p=b.capture;
    html+=group('Flat image','<small>'+esc(Capture.description(b))+' · '+p.pixelWidth+' × '+p.pixelHeight+' px</small>'+
      '<small>Select an object, then drag a corner to resize. S sets the scale. Adjust changes the crop. Shift-click to group. Type and backgrounds are estimates.</small>'+
      btn('tool-region','region','Cut a pixel region','Cut a pixel region','wide')+
      btn('pick-disable','eye','Toggle suggestions',Picker.disabled?'Enable suggestions':'Turn off suggestions','wide'));
  }
  if(!o){
    html+=group('Artboard','<input aria-label="Artboard name" data-board="name" value="'+esc(b.name)+'"><label>Layout<select data-board="mode"><option '+(b.mode==='Responsive'?'selected':'')+'>Responsive</option><option '+(b.mode==='Freeform'?'selected':'')+'>Freeform</option></select></label>'+
    '<label><input aria-label="Board background" type="color" data-board="bg" value="'+b.bg+'">Background</label>');
  }
  if(b.mode==='Responsive'){
    const ticket=['button','place','date'].every(role=>b.items.some(i=>i.role===role));
    html+=group('Responsive layout','<label><input type="checkbox" data-board="stack" '+(b.stack?'checked':'')+'>Stack on narrow screens</label>'+
      (ticket?'<small>First stop, date and Get tickets</small>'+btn('together',b.ticket?'check':'layers',b.ticket?'Return details to footer':'Keep together',b.ticket?'Linked to tickets':'Keep together',b.ticket?'solid':'border')+(b.ticket?field('gap','Gap',b.ticket.gap):''):''));
  }
  html+=group('Canvas','<label><input type="checkbox" id="snapping" '+(snapping?'checked':'')+'>Snap to edges and centers</label>'+btn('isolate','focus','Isolate artboard',isolated?'Exit isolation':'Isolate artboard','wide')+btn('shortcuts','more','Keyboard shortcuts','Keyboard shortcuts','wide'));
  setHTML('inspector',html);
}
function sync(){
  window.Ante?.selectionChanged?.();
  TypeEditor.reset();
  document.title='Ante Companion · '+doc.name;
  document.body.className=[light?'light':'',atlas?'atlas':'',focused?'focus':''].join(' ');
  $('tree').hidden=!leftOpen;$('inspector').hidden=!rightOpen;
  renderHeader();renderTree();renderTools();renderInspector();Docks.render();panelPosition();Picker.refresh();
  art.style.cursor=['select','inside'].includes(tool)?'default':tool==='hand'?'grab':tool==='text'?'text':tool==='direct'?'default':'crosshair';
  cam.fit?fit(cam.fit):paint();
}
function modal(title,content){
  sheet.innerHTML='<form method="dialog"><div class="line"><h2>'+esc(title)+'</h2>'+btn('close','x','Close')+'</div>'+content+'</form>';
  if(!sheet.open)sheet.showModal();
}
function download(name,blob){
  if(window.kodoTransfer?.save)return window.kodoTransfer.save(name,blob);
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000)
}
function portable(state){
  return JSON.stringify(state,(k,v)=>k==='lift'?KD.portableLift(v):k==='src'&&Object.hasOwn(RES,v)?RES[v]:v);
}
function fitsCopy(state){
  // Count the base64 payloads by length without duplicating them in memory.
  // Reserve room for subsequent review wording in every artboard.
  let bytes=0;
  const meta=JSON.stringify(state,(k,v)=>{
    if(k==='lift')return KD.portableLift(v);
    if(k!=='src'||typeof v!=='string')return v;
    bytes+=(Object.hasOwn(RES,v)?RES[v]:v).length;
    return '';
  });
  return bytes+new TextEncoder().encode(meta).length+state.doc.boards.length*300000<=copyLimit;
}
function copyFile(){
  const operation=download(doc.name+'.kodo',new Blob([portable(snapshot())],{type:'application/json'}));
  if(!operation)toast('Editable copy includes original images and private notes.');
  return operation;
}
async function output(marked){
  const b=clone(current()),w=widthOf(b),ids=Review.exportMarks(b,marked);
  await document.fonts.ready;
  await Promise.all(b.items.filter(o=>o.kind==='image'&&!o.hidden&&!o.privateNote).map(o=>picture(o.src).decode()));
  // Avoid an idle-time canvas callback that may stall past the download
  // gesture. Encode once through the same path as the reviewed reference.
  const image=Review.imagesFor(b,ids,w);
  const blob=new Blob([pngBytes(image.url)],{type:'image/png'});
  download(b.name+(marked?' - Direction':'')+'.png',blob);
}
function brief(){
  const text=Review.brief();
  if(text===null)return Review.open();
  download(current().name+' - Brief.txt',new Blob([text],{type:'text/plain'}));
}
function confirmReplace(state,verified=true){
  checkState(state);
  incoming=state;
  modal('Open '+state.doc.name+'?',(verified?'':'<small class="warning">One or more original images could not be verified by checksum.</small>')+
    '<small>This replaces the current local draft. Save an editable copy first if you need it.</small>'+btn('save','save','Download current copy','Save a copy','wide border')+btn('replace','import','Open this document','Open this document','solid'));
}
let incoming,openAttempt=0;
async function importFile(file){
  if(!file)return;
  const attempt=++openAttempt;
  try{
    if(file.type.startsWith('image/'))await Capture.still(file);
    else if(!pilot&&/\.(json|kodo)$/i.test(file.name)){
      if(file.size>copyLimit)throw Error('Choose an editable file up to 128 MB.');
      const state=checkState(JSON.parse(await file.text()));
      const verified=await Capture.verifyCopy(state);
      if(attempt===openAttempt&&!sheet.open&&!drag&&!inlineLayer)confirmReplace(state,verified);
    }
    else throw Error('Choose a PNG, JPEG or WebP image.');
  }catch(e){Capture.failure(e instanceof SyntaxError?null:e)}
}
function addBoard(b){
  edit(()=>{
    if(doc.boards.length>=60)throw Error('This document has reached the 60 artboard limit.');
    b.left=Math.max(...doc.boards.map(a=>a.left+a.width))+80;
    if(b.left>100000)throw Error('Move the artboards closer together before adding another.');
    doc.boards.push(b);
    if(b.items.length)original.boards.push(clone(b));
    activeId=b.id;selected=[];isolated=false;cam.fit='board';
  });
}
function changeWidth(w,live=false){
  widths[activeId]=clamp(Math.round(w)||current().width,320,2400);
  if(live){$('widthVal').value=widths[activeId];fit()}else{cam.fit='board';sync()}
}
function duplicate(){
  const copies=Photo.copies(editable()).map(o=>({...o,x:o.x+18,y:o.y+18}));
  if(copies.length){current().items.push(...copies);selected=copies.map(o=>o.id)}
}
function applyField(el){
  const k=el.dataset.key,attr=el.dataset.board,b=current(),o=chosen().at(-1);
  let v=el.type==='number'?Number(el.value):el.type==='checkbox'?el.checked:el.value;
  if(el.type==='number'&&(!el.value||!Number.isFinite(v))){sync();return}
  if(attr){edit(()=>{b[attr]=v;if(attr==='mode'){delete widths[b.id];cam.fit='board';if(v==='Freeform')delete b.ticket}});return}
  if(!k)return;
  if(k==='gap'){edit(()=>b.ticket.gap=v);return}
  if(!o||o.lock||attached(o))return;
  edit(()=>{
    let a=projected(o);
    if(k==='name'){const name=v.trim().slice(0,100)||o.name;if(name!==o.name){delete o.number;delete o.autoName}o.name=name;return}
    if(k==='target')delete o.regionKind;
    if(o.kind==='text'&&k==='text'){
      TypeRanges.update(o,v);
      if(o.autoName){o.name=v.replace(/\s+/g,' ').trim().slice(0,64)||'Replacement text';delete o.number}
      return;
    }
    if(o.kind==='text'&&['font','fill','weight','size'].includes(k)){
      TypeRanges.change(o,0,o.text.length,k==='size'?'scale':k,k==='size'?v/a.size:v);return;
    }
    if(o.kind==='text'&&(o.lift||o.styleSource)){
      if(k==='tracking')a.explicitTracking=true;
      if(k==='align')o.explicitAlign=true;
    }
    if(k==='px'||k==='py')a=movePivot(a,k==='px'?clamp(v,0,1):a.px,k==='py'?clamp(v,0,1):a.py);
    else if(['rule','instruction','target','text','font','fill','wrap','align','privateNote'].includes(k)){o[k]=v;return}
    else a[k]=v;
    Object.assign(o,project(b,a,true,widthOf(b)));
  });
}
function setTool(k){
  if(k==='image'){$('imageImport').click();return}
  if(['select','inside','group'].includes(k)&&Select.enabled()){
    if(Select.multi)Select.toggleMulti();
    tool=k;dir=false;sync();art.focus({preventScroll:true});return;
  }
  Select.reset();
  if(k==='arrow'||k==='note'){marks=dir=true}
  if(['text','direct','rect','ellipse'].includes(k))dir=false;
  Picker.clear();tool=k;sync();
}
function switchPanel(side){Docks.action(side)}
function notePosition(board,target,w,h){
  const width=widthOf(board),height=size(board,width).height;
  const a=bounds([projected(target)]),gap=15;
  // Prefer a nearby empty patch. The frozen screenshot itself spans the
  // whole frame, so consider only editable artwork and existing marks.
  const occupied=board.items.filter(o=>!o.hidden&&o.role!=='source')
    .map(o=>({...bounds([projected(o)]),weight:o===target?5:o.direction?3:1}));
  const choices=[[a.x+a.w+gap,a.y],[a.x,a.y+a.h+gap],[a.x,a.y-h-gap],[a.x-w-gap,a.y],
    [a.x+a.w+gap,a.y+a.h+gap],[a.x+a.w+gap,a.y-h-gap],[a.x-w-gap,a.y+a.h+gap],[a.x-w-gap,a.y-h-gap]];
  let best;
  for(const [u,v] of choices){
    const x=clamp(u,8,width-w-8),y=clamp(v,8,height-h-8);
    let cost=0;
    for(const o of occupied){
      const dx=Math.max(0,Math.min(x+w,o.x+o.w)-Math.max(x,o.x));
      const dy=Math.max(0,Math.min(y+h,o.y+o.h)-Math.max(y,o.y));
      cost+=dx*dy*o.weight;
    }
    if(!best||cost<best.cost)best={x,y,cost};
    if(!cost)break;
  }
  return best;
}
function act(id,shift=false){
  if(Refine.active&&!id.startsWith('pick-'))return;
  const b=current(),o=chosen()[0],sep=id.indexOf('-'),value=id.slice(sep+1);
  if(id==='comment'&&window.kodoOverlay)return window.kodoOverlay.toggle();
  if(id==='review'||pilot&&['export','brief','marked','clean'].includes(id))return Review.open();
  if(sheet.open&&id!=='save'&&id!=='create')sheet.close();
  if(id==='pin-note'&&o&&!o.direction){
    const text=$('pinText').value.trim();
    if(!text){$('pinText').focus();toast('Write an instruction to pin here.');return}
    if(text.length>600){toast('Keep this label under 600 characters.');return}
    edit(()=>{
      const w=Math.min(widthOf(b)-16,282),size=17;
      const h=Math.min(450,Math.max(62,Math.ceil(text.length/Math.max(8,Math.floor((w-24)/(size*.6))))*size*1.18+28));
      const {x,y}=notePosition(b,o,w,h);
      const n=object('note','Instruction',x,y,w,h,{target:o.id,text,size,direction:true,fill:'#624ee0',instruction:''});
      b.items.push(project(b,n,true,widthOf(b)));selected=[n.id];dir=marks=true;tool='select';
    });
    return;
  }
  if(id.startsWith('view-')||id.startsWith('dock-'))return Docks.action(id);
  if(id==='edittext')return focusText();
  if(id.startsWith('pick-'))return Picker.act(value);
  if(id==='tab-still')return TabStill.open();
  if(id==='patch'&&o?.lift&&!o.lock)return edit(()=>{o.lift.repair=false;o.lift.cover=true});
  if(id==='source'||pilot&&id==='open')return Capture.open();
  if(pilot&&id==='file')return modal('Quick Edit',
    btn('source','import','Preview source','Preview source','wide')+btn('export','export','Export','Export','wide')+btn('tool-image','image','Choose image','Choose an image','wide')+TabStill.control('wide')+
    btn('theme',light?'sun':'moon','Toggle appearance',light?'Graphite':'Porcelain','wide')+
    btn(atlas?'bench':'atlas',atlas?'work':'atlas','Switch workspace',atlas?'Workbench':'Atlas','wide')+
    btn('save','save','Keep an editable copy','Save editable copy','wide')+
    '<small>The .kodo file keeps original images and private notes for standalone Design. Use Review for a shareable reply.</small>'+
    btn('shortcuts','more','Keyboard shortcuts','Keyboard shortcuts','wide'));
  if(id.startsWith('board-'))return gotoBoard(value);
  if(id.startsWith('width-'))return changeWidth(+value);
  if(id.startsWith('tool-'))return setTool(value);
  if(id.startsWith('layer-')){
    Select.reset();Picker.clear();
    selectOne(value,shift);tool='select';
    if(compact.matches){leftOpen=false;rightOpen=true}
    sync();if(!compact.matches)Layers.focusRow(value);return
  }
  if(id.startsWith('lock-')||id.startsWith('hide-')){
    let item=b.items.find(i=>i.id===value),k=id.startsWith('lock-')?'lock':'hidden';
    if(item?.role==='source')return toast('The original stays locked. Cut a pixel region to edit it.');
    edit(()=>item[k]=!item[k]);
    toast(Layers.name(item)+(k==='lock'?(item.lock?' locked':' unlocked'):(item.hidden?' hidden':' visible')));return
  }
  switch(id){
    case 'file':modal('Ante Companion',TabStill.control('wide')+
      btn('new','plus','Add an artboard','Add artboard','wide')+btn('blank','rect','New document','New document','wide')+btn('open','import','Open file','Open editable file','wide')+btn('tool-image','image','Quick Edit image','Quick Edit an image','wide')+btn('save','save','Save editable copy','Save editable copy','wide')+'<hr>'+btn('sample','atlas','Reload example','Open After Hours sample','wide')+btn('focus','focus','Enter focus','Focus','wide')+btn('shortcuts','more','All shortcuts','Keyboard shortcuts','wide'));break;
    case 'shortcuts':modal('Shortcuts','<p>V &nbsp; Select · A &nbsp; Direct Selection &nbsp; · &nbsp; H &nbsp; Hand &nbsp; · &nbsp; Space &nbsp; Pan</p><p>M &nbsp; Rectangle &nbsp; · &nbsp; L &nbsp; Ellipse &nbsp; · &nbsp; T &nbsp; Type</p><p>P &nbsp; Draw &nbsp; · &nbsp; Shift A &nbsp; Arrow &nbsp; · &nbsp; N &nbsp; Note</p><p>F &nbsp; Fit &nbsp; · &nbsp; 0 &nbsp; Fit all &nbsp; · &nbsp; Shift F &nbsp; Focus</p><p>⌘ D &nbsp; Duplicate &nbsp; · &nbsp; ⌘ Z &nbsp; Undo</p><p>⌘ S &nbsp; Save copy &nbsp; · &nbsp; ⌘ O &nbsp; Open</p><p>On a flat image, use [ and ] to browse suggestions. S sets a percentage. Drag an edge or corner to resize. Shift keeps proportions. Option resizes from center. Drag empty space to select several objects. Command-click cycles through overlap. E adjusts the selection and name. Shift M then Enter starts a box. Enter applies or lifts. Escape cancels.</p><p>Double-click artboard to isolate. Enter edits selected text on the canvas. Command-Enter saves it. Escape steps back.</p><p>On the canvas, Command-Enter or Ctrl-Enter opens Review. Use left and right arrows on an attachment tab to compare views.</p><small>D selects a word. Shift-click selects a letter. Drag over type for a range. T edits type or adds text on blank space. Escape cancels. ⌘ or Ctrl + Enter applies. Option and ↑ or ↓ reorder a layer. Shift selects more, nudges by 10, scales native shapes proportionally or snaps angles. Option-drag to copy. Option-resize scales from the pivot. Control temporarily skips alignment guides.</small>');break;
    case 'new':modal('Add artboard','<label>Name<input id="newName" value="Untitled"></label><label>Width<input type="number" id="newW" value="1080"></label><label>Height<input type="number" id="newH" value="1080"></label>'+btn('create','plus','Create','Add to canvas','solid'));break;
    case 'create':{
      let next=board($('newName').value||'Untitled',+$('newW').value,+$('newH').value);
      if(next.width<120||next.width>6000||next.height<100||next.height>6000){$('newName').setCustomValidity('Use dimensions between 120 and 6000.');$('newName').reportValidity();return}
      sheet.close();addBoard(next);break}
    case 'sample':case 'blank':{
      let d=id==='sample'?KD.demo():{id:uid(),name:'Untitled',version:1,revision:0,boards:[board('Artboard 1',1080,1080)]};
      confirmReplace({doc:d,original:clone(d),activeId:d.boards[0].id});break}
    case 'replace':loadState(incoming);save();sync();break;
    case 'save':copyFile();break;
    case 'open':$('fileImport').click();break;
    case 'export':modal('Export','<small>'+esc(b.name)+' · '+widthOf(b)+' × '+size(b,widthOf(b)).height+' px · Current revision</small>'+btn('review','back','Review for draft','Review changes','wide border')+btn('clean','image','Clean PNG','Clean PNG','wide solid')+btn('marked','ink','Marked PNG','PNG with direction','wide border')+btn('brief','note','Instructions','Change brief · Text','wide')+btn('save','save','Editable file','Editable file · .kodo','wide'));break;
    case 'clean':case 'marked':output(id==='marked').catch(()=>toast('Could not render. Check the images and dimensions.'));break;
    case 'brief':brief();break;
    case 'bench':case 'atlas':{
      if(atlas===(id==='atlas'))return;
      atlas=id==='atlas';Docks.load();
      if(cam.fit&&!isolated)cam.fit=atlas?'all':'board';
      sync();break}
    case 'theme':light=!light;sync();break;
    case 'focus':focused=!focused;sync();break;
    case 'compare':before=!before;tool='select';sync();break;
    case 'tree':case 'prop':switchPanel(id);break;
    case 'isolate':isolation();break;
    case 'fit':fit();break;
    case 'all':if(isolated){isolated=false;oldCam=null;sync()}fit('all');break;
    case 'marks':marks=!marks;if(!marks){dir=false;tool='select';selected=chosen().filter(o=>!o.direction).map(o=>o.id)}sync();break;
    case 'undo':case 'redo':step(id==='redo');break;
    case 'plus':zoom(cam.z*1.2);break;
    case 'minus':zoom(cam.z/1.2);break;
    case 'direction':case 'artwork':dir=id==='direction';if(dir)marks=true;tool=dir?'ink':'select';Docks.chooseInspector(dir);sync();break;
    case 'together':edit(()=>KD.together(b,!b.ticket));break;
    case 'copy':edit(duplicate);break;
    case 'trash':edit(()=>{
      let ids=editable().map(o=>o.id);
      if(b.ticket&&ids.includes(b.ticket.button))delete b.ticket;
      b.items=b.items.filter(o=>!ids.includes(o.id));selected=[];
    });break;
    case 'up':case 'lower':if(o)Layers.move(o.id,id);break;
  }
}
document.addEventListener('click',e=>{
  let btn=e.target.closest('button[data-do]');if(btn)act(btn.dataset.do,e.shiftKey)
});
document.addEventListener('input',e=>{
  if(e.target.id==='widthSlide')changeWidth(e.target.value,true);
  const input=e.target,k=input.dataset.key;
  if(!k||!['text','font','tracking','size','fill','weight','leading'].includes(k)||before||!editable().length)return;
  const o=editable()[0],orig=o[k],runs=o.runs,n=Number(input.value);
  if(input.type==='number'&&(!Number.isFinite(n)||Math.abs(n)>4000||(n<=0&&k!=='tracking')))return;
  try{
    if(runs&&k==='text')TypeRanges.update(o,input.value);
    else if(runs&&['font','size','weight','fill'].includes(k))
      TypeRanges.change(o,0,o.text.length,k==='size'?'scale':k,k==='size'?n/projected(o).size:k==='weight'?n:input.value);
    else o[k]=input.type==='number'?(k==='size'||k==='tracking'?n*o.size/projected(o).size:n):input.value;
    paint()
  }finally{o[k]=orig;if(runs)o.runs=runs}
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.type==='file'){if(!Review.active())importFile(el.files[0]);el.value=''}
  else if(el.id==='patchColor'){
    const o=editable()[0];if(o?.lift)edit(()=>{o.lift.fill=el.value;o.lift.repair=false;o.lift.cover=true})
  }
  else if(el.id==='snapping')snapping=el.checked;
  else if(['widthSlide','widthVal'].includes(el.id))changeWidth(el.value);
  else if(el.dataset.key||el.dataset.board){
    deferSync=el.tagName==='TEXTAREA'||el.type==='text'||el.type==='number';
    try{applyField(el)}finally{deferSync=false}
  }
});
for(let type of ['dragover','drop'])window.addEventListener(type,e=>{
  e.preventDefault();if(type==='drop'&&!inlineLayer&&!Refine.active&&(!sheet.open||$('sourceView')))importFile(e.dataTransfer.files[0]);
});
document.addEventListener('paste',e=>{
  if(window.MaskEditor?.active||$('tryDrafts')?.open)return;
  let file=e.clipboardData?.files[0];if(file&&!inlineLayer&&!Refine.active&&(!sheet.open||$('sourceView'))){e.preventDefault();importFile(file)}
});
