'use strict';
// Temporary selection corrections never enter document history. The camera
// returns to its exact prior framing on Apply or Cancel.
const Refine=(()=>{
  let session=null;
  const keys=['x','y','w','h'];
  const input=k=>$('pick-'+k);
  const action=key=>$('refine').querySelector('[data-do="pick-'+key+'"]');
  function frame(){
    const a=Picker.pending;
    if(!session||!a)return;
    const w=art.clientWidth,h=art.clientHeight,b=current();
    const z=clamp(Math.min((w-56)/a.w,(h-56)/a.h),.025,8);
    cam={fit:null,z,x:w/2-(b.left+a.x+a.w/2)*z,y:h/2-(b.top+a.y+a.h/2)*z};
    paint();
  }
  function refresh(){
    if(!session||!Picker.pending)return;
    for(const k of keys)input(k).value=Picker.pending[k];
    describe();
  }
  function describe(problem=''){
    const issue=Picker.conflict(Picker.pending);
    const status=$('refineStatus');
    const other=!!(issue&&Picker.recovering);
    action('apply').disabled=!!problem||other;
    status.classList.toggle('problem',!!problem||!!issue);
    status.textContent=problem||(issue?'Overlaps “'+Layers.name(issue,current())+'”. '+
      (other?'Narrow the box to keep this second cut.':issue.lock?'Narrow the box or apply and choose Show layer to unlock it.':
        'Narrow the box or apply and choose Restore & adjust.'):
      Picker.recovering?'Showing original pixels. Apply restores “'+Layers.name(Picker.recovering,current())+'”. Cancel keeps the earlier cut.':
      'Drag edges or move the box. Use arrow keys for 1 px, Shift for 10. Enter applies and Esc cancels.');
  }
  function read(){
    const box=Object.fromEntries(keys.map(k=>[k,input(k).valueAsNumber]));
    const s=session.source;
    if(!Object.values(box).every(Number.isInteger)||box.x<0||box.y<0||box.w<3||box.h<3||
       box.x+box.w>s.w||box.y+box.h>s.h){
      describe('Use whole pixels within '+s.w+' × '+s.h+'. Minimum selection is 3 × 3 px.');
      return false;
    }
    session.update({...box,name:input('name').value.trim()});
    describe();
    const left=cam.x+(current().left+box.x)*cam.z,top=cam.y+(current().top+box.y)*cam.z;
    if(left<12||top<12||left+box.w*cam.z>art.clientWidth-12||top+box.h*cam.z>art.clientHeight-12)frame();
    else paint();
    return true;
  }
  function open(source,update,title){
    if(session||!Picker.pending)return;
    const dock=$('refine'),a=Picker.pending;
    session={source,update,start:a,cam:{...cam}};
    dock.innerHTML='<label class="refineLabel"><span class="refineTitle">'+esc(title)+' · Name for prompt</span>'+
      '<input id="pick-name" type="text" autocomplete="off" placeholder="Name this '+esc(title.toLowerCase())+'" maxlength="100"></label>'+
      '<div class="measure">'+keys.map((k,i)=>'<label>'+['X','Y','Width','Height'][i]+
        '<input type="number" id="pick-'+k+'" step="1" min="'+(i<2?0:3)+'" max="'+(i%2?source.h:source.w)+'"></label>').join('')+'</div>'+
      '<div class="refineActions">'+btn('pick-frame','fit','Fit selection in view')+btn('pick-cancel','','Cancel adjustment','Cancel')+
      btn('pick-apply','check','Apply bounds','Apply','solid')+'</div>'+
      '<div id="refineStatus" role="status"></div>';
    dock.hidden=false;
    input('name').value=a.name||'';
    dock.oninput=read;refresh();frame();input('name').focus();input('name').select();
  }
  function close(apply=false){
    if(!session||apply&&(!read()||action('apply').disabled))return;
    const result=apply?Picker.pending:session.start;
    cam=session.cam;session=null;
    const dock=$('refine');dock.hidden=true;dock.oninput=null;dock.replaceChildren();
    art.focus({preventScroll:true});
    return result;
  }
  function key(event){
    if(event.isComposing)return;
    if(event.key==='Escape'){event.preventDefault();Picker.act('cancel');return}
    if(event.key==='Enter'&&!event.target.closest('button')){event.preventDefault();Picker.act('apply');return}
    if(event.target.matches('input,button'))return;
    const step=event.shiftKey?10:1,delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[event.key];
    if(!delta)return;
    event.preventDefault();
    const a=Picker.pending,s=session.source;
    input('x').value=clamp(a.x+delta[0],0,s.w-a.w);
    input('y').value=clamp(a.y+delta[1],0,s.h-a.h);
    read();
  }
  window.addEventListener('resize',()=>{if(session&&!drag)frame()});
  return {open,refresh,close,key,frame,get active(){return !!session}};
})();

// Work on the original crop, in source pixels. Until Apply the document,
// selection, transform and camera all stay exactly as they were.
window.MaskEditor=(()=>{
  const panel=document.createElement('dialog');
  panel.id='maskEdit';panel.setAttribute('aria-label','Refine photo selection');document.body.append(panel);
  for(const event of ['keydown','paste','drop'])panel.addEventListener(event,e=>e.stopPropagation());
  const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
  function open(a){
    const b=current(),o=Picker.makeCut(a,true),k=o?.lift;
    if(!k?.photoMask){toast('Choose Pixels for a custom cut.');return}
    const s=b.capture.scale,w=k.w*s,h=k.h*s,src=picture(b.items[0].src);
    const bits=atob(k.photoMask),original=Uint8Array.from({length:w*h},(_,i)=>(bits.charCodeAt(i>>3)>>(i&7))&1);
    let data=original.slice(),mode='add',z=1,x=0,y=0,stroke,cursor={x:w/2,y:h/2};
    panel.innerHTML='<header><strong>Refine edge</strong><small>Original pixels</small></header>'+
      '<div><button data-brush="add">Add</button><button data-brush="remove">Remove</button>'+
      '<label>Size <input type="range" aria-label="Brush diameter" min="1" max="56" value="12"></label>'+
      '<button data-brush="fit">Fit</button></div>'+
      '<canvas tabindex="0" aria-label="Selection mask. Use arrows to position the brush and Space to paint."></canvas>'+
      '<small role="status">Purple is selected. Scroll to zoom. Apply, then edit to save.</small>'+
      '<div><button data-brush="reset">Reset</button><button data-brush="cancel">Cancel</button>'+
      '<button data-brush="apply">Apply</button></div>';
    const view=panel.querySelector('canvas'),size=panel.querySelector('input'),c=view.getContext('2d');
    const button=key=>panel.querySelector('[data-brush="'+key+'"]');
    const mask=canvas(w,h),mc=mask.getContext('2d'),frame=mc.createImageData(w,h);
    const fit=()=>{z=1;x=y=0;draw()};
    const local=e=>{const r=view.getBoundingClientRect();return {x:(e.clientX-r.left)*w/r.width,y:(e.clientY-r.top)*h/r.height}};
    function draw(){
      c.setTransform(z,0,0,z,x,y);c.imageSmoothingEnabled=false;
      c.drawImage(src,k.x*s,k.y*s,w,h,0,0,w,h);c.drawImage(mask,0,0);
      c.strokeStyle='white';c.lineWidth=2/z;c.beginPath();c.arc(cursor.x,cursor.y,+size.value/2,0,Math.PI*2);c.stroke();
      c.strokeStyle='#271f43';c.lineWidth=1/z;c.stroke();
    }
    function refresh(){
      for(let i=0;i<data.length;i++){
        const j=i*4;frame.data[j]=126;frame.data[j+1]=82;frame.data[j+2]=255;frame.data[j+3]=data[i]?116:0;
      }
      mc.putImageData(frame,0,0);button('apply').disabled=!data.some(Boolean);draw();
    }
    function dab(p){
      if(+size.value===1)p={x:clamp(Math.floor(p.x),0,w-1)+.5,y:clamp(Math.floor(p.y),0,h-1)+.5};
      const r=+size.value/2;
      for(let v=Math.max(0,Math.floor(p.y-r));v<=Math.min(h-1,Math.ceil(p.y+r));v++)
        for(let u=Math.max(0,Math.floor(p.x-r));u<=Math.min(w-1,Math.ceil(p.x+r));u++)
          if((u+.5-p.x)**2+(v+.5-p.y)**2<=r*r)data[v*w+u]=+(mode==='add');
    }
    function paintTo(p){
      const last=stroke||p,steps=Math.max(1,Math.ceil(Math.hypot(p.x-last.x,p.y-last.y)/Math.max(1,size.value/4)));
      for(let i=1;i<=steps;i++)dab({x:last.x+(p.x-last.x)*i/steps,y:last.y+(p.y-last.y)*i/steps});
      stroke=cursor=p;refresh();
    }
    const sourcePoint=e=>{const pt=local(e);return {x:(pt.x-x)/z,y:(pt.y-y)/z}};
    view.width=w;view.height=h;
    const display=Math.min((Math.min(520,innerWidth*.94)-36)/w,innerHeight*.48/h,6);
    view.style.width=Math.round(w*display)+'px';view.style.height=Math.round(h*display)+'px';
    view.onwheel=e=>{
      e.preventDefault();e.stopPropagation();
      const p=sourcePoint(e),pt=local(e);z=clamp(z*Math.exp(-e.deltaY*.003),1,15);
      x=clamp(pt.x-p.x*z,w*(1-z),0);y=clamp(pt.y-p.y*z,h*(1-z),0);cursor=p;draw();
    };
    view.onpointerdown=e=>{view.setPointerCapture(e.pointerId);stroke=null;paintTo(sourcePoint(e))};
    view.onpointermove=e=>{cursor=sourcePoint(e);if(stroke)paintTo(cursor);else draw()};
    view.onlostpointercapture=view.onpointerup=view.onpointercancel=()=>stroke=null;
    view.onkeydown=e=>{
      const shift={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(!shift&&e.key!==' ')return;
      e.preventDefault();e.stopPropagation();
      if(shift){cursor.x=clamp(cursor.x+shift[0],0,w-1);cursor.y=clamp(cursor.y+shift[1],0,h-1);draw()}
      else{dab(cursor);refresh()}
    };
    size.oninput=draw;
    function set(next){
      mode=next;for(const t of ['add','remove'])button(t).setAttribute('aria-pressed',String(mode===t));
    }
    for(const t of ['add','remove'])button(t).onclick=()=>set(t);
    button('reset').onclick=()=>{data=original.slice();refresh()};
    button('fit').onclick=fit;button('cancel').onclick=()=>panel.close();
    button('apply').onclick=()=>{
      if(current()!==b||!data.some(Boolean))return;
      const updated=Photo.corrected(a,k,Photo.encode(data));
      const fixed=Picker.conflict(updated)?null:Picker.makeCut(updated,true);
      if(!fixed){panel.querySelector('[role=status]').textContent='Keep this mark within the parent. Remove excess or Reset.';return}
      panel.close();Select.assign([updated]);
    };
    panel.onclose=()=>{panel.replaceChildren();art.focus({preventScroll:true});InPlace.update()};
    set('add');panel.showModal();refresh();button('add').focus();
  }
  return {open,get active(){return panel.open}};
})();
