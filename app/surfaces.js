'use strict';
// A background is a reversible image layer. Its edge comes from the source,
// while the flat interior excludes the text, icons and controls printed on it.
// Source masks use captured pixels, never the current zoom or object position.
const Surfaces=(()=>{
  function contains(a,o){
    if(!a?.surface||!o)return false;
    if(a.surface.shape==='track')return !!o.track&&a.x===o.x&&a.y===o.y&&a.w===o.track.width&&a.h===o.h;
    if(o.w>=a.w||o.h>=a.h)return false;
    return [o.x-a.x,o.x+o.w-a.x].every(x=>[o.y-a.y,o.y+o.h-a.y].every(y=>fieldBand(a,x,y)<-1));
  }
  function parent(regions,o){
    return o.backdrop||o.background||regions.find(a=>contains(a,o));
  }
  function within(a,p){
    if(a.rounded){
      const r=a.h/2;
      return Math.hypot(Math.max(0,a.x+r-p.x,p.x-a.x-a.w+r),p.y-a.y-r)<=r;
    }
    return !a.surface||fieldBand(a,p.x-a.x,p.y-a.y)<=a.surface.pad+1;
  }
  const code=color=>parseInt(color.slice(1),16);
  const rgb=(d,i)=>(d[i]<<16)|(d[i+1]<<8)|d[i+2];
  function close(a,b){return Math.max(Math.abs((a>>16)-(b>>16)),Math.abs(((a>>8)&255)-((b>>8)&255)),Math.abs((a&255)-(b&255)))<=4}
  function set(d,i,value){
    d[i]=value>>16;d[i+1]=(value>>8)&255;d[i+2]=value&255;d[i+3]=255;
  }
  // The same predicate removes the original edge and extracts it into
  // the background. A rectangular crop alone would duplicate the children.
  function split(pixels,a,scale,extract){
    const {data:d,width:w,height:h}=pixels;
    const color=code(a.surface.color),base=code(a.surface.base);
    if(a.surface.shape==='track'){
      const split=Math.round(a.surface.split*scale);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=(y*w+x)*4;
        if(!extract){if(x>=split)set(d,i,base);continue}
        // Mirror the unobstructed end. The centre is a verified flat run.
        if(x<split)set(d,i,rgb(d,4*(y*w+Math.max(split,w-x-1))));
        if(rgb(d,i)===base)d[i+3]=0;
      }
      return;
    }
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const edge=fieldBand(a,(x+.5)/scale,(y+.5)/scale)>=-1.5;
      const value=rgb(d,i);
      if(extract){
        if(!edge&&color===base)d[i+3]=0;
        else if(!edge)set(d,i,color);
        else if(value===base||a.surface.soft&&close(value,base))d[i+3]=0;
      }else if(edge||value===color||a.surface.soft&&close(value,color))set(d,i,base);
    }
  }
  // A solid button often has a one-colour label. Recover alpha along the
  // background-to-ink line so the old button colour doesn't travel with
  // antialiased text. Keep pixels of unrelated hues and uncertain ink.
  function unmatte(d,floor){
    const base=[floor>>16,(floor>>8)&255,floor&255];
    let longest=0,ink;
    for(let i=0;i<d.length;i+=4)if(d[i+3]){
      const n=(d[i]-base[0])**2+(d[i+1]-base[1])**2+(d[i+2]-base[2])**2;
      if(n>longest){ink=rgb(d,i);longest=n}
    }
    if(longest<900)return;
    const diff=[(ink>>16)-base[0],((ink>>8)&255)-base[1],(ink&255)-base[2]];
    for(let i=0;i<d.length;i+=4)if(d[i+3]){
      const alpha=((d[i]-base[0])*diff[0]+(d[i+1]-base[1])*diff[1]+(d[i+2]-base[2])*diff[2])/longest;
      if(alpha>=0&&alpha<=1&&diff.every((v,k)=>Math.abs(d[i+k]-base[k]-v*alpha)<=2)){
        set(d,i,ink);d[i+3]=Math.round(255*alpha);
      }
    }
  }
  function buttonLabel(pixels,a,scale){
    const {data:d,width:w,height:h}=pixels;
    const image=document.createElement('canvas');image.width=w;image.height=h;
    const fill=code(a.surface.color),base=code(a.surface.base);
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      if(fieldBand(a,(x+.5)/scale,(y+.5)/scale)>=-1.5||rgb(d,i)===fill)d[i+3]=0;
    }
    unmatte(d,fill);
    image.getContext('2d').putImageData(pixels,0,0);
    for(let i=0;i<d.length;i+=4)set(d,i,base);
    return {image,a};
  }
  function cut(area,a,scale){
    const ctx=area.getContext('2d',{willReadFrequently:true});
    const data=ctx.getImageData(0,0,area.width,area.height);
    split(data,a,scale,true);ctx.putImageData(data,0,0);
    return {url:area.toDataURL(),ink:a.surface.color,fill:a.surface.base,repair:false};
  }
  function patchTrack(c,a,img,scale){
    const end=a.x+a.track.width;
    // Rebuild only the covered portion, preserving the visible half exactly.
    c.fillStyle=a.track.color;c.fillRect(a.x,a.y,a.w,a.h);
    const cap=Math.min(a.h,a.track.width-a.w);
    c.save();c.translate(a.x+cap,a.y);c.scale(-1,1);
    c.drawImage(img,(end-cap)*scale,a.y*scale,cap*scale,a.h*scale,0,0,cap,a.h);c.restore();
  }
  function separate(canvas,cuts,scale){
    const fields=cuts.filter(a=>a.surface).sort((a,b)=>a.w*a.h-b.w*b.h);
    if(!fields.length)return;
    const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    const colors=new Set(),labels=[];
    for(const a of fields){
      const x=a.x*scale,y=a.y*scale;
      const pixels=c.getImageData(x,y,a.w*scale,a.h*scale);
      if(a.surface.shape==='button')labels.push(buttonLabel(pixels,a,scale));
      else split(pixels,a,scale,false);
      c.putImageData(pixels,x,y);
      colors.add(code(a.surface.base));
      for(const color of a.surface.neighbors)colors.add(code(color));
    }
    // Place unlifted foreground pixels back over moved backgrounds. Cache
    // the plate with the source patches so panning and dragging do no readback.
    const overlay=document.createElement('canvas');overlay.width=w;overlay.height=h;
    const pixels=c.getImageData(0,0,w,h),d=pixels.data;
    const approximate=fields.some(a=>a.surface.soft)?[...colors].slice(0,10):null;
    for(let i=0;i<d.length;i+=4){
      const value=rgb(d,i);
      if(colors.has(value)||approximate&&approximate.some(k=>close(k,value)))d[i+3]=0;
    }
    overlay.getContext('2d').putImageData(pixels,0,0);
    return {overlay,labels};
  }
  function foreground(c,o,source,plate,last){
    if(!plate)return;
    const {overlay,labels}=plate;
    c.save();
    const points=[[0,0],[1,0],[1,1],[0,1]].map(([x,y])=>point(o,x,y));
    c.beginPath();
    for(const [i,p] of points.entries())i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y);
    c.closePath();c.clip();
    c.drawImage(overlay,source.x,source.y,source.w,source.h);
    c.restore();
    if(last)for(const {image,a} of labels){
      const sx=source.w/source.sourceWidth,sy=source.h/source.sourceHeight;
      c.drawImage(image,source.x+a.x*sx,source.y+a.y*sy,a.w*sx,a.h*sy);
    }
  }
  return {contains,parent,within,cut,separate,foreground,patchTrack,unmatte};
})();
