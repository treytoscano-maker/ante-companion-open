'use strict';
const {clamp,clone,round,uid,rotate,pivot,point,bounds,movePivot,resize,size,project,snap,object,board,validate}=KD;
const fonts=['Hanken','Spline Mono','Fraunces','Instrument Sans','Arial','Georgia'];
// The native web view may restrict installed faces. Require consistent metrics
// over two fallback stacks so unavailable names do not masquerade as matches.
const localFaces=(()=>{
  const names=window.kodoFamilies||['Avenir Next','Avenir Next Condensed','Arial Narrow','Baskerville','Courier New','DIN Condensed','Futura','Helvetica Neue','Impact','Palatino','Times New Roman','Trebuchet MS','Verdana'];
  const test=document.createElement('canvas').getContext('2d');
  function measure(face){
    test.font='41px '+face;
    return test.measureText('Wiim Q0&z abc 824').width;
  }
  const found=names.filter(name=>/^[A-Za-z][A-Za-z0-9 -]{0,55}$/.test(name)&&!fonts.includes(name)&&
    measure('"'+name+'", monospace')===measure('"'+name+'", serif'));
  fonts.push(...new Set(found));
  return found;
})();
const images=new Map();
let artworkFrame=0;
// A group can decode hundreds of small PNGs at once. Paint the latest
// document at most once per frame for the entire batch of ready images.
function imageReady(){
  if(artworkFrame)return;
  artworkFrame=requestAnimationFrame(()=>{
    artworkFrame=0;
    paint();thumbs();
  });
}
function picture(src){
  if(!images.has(src)){
    let img=new Image();
    img.onload=()=>{if(images.get(src)===img)imageReady()};
    img.src=RES[src]||src;
    images.set(src,img);
  }
  return images.get(src);
}
function poly(c,pts,close=false){
  c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
  if(close)c.closePath();
}
function stroke(c,pts,color,width=1){
  poly(c,pts);c.strokeStyle=color;c.lineWidth=width;c.stroke();
}
function fontFor(c,o,run={}){
  const font=run.font||o.font;
  c.font=(run.weight||o.weight)+' '+(o.size*(run.scale||1))+'px "'+(fonts.includes(font)?font:'Hanken')+'"';
  c.textBaseline='middle';c.textAlign='left';
  if('letterSpacing' in c)c.letterSpacing=o.tracking+'px';
}
// Use this same layout for the pointer, text caret and both PNGs. Shape
// each complete style run so that kerning within a word is left intact.
function layoutType(c,o){
  const pinned=o.fitType&&o.typeLayout&&!o.wrap&&!o.text.includes('\n');
  fontFor(c,o);
  const base=c.measureText('Hg').alphabeticBaseline||0,lines=[];
  function measure(from,to){
    let width=0;
    const spans=TypeRanges.spans(o,from,to);
    for(const r of spans){
      fontFor(c,o,r);r.x=width;
      if(pinned)c.textBaseline='alphabetic';
      const m=c.measureText(o.text.slice(r.from,r.to));
      r.dy=pinned?0:(m.alphabeticBaseline||0)-base;r.w=m.width;width+=r.w;
      if(o.fitType)r.metrics=m;
    }
    return {from,to,width,spans};
  }
  function line(from,to){
    const a=measure(from,to),w=Math.min(o.w,a.width);
    a.factor=a.width>0?w/a.width:1;
    a.x=(o.w-w)*(o.align==='right'?1:o.align==='center'?.5:0);
    a.h=o.size*o.leading;a.y=(lines.length+.5)*a.h;
    lines.push(a);
  }
  function fitInk(a,index){
    a.h=Math.min(a.h,o.h/lines.length);
    a.y=(index+.5)*a.h;
    if(a.spans.length){
      // A new font can overhang even when its advance fits. Center the
      // painted ink and scale down before clipping the safety frame.
      const left=Math.min(0,...a.spans.map(r=>r.x-r.metrics.actualBoundingBoxLeft));
      const right=Math.max(a.width,...a.spans.map(r=>r.x+r.metrics.actualBoundingBoxRight));
      const top=Math.min(...a.spans.map(r=>r.dy-r.metrics.actualBoundingBoxAscent));
      const bottom=Math.max(...a.spans.map(r=>r.dy+r.metrics.actualBoundingBoxDescent));
      const cap=Math.min(o.h,a.h);
      const pad=Math.min(.85,o.w*.04,cap*.06);
      if(pinned){
        // Keep the original baseline when possible. Use any remaining margin
        // for descenders before reducing the size of the whole word.
        a.pinned=true;
        const first=Math.min(...a.spans.map(r=>r.x-r.metrics.actualBoundingBoxLeft));
        const last=Math.max(...a.spans.map(r=>r.x+r.metrics.actualBoundingBoxRight));
        a.inkWidth=Math.max(1,last-first);
        const inset=o.align==='left'?clamp((o.typeLayout.inset||0)*o.h,pad,o.w*.45):pad;
        a.factor=a.vertical=Math.min(1,(o.w-pad-inset)/a.inkWidth,(o.h-2*pad)/Math.max(1,bottom-top));
        a.baseline=clamp(o.typeLayout.baseline*o.h,pad-top*a.factor,o.h-pad-bottom*a.factor);
        a.x=inset+(o.w-pad-inset-a.inkWidth*a.factor)*(o.align==='right'?1:o.align==='center'?.5:0)-first*a.factor;
        for(const r of a.spans)r.dy=(a.baseline-a.y)/a.factor;
        return;
      }
      a.vertical=Math.min(1,(cap-2*pad)/Math.max(1,bottom-top));
      a.vertical=a.factor=Math.min(a.vertical,(o.w-2*pad)/Math.max(1,right-left));
      a.x=pad+(o.w-2*pad-(right-left)*a.factor)*(o.align==='right'?1:o.align==='center'?.5:0)-left*a.factor;
      for(const r of a.spans)r.dy-=(top+bottom)/2;
    }
  }
  let from=0;
  for(const para of o.text.split('\n')){
    const end=from+para.length;
    if(o.wrap&&measure(from,end).width>o.w){
      let word=from;
      for(const part of para.split(' ')){
        if(word>from&&measure(from,word+part.length).width>o.w){
          line(from,word-1);from=word;
        }
        word+=part.length+1;
      }
    }
    line(from,end);from=end+1;
  }
  if(o.fitType)lines.forEach(fitInk);
  return lines;
}
function type(c,o){
  for(const a of layoutType(c,o)){
    // Keep the original single-run canvas rasterizer for existing documents.
    if(!o.runs&&!o.fitType){
      fontFor(c,o);c.textAlign=o.align;
      c.fillText(o.text.slice(a.from,a.to),o.align==='right'?o.w:o.align==='center'?o.w/2:0,a.y+(a.spans[0]?.dy||0),o.w);
      continue;
    }
    c.save();
    if(o.fitType){c.beginPath();c.rect(0,0,o.w,o.h);c.clip()}
    c.translate(a.x,a.y);c.scale(a.factor,a.vertical||1);
    for(const r of a.spans){
      fontFor(c,o,r);c.fillStyle=r.fill||o.fill;
      if(a.pinned)c.textBaseline='alphabetic';
      c.fillText(o.text.slice(r.from,r.to),r.x,r.dy);
    }
    c.restore();
  }
}
function draw(c,o,bitmap){
  const p=pivot(o),w=o.w,h=o.h;
  c.save();c.translate(p.x,p.y);c.rotate(o.r*Math.PI/180);c.translate(-o.px*w,-o.py*h);
  c.globalAlpha*=o.opacity;c.fillStyle=o.fill;
  if(o.kind==='image'){
    let img=bitmap||picture(o.src);
    if(o.design)img=Appearance.render(img,o.design);
    const fitted=o.fixedLabel&&AnteButtonFit.render(img,o);
    if(fitted)img=fitted;
    const imageW=img.naturalWidth??img.width,imageH=img.naturalHeight??img.height;
    if(imageW){
      c.save();c.beginPath();c.rect(0,0,w,h);c.clip();
      let z=Math.max(w/imageW,h/imageH);
      // A freely stretched cutout must keep both edges. Ordinary photos
      // placed in existing authored frames keep their cover behavior.
      let iw=o.lift||o.stretch?w:imageW*z,ih=o.lift||o.stretch?h:imageH*z;
      if(o.fixedLabel&&!fitted){
        // Keep the authored scale during a rejected style preview. Never
        // use a stretched approximation for the committed image.
        const k=(o.labelZoom||1)/o.fixedLabel;
        iw=imageW*k;ih=imageH*k;
      }
      if(o.id==='item-0-0')c.globalCompositeOperation='lighten';
      c.drawImage(img,(w-iw)/2,(h-ih)/2,iw,ih);
      c.restore();
    }
  }else if(o.kind==='text')type(c,o);
  else if(o.kind==='arrow'||o.kind==='ink'){
    let pts=o.points.map(([x,y])=>[x*w,y*h]);
    c.lineCap=c.lineJoin='round';
    if(o.kind==='ink'&&pts.length>=3){
      c.beginPath();c.moveTo(pts[0][0],pts[0][1]);
      for(let i=1;i<pts.length-1;i++){
        const mx=(pts[i][0]+pts[i+1][0])/2,my=(pts[i][1]+pts[i+1][1])/2;
        c.quadraticCurveTo(pts[i][0],pts[i][1],mx,my);
      }
      const last=pts.at(-1);c.lineTo(last[0],last[1]);
      c.strokeStyle=o.fill;c.lineWidth=o.size;c.stroke();
    }else stroke(c,pts,o.fill,o.size);
    if(o.kind==='arrow'){
      let [x,y]=pts.at(-1),[a,b]=pts[0],r=Math.atan2(y-b,x-a),l=Math.max(14,o.size*4);
      stroke(c,[[x-l*Math.cos(r-.48),y-l*Math.sin(r-.48)],[x,y],[x-l*Math.cos(r+.48),y-l*Math.sin(r+.48)]],o.fill,o.size);
    }
  }else if(o.kind==='note'){
    c.beginPath();c.roundRect(0,0,w,h,10);c.fill();
    c.fillStyle='#fff';c.translate(12,10);
    type(c,{...o,w:w-24,weight:630,wrap:true,leading:1.18});
  }else if(o.kind==='heart'){
    for(let j=0;j<6;j++){
      const k=1-j*.148;
      c.beginPath();
      for(let i=0;i<=120;i++){
        let t=i*Math.PI/60;
        const x=w*(.5+.49*k*Math.pow(Math.sin(t),3));
        const y=h*(.47-k*(13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t))/33);
        if(!i)c.moveTo(x,y);else c.lineTo(x,y);
      }
      c.closePath();c.strokeStyle=o.fill;c.lineWidth=Math.max(1,w*.043);c.stroke();
    }
  }else{
    c.beginPath();
    if(o.kind==='ellipse')c.ellipse(w/2,h/2,w/2,h/2,0,0,Math.PI*2);
    else if(o.kind==='star'){
      for(let j=0;j<24;j++){
        let a=j*Math.PI/12,r=j%2?.205:.5;
        c.lineTo(w*(.5+r*Math.sin(a)),h*(.5+r*Math.cos(a)));
      }
    }else c.roundRect(0,0,w,h,Math.max(0,o.radius));
    c.fill();
  }
  c.restore();
}
function renderBoard(c,b,width,marks=false){
  const h=size(b,width).height;
  c.save();c.beginPath();c.rect(0,0,width,h);c.clip();
  c.fillStyle=b.bg;c.fillRect(0,0,width,h);
  const lastBackground=b.capture&&b.items.findLast(v=>v.lift?.surface&&!v.hidden);
  for(const direction of marks?[false,true]:[false]){
    for(let item of b.items){
      if(!!item.direction===direction&&!item.hidden){
        if(item.lift?.scene&&Scene.stationary(b,item))continue;
        const frame=project(b,item,false,width);
        const bitmap=item.role==='source'?Picker.composite(b,item):Photo.prepared(b,item);
        if(item.lift?.scene)Scene.drawLayer(c,b,item,frame,width,bitmap);
        else draw(c,frame,bitmap);
        if(item.lift?.surface){
          const source=b.items[0];
          Surfaces.foreground(c,frame,{...project(b,source,false,width),sourceWidth:source.w,sourceHeight:source.h},
            Picker.foreground(source),item===lastBackground);
        }
      }
    }
  }
  c.restore();
}
function visibleBoard(b){
  return b===current()||atlas||cam.fit!=='board';
}
function spills(b,o){
  // A source may be authored with bleed (the original glass heart).
  // Reveal that bleed only after the user changes its frame or copies it.
  const start=original.boards.find(a=>a.id===b.id)?.items.find(a=>a.id===o.id);
  if(start&&['x','y','w','h','r','px','py'].every(k=>o[k]===start[k]))return false;
  const a=bounds([project(b,o,false,widthOf(b))]);
  return a.x<0||a.y<0||a.x+a.w>widthOf(b)||a.y+a.h>size(b,widthOf(b)).height;
}
function pasteboard(c,boards,width,height,z){
  // Draw a separate pass beneath board surfaces. The clipping path excludes
  // every visible artboard, including adjacent and overlapping artboards.
  if(before)return;
  c.save();
  for(const b of boards){
    const w=widthOf(b);
    c.beginPath();c.rect(0,0,width,height);
    c.rect(cam.x+b.left*z,cam.y+b.top*z,w*z,size(b,w).height*z);c.clip('evenodd');
  }
  for(const b of boards){
    if(isolated&&b!==current())continue;
    c.save();c.translate(cam.x+b.left*z,cam.y+b.top*z);c.scale(z,z);
    for(const plane of marks?[false,true]:[false]){
      for(const o of b.items){
        if(o===inlineLayer||o.hidden||!!o.direction!==plane||!spills(b,o))continue;
        draw(c,project(b,o,false,widthOf(b)));
      }
    }
    c.restore();
  }
  c.restore();
}
function hit(o,x,y,pad=0){
  const p=pivot(o),v=rotate(x-p.x,y-p.y,-o.r);
  return v.x>=-o.px*o.w-pad&&v.y>=-o.py*o.h-pad&&v.x<=(1-o.px)*o.w+pad&&v.y<=(1-o.py)*o.h+pad;
}
const knobs=[[0,0],[.5,0],[1,0],[1,.5],[1,1],[.5,1],[0,1],[0,.5]];
function handles(o){
  const r=point(o,.5,0),v=rotate(0,-27/cam.z,o.r);
  return [...knobs.map(([u,t])=>({...point(o,u,t),kind:'resize',u,t})),{x:r.x+v.x,y:r.y+v.y,kind:'turn'}, {...pivot(o),kind:'pivot'}];
}
function cutHandles(o,group=false){
  // Keep the body of even a tiny icon or a line of text available to drag.
  // Small grips move outward, staying within reach of the actual corners.
  const padX=Math.max(0,17/cam.z-o.w)/2,padY=Math.max(0,17/cam.z-o.h)/2;
  const disk=(o.surface||o.lift?.surface)?.shape==='circle';
  // The long side of a compact group can still fit a midpoint
  // between the two corners. Never crowd a short edge or a single icon.
  return knobs.filter(([u,v])=>u!==.5&&v!==.5||!disk&&
    (group||u===.5&&(o.kind==='button'||o.lift?.kind==='button')&&o.h*cam.z>=18?
      u===.5?o.w:o.h:Math.min(o.w,o.h))*cam.z>=32)
    .map(([u,t])=>({...point(o,u+(2*u-1)*padX/o.w,t+(2*t-1)*padY/o.h),kind:'resize',u,t}));
}
function nearGrip(pts,p,o,touch=false){
  const d=a=>Math.hypot(a.x-p.x,a.y-p.y)*cam.z;
  const nearest=pts.slice().sort((a,b)=>d(a)-d(b))[0];
  if(!nearest||d(nearest)>(touch?14:8))return;
  if(nearest.kind==='resize'&&Math.min(o.w,o.h)*cam.z<32&&
    d(point(o,.5,.5))<(touch?9:5))return;
  return nearest;
}
function interactiveHandles(o){
  const pts=handles(o);
  // Leave the center draggable at low zoom. Pivot fields remain available.
  if(o.lift)return [...cutHandles(o),pts[8]];
  if(Math.min(o.w,o.h)*cam.z>=32)return pts;
  if(Math.max(o.w,o.h)*cam.z<27)return [pts[8]];
  return [pts[0],pts[2],pts[4],pts[6],pts[8]];
}
function selection(c,o,z,color,interactive){
  const pts=handles(o),xy=p=>[p.x,p.y];
  c.save();c.lineWidth=1.35/z;c.strokeStyle=color;
  poly(c,pts.slice(0,8).map(xy),true);c.stroke();
  if(interactive){
    stroke(c,[xy(pts[1]),xy(pts[8])],color,1.4/z);
    interactiveHandles(o).forEach(p=>{
      c.beginPath();let d=7/z;
      if(p.kind==='resize')c.rect(p.x-d/2,p.y-d/2,d,d);
      else c.arc(p.x,p.y,5.2/z,0,Math.PI*2);
      c.fillStyle='#fff';c.fill();c.stroke();
      if(p.kind==='pivot'){
        c.fillStyle=color;c.beginPath();c.arc(p.x,p.y,2.2/z,0,Math.PI*2);c.fill();
      }
    });
  }
  c.restore();
}
function thumbs(){
  if(window.InPlace?.active())return;
  document.querySelectorAll('canvas[data-thumb]').forEach(el=>{
    let b=doc.boards.find(b=>b.id===el.dataset.thumb);
    if(!b)return;
    let c=el.getContext('2d'),z=Math.min(el.width/b.width,el.height/b.height);
    c.setTransform(z,0,0,z,(el.width-z*b.width)/2,(el.height-z*b.height)/2);
    renderBoard(c,b,b.width);
  });
}
function paint(){
  window.InPlace?.align();window.InPlace?.update();
  let c=art.getContext('2d'),d=window.devicePixelRatio||1,z=cam.z;
  const w=art.clientWidth,h=art.clientHeight;
  if(art.width!==Math.round(w*d)||art.height!==Math.round(h*d)){
    art.width=Math.round(w*d);art.height=Math.round(h*d);
  }
  c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);
  art.style.backgroundPosition=(cam.x%20)+'px '+(cam.y%20)+'px';
  const visible=window.InPlace?.active()?[current()]:doc.boards.filter(visibleBoard);
  if(!Refine.active&&!window.InPlace?.active())pasteboard(c,visible,w,h,z);
  for(let b of visible){
    const active=b===current();
    let x=cam.x+b.left*z,y=cam.y+b.top*z;
    let shown=active&&before?original.boards.find(v=>v.id===b.id)||b:b;
    // Boundaries are measured on the locked source. Keep artwork, arrows
    // and earlier cutouts from concealing the pixels being selected.
    if(active&&inlineLayer)shown=TypeEditor.preview(b);
    if(active&&!before&&window.Appearance?.active)shown=Appearance.preview(shown);
    const trial=active&&!before&&window.InPlace?.trialBoard(b);
    if(trial){
      shown=trial;
      // The in-place dialog is modal. Keep its temporary framing out of exports.
      const view=InPlace.trialView(x,y,z,w,h);
      if(view.x!==x||view.y!==y||view.z!==z){
        c.fillStyle=light?'#f1f1f4':'#18191b';c.fillRect(0,0,w,h);
        ({x,y,z}=view);
      }
    }
    if(Refine.active){
      if(!active)continue;
      shown={...b,items:b.items.filter(item=>item.role==='source')};
    }
    let width=widthOf(b),height=size(shown,width).height;
    if(!(active&&selected.length)&&(x>w||y>h+40||x+width*z<0||y+height*z<0))continue;
    c.save();c.translate(x,y);
    if(isolated&&!active)c.globalAlpha=.15;
    c.fillStyle=light?'#27272c':'#f4f4f6';c.font='670 13px Hanken';
    const available=Math.min(width*z,w-x)-4;
    let label=b.name;
    if(available<55)label='';
    else if(c.measureText(label).width>available){
      while(label.length&&c.measureText(label+'…').width>available)label=label.slice(0,-1);
      label+='…';
    }
    if(label)c.fillText(label,0,-13);
    let title=c.measureText(b.name).width;
    c.fillStyle=light?'#575962':'#acadb5';c.font='450 10.5px "Spline Mono"';
    if(available>=title+130)c.fillText((before&&active?'ORIGINAL  ·  ':'')+width+' × '+height,title+13,-13);
    c.scale(z,z);renderBoard(c,shown,width,marks&&!before);
    if(active&&inlineLayer)TypeEditor.overlay(c,z);
    if(active&&!before&&!inlineLayer&&!trial){
      Picker.overlay(c,z);TypeEditor.highlight(c,z);
      if(Select.enabled())Select.draw(c,z);
      else if(box()&&!(drag?.kind==='draw'&&drag.o?.kind==='ink')&&tool!=='ink')selection(c,box(),z,'#8c9fff',false);
      for(let g of guides){
        stroke(c,g.key==='x'?[[g.value,0],[g.value,height]]:[[0,g.value],[width,g.value]],'#f485cb',1/z);
      }
    }
    c.restore();
  }
  const edge=$('edge'),b=current(),ex=cam.x+(b.left+widthOf(b))*cam.z+3;
  const ey=cam.y+(b.top+size(b,widthOf(b)).height/2)*cam.z-24;
  const show=b.mode==='Responsive'&&ex>10&&ex+16<w&&ey>60&&ey+48<h-60&&!before&&cam.fit!=='all'&&!focused;
  Object.assign(edge.style,{display:show?'flex':'none',left:ex+'px',top:ey+'px'});
  drawMap();
  const zoom=document.querySelector('#scale');
  if(zoom)zoom.textContent=Math.round(z*100)+'%';
}
let mapTransform;
function drawMap(){
  const map=$('map');map.hidden=!atlas||focused||isolated;
  if(map.hidden)return;
  const c=map.getContext('2d');
  let areas=doc.boards.map(b=>({x:b.left,y:b.top,w:widthOf(b),h:size(b,widthOf(b)).height,active:b===current()}));
  const ext=bounds(areas.map(a=>({...a,r:0,px:.5,py:.5})));
  const z=Math.min(242/ext.w,132/ext.h),x=(276-ext.w*z)/2-ext.x*z,y=(172-ext.h*z)/2-ext.y*z;
  mapTransform={z,x,y};
  c.clearRect(0,0,276,172);
  for(let a of areas){
    c.fillStyle=a.active?'#8c9fff88':light?'#25263233':'#ffffff33';
    c.fillRect(a.x*z+x,a.y*z+y,a.w*z,a.h*z);
  }
  c.strokeStyle=light?'#24252a':'#ffffff';c.lineWidth=2;
  c.strokeRect(x-cam.x*z/cam.z,y-cam.y*z/cam.z,art.clientWidth*z/cam.z,art.clientHeight*z/cam.z);
}
