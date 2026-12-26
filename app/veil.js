'use strict';
// Read only the captured image. Estimate a neutral rim from close vertical
// and horizontal transitions, then project its ink onto the observed color.
const AnteVeil=(()=>{
  const {read,rect}=Backdrop;
  const {blank,profiles,median,delta,opacity}=AnteCapsule;
  const clip=x=>Math.min(255,Math.max(0,Math.round(x)));
  function measure(img,a,s){
    const b=rect(a,s),p=8*s;
    if(![1,2].includes(s)||!Object.values(b).every(n=>Number.isInteger(n/s))||b.h<18*s||b.h>106*s||
       b.w<2.25*b.h||b.w>510*s||b.w*b.h>168000||b.x<p||b.y<p||
       b.x+b.w+p>img.naturalWidth||b.y+b.h+p>img.naturalHeight)return;
    const W=b.w+2*p,H=b.h+2*p,d=read(img,b.x-p,b.y-p,W,H).data;
    const edge=(vertical,tail,sign)=>{
      const span=vertical?W:H,n=vertical?H:W,half=vertical?b.w*.25:Math.max(1.5*s,b.h*.041);
      const step=vertical?4*W:4,candidates=[];
      for(let j=-3*s;j<=3*s;j+=s){
        const q=tail?n-p-1+j:p+j,samples=[];
        for(let k=Math.ceil(span/2-half);k<span/2+half;k++){
          const u=4*(vertical?q*W+k:k*W+q),v=u+(tail?step:-step);
          if(d[u+3]!==255||d[v+3]!==255)return;
          samples.push(sign*((d[u]+d[u+1]+d[u+2])-(d[v]+d[v+1]+d[v+2]))/3);
        }
        const mid=median(samples),count=samples.filter(x=>x>=mid*.50).length;
        if(mid<32||count<.80*samples.length)continue;
        candidates.push({at:tail?q+1:q,mid});
      }
      candidates.sort((a,b)=>b.mid-a.mid);
      if(candidates.length>1&&candidates[1].mid>=.6*candidates[0].mid)return;
      return candidates[0]?.at;
    };
    for(const sign of [1,-1]){
      const l=edge(false,false,sign),r=edge(false,true,sign),t=edge(true,false,sign),bt=edge(true,true,sign);
      if(!l||!t||!r||!bt)continue;
      const w=r-l,h=bt-t,x=b.x-p+l,y=b.y-p+t;
      if(w<2.1*h||w*h>180000||h<18*s)continue;
      const shot=read(img,x,y,w,h).data,base=new Uint8ClampedArray(w*h*4);
      // Project only over the short distance from the outside to the rim.
      for(let v=0;v<h;v++)for(let u=0;u<w;u++){
        const i=4*(v*w+u),dx=u+.5-Math.max(h/2,Math.min(w-h/2,u+.5)),dy=v+.5-h/2;
        if(shot[i+3]!==255)return;
        const step=(h/2+1.45)/Math.max(.5,Math.hypot(dx,dy));
        const a=l+u+Math.round(dx*(step-1)),b=t+v+Math.round(dy*(step-1));
        const j=(b*W+a)*4;
        if(d[j+3]!==255)return;
        for(let k=0;k<3;k++)base[i+k]=d[j+k];
        base[i+3]=255;
      }
      const rgb=sign===1?255:0;
      const options=profiles(shot,base,w,h,s).filter(o=>o.tone.every(k=>k===rgb));
      let best;
      for(const spec of options){
        if(spec.fill<=2)spec.fill=0;
        if(spec.stroke>=98)spec.stroke=100;
        if(spec.fill>55&&spec.fill!==100||spec.fill<8&&spec.fill>0||!spec.weight&&spec.fill<100)continue;
        const face=blank(w,h,spec),fg=face.getContext('2d').getImageData(0,0,w,h).data;
        let max=0,sum=0,n=0,miss=0,bright=0;
        for(let i=0;i<w*h;i++){
          const j=4*i,u=i%w,v=(i-u)/w;
          const dx=Math.max(0,Math.abs(u+.5-w/2)-(w-h)/2),r=h/2-Math.hypot(dx,v+.5-h/2);
          if(r>Math.max(spec.weight+2,3*s)||r<-1.25)continue;
          let err=0;
          for(let k=0;k<3;k++){
            const predicted=base[j+k]+(rgb-base[j+k])*fg[j+3]/255;
            err=Math.max(err,Math.abs(predicted-shot[j+k]));
          }
          n++;sum+=err;max=Math.max(max,err);
          if(err>24)miss++;
          if(err>54)bright++;
        }
        const mean=sum/n;
        if(mean>10||miss>n*.08||bright>n*.015||max>98)continue;
        if(!best||mean<best.mean)best={fg,spec,mean};
      }
      if(!best)continue;
      const ink=split(shot,best.fg,best.spec,w,h,s);
      if(ink)return {frame:{x,y,w,h},...ink};
    }
  }
  // Restrict uncertain ink to a short antialiasing fringe around solid strokes.
  function split(shot,fg,spec,w,h,s){
    const rgb=spec.tone[0],solid=spec.fill===100,n=w*h,near=new Uint8Array(n);
    const mx=u=>Math.min(u,w-1-u),my=v=>Math.min(v,h-1-v);
    let ink=0,nuclei=0,l=w,t=h,r=0,b=0;
    for(let i=0;i<n;i++){
      const j=i*4,u=i%w,v=(i-u)/w;
      if(mx(u)<.35*h||my(v)<.17*h)continue;
      const d=Math.max(Math.abs(shot[j]-rgb),Math.abs(shot[j+1]-rgb),Math.abs(shot[j+2]-rgb));
      if(solid?d<24:d>35)continue;
      nuclei++;
      for(let y=v-2*s;y<=v+2*s;y++)for(let x=u-2*s;x<=u+2*s;x++)near[y*w+x]=Math.max(near[y*w+x],Math.max(Math.abs(y-v),Math.abs(x-u))<=1?2:1);
    }
    if(nuclei<8*s*s||nuclei>n*.24)return;
    const paper=Backdrop.extend(shot,w,h,near);
    if(!paper)return;
    for(let i=0;i<n;i++){
      if(!near[i])continue;
      const j=4*i,u=i%w,v=(i-u)/w;
      if(mx(u)<.30*h||my(v)<.15*h)continue;
      if(solid){
        if(shot[j]===rgb&&shot[j+1]===rgb&&shot[j+2]===rgb)continue;
        for(let k=0;k<3;k++)fg[j+k]=shot[j+k];
      }else{
        const m=opacity(shot,paper,j,spec.tone);
        const adjacent=near[i]===2;
        if(!Number.isFinite(m)||m<(adjacent?.01:.044))continue;
        if(m<.3&&delta(shot,paper,j)<(adjacent?3:12))continue;
        let err=0;
        for(let k=0;k<3;k++)err=Math.max(err,Math.abs(shot[j+k]-paper[j+k]-m*(rgb-paper[j+k])));
        if(err>(m<.044?4:20)&&m<.3)continue;
        if(err>32&&m>=.3)return;
        for(let k=0;k<3;k++)fg[j+k]=rgb;
        fg[j+3]=clip(fg[j+3]+(255-fg[j+3])*m);
      }
      ink++;l=Math.min(l,u);t=Math.min(t,v);r=Math.max(r,u+1);b=Math.max(b,v+1);
    }
    if(r-l<7*s||b-t<4*s||ink>(r-l)*(b-t)*.86||ink>n*.32||b-t>.62*h||
       Math.abs(l+r-w)>.22*w||Math.abs(t+b-h)>.23*h)return;
    spec.box=[l,t,r-l,b-t];spec.size=[w,h];
    const alpha=new Uint8Array(n),mask=new Uint8Array(n);
    for(let i=0;i<n;i++)if(fg[i*4+3]){
      mask[i]=1;alpha[i]=fg[i*4+3];
    }
    return {spec,fg,mask,alpha};
  }
  // Treat explicit occlusion and partial transparency differently. Never
  // copy the old picture into the moving layer.
  function ground(img,a,s,alpha,rgb){
    const {x,y,w,h}=rect(a,s),pad=Math.min(5*s,x,y,img.naturalWidth-x-w,img.naturalHeight-y-h);
    if(pad<1)return;
    const W=w+pad*2,H=h+pad*2,d=read(img,x-pad,y-pad,W,H).data,unknown=new Uint8Array(W*H);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=w*v+u,k=(v+pad)*W+u+pad,j=k*4,f=alpha[i];
      if(!f)continue;
      if(f>164){unknown[k]=1;continue}
      for(let c=0;c<3;c++)d[j+c]=clip((d[j+c]*255-rgb*f)/(255-f));
    }
    const patch=Backdrop.extend(d,W,H,unknown),out=new Uint8ClampedArray(w*h*4);
    if(!patch)return;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=w*v+u,k=(v+pad)*W+u+pad;
      if(!alpha[i])continue;
      for(let c=0;c<3;c++)out[i*4+c]=patch[k*4+c];
      out[i*4+3]=255;
    }
    return out;
  }
  // Save a single estimated coverage plane for the selected control.
  // Reconstruct the patch from the immutable capture. No second photo.
  function encode({alpha,spec}){
    let raw='';
    for(let i=0;i<alpha.length;i+=8192)raw+=String.fromCharCode(...alpha.subarray(i,i+8192));
    return [spec.tone[0],btoa(raw)];
  }
  function restore(img,a,s){
    const [rgb,bytes]=a.scene.veil,raw=atob(bytes);
    const alpha=Uint8Array.from({length:raw.length},(_,i)=>raw.charCodeAt(i));
    return ground(img,a,s,alpha,rgb);
  }
  return {measure,ground,encode,restore};
})();
