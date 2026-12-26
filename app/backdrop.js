'use strict';
// Work in the immutable capture's pixel coordinates. A source image can be
// used locally for the selected hole. Never store pixels from the rest of it.
function makeBackdrop(){
  const limit=(n,l,h)=>Math.min(h,Math.max(l,n));
  function make(w,h){
    if(typeof document==='undefined')return new OffscreenCanvas(w,h);
    const c=document.createElement('canvas');c.width=w;c.height=h;return c;
  }
  function read(img,x,y,w,h){
    const ctx=make(w,h).getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,x,y,w,h,0,0,w,h);return ctx.getImageData(0,0,w,h);
  }
  function put(data,w,h){
    const out=make(w,h);
    out.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
    return out;
  }
  const rect=(a,s)=>({x:a.x*s,y:a.y*s,w:a.w*s,h:a.h*s});
  function mask(a,s){
    const {x,y,w,h}=rect(a,s),raw=atob(a.photoMask);
    return {x,y,w,h,mask:Uint8Array.from({length:w*h},(_,p)=>raw.charCodeAt(p>>3)>>(p&7)&1)};
  }
  // Estimate only behind measured support. A rounded contour leaves the
  // four exposed corners of the old button in the original photograph.
  function footprint(w,h,radius){
    const out=new Uint8Array(w*h),r=Math.min(radius||0,w/2,h/2);
    if(!r)return out.fill(1);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const dx=Math.max(0,r-x-.5,x+.5-w+r),dy=Math.max(0,r-y-.5,y+.5-h+r);
      out[y*w+x]=+(dx*dx+dy*dy<(r+.59)**2);
    }
    return out;
  }
  function tile(img,a,s,margin){
    const {x,y,w,h}=rect(a,s);
    const l=Math.max(0,x-margin),t=Math.max(0,y-margin);
    const W=Math.min(img.naturalWidth,x+w+margin)-l,H=Math.min(img.naturalHeight,y+h+margin)-t;
    return {x:x-l,y:y-t,w,h,W,H,d:read(img,l,t,W,H).data};
  }
  // Only enable a direct new move for an opaque, sharp-edged button with
  // a closed face. Any crossing stroke, texture inside the rim, transparency,
  // neighbor collision or discontinuity in the surround requires a preview.
  function solid(img,a,s){
    if(a.kind!=='button'||a.manual||a.rounded||a.tangent||a.faint||a.clipped||a.correction||
       a.background||a.surface||a.track||a.pill||a.labelIds||a.w<38||a.h<15||a.h>135||
       a.w>460||a.w<a.h*1.12||a.x*s<4||a.y*s<4||(a.x+a.w)*s+4>img.naturalWidth||
       (a.y+a.h)*s+4>img.naturalHeight||![a.x,a.y,a.w,a.h].every(Number.isInteger))return false;
    const {w,h,W,d}=tile(img,a,s,4),at=(u,v)=>4*((v+4)*W+u+4);
    const base=at(1,1),delta=(i,j)=>Math.max(Math.abs(d[i]-d[j]),Math.abs(d[i+1]-d[j+1]),Math.abs(d[i+2]-d[j+2]));
    let total=0,n=0,sharp=true;
    for(let side=0;side<4&&sharp;side++){
      const length=side%2?h:w;
      const ix=(i,j)=>side===0?at(i,j):side===1?at(j,i):side===2?at(i,h-1-j):at(w-1-j,i);
      for(let j=0;j<length;j++){
        const face=ix(j,0),deep=ix(j,Math.min(3*s,Math.floor(h/4))),out=ix(j,-1);
        if(d[face+3]!==255||d[deep+3]!==255||d[out+3]!==255||delta(face,base)>8||delta(deep,base)>9||delta(out,base)<44){sharp=false;break}
        const edge=delta(out,ix(j,-3)),along=j?delta(out,ix(j-1,-1)):0;
        if(edge>24||along>23){sharp=false;break}
        total+=edge+along;n++;
      }
    }
    if(sharp&&total<8*n)return true;
    // Rounded solid pills over smooth gradients or photos have exterior pixels
    // at their 4 corners. Verify the solid face along the straight/arc mid-spans
    // and smooth exterior surround all around before allowing seamless move.
    if(a.outlined||w<h*2||h<20*s||h>84*s)return false;
    const faceBase=at(w>>1,Math.min(3*s,h>>2));
    if(d[faceBase+3]!==255||delta(at(0,0),faceBase)<12)return false;
    const mX=Math.min(Math.floor(h*.55),Math.floor(w*.25)),mY=Math.floor(h*.32);
    if(w-2*mX<8||h-2*mY<4)return false;
    let rTot=0,rN=0,rSpikes=0,minOut=255;
    for(let side=0;side<4;side++){
      const length=side%2?h:w,m=side%2?mY:mX;
      const ix=(i,j)=>side===0?at(i,j):side===1?at(j,i):side===2?at(i,h-1-j):at(w-1-j,i);
      const fIn=side%2?Math.min(6*s,Math.floor(h/4)):Math.min(2*s,Math.floor(h/5));
      const dIn=side%2?Math.min(9*s,Math.floor(h/3)):Math.min(4*s,Math.floor(h/4));
      for(let j=m;j<length-m;j++){
        const face=ix(j,fIn),deep=ix(j,dIn),out=ix(j,-2*s);
        const do_=delta(out,faceBase);
        if(d[face+3]!==255||d[deep+3]!==255||d[out+3]!==255||
           delta(face,faceBase)>9||delta(deep,faceBase)>10||do_<12)return false;
        if(do_<minOut)minOut=do_;
        const edge=delta(out,ix(j,-3*s)),along=j>m?delta(out,ix(j-1,-2*s)):0;
        if(edge>48||along>64)return false;
        if(edge>24||along>23)rSpikes++;
        rTot+=edge+along;rN++;
      }
    }
    return rN>0&&rSpikes<=Math.max(2,Math.floor(rN*.08))&&rTot<10*rN&&(minOut>=28||rSpikes===0&&rTot<=2*rN);
  }
  // Solve the unknown part from coarse to fine. At every resolution the
  // outside samples remain fixed. Avoid copying the original lettering into
  // the restored area, even when the text is very close to a button edge.
  function extend(d,W,H,hole){
    const n=W*H,out=new Uint8ClampedArray(d);
    let w=W,h=H,bits=hole,pixels=out;
    const levels=[];
    while(w>6&&h>6){
      const u=(w+1)>>1,v=(h+1)>>1;
      const next=new Uint8ClampedArray(u*v*4),unknown=new Uint8Array(u*v);
      levels.push([pixels,bits,w,h]);
      for(let y=0;y<v;y++)for(let x=0;x<u;x++){
        const k=y*u+x;
        let a=0,b=0,c=0,sum=0;
        for(let t=2*y;t<Math.min(h,2*y+2);t++)for(let l=2*x;l<Math.min(w,2*x+2);l++){
          const i=t*w+l;
          if(bits[i]||pixels[4*i+3]<230)continue;
          a+=pixels[4*i];b+=pixels[4*i+1];c+=pixels[4*i+2];sum++;
        }
        if(sum){
          next[k*4]=a/sum;next[k*4+1]=b/sum;next[k*4+2]=c/sum;next[k*4+3]=255;
        }else unknown[k]=1;
      }
      w=u;h=v;bits=unknown;pixels=next;
    }
    let low,previousW,previousH;
    for(;;){
      const count=w*h;
      const work=new Float32Array(pixels);
      let avg0=0,avg1=0,avg2=0,valid=0;
      if(!low){
        for(let i=0;i<count;i++)if(!bits[i]&&pixels[4*i+3]===255){
          avg0+=pixels[i*4];avg1+=pixels[i*4+1];avg2+=pixels[i*4+2];valid++;
        }
        if(!valid)return;
      }
      for(let j=0;j<count;j++){
        if(!bits[j])continue;
        const i=j*4;
        if(!low){work[i]=avg0/valid;work[i+1]=avg1/valid;work[i+2]=avg2/valid;continue}
        const x=limit((j%w)*.5-.25,0,previousW-1),y=limit(Math.floor(j/w)*.5-.25,0,previousH-1);
        const x0=Math.floor(x),y0=Math.floor(y),fx=x-x0,fy=y-y0;
        const a=4*(y0*previousW+x0),b=x0<previousW-1?a+4:a;
        const dy=y0<previousH-1?previousW*4:0;
        for(let k=0;k<3;k++){
          work[i+k]=(low[a+k]*(1-fx)+low[b+k]*fx)*(1-fy)+(low[a+k+dy]*(1-fx)+low[b+k+dy]*fx)*fy;
        }
      }
      const loops=count<5000?22:count<200000?7:3;
      for(let pass=0;pass<loops;pass++){
        for(let j=0;j<count;j++)if(bits[j]){
          const i=j*4,u=j%w;
          const a=u?i-4:i,b=u<w-1?i+4:i,c=j>=w?i-w*4:i,e=j<count-w?i+w*4:i;
          for(let k=0;k<3;k++)work[i+k]=(work[a+k]+work[b+k]+work[c+k]+work[e+k])*.25;
        }
      }
      low=work;previousW=w;previousH=h;
      if(!levels.length)break;
      [pixels,bits,w,h]=levels.pop();
    }
    for(let j=0;j<n;j++)if(hole[j]){
      const k=j*4;
      for(let c=0;c<3;c++)out[k+c]=low[k+c];
      out[k+3]=255;
    }
    return out;
  }
  // A floating button may straddle a solid section boundary. When both
  // sides agree, carry that exact row through the hole. A gradient or a
  // single mismatched edge falls back to the usual texture preview.
  function paper({x,y,w,h,W,d}){
    if(x<2||x+w+2>W)return;
    const rows=new Uint8ClampedArray(3*h);
    let changes=0;
    for(let v=0;v<h;v++){
      const left=4*((y+v)*W+x-1),right=left+4*(w+1);
      for(const p of [left-4,left,right,right+4]){
        if(d[p+3]!==255)return;
        for(let k=0;k<3;k++)if(Math.abs(d[p+k]-d[left+k])>2)return;
      }
      let delta=0;
      for(let k=0;k<3;k++){
        rows[v*3+k]=d[left+k];
        if(v)delta=Math.max(delta,Math.abs(d[left+k]-rows[(v-1)*3+k]));
      }
      if(delta>2&&++changes>2)return;
    }
    return rows;
  }
  // Thin circular strokes can cross fine lines or a gradient. Trust a row
  // or column model only when both sides and the exposed interior agree.
  // The same test runs when a stored stencil is reopened or exported.
  function stripFill({x,y,w,h,W,H,d},support,vertical,exact=false){
    if(x<3||y<3||x+w+3>W||y+h+3>H)return;
    const out=new Uint8ClampedArray(w*h*4),step=vertical?W:1;
    const across=vertical?h:w,lines=vertical?w:h;
    for(let v=0;v<lines;v++){
      const first=4*(W*y+x+(vertical?v:v*W)),l=first-8*step,r=first+4*(across+1)*step;
      for(let u=-3;u<across+3;u++){
        const p=first+4*u*step,i=vertical?u*w+v:v*w+u;
        if(d[p+3]!==255)return;
        const write=u>=0&&u<across&&support[i];
        for(let k=0;k<3;k++){
          const value=d[l+k]+(d[r+k]-d[l+k])*(u+2)/(across+3);
          if(write)out[4*i+k]=value;
          else if(Math.abs(d[p+k]-value)>(exact?0:3.5))return;
        }
        if(write)out[4*i+3]=255;
      }
    }
    return out;
  }
  // A repeated scanline can be more precise than texture synthesis. Verify
  // all exposed pixels, including three beyond both ends, on the same axis.
  function continuousFill(source,support){
    return stripFill(source,support,true,true)||stripFill(source,support,false,true);
  }
  // Limit the search for missing edge coverage to a single source pixel.
  // A strong mark or an unrelated color next to the rim cancels this fit.
  function outlineStrip(img,a,s,d,w,h,support){
    if(a.unit!=='control'||a.w<a.h*1.6)return;
    const strip=support.slice();
    for(let i=0;i<support.length;i++)if(support[i]){
      const l=i%w?i-1:i,r=(i+1)%w?i+2:i+1;
      for(let j=i>=w?-w:0;j<=w&&i+j<strip.length;j+=w)strip.fill(1,l+j,r+j);
    }
    const pixels=continuousFill(tile(img,a,s,3),strip);
    if(!pixels)return;
    for(let i=0;i<strip.length;i++)if(strip[i]&&!support[i]){
      const p=4*i;
      for(let k=0;k<3;k++)if(Math.abs(d[p+k]-pixels[p+k])>32)return;
    }
    return {pixels,strip};
  }
  // A neutral film over a colored surface changes all three channels in
  // proportion to the paper underneath. Measure that change around the
  // circumference. Require evidence on every side and inside the face.
  function diskMaterial(d,w,s,raster){
    const p=3*s,W=w+2*p,r=w/2,n=w*w;
    if(![1,2].includes(s)||!Number.isInteger(w)||w<28*s||w>68*s||d.length!==W*W*4)return;
    for(let i=3;i<d.length;i+=4)if(d[i]!==255)return;
    const at=(u,v)=>4*((Math.floor(v)+p)*W+Math.floor(u)+p);
    const value=j=>(d[j]+2*d[j+1]+d[j+2])/4;
    const samples=[];
    for(let i=0;i<64;i++){
      const angle=i*Math.PI/32,dx=Math.cos(angle),dy=Math.sin(angle);
      const sample=t=>at(r+dx*t,r+dy*t);
      const outer=sample(r+1.55*s),inner=sample(r-1.55*s);
      const face=value(inner)>value(outer)?255:0;
      const base=d.subarray(outer,outer+3);
      if(Math.max(...base)-Math.min(...base)<10)continue;
      let num=0,den=0;
      for(let k=0;k<3;k++){
        const span=face-base[k];num+=span*(d[inner+k]-base[k]);den+=span*span;
      }
      const a=num/den;
      if(den<18000||a<.04||a>.5)continue;
      if(base.some((b,k)=>Math.abs(d[inner+k]-b-(face-b)*a)>4))continue;
      const near=sample(.69*r);
      samples.push({i,face,a,inside:base.every((b,k)=>Math.abs(d[near+k]-b-(face-b)*a)<10)});
    }
    if(samples.length<50)return;
    const tone=samples.filter(o=>o.face===255).length>=40?255:0;
    const same=samples.filter(o=>o.face===tone).sort((a,b)=>a.a-b.a);
    if(same.length<50)return;
    const strength=same[same.length>>1].a,opacity=Math.round(strength*100);
    const good=same.filter(o=>Math.abs(o.a-strength)<=.018);
    if(good.length<49||good.filter(o=>o.inside).length<40||
       [0,1,2,3].some(q=>good.filter(o=>(o.i>>4)===q).length<7))return;
    // Require three independent centered strokes, with room to measure
    // both ends. A filled dot, a slash or a hollow disk cannot qualify.
    const rows=[],bars=[];
    const from=Math.floor(r*.4),to=w-from;
    for(let y=from;y<to;y++){
      let left=w,right=0,count=0;
      for(let x=from;x<to;x++){
        const j=at(x,y);
        if(Math.max(Math.abs(d[j]-tone),Math.abs(d[j+1]-tone),Math.abs(d[j+2]-tone))>61)continue;
        left=Math.min(x,left);right=x+1;count++;
      }
      if(!count)continue;
      if(right-left!==count||count<w*.225||count>w*.53||Math.abs(left+right-w)>2*s)return;
      const last=bars.at(-1);
      if(last&&last.end===y)last.end++;
      else bars.push({y,end:y+1});
      rows.push({left,right,y});
    }
    if(bars.length!==3||bars.some(o=>o.end-o.y>4*s)||
       Math.abs(bars[1].y+bars[1].end-w)>2*s||
       Math.abs(bars[1].y*2-bars[0].y-bars[2].y)>s||
       Math.abs(bars[0].y+bars[2].end-w)>2*s||
       rows.some(o=>Math.abs(o.left-rows[0].left)>s||Math.abs(o.right-rows[0].right)>s))return;
    const label=new Float32Array(n),amount=new Float32Array(n),mask=new Uint8Array(n);
    const patch=new Uint8ClampedArray(n*4);
    const start=Math.min(...rows.map(o=>o.left))-2*s,end=Math.max(...rows.map(o=>o.right))+2*s;
    if(start<2||end>=w-2)return;
    let full=0;
    // Interpolate only behind the three painted bars. Elsewhere solve
    // for the transmitted image, including faint text under the circle.
    for(const bar of bars)for(let v=bar.y-1;v<=bar.end;v++){
      const l=at(start,v),z=at(end,v);
      for(let k=0;k<3;k++)if(Math.max(Math.abs(d[l+k]-d[z+k]),Math.abs(d[l+k]-d[l-4+k]),
        Math.abs(d[z+k]-d[z+4+k]))>7)return;
      for(let u=start+1;u<end;u++){
        const i=w*v+u,j=at(u,v),f=(u-start)/(end-start);
        let num=0,den=0;
        for(let k=0;k<3;k++){
          const base=d[l+k]*(1-f)+d[z+k]*f;
          patch[i*4+k]=base;
          const span=tone-base;
          num+=span*(d[j+k]-base);den+=span*span;
        }
        const alpha=limit(num/den,0,1);
        if(den<18000)return;
        for(let k=0;k<3;k++)if(Math.abs(d[j+k]-patch[i*4+k]*(1-alpha)-tone*alpha)>5)return;
        if(alpha>.035)label[i]=alpha;
        if(alpha>.94)full++;
      }
    }
    if(full<n*.016)return;
    // Test the native disk edge against independent radial samples.
    // A matched edge preserves faint lettering crossing the rim, even
    // when the capture engine rounded the outermost pixels differently.
    const edge=raster?.(),rim=[];
    let votes=0,error=0;
    for(let v=0;v<w;v++)for(let u=0;u<w;u++){
      const i=v*w+u,dx=u+.5-r,dy=v+.5-r,dist=Math.hypot(dx,dy);
      if(dist>r+.71)continue;
      mask[i]=1;
      if(dist<r-.71){amount[i]=1;continue}
      rim.push(i);
      let hits=0;
      for(let y=0;y<8;y++)for(let x=0;x<8;x++)
        if((u+(x+.5)/8-r)**2+(v+(y+.5)/8-r)**2<r*r)hits++;
      amount[i]=hits/64;
      const t=1.6*s/dist,j=at(u,v);
      const out=at(u+.5+dx*t,v+.5+dy*t),inside=at(u+.5-dx*t,v+.5-dy*t);
      let num=0,den=0,peak=0;
      for(let k=0;k<3;k++){
        const base=d[out+k],diff=(tone-base)*strength;
        peak=Math.max(peak,Math.abs(d[inside+k]-base-diff));
        num+=diff*(d[j+k]-base);den+=diff*diff;
      }
      if(peak>3||den<120)continue;
      const f=limit(num/den,0,1);
      if(Math.abs(f-amount[i])>.46)continue;
      for(let k=0;k<3;k++){
        const base=d[out+k];
        peak=Math.max(peak,Math.abs(d[j+k]-base-(tone-base)*strength*f));
      }
      if(peak>3)continue;
      if(edge){votes++;error+=Math.abs(edge[4*i+3]/255-f)}
      amount[i]=f;
    }
    if(votes>rim.length*.54&&error/votes<.045)
      for(const i of rim)amount[i]=edge[4*i+3]/255;
    for(let i=0;i<n;i++)if(mask[i]){
      const j=at(i%w,Math.floor(i/w)),cover=amount[i];
      const alpha=cover*strength;
      for(let k=0;k<3;k++){
        const seen=label[i]?patch[i*4+k]:d[j+k];
        const restored=(seen-alpha*tone)/(1-alpha);
        if(restored< -4||restored>259)return;
        patch[i*4+k]=restored;
      }
      patch[i*4+3]=255;
    }
    function paint(percent){
      if(!Number.isInteger(percent)||percent<1||percent>100)throw Error('Choose a fill opacity from 1 to 100%.');
      const pixels=new Uint8ClampedArray(n*4);
      for(let i=0;i<n;i++)if(mask[i]){
        pixels[4*i]=pixels[4*i+1]=pixels[4*i+2]=tone;
        pixels[4*i+3]=255*(label[i]+(1-label[i])*amount[i]*percent/100);
      }
      return pixels;
    }
    return {opacity,mask,patch,paint,floor:1,render:percent=>put(paint(percent),w,w).toDataURL()};
  }
  function roundMenu(img,a,s,support){
    if(a.kind!=='button'||a.w!==a.h||a.w<28||a.w>68||![1,2].includes(s)||
       ![a.x,a.y,a.w,a.h].every(Number.isInteger)||a.x<3||a.y<3||a.manual||a.correction||
       a.track||a.surface||a.halo||a.pill||a.outlined||a.background||a.labelIds)return;
    const {x,y,w}=rect(a,s),p=3*s;
    if(x+w+p>(img.naturalWidth||img.width)||y+w+p>(img.naturalHeight||img.height))return;
    if(!support&&a.scene?.stencil)support=mask({...a,photoMask:a.scene.stencil},s).mask;
    const fit=diskMaterial(read(img,x-p,y-p,w+2*p,w+2*p).data,w,s,()=>{
      const g=make(w,w).getContext('2d',{willReadFrequently:true});
      g.arc(w/2,w/2,w/2,0,2*Math.PI);g.fill();
      return g.getImageData(0,0,w,w).data;
    });
    if(!fit||support&&(support.length!==fit.mask.length||support.some((v,i)=>v!==fit.mask[i])))return;
    return fit;
  }
  function fill(img,a,s,support){
    if(a.scene?.fillOpacity!=null&&a.w===a.h&&a.scene.stencil){
      const menu=roundMenu(img,a,s,support);
      if(menu)return menu.patch;
    }
    if(a.scene?.fillOpacity!=null&&a.w>a.h&&a.scene.stencil){
      // Opacity applies to the moved fill only. Recheck the two rings
      // on the immutable source without decoding the label a second time.
      const paper=uniformPatch(img,a,s,support);
      if(paper)return paper;
    }
    const pad=Math.max(5,Math.min(38,Math.ceil(a.h*s*.23)));
    const source=tile(img,a,s,pad),{x,y,w,h,W,H,d}=source,hole=new Uint8Array(W*H);
    if(a.kind==='button'&&a.w>=a.h*1.6&&a.scene?.fillOpacity==null&&sparse(a.scene?.stencil)){
      const verified=continuousFill(source,support);
      if(verified)return verified;
    }
    if(a.w===a.h&&a.w>=26&&a.w<=74&&
       (a.ringInset===1||a.kind==='button'&&sparse(a.scene?.stencil))){
      const rows=stripFill(source,support,false)||stripFill(source,support,true);
      if(rows)return rows;
    }
    if(a.w===a.h&&a.w>=40&&a.w<=90&&a.scene?.stencil&&!sparse(a.scene.stencil)){
      const rows=paper(source);
      if(rows){
        const patch=new Uint8ClampedArray(w*h*4);
        for(let i=0;i<w*h;i++)if(support[i]){
          const v=Math.floor(i/w)*3;
          for(let k=0;k<3;k++)patch[4*i+k]=rows[v+k];
          patch[4*i+3]=255;
        }
        return patch;
      }
    }
    for(let v=0;v<h;v++)hole.set(support.subarray(v*w,(v+1)*w),W*(y+v)+x);
    const pixels=extend(d,W,H,hole);
    if(!pixels)return;
    const out=new Uint8ClampedArray(w*h*4);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      if(!support[v*w+u])continue;
      const i=(v*w+u)*4,j=((y+v)*W+x+u)*4;
      // Keep fine grain from an adjacent, unmasked strip. Limit its
      // contribution so a second label can never be cloned at full strength.
      const span=pad-2,offset=2+((v+(u>>3))%span);
      const row=v<h/2&&y>offset?y-offset:y+h+offset;
      const g=(row*W+x+u)*4;
      const weight=row<H-1&&x+u+1<W&&!hole[g/4]&&!hole[g/4+1]&&!hole[g/4+W];
      for(let k=0;k<3;k++){
        const grain=weight?(d[g+k]-(d[g+4+k]+d[g+4*W+k])*.5):0;
        out[i+k]=pixels[j+k]+(Math.abs(grain)<17?grain*.45:0);
      }
      out[i+3]=255;
    }
    return out;
  }
  // Protect the circular face and decode the faint neutral drop shadow
  // separately. Never carry a strip of the original page with the button.
  function floating(img,a,s){
    if(a.signal!=='disk'||!a.halo||a.w!==a.h||a.manual||a.correction||a.w>90||s>4)return;
    const source=tile(img,a,s,3*s),rows=paper(source);
    if(!rows)return;
    const {x,y,w,h,W,d}=source,mask=new Uint8Array(w*h),pixels=new Uint8ClampedArray(4*w*h);
    const r=w/2-a.halo*s;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=v*w+u,j=4*((v+y)*W+u+x),z=Math.hypot(u+.5-w/2,v+.5-h/2)-r;
      if(z<.6*s){
        for(let k=0;k<4;k++)pixels[i*4+k]=d[j+k];
        mask[i]=1;continue;
      }
      let dot=0,scale=0;
      for(let k=0;k<3;k++){
        const base=rows[v*3+k];
        dot+=(base-d[j+k])*base;scale+=base*base;
      }
      const alpha=scale?dot/scale:0;
      if(alpha<-.025||alpha>.23)return;
      for(let k=0;k<3;k++)if(Math.abs(d[j+k]-rows[v*3+k]*(1-alpha))>5)return;
      if(alpha>0){pixels[4*i+3]=alpha*255;mask[i]=1}
    }
    return {pixels,mask,w,h};
  }
  // Rounded corners may be different on each side of a control flush
  // with the viewport edge. Fit each corner against its own flat face.
  // This only protects visible photo pixels. The hidden area still
  // requires the existing preview and the user's choice of background.
  function square(img,a,s){
    if(a.signal!=='square'||a.kind!=='button'||a.manual||a.correction||a.background||a.surface||
       a.w<20||a.w>80||Math.abs(a.w-a.h)>3||![a.x,a.y,a.w,a.h].every(Number.isInteger))return;
    const {x,y,w,h}=rect(a,s),{data:d}=read(img,x,y,w,h),n=w*h;
    const pixels=d.slice(),mask=new Uint8Array(n).fill(1);
    const size=Math.min(15*s,Math.floor(Math.min(w,h)*.36));
    let trimmed=0;
    for(const top of [false,true])for(const left of [false,true]){
      const at=(u,v)=>(top?v:h-1-v)*w+(left?u:w-1-u);
      const ref=4*at(size,size>>2);
      const diff=i=>Math.max(Math.abs(d[ref]-d[i]),Math.abs(d[ref+1]-d[i+1]),Math.abs(d[ref+2]-d[i+2]));
      const range=diff(4*at(0,0));
      if(range<9)continue;
      // Fit the observed partial coverage. A hard color threshold
      // overestimates radii and can leave a dark fleck at the old corner.
      const coverage=(r,u,v)=>limit(r+.5-Math.hypot(Math.max(0,r-u-.5),Math.max(0,r-v-.5)),0,1);
      let best=Infinity,radius=0;
      for(let r=1;r<=size;r++){
        let loss=0;
        for(let v=0;v<size;v++)for(let u=0;u<size;u++){
          const i=4*at(u,v);
          if(d[i+3]!==255)return;
          const opacity=1-limit(diff(i)/range,0,1);
          loss+=(coverage(r,u,v)-opacity)**2;
        }
        if(loss<best){radius=r;best=loss}
      }
      if(!radius||best>size*size*.08)continue;
      for(let v=0;v<radius;v++)for(let u=0;u<radius;u++){
        const i=at(u,v),j=i*4;
        const opacity=coverage(radius,u,v);
        if(opacity===1)continue;
        if(!opacity){trimmed++;mask[i]=0}
        else for(let k=0;k<3;k++)pixels[j+k]=d[ref+k];
        pixels[j+3]=255*opacity;
      }
    }
    if(trimmed>=3)return {pixels,w,h,mask};
  }
  // Both solid and open controls can have a stencil. Do not tell the
  // receiving AI to erase the center of a filled icon or page marker.
  function sparse(stencil){
    if(!stencil)return false;
    const bytes=atob(stencil);
    let count=0;
    for(let i=0;i<bytes.length;i++){
      let v=bytes.charCodeAt(i);
      while(v){v&=v-1;count++}
    }
    return count<bytes.length*8*.58;
  }
  // Strip the former backdrop from antialiased outer edges only. The
  // white thumb of a switch can be identical to the surrounding paper.
  function cleanEdge(a,d,w,h,s,bg){
    if(!a.rounded||a.outlined||a.manual||a.correction||a.background||a.surface||
       !(a.arc||a.signal==='switch'||a.signal==='disk')||w<h||h<14||w*h>300000)return;
    const r=h/2;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const p=4*(v*w+u);
      if(!d[p+3])continue;
      const dx=u+.5-limit(u+.5,r,w-r),dy=v+.5-r,len=Math.hypot(dx,dy);
      if(len<r-1.5*s||len>r+1.5*s)continue;
      const t=(r-1.8*s)/len;
      const j=4*(Math.floor(r+dy*t)*w+Math.floor(u+.5+dx*(t-1)));
      let norm=0,projection=0;
      for(let k=0;k<3;k++){
        const color=d[j+k]-bg[k];
        norm+=color*color;projection+=color*(d[p+k]-bg[k]);
      }
      if(norm<225||projection<0||projection>=norm||d[j+3]!==255)continue;
      const alpha=projection/norm;
      if(bg.some((b,k)=>Math.abs(d[p+k]-b-(d[j+k]-b)*alpha)>4))continue;
      for(let k=0;k<3;k++)d[p+k]=d[j+k];
      d[p+3]=255*alpha;
    }
  }
  // A filled page indicator supplies the shared color of its hollow
  // neighbors. Restrict recovery to the measured rim or active face.
  function indicator(img,a,s){
    if(a.signal!=='page'||a.kind!=='button'||!a.pageInk||a.manual||a.correction||
       a.surface||a.background||a.track||a.labelIds||a.w>40||a.h>16)return;
    const {x,y,w,h}=rect(a,s),r=h/2;
    const {data:d}=read(img,x,y,w,h),support=new Uint8Array(w*h);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const z=r-(a.ringInset||0)*s-Math.hypot(Math.max(0,r-u-.5,u+.5-w+r),v+.5-r);
      if(z>=-.8*s&&(!a.ring||z<1.6*s))support[v*w+u]=1;
    }
    const result=project(img,a,s,d,w,h,a.pageInk,support,support,new Uint8Array(w*h),0,true);
    if(!result||result.mask.reduce((n,k)=>n+k,0)<(a.ring?2*h*s:w*h*.67))return;
    return result;
  }
  // A closed ring or outlined capsule can have a different background
  // under every letter. Require continuous high-contrast rim evidence,
  // then recover just the foreground opacity at native resolution.
  function roundOutline(img,a,s,words){
    const circle=a.unit==='icon'&&a.ring&&Math.abs(a.w-a.h)<=1;
    if(!a.outlined||!a.rounded||!(circle||a.measuredFrame&&a.arc&&a.w>=a.h*1.6))return;
    const {x,y,w,h}=rect(a,s),n=w*h;
    if(n>300000||s>4||a.x<4||a.y<4||x+w+4*s>img.naturalWidth||y+h+4*s>img.naturalHeight)return;
    const boxes=circle?[{x:x+w*.21,y:y+h*.19,w:w*.58,h:h*.62}]:
      words.filter(o=>o.photo==='word').map(o=>rect(o,s)).filter(o=>
        o.x>=x+h*.24&&o.y>=y+h*.14&&o.x+o.w<=x+w-h*.24&&o.y+o.h<=y+h*.86);
    if(!boxes.length||boxes.length>10)return;
    const {data:d}=read(img,x,y,w,h),r=a.corner?a.corner*s:h/2;
    const inset=circle&&a.ringInset===1?s:0;
    const depth=(u,v)=>r-inset-Math.hypot(Math.max(0,r-u-.5,u+.5-w+r),Math.max(0,r-v-.5,v+.5-h+r));
    const thick=(inset?3.5:circle?2.65:a.corner?a.rimWidth+1.25:1.65)*s;
    const tone=i=>(d[i]+2*d[i+1]+d[i+2])/4;
    const inside=[],border=[];
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const p=4*(v*w+u),z=depth(u,v);
      if(d[p+3]!==255)return;
      if(z>=0&&z<1.8*s)border.push(tone(p));
      else if(z>=3*s&&z<5*s)inside.push(tone(p));
    }
    const median=values=>values.sort((a,b)=>a-b)[values.length>>1];
    const mid=median(inside),light=median(border)>mid;
    const ink=border[Math.floor(border.length*(light ? .98 : .02))],sign=light?1:-1;
    if(!Number.isFinite(mid+ink)||Math.abs(ink-mid)<100||(light?ink<219:ink>(inset?50:36)))return;
    // A bright patch or two straight rules cannot stand in for both caps.
    const bins=new Uint8Array(40),rim=new Uint8Array(n),letters=new Uint8Array(n),support=new Uint8Array(n);
    let core=0,ridges=0,samples=0;
    const toneSum=[0,0,0];
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=v*w+u,p=i*4,z=depth(u,v),value=tone(p);
      if(z<-(inset||.8))continue;
      const strong=(ink-value)*sign<=62&&Math.max(d[p],d[p+1],d[p+2])-Math.min(d[p],d[p+1],d[p+2])<56;
      if(z<thick){
        if(strong){
          const angle=Math.atan2((v+.5-r)/r,(u+.5-w/2)/(w/2));
          bins[Math.min(39,Math.floor(20*(1+angle/Math.PI)))]=1;ridges++;
          if(inset&&Math.abs(ink-value)<=2){
            samples++;
            for(let k=0;k<3;k++)toneSum[k]+=d[p+k];
          }
        }
        if(inset||(value-mid)*sign>6||z<(a.rimWidth||1)*s+.3)rim[i]=support[i]=1;
      }else if(strong&&boxes.some(b=>x+u>=b.x-s&&x+u<b.x+b.w+s&&y+v>=b.y-s&&y+v<b.y+b.h+s)){
        letters[i]=1;core++;
      }
    }
    if(bins.reduce((n,b)=>n+b,0)<37||ridges<(w-h+1.5*h)*s*.71||
       core<(circle?5:9)*s*s||core>n*.15)return;
    // Include antialiasing immediately beside letter cores. Reject
    // opaque faces and mixed-color subjects during the projection.
    for(let i=0;i<n;i++)if(letters[i]){
      for(let j=-s;j<=s;j++)for(let k=-s;k<=s;k++)support[i+j*w+k]=1;
    }
    const pigment=inset&&samples>=6?toneSum.map(c=>Math.round(c/samples)):[ink,ink,ink];
    return project(img,a,s,d,w,h,pigment,support,rim,letters,core,true);
  }
  // A one-color outline over a photograph is sparse. Infer opacity from
  // the stroke color and the local photo. Leave the interior alone except
  // where the detected label actually has ink.
  function outline(img,a,s,words){
    if(a.signal==='page')return indicator(img,a,s);
    if(a.kind!=='button'||!['icon','control'].includes(a.unit)||a.manual||a.correction||a.clipped||a.track||
       a.background||a.surface||a.pill||a.tangent||a.labelIds||a.w>520||
       a.h<20||a.h>112||a.x<3||a.y<3||(a.x+a.w+3)*s>img.naturalWidth||
       (a.y+a.h+3)*s>img.naturalHeight||![a.x,a.y,a.w,a.h].every(Number.isInteger))return;
    if(a.rounded&&a.outlined)return roundOutline(img,a,s,words);
    if(a.unit!=='control'||a.w<2*a.h)return;
    const {x,y,w,h}=rect(a,s),n=w*h;
    const boxes=words.filter(l=>l.photo==='word').map(l=>rect(l,s)).filter(l=>
      l.x>=x+.18*h&&l.y>=y+.1*h&&l.x+l.w<=x+w-.18*h&&l.y+l.h<=y+h-.1*h);
    if(!boxes.length||boxes.length>9)return;
    const {data:d}=read(img,x,y,w,h);
    const ink=d.slice(Math.floor(w*.5)*4,Math.floor(w*.5)*4+3);
    const diff=p=>Math.max(Math.abs(ink[0]-d[p]),Math.abs(ink[1]-d[p+1]),Math.abs(ink[2]-d[p+2]));
    const bg=(d[(w*(h>>2)+(w>>2))*4]+d[(w*(h>>2)+(w>>2))*4+1]+d[(w*(h>>2)+(w>>2))*4+2])/3;
    const bright=ink[1]>bg;
    if(Math.max(...ink)-Math.min(...ink)>24||Math.abs(ink[1]-bg)<80)return;
    // For a measured rectangular outline the corners are part of the
    // stroke. Verify the full width again at the native capture scale.
    const square=a.outlined&&a.closed&&a.measuredFrame&&[1,2,3].includes(a.rimWidth);
    const width=square?a.rimWidth*s:s,edge=square?0:4*s,sign=bright?1:-1;
    let min=Infinity,max=-Infinity,core=0,stray=0;
    const support=new Uint8Array(n),rim=new Uint8Array(n),letters=new Uint8Array(n);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=v*w+u,p=4*i,dx=Math.min(u,w-1-u),dy=Math.min(v,h-1-v);
      const delta=diff(p),tone=(ink[1]-d[p+1])*sign;
      if(d[p+3]!==255)return;
      if(dx<width||dy<width){
        if(Math.max(dx,dy)>=edge&&delta>9)return;
        if(delta<=18||Math.max(dx,dy)<edge)rim[i]=1;
      }else if(dx<edge&&dy<edge)rim[i]=1;
      else{
        const label=boxes.some(b=>x+u>=b.x-2*s&&x+u<b.x+b.w+2*s&&y+v>=b.y-2*s&&y+v<b.y+b.h+2*s);
        if(!label){
          if(tone<49)stray++;
          min=Math.min(min,d[p+1]);max=Math.max(max,d[p+1]);
        }else if(tone<69&&delta<95){letters[i]=1;core++}
      }
    }
    // Clear evidence of a dark/light face or an unrelated line is a
    // reason to leave the original in place and offer the preview.
    if(core<10*s*s||core>n*.13||stray>Math.max(4*s,n*.0007)||max-min<19)return;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=v*w+u;
      if(rim[i])support[i]=1;
      if(!letters[i])continue;
      for(let r=-s;r<=s;r++)for(let k=-s;k<=s;k++)support[i+r*w+k]=1;
    }
    return project(img,a,s,d,w,h,ink,support,rim,letters,core,false);
  }
  // Fit a plane to the independently visible two-pixel border. A
  // gradient may flatten before a control ends. Omit saturated samples
  // from the fit, then verify every sample, including both plateaus.
  function ramp(d,W,H){
    const lo=[255,255,255],hi=[0,0,0],ring=[];
    const sample=(x,y)=>{
      const p=4*(y*W+x);ring.push(p);
      for(let k=0;k<3;k++){
        lo[k]=Math.min(lo[k],d[p+k]);hi[k]=Math.max(hi[k],d[p+k]);
      }
    };
    for(let n=0;n<2;n++){
      for(let x=n;x<W-n;x++){sample(x,n);sample(x,H-1-n)}
      for(let y=n+1;y<H-1-n;y++){sample(n,y);sample(W-1-n,y)}
    }
    const spread=hi.map((v,k)=>v-lo[k]),size=Math.max(...spread),axis=spread.indexOf(size);
    if(size<5||size>160)return;
    // Exact agreement at both opposing ends of every scanline
    // preserves the individual quantized stops of a shallow ramp.
    const agrees=(p,q)=>d[p]===d[q]&&d[p+1]===d[q+1]&&d[p+2]===d[q+2];
    if(ring.every(p=>agrees(p,4*(p/4%W))))return (u,v,k)=>d[4*(u|0)+k];
    if(ring.every(p=>agrees(p,4*W*Math.floor(p/(4*W)))))return (u,v,k)=>d[4*W*(v|0)+k];
    let n=0,x=0,y=0,xx=0,xy=0,yy=0;
    const sums=[[0,0,0],[0,0,0],[0,0,0]];
    for(const p of ring){
      const u=p/4%W,v=Math.floor(p/(4*W)),z=d[p+axis];
      if(z<=lo[axis]+1||z>=hi[axis]-1)continue;
      n++;x+=u;y+=v;xx+=u*u;xy+=u*v;yy+=v*v;
      for(let k=0;k<3;k++){
        const row=sums[k],value=d[p+k];
        row[0]+=value;row[1]+=u*value;row[2]+=v*value;
      }
    }
    if(n<ring.length*.15)return;
    const cx=x/n,cy=y/n;xx-=cx*x;xy-=cx*y;yy-=cy*y;
    const det=xx*yy-xy*xy;
    if(det<1||det<xx*yy*.03)return;
    const planes=sums.map(([sum,a,b])=>{
      const u=a-sum*cx,v=b-sum*cy;
      const dx=(yy*u-xy*v)/det,dy=(xx*v-xy*u)/det;
      return [sum/n-cx*dx-cy*dy,dx,dy];
    });
    if(planes.some(row=>Math.hypot(row[1],row[2])>1.5))return;
    return (u,v,k)=>{
      const [m,dx,dy]=planes[k],pad=spread[k]>2?.5:0;
      return limit(m+dx*u+dy*v,lo[k]+pad,hi[k]-pad);
    };
  }
  // A coarse capsule may include one pixel of surrounding space or
  // omit its last row. Measure on the source before making a cut.
  // At 2x a rounded corner can paint one physical sample past the
  // measured edge. Only carry it when it touches the original ink and
  // the entire surround agrees on the exact same paper color.
  function squareFringe(d,w,h){
    const pad=4,W=w+2*pad,H=h+2*pad;
    if(d.length!==W*H*4||w<40||h<40||w>108||h>108||Math.abs(w-h)>6)return;
    const at=(u,v)=>4*((v+pad)*W+u+pad);
    const extensions=[0,0,0,0];
    let count=0;
    for(let v=-pad;v<h+pad;v++)for(let u=-pad;u<w+pad;u++){
      const i=at(u,v);
      if(d[i+3]!==255)return;
      const x=u<0?-1:u>=w?1:0,y=v<0?-1:v>=h?1:0;
      if(!x&&!y||d[i]===d[0]&&d[i+1]===d[1]&&d[i+2]===d[2])continue;
      if(x&&y||u< -1||v< -1||u>w||v>h||++count>12)return;
      // Far from a corner, an extra stroke could be an independent rule.
      const offset=x?Math.min(v,h-v-1):Math.min(u,w-u-1);
      if(offset>Math.min(w,h)*.32)return;
      const j=at(u-x,v-y),k=at(u-2*x,v-2*y);
      let axis=0;
      for(let c=0;c<3;c++){
        if(Math.abs(d[j+c]-d[k+c])>6)return;
        if(Math.abs(d[j+c]-d[c])>Math.abs(d[j+axis]-d[axis]))axis=c;
      }
      const span=d[j+axis]-d[axis],alpha=(d[i+axis]-d[axis])/span;
      if(Math.abs(span)<60||alpha<=0||alpha>.18)return;
      for(let c=0;c<3;c++)if(Math.abs(d[i+c]-d[c]-alpha*(d[j+c]-d[c]))>2)return;
      extensions[x<0?0:y<0?1:x>0?2:3]=1;
    }
    if(count)return extensions;
  }
  function flatBox(img,a,s){
    if(a.signal==='square'&&a.kind==='button'&&a.unit==='icon'&&s===2&&
       !a.manual&&!a.correction&&!a.surface&&!a.background&&!a.track&&!a.labelIds&&!a.clipped&&
       [a.x,a.y,a.w,a.h].every(Number.isInteger)&&a.w>=20&&a.h>=20&&a.w<=54&&a.h<=54){
      const {x,y,w,h}=rect(a,s);
      if(x<4||y<4||x+w+4>img.naturalWidth||y+h+4>img.naturalHeight)return;
      const d=read(img,x-4,y-4,w+8,h+8).data;
      const margin=squareFringe(d,w,h);
      if(margin){
        const [l,t,r,b]=margin;
        return {...a,x:a.x-l,y:a.y-t,w:a.w+l+r,h:a.h+t+b};
      }
      return;
    }
    if(!a.pill||a.kind!=='button'||a.manual||a.track||a.labelIds||a.correction||a.surface||
       ![1,2].includes(s)||a.w<1.7*a.h||a.w>424||a.h<20||a.h>108||a.w*a.h*s*s>185000||
       ![a.x,a.y,a.w,a.h].every(Number.isInteger))return;
    const x=(a.x-2)*s,y=(a.y-2)*s,w=(a.w+4)*s,h=(a.h+4)*s;
    if(x<0||y<0||x+w>img.naturalWidth||y+h>img.naturalHeight)return;
    const d=read(img,x,y,w,h).data;
    let l=w,r=0,t=h,b=0;
    for(let i=0;i<w*h;i++){
      const p=i*4;
      if(d[p+3]!==255)return;
      if(d[p]===d[0]&&d[p+1]===d[1]&&d[p+2]===d[2])continue;
      const u=i%w,v=Math.floor(i/w);
      if(!u||u===w-1||!v||v===h-1)return;
      l=Math.min(l,u);r=Math.max(r,u+1);t=Math.min(t,v);b=Math.max(b,v+1);
    }
    if(l>=r||t>=b||![l,r,t,b].every(v=>v%s===0))return;
    const error=Math.max(...[l,t,w-r,h-b].map(u=>Math.abs(u-2*s)));
    if(!error||error>s)return;
    const box={...a,x:(x+l)/s,y:(y+t)/s,w:(r-l)/s,h:(b-t)/s};
    if(flatFill(img,box,s))return box;
  }
  function uniformPatch(img,a,s,support){
    const {x,y,w,h}=rect(a,s);
    if(x<2||y<2||w*h>180000||support.length!==w*h||
       x+w+2>img.naturalWidth||y+h+2>img.naturalHeight)return;
    const W=w+4,d=read(img,x-2,y-2,W,h+4).data;
    if(d[3]!==255)return;
    const rgba=new Uint32Array(d.buffer,d.byteOffset,d.length/4);
    for(let v=0;v<h+4;v++)for(let u=0;u<W;u++){
      if(v>=2&&v<h+2&&u===2)u+=w;
      if(rgba[v*W+u]!==rgba[0])return;
    }
    const patch=new Uint32Array(w*h);
    for(let i=0;i<support.length;i++)if(support[i])patch[i]=rgba[0];
    return new Uint8ClampedArray(patch.buffer);
  }
  // The provisional box owns its measurement. Editing the bounds, a
  // different capture or a new scale invalidates the stored pixels.
  const measurements=new WeakMap();
  function stackLayer(img,a,s){
    if(a.manual||a.correction||a.labelIds||a.surface||a.background||a.track||a.clipped||a.kind!=='button')return;
    const saved=measurements.get(a);
    if(saved&&saved.img===img&&saved.s===s&&saved.x===a.x&&saved.y===a.y&&
       saved.w===a.w&&saved.h===a.h&&saved.outline===!!a.strokeBox)return saved.layer;
    return a.strokeBox?flatFill(img,a,s):stackFill(img,a,s);
  }
  // A focus ring and the inside of its button can be reported as
  // different frames. Look for the extent of the actual strokes. The
  // box is provisional until all four sides pass the check below.
  function stackBounds(img,a,s){
    const {x,y,w,h}=rect(a,s),p=8*s,W=w+2*p,H=h+2*p;
    if(![1,2].includes(s)||![x,y,w,h].every(Number.isInteger)||w<2.4*h||h<24*s||h>82*s||
       w>432*s||W*H>180000||x<p||y<p||x+w+p>img.naturalWidth||y+h+p>img.naturalHeight)return;
    const d=read(img,x-p,y-p,W,H).data;
    function first(start,step,n){
      for(let j=1,i=start+step;j<n;j++,i+=step)
        if(d[i]!==d[start]||d[i+1]!==d[start+1]||d[i+2]!==d[start+2])return j;
    }
    const mid=4*W*(H>>1),center=4*(W>>1);
    const l=first(mid,4,W>>2),r=first(mid+4*(W-1),-4,W>>2);
    const t=first(center,W*4,H>>2),b=first(center+4*W*(H-1),-W*4,H>>2);
    if(![l,r,t,b].every(z=>z>=2)||Math.abs(l-r)>3*s||Math.abs(t-b)>3*s||
       Math.max(l,r)>p+18*s||Math.max(t,b)>p+4*s)return;
    // Subpixel corners can extend one sample beyond their straight
    // sides. Include this fringe only if the next full ring is clean.
    const fringe=(start,step,length)=>{
      for(let i=0,j=start;i<length;i++,j+=step)
        if(d[j]!==d[0]||d[j+1]!==d[1]||d[j+2]!==d[2])return 1;
      return 0;
    };
    const at=(u,v)=>4*(v*W+u);
    const left=Math.floor((l-fringe(at(l-1,t),4*W,H-t-b))/s);
    const right=Math.floor((r-fringe(at(W-r,t),4*W,H-t-b))/s);
    const top=Math.floor((t-fringe(at(l,t-1),4,W-l-r))/s);
    const end=Math.floor((b-fringe(at(l,H-b),4,W-l-r))/s);
    if(Math.min(left,right,top,end)*s<2)return;
    const box={x:(x-p)/s+left,y:(y-p)/s+top,w:W/s-left-right,h:H/s-top-end,kind:'button',strokeBox:true};
    const bw=box.w*s,bh=box.h*s,full=(bw+4)*4;
    const crop=new Uint8ClampedArray(full*(bh+4));
    for(let k=0;k<bh+4;k++){
      const first=at(left*s-2,top*s-2+k);
      crop.set(d.subarray(first,first+full),k*full);
    }
    const fit=strokeFrame(crop,bw,bh,s);
    const layer=fit?.outline?fit:a.label&&stackFill(img,box,s);
    if(!layer)return;
    const result=fit?.outline?{...box,unit:'control',frameWidth:fit.frameWidth,inset:fit.inset,name:fit.focus?'Focused button':'Outlined button'}:
      {...box,strokeBox:false,solidBox:true,unit:'control',name:'Button',frameWidth:(W-l-r)/s};
    measurements.set(result,{...box,img,s,layer,outline:!!fit?.outline});
    return result;
  }
  // Check the final crop, even if a nearby mark prevented fitting a
  // precise stroke. A strip just outside the crop can be a complete
  // side of the same frame. A foreign mark can also straddle the cut.
  function splitStroke(d,w,h,s){
    const p=5*s,W=w+2*p;
    if(![1,2].includes(s)||w<h*1.7||h<20*s||d.length!==4*W*(h+2*p))return false;
    const delta=(i,j)=>Math.max(Math.abs(d[i]-d[j]),Math.abs(d[i+1]-d[j+1]),Math.abs(d[i+2]-d[j+2]));
    let split=false;
    for(const [start,along,toward,n] of [[0,1,W,w],[(h-1)*W,1,-W,w],[0,W,1,h],[w-1,W,-1,h]]){
      const at=(u,v)=>4*(p*W+p+start+along*u+toward*v);
      const margin=Math.ceil(Math.min(h*.28,n*.23)),end=n-margin;
      let count=0,missed=0;
      // A hollow frame has similar paper on both sides of a long
      // stroke. Require this on all four sides before pausing a move.
      for(let j=0;j<13;j++){
        const u=margin+Math.floor((end-margin)*(j+.5)/13),paper=at(u,p);
        if(delta(at(u,-p),paper)>5)continue;
        for(let v=1-p;v<p;v++){
          if(delta(at(u,v),paper)<10)continue;
          count++;
          if(v<0)missed++;
          break;
        }
      }
      if(count<10)return false;
      if(missed>=9)split=true;
      if(split)continue;
      // A clean straight edge has the same cross section on both
      // sides of a small mark. Only a mark continuing into the first
      // included pixel can leave an unexpected gap after movement.
      for(let u=margin;u<end;u++){
        const outside=at(u,-1),inside=at(u,0),span=4*along*(3*s+1);
        if(delta(outside,outside-span)>6&&delta(outside,outside+span)>6&&
           delta(inside,inside-span)>6&&delta(inside,inside+span)>6){
          split=true;break;
        }
      }
    }
    if(split)return true;
    // When a marked square joint could not be fitted, the generic
    // extraction must not use the label color to unmix the border.
    // A rounded frame leaves the extreme corners clear.
    const at=(u,v)=>4*((p+v)*W+p+u),middle=at(w>>1,0);
    if(delta(middle,at(w>>1,-p))<10||delta(middle,at(w>>1,h-1))>3||
       delta(middle,at(0,h>>1))>3||delta(middle,at(w-1,h>>1))>3)return false;
    for(const x of [0,w-1])for(const y of [0,h-1]){
      const paper=at(x,y===0?-p:h-1+p),corner=at(x,y);
      if(delta(corner,paper)<=10||delta(corner,middle)<=10)continue;
      // A softly rounded corner is a blend of the side and the same
      // paper. Look for separate ink, not just reduced coverage.
      const a=delta(corner,paper)/Math.max(1,delta(middle,paper));
      if(a>1.05)return true;
      for(let k=0;k<3;k++)
        if(Math.abs(d[corner+k]-d[paper+k]-a*(d[middle+k]-d[paper+k]))>5)return true;
    }
    return false;
  }
  function splitControl(img,a,s){
    if(a.kind!=='button'||a.manual||a.track||a.correction||a.surface||a.background||
       a.labelIds||a.clipped||a.pill||a.tangent||a.w<1.7*a.h||a.h<20||a.h>108||a.w>432)return false;
    const {x,y,w,h}=rect(a,s),p=5*s;
    if(![x,y,w,h].every(Number.isInteger)||w*h>190000||x<p||y<p||
       x+w+p>img.naturalWidth||y+h+p>img.naturalHeight)return false;
    return splitStroke(read(img,x-p,y-p,w+2*p,h+2*p).data,w,h,s);
  }
  // Keep an unrelated mark in the open corner of a rounded button
  // off its layer. Only search the four small corner squares. A real
  // border, focus ring or solid face connects to an inner side of
  // the square, including through diagonally adjacent antialiasing.
  function cornerIsland(d,w,h,s,base,pad=0,rail=null,smooth=null,tol=0){
    if(![1,2].includes(s)||w<1.7*h||h<20*s||h>108*s||w>432*s||
       d.length!==4*(w+2*pad)*(h+2*pad))return false;
    const size=Math.min(Math.floor(h*.42),24*s),step=size+2,W=w+pad*2;
    const flags=new Uint8Array(step*step),strong=new Uint8Array(step*step),queue=new Uint16Array(step*step);
    const offsets=[-step-1,-step,-step+1,-1,1,step-1,step,step+1];
    for(const dx of [1,-1])for(const dy of [1,-1]){
      const origin=(pad+(dy<0?h-1:0))*W+pad+(dx<0?w-1:0);
      let count=0,head=0,tail=0;
      flags.fill(0);strong.fill(0);
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const i=4*(origin+dy*y*W+dx*x);
        if(d[i]===base[0]&&d[i+1]===base[1]&&d[i+2]===base[2])continue;
        // The tab detector has already isolated this part of the
        // stationary track. Its verified pixels are never in the cut.
        if(rail&&d[i]===rail[i]&&d[i+1]===rail[i+1]&&d[i+2]===rail[i+2])continue;
        const at=(y+1)*step+x+1;
        count++;
        if(x===size-1||y===size-1)queue[tail++]=at;
        else{
          flags[at]=1;
          const b0=smooth?smooth[i]:base[0],b1=smooth?smooth[i+1]:base[1],b2=smooth?smooth[i+2]:base[2];
          const lim=smooth?Math.max(tol,6):tol;
          if(Math.abs(d[i]-b0)>lim||Math.abs(d[i+1]-b1)>lim||Math.abs(d[i+2]-b2)>lim)strong[at]=1;
        }
      }
      if(!count||count===size*size)continue;
      while(head<tail){
        const cur=queue[head++];
        for(let j=0;j<8;j++){
          const next=cur+offsets[j];
          if(flags[next]){flags[next]=0;queue[tail++]=next}
        }
      }
      if(tail<count){
        if(!tol&&!smooth)return true;
        for(let k=0;k<flags.length;k++)if(flags[k]&&strong[k])return true;
      }
    }
    return false;
  }
  // A solid neighbor can have the same color of lettering as the
  // surrounding paper. Only separate the outer fringe. Never key out
  // light ink from the center of an opaque face.
  function stackFill(img,a,s){
    const {x,y,w,h}=rect(a,s);
    if(![1,2].includes(s)||![x,y,w,h].every(Number.isInteger)||w<2.4*h||h<24*s||h>90*s||
       w*h>180000||x<2||y<2||x+w+2>img.naturalWidth||y+h+2>img.naturalHeight)return;
    const d=read(img,x-2,y-2,w+4,h+4).data;
    const ix=(u,v)=>4*((v+2)*(w+4)+u+2),base=Array.from(d.slice(0,3));
    const j=ix(w>>1,Math.floor(h*.18)),face=Array.from(d.slice(j,j+3));
    const span=face.map((c,k)=>c-base[k]),amp=Math.max(...span.map(Math.abs));
    if(amp<175)return;
    const pixels=new Uint8ClampedArray(w*h*4);
    let letters=0;
    for(let v=-2;v<h+2;v++)for(let u=-2;u<w+2;u++){
      const p=ix(u,v),i=4*(v*w+u),dv=Math.min(v,h-1-v),du=Math.min(u,w-1-u);
      if(d[p+3]!==255)return;
      const delta=Math.max(Math.abs(d[p]-base[0]),Math.abs(d[p+1]-base[1]),Math.abs(d[p+2]-base[2]));
      if(Math.min(du,dv)<0){if(delta)return;continue}
      if(du>=h*.43&&dv>=h*.22){
        pixels[i]=d[p];pixels[i+1]=d[p+1];pixels[i+2]=d[p+2];pixels[i+3]=255;
        if(delta<amp*.5)letters++;
        continue;
      }
      const coverage=Math.min(1,delta/amp);
      if(coverage<.98&&Math.min(du,dv)>=3*s&&Math.max(du,dv)>=h*.27)return;
      for(let k=0;k<3;k++){
        if(Math.abs(base[k]+span[k]*coverage-d[p+k])>3)return;
        pixels[i+k]=face[k];
      }
      pixels[i+3]=255*coverage;
    }
    if(letters<14*s*s||letters>w*h*.13||cornerIsland(d,w,h,s,base,2))return;
    return {base,pixels,face,w,h};
  }
  // On pale strokes one level of rounding can make a large difference
  // to the inferred coverage. Fit one radius to all four corners, then
  // use a native raster only if it reproduces the observed pixels.
  function fitCorners(cover,mask,w,h,s,rails,contrast,divided){
    const {start,end}=rails[0],offset=divided ? .5 : 0,line=end-start-2*offset;
    if((!divided&&contrast>=64)||line!==s||rails.some(a=>a.start!==start||a.end!==end))return;
    const span=Math.min(14*s,Math.floor((h-start*2)/3));
    const points=[];
    for(let v=0;v<span;v++)for(let u=0;u<span;u++){
      const l=start+u,t=start+v;
      const corners=[t*w+l,t*w+w-l-1,(h-1-t)*w+l,(h-1-t)*w+w-l-1];
      points.push({x:u+.5-offset,y:v+.5-offset,corners,value:corners.reduce((a,i)=>a+cover[i],0)/4});
    }
    let score=Infinity,radius;
    for(let r=line;r<span;r+=s/2){
      let sum=0;
      for(const p of points){
        const depth=r-Math.hypot(Math.max(0,r-p.x),Math.max(0,r-p.y));
        const value=limit(Math.min(depth,line-depth)+.5,0,1);
        sum+=(value-p.value)**2;
      }
      if(sum<score){score=sum;radius=r}
    }
    if(!radius)return;
    const width=w-2*start,height=h-2*start;
    // Avoid clipping right at the scratch canvas. A stroke rasterized
    // on the cut edge can have a different first column from the source.
    if(typeof document==='undefined'&&typeof OffscreenCanvas==='undefined')return;
    const pad=4,c=make(width+2*pad,height+2*pad).getContext('2d',{willReadFrequently:true});
    if(!c?.roundRect)return;
    c.lineWidth=line;
    // A pixel center can straddle the two closest half-point radii.
    // Test both neighboring contours against the original colors.
    for(const r of [radius,radius-s/2,radius+s/2]){
      if(r<line||r>span)continue;
      c.clearRect(0,0,width+2*pad,height+2*pad);c.beginPath();
      const inset=offset+line/2;
      c.roundRect(pad+inset,pad+inset,width-2*inset,height-2*inset,r-line/2);c.stroke();
      const raster=c.getImageData(pad,pad,width,height).data;
      let worst=0;
      const fitted=[];
      for(const point of points)for(const i of point.corners){
        const u=i%w-start,v=Math.floor(i/w)-start;
        const amount=raster[4*(v*width+u)+3]/255;
        worst=Math.max(worst,Math.abs(cover[i]-amount)*contrast);
        if(mask[i]&&amount>0)fitted.push([i,amount]);
      }
      if(worst>2.25)continue;
      for(const [i,amount] of fitted)cover[i]=amount;
      return true;
    }
  }
  // Only accept a hollow frame on a constant surface. A second, closed
  // frame at a consistent distance is the focus indicator. Its gap must
  // stay clear when adjusting the interior fill.
  function strokeFrame(d,w,h,s){
    const n=w*h,W=w+4;
    if(![1,2].includes(s)||w<2.4*h||w>420*s||h<24*s||h>90*s||n>180000||d.length!==4*W*(h+4))return;
    const base=[d[0],d[1],d[2]],ix=(u,v)=>4*((v+2)*W+u+2);
    const diff=(i,j=0)=>Math.max(Math.abs(d[i]-d[j]),Math.abs(d[i+1]-d[j+1]),Math.abs(d[i+2]-d[j+2]));
    for(let v=-2;v<h+2;v++)for(let u=-2;u<w+2;u++){
      const i=ix(u,v);
      if(d[i+3]!==255||((u<0||v<0||u>=w||v>=h)&&diff(i)))return;
    }
    const rails=[],band=Math.min(10*s,Math.floor(h*.23));
    for(const vertical of [true,false])for(const opposite of [false,true]){
      const span=vertical?h:w,extent=vertical?w:h;
      const at=(i,j)=>{const p=opposite?extent-1-i:i;return vertical?ix(p,j):ix(j,p)};
      let runs=0,prev=false,start=0,end=0;
      const tones=[];
      for(let i=0;i<band;i++){
        const mid=at(i,span>>1),on=diff(mid)>0;
        // Compare straight portions only. A large rounded end or a
        // matching focus ring may occupy most of the vertical side.
        const inset=vertical?Math.ceil(h*.42):Math.ceil(h*.5);
        for(let j=inset;j<span-inset;j++)if(diff(at(i,j),mid)>1)return;
        if(on){
          if(!prev){
            if(!runs&&i>s||runs&&i-end>3*s)return;
            start=i;runs++;tones.push(mid);
          }
          end=i+1;
          if(end-start>3*s||runs>2)return;
          if(diff(mid)>diff(tones[runs-1]))tones[runs-1]=mid;
        }
        prev=on;
      }
      if(!runs||end>=band||tones.some(i=>diff(i)<8))return;
      rails.push({runs,end,start,tones});
    }
    const {runs,start}=rails[0];
    if(rails.some(a=>a.runs!==runs||Math.abs(a.start-start)>s)||
       runs===2&&(start<3*s||start>5*s))return;
    const [left,right,top,bottom]=rails.map(a=>a.end);
    const pigments=rails[0].tones.map((_,k)=>rails.reduce((j,a)=>diff(j)>diff(a.tones[k])?j:a.tones[k],0));
    if(pigments.some(j=>diff(j)<12))return;
    const mask=new Uint8Array(n),inside=new Uint8Array(n),marks=[];
    let l=w,t=h,r=0,b=0,ink=0,count=0;
    // Require one centered label and a continuous clear band separating
    // it from the border. A panel, a divider or a shadow is not a label.
    const margin=Math.max(...rails.map(a=>a.end))+s;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=ix(u,v),k=v*w+u;
      if(!diff(i))continue;
      mask[k]=1;marks.push(k);
      if(Math.min(u,w-1-u,v,h-1-v)<margin)continue;
      if(Math.min(u,w-1-u)<h*.42)continue;
      if(v<margin+s||v>=h-margin-s)return;
      l=Math.min(l,u);r=Math.max(r,u+1);t=Math.min(t,v);b=Math.max(b,v+1);
      if(diff(i)>diff(ink))ink=i;
      count++;
    }
    if(diff(ink)<65||count<14*s*s||count>n*.16||r-l<Math.max(12*s,w*.08)||
       r-l>w*.8||b-t<h*.14||b-t>h*.62||Math.abs(l+r-w)>w*.09||Math.abs(t+b-h)>h*.18)return;
    // Each row of a hollow rounded rectangle has a single interior
    // span. Check the step between consecutive spans too, so a missing
    // corner cannot leak into the gap around a focus ring.
    const closed=(row,a,z)=>a>=z||mask.subarray(row+a,row+z).indexOf(0)<0;
    let prevL,prevR,area=0;
    for(let v=top;v<h-bottom;v++){
      const row=v*w,letter=v>=t&&v<b;
      let low=letter?l:w>>1,high=letter?r:w>>1;
      while(low>0&&!mask[row+low-1])low--;
      while(high<w&&!mask[row+high])high++;
      if(low<left||high>w-right||low>=high||low>h*.43||high<w-h*.43)return;
      if(v===top){
        if(!closed(row-w,low,high))return;
      }else if(!closed(row,prevL,low)||!closed(row,high,prevR)||
        !closed(row-w,low,prevL)||!closed(row-w,prevR,high))return;
      if(v===h-bottom-1&&!closed(row+w,low,high))return;
      inside.fill(1,row+low,row+high);
      mask.fill(1,row+low,row+high);
      area+=high-low;prevL=low;prevR=high;
    }
    if(area<(w-left-right)*(h-top-bottom)*.94||cornerIsland(d,w,h,s,base,2))return;
    // A one-pixel stroke can be divided almost equally between two
    // rows. Require that split on all four straight sections and a
    // stronger, consistent peak in all four turns. A real two-pixel
    // border stays at full opacity.
    function dividedStroke(){
      if(s!==1||runs!==1||rails.some(a=>a.start||a.end!==2)||
         mask[0]||mask[w-1]||mask[n-w]||mask[n-1])return 1;
      const mid=pigments[0],span=diff(mid),strengths=[];
      for(const x of [0,1])for(const j of [ix(x,h>>1),ix(w-1-x,h>>1),ix(w>>1,x),ix(w>>1,h-1-x)]){
        if(diff(j,mid)>2)return 1;
        strengths.push(diff(j));
      }
      const gain=2*strengths.reduce((a,b)=>a+b,0)/(strengths.length*span);
      if(base.some((v,k)=>v+gain*(d[mid+k]-v)<-3||v+gain*(d[mid+k]-v)>258))return 1;
      const peaks=[],size=Math.min(16,Math.floor(h*.38));
      for(const x of [0,w-size])for(const y of [0,h-size]){
        let peak=0;
        for(let v=y;v<y+size;v++)for(let u=x;u<x+size;u++)peak=Math.max(peak,diff(ix(u,v)));
        if(peak<span*1.3)return 1;
        peaks.push(peak);
      }
      return Math.max(...peaks)-Math.min(...peaks)<=Math.max(4,span*.09)?gain:1;
    }
    const borderGain=dividedStroke();
    // A square frame may have corner pieces of a second solid color.
    // Account for every sample along the sides and in each of the four
    // joints. Keep those colors independent of the centered lettering.
    function squareJoints(){
      if(runs!==1||rails.some(a=>a.start||a.end!==left)||!diff(ix(0,0)))return false;
      const joint=ix(0,0),straight=pigments[0];
      if(diff(joint,straight)<2)return false;
      for(let v=0;v<h;v++)for(let u=0;u<w;u++){
        const side=u<left||u>=w-left,cap=v<left||v>=h-left;
        if(!side&&!cap){u=w-left-1;continue}
        if(diff(ix(u,v),side&&cap?joint:straight))return false;
      }
      return true;
    }
    const square=squareJoints();
    // Resolve each border and the letters independently. A dark gray
    // stroke must stay dark gray on a new color, not translucent black.
    const cover=new Float32Array(n),letterTone=[ink];
    for(const i of marks){
      if(square&&!inside[i]){cover[i]=1;continue}
      const j=ix(i%w,Math.floor(i/w));
      let best=Infinity,weight=0;
      for(const tone of inside[i]?letterTone:pigments){
        const strength=diff(j)/diff(tone);
        const gain=inside[i]?1:borderGain;
        if(strength>1.08*gain)continue;
        let distance=0;
        for(let k=0;k<3;k++)
          distance=Math.max(distance,Math.abs(d[j+k]-base[k]-strength*(d[tone+k]-base[k])));
        if(distance<best){best=distance;weight=Math.min(1,strength/gain)}
      }
      if(best>4)return;
      cover[i]=weight;
    }
    // Two half-covered endpoints make a 3/4-covered joint. Use that
    // interpretation only for four identical single-pixel corners on
    // otherwise solid rails. A painted joint of the very same blended
    // color is indistinguishable after flattening.
    let ambiguousCorners=false;
    if(square&&left===1&&diff(pigments[0])>=32){
      const corner=ix(0,0),rail=pigments[0];
      if(base.every((v,k)=>Math.abs(4*d[corner+k]-v-3*d[rail+k])<=5)){
        ambiguousCorners=true;
        for(const i of [0,w-1,n-w,n-1])cover[i]=.75;
      }
    }
    // Dark square joins can mimic those four peaks. A divided edge
    // needs a complete rounded contour that renders back to the input.
    let compared=square||borderGain>1;
    if(borderGain>1&&!fitCorners(cover,mask,w,h,s,rails,diff(pigments[0])*borderGain,true))return;
    function render(percent,solidCorners=false){
      if(!Number.isInteger(percent)||percent<0||percent>100)throw Error('Choose a fill opacity between 0 and 100 percent.');
      if(!compared){
        fitCorners(cover,mask,w,h,s,rails,diff(pigments.at(-1)),false);
        compared=true;
      }
      const pixels=new Uint8ClampedArray(4*n),alpha=percent/100;
      for(let i=0;i<n;i++)if(mask[i]){
        const j=ix(i%w,Math.floor(i/w));
        // Estimate coverage from the strongest channel. A one-level
        // rounding error in a nearly saturated channel must not turn
        // a faint edge into a heavy stroke on a new color.
        let amount=cover[i]+(inside[i]?alpha*(1-cover[i]):0);
        if(ambiguousCorners&&solidCorners&&(i===0||i===w-1||i===n-w||i===n-1))amount=1;
        if(!amount)continue;
        amount=Math.max(1,Math.round(255*amount))/255;
        for(let k=0;k<3;k++)pixels[4*i+k]=base[k]+(d[j+k]-base[k])/amount;
        pixels[4*i+3]=255*amount;
      }
      return put(pixels,w,h).toDataURL();
    }
    const frameWidth=(w-rails[0].start-rails[1].start)/s;
    const inset=runs===1&&!start&&left===right&&left===top&&left===bottom?left/s:undefined;
    return {outline:true,frameWidth,inset,focus:runs===2,base,floor:0,mask,render,ambiguousCorners};
  }
  // A uniform surround cannot tell us whether the face was translucent.
  // Recover two independent masks instead. The user's opacity choice
  // affects the face only, including its antialiased contour.
  function flatFill(img,a,s,evidence){
    if(a.w===a.h&&a.scene?.fillOpacity!=null&&a.scene.stencil)
      return roundMenu(img,a,s);
    if(a.kind!=='button'||a.h<24||a.h>104||a.w<a.h*1.8||a.w>420||
       ![a.x,a.y,a.w,a.h].every(Number.isInteger)||![1,2].includes(s))return;
    const {x,y,w,h}=rect(a,s);
    if(w*h>180000||x<2||y<2||x+w+2>img.naturalWidth||y+h+2>img.naturalHeight)return;
    const pad=2,W=w+4,d=read(img,x-pad,y-pad,W,h+4).data;
    const at=(u,v)=>4*((v+pad)*W+u+pad);
    const color=p=>[d[p],d[p+1],d[p+2]],base=color(0);
    const face=color(at(Math.floor(w*.5),Math.floor(h*.16)));
    if(a.strokeBox||a.scene?.fillOpacity!=null){
      const outline=strokeFrame(d,w,h,s);
      if(outline||a.strokeBox)return outline;
    }
    let min=0;
    for(let k=0;k<3;k++){
      const diff=face[k]-base[k];
      if(diff)min=Math.max(min,diff/((diff>0?255:0)-base[k]));
    }
    if(min<.065||min>.63)return;
    let far=0,ink;
    for(let v=-pad;v<h+pad;v++)for(let u=-pad;u<w+pad;u++){
      const j=at(u,v);
      if(d[j+3]!==255)return;
      if(u<0||v<0||u>=w||v>=h){
        if(d[j]!==base[0]||d[j+1]!==base[1]||d[j+2]!==base[2])return;
      }else if(Math.abs(u+.5-w/2)<.35*w&&Math.abs(v+.5-h/2)<.3*h){
        const length=(d[j]-face[0])**2+(d[j+1]-face[1])**2+(d[j+2]-face[2])**2;
        if(length>far){far=length;ink=color(j)}
      }
    }
    if(far<55**2)return;
    if(evidence){
      // Reserve the decision even when the brand art has more colors
      // than we can isolate. A failed fit is not evidence for opacity.
      let checked=0,agrees=0;
      for(const v of [Math.floor(.16*h),Math.floor(.84*h)])
        for(let u=Math.ceil(h/2);u<w-h/2;u++){
          const i=at(u,v);
          checked++;
          if(face.every((c,k)=>Math.abs(d[i+k]-c)<=3))agrees++;
        }
      if(checked&&agrees>=checked*.95)evidence.base=base;
    }
    const mask=new Uint8Array(w*h),amount=new Float32Array(w*h),letters=new Float32Array(w*h);
    let label=0,core=0;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const j=at(u,v),i=v*w+u;
      const middle=Math.abs(u+.5-w/2)<w*.42&&Math.abs(v+.5-h/2)<h*.3;
      const from=middle?face:base,to=middle?ink:face;
      let dot=0,span=0;
      for(let k=0;k<3;k++){
        const dist=to[k]-from[k];
        dot+=dist*(d[j+k]-from[k]);span+=dist*dist;
      }
      if(!span)return;
      const value=limit(dot/span,0,1);
      const edge=!middle&&Math.min(u,v,w-1-u,h-1-v)<2*s;
      for(let k=0;k<3;k++)if(Math.abs(from[k]+value*(to[k]-from[k])-d[j+k])>(edge?6:3))return;
      if(middle){
        if(value>.92)core++;
        if(value>.28)label++;
        letters[i]=value;amount[i]=1;
      }else{
        const padding=Math.hypot(Math.max(0,h/2-u-.5,u+.5-w+h/2),v+.5-h/2);
        if(padding<h/2-1.5&&value<.95)return;
        amount[i]=value;
      }
      if(amount[i]>.005)mask[i]=1;
    }
    if(label<10*s*s||label>w*h*.15||core<5*s*s)return;
    const floor=Math.ceil(100*min-1e-6);
    function render(percent){
      if(!Number.isInteger(percent)||percent<floor||percent>100)throw Error('Choose a fill opacity within the available range.');
      const alpha=percent/100;
      const paint=face.map((v,k)=>base[k]+(v-base[k])/alpha);
      const pixels=new Uint8ClampedArray(w*h*4);
      for(let i=0;i<amount.length;i++){
        const g=letters[i],weight=amount[i]*alpha*(1-g),opacity=g+weight;
        if(!opacity)continue;
        for(let k=0;k<3;k++)pixels[4*i+k]=(ink[k]*g+paint[k]*weight)/opacity;
        pixels[4*i+3]=255*opacity;
      }
      return put(pixels,w,h).toDataURL();
    }
    return {floor,render,mask,base};
  }
  // Look for a closed, filled island against a separately observed
  // gradient. No OCR is required here. A second native-scale material
  // check is mandatory before a result can become a control.
  function islands(crop){
    if(!crop)return [];
    const {x,y,w,h,data:d}=crop,n=w*h;
    if(w<54||h<32||n>100000)return [];
    const sample=ramp(d,w,h);
    if(!sample)return [];
    const mask=new Uint8Array(n);
    for(let i=0;i<n;i++){
      const u=i%w,v=Math.floor(i/w),p=i*4;
      if(d[p+3]!==255)return [];
      const edge=Math.min(u,v,w-1-u,h-1-v)<2;
      for(let k=0;k<3;k++){
        const delta=Math.abs(d[p+k]-sample(u,v,k));
        if(edge&&delta>5)return [];
        if(delta>7){mask[i]=1;break}
      }
    }
    const results=[],queue=new Int32Array(n);
    const push=i=>{if(mask[i]){mask[i]=0;queue[count++]=i}};
    let count=0;
    for(let i=0;i<n;i++)if(mask[i]){
      count=0;push(i);
      let l=w,r=0,t=h,b=0;
      for(let j=0;j<count;j++){
        const k=queue[j],u=k%w,v=Math.floor(k/w);
        l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
        push(k-1);push(k+1);push(k-w);push(k+w);
      }
      const width=r-l+1,height=b-t+1;
      if(height<22||height>104||width>380||width<height*1.65&&Math.abs(width-height)>2)continue;
      // A transparent center can leave just a narrow connected rim.
      // Symmetric straight edges are necessary but never sufficient.
      const outline=count<height*width*.71;
      if(outline){
        if(width<height*1.8||count<1.3*(width+height)||count>width*height*.21)continue;
        let straight=0;
        for(let j=0;j<count;j++){
          const k=queue[j],u=k%w-l,v=Math.floor(k/w);
          if((v===t||v===b)&&u>=height/2&&u<width-height/2)straight++;
        }
        if(straight<1.8*(width-height))continue;
      }
      results.push({x:x+l,y:y+t,w:width,h:height,kind:'button',unit:'control',
        measuredFrame:true,soft:true,outline,name:width>=height*1.65?'Button':'Icon'});
      if(results.length>12)return [];
    }
    return results;
  }
  // Compare the independently measured surface to a strip of paint.
  // The variation that still passes through the strip tells us its alpha.
  function fitTone(ix,d,paper,constrain=false){
    const m=[0,0,0],b=[0,0,0],a=[0,0,0],z=[0,0,0];
    for(const p of ix)for(let k=0;k<3;k++){m[k]+=paper[p+k];b[k]+=d[p+k]}
    for(let k=0;k<3;k++){m[k]/=ix.length;b[k]/=ix.length}
    for(const p of ix)for(let k=0;k<3;k++){
      const difference=paper[p+k]-m[k];a[k]+=difference*difference;z[k]+=difference*(d[p+k]-b[k]);
    }
    const total=a[0]+a[1]+a[2];
    if(total<ix.length*2)return;
    let opacity=1-(z[0]+z[1]+z[2])/total;
    if(constrain){
      // Project a small regression error to the physically possible
      // gamut. Reject a large correction instead of inventing a color.
      const min=Math.max(...m.map((v,k)=>Math.abs(b[k]-v)/Math.max(1,b[k]>v?255-v:v)));
      if(min>opacity+.055)return;
      opacity=Math.max(opacity,min);
    }
    const intercept=b.map((v,k)=>v-(1-opacity)*m[k]);
    const tone=intercept.map(v=>v/opacity);
    return {opacity,tone,intercept};
  }
  // A colored outline and its label may have completely different
  // paint. Require a closed, thin rim around a clear interior, and
  // independently verify every text pixel with the recognition boxes.
  function stroke(a,s,d,base,words,gentle=false){
    const {x,y,w,h}=rect(a,s),n=w*h;
    if(a.h<20||a.w<1.8*a.h||a.h>112||n>240000)return;
    const boxes=words.filter(o=>o.photo==='word').map(o=>rect(o,s)).filter(o=>
      o.x>=x+.18*h&&o.y>=y+.14*h&&o.x+o.w<=x+w-.18*h&&o.y+o.h<=y+h-.14*h);
    if(!boxes.length||boxes.length>8)return;
    const samples=[];
    for(let u=Math.ceil(h/2)+s;u<w-h/2-s;u++)samples.push(u*4,(u+(h-1)*w)*4);
    const model=fitTone(samples,d,base);
    if(!model||model.opacity<.14||model.opacity>1.025||model.tone.some(c=>c< -8||c>263))return;
    const rim=model.tone.map(c=>limit(c,0,255));
    for(const p of samples)for(let k=0;k<3;k++)
      if(Math.abs(d[p+k]-model.intercept[k]-(1-model.opacity)*base[p+k])>(gentle?4:3))return;
    const text=new Uint8Array(n);
    let q=0,far=0;
    for(const b of boxes){
      const l=b.x-x,t=b.y-y;
      for(let v=t-s;v<t+b.h+s;v++)for(let u=l-s;u<l+b.w+s;u++){
        const i=v*w+u,p=4*i;
        if(text[i])continue;
        text[i]=1;
        const length=(d[p]-base[p])**2+(d[p+1]-base[p+1])**2+(d[p+2]-base[p+2])**2;
        if(length>far){far=length;q=p}
      }
    }
    if(far<65**2)return;
    const ink=[d[q],d[q+1],d[q+2]],pixels=new Uint8ClampedArray(d.length);
    let core=0,left=0,right=0;
    for(let v=0;v<h;v++){
      let runs=0,last=false;
      for(let u=0;u<w;u++){
        const i=v*w+u,p=4*i;
        if(d[p+3]!==255||base[p+3]!==255)return;
        if(gentle&&Math.max(Math.abs(d[p]-base[p]),Math.abs(d[p+1]-base[p+1]),
           Math.abs(d[p+2]-base[p+2]))<=5){last=false;continue}
        const target=text[i]?ink:rim;
        let den=0,num=0;
        for(let k=0;k<3;k++){
          const axis=target[k]-base[p+k];
          den+=axis*axis;num+=axis*(d[p+k]-base[p+k]);
        }
        if(den<45**2)return;
        const t=limit(num/den,0,1),active=t>model.opacity*.3&&!text[i];
        if(active&&!last)runs++;
        last=active;
        if(text[i]){
          if(t>.92)core++;
        }else{
          const depth=h/2-Math.hypot(Math.max(0,h/2-u-.5,u+.5-w+h/2),v+.5-h/2);
          if(depth>3.7*s&&t>.035||t>model.opacity+.05)return;
          if(Math.abs(v+.5-h/2)<=s&&active){if(u===0)left++;if(u===w-1)right++}
        }
        for(let k=0;k<3;k++){
          const value=base[p+k]+t*(target[k]-base[p+k]);
          if(Math.abs(value-d[p+k])>(gentle?5.5:3.5))return;
          pixels[p+k]=target[k];
        }
        if(t>.012)pixels[p+3]=255*t;
      }
      if(v>=4*s&&v<h-4*s&&runs!==2)return;
    }
    if(!left||!right||core<6*s*s||core>n*.21)return;
    return {pixels,tint:0};
  }
  // A uniform, colored face transmits the same fraction of the ramp
  // in each channel. Measure that fraction using only exposed padding.
  // Letter and edge coverage are estimated independently at source size.
  function material(w,h,s,d,paper,gentle=false,evidence){
    const n=w*h,shape=Math.abs(w-h)<=2*s;
    if(h<24*s||h>104*s||(!shape&&(w<1.65*h||w>440*s))||n>210000)return;
    const depth=(u,v)=>h/2-Math.hypot(Math.max(0,h/2-u,u-w+h/2),v-h/2);
    const data=[];
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=v*w+u,p=4*i;
      if(d[p+3]!==255||paper[p+3]!==255)return;
      if(depth(u+.5,v+.5)<2*s)continue;
      if(shape?Math.hypot(u+.5-w/2,v+.5-h/2)<h*.33:Math.abs(v+.5-h/2)<h*.265)continue;
      data.push(p);
    }
    if(data.length<n*.06)return;
    const test=fitTone(data,d,paper,gentle);
    if(!test||test.opacity<.055||test.tone.some(v=>v< -17||v>272))return;
    if(test.opacity>.72){
      // A constant face over a varying surround is directly observable.
      // Never round a high but uncertain opacity up to a solid.
      const p=data[0];
      if(!data.every(i=>d[i]===d[p]&&d[i+1]===d[p+1]&&d[i+2]===d[p+2]))return;
      test.opacity=1;test.intercept=[d[p],d[p+1],d[p+2]];
    }
    const face=(p,k)=>test.intercept[k]+(1-test.opacity)*paper[p+k];
    let active=0,far=0,q=0;
    for(const p of data)for(let k=0;k<3;k++)if(Math.abs(face(p,k)-d[p+k])>(gentle?4.5:3.2))return;
    // The perimeter may transmit light even when the inner lettering
    // or an extra stripe prevents a trustworthy separation.
    if(evidence)evidence.transmits=true;
    for(let i=0;i<n;i++){
      const u=i%w+.5,v=Math.floor(i/w)+.5,p=i*4;
      if(Math.abs(v-h/2)>h*.29||Math.abs(u-w/2)>w*.41)continue;
      const length=(d[p]-face(p,0))**2+(d[p+1]-face(p,1))**2+(d[p+2]-face(p,2))**2;
      if(length>far){far=length;q=p}
    }
    if(far<48**2)return;
    const ink=[d[q],d[q+1],d[q+2]],pixels=new Uint8ClampedArray(d.length);
    let l=w,t=h,r=0,b=0,core=0;
    for(let i=0;i<n;i++){
      const u=i%w+.5,v=Math.floor(i/w)+.5,p=i*4;
      const center=Math.abs(v-h/2)<=h*.29&&Math.abs(u-w/2)<=w*.41&&depth(u,v)>s*1.5;
      let a=0,m=0;
      for(let k=0;k<3;k++){
        const origin=center?face(p,k):paper[p+k],end=center?ink[k]:face(p,k);
        a+=(d[p+k]-origin)*(end-origin);m+=(end-origin)**2;
      }
      if(m<10**2)return;
      const factor=limit(a/m,0,1);
      for(let k=0;k<3;k++){
        const origin=center?face(p,k):paper[p+k],end=center?ink[k]:face(p,k);
        const edge=!center&&Math.min(u,v,w-u,h-v)<2*s;
        if(Math.abs(origin+(end-origin)*factor-d[p+k])>(edge?7:gentle?5:4))return;
      }
      if(center&&factor>.22){
        if(factor>.91)core++;
        l=Math.min(l,u);t=Math.min(t,v);r=Math.max(r,u);b=Math.max(b,v);
        active++;
      }
      if(!center&&depth(u,v)>1.5*s&&factor<.86)return;
      const alpha=center?test.opacity+(1-test.opacity)*factor:test.opacity*factor;
      if(alpha<.012)continue;
      const byte=Math.round(255*alpha);
      for(let k=0;k<3;k++)pixels[p+k]=paper[p+k]+255*(d[p+k]-paper[p+k])/byte;
      pixels[p+3]=byte;
    }
    if(core<5*s*s||active>n*.25||r-l<5*s||b-t<5*s||Math.abs(l+r-w)>.28*w||Math.abs(t+b-h)>.19*h)return;
    return {pixels,tint:Math.round(test.opacity*100)};
  }
  // A soft button over a ramp can look opaque when copied as a crop.
  // Only separate it when the words, fill and four edges can all be
  // explained by one neutral ink over the independently measured ramp.
  function tint(a,s,d,base,words){
    const {x,y,w,h}=rect(a,s),n=w*h;
    if(a.h<20||a.h>112||a.w<1.8*a.h||a.w>520||n>240000||![1,2].includes(s)||
       ![a.x,a.y,a.w,a.h].every(Number.isInteger))return;
    const boxes=words.filter(o=>o.photo==='word').map(o=>rect(o,s)).filter(o=>
      o.x>=x+.17*h&&o.y>=y+.12*h&&o.x+o.w<=x+w-.17*h&&o.y+o.h<=y+h-.12*h);
    if(!boxes.length||boxes.length>9)return;
    // A flat grey patch admits several interpretations. Require
    // independently varying background samples and solid lettering.
    let span=0;
    for(const i of [4*(w-1),4*(n-w),4*(n-1)])
      for(let k=0;k<3;k++)span=Math.max(span,Math.abs(base[k]-base[i+k]));
    if(span<8)return;
    const text=new Uint8Array(n);
    let white=0,black=0;
    for(const box of boxes){
      const l=box.x-x,t=box.y-y;
      for(let v=t-s;v<t+box.h+s;v++)for(let u=l-s;u<l+box.w+s;u++){
        const i=v*w+u,p=4*i;
        if(text[i])continue;
        text[i]=1;
        if(Math.min(d[p],d[p+1],d[p+2])>=250)white++;
        if(Math.max(d[p],d[p+1],d[p+2])<=5)black++;
      }
    }
    if(Math.max(white,black)<5*s*s||Math.min(white,black)>0)return;
    // Measured words can split a glyph. Only bridge small gaps
    // between vertically overlapping runs on this one baseline.
    boxes.sort((a,b)=>a.x-b.x);
    for(let i=1;i<boxes.length;i++){
      const left=boxes[i-1],right=boxes[i],l=left.x+left.w-x,r=right.x-x;
      const top=Math.max(left.y,right.y)-y,bottom=Math.min(left.y+left.h,right.y+right.h)-y;
      if(r>l&&r-l<=Math.min(left.h,right.h)*.35&&bottom-top>=Math.max(left.h,right.h)*.7){
        for(let v=top;v<bottom;v++)text.fill(1,v*w+l,v*w+r);
      }
    }
    const ink=white?255:0,alpha=new Float32Array(n);
    let sum=0,count=0;
    for(let i=0;i<n;i++){
      const p=i*4;
      if(d[p+3]!==255||base[p+3]!==255)return;
      let den=0,num=0;
      for(let k=0;k<3;k++){
        const axis=ink-base[p+k];
        den+=axis*axis;num+=axis*(d[p+k]-base[p+k]);
      }
      if(den<72*72)return;
      const t=limit(num/den,0,1);
      for(let k=0;k<3;k++)if(Math.abs(base[p+k]+t*(ink-base[p+k])-d[p+k])>3.5)return;
      alpha[i]=t;
      if(!text[i]){
        const u=i%w,v=Math.floor(i/w);
        if(u>=h/2&&u<w-h/2&&v>=3*s&&v<h-3*s){sum+=t;count++}
      }
    }
    if(count<n*.12)return;
    const face=sum/count;
    if(face>.62||face>.018&&face<.065)return;
    // The inner capsule must be uninterrupted, except exactly where
    // the OCR words sit. Any crossing, second icon or highlight fails.
    const edges=[0,0,0,0],totals=[0,0,0,0];
    let core=0;
    for(let i=0;i<n;i++){
      const u=i%w+.5,v=Math.floor(i/w)+.5,t=alpha[i],r=h/2;
      if(!text[i]){
        const depth=r-Math.hypot(Math.max(0,r-u,u-w+r),v-r);
        if(depth>=3*s&&Math.abs(t-face)>.033)return;
      }else if(t>face+.22)core++;
      const side=u>=r&&u<=w-r?(v<1?0:v>h-1?1:-1):
        Math.abs(v-r)<=Math.max(.6,r*.085)?(u<1?2:u>w-1?3:-1):-1;
      if(side>=0){
        // An antialiased cap may cover only part of its outermost
        // pixel. Confirm an uninterrupted face just inside the edge.
        const value=side>=2&&face>.06?Math.max(t,alpha[i+(side===2?1:-1)]):t;
        totals[side]++;if(value>Math.max(.065,face-.03))edges[side]++;
      }
    }
    if(core<8*s*s||core>n*.2||edges.some((v,k)=>!v||v<totals[k]*.95))return;
    const pixels=new Uint8ClampedArray(d.length);
    for(let i=0;i<n;i++){
      const t=alpha[i],p=i*4;
      if(t<.012)continue;
      pixels[p]=pixels[p+1]=pixels[p+2]=ink;
      pixels[p+3]=255*t;
    }
    return {pixels,tint:face<=.018?0:Math.round(face*100)};
  }
  function project(img,a,s,d,w,h,ink,support,rim,letters,core,round){
    const verified=outlineStrip(img,a,s,d,w,h,support);
    const n=w*h,base=verified?.pixels||fill(img,a,s,support);
    if(!base)return;
    const pixels=new Uint8ClampedArray(d.length),mask=new Uint8Array(n);
    let hits=0;
    const sample=verified?.strip||support;
    for(let i=0;i<n;i++)if(sample[i]){
      const p=i*4;
      let norm=0,projection=0;
      for(let k=0;k<3;k++){
        const v=ink[k]-base[p+k];projection+=v*(d[p+k]-base[p+k]);norm+=v*v;
      }
      if(norm<1600)return;
      const alpha=limit(projection/norm,0,1);
      // On a verified background, recover the faintest antialiased ink.
      // A different pigment in the same area must keep the old threshold.
      let coherent=!!verified;
      for(let k=0;coherent&&k<3;k++)
        coherent=Math.abs((d[p+k]-base[p+k])-alpha*(ink[k]-base[p+k]))<=1;
      if(!support[i]&&!coherent)continue;
      const minimum=coherent?1/512:round&&a.ringInset===1 ? .011 :
        round ? (letters[i]||a.corner ? .018 : .06) : (letters[i]||rim[i] ? .018 : .065);
      if(alpha<minimum)continue;
      if(!rim[i])hits++;
      mask[i]=1;
      for(let k=0;k<3;k++)pixels[p+k]=ink[k];
      pixels[p+3]=255*alpha;
    }
    // Matching the pigment is insufficient. A separate hairline can be
    // the same color as antialiasing. Retain only components connected
    // through visible pixels to a measured stroke or letter core.
    if(verified){
      const queue=new Uint32Array(n);
      let tail=0;
      function visit(i){
        if(mask[i]===1){mask[i]=2;queue[tail++]=i}
      }
      for(let i=0;i<n;i++)if(letters[i]||rim[i]&&pixels[i*4+3]>=32)visit(i);
      for(let j=0;j<tail;j++){
        const i=queue[j],u=i%w;
        for(let p=i>=w?i-w:i;p<=i+w&&p<n;p+=w){
          if(u)visit(p-1);
          visit(p);
          if(u<w-1)visit(p+1);
        }
      }
      for(let i=0;i<n;i++)if(mask[i]){
        if(mask[i]===2){mask[i]=1;continue}
        mask[i]=0;pixels.fill(0,i*4,i*4+4);
        if(!rim[i])hits--;
      }
    }
    if(hits<core*.88||hits>n*.19)return;
    return {pixels,mask,w,h};
  }
  return {mask,rect,read,put,make,solid,extend,fill,footprint,outline,tint,ramp,flatBox,squareFringe,flatFill,islands,material,stroke,cleanEdge,square,sparse,floating,diskMaterial,roundMenu,stackBounds,stackLayer,strokeFrame,cornerIsland,splitStroke,splitControl};
}
const Backdrop=makeBackdrop();
if(typeof module!=='undefined'&&module.exports)module.exports=Backdrop;
