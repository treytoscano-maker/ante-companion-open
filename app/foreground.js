'use strict';
// Vision occasionally returns one silhouette for a product and an adjoining
// round object. Split only a very specific, flat graphic. Never segment an
// internal logo or invent the shape hidden behind the front object.
const AnteForeground=(()=>{
  const key=(rgba,i)=>((rgba[i]>>4)<<8)|((rgba[i+1]>>4)<<4)|(rgba[i+2]>>4);
  function split(region,rgba,w,h,width,height){
    const a=region.subject,sx=w/width,sy=h/height;
    const left=Math.max(0,Math.floor(a.x*sx)),top=Math.max(0,Math.floor(a.y*sy));
    const right=Math.min(w,Math.ceil((a.x+a.w)*sx)),bottom=Math.min(h,Math.ceil((a.y+a.h)*sy));
    if(right-left<64||bottom-top<64)return;
    const pixels=new Int32Array(4096),samples=new Int32Array(4096);
    let count=0,main=-1,side=-1;
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
      const p=(y*w+x)*4;
      if(rgba[p+3]<248||!region.test((x+.5)/sx,(y+.5)/sy))continue;
      const k=key(rgba,p);
      pixels[k]++;samples[k]=p;count++;
    }
    if(count<2400)return;
    for(let i=0;i<pixels.length;i++){
      if(main<0||pixels[i]>pixels[main]){side=main;main=i}
      else if(side<0||pixels[i]>pixels[side])side=i;
    }
    if(pixels[main]<count*.48||pixels[side]<count*.08||pixels[side]>pixels[main]*.7||
       pixels[main]+pixels[side]<count*.76)return;
    const m=samples[main],s=samples[side];
    const delta=(i,j)=>Math.max(Math.abs(rgba[i]-rgba[j]),Math.abs(rgba[i+1]-rgba[j+1]),Math.abs(rgba[i+2]-rgba[j+2]));
    if(delta(m,s)<70)return;
    function box(k){
      let x0=right,x1=left,y0=bottom,y1=top;
      for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
        if(key(rgba,(y*w+x)*4)!==k||!region.test((x+.5)/sx,(y+.5)/sy))continue;
        x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
      }
      return {l:x0,r:x1+1,t:y0,b:y1+1,w:x1+1-x0,h:y1+1-y0};
    }
    const body=box(main),piece=box(side);
    const ratio=piece.w/piece.h,coverage=pixels[side]/(piece.w*piece.h);
    if(Math.min(piece.w,piece.h)<24||ratio<.72||ratio>1.38||
        coverage<.68||coverage>.88||pixels[main]<body.w*body.h*.63)return;
    const xProtrusion=Math.max(body.l-piece.l,piece.r-body.r)/piece.w;
    const yProtrusion=Math.max(body.t-piece.t,piece.b-body.b)/piece.h;
    const exposure=Math.max(xProtrusion,yProtrusion);
    if(exposure<.49||exposure>1.02||Math.min(xProtrusion,yProtrusion)>.44)return;
    // The candidate needs a solid central disk with empty outer corners.
    // Stripes, rectangles with a knockout, and lettering usually fail here.
    let core=0,solid=0,rim=0,outside=0;
    for(let y=piece.t;y<piece.b;y++)for(let x=piece.l;x<piece.r;x++){
      const radius=((x+.5-piece.l)*2/piece.w-1)**2+((y+.5-piece.t)*2/piece.h-1)**2;
      const match=key(rgba,(y*w+x)*4)===side&&region.test((x+.5)/sx,(y+.5)/sy);
      if(radius<.78){core++;if(match)solid++}
      if(radius>1.24){rim++;if(match)outside++}
    }
    if(solid<core*.97||outside>rim*.05)return;
    const belongs=(u,v)=>{
      const x=Math.floor(u*sx),y=Math.floor(v*sy);
      if(x<piece.l-1||y<piece.t-1||x>piece.r||y>piece.b||x<0||y<0||x>=w||y>=h)return false;
      return delta((y*w+x)*4,s)<48;
    };
    const make=(x,y,r,b,test)=>({subject:{...a,x,y,w:r-x,h:b-y},test});
    const front=make(Math.max(0,Math.floor((piece.l-1)/sx)),Math.max(0,Math.floor((piece.t-1)/sy)),
      Math.min(width,Math.ceil((piece.r+1)/sx)),Math.min(height,Math.ceil((piece.b+1)/sy)),
      (u,v)=>region.test(u,v)&&belongs(u,v));
    // Keep only the remaining visible mask and bound it tightly, including
    // colored trim. Abort if the original object would still span both.
    let l=right,r=left,t=bottom,b=top;
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
      const u=(x+.5)/sx,v=(y+.5)/sy;
      if(!region.test(u,v)||belongs(u,v))continue;
      if(x>=piece.l-2&&x<piece.r+2&&y>=piece.t-2&&y<piece.b+2&&
         (x<body.l-3||x>body.r+3||y<body.t-3||y>body.b+3))continue;
      l=Math.min(x,l);r=Math.max(x,r);t=Math.min(y,t);b=Math.max(y,b);
    }
    const x=Math.max(0,Math.floor((l-1)/sx)),y=Math.max(0,Math.floor((t-1)/sy));
    const x2=Math.min(width,Math.ceil((r+2)/sx)),y2=Math.min(height,Math.ceil((b+2)/sy));
    if(x2<=x||y2<=y||(x2-x)*(y2-y)>a.w*a.h*.91)return;
    const back=make(x,y,x2,y2,(u,v)=>u>=x&&u<x2&&v>=y&&v<y2&&region.test(u,v)&&!belongs(u,v));
    const axis=xProtrusion>yProtrusion?'x':'y';
    const edges=axis==='x'?[body.l/sx,body.r/sx]:[body.t/sy,body.b/sy];
    if(axis==='x'?piece.l<body.l:piece.t<body.t)edges.reverse();
    const limit=axis==='x'?(piece.l<body.l?piece.r:piece.l)/sx:(piece.t<body.t?piece.b:piece.t)/sy;
    const color=rgba[s]*65536+rgba[s+1]*256+rgba[s+2];
    back.subject.flat=[axis,...edges,'back',limit,color];
    front.subject.flat=[axis,...edges,'front',limit,color];
    return [back,front];
  }
  function refine(known,rgba,w,h,width,height){
    const list=known.flatMap(region=>split(region,rgba,w,h,width,height)||[region]);
    // Sometimes Vision already found both objects. Keep its masks and use
    // the same adjacency check to infer only the shared surface boundary.
    if(list.length>10)return list;
    let budget=w*h;
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const a=list[i].subject,b=list[j].subject;
      if(a.flat||b.flat||a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y)continue;
      const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
      const rect={x,y,w:Math.max(a.x+a.w,b.x+b.w)-x,h:Math.max(a.y+a.h,b.y+b.h)-y};
      budget-=rect.w*rect.h*w*h/(width*height);
      if(budget<0)return list;
      const both=split({subject:rect,test:(u,v)=>list[i].test(u,v)||list[j].test(u,v)},rgba,w,h,width,height);
      if(!both)continue;
      const [rear,front]=a.w*a.h>b.w*b.h?[a,b]:[b,a];
      const aligned=(p,q)=>Math.abs(p.x-q.x)+Math.abs(p.y-q.y)+Math.abs(p.w-q.w)+Math.abs(p.h-q.h)<.13*(p.w+p.h);
      if(aligned(rear,both[0].subject)&&aligned(front,both[1].subject)){
        rear.flat=both[0].subject.flat;front.flat=both[1].subject.flat;
      }
    }
    return list;
  }
  // Extend a visible flat band across a round foreground cut. Estimate the
  // far edge from the opposite contour. Only the two nearby colors can be
  // painted. Never reflect neighboring letters or details into the repair.
  function restore(img,a,s,d,support,paired){
    const [axis,start,end]=a.flat;
    const horizontal=axis==='x',sign=Math.sign(end-start);
    const w=a.w*s,h=a.h*s,len=horizontal?w:h,rows=horizontal?h:w;
    const at=horizontal?a.x*s:a.y*s,mirror=Math.round((start+end)*s)-at-len;
    if(mirror<0||mirror+len>(horizontal?img.naturalWidth:img.naturalHeight))return;
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const g=c.getContext('2d',{willReadFrequently:true});
    const strip=(x,y)=>{g.drawImage(img,x,y,w,h,0,0,w,h);return g.getImageData(0,0,w,h).data};
    const source=strip(a.x*s,a.y*s);
    const opposite=strip(horizontal?mirror:a.x*s,horizontal?a.y*s:mirror);
    const point=(u,r)=>horizontal?r*w+u:u*w+r;
    const distance=(array,i,j)=>Math.max(Math.abs(array[i]-source[j]),Math.abs(array[i+1]-source[j+1]),Math.abs(array[i+2]-source[j+2]));
    for(let r=0;r<rows;r++){
      const near=4*point(sign>0?0:len-1,r),far=4*point(sign>0?len-1:0,r);
      if(source[near+3]<250||source[far+3]<250)continue;
      if(distance(source,4*point(sign>0?2:len-3,r),near)>8||
         distance(source,4*point(sign>0?len-3:2,r),far)>8)continue;
      for(let u=0;u<len;u++){
        const p=point(u,r);
        if(!support[p])continue;
        const q=4*point(len-1-u,r);
        // The front object's patch must not bring back a body moved too.
        const inside=sign*(at+u+.5-end*s)<0;
        const ink=!paired&&inside&&distance(opposite,q,near)<distance(opposite,q,far)?near:far;
        d[4*p]=source[ink];d[4*p+1]=source[ink+1];d[4*p+2]=source[ink+2];
      }
    }
  }
  function separation(o){
    const a=o.lift;
    if(a.flat?.[3]!=='back'||o.r)return false;
    const [axis,start,end,,limit]=a.flat,horizontal=axis==='x';
    const where=horizontal?o.x:o.y,source=horizontal?a.x:a.y;
    const ratio=horizontal?o.w/a.w:o.h/a.h;
    const edge=where+(end-source)*ratio;
    return Math.sign(end-start)*(limit-edge)>1;
  }
  function distanceTo(d,i,color){
    return Math.max(Math.abs(d[i]-(color>>16)),Math.abs(d[i+1]-((color>>8)&255)),Math.abs(d[i+2]-(color&255)));
  }
  // On separation, continue flat horizontal or vertical bands to an
  // estimated edge. Use silhouettes for extent, never copy matching letters.
  function complete(ctx,a,s){
    const [axis,start,end,,limit,foreground]=a.flat;
    const w=a.w*s,h=a.h*s,horizontal=axis==='x',len=horizontal?w:h,rows=horizontal?h:w;
    const origin=(horizontal?a.x:a.y)*s,sign=Math.sign(end-start);
    const image=ctx.getImageData(0,0,w,h),d=image.data;
    const point=(u,r)=>4*(horizontal?r*w+u:u*w+r);
    const first=Math.round(limit*s-origin),last=Math.round(end*s-origin);
    if(Math.min(first,last)<0||Math.max(first,last)>=len||sign*(last-first)<1)return;
    const sum=Math.round((start+end)*s)-2*origin-1;
    for(let r=0;r<rows;r++){
      const band=first-sign*3;
      if(band<2||band>=len-2)continue;
      const base=point(band,r);
      if(d[base+3]!==255)continue;
      const tone=d[base]*65536+d[base+1]*256+d[base+2];
      if(distanceTo(d,point(band-1,r),tone)>6||distanceTo(d,point(band+1,r),tone)>6)continue;
      // A partially covered rim can contain foreground pigment even on
      // pixels retained by Vision. Remove only a blend of these two colors.
      const fg=[foreground>>16,(foreground>>8)&255,foreground&255];
      const channels=[0,1,2];
      const strongest=channels.reduce((c,k)=>Math.abs(fg[k]-d[base+k])>Math.abs(fg[c]-d[base+c])?k:c,0);
      const spread=fg[strongest]-d[base+strongest];
      for(let u=first-2*sign;u!==last;u+=sign){
        if(u<0||u>=len)continue;
        const opposite=sum-u;
        if(opposite<0||opposite>=len)continue;
        const to=point(u,r),from=point(opposite,r);
        if(d[from+3]<245||distanceTo(d,from,tone)>9)continue;
        if(d[to+3]){
          if(Math.abs(spread)<55)continue;
          const mix=(d[to+strongest]-d[base+strongest])/spread;
          if(mix<.02||mix>1||!channels.every(k=>Math.abs(d[to+k]-d[base+k]-mix*(fg[k]-d[base+k]))<=8))continue;
        }
        d.set(d.subarray(base,base+4),to);
      }
    }
    ctx.putImageData(image,0,0);
  }
  // A flat perimeter rules out using this shortcut on textured backgrounds.
  function field(a,w,h,d,support){
    const colors=new Map();
    const sample=p=>{
      const i=4*p,code=d[i]*65536+d[i+1]*256+d[i+2];
      if(d[i+3]===255)colors.set(code,(colors.get(code)||0)+1);
    };
    for(let x=0;x<w;x++){sample(x);sample((h-1)*w+x)}
    for(let y=1;y<h-1;y++){sample(y*w);sample(y*w+w-1)}
    const pair=[...colors].find(([,n])=>n>.72*(w+h-2)*2);
    if(!pair)return false;
    const bg=pair[0],front=a.flat[5];
    if(bg===front)return false;
    const original=support.slice();
    for(let i=0;i<w*h;i++){
      const j=4*i;
      if(distanceTo(d,j,front)<46){support[i]=0;continue}
      if(!original[i]){
        const x=i%w,y=Math.floor(i/w);
        if(distanceTo(d,j,bg)<2)continue;
        let near=false;
        for(let row=Math.max(0,y-2);row<=Math.min(h-1,y+2)&&!near;row++)
          for(let col=Math.max(0,x-2);col<=Math.min(w-1,x+2);col++)if(original[row*w+col]){near=true;break}
        if(!near)continue;
      }
      support[i]=1;
      d[j]=bg>>16;d[j+1]=(bg>>8)&255;d[j+2]=bg&255;
    }
    return true;
  }
  // The detector works at thumbnail resolution. For a small one-color
  // mark on a measured solid field, recover the missing antialiased edge
  // at capture resolution. Never enlarge the hit box or fill a hollow mark.
  function smallMark(rgba,w,h,s,seed){
    const n=w*h;
    if(!Number.isInteger(s)||s<1||s>3||Math.max(w,h)>84*s||Math.min(w,h)<12*s||
       n!==seed.length||rgba.length!==4*n)return;
    const rgb=i=>rgba[4*i]<<16|rgba[4*i+1]<<8|rgba[4*i+2];
    const paper=rgb(0),counts=new Map();
    let core=0,ink,most=0;
    for(let i=0;i<n;i++){
      if(rgba[4*i+3]!==255)return;
      const tone=rgb(i);
      if(tone===paper)continue;
      const x=i%w,y=Math.floor(i/w);
      if(x<2*s||y<2*s||x>=w-2*s||y>=h-2*s)return;
      if(!seed[i])continue;
      const count=(counts.get(tone)||0)+1;
      counts.set(tone,count);core++;
      if(count>most){most=count;ink=tone}
    }
    if(core<18*s*s||most<core*.55)return;
    const bg=[paper>>16,paper>>8&255,paper&255];
    const direction=[ink>>16,ink>>8&255,ink&255].map((v,c)=>v-bg[c]);
    const norm=direction.reduce((sum,d)=>sum+d*d,0);
    if(norm<40*40)return;
    // Trust only components which already contain detected ink. A separate
    // nearby dot must neither move with the mark nor get repaired away.
    const mask=new Uint8Array(n),queue=new Int32Array(n);
    let begin=0,end=0;
    const add=i=>{
      if(!mask[i]&&rgb(i)!==paper){mask[i]=1;queue[end++]=i}
    };
    // Trace exactly one connected mark. A generous initial box can also
    // include unrelated ink, even when that ink is the same color.
    for(let i=0;i<n&&!end;i++)if(seed[i])add(i);
    while(begin<end){
      const i=queue[begin++];
      add(i-1);add(i+1);add(i-w);add(i+w);
    }
    if(end>core*1.45)return;
    const radius=Math.max(2,Math.ceil(s*1.5));
    for(let i=0;i<n;i++){
      if(!mask[i]){
        // Avoid rewriting a neighbor under the source repair fringe.
        if(rgb(i)!==paper)return;
        continue;
      }
      if(!seed[i]){
        const x=i%w,y=Math.floor(i/w);
        let touches=false;
        for(let j=y-radius;!touches&&j<=y+radius;j++)
          for(let k=x-radius;k<=x+radius;k++)if(seed[j*w+k]){touches=true;break}
        if(!touches)return;
      }
      const p=i*4;
      let amount=0;
      for(let k=0;k<3;k++)amount+=(rgba[p+k]-bg[k])*direction[k];
      amount=Math.max(0,Math.min(1,amount/norm));
      for(let k=0;k<3;k++)if(Math.abs(rgba[p+k]-bg[k]-amount*direction[k])>3)return;
    }
    return {mask,bg,direction,norm,w};
  }
  // A one-pixel bridge can connect a valid edge to a different word.
  // Work in physical pixels, accounting for fractional OCR bounds.
  function growsInto({mask,w},seed,x,y,s,word){
    const l=Math.max(0,Math.floor((word.x-x)*s)),r=Math.min(w,Math.ceil((word.x+word.w-x)*s));
    const t=Math.max(0,Math.floor((word.y-y)*s)),b=Math.min(mask.length/w,Math.ceil((word.y+word.h-y)*s));
    if(r<=l||b<=t)return false;
    for(let v=t;v<b;v++)for(let u=l;u<r;u++){
      const i=v*w+u;
      if(mask[i]&&!seed[i])return true;
    }
    return false;
  }
  // Solve the foreground along the measured paper-to-ink color line.
  // Use the renderer's own remaining paper contribution to preserve each
  // channel after premultiplication, including on dark backgrounds.
  function unmix(rgba,{mask,bg,direction,norm,w},paper){
    const offsets=[-w-1,-w,-w+1,-1,1,w-1,w,w+1];
    function depth(i){
      let sum=0;
      for(let k=0;k<3;k++)sum+=(rgba[4*i+k]-bg[k])*direction[k];
      return sum;
    }
    // Compute all edge decisions before changing any input colors.
    const edge=new Uint8Array(mask.length);
    for(let i=0;i<mask.length;i++){
      if(!mask[i])continue;
      // A gray detail on black can lie on the exact same color line as
      // its antialiased edge. Only infer alpha next to measured paper.
      edge[i]=+offsets.some(d=>!mask[i+d]||(!mask[i+2*d]&&depth(i+d)<depth(i)));
    }
    for(let i=0;i<mask.length;i++){
      if(!edge[i])continue;
      const p=4*i;
      let mix=0;
      for(let k=0;k<3;k++)mix+=(rgba[p+k]-bg[k])*direction[k];
      const value=Math.max(1,Math.min(255,Math.round(255*mix/norm)));
      for(let a=value;a<255;a++){
        const q=4*a;
        let valid=true;
        for(let k=0;k<3;k++){
          const component=rgba[p+k]-paper[q+k];
          if(component<0||component>a){valid=false;break}
        }
        if(!valid)continue;
        for(let k=0;k<3;k++)rgba[p+k]=Math.round((rgba[p+k]-paper[q+k])*255/a);
        rgba[p+3]=a;break;
      }
    }
  }
  // Tiny marks can sit next to a separate stroke on a solid page.
  // Prove the page color on all four sides and through the clear area.
  // A few high-contrast pixels outside the selected mask belong to the
  // original, even when they are inside the normal repair halo.
  function tightField(d,w,h,s,marked){
    if(![1,2,3].includes(s)||Math.max(w,h)>84*s||Math.min(w,h)<12*s||
       d.length!==4*w*h)return false;
    let ink=0,other=0,clear=0,strong=0;
    for(let i=0;i<w*h;i++){
      const j=4*i,x=i%w,y=Math.floor(i/w),frame=x<2*s||y<2*s||x>=w-2*s||y>=h-2*s;
      if(d[j+3]!==255)return false;
      const delta=Math.max(Math.abs(d[j]-d[0]),Math.abs(d[j+1]-d[1]),Math.abs(d[j+2]-d[2]));
      if(frame&&(delta||marked(i)))return false;
      if(marked(i)){if(delta>=50)ink++}
      else if(delta){other++;if(delta>=64)strong++}
      else clear++;
    }
    return ink>=18*s*s&&clear>=w*h*.25&&other<=clear*.025&&other<=ink*.09&&strong>=s;
  }
  return Object.freeze({split,refine,restore,separation,complete,field,smallMark,growsInto,unmix,tightField});


})();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteForeground;
