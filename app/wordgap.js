'use strict';
// A recognition engine may join a quantity and its unit into one word.
// Offer a narrower target only when there is visible space between the runs.
const AnteWordGap=(()=>{
  function parts(text){
    if(typeof text!=='string'||text.length>24)return;
    const m=/^(\p{Nd}{2,8})(\p{L}{1,6})$/u.exec(text)||
      /^([#№]|N[º°o]\.?)((?:\p{Nd}){1,7})$/u.exec(text)||
      /^([•▪●])([\p{L}\p{M}]{2,20})$/u.exec(text);
    return m&&m.slice(1);
  }
  function division(width,height,rgba,labels){
    if(!labels||width<10||height<6||width>512||height>128||rgba.length!==width*height*4)return;
    const projection=new Float32Array(width);
    let peak=0;
    for(let x=0;x<width;x++){
      let lo=256,hi=-1;
      for(let y=0;y<height;y++){
        const i=(y*width+x)*4;
        if(rgba[i+3]<240)return;
        const value=rgba[i]*.2126+rgba[i+1]*.7152+rgba[i+2]*.0722;
        lo=Math.min(value,lo);hi=Math.max(value,hi);
      }
      peak=Math.max(peak,projection[x]=hi-lo);
    }
    if(peak<36)return;
    const limit=Math.max(16,peak*.16);
    const first=projection.findIndex(v=>v>=limit),last=projection.findLastIndex(v=>v>=limit);
    if(last-first<8)return;
    const gaps=[];
    for(let x=first;x<=last;){
      if(projection[x]>=limit){x++;continue}
      const begin=x;
      while(x<last&&projection[x]<limit)x++;
      gaps.push({width:x-begin,middle:(x+begin)/2});
    }
    gaps.sort((a,b)=>b.width-a.width);
    const gap=gaps[0];
    if(!gap||gap.width<Math.max(3,height*.29)||gap.width<1.4*(gaps[1]?.width||0))return;
    const ratio=(gap.middle-first)/(last-first+1);
    const left=Array.from(labels[0]).length,right=Array.from(labels[1]).length;
    if(Math.abs(left/(left+right)-ratio)>.18||ratio<.07||ratio>.91)return;
    if(gap.middle-gap.width/2-first<Math.max(2,left)||last-gap.middle-gap.width/2+1<Math.max(2,right))return;
    return gap.middle/width;
  }
  // An underline can look like an underscore in an OCR token. Only
  // separate a word pair in prose when the underline spans both words
  // and an independent, dominant space appears above that stroke.
  function underlined(width,height,d,text){
    const parts=/^(\p{Ll}{3,16})_(\p{Ll}{3,16}[.,!?]?)$/u.exec(text);
    if(!parts||height<10||height>56||width<height*2||width>512||d.length!==width*height*4)return;
    const mask=new Uint8Array(width*height),density=new Uint16Array(height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const j=4*(y*width+x);
      if(d[j+3]!==255)return;
      const delta=Math.max(Math.abs(d[j]-d[0]),Math.abs(d[j+1]-d[1]),Math.abs(d[j+2]-d[2]));
      if(delta>=42){mask[y*width+x]=1;density[y]++}
    }
    const line=density.findIndex((v,y)=>v>=width*.77&&y>=height*.67&&y<height*.97);
    if(line<0)return;
    for(let y=0;y<line;y++)if(density[y]>width*.72)return;
    const stop=line-Math.max(1,Math.round(height*.05)),columns=new Uint8Array(width);
    let n=0;
    for(let j=0;j<width*stop;j++)if(mask[j]){columns[j%width]++;n++}
    if(n<width*height*.08||n>width*height*.53)return;
    const gaps=[];
    for(let u=1;u<width;){
      if(columns[u]||!columns[u-1]){u++;continue}
      const start=u;
      while(u<width&&!columns[u])u++;
      if(u<width)gaps.push({start,end:u,size:u-start});
    }
    gaps.sort((a,b)=>b.size-a.size);
    const g=gaps[0];
    if(!g||g.size<Math.max(3,height*.22)||g.size<1.6*(gaps[1]?.size||0)||
       g.start<width*.2||g.end>width*.8)return;
    const ratio=(g.start+g.end)/(2*width);
    if(Math.abs(ratio-parts[1].length/(text.length-1))>.14)return;
    // Underlines can stop a pixel early beside a descender.
    let span=0;
    for(let x=g.start;x<g.end;x++){
      if(mask[line*width+x])span++;
      else if(x>g.start&&x<g.end-1)return;
    }
    if(span<g.size*.75)return;
    return {labels:parts.slice(1),ratio};
  }
  // A poster can contain narrow all-caps lettering over a photograph.
  // Split only where flat ink forms one complete island per recognized
  // character, and one interior space is clearly larger than the kerning.
  function headline(width,height,rgba,text){
    if(typeof text!=='string'||!/^\p{Lu}{5,24}$/u.test(text)||width<height*1.25||
        height<24||height>180||width>900||rgba.length!==width*height*4)return;
    const chars=Array.from(text),count=chars.length,n=width*height;
    const wide=count>=7&&height>=28&&width>=height*4;
    const color=i=>(rgba[i]<<16)|(rgba[i+1]<<8)|rgba[i+2];
    // A qualifying ink color must occur frequently. Limit the number of
    // candidates even on a noisy, high-resolution photograph.
    const samples=new Map();
    for(let j=0;j<n;j+=3){
      const k=color(j*4);
      if(samples.has(k))samples.set(k,samples.get(k)+1);
      else if(samples.size<(wide?24:12))samples.set(k,1);
      else for(const [key,v] of samples)if(v<=1)samples.delete(key);else samples.set(key,v-1);
    }
    const top=Array.from(samples).sort((a,b)=>b[1]-a[1]).slice(0,3);
    for(const [value,freq] of top){
      if(!wide&&freq<n*.008)continue;
      const cols=new Int16Array(width),rows=new Int16Array(height);
      let total=0;
      for(let i=0;i<n;i++){
        if(rgba[i*4+3]!==255)return;
        if(color(i*4)!==value)continue;
        cols[i%width]++;rows[Math.floor(i/width)]++;total++;
      }
      const thin=total<n*.11;
      if(total>n*.58||thin&&(!wide||total<n*.06))continue;
      const threshold=width*(thin?.022:.05);
      const t=rows.findIndex(q=>q>threshold),b=rows.findLastIndex(q=>q>threshold);
      const cap=b-t+1;
      if(t<0||cap<.52*height||cap<16)continue;
      const parts=[];
      for(let i=0;i<width;){
        if(cols[i]<cap*.05){i++;continue}
        const x=i;
        while(i<width&&cols[i]>=cap*.05)i++;
        // On fine display type the antialiased corner of an L or T
        // may break the solid ink run. Never bridge an actual word gap.
        if(thin&&parts.length&&x-parts.at(-1).right<=Math.floor(cap*.09))parts.at(-1).right=i;
        else parts.push({x,right:i});
      }
      if(parts.length!==count||parts[0].x>width*.12||parts.at(-1).right<width*.88)continue;
      if(parts.some((a,i)=>a.right-a.x<cap*(thin&&chars[i]==='I'?.03:.09)||a.right-a.x>cap*.86))continue;
      if(thin){
        // Each thin cap must be supported from ascender to baseline,
        // not merely by a colorful strip in the photograph.
        if(parts.some(a=>{
          let supported=0;
          for(let y=t;y<=b;y++)for(let x=a.x;x<a.right;x++){
            if(color(4*(x+width*y))===value){supported++;break}
          }
          return supported<cap*.82;
        }))continue;
      }
      const gaps=parts.slice(1).map((v,i)=>({i:i+1,size:v.x-parts[i].right}));
      gaps.sort((a,b)=>b.size-a.size);
      const large=gaps[0];
      if(large.i<2||large.i>count-2||large.size<Math.max(4,cap*.23)||
          large.size<gaps[1].size*1.72||large.size>cap*(thin?1.35:.85)||
          thin&&gaps.at(-1).size<cap*.14)continue;
      return {labels:[chars.slice(0,large.i).join(''),chars.slice(large.i).join('')],
        ratio:(parts[large.i].x-large.size/2)/width,ink:value};
    }
  }
  // Start at known solid ink and include adjacent antialiasing only.
  // No growth into a neighboring word or the padding of the scan.
  function pigment(w,h,d,ink,x,y,width,height){
    if(x<0||y<0||x+width>w||y+height>h||width*height>162000||d.length!==4*w*h)return;
    const color=[ink>>16,(ink>>8)&255,ink&255];
    const mask=new Uint8Array(w*h),seeds=[];
    const delta=i=>Math.max(Math.abs(d[4*i]-color[0]),Math.abs(d[4*i+1]-color[1]),Math.abs(d[4*i+2]-color[2]));
    for(let v=y;v<y+height;v++)for(let u=x;u<x+width;u++){
      const i=v*w+u;
      if(d[4*i+3]!==255)return;
      if(!delta(i)){mask[i]=1;seeds.push(i)}
    }
    if(seeds.length<width*height*.06||seeds.length>width*height*.68)return;
    for(const i of seeds){
      const px=i%w,py=Math.floor(i/w);
      for(let v=Math.max(y,py-1);v<Math.min(y+height,py+2);v++)
        for(let u=Math.max(x,px-1);u<Math.min(x+width,px+2);u++)
          if(delta(v*w+u)<=65)mask[v*w+u]=1;
    }
    return {mask,color};
  }
  // Wide tracking and a wide face look similar at word level. Only
  // calibrate spacing when each recognized capital or digit has its
  // own tall island and the whitespace repeats between every pair.
  function spaced(mask,w,l,t,r,b,text){
    if(!/^[\p{Lu}\p{Nd}]{3,18}$/u.test(text))return false;
    const h=b-t+1,n=Array.from(text).length;
    if(h<14||(r-l+1)<h*n*.71)return false;
    const runs=[];
    for(let x=l;x<=r;x++){
      let top=b+1,last=t-1;
      for(let y=t;y<=b;y++)if(mask[y*w+x]){top=Math.min(top,y);last=y}
      if(last<top)continue;
      const prior=runs.at(-1);
      if(!prior||x-prior.end-1>h*.07)runs.push({x,end:x,top,last});
      else{prior.end=x;prior.top=Math.min(top,prior.top);prior.last=Math.max(last,prior.last)}
    }
    if(runs.length!==n||runs.some(o=>o.last-o.top+1<h*.78||o.end-o.x+1>h*1.4))return false;
    const gaps=runs.slice(1).map((k,i)=>k.x-runs[i].end-1).sort((a,b)=>a-b);
    return gaps[0]>=Math.max(2,h*.13)&&gaps[Math.floor(gaps.length/2)]>=h*.24&&gaps.at(-1)<h*.9;
  }
  return Object.freeze({parts,division,underlined,headline,pigment,spaced});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteWordGap;
