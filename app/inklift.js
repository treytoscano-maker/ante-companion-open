'use strict';
// Opt-in for a user-drawn box over white lettering. A screenshot contains
// no original glyphs. Keep the matte separate and reconstruct only under ink.
const InkLift=(()=>{
  const cache=new WeakMap();
  function inspect(a,b=current()){
    if(!b.capture||!a||a.w<12||a.h<6||a.surface||a.track)return;
    const scale=b.capture.scale,w=a.w*scale,h=a.h*scale;
    const source=picture(b.items[0].src);
    if(!source.naturalWidth||w*h>1250000||w>4600||h>1600||![a.x,a.y,a.w,a.h].every(Number.isInteger))return;
    const last=cache.get(a);
    if(last?.source===source)return last.data;
    const data=analyze(source,a,scale,w,h);
    cache.set(a,{source,data});return data;
  }
  function analyze(source,a,scale,w,h){
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(source,a.x*scale,a.y*scale,w,h,0,0,w,h);
    const image=ctx.getImageData(0,0,w,h),d=image.data,n=w*h;
    const white=i=>Math.min(d[4*i],d[4*i+1],d[4*i+2]);
    const ink=new Uint8Array(n),columns=new Uint8Array(w);
    let count=0;
    for(let i=0;i<n;i++){
      if(d[4*i+3]<255)return;
      if(white(i)<225)continue;
      ink[i]=1;columns[i%w]=1;count++;
    }
    let runs=0;
    for(let x=0;x<w;x++)if(columns[x]&&!columns[x-1])runs++;
    // A broad white sky or a single solid block isn't a line of type.
    if(count<Math.max(15,.009*n)||count>.39*n||runs<3)return;
    const support=ink.slice();
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=x+y*w;if(!ink[i])continue;
      for(let t=Math.max(0,y-2);t<=Math.min(h-1,y+2);t++)
        support.fill(1,t*w+Math.max(0,x-2),t*w+Math.min(w,x+3));
    }
    // Interpolate from opposing sides in both axes. Favor nearby samples.
    // Never spread guesses across the whole rectangle.
    const estimate=new Float32Array(n*4);
    function sweep(start,stride,length){
      let t=0;
      while(t<length){
        if(!support[start+t*stride]){t++;continue}
        const lo=t-1;
        while(t<length&&support[start+t*stride])t++;
        const hi=t;
        if(lo<0&&hi===length)continue;
        const left=start+(lo<0?hi:lo)*stride,right=start+(hi===length?lo:hi)*stride;
        const weight=1/((hi-lo)*(hi-lo));
        for(let j=lo+1;j<hi;j++){
          const q=(j-lo)/(hi-lo),i=4*(start+j*stride);
          estimate[i+3]+=weight;
          for(let c=0;c<3;c++)estimate[i+c]+=weight*((1-q)*d[4*left+c]+q*d[4*right+c]);
        }
      }
    }
    for(let y=0;y<h;y++)sweep(y*w,1,w);
    for(let x=0;x<w;x++)sweep(x,w,h);
    const patch=ctx.createImageData(w,h);patch.data.set(d);
    const glyph=ctx.createImageData(w,h);
    for(let i=0;i<n;i++){
      if(!support[i])continue;
      const k=i*4,weight=estimate[k+3];
      if(!weight)return;
      let floor=255;
      for(let c=0;c<3;c++)floor=Math.min(floor,estimate[k+c]/weight);
      const alpha=clamp((white(i)-floor)/Math.max(40,255-floor),0,1);
      if(alpha<.012)continue;
      for(let c=0;c<3;c++){
        patch.data[k+c]=estimate[k+c]/weight;
        glyph.data[k+c]=255;
      }
      glyph.data[k+3]=255*alpha;
    }
    ctx.putImageData(glyph,0,0);
    const url=canvas.toDataURL();
    ctx.putImageData(patch,0,0);
    return {url,canvas};
  }
  function separate(o,ink){
    o.src=ink.url;o.name='White lettering';o.fill='#ffffff';
    Object.assign(o.lift,{kind:'manual',inkMask:true,estimated:true,repair:false});
    return o;
  }
  return {inspect,separate};
})();
