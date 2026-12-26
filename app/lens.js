'use strict';
// In-place zoom changes the camera only. Artwork and exports stay in source coordinates.
const Lens=(()=>{
  let armed=false, box=null, factor=1, base=1;
  const live=()=>window.InPlace?.active();
  const rect=document.createElement('div');
  rect.id='lensRect';rect.hidden=true;art.parentElement.append(rect);
  function reset(){
    if(armed)$('toast').classList.remove('show');
    if(box&&art.hasPointerCapture(box.id))art.releasePointerCapture(box.id);
    box=null;rect.hidden=true;armed=false;factor=1;art.removeAttribute('data-lens');
  }
  function align(b){
    const w=art.clientWidth,h=art.clientHeight;
    if(!w||!h)return;
    base=Math.min(w/b.width,h/b.height);
    cam.z=base*factor;
    cam.fit=factor===1?'board':null;
    function offset(pos,start,span,view){
      const limit=view-span*cam.z;
      // A tall capture still has horizontal room when zoomed. Keep the
      // pointer over its target on that axis, and only recenter at Fit.
      const origin=factor===1?limit/2:clamp(pos+start*cam.z,Math.min(0,limit),Math.max(0,limit));
      return origin-start*cam.z;
    }
    cam.x=offset(cam.x,b.left,b.width,w);cam.y=offset(cam.y,b.top,b.height,h);
  }
  function focus(next,x=art.clientWidth/2,y=art.clientHeight/2,center=false){
    const ox=(x-cam.x)/cam.z,oy=(y-cam.y)/cam.z;
    reset();factor=clamp(next,1,16);
    cam.x=(center?art.clientWidth/2:x)-ox*base*factor;
    cam.y=(center?art.clientHeight/2:y)-oy*base*factor;
    paint();
  }
  function activate(){
    if(armed||factor>1)return focus(1);
    const members=Select.members();
    if(members.length){
      const r=bounds(members.map(a=>a.id?projected(a):{...a,r:0,px:.5,py:.5})),b=current();
      const ratio=.78*Math.min(art.clientWidth/r.w,art.clientHeight/r.h)/cam.z;
      return focus(Math.max(2,ratio),cam.x+(b.left+r.x+r.w/2)*cam.z,cam.y+(b.top+r.y+r.h/2)*cam.z,true);
    }
    armed=true;art.setAttribute('data-lens','');paint();
    toast('Click a detail or drag around an area.');
  }
  const stop=e=>{e.stopImmediatePropagation();e.preventDefault()};
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']){
    art.addEventListener(type,e=>{
      if(!live()||!armed||box&&box.id!==e.pointerId)return;
      if(type==='pointerdown'&&e.button===0){
        art.focus({preventScroll:true});art.setPointerCapture(e.pointerId);
        box={x:e.clientX,y:e.clientY,id:e.pointerId};
      }
      stop(e);
      if(!box||type==='pointerdown')return;
      if(type==='pointercancel'||type==='lostpointercapture'){reset();paint();return}
      const w=Math.abs(e.clientX-box.x),h=Math.abs(e.clientY-box.y);
      const x=Math.min(box.x,e.clientX),y=Math.min(box.y,e.clientY);
      rect.hidden=false;Object.assign(rect.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
      if(type==='pointerup'){
        const f=w<5||h<5?Math.max(2,1/base):Math.min(art.clientWidth/w,art.clientHeight/h);
        focus(f,x+w/2,y+h/2,true);
      }
    },true);
  }
  function key(e,k){
    if(box&&k!=='escape'){stop(e);return true}
    if(k==='z'&&!e.metaKey&&!e.ctrlKey&&!e.altKey){if(!e.repeat)activate()}
    else if(k==='0'||k==='f'||k==='escape'&&(factor>1||armed))focus(1);
    else if(k==='1')focus(1/base);
    else if(['+','=','-'].includes(k))focus(factor*(k==='-'?1/1.4:1.4));
    else if(k===' '&&factor>1)return false;
    else {if(armed&&!e.metaKey&&!e.ctrlKey){reset();paint()}return false}
    stop(e);return true;
  }
  art.addEventListener('wheel',e=>{
    if(!live())return;
    stop(e);if(InPlace.busy()||box)return;
    if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){
      if(factor>1){cam.x-=e.shiftKey&&e.deltaY?e.deltaY:e.deltaX;paint()}
      return;
    }
    const unit=e.deltaMode===1?28:e.deltaMode===2?art.clientHeight:1;
    const speed=e.ctrlKey||e.metaKey||e.altKey ? .01 : .003;
    const next=factor*Math.exp(clamp(-e.deltaY*unit*speed,-.55,.55));
    if(next!==factor)focus(next<1.001?1:next,e.clientX,e.clientY);
  },{capture:true,passive:false});
  let gesture;
  for(const type of ['gesturestart','gesturechange','gestureend'])art.addEventListener(type,e=>{
    if(!live())return;
    stop(e);
    if(InPlace.busy()||box)return;
    if(type==='gesturestart')gesture=factor;
    if(gesture&&type==='gesturechange')focus(gesture*e.scale,e.clientX,e.clientY);
    if(type==='gestureend')gesture=null;
  },{passive:false});
  return {align,reset,activate,key,get armed(){return armed},get factor(){return factor},get drawing(){return !!box}};
})();
