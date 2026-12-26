'use strict';
// A second recognition surface for white ink on near-white flat fills.
// Never increase contrast on the original bitmap or use the mask as artwork.
function faintLabels(pixels,w,h){
  const n=w*h,counts=new Map();
  const rgb=i=>pixels[i*4]<<16|pixels[i*4+1]<<8|pixels[i*4+2];
  let lights=0;
  for(let i=0;i<n;i+=3){
    if(pixels[i*4+3]!==255)continue;
    const floor=Math.min(pixels[i*4],pixels[i*4+1],pixels[i*4+2]);
    if(floor>=253)lights++;
    if(floor<218||floor>249)continue;
    const v=rgb(i);counts.set(v,(counts.get(v)||0)+1);
  }
  if(lights<4||!counts.size)return [];
  const fields=[...counts].filter(([,c])=>c>=Math.max(140,n/900)).sort((a,b)=>b[1]-a[1]).slice(0,3);
  const found=[];
  for(const [key] of fields){
    const bg=[key>>16,key>>8&255,key&255],axis=bg.indexOf(Math.min(...bg));
    const span=255-bg[axis],mask=new Uint8ClampedArray(n*4);
    let ink=0;
    for(let i=0;i<mask.length;i+=4){
      mask[i+3]=255;
      if(pixels[i+3]!==255)continue;
      const diff=pixels[i+axis]-bg[axis];
      if(diff<1)continue;
      const a=diff/span;
      if(Math.abs(pixels[i]-bg[0]-(255-bg[0])*a)>1.5||
         Math.abs(pixels[i+1]-bg[1]-(255-bg[1])*a)>1.5||
         Math.abs(pixels[i+2]-bg[2]-(255-bg[2])*a)>1.5)continue;
      mask[i]=mask[i+1]=mask[i+2]=255;ink++;
    }
    if(ink<14)continue;
    // Only inspect text-sized groups with a clean perimeter and multiple
    // strokes. A photo highlight, white button or a blank page is insufficient.
    for(const r of findRegions(mask,w,h,true)){
      const {x,y,w:rw,h:rh}=r;
      if(r.kind!=='text'||rw<rh*1.35||rh<6||rw*rh>n*.4||x<2||y<2||x+rw+2>w||y+rh+2>h)continue;
      let valid=true,solid=0,white=0,runs=0,prev=false;
      for(let u=x-1;u<=x+rw&&valid;u++){
        let on=false;
        for(let v=y-1;v<=y+rh;v++){
          const j=u+v*w;
          if(pixels[4*j+3]!==255){valid=false;break}
          if(rgb(j)===key)continue;
          if(!mask[4*j]||u<x||u>=x+rw||v<y||v>=y+rh){valid=false;break}
          solid++;on=true;if(pixels[j*4+axis]>=253)white++;
        }
        if(on&&!prev)runs++;prev=on;
      }
      if(valid&&runs>=2&&white>=4&&solid>=rw*rh*.04&&solid<rw*rh*.72)
        found.push({...r,faint:true,name:'White lettering'});
    }
  }
  return found;
}

// Estimate isolated flat fields before grouping glyphs. This keeps a very
// subtle surface selectable even when its colour falls within the normal
// antialiasing tolerance of the surrounding page. This pass uses no HTML or text transcription.
function fieldBand(a,x,y){
  const {pad,radius}=a.surface;
  const dx=Math.abs(x-a.w/2)-a.w/2+pad+radius,dy=Math.abs(y-a.h/2)-a.h/2+pad+radius;
  return (dx>0&&dy>0?Math.sqrt(dx*dx+dy*dy):Math.max(dx,dy))-radius;
}
// Only use this second pass to find surfaces. It snaps small compression
// differences to frequent colours in a scratch copy. The masks and cutout
// are always read from the unchanged capture.
function flatPalette(data,count){
  if(count<100000)return;
  const source=new Uint32Array(data.buffer,data.byteOffset,count);
  const hist=new Map();
  for(let i=0;i<count;i+=7)if(data[i*4+3]===255)hist.set(source[i],(hist.get(source[i])||0)+1);
  const frequent=Array.from(hist).filter(([,n])=>n>count/25000).sort((a,b)=>b[1]-a[1]);
  if(!frequent.length||frequent[0][1]<count/140)return;
  const diff=(v,u)=>Math.max(Math.abs((v&255)-(u&255)),Math.abs(((v>>8)&255)-((u>>8)&255)),Math.abs(((v>>16)&255)-((u>>16)&255)));
  const palette=[];
  for(const [v] of frequent){
    if(palette.every(k=>diff(k,v)>5))palette.push(v);
    if(palette.length>=10)break;
  }
  if(palette.length<2)return;
  const mapped=new Uint32Array(count);
  let changed=0;
  for(let i=0;i<count;i++){
    const v=source[i];let nearest=5;
    mapped[i]=v;
    if(data[i*4+3]!==255)continue;
    for(const k of palette){
      const d=diff(k,v);if(d<nearest){nearest=d;mapped[i]=k}
      if(!nearest)break;
    }
    if(mapped[i]!==v)changed++;
  }
  if(changed>count*.004)return new Uint8ClampedArray(mapped.buffer);
}
// A connected flat fill with a padded line of contrasting type is one
// control. Test it before grouping glyphs, including at Retina sizes.
function labeledPill(data,width,height,l,t,w,h,fill){
  if(w<42||h<12||h>180||w<h*1.7||w>h*13||l<3||t<3||l+w+3>width||t+h+3>height)return;
  const index=(x,y)=>4*((y+t)*width+x+l);
  const delta=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
  const fg=fill*4;
  // The four central sides must be continuous. This rules out letters
  // and open shapes. Leave the distant corners free for rounded ends.
  for(let j=0;j<12;j++){
    const k=.32+.36*j/11,x=Math.floor(w*k),y=Math.floor(h*k);
    if([index(x,1),index(x,h-2),index(1,y),index(w-2,y)].some(i=>delta(i,fg)>4))return;
  }
  let left=w,right=-1,top=h,bottom=-1,runs=0,prev=false;
  const margin=Math.max(2,Math.round(h*.14)),inset=Math.round(h*.25);
  for(let x=inset;x<w-inset;x++){
    let on=false;
    for(let y=margin;y<h-margin;y++){
      const k=index(x,y);
      if(delta(k,fg)<12)continue;
      if(data[k+3]!==255)return;
      left=Math.min(x,left);right=Math.max(x,right);
      top=Math.min(y,top);bottom=Math.max(y,bottom);on=true;
    }
    if(on&&!prev)runs++;prev=on;
  }
  if(runs<2||left<=inset||right>=w-inset-1||right-left<h*.6||bottom-top<h*.23)return;
  const ring=[];
  for(let u=-2;u<w+2;u++)ring.push(index(u,-3),index(u,h+2));
  for(let v=-2;v<h+2;v++)ring.push(index(-3,v),index(w+2,v));
  const colors=new Map();
  let peak=0,base;
  for(const i of ring){
    if(data[i+3]!==255)return;
    const key=data[i]*65536+data[i+1]*256+data[i+2];
    const n=(colors.get(key)||0)+1;colors.set(key,n);
    if(n>peak){peak=n;base=i}
  }
  if(peak<ring.length*.56||delta(base,fg)<50||ring.some(i=>delta(i,base)>23))return;
  // A control may have a one-pixel rim and an antialiased second row.
  // Only extend onto a continuous blend of that rim with the paper.
  // Separate hairlines and other-colored marks stay where they were.
  function fringe(at,len){
    const mid=len>>1,inner=at(mid,1),outside=at(mid,2);
    if(delta(inner,base)<=23)return 0;
    if(delta(outside,base)<5||delta(inner,fg)<8)return 1;
    let channel=0;
    for(let i=1;i<3;i++)if(Math.abs(data[inner+i]-data[base+i])>Math.abs(data[inner+channel]-data[base+channel]))channel=i;
    const alpha=(data[outside+channel]-data[base+channel])/(data[inner+channel]-data[base+channel]);
    if(alpha<=0||alpha>1.02)return 1;
    for(let i=0;i<3;i++)if(Math.abs(data[outside+i]-data[base+i]-(data[inner+i]-data[base+i])*alpha)>3)return 1;
    for(let u=Math.floor(len*.18);u<len*.82;u++){
      const a=at(u,1),b=at(u,2);
      if(data[a+3]!==255||data[b+3]!==255||delta(a,inner)>3||delta(b,outside)>3||delta(at(u,3),base)>3)return 1;
    }
    return 2;
  }
  const x0=fringe((y,k)=>index(-k,y),h),x1=fringe((y,k)=>index(w+k-1,y),h);
  const y0=fringe((x,k)=>index(x,-k),w),y1=fringe((x,k)=>index(x,h+k-1),w);
  return {x:l-x0,y:t-y0,w:w+x0+x1,h:h+y0+y1,kind:'button',pill:true,
    label:{x:l+left,y:t+top,w:right-left+1,h:bottom-top+1}};
}

function findFields(input,width,height,soft=false){
  const count=width*height;
  const data=input.byteOffset%4===0?input:Uint8Array.from(input);
  const pixels=new Uint32Array(data.buffer,data.byteOffset,count);
  const marked=new Uint8Array(count),q=new Int32Array(count);
  const hex=i=>'#'+[data[i*4],data[i*4+1],data[i*4+2]].map(n=>n.toString(16).padStart(2,'0')).join('');
  const fields=[],controls=[];
  const delta=(i,j)=>Math.max(Math.abs(data[i*4]-data[j*4]),Math.abs(data[i*4+1]-data[j*4+1]),Math.abs(data[i*4+2]-data[j*4+2]));
  const index=(x,y)=>Math.floor(x)+Math.floor(y)*width;
  // Require an uninterrupted, opaque outside colour. A gradient or a
  // neighbouring element crossing a boundary is a reason to defer to Adjust.
  function border(x,y,w,h){
    for(let d=1;d<=9;d++){
      const l=x-d,t=y-d,r=x+w+d-1,b=y+h+d-1;
      if(l<0||t<0||r>=width||b>=height)break;
      const i=index(l,t),k=pixels[i];if(data[i*4+3]!==255)continue;
      let valid=true;
      for(let u=l;valid&&u<=r;u++)valid=pixels[index(u,t)]===k&&pixels[index(u,b)]===k;
      for(let v=t+1;valid&&v<b;v++)valid=pixels[index(l,v)]===k&&pixels[index(r,v)]===k;
      if(valid)return {i,pad:d-1};
    }
  }
  // A soft shadow may extend farther than an ordinary card's trim.
  // Require clean paper around the entire effect, monotone fading on
  // every ray, and dark, gradual profiles on at least three sides.
  function shadedEdge(x,y,w,h){
    if(soft||w<126||h<78||w*h>count*.65)return;
    const room=Math.min(x,y,width-x-w,height-y-h,Math.floor(Math.min(w,h)*.30),32);
    const at=(side,j,d)=>{
      if(side===0)return index(x+j,y-d);
      if(side===1)return index(x+w-1+d,y+j);
      if(side===2)return index(x+j,y+h-1+d);
      return index(x-d,y+j);
    };
    const clear=(side,d,k)=>{
      const len=side%2?h:w;
      for(let j=-d;j<len+d;j++)if(pixels[at(side,j,d)]!==k)return false;
      return true;
    };
    for(let d=10;d<=room-2;d++){
      const i=index(x-d,y-d),k=pixels[i];
      if(data[i*4+3]!==255)continue;
      if(![0,1,2,3].every(a=>clear(a,d,k)&&clear(a,d+1,k)&&clear(a,d+2,k)))continue;
      const shade=p=>data[i*4]-data[p*4]+data[i*4+1]-data[p*4+1]+data[i*4+2]-data[p*4+2];
      const fades=[];
      let strong=0;
      for(let side=0;side<4;side++){
        const length=side%2?h:w,mid=length>>1;
        const peak=shade(at(side,mid,1));
        if(peak<0||peak>300)return;
        let levels=0;
        for(let j=1;j<d;j++){
          const dark=shade(at(side,mid,j));
          if(dark>shade(at(side,mid,j+1))+2)levels++;
          for(let u=1-d;u<length+d-1;u++){
            const p=at(side,u,j),v=shade(p),next=shade(at(side,u,j+1));
            if(data[4*p+3]!==255||v<0||v>dark+4||v<next-3||v-next>Math.max(18,peak*.45))return;
            if(u>=length*.36&&u<length*.64&&Math.abs(v-dark)>3)return;
            for(let c=0;c<3;c++){
              const drop=data[i*4+c]-data[p*4+c];
              if(drop<0||Math.abs(drop-v/3)>Math.max(3,v*.13))return;
            }
          }
        }
        if(peak>=21&&levels>=3)strong++;
        const row=[];
        for(let j=1;j<d;j++)row.push(pixels[at(side,mid,j)]);
        while(row.length&&row.at(-1)===k)row.pop();
        fades.push(row.reverse());
      }
      // A cast shadow shares the same blur kernel on all four sides.
      // Every overlapping level must agree. Do not use a visual tolerance
      // here. An independent hairline can differ by a single color level.
      if(strong<3)return;
      const [top,right,bottom,left]=fades.map(a=>a.length);
      if(top+bottom!==left+right||top!==bottom&&left!==right)return;
      const side=fades.findIndex(v=>v.length===d-1);
      if(side<0||fades.some(v=>v.some((c,j)=>fades[side][j]!==c)))return;
      // At the deeper edge the wrapping corners still see one another.
      // Compare samples reflected in the corner diagonal. Quantization
      // may move a few by a level, but a whole row must never shift.
      const offset=d-1-(top+bottom)/2,len=side%2?h:w;
      if(!Number.isInteger(offset)||offset>Math.min(w,h)/6)return;
      for(const flip of [false,true]){
        const sample=(u,j)=>at(side,flip?len-1-u:u,j);
        for(let j=1;j<=offset;j++){
          let exact=0;
          for(let u=0;u<offset;u++){
            const a=sample(u,j),b=sample(offset-j,offset-u);
            if(pixels[a]===pixels[b])exact++;
            else if(delta(a,b)>1)return;
          }
          if(exact*2<=offset)return;
        }
      }
      return {i,pad:d,shadow:true};
    }
  }
  let n,paint;
  function visit(i){
    if(!marked[i]&&pixels[i]===paint){marked[i]=1;q[n++]=i}
  }
  for(let y=2;y<height-2&&fields.length<40;y+=4)for(let x=2;x<width-2&&fields.length<40;x+=4){
    const i=index(x,y);paint=pixels[i];
    if(marked[i]||data[i*4+3]!==255||paint!==pixels[i+1]||paint!==pixels[i+width])continue;
    let l=x,r=x,t=y,b=y;
    n=0;visit(i);
    for(let j=0;j<n;j++){
      const p=q[j],u=p%width,v=(p/width)|0;
      l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
      if(u)visit(p-1);if(u+1<width)visit(p+1);
      if(v)visit(p-width);if(v+1<height)visit(p+width);
    }
    const w=r-l+1,h=b-t+1,ratio=n/(w*h);
    if(!soft&&controls.length<90&&ratio>.55&&ratio<.997){
      const pill=labeledPill(data,width,height,l,t,w,h,i);
      if(pill){controls.push(pill);continue}
    }
    if(w<23||h<23||w*h>count*.9||ratio<.35||!l||!t||r>=width-1||b>=height-1)continue;
    const circle=Math.abs(w-h)<=Math.max(2,w*.045)&&ratio<.815&&
      [[.05,.05],[.95,.05],[.05,.95],[.95,.95]].every(([x,y])=>pixels[index(l+x*w,t+y*h)]!==paint);
    if(!circle&&(w<110||h<65||w*h<count*.015||ratio<.57))continue;
    // A solid annulus or a clear padded perimeter is stronger evidence than
    // the bounding box of a costume, large glyph or irregular illustration.
    let valid=0;
    for(let step=0;step<80;step++){
      const theta=step*Math.PI/40,f=(step%20+1)/21;
      const x=circle?.5+.43*Math.cos(theta):[f,.975,f,.025][step/20|0];
      const y=circle?.5+.43*Math.sin(theta):[.045,f,.955,f][step/20|0];
      if(pixels[index(l+w*x,t+h*y)]===paint)valid++;
    }
    if(valid<75)continue;
    const rim=border(l,t,w,h)||(!circle&&shadedEdge(l,t,w,h));
    if(!rim||delta(i,rim.i)<(soft?6:3))continue;
    // Large flat controls with one central label are still better handled
    // by the button/label picker than by a card-sized field.
    if(!circle&&delta(i,rim.i)>50&&h<Math.max(95,height*.14))continue;
    let radius=0;
    if(circle)radius=Math.min(w,h)/2;
    else{
      const estimates=[];
      for(const x of [l,r])for(const y of [t,b]){
        for(const horizontal of [true,false]){
          let d=0;
          while(d<Math.min(w,h)/2&&pixels[index(x+(horizontal?(x===l?d:-d):0),y+(horizontal?0:y===t?d:-d))]!==paint)d++;
          estimates.push(d);
        }
      }
      estimates.sort((a,b)=>a-b);radius=estimates[3];
      if(radius>Math.min(w,h)*.4)continue;
      if(radius>1)radius=Math.min(radius+2,h/2);
    }
    const {pad}=rim;
    const a={x:l-pad,y:t-pad,w:w+pad*2,h:h+pad*2,kind:'shape',
      name:circle?'Circle background':'Card background',...(rim.shadow?{shadow:true}:{}),
      surface:{...(soft?{soft:true}:{}),shape:circle?'circle':'card',color:hex(i),base:hex(rim.i),pad,radius}};
    if(fields.some(f=>a.x<f.x+f.w&&a.x+a.w>f.x&&a.y<f.y+f.h&&a.y+a.h>f.y))continue;
    fields.push(a);
  }
  if(!soft&&fields.length<2){
    const approx=flatPalette(data,count);
    if(approx)for(const a of findFields(approx,width,height,true).fields){
      if(!fields.some(f=>a.x<f.x+f.w&&a.x+a.w>f.x&&a.y<f.y+f.h&&a.y+a.h>f.y))fields.push(a);
    }
  }
  if(!fields.length)return {rgba:input,fields,controls};
  const rgba=new Uint8ClampedArray(input);
  for(const a of fields){
    const base=parseInt(a.surface.base.slice(1),16),v=parseInt(a.surface.color.slice(1),16);
    const red=v>>16,green=(v>>8)&255,blue=v&255;
    for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++){
      const j=4*index(x+a.x,y+a.y);
      const band=fieldBand(a,x+.5,y+.5);
      if(band< -1.5&&Math.max(Math.abs(rgba[j]-red),Math.abs(rgba[j+1]-green),Math.abs(rgba[j+2]-blue))>3)continue;
      rgba[j]=base>>16;rgba[j+1]=(base>>8)&255;rgba[j+2]=base&255;
    }
  }
  return {rgba,fields,controls};
}

// Look for closed UI frames before throwing away low-contrast edges.
// A flat interior can match the outside exactly on an outlined search box.
// Only promote a frame with four supported sides and actual content.
function controlFrames(data,w,h,regions){
  const result=[],runs=[];
  const at=(x,y)=>4*((x|0)+(y|0)*w);
  const diff=(a,b)=>Math.max(Math.abs(data[a]-data[b]),Math.abs(data[a+1]-data[b+1]),Math.abs(data[a+2]-data[b+2]));
  const near=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)+Math.abs(a.w-b.w)+Math.abs(a.h-b.h)<8;
  const add=o=>{if(!result.some(r=>near(r,o)))result.push(o)};
  // Repeated tiles can share their paper color with an entire poster.
  // Locate a thin gutter crossing the viewport, then require vertical
  // seams, equal pitch, rounded corners and a separate top on every tile.
  // Visible artwork stays in the normal candidate list for Inside.
  function tileRow(y,base){
    const same=(x,v)=>{
      const j=at(x,v);
      return data[j+3]===255&&diff(j,base)<=5;
    };
    const seams=[];
    for(let x=0;x<w;x++){
      if(!same(x,y-10)||!same(x,y-30)||!same(x,y-58)||!same(x,y+5))continue;
      const p=seams.at(-1);
      if(p&&p.end===x)p.end++;
      else seams.push({x,end:x+1});
      if(seams.length>16)return;
    }
    if(seams.some(o=>o.end-o.x>6))return;
    if(!seams.length)return;
    // A boundary at a cropped image edge is allowed only when the
    // internal grid and another visible edge agree on the entire pitch.
    if(seams[0].x>6)seams.unshift({x:0,end:0});
    if(w-seams.at(-1).end>6)seams.push({x:w,end:w});
    if(seams.length<3||seams[0].x>0||seams.at(-1).end<w||
       !seams[0].end&&seams.at(-1).x===w&&seams.length<4)return;
    const size=seams[1].x-seams[0].end;
    if(size<84||size>620||y<size+2)return;
    const top=y-size,cells=[];
    for(const line of seams){
      for(let u=line.x;u<line.end;u++)
        for(let v=top+Math.min(10,Math.ceil(size*.04));v<=y;v++)if(!same(u,v))return;
    }
    for(let i=1;i<seams.length;i++){
      const x=seams[i-1].end,r=seams[i].x;
      if(Math.abs(r-x-size)>2||!same(x,y-1)||!same(r-1,y-1))return;
      let border=0,distinct=0,total=0;
      for(let u=x;u<r;u++){
        if(!same(u,y))return;
        if(u<x+9||u>=r-9)continue;
        total++;
        const a=at(u,top),b=at(u,top-1);
        if(data[a+3]!==255||data[b+3]!==255||data[at(u,y-2)+3]!==255)return;
        if(diff(a,b)>=12)border++;
        if(diff(at(u,y-1),base)>=38&&diff(at(u,y+3),base)>=38)distinct++;
      }
      if(border<total*.77||distinct<total*.85)return;
      // Both corners curve away from the seam. A single poster with
      // a thin crossing rule or a square table cell must not qualify.
      for(const [edge,sign] of [[x,1],[r-1,-1]]){
        if(diff(at(edge+sign*8,y-1),base)<25||diff(at(edge,y-10),base)<25)return;
        if(!same(edge+sign,y-1)&&!same(edge,y-2))return;
      }
      // Alpha holes make an exact exchange impossible. Only scan
      // the interior after the much cheaper geometry checks succeed.
      for(let v=top;v<y;v++)for(let u=x;u<r;u++)if(data[at(u,v)+3]!==255)return;
      cells.push({x,y:top,w:r-x,h:size,kind:'group',unit:'card',gridCell:true,name:'Whole card'});
    }
    if(cells.length>=2)cells.forEach(add);
  }
  if(w>=168&&h>=94){
    let attempts=0;
    for(let y=86;y<h-5&&attempts<16;y++){
      const base=at(w*.41,y);
      if(data[base+3]!==255||diff(base,base-4*w)<32||diff(base,base+4*w)<32)continue;
      let valid=0;
      for(let k=1;k<=19;k++){
        const j=at(w*k/20,y);
        if(diff(base,j)<=5&&diff(j,j-12*w)>30&&diff(j,j+12*w)>30)valid++;
      }
      if(valid>=16){attempts++;tileRow(y,base)}
    }
  }
  // A vertical stack of icon buttons can sit flush with the edge of a
  // photograph. A missing outside column is never evidence on its own.
  // Require repeated square faces, a real gap, three visible transitions
  // and small, centered high-contrast glyphs in both faces.
  function edgeStack(right){
    const pos=(u,v)=>at(right?w-1-u:u,v);
    let prior;
    for(let y=1,end;y<h-1&&result.length<24;y=end){
      const base=pos(0,y);
      end=y+1;
      if(data[base+3]!==255||diff(base,base-4*w)<12)continue;
      while(end<h&&diff(base,pos(0,end))<=2)end++;
      const n=end-y;
      if(n<26||n>100||end>=h||n+3>=w||diff(base,pos(0,end))<12)continue;
      let width=0;
      while(width<=n+2&&diff(base,pos(width,y))<=2)width++;
      if(Math.abs(width-n)>2)continue;
      let ink=0,minX=width,minY=n,maxX=0,maxY=0;
      let sides=0,clean=true;
      for(let v=0;v<n&&clean;v++){
        if(diff(base,pos(width,y+v))>=12)sides++;
        for(let u=0;u<width;u++){
          const k=pos(u,y+v);
          if(data[k+3]!==255){clean=false;break}
          if(diff(k,base)<=3)continue;
          if(u<width*.18||u>=width*.82||v<n*.18||v>=n*.82){clean=false;break}
          if(diff(k,base)<44)continue;
          ink++;minX=Math.min(u,minX);minY=Math.min(v,minY);maxX=Math.max(u,maxX);maxY=Math.max(v,maxY);
        }
      }
      if(!clean||sides<n*.85||ink<Math.max(7,width*n*.004)||ink>width*n*.13||
        maxY-minY<4||maxX-minX<3||Math.abs(minX+maxX+1-width)>width*.18||
        Math.abs(minY+maxY+1-n)>n*.18)continue;
      let top=0,bottom=0;
      for(let u=0;u<width;u++){
        if(diff(base,pos(u,y-1))>=12)top++;
        if(diff(base,pos(u,end))>=12)bottom++;
      }
      if(top<width*.85||bottom<width*.85)continue;
      const frame={x:right?w-width:0,y,w:width,h:n,kind:'button',unit:'control',name:'Icon button'};
      if(prior&&Math.abs(prior.h-n)<=2&&Math.abs(prior.w-width)<=2&&
         diff(base,pos(0,prior.y))<=4&&y-prior.y-prior.h<=Math.min(16,n*.42)){
        add(prior);add(frame);
      }
      prior=frame;
    }
  }
  edgeStack(false);edgeStack(true);
  // Track long horizontal transitions. Cap both work and output on photos.
  for(let y=2;y<h-1&&runs.length<900;y++){
    let left=0;
    for(let x=1;x<w;x++){
      const i=at(x,y);
      if(data[i+3]===255&&diff(i,i-4*w)>=4&&diff(i,i-4)<=3&&diff(i-4*w,i-4*w-4)<=3){
        if(!left)left=x;
      }else if(left){
        if(x-left>=28)runs.push({left:left-1,right:x,y});
        left=0;
      }
    }
    if(left&&w-left>=28)runs.push({left:left-1,right:w,y});
  }
  function side(x,y,height,dir){
    const anchor=at(x,y+height*.5);
    let good=0;
    for(let i=0;i<9;i++){
      const k=at(x,y+height*(.32+.045*i));
      if(diff(k,anchor)<=4&&diff(k,k+4*dir)>=4)good++;
    }
    return good>=8;
  }
  function edges(from,y,height,dir){
    const found=[];
    const limit=Math.ceil(height*.55);
    for(let i=limit;i>=-2;i--){
      const x=from+dir*i;
      if(x>0&&x<w-1&&side(x,y,height,dir)){
        found.push(x);
        if(found.length>=8)break;
      }
    }
    // A tight horizontal crop can leave no exterior sample. Consider a
    // boundary only if both horizontal edges extend almost to the crop.
    const end=dir<0?0:w-1;
    if(Math.abs(end-from)<=Math.min(limit,Math.ceil(height*.26)+2)&&
      diff(at(end,y+height*.5),at(end,y-2))>=4)found.unshift(end);
    return found;
  }
  function inspect(x,y,width,height){
    // Fractional scale spreads a hairline across adjacent pixels. Test
    // against the nearby outside color along each edge, so that a gentle
    // gradient and unequal antialiasing on opposing sides are both OK.
    if(x<0||x+width>w||y<2||y+height+1>=h)return;
    const leftCrop=x<2,rightCrop=x+width+1>=w;
    const clipped=leftCrop||rightCrop;
    const center=x+width/2,outer=at(center,y-2);
    function ridge(start,stride){
      const outside=start-2*stride;
      if(diff(outside,outside+stride)>5)return -1;
      return Math.max(diff(start,outside),diff(start+stride,outside),diff(start+2*stride,outside));
    }
    const floor=at(center,y+height*.14);
    // Require a quiet exterior above and below, with the same background
    // at each missing side. A visible outline must reach the image edge.
    if(clipped&&(diff(outer,at(center,y+height+1))>4||
      y>=3&&diff(outer,at(center,y-3))>4||
      y+height+2<h&&diff(outer,at(center,y+height+2))>4))return;
    function border(u,v,dir,crop){
      const start=at(u,v);
      if(!crop)return ridge(start,4*dir);
      const sample=at(u,y-2);
      if(diff(sample,at(u,y+height+1))>4)return -1;
      return diff(start,sample);
    }
    let contrast=0;
    for(let k=0;k<=8;k++){
      const u=x+width*(.25+.0625*k),v=y+height*(.34+.04*k);
      const edges=[ridge(at(u,y),4*w),ridge(at(u,y+height-1),-4*w),
        border(x,v,1,leftCrop),border(x+width-1,v,-1,rightCrop)];
      if(edges.some(n=>n<4))return;
      contrast=Math.max(contrast,edges[0]);
    }
    // A cut needs a quiet exterior, including the corners. Compare
    // successive samples around it instead of one global background.
    const start=Math.max(0,x-2),span=Math.min(w-1,x+width+1)-start;
    const columns=[x-2,x+width+1].filter(col=>col>=0&&col<w);
    for(let k=0;k<24;k++){
      const u=start+span*k/24,v=y-2+(height+3)*k/24;
      const nextX=u+span/24,nextY=v+(height+3)/24;
      if([y-2,y+height+1].some(row=>diff(at(u,row),at(nextX,row))>5)||
         columns.some(col=>diff(at(col,v),at(col,nextY))>5))return;
    }
    const step=Math.max(1,Math.floor(height/45));
    const activity=(left,right,ink)=>{
      let n=0,rows=0;
      for(let v=Math.floor(height*.21);v<height*.79;v+=step){
        let count=0;
        for(let u=Math.floor(left);u<right;u+=step)if(diff(at(x+u,y+v),ink)>14)count++;
        n+=count;if(count)rows++;
      }
      return n>=12&&rows>=4;
    };
    if(!activity(height*.23,width-height*.23,floor))return;
    const box={x,y,w:width,h:height};
    const existing=regions.find(o=>o.kind==='button'&&near(o,box));
    // Require two separate text rows on a common fill, with a quiet
    // band between them. Inset panels also need a visible enclosing rim.
    if((clipped||contrast>=6)&&width>=110&&height>=64&&height>=width*.18&&height<=width*.8&&
        diff(floor,outer)>=6&&diff(floor,at(center,y+height*.84))<=4){
      const lines=regions.filter(o=>o.kind==='text'&&o.x>=x&&o.x+o.w<=x+width&&
        o.y>=y&&o.y+o.h<=y+height&&o.h<height*.45);
      const row=v=>lines.some(o=>Math.abs(o.y+o.h*.5-y-height*v)<height*.18);
      // Without a cropped edge, require a real divider between the rows.
      // Otherwise an entire settings form can swallow its own text inputs.
      function divided(){
        for(let v=Math.ceil(height*.43);v<=height*.57;v++){
          const sample=at(center,y+v);
          if(diff(sample,floor)>=6&&[.18,.34,.66,.82].every(f=>diff(sample,at(x+width*f,y+v))<=3))return true;
        }
        return false;
      }
      if(row(.25)&&row(.75)&&(clipped||divided())&&[.4,.6].every(f=>diff(at(center,y+height*f),floor)<=4)){
        // A measured surface already supports the whole card, child
        // selection and Background. Do not mask it with a second unit.
        if(!clipped&&regions.some(o=>o.surface?.shape==='card'&&
          ['x','y','w','h'].every(k=>Math.abs(o[k]-box[k])<=4)))return;
        add({...box,kind:'group',unit:'card',name:'Whole card'});return;
      }
    }
    // The inactive half of a segmented control has no visible dividing
    // edge. Infer it only from the opposite inset, ink in both halves,
    // and one continuous central strip of the surrounding track.
    const quarter=at(x+width*.25,y+height*.2),other=at(x+width*.75,y+height*.2);
    if(width>height*2.6&&diff(quarter,other)>28){
      const left=diff(quarter,floor)>diff(other,floor),u=x+width*(left?.25:.75);
      const active=left?quarter:other,inactive=left?other:quarter;
      let inset=2;
      while(inset<height*.22&&diff(at(u,y+inset),active)>3)inset++;
      const tabH=height-2*inset;
      // Locate the two real vertical edges instead of assuming the gap
      // between tabs is twice the outer inset.
      const limit=Math.floor(height*.24);
      const cut=(start,dir)=>{
        for(let i=0;i<=limit;i++){
          const col=Math.floor(start)+dir*i;
          if([.4,.5,.6].some(f=>diff(at(col,y+height*f),active)<=3))return col;
        }
      };
      const lo=cut(left?x:center,1),hi=cut(left?center-1:x+width-1,-1);
      if(lo==null||hi==null)return;
      const pad=left?lo-x:x+width-1-hi,tabW=hi-lo+1;
      if(pad<1||hi-lo<width*.32||tabW+pad>width/2)return;
      const a={x:x+pad,y:y+inset,w:tabW,h:tabH},b={...a,x:x+width-pad-tabW};
      const solid=left?a:b,clear=left?b:a;
      if(inset<height*.22&&tabH>=14&&diff(inactive,floor)<5&&
        [0,.25,.5,.75,1].every(f=>diff(at(center,y+inset+f*(tabH-1)),floor)<5)&&
        [.2,.4,.6,.8].every(f=>diff(at(solid.x+tabW*f,solid.y+2),active)<5&&
          diff(at(solid.x+tabW*f,solid.y+tabH-3),active)<5)&&
        [solid,clear].every(o=>activity(o.x-x+inset,o.x-x+tabW-inset,o===solid?active:inactive))){
        // The first fully opaque pixel can be one pixel inside each
        // actual edge. Include a fringe only along a continuous side
        // with clean track immediately beyond it.
        function fringe(x,y,dx,dy){
          const side=(r,ink)=>[.33,.5,.67].every(f=>{
            const u=x+(dy?f*solid.w:0),v=y+(dx?f*solid.h:0);
            return (diff(at(u+dx*r,v+dy*r),floor)>4)===ink;
          });
          if(!side(1,true))return 0;
          if(side(2,false))return 1;
          return side(2,true)&&side(3,false)?2:0;
        }
        const l=fringe(solid.x,solid.y,-1,0),r=fringe(solid.x+solid.w-1,solid.y,1,0);
        const t=fringe(solid.x,solid.y,0,-1),bEdge=fringe(solid.x,solid.y+solid.h-1,0,1);
        solid.x-=l;solid.w+=l+r;solid.y-=t;solid.h+=t+bEdge;
        for(const o of [a,b])add({...o,kind:'button',unit:'tab',name:o===solid?'Active tab':'Inactive tab'});
        add({...box,kind:'group',unit:'tabs',name:'Tab bar'});return;
      }
    }
    if(existing)return;
    const fillDelta=diff(floor,outer),outline=contrast;
    if(height>=48&&width>=110&&height>=width*.26&&fillDelta>=24&&
      activity(width*.08,width*.4,floor)&&activity(width*.43,width*.82,floor)&&
      regions.some(o=>o.x>=x&&o.x+o.w<=x+width&&o.y>=y&&o.y+o.h<=y+height&&
        o.kind==='image'&&o.h>=height*.35&&o.w<width*.75)){
      add({...box,kind:'group',unit:'card',name:'Whole card'});return;
    }
    if(height>width*.32&&height>105||height>width*.58||height>155||fillDelta>36||fillDelta<4&&outline<5)return;
    for(const f of [.25,.4,.6,.75]){
      if(diff(at(x+width*f,y+height*.14),floor)>5||diff(at(x+width*f,y+height*.85),floor)>5)return;
    }
    add({...box,kind:'button',unit:'control',name:width>height*4?'Input field':'Soft button'});
  }
  let checks=0;
  for(let i=0;i<runs.length&&checks<1200&&result.length<64;i++){
    const a=runs[i];
    for(let j=i+1;j<runs.length;j++){
      const b=runs[j],height=b.y-a.y;
      if(height>420||height>a.right-a.left)break;
      if(height<17||Math.abs(a.left-b.left)>4||Math.abs(a.right-b.right)>4)continue;
      if(++checks>1200)break;
      // A nearby button may supply the first vertical edge. Pair
      // symmetric sides before accepting any of them as this frame.
      const left=edges(a.left,a.y,height,-1),right=edges(a.right-1,a.y,height,1);
      let attempts=0;
      pair:for(const x of left)for(const r of right){
        if(r-x<40||Math.abs(x+r-a.left-a.right+1)>6)continue;
        const size=result.length;
        inspect(x,a.y,r-x+1,height);
        if(result.length>size||++attempts>=((left[0]===0||right[0]===w-1)?9:4))break pair;
      }
    }
  }
  // A capsule has only a short vertical tangent. Infer both ends from
  // paired horizontal edges, then require an actual closed outline.
  // The surrounding page may change colour behind a solid button.
  function capsule(a,height){
    if(height<20||height>106||a.y<3||a.y+height+3>=h)return;
    const top=a.y,bottom=top+height-1,mid=(top+bottom)/2;
    const center=(a.left+a.right)/2;
    const fill=at(center,top+height*.16);
    // A straight line of ink across the top of a photo is insufficient.
    // Check both the tangent and the inward padding, including the bends.
    function boundary(x,y,dx,dy,bend=false){
      const inside=at(x+dx*3,y+dy*3);
      // A translucent fill can vary across the control if the same stroke
      // continues around it and stands out on both sides.
      const rim=at(center,top),pixel=at(x,y);
      if(diff(inside,fill)>4&&(diff(pixel,rim)>(bend?14:5)||diff(rim,fill)<16||diff(pixel,inside)<12))return false;
      const outside=at(x-dx*2,y-dy*2);
      const edge=at(x,y),next=at(x+dx,y+dy);
      // A faint border may be the only difference from the page.
      return diff(edge,outside)>=5&&
        Math.max(diff(edge,at(x-dx,y-dy)),diff(edge,next),diff(next,inside))>=4;
    }
    const reach=height/2;
    function end(start,dir){
      for(let i=Math.ceil(reach)+2;i>=-2;i--){
        const x=start+dir*i;
        if(x<3||x+3>=w)continue;
        if([0,-1,1].every(k=>boundary(x,mid+k,-dir,0)))return x;
      }
    }
    const left=end(a.left,-1),right=end(a.right-1,1);
    if(left==null||right==null||Math.abs(left+right+1-2*center)>6)return;
    const width=right-left+1;
    if(width<2*height||width>16*height)return;
    const inset=(width-a.right+a.left)/2;
    const radius=inset>reach*.55?reach:Math.max(3,inset);
    const box={x:left,y:top,w:width,h:height};
    // A full-width divider inside an existing card is not the
    // bottom of a button. Keep the whole card available to drag.
    if(regions.some(r=>r.surface?.shape==='card'&&Math.abs(r.x-left)<=2&&Math.abs(r.w-width)<=4&&
      r.y<=top+2&&r.y+r.h>=bottom-1&&r.h>height+6))return;
    // The border of an entire form can surround a submit button.
    // Do not promote that frame above a known button or replace an
    // existing cut with a slightly wider version of itself.
    if(result.some(r=>near(r,box))||regions.some(r=>r.kind==='button'&&
      (near(r,box)||r.x>=left-1&&r.x+r.w<=right+2&&r.y>=top-1&&r.y+r.h<=bottom+2)))return;
    for(let j=0;j<=12;j++){
      const x=left+reach+(width-height-1)*j/12;
      if(!boundary(x,top,0,1)||!boundary(x,bottom,0,-1))return;
    }
    // Follow the circular arc instead of requiring a straight vertical
    // edge over a third of the height. Allow two pixels of rasterisation.
    for(const dir of [-1,1])for(const side of [-1,1]){
      for(const f of [.25,.5,.72]){
        const y=Math.round(mid+side*Math.min(reach-3.5,reach-radius+f*(radius-1)));
        const offset=Math.round(radius*(1-Math.sqrt(1-f*f)));
        const x=(dir<0?left:right)-dir*offset;
        if(![0,-1,1,-2,2].some(k=>boundary(x+k,y,-dir,0,true)))return;
      }
    }
    let marks=0,rows=0;
    for(let y=top+Math.floor(height*.23);y<top+height*.77;y++){
      let count=0;
      for(let x=left+reach*.6;x<right-reach*.6;x++)if(diff(at(x,y),fill)>20)count++;
      marks+=count;if(count)rows++;
    }
    if(rows<4||marks<12||marks>width*height*.28)return;
    add({...box,kind:'button',unit:'control',name:'Button'});
  }
  // For a brightly coloured page, require a continuous inner edge.
  // The exterior can be a gradient, illustration or two adjacent panels.
  const borders=[];
  for(let y=3;y<h-3&&borders.length<900;y++){
    let up=0,down=0;
    for(let x=1;x<w;x++){
      const i=at(x,y),j=i-4*w;
      const edge=data[i+3]===255&&data[j+3]===255&&diff(i,j)>=5;
      if(edge&&diff(i,i-4)<=3){
        if(!up)up=x;
      }else if(up){
        if(x-up>=28)borders.push({left:up-1,right:x,y,top:true});
        up=0;
      }
      if(edge&&diff(j,j-4)<=3){
        if(!down)down=x;
      }else if(down){
        if(x-down>=28)borders.push({left:down-1,right:x,y,top:false});
        down=0;
      }
    }
  }
  let pairs=0;
  for(let i=0;i<borders.length&&pairs<600&&result.length<64;i++){
    const a=borders[i];
    if(!a.top)continue;
    // Match the outermost complete edge first so a thin lower rim
    // is included in the cut instead of being left on the source.
    let end=i;
    while(end+1<borders.length&&borders[end+1].y-a.y<=Math.min(106,a.right-a.left+6))end++;
    for(let j=end;j>i;j--){
      const b=borders[j],height=b.y-a.y;
      if(b.top||height<20||Math.abs(a.left-b.left)>5||Math.abs(a.right-b.right)>5)continue;
      if(++pairs>600)break;
      capsule(a,height);
    }
  }
  // A small glyph inside an outlined circle is often invisible to the
  // connected-component pass. Find a clear chord above or below the
  // glyph, then confirm the arc, quiet surround and central ink.
  // A filled disk can have the same dimensions as a round logo or
  // swatch. Require both clear surroundings and a small central glyph.
  let disks=0;
  function disk(left,right,row,base){
    const paper=base-20,half=(right-left+1)/2,cx=left+half;
    if(result.some(o=>o.rounded&&Math.abs(cx-o.x-o.w/2)<3&&Math.abs(row-o.y-o.h/2)<half))return;
    const limit=Math.ceil(half*.72);
    for(let cy=row-limit;cy<=row+limit;cy++){
      if(++disks>2400)return;
      const r=Math.hypot(half,cy-row-.5);
      if(cx-r<4||cx+r+4>=w||cy-r<4||cy+r+4>=h)continue;
      let good=0;
      for(let j=0;j<24;j++){
        const t=j*Math.PI/12,dx=Math.cos(t),dy=Math.sin(t);
        const sample=v=>at(cx+v*dx,cy+v*dy);
        if(diff(sample(r+2),paper)>3||diff(sample(r-1.6),base)>4||
          diff(sample(.72*r),base)>4)break;
        good++;
      }
      if(good!==24)continue;
      // Measure all four extremes against the quiet outside colour.
      function rim(dx,dy){
        for(let i=Math.ceil(r+2);i>=r-2;i--){
          const x=Math.floor(cx+i*dx),y=cy+i*dy;
          if(diff(at(x,y),paper)>2)return dx?x:y;
        }
      }
      const x=rim(-1,0),y=rim(0,-1),endX=rim(1,0),endY=rim(0,1);
      if([x,y,endX,endY].some(n=>n==null))continue;
      const width=endX-x+1,height=endY-y+1;
      if(Math.abs(width-height)>2)continue;
      let marks=0,rows=0;
      for(let v=Math.ceil(cy-r*.54);v<cy+r*.54;v++){
        let count=0;
        for(let u=Math.ceil(cx-r*.54);u<cx+r*.54;u++)if(diff(at(u,v),base)>32)count++;
        marks+=count;if(count)rows++;
      }
      if(marks<9||rows<4||marks>r*r*.5)return;
      result.unshift({x,y,w:width,h:height,kind:'button',unit:'icon',rounded:true,name:'Icon button'});
      return;
    }
  }
  let ringChecks=0;
  function ring(left,right,row,base){
    const cx=(left+right+1)/2;
    const chord=(right-left+1)/2+1;
    if(cx-chord<4||cx+chord+4>=w)return;
    if(result.some(o=>o.rounded&&Math.abs(cx-o.x-o.w/2)<3&&Math.abs(row-o.y-o.h/2)<chord))return;
    const limit=Math.ceil(chord*.46);
    // For a clear chord the centre cannot be very far from this row.
    for(let cy=row-limit;cy<=row+limit;cy++){
      const radius=Math.hypot(chord,cy-row-.5);
      if(cx-radius<4||cx+radius+4>=w||cy-radius<4||cy+radius+4>=h)continue;
      if(++ringChecks>3400)return;
      let good=0;
      for(let j=0;j<24;j++){
        const theta=j*Math.PI/12,dx=Math.cos(theta),dy=Math.sin(theta);
        const sample=r=>diff(at(cx+dx*r,cy+dy*r),base);
        if(sample(radius+3)>5||sample(radius*.7)>5)break;
        const ink=Math.max(sample(radius-1),sample(radius),sample(radius+1),sample(radius+2));
        if(ink<6)break;
        good++;
      }
      if(good!==24)continue;
      let marks=0,rows=0;
      const inset=Math.floor(radius*.45);
      for(let y=cy-inset;y<=cy+inset;y++){
        let count=0;
        for(let x=Math.floor(cx)-inset;x<=cx+inset;x++)if(diff(at(x,y),base)>32)count++;
        marks+=count;if(count)rows++;
      }
      if(marks<10||rows<4||marks>radius*radius*.45)return;
      // Fit each extremum to the actual stroke. The chord can be
      // off-centre by a pixel, leaving a broken arc after a move.
      function rim(dx,dy){
        for(let r=Math.ceil(radius+2);r>=radius-2;r--){
          const u=Math.floor(cx+dx*r),v=cy+dy*r;
          if([-1,0,1].some(k=>diff(at(u+k*dy,v+k*dx),base)>1))return dx?u:v;
        }
      }
      const x=rim(-1,0),y=rim(0,-1),endX=rim(1,0),endY=rim(0,1);
      if([x,y,endX,endY].some(n=>n==null))continue;
      add({x,y,w:endX+1-x,h:endY+1-y,kind:'button',unit:'icon',rounded:true,name:'Icon button'});
      return;
    }
  }
  for(let y=11;y<h-11&&ringChecks<3400&&result.length<64;y+=3){
    let start=0;
    for(let x=1;x<w;x++){
      const k=at(x,y);
      if(diff(k,k-4)<=3)continue;
      const span=x-start;
      if(span>=18&&span<=102&&start>=6&&x+5<w&&data[k+3]===255){
        const base=at(start,y);
        if(diff(base,k-4)<=3&&diff(base,k)>=6&&diff(base,base-4)>=6&&
           diff(base,base-20)<=4&&diff(base,k+16)<=4)ring(start,x-1,y,base);
        else if(disks<2400&&diff(base,k-4)<=3&&diff(base,base-20)>=9&&
          diff(base-20,k+16)<=3&&diff(base,k)>=4&&diff(base,base-4)>=4)disk(start,x-1,y,base);
      }
      start=x;
    }
  }
  // An outlined action over photography can look like a single image.
  // Promote it only beside an equally sized action, with a continuous,
  // high-contrast hairline on every side and ink inside the frame.
  const peers=regions.concat(result).filter(o=>o.kind==='button');
  function outline(x,y,a,b){
    if(result.length>=64||b<22||b>108||a<b*2||a>b*12||x<2||y<2||x+a+1>=w||y+b+1>=h)return;
    if(peers.some(p=>near(p,{x,y,w:a,h:b})))return;
    const ink=at(x+a/2,y);
    const stroke=(p,d)=>diff(p,ink)<=12&&diff(p,p+2*d)>28&&diff(p,p-2*d)>28;
    let closed=true;
    for(let i=0;i<=14&&closed;i++){
      const u=x+a*(.15+.05*i),v=y+b*(.15+.05*i);
      closed=stroke(at(u,y),4*w)&&stroke(at(u,y+b-1),4*w)&&
        stroke(at(x,v),4)&&stroke(at(x+a-1,v),4);
    }
    if(!closed)return;
    let marks=0,rows=0;
    for(let v=y+Math.floor(b*.25);v<y+b*.75;v++){
      let count=0;
      for(let u=x+Math.floor(b*.35);u<x+a-b*.35;u++)if(diff(at(u,v),ink)<40)count++;
      marks+=count;if(count)rows++;
    }
    if(rows>=4&&marks>=12&&marks<a*b*.2)add({x,y,w:a,h:b,kind:'button',unit:'control',name:'Outlined button'});
  }
  // The photograph can also swallow the frame altogether. Search a
  // bounded strip on both sides of a known action for a matching top
  // stroke. Require independent side and bottom support before adding it.
  for(const p of peers.slice(0,48)){
    if(p.h<22||p.h>108||p.w<p.h*2||p.w>p.h*12||p.y<5||p.y+p.h+4>=h)continue;
    for(const direction of [-1,1]){
      const start=direction===1?p.x+p.w:p.x-1;
      for(let dy=-2;dy<=2;dy++){
        const y=p.y+dy;
        for(let gap=2;gap<=2*p.h;gap++){
          const edge=start+direction*gap;
          if(edge<2||edge+2>=w)break;
          const k=at(edge,y+Math.floor(p.h/2));
          if(diff(k,k+8)<28||diff(k,k-8)<28)continue;
          const center=edge+direction*Math.floor(p.w/2);
          if(center<0||center>=w)break;
          const mid=at(center,y);
          if(diff(k,mid)>12)continue;
          // Rounded corners shorten the first scanline. Find the
          // actual vertical edges around the midpoints of both sides.
          const side=x=>x>=2&&x+2<w&&diff(at(x,y+p.h/2),mid)<=12;
          for(let dw=-4;dw<=4;dw++){
            const width=p.w+dw,other=edge+direction*(width-1);
            if(side(other))outline(Math.min(edge,other),y,width,p.h);
          }
        }
      }
    }
  }
  for(const o of regions){
    if(o.kind!=='image'||o.surface)continue;
    if(peers.some(p=>Math.abs(p.w-o.w)<=4&&Math.abs(p.h-o.h)<=4&&
      Math.abs(p.y-o.y)<=3&&(p.x>=o.x+o.w||o.x>=p.x+p.w)&&Math.abs(p.x-o.x)<=o.w+o.h*2))
      outline(o.x,o.y,o.w,o.h);
  }
  return result;
}


// Runs in a worker. The only inputs are RGBA bytes and bitmap dimensions.
// Geometry is in bitmap pixels, not a page-specific layout or a layer map.
function findRegions(rgba,width,height,maskOnly=false){
  const count=width*height;
  if(!Number.isInteger(width)||!Number.isInteger(height)||!width||!height||
    count>3000000||count*4!==rgba.length)throw Error('Invalid recognition surface');
  const source=rgba,scan=findFields(rgba,width,height);
  rgba=scan.rgba;
  const seen=new Uint8Array(count),queue=new Int32Array(count),hist=new Uint32Array(32769);
  function shade(i){
    i*=4;
    return rgba[i+3]<24?32768:((rgba[i]>>3)<<10)+((rgba[i+1]>>3)<<5)+(rgba[i+2]>>3);
  }
  function dist(i,j){
    i*=4;j*=4;
    return Math.max(Math.abs(rgba[i]-rgba[j]),Math.abs(rgba[i+1]-rgba[j+1]),
      Math.abs(rgba[i+2]-rgba[j+2]),Math.abs(rgba[i+3]-rgba[j+3]));
  }
  let mode=0,peak=0,example=0;
  for(let i=0;i<count;i+=2){
    const key=shade(i);
    if(++hist[key]>peak){mode=key;peak=hist[key];example=i}
  }
  // Seed on a common field colour. Extend over smooth illumination changes.
  // Starting every pixel on a noisy photo can leak into its subject.
  let q=0;
  for(let i=0;i<count;i++){
    if(shade(i)===mode||dist(i,example)<14){seen[i]=1;queue[q++]=i}
  }
  function spread(at,from){
    if(!seen[at]&&dist(at,from)<=5){seen[at]=1;queue[q++]=at}
  }
  if(peak>count*.025){
    for(let k=0;k<q;k++){
      const i=queue[k],x=i%width;
      if(x)spread(i-1,i);
      if(x<width-1)spread(i+1,i);
      if(i>=width)spread(i-width,i);
      if(i+width<count)spread(i+width,i);
    }
  }
  const boxes=[],rows=new WeakMap(),dividers=[];
  // Thin strokes do not belong in OCR line assembly. Preserve a standalone
  // rule only when both the ink and its whole margin are uniform. The
  // transparent padding keeps the resize handles clear of the line.
  function divider(x,y,w,h){
    // Menu strokes and underlines share the same thin geometry. Leave a
    // larger quiet margin across the rule than along the two ends.
    const mx=w>h?6:14,my=w>h?14:6;
    if(maskOnly||dividers.length>=24||Math.max(w,h)>384||q!==w*h||
       x<mx||y<my||x+w+mx>width||y+h+my>height)return;
    const ink=4*(y*width+x),paper=ink-4*(width+1);
    if(Math.max(...[0,1,2].map(k=>Math.abs(source[ink+k]-source[paper+k])))<24)return;
    for(let j=-my;j<h+my;j++)for(let i=-mx;i<w+mx;i++){
      const p=ink+4*(j*width+i),ref=i>=0&&i<w&&j>=0&&j<h?ink:paper;
      if(source[p+3]!==255||source[p]!==source[ref]||source[p+1]!==source[ref+1]||source[p+2]!==source[ref+2])return;
    }
    dividers.push({x:x-4,y:y-4,w:w+8,h:h+8,kind:'shape',name:'Divider',divider:true});
  }
  for(let start=0;start<count;start++){
    if(seen[start])continue;
    q=1;queue[0]=start;seen[start]=2;
    let x=width,y=height,r=0,b=0;
    for(let i=0;i<q;i++){
      const pos=queue[i],u=pos%width,v=(pos/width)|0;
      x=Math.min(x,u);y=Math.min(y,v);r=Math.max(r,u);b=Math.max(b,v);
      for(let j=Math.max(0,v-1);j<=Math.min(height-1,v+1);j++){
        for(let a=Math.max(0,u-1);a<=Math.min(width-1,u+1);a++){
          const next=j*width+a;
          if(!seen[next]){queue[q++]=next;seen[next]=2}
        }
      }
    }
    const w=r-x+1,h=b-y+1;
    if(h<=2&&w>30||w<=2&&h>30){divider(x,y,w,h);continue}
    if(q<5||w*h>count*.94||w<2&&h<4)continue;
    if(boxes.length>=6500)break;
    const component={x,y,w,h,n:q};
    // A curved illustration can extend left on one line and leave the line
    // above it entirely empty. Keep the silhouette, not just its rectangle.
    // Only components large enough to become containers need this index.
    if(w>=26&&h>=18){
      const edges=new Int32Array(h*2);
      for(let k=0;k<q;k++){
        const i=queue[k],col=i%width+1,row=2*(((i/width)|0)-y);
        if(!edges[row]||col<edges[row])edges[row]=col;
        if(col>edges[row+1])edges[row+1]=col;
      }
      rows.set(component,edges);
    }
    boxes.push(component);
  }
  function inner(a,b){
    if(a.x<b.x||a.y<b.y||a.x+a.w>b.x+b.w||a.y+a.h>b.y+b.h)return false;
    const edges=rows.get(b);
    if(!edges)return true;
    const center=a.x+Math.floor(a.w/2)+1;
    let enclosed=0;
    for(let i=2*(a.y-b.y),end=i+2*a.h;i<end;i+=2){
      if(edges[i]<=center&&edges[i+1]>=center)enclosed++;
    }
    return enclosed*2>=a.h;
  }
  const bounds=parts=>{
    let x=Infinity,y=Infinity,r=0,b=0;
    for(const p of parts){x=Math.min(x,p.x);y=Math.min(y,p.y);r=Math.max(r,p.x+p.w);b=Math.max(b,p.y+p.h)}
    return {x,y,w:r-x,h:b-y};
  };
  function detail(box){
    const {x,y,w,h}=box,colors=new Map();
    let top=0,pos=0,area=0,edges=0,prev=-1,darkest=example;
    const step=Math.max(1,Math.round(Math.sqrt(w*h/8000)));
    for(let v=y;v<y+h;v+=step)for(let u=x;u<x+w;u+=step){
      const i=v*width+u;
      if(seen[i]!==2)continue;
      if(dist(i,example)>dist(darkest,example))darkest=i;
      if(prev>=0&&dist(prev,i)>24)edges++;
      prev=i;area++;
      const key=shade(i),n=(colors.get(key)||0)+1;colors.set(key,n);
      if(n>top){top=n;pos=i}
    }
    const uniform=top/Math.max(1,area);
    // Smooth antialiasing produces many distinct colours on bold letters.
    // Reject an apparent miniature photo when its colours all lie on the
    // same line between one ink and the surrounding field.
    let graphic=colors.size>36&&(uniform<.7||edges/area>.28);
    if(graphic&&w<=h*4.2&&h<Math.min(96,height*.17)&&box.n<w*h*.8){
      const start=example*4,end=darkest*4;
      const diff=[0,1,2].map(k=>rgba[end+k]-rgba[start+k]);
      const axis=diff.map(Math.abs).indexOf(Math.max(...diff.map(Math.abs)));
      if(Math.abs(diff[axis])>38){
        let matches=0;
        for(let v=y;v<y+h;v+=step)for(let u=x;u<x+w;u+=step){
          const i=v*width+u;if(seen[i]!==2)continue;
          const t=(rgba[i*4+axis]-rgba[start+axis])/diff[axis];
          if(t>=-.08&&t<=1.2&&diff.every((d,k)=>Math.abs(rgba[i*4+k]-rgba[start+k]-d*t)<8))matches++;
        }
        if(matches>area*.95)graphic=false;
      }
    }
    let label;
    if((!graphic||box.n>w*h*.9&&h<110)&&uniform>.52&&w/h>=1.34&&h>17&&w>=48&&box.n>w*h*.55){
      let pts=[],step=Math.max(1,Math.floor(w/320));
      const x0=Math.ceil(x+w*.105),x1=Math.floor(x+w*.895),y0=Math.ceil(y+h*.19),y1=Math.floor(y+h*.81);
      let runs=0,gap=true;
      for(let u=x0;u<x1;u+=step){
        let ink=false;
        for(let v=y0;v<y1;v+=step){
          const i=v*width+u;if(dist(i,pos)<49)continue;
          pts.push({x:u,y:v,w:step,h:step});ink=true;
        }
        if(ink&&gap)runs++;
        gap=!ink;
      }
      if(pts.length>=14&&runs>=2){
        const a=bounds(pts);
        // A gap between strokes is not a label. A filled button has
        // uninterrupted padding above and below its central lettering.
        const padded=v=>{
          let matches=0,total=0;
          for(let u=x+Math.floor(w*.25);u<x+w*.75;u+=step){
            total++;if(dist(v*width+u,pos)<49)matches++;
          }
          return matches>=total*.85;
        };
        if(a.w>h*.45&&a.h>=5&&a.h<h*.59&&padded(y+Math.floor(h*.12))&&padded(y+h-1-Math.floor(h*.12)))label=a;
      }
    }
    return {graphic,label,uniform};
  }
  const out=[],letters=[],outlines=new WeakSet();
  for(const a of boxes.sort((a,b)=>b.w*b.h-a.w*a.h)){
    if(out.some(b=>inner(a,b)))continue;
    if(a.w>=9&&a.w<=38&&Math.abs(a.h-a.w)<=2&&a.n<a.w*a.h*.5){
      const cx=(a.x+a.w/2)|0,cy=(a.y+a.h/2)|0;
      if(seen[cy*width+cx]===1&&[cy*width+a.x,cy*width+a.x+a.w-1,a.y*width+cx,(a.y+a.h-1)*width+cx].every(i=>seen[i]===2)){
        const {x,y,w,h}=a;
        const outline={x,y,w,h,kind:'shape'};
        outlines.add(outline);out.push(outline);continue;
      }
    }
    if(a.w<=4&&a.h<=4||a.h>3&&a.w<16&&a.h<24){letters.push(a);continue}
    const fill=a.n/(a.w*a.h),d=detail(a);
    const large=a.h>Math.min(60,height*.12)&&a.w>Math.min(90,width*.14);
    if(d.label||d.graphic&&a.w>=26&&a.h>=24||a.w>=32&&a.h>=18&&fill>.72&&a.w/a.h>=1.42||
      large&&(fill>.72||a.w/a.h>=1.9&&fill<.38||d.uniform<.82)){
      const {x,y,w,h}=a;
      const box={x,y,w,h,kind:d.label?'button':d.graphic||fill<.48?'image':'shape',...(d.label?{label:d.label}:{})};
      if(rows.has(a))rows.set(box,rows.get(a));
      out.push(box);
    }else letters.push(a);
  }
  // Combine separate letters by baseline and spacing, including punctuation.
  const lines=[];
  for(const glyph of letters.sort((a,b)=>a.x-b.x||a.y-b.y)){
    let nearest,score=Infinity;
    for(const line of lines){
      const g=line.box,H=Math.max(g.h,glyph.h),short=Math.min(g.h,glyph.h);
      const overlap=Math.min(g.y+g.h,glyph.y+glyph.h)-Math.max(g.y,glyph.y);
      const dx=glyph.x-g.x-g.w,dy=Math.abs(g.y+g.h-glyph.y-glyph.h);
      if(dx>Math.max(4,H*.98)||dx< -H*.4||overlap<short*.45||dy>H*.48&&short>H*.48)continue;
      if(Math.abs(dx)+dy*.4<score){score=Math.abs(dx)+dy*.4;nearest=line}
    }
    if(nearest){nearest.box=bounds([nearest.box,glyph]);nearest.parts.push(glyph)}
    else if(lines.length<1400)lines.push({box:glyph,parts:[glyph]});
  }
  // A separate, filled action can be as tall as a letter. Split only
  // at an end of a real run with an unusually wide gap and different ink.
  // The original components already exclude a surrounding filled button.
  function endIcon(parts,start){
    const mark=start?parts[0]:parts.at(-1);
    if(mark.h<12||mark.h>52||Math.abs(mark.w-mark.h)>mark.h*.13||
       mark.n<mark.w*mark.h*.57)return;
    const rest=start?parts.slice(1):parts.slice(0,-1),run=bounds(rest);
    const gap=start?run.x-mark.x-mark.w:mark.x-run.x-run.w;
    if(gap<Math.max(7,run.h*.39)||run.w<run.h*1.6||mark.h<run.h*.48||mark.h>run.h*1.3||
       Math.abs(mark.y+mark.h/2-run.y-run.h/2)>run.h*.27)return;
    const ink=box=>{
      const tones=new Map();
      let count=0,peak=0,key;
      for(let v=box.y;v<box.y+box.h;v++)for(let u=box.x;u<box.x+box.w;u++){
        const i=v*width+u;
        if(seen[i]!==2)continue;
        const k=shade(i),n=(tones.get(k)||0)+1;
        tones.set(k,n);count++;
        if(n>peak){peak=n;key=i}
      }
      if(peak>=count*.35)return key;
    };
    const a=ink(mark),b=ink(run);
    if(a==null||b==null||dist(a,b)<48)return;
    return {run,mark};
  }
  for(const line of lines){
    const {x,y,w,h}=line.box,parts=line.parts;
    if(w<5||h<5||w*h<60||out.some(b=>inner(line.box,b)))continue;
    if(!maskOnly&&parts.length>=4&&parts.length<=48&&h<=68&&w<=600){
      const pair=endIcon(parts,false)||endIcon(parts,true);
      if(pair){
        const {x,y,w,h}=pair.mark;
        const icon={x,y,w,h,kind:'shape',isolated:true};
        outlines.add(icon);
        out.push(icon,{...pair.run,kind:'text'});continue;
      }
    }
    // The loose text baseline pass can swallow a row of toolbar symbols.
    // Require separated compact shapes with solid cores and at least one
    // dense mark. Narrow letters, hollow counters and tight words stay intact.
    const symbols=!maskOnly && parts.length>1 && parts.every((g,i)=>{
      const prior=parts[i-1];
      if(g.h<10||g.h>64||g.h<h*.72||g.w<g.h*.8||g.w>g.h*1.22)return false;
      if(prior&&g.x-prior.x-prior.w<.5*h)return false;
      const cx=g.x+Math.floor(g.w/2),cy=g.y+Math.floor(g.h/2);
      const offset=Math.max(1,Math.floor(g.h*.09));
      return [-offset,0,offset].every(d=>seen[cy*width+cx+d]===2&&seen[(cy+d)*width+cx]===2);
    }) && parts.some(g=>g.n>=g.w*g.h*.64);
    if(symbols){
      for(const {x,y,w,h} of parts){
        const symbol={x,y,w,h,kind:'shape'};
        outlines.add(symbol);out.push(symbol);
      }
      continue;
    }
    const text=parts.length>1||w/h>1.27&&parts[0].n<w*h*.7;
    out.push({x,y,w,h,kind:text?'text':'shape'});
  }
  // Heavy, tightly tracked type can connect several glyphs. Rejoin aligned
  // fragments only when they have the same ink and a close baseline.
  const ordered=out.sort((a,b)=>a.x-b.x),joined=[];
  for(const box of ordered){
    let prev;
    if(!outlines.has(box)&&['shape','text'].includes(box.kind))prev=joined.find(a=>{
      if(outlines.has(a)||!['shape','text'].includes(a.kind))return false;
      const h=Math.min(a.h,box.h),gap=box.x-a.x-a.w;
      // A lowercase run can be shorter than its neighbouring capital.
      const limit=gap<=h*.36&&Math.abs(a.y+a.h-box.y-box.h)<=h*.12?.46:.19;
      if(gap<0||gap>h*.9||Math.abs(a.h-box.h)>h*limit||Math.abs(a.y+a.h-box.y-box.h)>h*.16)return false;
      const colour=rect=>{
        let freq=new Map(),peak=0,ink,covered=0;
        for(let y=rect.y;y<rect.y+rect.h;y+=2)for(let x=rect.x;x<rect.x+rect.w;x+=2){
          const i=y*width+x;if(seen[i]===1)continue;
          covered++;const k=shade(i),n=(freq.get(k)||0)+1;
          freq.set(k,n);if(n>peak){peak=n;ink=k}
        }
        return {ink,fill:covered*4/(rect.w*rect.h)};
      };
      const first=colour(a),second=colour(box);
      return first.ink===second.ink&&Math.min(first.fill,second.fill)<.88;
    });
    if(prev)Object.assign(prev,bounds([prev,box]),{kind:'text'});
    else joined.push(box);
  }
  const regions=joined.sort((a,b)=>b.w*b.h-a.w*a.h).slice(0,240);
  // The background flood deliberately absorbs low-contrast antialiasing.
  // Recover a fringe only if it touches real ink on the inside and the
  // original flat field on the outside. Leave neighbouring lines alone.
  function fringe(start,along,normal,n){
    for(let k=0,i=start;k<n;k++,i+=along){
      if(seen[i]===1&&seen[i-normal]===2&&dist(i,example)>0&&
         dist(i,example)<20&&dist(i+normal,example)===0)return 1;
    }
    return 0;
  }
  for(const a of regions){
    if(a.kind!=='text')continue;
    const {x,y,w,h}=a,i=y*width+x;
    const l=x>=2?fringe(i-1,width,-1,h):0;
    const r=x+w<=width-2?fringe(i+w,width,1,h):0;
    const t=y>=2?fringe(i-width,1,-width,w):0;
    const b=y+h<=height-2?fringe(i+h*width,1,width,w):0;
    a.x-=l;a.y-=t;a.w+=l+r;a.h+=t+b;
  }
  // Recognize only isolated controls. Normal selection still moves the
  // entire button or bar. The extra choices are explicit foreground and
  // background estimates, with the same immutable source as any cutout.
  function parts(a){
    const {x,y,w,h}=a;
    const bar=a.kind==='shape'&&h>=5&&h<=32&&w>=Math.max(60,h*8);
    const outline=!bar&&!a.label&&h>=20&&h<=100&&w>=h*1.6&&w<=h*9;
    if(!bar&&!a.label&&!outline||!x||!y||x+w>=width||y+h>=height)return;
    function sample(u,v){
      const i=4*((v+y)*width+u+x);
      return source[i+3]===255?(source[i]<<16)|(source[i+1]<<8)|source[i+2]:-1;
    }
    const hex=v=>'#'+v.toString(16).padStart(6,'0');
    const base=sample(-1,-1);
    if(base<0)return;
    for(let i=0;i<w;i++)if(sample(i,-1)!==base||sample(i,h)!==base)return;
    for(let i=0;i<h;i++)if(sample(-1,i)!==base||sample(w,i)!==base)return;
    const mid=h>>1;
    if(bar){
      const left=sample(h,mid),right=sample(w-1-h,mid);
      if(left===right||left<0||right<0||left===base||right===base)return;
      let split=w-h;
      while(split>h&&sample(split-1,mid)===right)split--;
      if(split<2*h||split>w-2*h)return;
      for(let i=h;i<w-h;i++){
        if(Math.abs(i-split)<=2)continue;
        const expected=i<split?left:right;
        for(let j=1;j<h-1;j++)if(sample(i,j)!==expected)return;
      }
      a.name='Progress bar';
      a.segment={kind:'shape',name:'Progress fill',x,y,w:split,h,track:{width:w,base:hex(base),color:hex(right)}};
      a.backdrop={kind:'shape',name:'Track background',x,y,w,h,
        surface:{shape:'track',color:hex(right),base:hex(base),pad:0,radius:mid,split}};
      return;
    }
    const ink=sample(w>>1,Math.floor(h*.13));
    if(ink<0||(!outline&&ink===base))return;
    const edge=outline?sample(w>>1,0):ink;
    let label=a.label;
    if(outline){
      // A hollow button must have four closed edges and a clear interior
      // around a centered label. Open strokes and ordinary text fail here.
      if(ink!==base||edge===base||edge<0)return;
      for(let u=mid;u<w-mid;u++)if(sample(u,0)!==edge||sample(u,h-1)!==edge)return;
      for(let v=h>>2;v<h-(h>>2);v++)if(sample(0,v)!==edge||sample(w-1,v)!==edge)return;
      const gap=Math.max(8,Math.floor(h*.16));
      label={x:x+gap,y:y+gap,w:w-2*gap,h:h-2*gap};
    }
    let first=0;
    while(first<w/2&&sample(first,0)!==edge)first++;
    if(first>h*.6)return;
    const radius=Math.min(h/2,first?first+(outline?0:2):0);
    // Restoring the fill must never stamp the label into its own background.
    // Limit this command to an uninterrupted empty interior outside the text.
    const bg={kind:'shape',name:'Button background',x,y,w,h,
      surface:{shape:'button',color:hex(ink),base:hex(base),pad:0,radius}};
    let minX=w,minY=h,maxX=0,maxY=0;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      if(fieldBand(bg,u+.5,v+.5)>=-1.5||sample(u,v)===ink)continue;
      if(u+x<label.x-4||u+x>=label.x+label.w+4||v+y<label.y-4||v+y>=label.y+label.h+4)return;
      minX=Math.min(minX,u);minY=Math.min(minY,v);maxX=Math.max(maxX,u);maxY=Math.max(maxY,v);
    }
    if(minX>=maxX||minY>=maxY)return;
    if(outline){
      if(maxX-minX<5||maxY-minY<4||Math.abs(minY+maxY+1-h)>h*.4)return;
      a.kind='button';bg.name='Button outline';
    }
    a.label={x:minX+x,y:minY+y,w:maxX-minX+1,h:maxY-minY+1};
    a.backdrop=bg;
  }
  for(const region of regions)parts(region);
  let result=scan.fields.concat(regions);
  if(!maskOnly&&scan.controls.length){
    // Keep existing split-background support on conventional flat buttons.
    // Replace competing letter fragments only inside a confirmed button.
    for(const a of scan.controls){
      const within=r=>r.x>=a.x-2&&r.y>=a.y-2&&r.x+r.w<=a.x+a.w+2&&r.y+r.h<=a.y+a.h+2;
      const button=result.find(r=>r.kind==='button'&&r.backdrop&&within(r)&&r.w>=a.w-3);
      result=result.filter(r=>!within(r));
      if(!button&&!a.backdrop)parts(a);
      result.unshift(button?{...button,pill:true}:a);
    }
  }
  if(maskOnly)return result.slice(0,240);
  const faint=faintLabels(source,width,height);
  const controls=controlFrames(source,width,height,result);
  return controls.concat(faint,result.filter(r=>r.surface||!faint.some(a=>
    r.x>=a.x-2&&r.y>=a.y-2&&r.x+r.w<=a.x+a.w+2&&r.y+r.h<=a.y+a.h+2
  )),dividers).slice(0,240);
}
// Evaluate a proposed repair separately from recognition. A solid ring
// that exactly matches remains lossless. Never guess through an unrelated
// stroke, a broad gradient or a transparent perimeter.
function surround(ring,minimum){
  function sample(rows){
    const values=new Map();let n=0,peak=0,bg=[0,0,0];
    for(const d of rows)for(let i=0;i<d.length;i+=4){
      if(d[i+3]!==255)continue;
      const key=(d[i]<<16)|(d[i+1]<<8)|d[i+2],count=(values.get(key)||0)+1;
      values.set(key,count);n++;
      if(count>peak){peak=count;bg=[d[i],d[i+1],d[i+2]]}
    }
    return {bg,n,peak,values};
  }
  const near=sample([ring(0)]);
  const covered=near.n>=minimum&&near.peak>=near.n*.98;
  if(covered)return {bg:near.bg,repair:false};
  if(near.n>=minimum&&near.peak<near.n*.98){
    const far=sample([ring(1),ring(2),ring(3)]);
    if(far.n===near.n*3&&far.peak>far.n*.12){
      const [r,g,b]=far.bg;
      function fits(record,tolerance,max){
        let good=0;
        for(const [v,count] of record.values){
          const delta=Math.max(Math.abs((v>>16)-r),Math.abs(((v>>8)&255)-g),Math.abs((v&255)-b));
          if(delta>max)return false;
          if(delta<=tolerance)good+=count;
        }
        return good>=record.n*.97;
      }
      if(fits(far,5,12)&&fits(near,16,18))return {bg:far.bg,repair:false,estimated:true};
    }
  }
  return {bg:near.bg,repair:true};
}
function regionAt(regions,x,y){
  return regions.filter(a=>x>=a.x-2&&x<=a.x+a.w+2&&y>=a.y-2&&y<=a.y+a.h+2)
    .sort((a,b)=>a.w*a.h-b.w*b.h)[0];
}
if(typeof module!=='undefined')module.exports={findRegions,regionAt,findFields,fieldBand,surround};
