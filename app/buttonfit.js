'use strict';
// A flat control has two independently movable parts. The outer silhouette
// reaches a border. The label, including its antialiasing and any inline
// icon, sits entirely inside one uniform interval on both axes.
const AnteButtonFit=(()=>{
  const eligible=(w,h,s)=>[1,2].includes(s)&&Number.isInteger(w)&&Number.isInteger(h)&&
    h>=14*s&&h<=132*s&&w>=Math.max(30*s,1.4*h)&&w<=540*s&&w*h<=246000;
  const words=data=>new Uint32Array(data.buffer,data.byteOffset,data.byteLength/4);
  function measure(data,w,h,s){
    if(!eligible(w,h,s)||data.length!==4*w*h)return;
    const src=words(data);
    // A majority is required, so there can be only one face pigment.
    let face=0,votes=0;
    for(const v of src){
      if(!votes)face=v;
      votes+=v===face?1:-1;
    }
    const index=src.indexOf(face),alpha=data[index*4+3];
    if(!votes||alpha!==0&&alpha!==255)return;
    const n=w*h,rim=new Uint8Array(n),q=new Uint32Array(n);
    let end=0,count=0;
    const visit=i=>{if(!rim[i]&&src[i]!==face){rim[i]=1;q[end++]=i}};
    for(let i=0;i<w;i++){visit(i);visit(n-1-i)}
    for(let y=0;y<h;y++){visit(y*w);visit((y+1)*w-1)}
    for(let j=0;j<end;j++){
      const i=q[j],x=i%w,y=(i-x)/w;
      if(Math.min(y,h-1-y)>h*.18&&Math.min(x,w-1-x)>h*.22)return;
      if(x)visit(i-1);if(x<w-1)visit(i+1);
      if(y)visit(i-w);if(y<h-1)visit(i+w);
    }
    // The middle seam may only extend a regular edge, never a stroke
    // from the label. Require an unbroken border on an open control.
    const axis=(size,start,step)=>{
      let a=0,b=0;
      while(a<size&&rim[start+a*step])a++;
      while(b<size&&rim[start+(size-1-b)*step])b++;
      return (alpha||a&&b)&&Math.max(a,b)<=4*s;
    };
    for(let x=Math.ceil(h/2);x<w-h/2;x++)if(!axis(h,x,w))return;
    for(let y=Math.floor(h*.45);y<Math.ceil(h*.55);y++)if(!axis(w,y*w,1))return;
    let l=w,t=h,r=0,b=0,solid=0,ink=0;
    for(let i=0;i<n;i++){
      if(src[i]===face){count++;continue}
      if(rim[i])continue;
      const x=i%w,y=(i-x)/w;
      if(alpha&&data[i*4+3]<255)return;
      if(data[i*4+3]>150&&(!alpha||[0,1,2].some(k=>Math.abs(data[i*4+k]-data[index*4+k])>35)))solid++;
      l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+1);b=Math.max(b,y+1);ink++;
    }
    const mx=Math.min(l,w-r),my=Math.min(t,h-b);
    if(count<=n/2||mx<Math.max(3*s,.15*h)||my<Math.max(2*s,.1*h)||
       Math.abs(r+l-w)>w*.24||Math.abs(b+t-h)>h*.26||r-l<7*s||b-t<4*s||
       ink>(r-l)*(b-t)*.88||solid<8*s*s)return;
    // Grow a margin around the label. Shrinking the frame must never
    // move the label into a rounded corner or over an outline.
    let freeX=mx,freeY=my;
    for(let k=0;k<end;k++){
      const i=q[k],x=i%w,y=(i-x)/w,dx=Math.max(l-x-1,x-r,0),dy=Math.max(t-y-1,y-b,0);
      if(dx*my>=dy*mx)freeX=Math.min(freeX,dx);
      else freeY=Math.min(freeY,dy);
    }
    if(Math.min(freeX,freeY)<s)return;
    return {w,h,s,face,box:[l,t,r-l,b-t],minW:w-2*Math.max(0,freeX-2*s),minH:h-2*Math.max(0,freeY-2*s)};
  }
  // Extend only the two central seams. A contraction removes those
  // rows/columns symmetrically. Never resample the label or its edges.
  function resize(data,f,u,v){
    const {w,h,minW,minH,face,box:[l,t,bw,bh]}=f;
    if(!Number.isInteger(u)||!Number.isInteger(v)||u<minW||v<minH||
       u*v>4000000||data.length!==w*h*4)return;
    const src=words(data),pixels=new Uint8ClampedArray(u*v*4),out=words(pixels);
    function map(a,b){
      const left=Math.floor(Math.min(a,b)/2),d=b-a;
      const ids=new Uint32Array(b);
      for(let i=0;i<b;i++)ids[i]=i<left?i:Math.max(left,i-d);
      return ids;
    }
    const xs=map(w,u),ys=map(h,v);
    for(let y=0;y<v;y++){
      const row=ys[y],inBand=row>=t&&row<t+bh;
      for(let x=0;x<u;x++){
        const col=xs[x];
        out[y*u+x]=inBand&&col>=l&&col<l+bw?face:src[row*w+col];
      }
    }
    const x=l+Math.round((u-w)/2),y=t+Math.round((v-h)/2);
    for(let j=0;j<bh;j++){
      const off=(t+j)*w+l;
      out.set(src.subarray(off,off+bw),(y+j)*u+x);
    }
    return pixels;
  }
  // Read the cutout once per decoded image. On a first drag the PNG
  // may still be decoding. Use the exact pixels which produced that PNG.
  const pending=new WeakMap(),cache=new WeakMap();
  function seed(o,cut,s){
    const frame=cut.buttonPixels;
    if(frame&&eligible(frame.width,frame.height,s))pending.set(o,{src:o.src,frame});
  }
  function read(img,s){
    const w=img.naturalWidth??img.width,h=img.naturalHeight??img.height;
    if(!eligible(w,h,s))return;
    const saved=cache.get(img);
    if(saved?.s===s)return saved;
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const {data}=ctx.getImageData(0,0,w,h);
    const fit=measure(data,w,h,s);
    const value={s,fit,data:fit?data:null};
    cache.set(img,value);return value;
  }
  function plan(o,s){
    if(o.capsule)return !o.design&&AnteCapsule.plan(o.capsule,s);
    const a=o.lift;
    if(o.kind!=='image'||!o.stretch||!o.fixedLabel&&(a?.kind!=='button'||
       a.method!=='suggested'||a.repair||a.carriesText||a.clipped||a.parentId||
       a.track||a.surface||a.photoMask||a.inkMask||a.cover))return;
    const img=picture(o.src),sample=pending.get(o);
    if(!img.naturalWidth){
      if(!o.design&&sample?.src===o.src){
        const frame=sample.frame;
        return measure(frame.data,frame.width,frame.height,s);
      }
      return;
    }
    pending.delete(o);
    return read(o.design?Appearance.render(img,o.design):img,s)?.fit;
  }
  function labeled(o,s){
    const a=o.lift;
    if(o.fixedLabel||a?.carriesText)return true;
    if(o.kind!=='image'||a?.kind!=='button'||a.method!=='suggested'||a.w<1.4*a.h||a.h<14)return false;
    // Only a constant center can be treated as empty. An unresolved
    // gradient, arrow, dim label or texture is a reason to keep the group.
    const seed=pending.get(o);
    let frame=seed?.src===o.src?seed.frame:null;
    if(!frame){
      const img=picture(o.src),w=img.naturalWidth,h=img.naturalHeight;
      if(!eligible(w,h,s))return true;
      const c=document.createElement('canvas');c.width=w;c.height=h;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      frame=ctx.getImageData(0,0,w,h);
    }
    const {width:w,height:h}=frame,p=words(frame.data);
    const tone=p[w*Math.floor(h/2)+Math.floor(w/2)];
    for(let y=Math.ceil(h*.2);y<h*.8;y++)
      for(let x=Math.ceil(h*.3);x<w-h*.3;x++)if(p[y*w+x]!==tone)return true;
    return false;
  }
  function scaled(o,factor){
    if(o.fixedLabel)o.labelZoom=(o.labelZoom||1)*factor;
  }
  function render(img,o){
    const s=o.fixedLabel,k=s/(o.labelZoom||1),u=Math.round(o.w*k),v=Math.round(o.h*k);
    if(o.capsule)return !o.design&&AnteCapsule.render(img,o.capsule,u,v);
    if(u===(img.naturalWidth??img.width)&&v===(img.naturalHeight??img.height))return img;
    const state=read(img,s);
    if(!state?.fit)return;
    if(state.output?.width===u&&state.output.height===v)return state.output;
    const data=resize(state.data,state.fit,u,v);
    if(!data)return;
    const c=document.createElement('canvas');c.width=u;c.height=v;
    c.getContext('2d').putImageData(new ImageData(data,u,v),0,0);
    state.output=c;return c;
  }
  function valid(o){
    if(!o.fixedLabel)return true;
    const img=picture(o.src);
    return !!img.naturalWidth&&!!render(o.design?Appearance.render(img,o.design):img,o);
  }
  return Object.freeze({measure,resize,seed,plan,labeled,scaled,render,valid});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteButtonFit;
