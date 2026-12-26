'use strict';
// Fit a self-contained rounded frame from a pair of registered crops.
// The reference is only an observation. It must not become a moved layer.
const AnteCapsule=(()=>{
  const {read,put,make,rect}=Backdrop;
  const color=(tone,alpha)=>'rgba('+tone.join(',')+','+(alpha/100)+')';
  function blank(w,h,spec,out=make(w,h),clearance=Infinity){
    const ctx=out.getContext('2d'),r=spec.weight/2;
    ctx.beginPath();ctx.roundRect(r,r,w-2*r,h-2*r,Math.min(w/2,h/2,clearance)-r);
    if(spec.fill){ctx.fillStyle=color(spec.tone,spec.fill);ctx.fill()}
    if(spec.weight&&spec.stroke){
      ctx.lineWidth=spec.weight;ctx.strokeStyle=color(spec.tone,spec.stroke);ctx.stroke();
    }
    return out;
  }
  const median=list=>list.sort((a,b)=>a-b)[list.length>>1];
  const delta=(a,b,j)=>Math.max(Math.abs(a[j]-b[j]),Math.abs(a[j+1]-b[j+1]),Math.abs(a[j+2]-b[j+2]));
  function opacity(d,ground,j,rgb){
    let dot=0,norm=0;
    for(let k=0;k<3;k++){
      const span=rgb[k]-ground[j+k];
      dot+=(d[j+k]-ground[j+k])*span;norm+=span*span;
    }
    return norm<900?NaN:dot/norm;
  }
  // Unoccluded central sections of the top and bottom give separate
  // observations of body and border. Reject a tint or gradient we cannot
  // explain below. A solid fill may have any repeated RGB pigment.
  function profiles(d,base,w,h,s){
    const pigments=new Map(),lines=[],depth=Math.min(Math.floor(.16*h),6*s);
    for(let row=0;row<depth;row++){
      const ids=[];
      for(let x=Math.ceil(h/2);x<w-h/2;x++)for(const y of [row,h-1-row]){
        const i=4*(y*w+x);ids.push(i);
        if(row===depth-1){
          const rgb=d[i]*65536+d[i+1]*256+d[i+2];
          pigments.set(rgb,(pigments.get(rgb)||0)+1);
        }
      }
      lines.push(ids);
    }
    const [tone,n]=[...pigments].sort((a,b)=>b[1]-a[1])[0];
    const options=[];
    if(n>lines.at(-1).length*.94){
      const hue=[tone>>16,(tone>>8)&255,tone&255];
      for(const weight of new Set([0,s,1,2*s]))options.push({weight,tone:hue,fill:100,stroke:weight?100:0});
    }
    for(const tone of [[255,255,255],[0,0,0]]){
      const a=lines.map(ids=>median(ids.map(j=>opacity(d,base,j,tone)).filter(Number.isFinite)));
      if(a.some(t=>!Number.isFinite(t)||t<-.02||t>1.02))continue;
      const fill=Math.max(0,Math.round(a.at(-1)*100));
      if(fill>94)continue;
      let weight=0;
      while(weight<a.length&&a[weight]>a.at(-1)+.07)weight++;
      if(weight===a.length||weight>4*s||!weight&&fill<9)continue;
      // A one-pixel centered stroke covers half of the filled path.
      const under=weight===1?fill/200:0;
      const stroke=weight?Math.min(100,Math.round(100*(a[0]-under)/(1-under))):0;
      options.push({weight,tone,fill,stroke});
    }
    return options;
  }
  function difference(img,a,s,plate){
    const W=img.naturalWidth,H=img.naturalHeight;
    if(plate.width!==W||plate.height!==H||![1,2].includes(s))return;
    const box=rect(a,s),edge=8*s,X=box.x-edge,Y=box.y-edge,w=box.w+edge*2,h=box.h+edge*2;
    if(![X,Y,w,h].every(Number.isInteger)||X<0||Y<0||X+w>W||Y+h>H||
       box.h<18*s||box.h>120*s||box.w<1.9*box.h||box.w>540*s||w*h>300000)return;
    const d=read(img,X,Y,w,h).data,ref=plate.getContext('2d').getImageData(X,Y,w,h).data;
    let l=w,r=0,t=h,b=0;
    for(let i=0;i<w*h;i++){
      const j=i*4;
      if(d[j+3]!==255||ref[j+3]!==255)return;
      if(!delta(d,ref,j))continue;
      const x=i%w,y=(i-x)/w;
      l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+1);b=Math.max(b,y+1);
    }
    // No displacement tolerance. The entire external band must match
    // exactly. A trial cannot expand to encompass an adjacent detail.
    if([l,t,w-r,h-b].some(m=>Math.abs(m-edge)>3*s))return;
    const out={x:X+l,y:Y+t,w:r-l,h:b-t};
    if(![out.x,out.y,out.w,out.h].every(n=>Number.isInteger(n/s))||out.w<out.h*1.9||
       out.w*out.h>180000||out.h<18*s)return;
    return out;
  }
  function isolate(img,plate,frame,s){
    const {x,y,w,h}=frame,d=read(img,x,y,w,h).data,base=plate.getContext('2d').getImageData(x,y,w,h).data;
    const outside=(x,y)=>x<h*.34||x>=w-h*.34||y<h*.19||y>=h*.81;
    let best;
    for(const spec of profiles(d,base,w,h,s)){
      const face=blank(w,h,spec),paper=put(base,w,h);
      blank(w,h,spec,paper);
      const ctx=paper.getContext('2d');
      const prediction=ctx.getImageData(0,0,w,h).data;
      let count=0,score=0,peak=0;
      for(let i=0;i<w*h;i++)if(outside(i%w,Math.floor(i/w))){
        const err=delta(d,prediction,4*i);
        if(err>3)count++;score+=err;peak=Math.max(peak,err);
      }
      if(!best||score<best.score)best={face,spec,prediction,score,count,peak};
    }
    if(!best||best.count||best.peak>3)return;
    const {spec,face,prediction}=best;
    const fg=face.getContext('2d').getImageData(0,0,w,h).data,mask=new Uint8Array(w*h);
    let l=w,t=h,r=0,b=0,ink=0,solid=0;
    for(let i=0;i<w*h;i++){
      const j=i*4,x=i%w,y=(i-x)/w;
      if(delta(d,base,j))mask[i]=1;
      const err=delta(d,prediction,j);
      if(!err||outside(x,y))continue;
      if(spec.fill===100){
        for(let k=0;k<3;k++)fg[j+k]=d[j+k];
      }else{
        const opacityAt=opacity(d,base,j,spec.tone);
        if(!Number.isFinite(opacityAt)){if(err>2)return;continue}
        const alpha=Math.max(fg[j+3],Math.min(255,Math.round(255*opacityAt)));
        for(let k=0;k<3;k++){
          const test=base[j+k]+(spec.tone[k]-base[j+k])*alpha/255;
          if(Math.abs(test-d[j+k])>2.25)return;
          fg[j+k]=spec.tone[k];
        }
        fg[j+3]=alpha;
      }
      ink++;if(err>42)solid++;
      l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1);
    }
    if(solid<8*s*s||r-l<6*s||b-t<4*s||ink>(r-l)*(b-t)*.89||
       Math.abs(l+r-w)>.27*w||Math.abs(t+b-h)>.25*h)return;
    spec.box=[l,t,r-l,b-t];spec.size=[w,h];
    return {spec,fg,mask};
  }
  function shape(img,f,u,v){
    const [w,h]=f.size,[x,y,bw,bh]=f.box;
    const left=x+Math.round((u-w)/2),top=y+Math.round((v-h)/2);
    const clearance=Math.min(left,u-left-bw),edge=f.weight+1;
    if(u*v>4000000||u>8192||v>8192||clearance<edge||top<edge||top+bh>v-edge)return;
    const out=blank(u,v,f,make(u,v),clearance),g=out.getContext('2d');
    g.clearRect(left,top,bw,bh);
    g.drawImage(img,x,y,bw,bh,left,top,bw,bh);
    return out;
  }
  // Validate the edge correction separately from the background agreement
  // gate. A second decoration, edited child, or unsupported effect stays out.
  function recover(b,o,img,plate){
    const a=o.lift,s=b.capture.scale;
    if(!a?.scene||o.kind!=='image'||o.r||o.opacity!==1||o.design||o.fixedLabel&&!(plate&&a.scene.veil)||!o.stretch||
       a.kind!=='button'||a.method!=='suggested'||o.w!==a.w||o.h!==a.h||a.clipped||
       a.carriesText||a.parentId||a.cover||a.overlay||a.scene.fillOpacity!=null||
       a.scene.manual||a.scene.words||a.scene.plate||a.photoMask)return;
    const estimated=!plate&&AnteVeil.measure(img,a,s);
    const f=plate?difference(img,a,s,plate):estimated?.frame;
    if(!f)return;
    const box={x:f.x/s,y:f.y/s,w:f.w/s,h:f.h/s};
    const placed={...box,x:box.x+o.x-a.x,y:box.y+o.y-a.y};
    const hits=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
    if(placed.x<0||placed.y<0||placed.x+placed.w>b.capture.width||placed.y+placed.h>b.capture.height||
       b.items.some(v=>v!==o&&v.role!=='source'&&(v.lift?.parentId===o.id||
         v.lift&&hits(box,v.lift)||hits(placed,v)&&!hits(o,v)||hits(box,v)&&!hits(a,v))))return;
    const layer=estimated||isolate(img,plate,f,s);
    if(!layer)return;
    const scene={mode:'photo',stencil:Photo.encode(layer.mask)};
    const lift={...a,...box,scene};
    // Only after registration succeeds may the caller change a draft.
    if(estimated)scene.veil=AnteVeil.encode(layer);
    else{
      scene.plate=Scene.reference(img,lift,s,plate);
      scene.mode='source';
    }
    const src=put(layer.fg,f.w,f.h).toDataURL();
    return {...placed,src,fixedLabel:s,capsule:layer.spec,lift};
  }
  function plan(c,s){
    const [w,h]=c.size,[x,y,bw,bh]=c.box;
    const margin=Math.max(c.weight+1,3*s);
    return {s,minW:bw+Math.abs(2*x+bw-w)+2*margin,minH:bh+Math.abs(2*y+bh-h)+2*margin};
  }
  const painted=new WeakMap();
  function render(img,c,u,v){
    if(c.size[0]!==img.naturalWidth||c.size[1]!==img.naturalHeight)return;
    if(u===c.size[0]&&v===c.size[1])return img;
    const saved=painted.get(img),key=JSON.stringify(c);
    if(saved?.key===key&&saved.out.width===u&&saved.out.height===v)return saved.out;
    const out=shape(img,c,u,v);
    if(out)painted.set(img,{key,out});
    return out;
  }
  return {recover,plan,render,blank,profiles,median,delta,opacity};
})();
