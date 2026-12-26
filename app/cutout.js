'use strict';
// Separate small high-contrast glyphs from a photographic background. The
// original stays immutable. The saved edit contains only a method identifier
// and the foreground. Reconstruct from the same source at its native scale.
const AnteMatte=(()=>{
  const clamp01=v=>Math.max(0,Math.min(1,v));
  const min=(d,j)=>Math.min(d[j],d[j+1],d[j+2]);
  const max=(d,j)=>Math.max(d[j],d[j+1],d[j+2]);
  const percentile=(hist,count,f)=>{
    let n=0;
    for(let k=0;k<256;k++)if((n+=hist[k])>=count*f)return k;
    return 255;
  };
  // A dark label on a tinted gradient may be far from pure black. Use
  // repeated local ink colors only where both axes predict the same ground.
  // Preserve multicolor icons and solve each antialiased edge separately.
  function smoothMark(d,w,h,s){
    const pad=2*s,W=w+2*pad,n=w*h;
    if(w>325*s||h>74*s||w*h<144*s*s)return;
    const at=(x,y)=>4*((y+pad)*W+x+pad);
    const bg=new Uint8ClampedArray(4*n),dist=new Uint8Array(n);
    const counts=new Map();
    let middle=0,core=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x,j=i*4,p=at(x,y);
      const l=at(-1,y),r=at(w,y),t=at(x,-1),b=at(x,h);
      const u=(x+1)/(w+1),v=(y+1)/(h+1);
      let delta=0;
      for(let k=0;k<3;k++){
        const horizontal=d[l+k]+(d[r+k]-d[l+k])*u;
        const vertical=d[t+k]+(d[b+k]-d[t+k])*v;
        if(Math.abs(horizontal-vertical)>7)return;
        bg[j+k]=(horizontal+vertical)*.5;
        delta=Math.max(delta,Math.abs(d[p+k]-bg[j+k]));
      }
      bg[j+3]=255;dist[i]=delta;
      if(delta<=5)continue;
      if(x===0||y===0||x===w-1||y===h-1)return;
      middle++;
      if(delta<50)continue;
      core++;
      const color=d[p]<<16|d[p+1]<<8|d[p+2];
      counts.set(color,(counts.get(color)||0)+1);
    }
    if(middle>n*.52||core<n*.04||core<12*s*s)return;
    const common=Array.from(counts).filter(([,n])=>n>=core*.08).sort((a,b)=>b[1]-a[1]).slice(0,4);
    let palette=common.map(([v])=>[v>>16,(v>>8)&255,v&255]);
    if(!common.length||common.reduce((n,a)=>n+a[1],0)<core*.40){
      // Very thin text on a shaded header may have no repeated solid
      // color. Require all visible strokes to fit the same neutral ink.
      if(h>36*s||middle>n*.32||w<h*1.2)return;
      let peak=0,face;
      for(let i=0;i<n;i++)if(dist[i]>peak){
        const p=at(i%w,Math.floor(i/w));
        face=[d[p],d[p+1],d[p+2]];peak=dist[i];
      }
      if(peak<90||Math.max(...face)-Math.min(...face)>6)return;
      let strong=0;
      for(let i=0;i<n;i++)if(dist[i]>5){
        const j=i*4,p=at(i%w,Math.floor(i/w));
        let low=1,high=0;
        for(let k=0;k<3;k++){
          const span=face[k]-bg[j+k];
          if(Math.abs(span)<60)return;
          const a=(d[p+k]-bg[j+k])/span;
          low=Math.min(low,a);high=Math.max(high,a);
        }
        if(low<0||high>1.045||high-low>.052)return;
        if(low>.65)strong++;
      }
      if(strong<core*.18)return;
      palette=[face];
    }
    const fg=new Uint8ClampedArray(4*n),patch=new Uint8ClampedArray(4*n);
    for(let i=0;i<n;i++){
      const j=4*i,p=at(i%w,Math.floor(i/w));
      patch[j+3]=255;
      for(let k=0;k<3;k++)patch[j+k]=d[p+k];
      if(dist[i]<=5)continue;
      let best=Infinity,alpha=0,color;
      for(const face of palette){
        let num=0,den=0;
        for(let k=0;k<3;k++){
          const span=face[k]-bg[j+k];
          num+=span*(d[p+k]-bg[j+k]);den+=span*span;
        }
        if(den<36)continue;
        const a=clamp01(num/den);
        let error=0;
        for(let k=0;k<3;k++)error=Math.max(error,Math.abs(d[p+k]-bg[j+k]*(1-a)-face[k]*a));
        if(error<best){best=error;alpha=a;color=face}
      }
      // A small opaque detail can be surrounded by a second ink, e.g. a
      // number in a badge. Never recolor it to the dominant foreground.
      if(!color||best>4||alpha<.02){
        if(dist[i]<32)return;
        alpha=1;color=d.subarray(p,p+3);
      }
      fg[j+3]=Math.round(255*alpha);
      for(let k=0;k<3;k++){
        patch[j+k]=bg[j+k];
        fg[j+k]=alpha===1?color[k]:bg[j+k]+(d[p+k]-bg[j+k])*255/fg[j+3];
      }
    }
    return {fg,patch,ink:'#'+palette[0].map(v=>v.toString(16).padStart(2,'0')).join('')};
  }
  // The two validated line glyphs have a known footprint. Interpolate over
  // each thin stroke locally, keeping the paper between strokes untouched.
  // Refuse multi-colour or ambiguous edges. Never use a rectangular patch
  // over a photograph when this estimate fails.
  function strokes(d,w,h,s,mode){
    const bars=mode==='bars',r=Math.floor((w/s-6)/2),c=(r+2.5)*s;
    if(w%s||h%s||w>42*s||h>34*s||w<14*s||h<10*s||!bars&&(w!==h||r<5||r>13))return;
    const W=w+4*s,at=(x,y)=>4*((y+2*s)*W+x+2*s);
    const n=w*h,patch=new Uint8ClampedArray(n*4),fg=new Uint8ClampedArray(n*4);
    const mask=new Uint8Array(n);
    for(let i=3;i<d.length;i+=4)if(d[i]!==255)return;
    let count=0;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const j=at(u,v),i=v*w+u;
      patch.set(d.subarray(j,j+4),4*i);
      if(u<2*s||u>=w-2*s||v<2*s||v>=h-2*s)continue;
      const dx=u+.5-c,dy=v+.5-c;
      if(bars?v<4*s||v>=h-4*s:
        Math.abs(Math.hypot(dx,dy)-r*s)<1.45*s||dx>r*.48*s&&dy>r*.48*s&&Math.abs(dx-dy)<2.1*s){
        mask[i]=1;count++;
      }
    }
    const paper=new Float32Array(n*3);
    let peaks=0,troughs=0,affected=0,conflict=0;
    for(let v=2*s;v<h-2*s;v++)for(let u=2*s;u<w-2*s;u++){
      const i=v*w+u;
      if(!mask[i])continue;
      let best=Infinity;
      for(const [dx,dy] of bars?[[0,1]]:[[0,1],[1,0],[1,1],[-1,1]]){
        const clean=dir=>{
          let t=dir;
          while(mask[(v+t*dy)*w+u+t*dx])t+=dir;
          return t;
        };
        const lo=clean(-1),hi=clean(1);
        if(hi-lo>8*s)continue;
        const p=at(u+lo*dx,v+lo*dy),q=at(u+hi*dx,v+hi*dy);
        const gap=Math.max(Math.abs(d[p]-d[q]),Math.abs(d[p+1]-d[q+1]),Math.abs(d[p+2]-d[q+2]));
        const cost=(hi-lo)*(dx&&dy?1.4:1)+gap*.12*s;
        if(cost>=best)continue;
        best=cost;
        for(let k=0;k<3;k++)paper[3*i+k]=(d[p+k]*hi-d[q+k]*lo)/(hi-lo);
      }
      if(!Number.isFinite(best)||best>11*s)return;
      const delta=patch[4*i+1]-paper[3*i+1];
      if(delta>7)peaks++;else if(delta< -7)troughs++;
    }
    const white=peaks>troughs,sign=white?1:-1;
    if(Math.min(peaks,troughs)>.19*count||Math.max(peaks,troughs)<count*(bars?.57:.20))return;
    for(let i=0;i<n;i++){
      if(!mask[i])continue;
      const j=i*4,p=i*3;
      const delta=sign*(patch[j+1]-paper[p+1]);
      if(delta<4)continue;
      let alpha=0;
      for(let k=0;k<3;k++){
        const diff=patch[j+k]-paper[p+k];
        if(sign*diff < -4)conflict++;
        if(diff!==0)alpha=Math.max(alpha,diff/((diff<0?-paper[p+k]:255-paper[p+k])||1));
      }
      if(alpha<.008)continue;
      fg[j+3]=Math.ceil(255*alpha);
      for(let k=0;k<3;k++){
        const ink=patch[j+k];
        patch[j+k]=paper[p+k];
        fg[j+k]=patch[j+k]+(ink-patch[j+k])*255/fg[j+3];
      }
      affected++;
    }
    if(affected<count*(bars?.68:.24)||conflict>count*.12)return;
    return {fg,patch,ink:white?'#ffffff':'#000000'};
  }
  // White type on a saturated color can have a brighter green channel
  // behind it than a neutral midtone. A single luminance threshold may
  // then choose the wrong ink. Fit only short, high-confidence runs
  // where both edges independently support the same tinted ground.
  function lightLetters(d,w,h,s){
    if(![1,2].includes(s)||w>258*s||w<h*1.35||h>36*s||h<7*s)return;
    const pad=2*s,W=w+2*pad,H=h+2*pad;
    if(d.length!==W*H*4)return;
    const at=(x,y)=>4*((y+pad)*W+x+pad),n=w*h;
    const lo=[255,255,255],hi=[0,0,0];
    for(let v=-pad;v<h+pad;v++)for(let u=-pad;u<w+pad;u++){
      const p=at(u,v);
      if(d[p+3]!==255)return;
      if(u>=0&&u<w&&v>=0&&v<h)continue;
      for(let c=0;c<3;c++){
        lo[c]=Math.min(lo[c],d[p+c]);hi[c]=Math.max(hi[c],d[p+c]);
      }
    }
    if(hi.some((x,i)=>x-lo[i]>32)||Math.max(...lo)-Math.min(...hi)<60||
       Math.min(...hi)>155||Math.max(...hi)>244)return;
    const fg=new Uint8ClampedArray(4*n),patch=new Uint8ClampedArray(4*n);
    let peak=0,count=0,runs=0,last=false;
    for(let u=0;u<w;u++){
      const top=at(u,-1),bottom=at(u,h);
      let col=false;
      for(let v=0;v<h;v++){
        const i=at(u,v),j=4*(v*w+u),f=(v+1)/(h+1);
        let dot=0,norm=0;
        patch[j+3]=255;
        for(let c=0;c<3;c++){
          const a=d[top+c],b=d[bottom+c];
          if(Math.abs(a-b)>22)return;
          const background=patch[j+c]=Math.round(a+(b-a)*f);
          const span=255-background;
          dot+=(d[i+c]-background)*span;norm+=span*span;
        }
        const amount=clamp01(dot/norm);
        let alpha=amount;
        for(let c=0;c<3;c++){
          const delta=d[i+c]-patch[j+c];
          const span=255-patch[j+c];
          if(Math.abs(delta-span*amount)>7)return;
          if(delta)alpha=Math.max(alpha,delta/(delta<0?-patch[j+c]:span));
        }
        if(amount<.024){
          for(let c=0;c<3;c++)patch[j+c]=d[i+c];
          continue;
        }
        if(amount>.84){peak++;col=true}
        if(amount>.22)count++;
        fg[j+3]=Math.ceil(alpha*255);
        for(let c=0;c<3;c++)fg[j+c]=patch[j+c]+(d[i+c]-patch[j+c])*255/fg[j+3];
      }
      if(col&&!last)runs++;
      last=col;
    }
    if(runs<3||peak<Math.max(6*s,n*.016)||count<n*.075||count>n*.5)return;
    return {fg,patch,ink:'#ffffff'};
  }
  // A rule joins the columns of otherwise separated glyphs. Re-measure
  // it in physical pixels. No neighboring ink, gradient or colored icon
  // can be explained as part of this one-color, detached underline.
  function captionRule(pixels,w,h,s,base){
    const ink=(x,y)=>{const j=4*(y*w+x);return pixels[j]!==base[0]||pixels[j+1]!==base[1]||pixels[j+2]!==base[2]};
    const rows=Array.from({length:h},(_,y)=>{
      let l=w,r=-1,n=0;
      for(let x=0;x<w;x++)if(ink(x,y)){l=Math.min(l,x);r=x;n++}
      return {l,r,n,y};
    }).filter(row=>row.n);
    const end=rows.at(-1);
    if(!end||end.n<w-6*s||end.n!==end.r-end.l+1)return false;
    let line=end;
    while(rows.length&&rows.at(-1).y>=line.y-1){
      const row=rows.pop();
      if(row.n!==end.n||row.l!==end.l||row.r!==end.r||end.y-row.y>=3*s)return false;
      line=row;
    }
    if(rows.length<5*s||rows.at(-1).y-rows[0].y+1!==rows.length||
       line.y-rows.at(-1).y-1<2*s||line.y-rows.at(-1).y>18*s||
       Math.abs(Math.min(...rows.map(r=>r.l))-line.l)>2*s||
       Math.abs(Math.max(...rows.map(r=>r.r))-line.r)>2*s)return false;
    const color=pixels.subarray(4*(line.y*w+line.l),4*(line.y*w+line.l)+3);
    const span=Array.from(color,(v,i)=>v-base[i]);
    const k=span.map(Math.abs).indexOf(Math.max(...span.map(Math.abs)));
    if(Math.abs(span[k])<65)return false;
    let runs=0,last=false,solid=0;
    for(let x=0;x<w;x++){
      let seen=false;
      for(let y=0;y<h;y++)if(ink(x,y)){
        const j=4*(y*w+x),alpha=(pixels[j+k]-base[k])/span[k];
        if(y>=line.y&&alpha!==1||alpha<0||alpha>1)return false;
        for(let c=0;c<3;c++)if(Math.abs(pixels[j+c]-base[c]-alpha*span[c])>1.5)return false;
        if(y<line.y){
          if(alpha>.15)seen=true;
          if(alpha===1)solid++;
        }
      }
      if(seen&&!last)runs++;
      last=seen;
    }
    return runs>=3&&solid>=6*s*s;
  }
  // Composite artwork on a uniform strip can have both neutral letters
  // and saturated strokes. A single black/white threshold drops the latter.
  // Require a clean outside and inside ring and an open gap between parts.
  // Keep this method distinct so that older 'mark' patches are reproducible.
  function flatMark(d,w,h,s,gaps,mode='flatMark',adjacent=false){
    const pad=2*s,W=w+2*pad,H=h+2*pad,n=w*h;
    const symbol=mode==='flatSymbol',group=mode==='flatGroup';
    if(![1,2].includes(s)||w<14*s||w>384*s||h<7*s||n>300000||
       !Number.isInteger(w)||!Number.isInteger(h)||d.length!==4*W*H)return;
    if(group){
      if(w>232*s||h>304*s||w<h*.5||w>h*1.9)return;
    }else if(symbol){
      if(w>68*s||h>68*s||h<14*s||w<h*.52||w>h*1.85)return;
    }else if(h>76*s||w<h*1.25)return;
    const lo=[255,255,255],hi=[0,0,0];
    for(let y=-pad;y<h+pad;y++)for(let x=-pad;x<w+pad;x++){
      // An adjacent icon can start in the second outside column. Keep
      // one point of clean paper outside and the whole inside perimeter.
      if(group&&adjacent&&(x< -s||x>=w+s))continue;
      const j=((y+pad)*W+x+pad)*4;
      if(d[j+3]!==255)return;
      if(x>0&&x<w-1&&y>0&&y<h-1)continue;
      for(let k=0;k<3;k++){
        lo[k]=Math.min(lo[k],d[j+k]);hi[k]=Math.max(hi[k],d[j+k]);
        if(hi[k]-lo[k]>(group&&!adjacent?0:1))return;
      }
    }
    const fg=new Uint8ClampedArray(n*4),patch=new Uint8ClampedArray(n*4);
    // A small isolated mark between two OCR words may belong to
    // neither. Leave it on the original, including its antialiasing.
    const outside=new Uint8Array(w);
    for(const [l,r] of gaps||[]){
      const empty=x=>{
        for(let y=0;y<h;y++){
          const j=4*((y+pad)*W+x+pad);
          for(let k=0;k<3;k++)if(d[j+k]<lo[k]||d[j+k]>hi[k])return false;
        }
        return true;
      };
      let a=l*s,b=r*s-1;
      while(a<b&&!empty(a))a++;
      while(b>a&&!empty(b))b--;
      if(b-a>1)outside.fill(1,a+1,b);
    }
    const columns=new Uint8Array(w),colors=new Map();
    let area=0,core=0,peak=0,color=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=4*(y*w+x),p=4*((y+pad)*W+x+pad);
      let delta=0;
      for(let k=0;k<3;k++){
        const value=d[p+k];
        patch[j+k]=value;
        delta=Math.max(delta,value-hi[k],lo[k]-value);
      }
      patch[j+3]=255;
      if(!delta||outside[x])continue;
      if(++area>n*(group?.8:symbol?.94:.55))return;
      if(delta>15)columns[x]=1;
      if(delta>=48){
        core++;
        const rgb=d[p]<<16|d[p+1]<<8|d[p+2];
        colors.set(rgb,(colors.get(rgb)||0)+1);
        if(delta>peak){color=rgb;peak=delta}
      }
    }
    if(peak<65||core<Math.max(12*s*s,n*.025)||area>core*(group?8:3.5))return;
    let runs=0;
    for(let x=0;x<w;x++)if(columns[x]&&!columns[x-1])runs++;
    if(mode==='flatRule'){
      if(lo.some((v,k)=>hi[k]!==v)||!captionRule(patch,w,h,s,lo))return;
    }else if(!group&&(!symbol&&runs<2||symbol&&(core<n*.18||colors.size<2)))return;
    // Favor a repeated measured pigment (e.g. a blue logo beside gray
    // copy). Otherwise derive the least opaque color reproducing this RGB.
    const palette=Array.from(colors).filter(([,n])=>n>=Math.max(4*s*s,core*.025))
      .sort((a,b)=>b[1]-a[1]).slice(0,6).map(([v])=>[v>>16,(v>>8)&255,v&255]);
    const channels=[0,1,2];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      if(outside[x])continue;
      const j=4*(y*w+x);
      const bg=4*((y+pad)*W+pad-1);
      let alpha=0;
      for(let k=0;k<3;k++){
        const a=patch[j+k],b=d[bg+k];
        if(a<lo[k]||a>hi[k])alpha=Math.max(alpha,(a-b)/(a<b?-b:255-b));
      }
      if(!alpha)continue;
      let best=2;
      for(const ref of palette){
        let dot=0,norm=0;
        for(let k=0;k<3;k++){
          const v=ref[k]-d[bg+k];dot+=v*(patch[j+k]-d[bg+k]);norm+=v*v;
        }
        const a=norm&&dot/norm;
        if(a<alpha-.001||a>1.002)continue;
        const e=Math.max(...channels.map(k=>Math.abs(d[bg+k]*(1-a)+ref[k]*a-patch[j+k])));
        // A repeated edge shade can be an exact but opaque match.
        // Prefer a dominant pigment when it already fits within raster
        // quantization, retaining translucency on another background.
        if(e<best){
          best=e;alpha=Math.max(alpha,clamp01(a));
          if(e<1.55)break;
        }
      }
      fg[j+3]=Math.ceil(255*alpha);
      for(let k=0;k<3;k++){
        const b=d[bg+k];
        fg[j+k]=b+(patch[j+k]-b)*255/fg[j+3];patch[j+k]=b;
      }
    }
    return {fg,patch,ink:'#'+color.toString(16).padStart(6,'0')};
  }
  // A thin, single-color icon on truly uniform paper. A repeated partially
  // covered pixel is common on diagonals. Fit the strongest supported color
  // and retain subpixel coverage instead of interpreting that shade as ink.
  // This is a distinct method so existing documents keep their old pixels.
  function thinInk(d,w,h,s){
    if(![1,2].includes(s)||!Number.isInteger(w)||!Number.isInteger(h)||
       w<7*s||h<8*s||w>40*s||h>40*s)return;
    const pad=2*s,W=w+2*pad,H=h+2*pad,n=w*h;
    if(d.length!==4*W*H)return;
    const at=(x,y)=>4*((y+pad)*W+x+pad);
    const delta=i=>Math.max(Math.abs(d[i]-d[0]),Math.abs(d[i+1]-d[1]),Math.abs(d[i+2]-d[2]));
    let index=0,peak=0,marked=0;
    for(let y=-pad;y<h+pad;y++)for(let x=-pad;x<w+pad;x++){
      const i=at(x,y);
      if(d[i+3]!==255)return;
      const a=delta(i);
      if(!a)continue;
      // Require blank source pixels on all sides, including inside the lift.
      if(x<=0||y<=0||x>=w-1||y>=h-1)return;
      if(a>peak){peak=a;index=i}
      if(a>4)marked++;
    }
    if(peak<54||marked<Math.max(10*s*s,n*.045)||marked>n*.50)return;
    const rgb=[d[index],d[index+1],d[index+2]];
    const span=rgb.map((v,i)=>v-d[i]),power=span.reduce((a,b)=>a+b*b,0);
    const fg=new Uint8ClampedArray(4*n),patch=new Uint8ClampedArray(4*n);
    let solid=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=at(x,y),j=4*(y*w+x);
      for(let k=0;k<3;k++)patch[j+k]=d[k];
      patch[j+3]=255;
      if(!delta(i))continue;
      let projection=0;
      for(let k=0;k<3;k++)projection+=(d[i+k]-d[k])*span[k];
      const alpha=clamp01(projection/power);
      if(alpha>.985)solid++;
      for(let k=0;k<3;k++){
        if(Math.abs(d[i+k]-d[k]-alpha*span[k])>2.1)return;
        fg[j+k]=rgb[k];
      }
      fg[j+3]=Math.round(alpha*255);
    }
    if(solid<Math.max(3*s*s,marked*.06))return;
    return {fg,patch,ink:'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('')};
  }
  function separate(d,w,h,s,mode){
    if(mode==='thinInk')return thinInk(d,w,h,s);
    if(mode==='flatMark'||mode==='flatRule'||mode==='flatSymbol'||mode==='flatGroup')return flatMark(d,w,h,s,null,mode);
    return measured(d,w,h,s,mode)||(mode==='letters'?lightLetters(d,w,h,s):undefined);
  }
  function measured(d,w,h,s,mode){
    // Two outside samples on each side. Reject clipped controls and
    // alpha instead of inventing an invisible continuation.
    const pad=2*s,W=w+2*pad,H=h+2*pad,n=w*h;
    if(![1,2].includes(s)||d.length!==4*W*H||w<6*s||h<5*s||n>300000)return;
    if(mode==='lens'||mode==='bars')return strokes(d,w,h,s,mode);
    const disk=mode==='disk',panel=mode==='panel';
    if(disk&&(w!==h||w>80*s)||panel&&(w<h||w<28*s||h<12*s))return;
    let edge=0,total=0;
    for(let j=0;j<d.length;j+=4){
      if(d[j+3]!==255)return;
      const i=j/4,u=i%W-pad,v=Math.floor(i/W)-pad;
      if(u<0||u>=w||v<0||v>=h){total+=d[j+1];edge++}
    }
    const dark=total>edge*128,tone=new Uint8Array(W*H);
    const hist=new Int32Array(256),outer=new Int32Array(256);
    const lo=[255,255,255],hi=[0,0,0];
    const at=(x,y)=>(y+pad)*W+x+pad;
    for(let i=0;i<W*H;i++){
      const j=4*i,u=i%W-pad,v=Math.floor(i/W)-pad;
      tone[i]=dark?255-max(d,j):min(d,j);
      if(u<0||u>=w||v<0||v>=h){
        outer[tone[i]]++;
        for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],d[j+k]);hi[k]=Math.max(hi[k],d[j+k])}
      }else hist[tone[i]]++;
    }
    const edge95=percentile(outer,edge,.95),peak=percentile(hist,n,disk?.997:.991);
    if(mode==='mark'&&hi.every((v,k)=>v-lo[k]<=22)&&
        (peak<181||edge95>peak*.35||Math.max(...lo)-Math.min(...hi)>40)){
      const tinted=smoothMark(d,w,h,s);
      if(tinted)return tinted;
      // A bright secondary ink on a saturated surface can pass the
      // white-on-dark test even when the colored parts are clipped.
      const clipped=(x,y,dx,dy)=>{
        const p=at(x,y)*4,q=at(x+dx,y+dy)*4;
        return Math.max(Math.abs(d[p]-d[q]),Math.abs(d[p+1]-d[q+1]),Math.abs(d[p+2]-d[q+2]))>42;
      };
      for(let x=0;x<w;x++)if(clipped(x,0,0,-1)||clipped(x,h-1,0,1))return;
      for(let y=0;y<h;y++)if(clipped(0,y,-1,0)||clipped(w-1,y,1,0))return;
    }
    if(peak<150||peak-edge95<86)return;
    const soft=hi.every((v,k)=>v-lo[k]<=36);
    if((panel||disk)&&!soft)return;
    // A strong second edge crossing the crop cannot be distinguished
    // reliably from the strokes. Reject it even if the absolute peak is white.
    if(!panel&&!disk&&(edge95>peak*.35||hi.some((v,k)=>v-lo[k]>peak*.44)))return;
    const threshold=Math.max(84,edge95+(peak-edge95)*.36);
    if(percentile(outer,edge,.995)>threshold)return;
    const patch=new Uint8ClampedArray(n*4),fg=new Uint8ClampedArray(n*4);
    const mark=new Uint8Array(W*H);
    let core=0,runs=0,previous=false;
    for(let x=0;x<w;x++){
      let any=false;
      for(let y=0;y<h;y++){
        const i=at(x,y),j=4*(y*w+x);
        for(let k=0;k<4;k++)patch[j+k]=d[4*i+k];
        if(tone[i]<threshold)continue;
        any=true;core++;
        for(let v=Math.max(0,y-s);v<=Math.min(h-1,y+s);v++)
          mark.fill(1,at(Math.max(0,x-s),v),at(Math.min(w,x+s+1),v));
      }
      if(any&&!previous)runs++;
      previous=any;
    }
    if(core<Math.max(6*s*s,n*(disk?.003:.006))||!panel&&core>n*.5)return;
    if(mode==='letters'&&(runs<3||core>n*.38))return;
    if(panel){
      // A closed light frame or fill on all four sides. A photo highlight
      // and the lettering inside a borderless button are not sufficient.
      function side(start,step,length){
        let hits=0;
        for(let j=0;j<length;j++)if(tone[start+step*j]>=threshold)hits++;
        return hits>=length*.77;
      }
      const closed=side(at(0,0),1,w)&&side(at(0,h-1),1,w)&&
        side(at(0,0),W,h)&&side(at(w-1,0),W,h);
      if(!closed){
        // Rounded solid controls can lose the two corners on each
        // short side. Require four uninterrupted edge segments with
        // balanced ends and a second, fully closed ring just inside.
        if(core<n*.84||h<18*s||w<h*1.25)return;
        const inset=Math.min(8*s,Math.floor(h*.2));
        function rounded(start,step,inward,length){
          let from=0,to=length-1;
          while(from<length&&tone[start+step*from]<threshold)from++;
          while(to>=0&&tone[start+step*to]<threshold)to--;
          if(from>inset||length-1-to>inset||Math.abs(from+to-length+1)>2*s)return false;
          for(let i=from;i<=to;i++)if(tone[start+i*step]<threshold)return false;
          for(let i=inset;i<length-inset;i++)
            if(tone[start+i*step+inward*2*s]<threshold)return false;
          return true;
        }
        if(!rounded(at(0,0),1,W,w)||!rounded(at(0,h-1),1,-W,w)||
           !rounded(at(0,0),W,1,h)||!rounded(at(w-1,0),W,-1,h))return;
      }
    }
    const solid=panel&&core>n*.8;
    if(panel&&!solid&&core>n*.35)return;
    // Thin ink uses short opposing pairs. A solid face or a translucent
    // disk hides the entire interior, so only the outside ring is trusted.
    const plate=disk||solid;
    const sums=new Float32Array(n*4);
    function sweep(x,y,dx,dy,length){
      const stride=dy*W+dx,step=dy*w+dx,start=at(x,y),base=y*w+x;
      for(let t=0;t<length;){
        if(!plate&&!mark[start+t*stride]){t++;continue}
        const l=t-1;
        while(t<length&&(plate||mark[start+t*stride]))t++;
        const left=(start+l*stride)*4,right=(start+t*stride)*4;
        for(let z=l+1;z<t;z++){
          const j=(base+z*step)*4,u=(z-l)/(t-l);
          const diff=Math.max(Math.abs(d[left]-d[right]),Math.abs(d[left+1]-d[right+1]),
            Math.abs(d[left+2]-d[right+2]));
          const weight=1/((z-l)*(t-z)*(plate?1:1+(diff/24)**2));
          for(let k=0;k<3;k++)sums[j+k]+=weight*((1-u)*d[left+k]+u*d[right+k]);
          sums[j+3]+=weight;
        }
      }
    }
    for(let y=0;y<h;y++)sweep(0,y,1,0,w);
    for(let x=0;x<w;x++)sweep(x,0,0,1,h);
    // A dark glass fill is often nearly invisible on the source photo.
    // Infer a shared opacity from the inner disk, away from the arrow and
    // stroke. Don't infer each pixel's opacity independently from noise.
    let tint=0;
    if(disk){
      const samples=[];
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const r=Math.hypot(x+.5-w/2,y+.5-h/2);
        if(r>w/2-2*s||r<w*.18)continue;
        const j=(y*w+x)*4;
        let num=0,den=0;
        for(let k=0;k<3;k++){
          const b=sums[j+k]/sums[j+3],span=(dark?255:0)-b;
          den+=span*span;num+=(patch[j+k]-b)*span;
        }
        if(den>=150)samples.push(num/den);
      }
      if(samples.length<n*.23)return;
      samples.sort((a,b)=>a-b);
      const q=f=>samples[Math.floor(samples.length*f)];
      if(q(.75)-q(.25)>.17||q(.5)<-.04||q(.5)>.75)return;
      tint=clamp01(q(.5));
    }
    let affected=0,uncertain=0;
    const paper=new Float32Array(3);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=4*(y*w+x),i=at(x,y),weight=sums[j+3];
      if(!weight)continue;
      if(disk&&Math.hypot(x+.5-w/2,y+.5-h/2)>w/2+.5)continue;
      let num=0,den=0,delta=0;
      const face=dark?0:255;
      for(let k=0;k<3;k++){
        const b=paper[k]=sums[j+k]/weight,a=patch[j+k]-b;
        num+=a*(face-b);den+=(face-b)**2;delta=Math.max(delta,Math.abs(a));
      }
      const opaque=solid&&(Math.min(x,w-1-x)>=5*s||Math.min(y,h-1-y)>=5*s);
      if(delta<3&&!opaque&&!disk)continue;
      let alpha=clamp01(num/Math.max(1,den));
      if(opaque)alpha=1;
      if(disk){
        const filter=tint*clamp01(w/2+.5-Math.hypot(x+.5-w/2,y+.5-h/2));
        num=den=0;
        for(let k=0;k<3;k++){
          const b=paper[k]*(1-filter)+(255-face)*filter,span=face-b;
          num+=(patch[j+k]-b)*span;den+=span*span;
        }
        alpha=filter+(1-filter)*clamp01(num/Math.max(1,den));
      }
      if(alpha<.012)continue;
      let residual=0;
      if(!plate)for(let k=0;k<3;k++)
        residual=Math.max(residual,Math.abs(patch[j+k]-paper[k]*(1-alpha)-face*alpha));
      if(residual>Math.max(12,delta*.32)){
        if(tone[i]<threshold)continue;
        uncertain++;
      }
      if(!plate&&tone[i]<threshold&&delta<Math.max(3,edge95*.08))continue;
      affected++;
      // Solve for the minimum alpha that can reproduce the source over
      // this background. Keep antialiased edges free of their old matte.
      for(let k=0;k<3;k++){
        const a=patch[j+k]-paper[k];
        alpha=Math.max(alpha,a/((a<0?-paper[k]:255-paper[k])||1));
      }
      fg[j+3]=Math.ceil(255*alpha);
      for(let k=0;k<3;k++){
        const value=patch[j+k];
        patch[j+k]=paper[k];
        fg[j+k]=patch[j+k]+(value-patch[j+k])*255/fg[j+3];
      }
    }
    if(affected<core*.95||uncertain>core*.12)return;
    return {fg,patch,ink:dark?'#000000':'#ffffff'};
  }
  // A small filled action can have an open center. Require a smooth,
  // slowly changing field on all four sides and one repeated foreground.
  // If a stripe or second ink disagrees, keep the original cut decision.
  function shadedIcon(d,w,h,s){
    const p=2*s,W=w+2*p,H=h+2*p,n=w*h;
    if(![1,2].includes(s)||d.length!==4*W*H||Math.min(w,h)<10*s||
       Math.max(w,h)>56*s||w>h*1.6||h>w*1.6)return;
    const centerX=(W-1)/2,centerY=(H-1)/2;
    const sum=[0,0,0],u=[0,0,0],v=[0,0,0],colors=new Map();
    let count=0,xx=0,yy=0,peak=0,ink;
    // The ring is symmetric around both axes. Least squares on it gives
    // independent horizontal and vertical slopes for each channel.
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const i=4*(y*W+x);
      if(d[i+3]!==255)return;
      if(x>=p&&x<p+w&&y>=p&&y<p+h){
        const rgb=d[i]<<16|d[i+1]<<8|d[i+2];
        const votes=(colors.get(rgb)||0)+1;colors.set(rgb,votes);
        if(votes>peak){peak=votes;ink=rgb}
        continue;
      }
      const a=x-centerX,b=y-centerY;
      count++;xx+=a*a;yy+=b*b;
      for(let k=0;k<3;k++){
        sum[k]+=d[i+k];u[k]+=a*d[i+k];v[k]+=b*d[i+k];
      }
    }
    if(peak<n*.36||peak>n*.94)return;
    const face=[ink>>16,ink>>8&255,ink&255];
    let variation=0;
    for(let k=0;k<3;k++){
      sum[k]/=count;u[k]/=xx;v[k]/=yy;
      variation=Math.max(variation,Math.abs(u[k])*W+Math.abs(v[k])*H);
    }
    if(variation<1||variation>22||Math.max(...face.map((c,k)=>Math.abs(c-sum[k])))<60)return;
    const fg=new Uint8ClampedArray(4*n),patch=new Uint8ClampedArray(4*n);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const i=4*(y*W+x),j=4*((y-p)*w+x-p),edge=x<p||x>=w+p||y<p||y>=h+p;
      let num=0,den=0;
      for(let k=0;k<3;k++){
        const paper=sum[k]+(x-centerX)*u[k]+(y-centerY)*v[k];
        if(edge){
          if(Math.abs(paper-d[i+k])>1)return;
        }else{
          patch[j+k]=paper;
          const span=face[k]-paper;
          num+=(d[i+k]-paper)*span;den+=span*span;
        }
      }
      if(edge)continue;
      const alpha=clamp01(num/den);
      for(let k=0;k<3;k++){
        if(Math.abs(d[i+k]-face[k]*alpha-patch[j+k]*(1-alpha))>2.5)return;
        fg[j+k]=face[k];
      }
      fg[j+3]=Math.round(alpha*255);
      patch[j+3]=255;
    }
    // Preserve interior shades of the icon as painted detail. Only
    // its outer contour or an opening onto the field can be translucent.
    // A detached speck, even of the same ink, is not evidence that it
    // belongs to the button. Do not reconstruct across separate marks.
    const visible=i=>fg[4*i+3]>4;
    const queue=new Int32Array(n),seen=new Uint8Array(n);
    let head=0,tail=0;
    function add(i){
      if(!seen[i]&&visible(i)){queue[tail++]=i;seen[i]=1}
    }
    for(let i=0;i<n&&!tail;i++)add(i);
    while(head<tail){
      const i=queue[head++];
      if(i%w)add(i-1);
      if(i%w<w-1)add(i+1);
      if(i>=w)add(i-w);
      if(i<n-w)add(i+w);
    }
    for(let i=0;i<n;i++)if(visible(i)&&!seen[i])return;
    const edgeMask=new Uint8Array(n);
    for(let i=0;i<n;i++){
      if(!visible(i)||fg[4*i+3]===255)continue;
      const x=i%w,y=Math.floor(i/w);
      // The last row of a tapered or curved edge can occupy two
      // physical pixels. Require a decreasing ramp toward the field.
      for(let v=-1;v<=1&&!edgeMask[i];v++)for(let u=-1;u<=1;u++){
        const k=v*w+u;
        if(!visible(i+k)||fg[4*(i+k)+3]<fg[4*i+3]&&
           (x+2*u<0||x+2*u>=w||y+2*v<0||y+2*v>=h||!visible(i+2*k))){
          edgeMask[i]=1;break;
        }
      }
    }
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const j=4*(y*w+x);
      if(fg[j+3]<=4||fg[j+3]===255)continue;
      if(!edgeMask[y*w+x]){
        const i=4*((y+p)*W+x+p);
        for(let k=0;k<4;k++)fg[j+k]=d[i+k];
      }
    }
    return {fg,patch,ink:'#'+ink.toString(16).padStart(6,'0')};
  }
  function render(img,a,s,mode,foreground=true,compact=false){
    if(!mode||a.w*a.h*s*s>300000||![a.x,a.y,a.w,a.h].every(Number.isInteger))return;
    const w=a.w*s,h=a.h*s,p=2*s,x=a.x*s-p,y=a.y*s-p;
    if(x<0||y<0||x+w+2*p>img.naturalWidth||y+h+2*p>img.naturalHeight)return;
    const c=document.createElement('canvas');c.width=w+2*p;c.height=h+2*p;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,x,y,c.width,c.height,0,0,c.width,c.height);
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;
    // Resolve existing mattes first so old edits reopen identically.
    let existing=mode==='flatMark'||mode==='flatGroup'?
      flatMark(pixels,w,h,s,a.wordGaps,mode,a.stripIcon):separate(pixels,w,h,s,mode);
    if(mode==='flatMark'&&!a.wordGaps&&(a.underlined||!existing&&a.matte==='flatMark')){
      existing=separate(pixels,w,h,s,'flatRule');
    }
    // An older panel matte belongs to full controls. Do not newly
    // promote an already movable icon as a solid panel.
    if(existing&&compact&&mode==='panel')return;
    const m=existing||((!foreground||compact)&&(mode==='mark'||mode==='panel')&&
      shadedIcon(pixels,w,h,s));
    if(!m)return;
    c.width=w;c.height=h;
    let url;
    if(foreground){ctx.putImageData(new ImageData(m.fg,w,h),0,0);url=c.toDataURL()}
    ctx.putImageData(new ImageData(m.patch,w,h),0,0);
    return {patch:c,url,ink:m.ink,...(mode==='flatGroup'?{
      fill:'#'+Array.from(pixels.slice(p*4,p*4+3),v=>v.toString(16).padStart(2,'0')).join('')
    }:{})};
  }
  // A filled button may contain letters the same color as the outside
  // background. Only the transparency reachable from its outer edge is air.
  // A sparse outline must keep its open center.
  function enclosed(d,w,h){
    const n=w*h;
    if(n<48||n>1600000||d.length!==4*n||!Number.isInteger(w)||!Number.isInteger(h))return;
    let count=0;
    for(let j=3;j<d.length;j+=4)if(d[j])count++;
    if(count<n*.41)return 'outline';
    if(count<n*.59)return;
    const seen=new Uint8Array(n),queue=new Int32Array(n);
    let start=0,end=0;
    const add=i=>{if(!d[i*4+3]&&!seen[i]){seen[i]=1;queue[end++]=i}};
    for(let x=0;x<w;x++){add(x);add(n-w+x)}
    for(let y=0;y<h;y++){add(w*y);add(w*y+w-1)}
    while(start<end){
      const i=queue[start++],x=i%w;
      if(x)add(i-1);if(x+1<w)add(i+1);if(i>=w)add(i-w);if(i<n-w)add(i+w);
    }
    for(let i=0;i<n;i++)if(!seen[i])d[i*4+3]=255;
    return 'filled';
  }
  // A Vision mask identifies the solid glyphs. The patch covers an extra
  // pixel for antialiasing. Rebuild that pixel's coverage from the observed
  // ink and the same repaired background used for the saved artwork.
  function wordPaper(d,w,h,mask,support){
    // A neighboring glyph or rule can be the nearest sample on one side
    // even on plain paper. Check a full-width top and bottom band and
    // fit the original ink including all the antialiased fringe pixels.
    const n=w*h;
    if(n>120000||w<6||h<6||d.length!==4*n||mask.length!==n||support.length!==n)return;
    const bg=d.slice(4*(w>>1),4*(w>>1)+3);
    const same=j=>d[j]===bg[0]&&d[j+1]===bg[1]&&d[j+2]===bg[2];
    let near=false;
    // A one-pixel rule can be inside the extra padding rather than
    // exactly on its edge. Look for unowned ink on either side.
    const margin=Math.min(9,Math.ceil(w*.16));
    for(let y=0;y<h&&!near;y++)for(let x=0;x<margin;x++){
      const l=y*w+x,r=(y+1)*w-1-x;
      if(!support[l]&&!same(4*l)||!support[r]&&!same(4*r)){near=true;break}
    }
    if(!near){
      // A measured word keeps one point of transparent padding. At
      // 1x the repair halo can reach the border, leaving no sample for
      // interpolation. Require an intact ring and uniform exposed paper.
      let touches=false;
      for(let i=0;i<n;i++){
        if(i<w||i>=n-w||i%w===0||i%w===w-1){
          if(mask[i]||!same(4*i))return;
          if(support[i])touches=true;
        }
        if(!mask[i]&&!same(4*i)){
          // The mask drops the last one-level antialiasing step.
          if(!support[i])return;
          for(let k=0;k<3;k++)if(Math.abs(d[i*4+k]-bg[k])>1)return;
        }
      }
      if(!touches)return;
    }
    let clear=0,edge=0,count=0,peak=0,ink;
    for(let y=0;y<h;y++){
      let blank=0;
      for(let x=0;x<w;x++){
        const i=y*w+x,j=4*i;
        if(d[j+3]!==255)return;
        if(same(j)){blank++;continue}
        if(y===0||y===h-1)edge++;
        if(!support[i]&&x>Math.max(5,w*.12)&&x<w-1-Math.max(5,w*.12))return;
        if(!mask[i])continue;
        count++;
        const delta=(d[j]-bg[0])**2+(d[j+1]-bg[1])**2+(d[j+2]-bg[2])**2;
        if(delta>peak){peak=delta;ink=d.slice(j,j+3)}
      }
      if(blank<w*.08)return;
      clear+=blank;
    }
    if(count<12||clear<n*.34||edge>w*.15||peak<3*42**2)return;
    let solid=0;
    for(let i=0;i<n;i++){
      const j=i*4;
      if(!support[i]||same(j))continue;
      const dot=(ink[0]-bg[0])*(d[j]-bg[0])+(ink[1]-bg[1])*(d[j+1]-bg[1])+(ink[2]-bg[2])*(d[j+2]-bg[2]);
      const a=dot/peak;
      if(a<-.006||a>1.01)return;
      if(a>.98&&mask[i])solid++;
      for(let k=0;k<3;k++)if(Math.abs(d[j+k]-bg[k]-(ink[k]-bg[k])*a)>3)return;
    }
    if(solid>=Math.max(3,count*.035))return bg;
  }
  // A tall sample may also see the line above. Disregard only ink at
  // least four points above the OCR word, separated by a flat strip or
  // by a visibly independent speck. The result limits the mask, never
  // the original background. No reference can be inferred on a photo.
  function upperLimit(d,w,h,s,vertical){
    const start=(h-1)*w*4,end=vertical-4*s;
    const blank=p=>d[p]===d[start]&&d[p+1]===d[start+1]&&d[p+2]===d[start+2]&&d[p+3]===255;
    let first=0,quiet=0;
    for(let v=0;v<end;v++){
      let clear=true;
      for(let p=v*w*4;p<(v+1)*w*4&&clear;p+=4)clear=blank(p);
      quiet=clear?quiet+1:0;
      if(quiet>=s)first=v+1;
    }
    if(first===end)return first;
    // A small mark can be level with a different letter's tip. Check
    // its own neighborhood before treating it as part of that tip.
    let left=w,right=0;
    const other=[];
    for(let v=first;v<end;v++){
      for(let u=0;u<w;u++){
        const p=(v*w+u)*4;
        if(blank(p))continue;
        if(d[p+3]!==255)return first;
        left=Math.min(left,u);right=Math.max(right,u+1);
        other.push(p);
      }
      if(!other.length)continue;
      if(v+1-first>3*s||right-left>3*s||left<=s||right>=w-s)return first;
      let clear=true;
      for(let u=left-s;u<right+s&&clear;u++)
        for(let y=v+1;y<=v+s&&clear;y++)clear=blank((y*w+u)*4);
      if(!clear)continue;
      if(right-left<=s&&v+1-first<=s)return v+1;
      // A larger mark must have a different hue from the word.
      let peak=0,ink=0;
      for(let p=w*vertical*4;p<(h-vertical)*w*4;p+=4){
        const square=(d[p]-d[start])**2+(d[p+1]-d[start+1])**2+(d[p+2]-d[start+2])**2;
        if(square>peak){peak=square;ink=p}
      }
      if(peak<95**2)return first;
      const channels=[0,1,2],color=channels.map(k=>d[ink+k]-d[start+k]);
      for(const p of other){
        const alpha=channels.reduce((n,k)=>n+color[k]*(d[p+k]-d[start+k]),0)/peak;
        if(channels.every(k=>Math.abs(d[p+k]-d[start+k]-color[k]*alpha)<30))return first;
      }
      return v+1;
    }
    return first;
  }
  // For an isolated caption, first measure the range of the texture
  // on every side. Retain weak pixels beside a strong stroke when they
  // escape that range in the same direction. On solid paper a taller
  // scan is reserved for strokes that actually cross the normal crop.
  function isolatedWord(d,w,h,s,overflow=false,letters='',guard=false,complete=false){
    const n=w*h,margin=3*s,edge=overflow?s:2*s,vertical=overflow?(guard?9:7)*s:margin;
    const heightHint=h-2*vertical;
    if(![1,2].includes(s)||w<21*s||heightHint<9*s||w>266*s||heightHint>64*s||w<(heightHint+2*margin)*1.33||
       n>74000||d.length!==4*n||w%s||h%s)return;
    const first=guard&&overflow?upperLimit(d,w,h,s,vertical):0;
    const lo=[255,255,255],hi=[0,0,0];
    for(let v=Math.max(0,first-s);v<h;v++)for(let u=0;u<w;u++){
      const p=4*(v*w+u);
      if(d[p+3]!==255)return;
      if(u>=edge&&u<w-edge&&v>=edge&&v<h-edge)continue;
      for(let k=0;k<3;k++){
        const c=d[p+k];
        lo[k]=Math.min(lo[k],c);hi[k]=Math.max(hi[k],c);
        if(hi[k]-lo[k]>30)return;
      }
    }
    if(overflow?hi.some((c,k)=>c!==lo[k]):hi.every((c,k)=>c-lo[k]<5))return;
    const core=new Uint8Array(n),weak=new Uint8Array(n);
    let count=0,light=0,dark=0,peak=0,pigment=0;
    for(let v=Math.max(first,edge);v<h-edge;v++)for(let u=edge;u<w-edge;u++){
      const i=v*w+u,p=i*4;
      let up=0,down=0;
      for(let k=0;k<3;k++){
        up=Math.max(up,d[p+k]-hi[k]);down=Math.max(down,lo[k]-d[p+k]);
      }
      const strength=Math.max(up,down);
      if(strength<=(overflow?1:5))continue;
      if(u===edge||v===edge||u===w-edge-1||v===h-edge-1)return;
      weak[i]=1;
      if(strength<50)continue;
      if(Math.min(up,down)>48)return;
      if(up>down)light++;else dark++;
      if(peak<strength){peak=strength;pigment=p}
      core[i]=1;count++;
    }
    if(peak<95||count<12*s*s||count<n*.032||count>n*.48||Math.min(light,dark)>count*.02)return;
    const covered=new Uint8Array(n);
    for(let i=0;i<n;i++)if(core[i]){
      const u=i%w,v=Math.floor(i/w),radius=2*s;
      // At 2x a tip can be three pixels from the edge while this
      // neighborhood is four pixels wide. Keep it inside its row.
      const x0=Math.max(0,u-radius),x1=Math.min(w,u+radius+1);
      for(let y=Math.max(0,v-radius);y<=Math.min(h-1,v+radius);y++)covered.fill(1,y*w+x0,y*w+x1);
    }
    let l=w,t=h,r=0,b=0,area=0;
    for(let i=0;i<n;i++)if(weak[i]){
      if(!covered[i])return;
      const u=i%w,v=Math.floor(i/w);
      l=Math.min(l,u);t=Math.min(t,v);r=Math.max(r,u+1);b=Math.max(b,v+1);area++;
    }
    if(r-l<(w-2*margin)*.68||b-t<heightHint*.54||area>count*2.85)return;
    if(overflow){
      const start=vertical-Math.ceil(heightHint/s*.13)*s;
      // A generic text rectangle can end inside the ink even when
      // the OCR crop plus its own padding would have covered it.
      if(t>=start&&b<=h-start&&!(complete&&guard))return;
      // Every newly included stroke must be a blend of the same ink
      // and paper. A connected shadow or a colored badge is not a tip.
      const ink=lo.map((c,k)=>d[pigment+k]-c);
      const power=ink.reduce((n,v)=>n+v*v,0);
      for(let i=0;i<n;i++)if(weak[i]){
        let alpha=0;
        for(let c=0;c<3;c++)alpha+=(d[i*4+c]-lo[c])*ink[c];
        alpha/=power;
        if(alpha<-.005||alpha>1.005)return;
        for(let c=0;c<3;c++)if(Math.abs(d[i*4+c]-lo[c]-ink[c]*alpha)>5)return;
      }
      // A raised i or j can have no path to the stem. Accept a single
      // compact component per corresponding letter only on solid paper.
      // Its lower edge must sit directly above a sustained ink column.
      const limit=Math.min(6*s,Math.ceil(heightHint*.30));
      function dotOnStem(left,right,top,base,solid,size){
        const dw=right-left,dh=base-top,mid=(left+right)/2;
        if(dw>limit||dh>limit||Math.min(dw,dh)<Math.ceil(1.5*s)||dw>dh*1.7||dh>dw*1.8||
           size<dw*dh*.5||solid<dw*dh*.35)return false;
        const floor=Math.min(b,base+Math.ceil(heightHint*.34)+1);
        for(let x=left;x<right;x++){
          if(Math.abs(x+.5-mid)>Math.max(s,dw*.33))continue;
          let y=base;
          while(y<floor&&!core[y*w+x])y++;
          if(y===base||y===floor)continue;
          const length=Math.max(3*s,Math.floor(heightHint*.26));
          let depth=0,narrow=0;
          for(;depth<length&&y+depth<b;depth++){
            const j=(y+depth)*w+x;
            if(!core[j])break;
            let a=x,bx=x;
            while(a>0&&core[j+a-x-1])a--;
            while(bx+1<w&&core[j+bx-x+1])bx++;
            if(bx-a+1<=2*limit)narrow++;
          }
          // Neighboring serifs sometimes meet for a single scanline.
          if(depth===length&&narrow>=length*.67)return true;
        }
        return false;
      }
      function raisedInk(){
        if(typeof letters!=='string'||!/^[a-z]{3,30}$/.test(letters))return false;
        // A dot inside or crossing the OCR band already belongs to its
        // letter. Count each component once, regardless of its scanlines.
        const seen=new Uint8Array(n),centers=[],floor=Math.min(b,vertical+Math.ceil(heightHint*.30));
        let outside=false;
        for(let seed=t*w;seed<floor*w;seed++){
          if(!weak[seed]||seen[seed])continue;
          const queue=[seed];seen[seed]=1;
          let left=w,right=0,top=h,base=0,solid=0;
          for(let k=0;k<queue.length;k++){
            const i=queue[k],x=i%w,y=Math.floor(i/w);
            left=Math.min(left,x);right=Math.max(right,x+1);
            top=Math.min(top,y);base=Math.max(base,y+1);
            if(core[i])solid++;
            for(const j of [i-w-1,i-w,i-w+1,i-1,i+1,i+w-1,i+w,i+w+1]){
              if(j<floor*w&&weak[j]&&!seen[j]){seen[j]=1;queue.push(j)}
            }
          }
          // A curved serif can lead sideways into a full-height stem.
          if(base===floor)continue;
          if(dotOnStem(left,right,top,base,solid,queue.length)){
            centers.push((left+right)/2);
            if(base<=vertical)outside=true;
          }else if(base<=vertical)return false;
        }
        if(!outside)return true;
        // Assign in reading order so the same letter cannot justify two
        // dots and an earlier ambiguous match cannot displace a neighbor.
        const dots=[...letters.matchAll(/[ij]/g)].map(m=>l+(m.index+.5)*(r-l)/letters.length);
        const tolerance=Math.max(2*s,(r-l)*.18);
        let index=0;
        for(const x of centers.sort((a,b)=>a-b)){
          while(index<dots.length&&dots[index]<x-tolerance)index++;
          if(index===dots.length||dots[index++]>x+tolerance)return false;
        }
        return true;
      }
      // Each recovered tip needs a path inward. A second line, accent
      // from a neighbor, or stray speck across a gap is not evidence.
      let checked=false;
      for(let v=t;v<b;v++){
        if(v>=vertical&&v<h-vertical)continue;
        const step=v<vertical?w:-w;
        // A serif can extend sideways over the stem. Require a
        // connection for each continuous run, not each pixel.
        for(let i=v*w+l;i<v*w+r;){
          if(!weak[i]){i++;continue}
          let linked=false;
          while(weak[i]){
            if(weak[i+step-1]||weak[i+step]||weak[i+step+1])linked=true;
            i++;
          }
          if(!linked){
            if(v>=vertical||(!checked&&!raisedInk()))return;
            checked=true;
          }
        }
      }
    }
    const x=Math.floor(l/s)-1,y=Math.floor(t/s)-1;
    const width=Math.ceil(r/s)-x+1,height=Math.ceil(b/s)-y+1;
    const mask=new Uint8Array(width*height*s*s);
    for(let v=0;v<height*s;v++){
      const p=(v+y*s)*w+x*s;
      mask.set(weak.subarray(p,p+width*s),v*width*s);
    }
    return {x,y,w:width,h:height,mask,color:Array.from(d.slice(pigment,pigment+3))};
  }
  // The first solid ink in a caption can be a tiny decoration, joined
  // only by antialiasing to the next line. Do not let a single point
  // authorize moving that decoration with the word.
  function lonePoint(w,s,left,right,top,contrast){
    for(let y=top;y<top+2*s;y++){
      let l=right,r=left;
      for(let x=left;x<right;x++)if(contrast(y*w+x)>=80){
        l=Math.min(l,x);r=x+1;
      }
      if(l===right)continue;
      if(r-l>s)return false;
      for(let j=1;j<=s;j++){
        let clear=true;
        for(let x=l-1;x<=r;x++)if(contrast((y+j)*w+x)>=65){
          if(x<l||x>=r)return false;
          clear=false;
        }
        if(clear)return true;
      }
      return false;
    }
    return false;
  }
  // A measured word has one point of padding. Unowned ink can affect
  // its repair only in the one-pixel halo or the first adjacent sample.
  // Leave unrelated ink with clear paper between it and the halo alone.
  function captionMargin(d,w,s,fit){
    const l=fit.x*s,n=fit.w*s,r=l+n,t=fit.y*s,ref=4*(t*w+l);
    const contrast=i=>Math.max(Math.abs(d[4*i]-d[ref]),Math.abs(d[4*i+1]-d[ref+1]),Math.abs(d[4*i+2]-d[ref+2]));
    for(let y=0;y<s;y++)for(let x=0;x<n;x++){
      if(contrast((t+y)*w+l+x)<=1)continue;
      for(let dy=1;dy<=2;dy++){
        const span=3-dy,from=Math.max(0,x-span),last=Math.min(n-1,x+span);
        for(let u=from;u<=last;u++)if(fit.mask[(y+dy)*n+u])return true;
      }
    }
    return lonePoint(w,s,l,r,t+s,contrast);
  }
  // An ambiguous shape never grants permission to grow the mask. If
  // there is evidence of missing ink on flat paper, leave the row intact
  // for review. The tile includes three points on each side and seven
  // above and below the rectangle that would actually be moved.
  function splitCaption(d,w,h,s,letters){
    const side=3*s,pad=7*s;
    if(![1,2].includes(s)||w<21*s||h<22*s||w*h>60000||w%s||h%s||
       d.length!==w*h*4||typeof letters!=='string'||!/^[a-z]{3,30}$/.test(letters))return false;
    const contrast=i=>Math.max(Math.abs(d[4*i]-d[0]),Math.abs(d[4*i+1]-d[1]),Math.abs(d[4*i+2]-d[2]));
    for(let y=0;y<h;y++)for(const x of [0,w-1]){
      if(d[4*(y*w+x)+3]!==255||contrast(y*w+x))return false;
    }
    for(const y of [pad,h-pad])for(let x=side;x<w-side;x++){
      const i=y*w+x;
      if(contrast(i)>40&&contrast(i-w)>40)return true;
    }
    if(lonePoint(w,s,side,w-side,pad,contrast))return true;
    if(!/[ij]/.test(letters))return false;
    // A raised dot may be separated by a gap. Look for a compact
    // high-contrast mark over an actual stem, even if there are other
    // nearby marks that prevented a unique reading.
    const strong=(x,y)=>contrast(y*w+x)>=80;
    for(let x=side;x<w-side;x++){
      let y=pad;
      while(y<pad+3*s&&!strong(x,y))y++;
      if(y===pad+3*s)continue;
      let base=y;
      while(base<y+4*s&&strong(x,base))base++;
      if(base<y+4*s)continue;
      let top=pad-1;
      while(top>=s&&!strong(x,top))top--;
      if(top<s||y-top<2||y-top>6*s)continue;
      let high=top;
      while(high>0&&strong(x,high-1))high--;
      if(top-high+1>=Math.ceil(1.5*s)&&top-high<5*s&&(strong(x-1,top)||strong(x+1,top)))return true;
    }
    return false;
  }
  function wordEdges(d,paper,mask){
    let furthest=0,index,observed=0;
    for(let i=0;i<mask.length;i++){
      if(!mask[i])continue;
      const j=4*i;
      if(!paper[j+3]||d[j+3]!==255)return;
      const score=(d[j]-paper[j])**2+(d[j+1]-paper[j+1])**2+(d[j+2]-paper[j+2])**2;
      if(score>furthest){furthest=score;index=j}
      observed++;
    }
    if(observed<6||furthest<900)return;
    const ink=d.slice(index,index+3);
    let near=0;
    for(let i=0;i<mask.length;i++){
      const j=i*4;
      if(mask[i]&&Math.max(Math.abs(d[j]-ink[0]),Math.abs(d[j+1]-ink[1]),Math.abs(d[j+2]-ink[2]))<=4)near++;
    }
    if(near<Math.max(3,observed*.04)){
      // At small sizes every stroke may be antialiased. Only accept
      // variable coverage of a single neutral pigment when the local
      // background explains almost every observed stroke in all channels.
      if(observed<16||observed>1200||furthest<3*65**2||max(ink,0)-min(ink,0)>8)return;
      let consistent=0,strong=0;
      for(let i=0;i<mask.length;i++){
        if(!mask[i])continue;
        const j=4*i;
        let lo=1,hi=0,valid=true;
        for(let k=0;k<3;k++){
          const span=ink[k]-paper[j+k];
          if(Math.abs(span)<45){valid=false;break}
          const ratio=(d[j+k]-paper[j+k])/span;
          lo=Math.min(lo,ratio);hi=Math.max(hi,ratio);
        }
        if(valid&&lo>.06&&hi<=1.06&&hi-lo<=.065){consistent++;if(lo>.68)strong++}
      }
      if(consistent<observed*.88||strong<observed*.08)return;
    }
    for(let i=0;i<mask.length;i++){
      const j=4*i;
      if(!paper[j+3]){d[j+3]=0;continue}
      let num=0,den=0;
      for(let k=0;k<3;k++){
        const span=ink[k]-paper[j+k];
        num+=(d[j+k]-paper[j+k])*span;den+=span*span;
      }
      const alpha=clamp01(num/Math.max(1,den));
      let error=0;
      for(let k=0;k<3;k++)error=Math.max(error,Math.abs(d[j+k]-paper[j+k]*(1-alpha)-ink[k]*alpha));
      if(error>6||den<225||alpha<.009){
        if(mask[i])continue;
        // On a colored rule behind a neutral word, only lift the contrast
        // shared by all three channels. The rest belongs to the photo.
        // No shared contrast means neither paint nor cut this pixel.
        let common=1;
        for(let k=0;k<3;k++){
          const span=ink[k]-paper[j+k];
          common=Math.min(common,Math.abs(span)<45?0:(d[j+k]-paper[j+k])/span);
        }
        const coverage=Math.floor(common*255);
        if(coverage<3||coverage>222||Math.max(...ink)-Math.min(...ink)>12){
          paper[j+3]=d[j+3]=0;
          continue;
        }
        d[j+3]=coverage;
        for(let k=0;k<3;k++){
          paper[j+k]=(255*d[j+k]-ink[k]*coverage)/(255-coverage);
          d[j+k]=ink[k];
        }
        continue;
      }
      // Match the observed color even when the fitted alpha of a bright
      // or dark channel would clip the foreground after unmatting.
      let coverage=alpha;
      for(let k=0;k<3;k++){
        const delta=d[j+k]-paper[j+k];
        if(delta)coverage=Math.max(coverage,delta/(delta<0?-paper[j+k]:255-paper[j+k]));
      }
      d[j+3]=Math.ceil(255*coverage);
      for(let k=0;k<3;k++)d[j+k]=paper[j+k]+(d[j+k]-paper[j+k])*255/d[j+3];
    }
    return ink;
  }
  // A small line icon can arrive as a sprite with off-white paper on a
  // white header. Require a sparse, neutral stroke and a nearly identical
  // field before treating the speckled paper as transparent.
  function lineIcon(d,bg){
    if(Math.max(...bg)-Math.min(...bg)>4)return false;
    const n=d.length/4;
    let marks=0,paper=0;
    for(let i=0;i<d.length;i+=4){
      if(!d[i+3]){paper++;continue}
      if(d[i+3]!==255||Math.max(d[i],d[i+1],d[i+2])-Math.min(d[i],d[i+1],d[i+2])>5)return false;
      const diff=Math.max(Math.abs(d[i]-bg[0]),Math.abs(d[i+1]-bg[1]),Math.abs(d[i+2]-bg[2]));
      if(diff<=4)paper++;
      if(diff>=45)marks++;
    }
    return paper>=n*.42&&marks>=Math.max(5,n*.04)&&marks<=n*.48;
  }
  // Sample opaque parts of moved lettering against the repaired destination.
  // This advisory does not mutate the file or auto-correct the user's colors.
  async function checkMove(items){
    const board=current(),rev=doc.revision;
    if(!items.length||items.length>18||!board.capture)return;
    const moving=items.filter(o=>o.kind==='image'&&!o.r&&!o.design&&!o.hidden&&o.opacity===1&&
      o.lift&&!o.lift.repair&&!o.lift.surface&&!o.lift.track&&
      (['mark','flatMark','flatSymbol','thinInk','lens','bars'].includes(o.lift.matte)||o.lift.inkMask||o.lift.kind==='text'||o.lift.kind==='button'||
        o.lift.kind==='shape'&&o.lift.w<=48&&o.lift.h<=48));
    if(!moving.length)return;
    let ground;
    const canvas=document.createElement('canvas'),c=canvas.getContext('2d',{willReadFrequently:true});
    const s=board.capture.scale;
    for(const o of moving){
      const art=picture(o.src);
      if(!art.naturalWidth)await art.decode();
      if(board!==current()||rev!==doc.revision||drag||inlineLayer||before||!selected.includes(o.id))return;
      const a=projected(o);
      if(a.x<0||a.y<0||a.x+a.w>board.capture.width||a.y+a.h>board.capture.height||
        a.w*a.h*s*s>80000||a.w<4||a.h<4)continue;
      if(board.items.some(t=>t!==o&&t.role!=='source'&&!t.hidden&&!t.direction&&
        t.x<a.x+a.w&&t.x+t.w>a.x&&t.y<a.y+a.h&&t.y+t.h>a.y))continue;
      ground??=Picker.composite(board,board.items[0]);
      if(!ground)return;
      const w=canvas.width=Math.round(a.w*s),h=canvas.height=Math.round(a.h*s);
      c.drawImage(art,0,0,w,h);
      const ink=c.getImageData(0,0,w,h).data;
      c.drawImage(ground,a.x*s,a.y*s,a.w*s,a.h*s,0,0,w,h);
      const base=c.getImageData(0,0,w,h).data;
      const hex=(d,i)=>'#'+((1<<24)|(d[i]<<16)|(d[i+1]<<8)|d[i+2]).toString(16).slice(1);
      let samples=0,low=0;
      const stride=4*Math.max(1,Math.ceil(w*h/1000));
      for(let j=0;j<ink.length;j+=stride){
        if(ink[j+3]<155||base[j+3]<255)continue;
        samples++;
        if(DesignCheck.contrast(hex(ink,j),hex(base,j))<2.4)low++;
      }
      // A solid button carries its own field. Its internal label, not the
      // edge contrast against the new page, determines readability.
      if(samples*stride>ink.length*.6)continue;
      if(samples>=6&&low>=samples*.48){
        toast('Low contrast here. Try a different position or color.');
        return;
      }
    }
  }
  return Object.freeze({separate,shadedIcon,render,checkMove,enclosed,wordPaper,wordEdges,isolatedWord,captionMargin,splitCaption,lineIcon});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteMatte;
