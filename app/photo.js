'use strict';
// Vision supplies geometry, never document layers. Resolve the pointed region against
// immutable source pixels. Keep its mask in the editable file, not the OCR transcript.
window.Photo=(()=>{
  const frames=new Map();
  let generation=0,ref,pills=[],words=[],subjects=[],waiting=false,timeout,queued;
  const guesses=new WeakMap(),headlineInk=new WeakMap(),displayBoxes=new WeakMap();
  const fittedWords=new WeakMap(),overflowWords=new WeakMap(),groupMasks=new WeakMap();
  const completeWords=new WeakMap();
  // One-use source patches for small words, shared with the first paint.
  // A different capture, revised mask or undo always rebuilds from source.
  const patches=new WeakMap();
  // Keep only raster work for dense OCR rows. A repeated gesture still
  // creates its own layer and runs the normal conflict and history checks.
  // An OCR refresh or a new source drops the entire private store.
  let wordRasters=new WeakMap(),rasterPixels=0,rasterTimer;
  function clearRasters(){
    clearTimeout(rasterTimer);
    wordRasters=new WeakMap();rasterPixels=0;
  }
  const active=()=>ref&&ref===current().capture?.ref&&InPlace.active()&&!before&&!Picker.disabled;
  const contains=(a,p)=>p.x>=a.x&&p.y>=a.y&&p.x<a.x+a.w&&p.y<a.y+a.h;
  function begin(b,native){
    generation++;clearRasters();
    discard();clearTimeout(timeout);ref=b.capture.ref;pills=[];frames.clear();words=[];subjects=[];queued=null;waiting=native;
    if(waiting){
      toast('Finding words and objects…');
      timeout=setTimeout(()=>{waiting=false;queued=null;if(active())toast('Use Pixels to draw around a detail.')},5500);
    }
  }
  // Small recognition windows at board resolution. Keep the immutable
  // full-resolution source for the actual lift and the exported artwork.
  function sample({x,y,w,h},b=current()){
    const cap=b.capture;
    if(!cap||w<1||h<1||w*h>120000||x<0||y<0||x+w>cap.width||y+h>cap.height)return;
    const img=picture(b.items[0].src);
    if(!img?.naturalWidth)return;
    const s=cap.scale,canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d',{willReadFrequently:true});
    c.drawImage(img,x*s,y*s,w*s,h*s,0,0,w,h);
    return {x,y,w,h,data:c.getImageData(0,0,w,h).data};
  }
  function install(data){
    const b=current();
    if(!ref||ref!==b.capture?.ref)return;
    generation++;clearRasters();
    discard();clearTimeout(timeout);waiting=false;
    const w=b.capture.width,h=b.capture.height;
    function make([x,y,r,s]){
      const left=clamp(Math.floor(x*w),0,w-1),top=clamp(Math.floor(y*h),0,h-1);
      return {x:left,y:top,w:clamp(Math.ceil((x+r)*w)-left,1,w-left),h:clamp(Math.ceil((y+s)*h)-top,1,h-top),
        kind:'text',photo:'word',name:'Word'};
    }
    words=[];
    const img=picture(b.items[0].src),scale=b.capture.scale;
    let gapBudget=32,inkBudget=24,posterBudget=10;
    // Vision can include font leading and side bearings. Only tighten an
    // isolated, large word with an unbroken quiet border and strong ink.
    function fitInk(line,text){
      if(!img?.naturalWidth||!text||/\s/.test(text)||line.h<24||line.w<line.h||inkBudget<=0)return;
      const {x,y,w:width,h:height}=line;
      if(x<2||y<2||x+width+2>w||y+height+2>h)return;
      const pw=(width+4)*scale,ph=(height+4)*scale;
      if(!Number.isInteger(pw)||!Number.isInteger(ph)||pw>900||ph>160)return;
      inkBudget--;
      const a=pixels(img,(x-2)*scale,(y-2)*scale,pw,ph).image.data;
      let l=pw,r=-1,t=ph,bottom=-1,strong=0;
      for(let v=0,i=0;v<ph;v++)for(let u=0;u<pw;u++,i+=4){
        if(a[i+3]!==255)return;
        const d=Math.max(Math.abs(a[i]-a[0]),Math.abs(a[i+1]-a[1]),Math.abs(a[i+2]-a[2]));
        if(!d)continue;
        if(!u||!v||u===pw-1||v===ph-1)return;
        if(d>=40)strong++;
        l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);bottom=Math.max(bottom,v);
      }
      if(strong<pw*ph*.025||r-l<width*scale*.75||bottom-t<height*scale*.55)return;
      const left=Math.floor((l-1)/scale),top=Math.floor((t-1)/scale);
      Object.assign(line,{x:x-2+left,y:y-2+top,w:Math.ceil((r+2)/scale)-left,h:Math.ceil((bottom+2)/scale)-top});
    }
    function separate(part,text,hasPeers=false){
      if(text)guesses.set(part,text);
      if(!text||!img?.naturalWidth)return [part];
      const pw=part.w*scale,ph=part.h*scale;
      let labels=AnteWordGap.parts(text),ratio,ink;
      const crop=()=>pixels(img,part.x*scale,part.y*scale,pw,ph).image.data;
      if(labels&&gapBudget>0&&pw<=512&&ph<=128&&pw>=10&&ph>=6){
        gapBudget--;
        ratio=AnteWordGap.division(pw,ph,crop(),labels);
      }else if(hasPeers&&gapBudget>0&&text.includes('_')&&pw<=512&&ph<=56){
        gapBudget--;
        const hit=AnteWordGap.underlined(pw,ph,crop(),text);
        if(hit)({labels,ratio}=hit);
      }else if((hasPeers||pw>=ph*4)&&posterBudget>0&&ph>=24&&ph<=180&&pw>=ph*1.25&&pw<=900&&/^\p{Lu}{5,24}$/u.test(text)){
        posterBudget--;
        const hit=AnteWordGap.headline(pw,ph,crop(),text);
        if(hit)({labels,ratio,ink}=hit);
      }
      if(!ratio)return [part];
      const offset=Math.round(part.w*ratio);
      if(offset<2||offset>part.w-2)return [part];
      const left={...part,w:offset},right={...part,x:part.x+offset,w:part.w-offset};
      guesses.set(left,labels[0]);guesses.set(right,labels[1]);
      if(ink!=null){headlineInk.set(left,ink);headlineInk.set(right,ink)}
      return [left,right];
    }
    for(const row of data.lines||[]){
      const line=make(row.rect);
      const parts=row.words.length?row.words.flatMap((box,i)=>separate(make(box),row.guesses?.[i],row.words.length>1)):separate(line,row.guess);
      parts.sort((a,b)=>a.x-b.x);
      if(row.guess){
        const joined=parts.map(p=>guesses.get(p)).join(' ');
        const same=parts.length>row.words.length&&parts.every(p=>guesses.has(p))&&
          joined.replace(/\s/gu,'')===row.guess.replace(/\s/gu,'');
        guesses.set(line,same?joined:row.guess);
      }
      if(parts.length>1){
        line.name='Text line';line.photo='line';
        for(const [i,part] of parts.entries()){
          const prev=parts[i-1],next=parts[i+1];
          if(prev)part.leftLimit=Math.round((prev.x+prev.w+part.x)/2);
          if(next)part.rightLimit=Math.round((part.x+part.w+next.x)/2);
          part.line=line;words.push(part);
        }
      }else{
        fitInk(line,row.guess);
        words.push(line);
      }
    }
    words.sort((a,b)=>a.w*a.h-b.w*b.h);
    const edges=AnteRows.pairedEdges(words,guesses,sample,w,h);
    const navigation=AnteRows.navigation(words,guesses,sample,w,h);
    pills=capsules(b);
    const read=o=>guesses.get(o);
    const strip=AnteRows.iconHeader(sample,w,h);
    const short=strip.length&&!strip.some(a=>pills.some(p=>
      p.x<a.x+a.w&&a.x<p.x+p.w&&p.y<a.y+a.h&&a.y<p.y+p.h));
    if(short)pills.push(...strip);
    for(const a of [...edges,...AnteRows.clippedControls(words,read,sample,w,h),...AnteRows.headerParts(words,read,sample,w,h),
       ...AnteRows.masthead(words,read,sample,w,h)]){
      if(!pills.some(p=>p.x<a.x+a.w&&a.x<p.x+p.w&&p.y<a.y+a.h&&a.y<p.y+p.h))pills.push(a);
    }
    // Pair a faint menu and search control only if the glyphs are
    // independently measured and do not collide with recognized text.
    if(w>=180&&w<=980&&h>=80){
      const band=sample({x:0,y:0,w:Math.min(192,Math.floor(w*.53)),h:Math.min(96,h)});
      const icons=band&&AnteRows.glassIcons(band);
      if(icons?.length&&icons.every(a=>a.x>=2&&a.y>=2&&a.y+a.h<=h-2&&
          ![...words,...pills].some(o=>a.x<o.x+o.w&&o.x<a.x+a.w&&a.y<o.y+o.h&&o.y<a.y+a.h)))pills.push(...icons);
    }
    frames.clear();
    for(const face of AnteFaces.frames(words,sample,w,h)){
      // The separate radial fit can run one pixel into a touching
      // neighbor. Preserve its label and use the shared boundary.
      if(face.tangent){
        const twin=pills.find(p=>p.rounded&&Math.max(Math.abs(p.x-face.x),Math.abs(p.y-face.y),
          Math.abs(p.x+p.w-face.x-face.w),Math.abs(p.y+p.h-face.y-face.h))<=2);
        if(twin){Object.assign(twin,face);continue}
      }
      if(!pills.some(p=>p.x<face.x+face.w&&face.x<p.x+p.w&&p.y<face.y+face.h&&face.y<p.y+p.h))
        pills.push(face);
    }
    for(const a of navigation){
      if(a.x>=0&&a.y>=0&&a.x+a.w<=w&&a.y+a.h<=h)pills.push(a);
    }
    subjects=data.map?components(data,w,h):[];
    const additional=details(b,subjects);
    // Detail masks read the starting subjects to exclude occupied pixels.
    subjects=subjects.concat(additional);
    if(!active())return;
    if($('toast').textContent==='Finding words and objects…')$('toast').classList.remove('show');
    if(queued&&!InPlace.busy()&&Select.enabled()&&!Select.members().length){
      const a=at(queued);if(a)Select.assign([a]);else toast('Choose Pixels and drag around the detail.');
    }
    queued=null;paint();warm(b,img);warmRows(b,img);
  }
  // A single Vision instance can contain disconnected objects. Keep each island separate.
  function components(data,w,h){
    const mw=data.width,mh=data.height,n=mw*mh;
    if(n>1048576||!n)return [];
    const mask=Uint8Array.from(atob(data.map),c=>c.charCodeAt(0));
    if(mask.length!==n)return [];
    const labels=new Int32Array(n),queue=new Int32Array(n),out=[];
    let serial=0;
    for(let i=0;i<n;i++){
      const value=mask[i];if(!value||labels[i])continue;
      const id=++serial;
      let l=mw,r=0,t=mh,d=0,start=0,end=0;
      const add=j=>{if(mask[j]===value&&!labels[j]){labels[j]=id;queue[end++]=j}};
      add(i);
      while(start<end){
        const j=queue[start++],x=j%mw,y=Math.floor(j/mw);
        l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);d=Math.max(d,y);
        if(x)add(j-1);if(x+1<mw)add(j+1);if(y)add(j-mw);if(y+1<mh)add(j+mw);
      }
      if(end<n*.001||end>n*.8||r-l<6||d-t<6)continue;
      const x=Math.max(0,Math.floor((l-1)*w/mw)),y=Math.max(0,Math.floor((t-1)*h/mh));
      const subject={x,y,w:Math.min(w,Math.ceil((r+2)*w/mw))-x,h:Math.min(h,Math.ceil((d+2)*h/mh))-y,
        kind:'image',name:'Photo subject',photo:'subject'};
      const test=(u,v)=>labels[Math.floor(v*mh/h)*mw+Math.floor(u*mw/w)]===id;
      out.push({subject,test});
    }
    return out;
  }
  // Find a color repeated in the surroundings, including strips above and
  // below the object. A neighboring subject or an outer chat margin can
  // otherwise fill a whole row of the repaired background.
  function backdrop(data,w,h,l,r,t,b){
    const step=Math.max(1,Math.round((r-l)/52)),extra=(r-l)*.8;
    const first=Math.max(0,l-Math.floor(extra)),last=Math.min(w,r+Math.floor(extra));
    const colors=[];
    const distance=(c,j)=>Math.max(Math.abs(c[0]-data[j]),Math.abs(c[1]-data[j+1]),Math.abs(c[2]-data[j+2]));
    const start=Math.max(0,t-step*4),end=Math.min(h,b+step*4);
    for(let y=start;y<end;y+=Math.max(1,Math.floor((end-start)/48))){
      for(let x=first;x<last;x+=step){
        if(y>=t&&y<b&&x>=l&&x<r)continue;
        const i=(y*w+x)*4;
        if(data[i+3]<250)continue;
        const item=colors.find(a=>distance(a.rgb,i)<23);
        if(item){item.count++;if(x>=l&&x<r)item.center++}
        else if(colors.length<72)colors.push({rgb:[data[i],data[i+1],data[i+2]],count:1,center:0});
      }
    }
    const palette=colors.filter(a=>a.count>=18).sort((a,b)=>b.count-a.count).slice(0,10);
    const rows=[];
    for(let y=t;y<b;y++){
      let best=0,chosen;
      for(const {rgb,count,center} of palette){
        let votes=0,near=0,rSum=0,gSum=0,bSum=0;
        for(let x=first;x<last;x+=step){
          if(x>=l&&x<r)continue;
          const i=(y*w+x)*4;
          if(distance(rgb,i)>24)continue;
          if(Math.min(Math.abs(l-x),Math.abs(x-r))<step*12)near++;
          votes++;rSum+=data[i];gSum+=data[i+1];bSum+=data[i+2];
        }
        const weight=(votes+near*4+Math.min(5,center/10))*Math.sqrt(count+center*4)*(center>5?2:1);
        if(votes>=4&&weight>best){best=weight;chosen=[rSum/votes,gSum/votes,bSum/votes]}
      }
      rows[y]=chosen;
    }
    // Remove isolated color spikes while keeping real horizontal edges sharp.
    return y=>{
      const near=rows.slice(Math.max(t,y-step*3),Math.min(b,y+step*3+1)).filter(Boolean);
      if(near.length<step*2)return;
      return [0,1,2].map(c=>near.map(rgb=>rgb[c]).sort((a,b)=>a-b)[near.length>>1]);
    };
  }
  // Include lighter edges around the colored core, but stop at a uniform
  // background or the edge of a neighboring product. Bound expansion locally.
  function finishDetail(rgba,w,h,hue,used,angle,points,l,t,dx,dy,q,seen){
    const pad=Math.max(2,Math.ceil(Math.min(dx,dy)*.12));
    const x0=Math.max(0,l-pad),x1=Math.min(w,l+dx+pad),y0=Math.max(0,t-pad),y1=Math.min(h,t+dy+pad);
    const left=new Int32Array(y1-y0).fill(w),right=new Int32Array(y1-y0);
    for(const i of points){
      const x=i%w,y=Math.floor(i/w)-y0;
      left[y]=Math.min(left[y],x);right[y]=Math.max(right[y],x);
    }
    const estimate=backdrop(rgba,w,h,x0,x1,y0,y1);
    for(let y=y0;y<y1;y++){
      seen.fill(0,y*w+x0,y*w+x1);
      const bg=estimate(y),above=estimate(y-pad),below=estimate(y+pad);
      let low=w,high=-1;
      for(let j=Math.max(y0,y-pad);j<=Math.min(y1-1,y+pad);j++){
        low=Math.min(low,left[j-y0]);high=Math.max(high,right[j-y0]);
      }
      for(let x=Math.max(x0,low-pad);x<Math.min(x1,high+pad+1);x++){
        const i=y*w+x,k=i*4;
        if(used[i]||hue[i]<0||x<l-pad*.6||x>=l+dx+pad*.6)continue;
        const delta=Math.abs(angle-hue[i]);
        if(Math.min(delta,360-delta)>(bg?22:11))continue;
        if([bg,above,below].some(c=>c&&Math.max(Math.abs(c[0]-rgba[k]),Math.abs(c[1]-rgba[k+1]),Math.abs(c[2]-rgba[k+2]))<28))continue;
        seen[i]=1;
      }
    }
    // Discard detached flecks from an adjoining object or a mottled backdrop.
    let best=[];
    for(const i of points){
      if(!seen[i])continue;
      let start=0,end=0;
      const add=j=>{if(seen[j]){seen[j]=0;q[end++]=j}};
      add(i);
      while(start<end){
        const j=q[start++],x=j%w,y=Math.floor(j/w);
        if(x>x0)add(j-1);if(x+1<x1)add(j+1);
        if(y>y0)add(j-w);if(y+1<y1)add(j+w);
      }
      if(end>best.length)best=q.slice(0,end);
    }
    return best;
  }
  // Look for compact, textured color regions that Vision left unlabelled.
  // Overlapping hue intervals let a highlight and its shading stay together.
  function details(b,known){
    const img=picture(b.items[0].src);
    if(!img?.naturalWidth)return [];
    const {width,height}=b.capture,f=Math.min(1,960/Math.max(width,height));
    const w=Math.floor(width*f),h=Math.floor(height*f),n=w*h;
    if(w<40||h<40)return [];
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,0,0,w,h);
    const rgba=ctx.getImageData(0,0,w,h).data;
    const hue=new Int16Array(n).fill(-1),used=new Uint8Array(n);
    const refined=AnteForeground.refine(known,rgba,w,h,width,height);
    known.splice(0,known.length,...refined);
    for(const {subject:a,test} of known){
      for(let y=Math.floor(a.y*h/height);y<(a.y+a.h)*h/height;y++)
        for(let x=Math.floor(a.x*w/width);x<(a.x+a.w)*w/width;x++)
          if(test((x+.5)*width/w,(y+.5)*height/h))used[y*w+x]=1;
    }
    const bands=new Uint32Array(45);
    for(let i=0;i<n;i++){
      if(used[i]||rgba[i*4+3]<230)continue;
      const r=rgba[i*4],g=rgba[i*4+1],b=rgba[i*4+2],max=Math.max(r,g,b),span=max-Math.min(r,g,b);
      if(span<45)continue;
      const sector=max===r?(g-b)/span:max===g?2+(b-r)/span:4+(r-g)/span;
      const angle=hue[i]=Math.round(360+60*sector)%360;
      bands[Math.round(angle/8)%45]++;
    }
    const minimum=Math.max(90,Math.round(n*.00045));
    const seen=new Uint8Array(n),q=new Int32Array(n),options=[];
    for(let band=0;band<45;band++){
      if(bands[band]<minimum/4)continue;
      const center=band*8;
      for(let i=0;i<n;i++){
        const distance=Math.abs(hue[i]-center);
        seen[i]=+(hue[i]<0||distance>11&&distance<349);
      }
      for(let i=0;i<n;i++){
        if(seen[i])continue;
        let l=w,r=0,t=h,d=0,start=0,end=0,sum=0,sum2=0;
        const add=j=>{if(!seen[j]){seen[j]=1;q[end++]=j}};
        add(i);
        while(start<end){
          const j=q[start++],x=j%w,y=Math.floor(j/w);
          l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);d=Math.max(d,y);
          const lum=(rgba[j*4]+2*rgba[j*4+1]+rgba[j*4+2])/4;
          sum+=lum;sum2+=lum*lum;
          if(x)add(j-1);if(x+1<w)add(j+1);if(y)add(j-w);if(y+1<h)add(j+w);
        }
        const dx=r-l+1,dy=d-t+1,area=dx*dy;
        if(end<minimum||area>n*.16||dx<14||dy<12||dx>dy*4||dy>dx*4||
          !l||!t||r===w-1||d===h-1||end<area*.32||end>area*.96||sum2/end-(sum/end)**2<100)continue;
        options.push({l,t,dx,dy,center,count:end,points:q.slice(0,end)});
      }
    }
    const result=[];
    for(const option of options.sort((a,b)=>b.count-a.count).slice(0,64)){
      if(result.length>=32)break;
      const {l,t,dx,dy,center,count,points}=option;
      let overlap=0;
      for(const j of points)overlap+=used[j];
      if(overlap>count*.12)continue;
      const expanded=finishDetail(rgba,w,h,hue,used,center,points,l,t,dx,dy,q,seen);
      if(expanded.length<count*.7||expanded.length>count*1.75)continue;
      let x0=w,x1=0,y0=h,y1=0;
      for(const j of expanded){
        const x=j%w,y=Math.floor(j/w);
        x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      }
      if((x1-x0+3)*(y1-y0+3)>n)continue;
      const stride=x1-x0+3,total=stride*(y1-y0+3),mask=new Uint8Array(total);
      for(const j of expanded)mask[(Math.floor(j/w)-y0+1)*stride+(j%w)-x0+1]=1;
      // Flood the exterior only. Interior highlights remain part of the cutout.
      let start=0,end=0;
      const mark=j=>{if(!mask[j]){mask[j]=2;q[end++]=j}};
      mark(0);
      while(start<end){
        const j=q[start++];
        if(j%stride)mark(j-1);if(j%stride!==stride-1)mark(j+1);
        if(j>=stride)mark(j-stride);if(j+stride<total)mark(j+stride);
      }
      for(let y=0;y<=y1-y0;y++)for(let x=0;x<=x1-x0;x++){
        const j=(y0+y)*w+x0+x,k=(y+1)*stride+x+1;
        if(used[j])mask[k]=2;
        if(mask[k]!==2)used[j]=1;
      }
      const x=Math.floor(x0*width/w),y=Math.floor(y0*height/h);
      const subject={x,y,w:Math.ceil((x1+1)*width/w)-x,h:Math.ceil((y1+1)*height/h)-y,
        kind:'image',name:'Photo detail',photo:'subject'};
      const test=(u,v)=>{
        const x=Math.floor(u*w/width)-x0,y=Math.floor(v*h/height)-y0;
        return x>=0&&x<=x1-x0&&y>=0&&y<=y1-y0&&mask[(y+1)*stride+x+1]!==2&&
          !known.some(o=>contains(o.subject,{x:u,y:v})&&o.test(u,v));
      };
      result.push({subject,test});
    }
    return result;
  }
  // Overlapping bounds alone do not prove two padded object masks share pixels.
  const decoded=new WeakMap(),separate=new WeakMap();
  function occupied(a,u,v,s){
    let bits=decoded.get(a);
    if(!bits){bits=atob(a.photoMask);decoded.set(a,bits)}
    const w=a.w*s,h=a.h*s,x=Math.floor(u*w),y=Math.floor(v*h);
    if(x<0||x>=w||y<0||y>=h)return false;
    const i=y*w+x;
    return !!(bits.charCodeAt(i>>3)&(1<<(i&7)));
  }
  const adoption=new WeakMap(),preparedCuts=new WeakMap();
  // Box selection can promote an edited label back to a measured
  // control. Keep the provisional relationship out of the document.
  function fitsLabel(a,o){
    const k=o?.lift,b=current();
    if(o?.kind!=='text'||!k?.photoMask||k.parentId||o.lock||o.hidden||
       o.r||o.direction||o.role||o.x<a.x||o.y<a.y||
       o.x+o.w>a.x+a.w||o.y+o.h>a.y+a.h)return false;
    return KD.onSubject({...a,carriesText:true,source:b.items[0].id,method:'suggested'},k,b.capture.scale);
  }
  function groupControl(a,items){
    if(a.kind!=='button'||!(a.measuredFrame||a.pill&&a.rounded)||
       a.surface||a.background||a.manual||a.correction||a.clipped)return;
    const labels=items.filter(o=>fitsLabel(a,o));
    if(!labels.length)return;
    return {...a,labelIds:labels.map(o=>o.id)};
  }
  function labelMembers(a,b=current()){
    if(!a.labelIds)return [];
    const list=b.items.filter(o=>a.labelIds.includes(o.id)&&fitsLabel(a,o));
    return list.length===a.labelIds.length?list:null;
  }
  function canParent(a,o){
    if(a.labelIds)return a.labelIds.includes(o?.id)&&fitsLabel(a,o);
    if(a.photo!=='subject'||!o?.lift||o.lift.parentId||o.lock)return false;
    const region=shapeTests.has(a)?{test:shapeTests.get(a)}:subjects.find(v=>v.subject===a);
    if(!region)return false;
    let cache=adoption.get(o.lift);
    if(!cache){cache=new WeakMap();adoption.set(o.lift,cache)}
    if(cache.has(a))return cache.get(a);
    const s=current().capture.scale;
    const ok=KD.insideMask(o.lift,s,(x,y)=>region.test((x+.5)/s,(y+.5)/s));
    cache.set(a,ok);return ok;
  }
  // Both styling previews and real edits go through here. A preview owns
  // a shallow copy of the item list, so never mutate an existing child.
  function insert(items,parent,labels){
    const a=parent.lift;
    let slot=items.length;
    if(a?.kind==='button'&&labels?.length)a.carriesText=true;
    if(a?.photoMask&&a.kind==='image'&&!a.detail||a?.carriesText){
      const scale=current().capture.scale;
      for(let i=0;i<items.length;i++){
        const child=items[i],k=child.lift;
        if(labels&&!labels.includes(child.id))continue;
        if(!k||k.parentId||child.lock||!KD.onSubject(a,k,scale))continue;
        items[i]={...child,lift:{...k,parentId:parent.id}};
        slot=Math.min(i,slot);
      }
    }
    items.splice(slot,0,parent);
  }
  // Make holes for the edited ink on the subject itself, before tint and
  // transform. No child patch should remain at the old screen location.
  function prepared(b,o){
    const a=o.lift;
    if(a?.kind!=='group'&&!a?.carriesText&&(!a?.photoMask||a.kind!=='image'||a.detail))return;
    const children=b.items.filter(child=>child.lift?.parentId===o.id&&!child.hidden);
    const separated=AnteForeground.separation(o);
    if(!children.length&&!separated)return;
    const img=picture(o.src),source=picture(b.items[0].src),s=b.capture.scale;
    if(!img.naturalWidth||!source.naturalWidth)return;
    const last=preparedCuts.get(img);
    if(last?.source===source&&last.separated===separated&&last.lifts.length===children.length&&
      children.every((child,i)=>child.lift===last.lifts[i]))return last.canvas;
    const canvas=document.createElement('canvas');
    canvas.width=a.w*s;canvas.height=a.h*s;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
    if(separated)AnteForeground.complete(ctx,a,s);
    repairLetters(ctx,source,a,s,children);
    preparedCuts.set(img,{source,separated,lifts:children.map(child=>child.lift),canvas});
    return canvas;
  }
  function repairLetters(ctx,source,a,s,children){
    ctx.globalCompositeOperation='source-atop';
    // Adjacent words share a single repair. Otherwise the second
    // interpolation can sample lettering removed by the first.
    const lifts=children.map(c=>c.lift);
    const x=Math.min(...lifts.map(k=>k.x)),y=Math.min(...lifts.map(k=>k.y));
    const w=Math.max(...lifts.map(k=>k.x+k.w))-x,h=Math.max(...lifts.map(k=>k.y+k.h))-y;
    if(lifts.length>1&&w*h*s*s<=4000000){
      const mask=new Uint8Array(w*h*s*s);
      for(const k of lifts){
        const bits=atob(k.photoMask),width=k.w*s;
        for(let i=0;i<width*k.h*s;i++)if(bits.charCodeAt(i>>3)&(1<<(i&7)))
          mask[((k.y-y)*s+Math.floor(i/width))*w*s+(k.x-x)*s+i%width]=1;
      }
      ctx.drawImage(patch(source,{x,y,w,h,kind:'text',photoMask:encode(mask)},s),(x-a.x)*s,(y-a.y)*s);
    }else for(const k of lifts)ctx.drawImage(patch(source,k,s),(k.x-a.x)*s,(k.y-a.y)*s);
  }
  // A detached preview needs the latest lettering in place of
  // the original capture. Never repaint a neighboring control.
  function copyLabels(ctx,source,a,s){
    const children=labelMembers(a);
    if(!children?.length)return false;
    ctx.save();repairLetters(ctx,source,a,s,children);
    ctx.scale(s,s);ctx.translate(-a.x,-a.y);
    for(const child of children)draw(ctx,projected(child));
    ctx.restore();return true;
  }
  // Detached duplicates keep the repaired backing and the edited
  // lettering as separate artwork. Neither can patch the source again.
  function copies(list){
    const b=current(),out=[],seen=new Set();
    function add(item){
      if(seen.has(item.id))return;
      seen.add(item.id);
      const clean=prepared(b,item);
      const copy={...clone(item),id:uid(),name:item.name+' copy',role:undefined,
        lift:undefined,cardOrigin:undefined,number:undefined,autoName:undefined};
      // A separate copy can refer to the lettering sample, but only the
      // first layer owns the original background repair.
      if(item.kind==='text'&&item.fitType&&item.lift&&!item.styleSource){
        const {x,y,w,h}=item.lift;
        copy.styleSource={x,y,w,h};
      }
      if(clean)copy.src=clean.toDataURL();
      out.push(copy);
      if(clean)for(const child of b.items)if(child.lift?.parentId===item.id&&!child.hidden)add(child);
    }
    for(const item of list)add(item);
    return out;
  }
  // Two adjacent words can share OCR padding. Compare their original ink
  // plus the one-pixel repair fringe on each side before allowing a second lift.
  // Keep controls, corrected crops and ambiguous large masks on the guarded path.
  function overlaps(a,lift){
    // Both text cuts can own pixels outside their OCR bounds. Check the
    // actual source crops before deciding whether to compare their masks.
    if(lift.photoMask&&lift.kind==='text'&&a.kind==='text'&&
       (a.photo==='word'||a.photo==='line')&&current().capture){
      const f=dimensions(a,current());
      if(f)return lift.x<f.x+f.width&&lift.y<f.y+f.height&&lift.x+lift.w>f.x&&lift.y+lift.h>f.y;
    }
    return lift.x<a.x+a.w&&lift.y<a.y+a.h&&lift.x+lift.w>a.x&&lift.y+lift.h>a.y;
  }
  function separateText(a,lift,memo){
    const b=current();
    if(lift.kind!=='text'||lift.parentId||lift.overlay||lift.repair||lift.source!==b.items[0].id||
       a.correction||a.manual||a.originalMark||!active()||!guesses.has(a))return false;
    const frame=dimensions(a,b);
    if(!frame||frame.n>120000)return false;
    const source=picture(b.items[0].src);
    if(!source?.naturalWidth)return false;
    const {x,y,w,h,s}=frame;
    // A fitted word can own marks outside the original OCR strip. Use the
    // same pixels as cut(), including the detached parts of the glyphs.
    const fitted=groupMasks.get(a);
    let mask=fitted?.mask;
    if(fitted&&(fitted.w!==frame.width||fitted.h!==frame.height||mask.length!==frame.n))return false;
    const ok=apart(lift,x,y,w,h,s,(i,j)=>{
      if(!mask)mask=wordPixels(a,frame,pixels(source,x*s,y*s,w,h).image.data)?.mask;
      return mask?.length!==frame.n||mask[j*w+i];
    });
    memo.set(a,ok);
    return ok;
  }
  // Use the same repair margin for simultaneous moves as for a later pick.
  // Coordinates in this loop are physical pixels, including on Retina.
  function apart(lift,x,y,w,h,s,ink){
    const dx=(lift.x-x)*s,dy=(lift.y-y)*s;
    // The prior repair can reach a pixel into this crop even when
    // its nearest ink center is one pixel outside the crop.
    const left=Math.max(-1,dx),right=Math.min(w+1,dx+lift.w*s);
    const top=Math.max(-1,dy),bottom=Math.min(h+1,dy+lift.h*s);
    for(let v=top;v<bottom;v++)for(let u=left;u<right;u++){
      if(!occupied(lift,(u-dx+.5)/(lift.w*s),(v-dy+.5)/(lift.h*s),s))continue;
      // Each repair stops at its own crop. Clip the search in both
      // directions so reversing the order of the words is immaterial.
      for(let j=Math.max(0,v-2,dy-1);j<=Math.min(v+2,h-1,dy+lift.h*s);j++)
        for(let i=Math.max(0,u-2,dx-1);i<=Math.min(u+2,w-1,dx+lift.w*s);i++)
          if(ink(i,j))return false;
    }
    return true;
  }
  function sharedText(a,b,s){
    if(a.source!==b.source||a.parentId!==b.parentId||!overlaps(a,b))return false;
    const w=a.w*s,h=a.h*s;
    return !apart(b,a.x,a.y,w,h,s,(i,j)=>occupied(a,(i+.5)/w,(j+.5)/h,s));
  }
  function disjoint(a,lift){
    // A printed mark can touch a label's transparent crop padding. Only
    // compare real source pixels, while keeping whole subjects exclusive.
    if(!lift.photoMask||lift.cover)return false;
    // Saving an inline replacement rechecks the completed cut. At this
    // point the OCR object is gone and both source masks are available.
    if(a.photoMask&&a.kind==='text'&&lift.kind==='text'){
      const b=current();
      return !!b.capture&&a.source===b.items[0].id&&lift.source===a.source&&
        !a.parentId&&!lift.parentId&&!a.cover&&!a.repair&&!lift.repair&&!a.overlay&&!lift.overlay&&
        !sharedText(a,lift,b.capture.scale);
    }
    const text=a.kind==='text'&&(a.photo==='word'||a.photo==='line');
    if(text){
      if(lift.kind!=='text')return false;
    }else if(a.photo==='detail'){
      if(lift.kind!=='text'&&!lift.detail)return false;
    }else if(a.photo!=='subject'||lift.kind!=='image')return false;
    let memo=separate.get(lift);
    if(!memo){memo=new WeakMap();separate.set(lift,memo)}
    if(memo.has(a))return memo.get(a);
    if(text)return separateText(a,lift,memo);
    const region=shapeTests.has(a)?{test:shapeTests.get(a)}:subjects.find(o=>o.subject===a);
    if(!region)return false;
    const s=current().capture.scale;
    const right=Math.min(a.x+a.w,lift.x+lift.w),bottom=Math.min(a.y+a.h,lift.y+lift.h);
    for(let y=Math.max(a.y,lift.y)+.5/s;y<bottom;y+=1/s)
      for(let x=Math.max(a.x,lift.x)+.5/s;x<right;x+=1/s){
        if(region.test(x,y)&&occupied(lift,(x-lift.x)/lift.w,(y-lift.y)/lift.h,s)){
          memo.set(a,false);return false;
        }
      }
    memo.set(a,true);return true;
  }
  // For a lifted subject the detector still describes the original image.
  // Resolve a pointer back into that image, then project only the chosen cut.
  function printAt(parent,p,groupEdit=false){
    const a=parent.lift;
    const group=groupEdit&&a?.kind==='group'&&a.method==='suggested'&&!parent.design;
    if(!active()||parent.lock||parent.hidden||!group&&(!a?.photoMask||a.kind!=='image'||a.detail||a.cover))return [];
    const to=projected(parent),q=KD.pivot(to),v=KD.rotate(p.x-q.x,p.y-q.y,-to.r);
    const src={x:a.x+(to.px+v.x/to.w)*a.w,y:a.y+(to.py+v.y/to.h)*a.h};
    const projectMark=mark=>{
      const frame=KD.followFrame({...mark,px:.5,py:.5,r:0},{...a,px:to.px,py:to.py,r:0},to);
      frame.originalMark=mark;frame.hostId=parent.id;
      if(mark.line)frame.line=projectMark(mark.line);
      return Picker.conflict(frame)?undefined:frame;
    };
    const found=[];
    for(const word of words){
      if(contains(word,src))found.push(projectMark(word));
      if(group)continue;
      if(word.line&&contains(word.line,src)){
        if(!found.some(f=>f?.originalMark===word.line))found.push(projectMark(word.line));
      }
    }
    if(group)return found.filter(Boolean);
    for(const region of subjects)if(contains(region.subject,src)&&region.test(src.x,src.y)){
      const m=interior(region).find(d=>contains(d,src)&&shapeTests.get(d)(src.x,src.y));
      if(m)found.push(projectMark(m));
    }
    return found.filter(Boolean).sort((u,v)=>u.w*u.h-v.w*v.h);
  }
  // Find a closed capsule around a recognized line. A rendered mockup
  // rarely has two adjacent pixels with exactly the same RGB value.
  function capsules(b){
    const img=picture(b.items[0].src),s=b.capture.scale,out=[];
    if(!img.naturalWidth)return out;
    let budget=6000000;
    for(const row of new Set(words.map(v=>v.line||v))){
      const {x,y,w,h}=row;
      if(h<9||h>110||w<2*h||w>20*h||x<h*.45||y<h*.45)continue;
      const l=Math.max(0,x-2*h),t=Math.max(0,y-2*h);
      const width=Math.min(b.capture.width,x+w+2*h)-l,height=Math.min(b.capture.height,y+3*h)-t;
      const count=width*height*s*s;
      if(count>900000||count>budget)continue;
      budget-=count;
      const d=pixels(img,l*s,t*s,width*s,height*s).image.data;
      const offset=(u,v)=>4*((Math.floor(v)-t)*s*width*s+(Math.floor(u)-l)*s);
      const shade=offset(x+w/2,y-h*.21);
      const diff=(u,v)=>{
        const i=offset(u,v);
        return Math.max(...[0,1,2].map(k=>Math.abs(d[i+k]-d[shade+k])));
      };
      const cx=x+w/2,cy=y+h/2;
      if([.15,.35,.5,.65,.85].some(f=>diff(x+w*f,y+h*1.18)>21||diff(x+w*f,y-h*.21)>21))continue;
      const edge=(start,step,test)=>{
        let v=Math.floor(start);
        for(let i=0;i<h*1.7;i++,v+=step)if(test(v)>62)return v;
      };
      const left=edge(x-h*.24,-1,u=>diff(u,cy)),right=edge(x+w+h*.24,1,u=>diff(u,cy));
      const top=edge(y-h*.21,-1,v=>diff(cx,v)),bottom=edge(y+h*1.18,1,v=>diff(cx,v));
      const W=right-left+1,H=bottom-top+1;
      if(!Number.isFinite(W+H)||H<1.4*h||H>3.65*h||W<1.8*H||W>14*H||
         left<l+3||top<t+3||right>=l+width-3||bottom>=t+height-3)continue;
      // Confirm the fill and the exterior at both curved ends and all
      // along each straight section. Reject stripes, boxes and open paths.
      const r=H/2,m=(top+bottom)/2;
      let good=true;
      for(const side of [-1,1]){
        for(let j=0;j<=12;j++){
          const u=left+r+(W-2*r)*j/12;
          if(diff(u,m+side*(r-4))>37||diff(u,m+side*(r+2))<60)good=false;
        }
        for(let j=-3;j<=3;j++){
          const a=j*Math.PI/10,c=side<0?left+r:right-r;
          const sample=k=>diff(c+side*k*Math.cos(a),m+k*Math.sin(a));
          if(sample(r-5)>42||sample(r+2)<60)good=false;
        }
      }
      if(!good)continue;
      const pill={x:left,y:top,w:W,h:H,kind:'button',name:'Button',pill:true,rounded:true,
        label:{x,y,w,h}};
      const label=guesses.get(row);
      if(label)guesses.set(pill,label.replace(/\s*[→➜➝⟶➔]\s*$/u,''));
      out.push(pill);
    }
    return out;
  }
  function controls(){return active()?pills:[]}
  function frameAt(p,regions){
    if(!active()||!words.length||words.length>1800)return;
    const {width,height}=current().capture;
    const w=Math.min(width,480),h=Math.min(height,106);
    if(w<48||h<24||p.x<0||p.y<0||p.x>=width||p.y>=height)return;
    const x=clamp(Math.round(p.x/96)*96-(w>>1),0,width-w);
    const y=clamp(Math.round(p.y/32)*32-(h>>1),0,height-h),key=x+'/'+y;
    if(!frames.has(key)){
      const labels=words.filter(o=>o.w>=5&&o.w<370&&o.h>=6&&o.h<=44&&
        o.x+o.w>=x&&o.x<x+w&&o.y+o.h>=y&&o.y<y+h);
      if(frames.size>=24)frames.delete(frames.keys().next().value);
      frames.set(key,labels.length&&labels.length<=96?AnteFaces.local(sample({x,y,w,h}),labels):[]);
    }
    // A lone soft frame needs agreement from the separate region detector.
    return frames.get(key).find(o=>contains(o,p)&&!Picker.conflict(o)&&(o.closed||
      regions.some(a=>(a.kind==='image'||a.kind==='button')&&
        Math.abs(a.x-o.x)<=4&&Math.abs(a.y-o.y)<=4&&
        Math.abs(a.x+a.w-o.x-o.w)<=4&&Math.abs(a.y+a.h-o.y-o.h)<=4)));
  }
  function subjectAt(p){
    if(!active())return;
    return subjects.find(o=>contains(o.subject,p)&&o.test(p.x,p.y)&&!Picker.conflict(o.subject))?.subject;
  }
  function wordAt(p){
    if(!active())return;
    return words.find(a=>contains(a,p)&&!Picker.conflict(a));
  }
  function lineAt(p){
    if(!active())return;
    return words.find(a=>a.line&&contains(a.line,p)&&!Picker.conflict(a.line))?.line;
  }
  // Inspect the interior lazily. Large, compact islands must have a visible
  // edge all around them, clear of the silhouette and known lettering.
  const marks=new WeakMap(),shapeTests=new WeakMap(),previews=new WeakMap();
  function interior(region){
    const a=region.subject;
    if(marks.has(a))return marks.get(a);
    const results=[],b=current(),s=b.capture.scale,w=a.w*s,h=a.h*s,n=w*h;
    const img=picture(b.items[0].src);
    if(!img.naturalWidth)return results;
    marks.set(a,results);
    if(Math.min(w,h)<64||n>2000000)return results;
    const data=pixels(img,a.x*s,a.y*s,w,h).image.data;
    const used=new Uint8Array(n),queue=new Int32Array(n);
    const edge=Math.max(3,Math.round(Math.min(w,h)*.035));
    for(const word of new Set(words.map(v=>v.line||v))){
      const x=Math.max(0,(word.x-a.x-2)*s),y=Math.max(0,(word.y-a.y-2)*s);
      const r=Math.min(w,(word.x+word.w-a.x+2)*s),d=Math.min(h,(word.y+word.h-a.y+2)*s);
      if(r>x)for(let v=y;v<d;v++)used.fill(2,v*w+x,v*w+r);
    }
    const diff=(i,j)=>Math.max(Math.abs(data[4*i]-data[4*j]),
      Math.abs(data[4*i+1]-data[4*j+1]),Math.abs(data[4*i+2]-data[4*j+2]));
    let seed,end;
    function take(i){
      if(!used[i]&&diff(i,seed)<=24){used[i]=1;queue[end++]=i}
    }
    for(seed=0;seed<n&&results.length<36;seed++){
      if(used[seed])continue;
      end=0;take(seed);
      let l=w,r=0,t=h,d=0;
      for(let j=0;j<end;j++){
        const i=queue[j],x=i%w,y=Math.floor(i/w);
        l=Math.min(x,l);r=Math.max(x,r);t=Math.min(y,t);d=Math.max(y,d);
        if(x)take(i-1);if(x+1<w)take(i+1);if(y)take(i-w);if(y+1<h)take(i+w);
      }
      const width=r-l+1,height=d-t+1;
      if(end<Math.max(96,.0012*n)||end>.15*n||Math.min(width,height)<10||
        Math.min(l,t,w-r,h-d)<edge||end<width*height*.25)continue;
      let border=0,strong=0,textEdge=0,clipped=false;
      const inside=(x,y)=>region.test(a.x+(x+.5)/s,a.y+(y+.5)/s);
      for(let j=0;j<end&&!clipped;j++){
        const i=queue[j],x=i%w,y=Math.floor(i/w);
        if(!inside(x,y)){clipped=true;break}
        for(const k of [i-1,i+1,i-w,i+w]){
          if(used[k]===2){textEdge++;continue}
          if(diff(k,seed)<=24)continue;
          border++;
          if(diff(k,seed)>45)strong++;
          if(!inside(x-2,y)||!inside(x+2,y)||!inside(x,y-2)||!inside(x,y+2))clipped=true;
        }
      }
      if(clipped||!border||textEdge>border*.03||strong<border*.34)continue;
      const mask=new Uint8Array(width*height);
      for(let j=0;j<end;j++){
        const i=queue[j];mask[(Math.floor(i/w)-t)*width+i%w-l]=1;
      }
      const obj={x:a.x+Math.floor(l/s),y:a.y+Math.floor(t/s),
        w:Math.ceil((r+1)/s)-Math.floor(l/s),h:Math.ceil((d+1)/s)-Math.floor(t/s),
        name:'Printed detail',kind:'image',photo:'detail'};
      shapeTests.set(obj,(u,v)=>{
        const x=Math.floor((u-a.x)*s)-l,y=Math.floor((v-a.y)*s)-t;
        return x>=0&&x<width&&y>=0&&y<height&&!!mask[y*width+x];
      });
      results.push(obj);
    }
    return results;
  }
  function detailAt(p){
    if(!active())return;
    for(const region of subjects){
      if(!contains(region.subject,p)||!region.test(p.x,p.y))continue;
      const hit=interior(region).find(a=>contains(a,p)&&shapeTests.get(a)(p.x,p.y)&&!Picker.conflict(a));
      if(hit)return hit;
    }
  }
  function corrected(a,k,correction){
    const result={...a,correction},mask={...k,photoMask:correction},s=current().capture.scale;
    const base=a.originalMark?{...a.originalMark}:result;
    if(a.originalMark)result.originalMark=base;
    const test=(x,y)=>occupied(mask,(x-mask.x)/mask.w,(y-mask.y)/mask.h,s);
    shapeTests.set(base,test);
    if(a.photo==='subject'){
      // Keep the refined mask available to overlap and containment checks.
      shapeTests.set(result,test);
    }
    if(guesses.has(a.originalMark||a))guesses.set(base,guesses.get(a.originalMark||a));
    return result;
  }
  function shape(a){
    return shapeTests.get(a)||subjects.find(region=>region.subject===a)?.test;
  }
  function highlight(c,a){
    if(a.originalMark){
      const base=a.originalMark;
      c.save();c.translate(a.x+a.w/2,a.y+a.h/2);c.rotate(a.r*Math.PI/180);
      c.scale(a.w/base.w,a.h/base.h);c.translate(-base.x-base.w/2,-base.y-base.h/2);
      highlight(c,base);c.restore();return;
    }
    const test=shape(a);
    if(!test){c.fillRect(a.x,a.y,a.w,a.h);return}
    let preview=previews.get(a);
    if(!preview){
      preview=document.createElement('canvas');
      const scale=Math.min(1,768/Math.max(a.w,a.h));
      const w=preview.width=Math.ceil(a.w*scale),h=preview.height=Math.ceil(a.h*scale);
      const ctx=preview.getContext('2d'),pixels=ctx.createImageData(w,h);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(test(a.x+(x+.5)*a.w/w,a.y+(y+.5)*a.h/h)){
        const i=(y*w+x)*4;
        pixels.data[i]=120;pixels.data[i+1]=132;pixels.data[i+2]=255;pixels.data[i+3]=86;
      }
      ctx.putImageData(pixels,0,0);previews.set(a,preview);
    }
    c.drawImage(preview,a.x,a.y,a.w,a.h);
  }
  function at(p){return wordAt(p)||lineAt(p)||detailAt(p)||subjectAt(p)}
  function candidates(){
    return active()?[...words,...subjects.flatMap(v=>marks.get(v.subject)||[]),...subjects.map(v=>v.subject)]:[];
  }
  // A coarse image box around already recognized subjects includes blank
  // corners. Do not turn a click on those transparent corners into a lift.
  function broad(a){
    if(!active()||a?.kind!=='image'||a.photo||a.manual||a.surface)return false;
    return subjects.some(({subject:o})=>a.w>=o.w*.83&&a.h>=o.h*.83&&
      contains(a,{x:o.x+o.w/2,y:o.y+o.h/2}));
  }
  // A click can use OCR's generous hit area. Starting a new marquee on
  // the blank edge of that box must not cut and drag the word instead.
  // Read once, after the movement threshold, never on pointer hover.
  function blankEdge(a,p,backdrop=false){
    const b=current(),cap=b.capture;
    if(!cap||!backdrop&&a.kind!=='text'||a.background||a.faint)return false;
    const edge=Math.min(p.x-a.x,a.x+a.w-p.x,p.y-a.y,a.y+a.h-p.y);
    if(!backdrop&&edge>Math.min(5,a.h*.22)&&a.photo!=='line')return false;
    const source=picture(b.items[0].src),s=cap.scale,r=Math.max(1,Math.round(2*s));
    if(!source?.naturalWidth)return false;
    const width=r*2+1;
    let x=Math.floor(p.x*s)-r,y=Math.floor(p.y*s)-r;
    if(backdrop&&p.x>=0&&p.x<cap.width&&p.y>=0&&p.y<cap.height){
      x=clamp(x,0,source.naturalWidth-width);
      y=clamp(y,0,source.naturalHeight-width);
    }
    if(x<0||y<0||x+width>source.naturalWidth||y+width>source.naturalHeight)return false;
    const d=pixels(source,x,y,width,width).image.data;
    for(let i=4;i<d.length;i+=4){
      if(Math.max(Math.abs(d[i]-d[0]),Math.abs(d[i+1]-d[1]),Math.abs(d[i+2]-d[2]),
        Math.abs(d[i+3]-d[3]))>=4)return false;
    }
    return true;
  }
  function miss(p){
    if(!active())return;
    if(waiting){queued=p;toast('Finding words and objects…')}
    else toast('Choose Pixels and drag around the detail.');
  }
  // Decide which of two local colours belongs to the lettering by sampling
  // the frame around it. Avoid assuming near-white ink or a uniform background.
  function lettering(data,w,h,margin){
    const n=w*h;
    let lo=0,hi=0,span=0;
    for(let channel=0;channel<3;channel++){
      let a=channel,b=channel;
      for(let i=channel;i<data.length;i+=4){if(data[i]<data[a])a=i;if(data[i]>data[b])b=i}
      if(data[b]-data[a]>span){lo=a-channel;hi=b-channel;span=data[b]-data[a]}
    }
    if(span<3)return;
    let c=[Array.from(data.slice(lo,lo+3)),Array.from(data.slice(hi,hi+3))];
    const mask=new Uint8Array(n);
    // A flat-margin word crop often contains thousands of identical
    // pixels. Count that one exact color together in the two-means fit.
    // RGB channel sums are integers, so this preserves the fitted means.
    let sparse,counted=0;
    if(n>=512&&n<=20000&&data.byteOffset%4===0&&data.byteLength===n*4){
      const pixels=new Uint32Array(data.buffer,data.byteOffset,n);
      const first=pixels[0],limit=n>>1;
      sparse=new Uint16Array(limit);
      for(let i=1;i<n;i++)if(pixels[i]!==first){
        if(counted===limit){sparse=null;break}
        sparse[counted++]=i;
      }
    }
    let mid,axis;
    for(let pass=0;pass<6;pass++){
      const sums=[[0,0,0],[0,0,0]],counts=[0,0];
      axis=c[1].map((v,k)=>v-c[0][k]);mid=axis.reduce((s,v,k)=>s+v*(c[1][k]+c[0][k])*.5,0);
      if(sparse){
        const base=+(data[0]*axis[0]+data[1]*axis[1]+data[2]*axis[2]>mid);
        mask.fill(base);
        counts[base]=n-counted;
        for(let k=0;k<3;k++)sums[base][k]=data[k]*counts[base];
      }
      const length=sparse?counted:n;
      for(let t=0;t<length;t++){
        const i=sparse?sparse[t]:t,j=i*4;
        const side=+(data[j]*axis[0]+data[j+1]*axis[1]+data[j+2]*axis[2]>mid);
        mask[i]=side;counts[side]++;
        const s=sums[side];s[0]+=data[j];s[1]+=data[j+1];s[2]+=data[j+2];
      }
      if(Math.min(...counts)<6)return;
      const next=sums.map((v,k)=>v.map(z=>z/counts[k]));
      // Further passes on an identical pair of means produce the
      // same mask. Keep the original upper limit on complex imagery.
      if(next.every((v,k)=>v.every((z,j)=>z===c[k][j])))break;
      c=next;
    }
    let edge=0;
    for(let x=0;x<w;x++)edge+=mask[x]+mask[n-w+x];
    for(let y=0;y<h;y++)edge+=mask[y*w]+mask[(y+1)*w-1];
    const bg=+(edge>w+h),ink=1-bg;
    if(Math.hypot(...axis)<3)return;
    // Discard neighboring glyphs that only graze the padded scan.
    const queue=new Int32Array(n),kept=new Uint8Array(n);
    let count=0;
    for(let i=0;i<n;i++){
      if(mask[i]!==ink)continue;
      let end=0,start=0,inner=false;
      const add=j=>{if(mask[j]===ink){queue[end++]=j;mask[j]=bg}};
      add(i);
      while(start<end){
        const j=queue[start++],x=j%w,y=Math.floor(j/w);
        if(y>=h*.17&&y<h*.83&&x>=margin&&x<w-margin)inner=true;
        if(x)add(j-1);if(x+1<w)add(j+1);if(y)add(j-w);if(y+1<h)add(j+w);
      }
      if(inner&&end>=Math.max(2,n*.00009)){
        for(let k=0;k<end;k++)kept[queue[k]]=1;
        count+=end;
      }
    }
    if(count<6||count>n*.8)return;
    return {mask:kept,color:c[ink]};
  }
  const rgb=a=>'#'+a.map(c=>Math.round(c).toString(16).padStart(2,'0')).join('');
  function pixels(img,x,y,w,h){
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,x,y,w,h,0,0,w,h);
    return {canvas,ctx,image:ctx.getImageData(0,0,w,h)};
  }
  function encode(mask){
    const bytes=new Uint8Array(Math.ceil(mask.length/8));
    for(let i=0;i<mask.length;i++)if(mask[i])bytes[i>>3]|=1<<(i&7);
    let s='';
    for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(s);
  }
  // Only an original, uncorrected OCR word can seed a group measurement.
  // Metadata is temporary. A real edit uses the existing text mask format.
  function groupWord(a,overflow=false,complete=false){
    if(!active()||a.photo!=='word'||a.line||a.manual||a.correction||a.faint||
       a.flat||a.originalMark||a.parentButton||!words.includes(a))return;
    const cache=complete?completeWords:overflow?overflowWords:fittedWords;
    if(cache.has(a))return cache.get(a);
    const b=current(),cap=b.capture,s=cap.scale;
    const text=guess(a),guard=overflow&&a.y>=9&&a.y+a.h+9<=cap.height&&/^[a-z]{3,30}$/.test(text);
    if(complete&&!guard)return;
    const pad=overflow?guard?9:7:3,x=a.x-3,y=a.y-pad,w=a.w+6,h=a.h+2*pad;
    if(x<0||y<0||x+w>cap.width||y+h>cap.height||w*h*s*s>74000||
       ![x,y,w,h].every(Number.isInteger))return;
    const img=picture(b.items[0].src);if(!img.naturalWidth)return;
    const d=pixels(img,x*s,y*s,w*s,h*s).image.data;
    const fit=AnteMatte.isolatedWord(d,w*s,h*s,s,overflow,text,guard,complete);
    let result;
    if(fit){
      result={x:x+fit.x,y:y+fit.y,w:fit.w,h:fit.h,photo:'word',kind:'text',
        name:'Word',unit:'navigation',rowLabel:a};
      guesses.set(result,guess(a));groupMasks.set(result,fit);
      if(guard&&AnteMatte.captionMargin(d,w*s,s,fit)){
        result={...result,roughStrip:result};
        guesses.set(result,guess(a));groupMasks.set(result,fit);
      }
    }
    cache.set(a,result);
    return result;
  }
  function dimensions(a,b){
    const detail=a.photo==='detail',isObject=detail||a.photo==='subject',s=b.capture.scale;
    const pad=detail?3:isObject?Math.max(6,Math.ceil(a.w*.025)):groupMasks.has(a)?0:Math.ceil(a.h*.13);
    const x=Math.max(a.leftLimit||0,a.x-pad),y=Math.max(0,a.y-pad);
    const width=Math.min(a.rightLimit||b.capture.width,a.x+a.w+pad)-x;
    const height=Math.min(b.capture.height,a.y+a.h+pad)-y;
    const w=width*s,h=height*s,n=w*h;
    if(w<3||h<3||n>4000000)return;
    return {detail,isObject,s,pad,x,y,width,height,w,h,n};
  }
  function hasScene(a,b){
    if(a.photo!=='subject'||a.flat||a.originalMark||!b.capture)return false;
    const frame=dimensions(a,b);
    return !!frame&&Scene.eligible(frame.w,frame.h,frame.s,b.capture.pixelWidth,b.capture.pixelHeight);
  }
  function cropPixels(a,b){
    const f=dimensions(a,b);
    return f&&Number.isSafeInteger(f.n)&&f.n>=1?f.n:Infinity;
  }
  // On a dense text capture the next pointer event may be a coalesced
  // release. Prime only small, original words while recognition runs.
  // No selection, history entry, global image or visible edit is made.
  function warmRows(b,img){
    if(words.length<96||words.length>1200||!img?.naturalWidth||
       b.capture.scale!==2||b.items.length!==1||!words.some(a=>a.line))return;
    const revision=generation,source=b.items[0].src,cap=b.capture;
    let cursor=0,cost=0;
    function slice(){
      if(revision!==generation||current()!==b||b.capture!==cap||b.items.length!==1||
        b.items[0].src!==source||document.hidden||!active()||!Select.enabled()||InPlace.busy())return;
      const until=performance.now()+3;
      do{
        const a=words[cursor++];
        if(!a.line||a.photo!=='word'||a.correction||a.flat||a.manual||wordRasters.has(a))continue;
        const pixels=cropPixels(a,b);
        if(pixels>12000)continue;
        if(cost+pixels>1600000)return;
        cost+=pixels;
        try{cut(a,b,img)}catch{return}
      }while(cursor<words.length&&performance.now()<until);
      if(cursor<words.length)rasterTimer=setTimeout(slice,1);
    }
    rasterTimer=setTimeout(slice,0);
  }
  function silhouette(a,{x,y,w,n,s}){
    const test=shape(a);
    if(!test)return;
    const mask=new Uint8Array(n);
    for(let i=0;i<n;i++)mask[i]=+test(x+(i%w+.5)/s,y+(Math.floor(i/w)+.5)/s);
    return mask;
  }
  function objectLayer(b,a,{x,y,width,height,detail},bits,src,color,scene,edges,correction){
    return object('image',a.name,x,y,width,height,{src,fill:rgb(color),stretch:true,
      lift:{source:b.items[0].id,method:'suggested',kind:a.kind,x,y,w:width,h:height,fill:'#808080',
        estimated:true,repair:false,photoMask:bits,...(scene?{scene}:{}),...(edges?{wordFringe:true}:{}),...(a.flat&&!correction?{flat:a.flat}:{}),...(detail?{detail:true}:{})}});
  }
  // One recognition revision owns the prepared pixels. Never substitute
  // them for a corrected silhouette, a new source or a different selection.
  let preflight;
  function discard(){
    clearTimeout(preflight?.timer);preflight?.cancel?.();preflight=null;
  }
  function warm(b,img){
    if(typeof OffscreenCanvas==='undefined'||typeof Worker==='undefined'||
      !img?.naturalWidth||img.naturalWidth*img.naturalHeight>6000000)return;
    const a=subjects.map(v=>v.subject).filter(v=>v.photo==='subject'&&!v.flat&&!v.correction&&
      v.w>=160&&v.h>=58&&v.w*v.h>=47000).sort((x,y)=>y.w*y.h-x.w*x.h)[0];
    if(!a)return;
    const frame=dimensions(a,b);
    if(!frame||frame.n>2600000||!hasScene(a,b))return;
    const {x,y,width:w,height:h,s}=frame,job=preflight={a,img,frame};
    const valid=()=>preflight===job&&current().capture?.ref===ref&&!a.correction;
    job.timer=setTimeout(()=>{
      if(!valid()||!active()||drag||InPlace.busy())return;
      try{
        const mask=silhouette(a,frame);
        if(!mask)return;
        const bits=encode(mask);
        job.cancel=Scene.prepareLayer(img,a,{x,y,w,h,photoMask:bits},s,words,({src,scene,layer})=>{
          if(!valid())return;
          const bitmap=new Image();bitmap.src=src;
          bitmap.decode().then(()=>{
            if(valid()&&bitmap.naturalWidth===frame.w&&bitmap.naturalHeight===frame.h)
              job.ready={bits,src,bitmap,scene,layer};
          }).catch(()=>{});
        });
      }catch{/* A synchronous lift is always available. */}
    },48);
  }
  function wordPixels(a,{x,y,w,h,n,s,pad},d){
    // Separated poster words supply an observed ink core. A two-color
    // split on the photograph can instead select the sky or a face.
    const clue=headlineInk.get(a);
    const out=clue==null?lettering(d,w,h,Math.min(w*.11,Math.max(2,pad*s))):
      AnteWordGap.pigment(w,h,d,clue,(a.x-x)*s,(a.y-y)*s,a.w*s,a.h*s);
    if(!out)return;
    const {mask}=out;
    // A contrasting sky at the edge of a label is not part of the lettering.
    const support=clue==null&&subjects.find(o=>o.test(a.x+a.w/2,a.y+a.h/2)&&o.subject.w>=a.w*.95&&o.subject.h>a.h*1.4);
    if(support){
      for(let i=0;i<n;i++)if(mask[i]){
        const xx=x+(i%w+.5)/s,yy=y+(Math.floor(i/w)+.5)/s;
        if(!support.test(xx,yy)||!support.test(xx-2,yy)||!support.test(xx+2,yy))mask[i]=0;
      }
    }
    if(!mask.some(Boolean))return;
    return out;
  }
  // Canvas compositing rounds 8-bit alpha differently across engines.
  // Measure 256 levels once for the current solid field, without retaining
  // a reference to the capture or to the editor history.
  let paperRamp;
  function remaining(bg){
    const color=rgb(bg);
    if(paperRamp?.color===color)return paperRamp.data;
    const canvas=document.createElement('canvas');
    canvas.width=256;canvas.height=2;
    const c=canvas.getContext('2d',{willReadFrequently:true});
    const levels=c.createImageData(256,1);
    for(let i=0;i<256;i++)levels.data[i*4+3]=i;
    c.putImageData(levels,0,0);
    c.fillStyle=color;c.fillRect(0,1,256,1);
    c.drawImage(canvas,0,0,256,1,0,1,256,1);
    paperRamp={color,data:c.getImageData(0,1,256,1).data};
    return paperRamp.data;
  }
  // A compact filled control can be detected without a photo mask.
  // Require a clear perimeter outside its actual bounds before removing
  // the old paper from antialiased pixels inside the original rectangle.
  function flatIcon(img,a,s){
    if(Math.min(a.w,a.h)<10||Math.max(a.w,a.h)>56||
       ![a.x,a.y,a.w,a.h].every(Number.isInteger))return;
    const pad=2*s,x=a.x*s-pad,y=a.y*s-pad,w=a.w*s+2*pad,h=a.h*s+2*pad;
    if(x<0||y<0||x+w>img.naturalWidth||y+h>img.naturalHeight)return;
    const {canvas,ctx,image}=pixels(img,x,y,w,h),d=image.data;
    const mark=AnteForeground.smallMark(d,w,h,s,new Uint8Array(w*h).fill(1));
    if(!mark)return;
    AnteForeground.unmix(d,mark,remaining(mark.bg));
    for(let i=0;i<mark.mask.length;i++)if(!mark.mask[i])d[4*i+3]=0;
    canvas.width=w-pad*2;canvas.height=h-pad*2;
    ctx.putImageData(image,-pad,-pad);
    return canvas.toDataURL();
  }
  function cut(a,b,img,correction=a.correction){
    if(a.originalMark){
      const parent=b.items.find(o=>o.id===a.hostId&&!o.hidden&&!o.lock);
      if(!parent||Picker.conflict(a))return;
      const child=cut(a.originalMark,b,img,a.correction);
      if(!child||!KD.onSubject(parent.lift,child.lift,b.capture.scale))return;
      child.lift.parentId=parent.id;
      return KD.followFrame(child,{...parent.lift,px:parent.px,py:parent.py,r:0},parent);
    }
    const frame=dimensions(a,b);
    if(!frame)return;
    const {detail,isObject,s,pad,x,y,width,height,w,h,n}=frame;
    const reusable=words.length>=64&&a.photo==='word'&&a.kind==='text'&&a.line&&!a.unit&&
      !correction&&!a.manual&&!a.flat&&!a.parentButton&&n<=20000&&active()&&
      b.capture.ref===ref&&words.includes(a);
    const raster=reusable&&wordRasters.get(a);
    if(raster&&raster.img===img&&raster.source===b.items[0].src&&raster.s===s&&
       raster.x===x&&raster.y===y&&raster.w===width&&raster.h===height&&
       raster.left===a.x&&raster.top===a.y&&raster.width===a.w&&raster.height===a.h){
      const o=objectLayer(b,a,frame,raster.bits,raster.src,raster.color,null,true);
      if(raster.paper)o.lift.wordPaper=true;
      patches.set(o.lift,raster);
      return o;
    }
    const job=preflight;
    if(job?.a===a&&img===job.img&&isObject&&!detail&&!a.flat&&!correction&&
      job.frame.s===s&&job.frame.x===x&&job.frame.y===y&&job.frame.w===w&&job.frame.h===h){
      if(job.ready){
        const {bits,src,bitmap,scene,layer}=job.ready;
        const o=objectLayer(b,a,frame,bits,src,[0,0,0],clone(scene));
        Scene.assets(img,o.lift,s,layer);
        if(!images.has(src))images.set(src,bitmap);
        return o;
      }
      discard();
    }
    let {canvas,ctx,image}=pixels(img,x*s,y*s,w,h),d=image.data;
    let trimmed=false;
    if(!isObject&&!correction&&!a.flat&&a.kind==='text'&&!groupMasks.has(a)){
      const trim=AnteRows.trimHairline(d,w,h,s,pad,(a.y-y)*s,(a.y+a.h-y)*s);
      if(trim){
        trimmed=true;
        frame.y+=trim.top;frame.height=trim.height;frame.h=trim.hPx;frame.n=w*trim.hPx;
        ({canvas,ctx,image}=pixels(img,frame.x*s,frame.y*s,w,frame.h));
        d=image.data;
      }
    }
    const {y:fy,height:fHeight,h:fh,n:fn}=frame;
    let mask,tightMark=false,color=[0,0,0];
    if(isObject){
      mask=silhouette(a,frame);
      if(!mask)return;
      if(!detail&&!a.flat&&!correction&&!a.manual&&!a.originalMark){
        const mark=AnteForeground.smallMark(d,w,fh,s,mask);
        if(mark&&!words.some(word=>AnteForeground.growsInto(mark,mask,x,fy,s,word))){
          mask=mark.mask;
          AnteForeground.unmix(d,mark,remaining(mark.bg));
        }else tightMark=AnteForeground.tightField(d,w,fh,s,i=>mask[i]);
      }
    }else{
      const fitted=groupMasks.get(a);
      if(fitted&&(fitted.w!==width||fitted.h!==fHeight))return;
      const result=fitted||wordPixels(a,frame,d);
      if(!result)return;
      ({mask,color}=result);
      if(mask.length!==fn)return;
    }
    if(correction){
      const fixed=atob(correction);if(fixed.length!==Math.ceil(fn/8))return;
      mask=Uint8Array.from({length:fn},(_,i)=>(fixed.charCodeAt(i>>3)>>(i&7))&1);
      if(!mask.some(Boolean))return;
    }
    if(headlineInk.has(a)&&!correction){
      let left=w,right=0,top=fh,bottom=0;
      for(let i=0;i<fn;i++)if(mask[i]){
        const u=i%w,v=Math.floor(i/w);
        left=Math.min(left,u);right=Math.max(right,u+1);top=Math.min(top,v);bottom=Math.max(bottom,v+1);
      }
      if(right>left&&bottom>top)displayBoxes.set(a,{left:left/s,width:(right-left)/s,top:top/s,bottom:bottom/s});
    }
    const bits=encode(mask);
    let edges,ground,wordPaper;
    if(!isObject&&!correction&&!a.flat&&fn<=120000&&a.photo==='word'){
      const pair={data:d,mask,inspectPaper:true};
      ground=patch(img,{x,y:fy,w:width,h:fHeight,kind:'text',photoMask:bits},s,[],pair);
      edges=pair.ink;wordPaper=pair.paper;
      // The repeated solid ink used to separate these pixels is a better
      // text-color sample than a cluster that includes antialiased edges.
      if(edges&&a.kind==='text')color=Array.from(edges);
    }
    const scene=isObject&&!detail&&!a.flat?
      Scene.study(a,img,s,{x:x*s,y:fy*s,w,h:fh,mask},words,d,!!correction):null;
    if(!scene&&!edges)for(let i=0;i<fn;i++)if(!mask[i])d[i*4+3]=0;
    ctx.putImageData(image,0,0);
    const o=objectLayer(b,a,frame,bits,canvas.toDataURL(),color,scene,edges,correction);
    if(tightMark)o.lift.tightMark=true;
    if(edges&&wordPaper)o.lift.wordPaper=true;
    if(edges&&fn<=20000){
      const patch={img,x,y:fy,s,w:width,h:fHeight,bits,ground};
      patches.set(o.lift,patch);
      if(reusable&&!trimmed&&!raster&&rasterPixels+fn<=1600000){
        rasterPixels+=fn;
        wordRasters.set(a,{...patch,source:b.items[0].src,src:o.src,paper:!!wordPaper,
          left:a.x,top:a.y,width:a.w,height:a.h,color:[...color]});
      }
    }
    return o;
  }
  // On a fully observed solid field both interpolation axes return
  // the same color. Require a complete unmasked border and identical
  // opaque paper outside the entire repair, including internal gaps.
  function plainWordPatch(d,support,w,h){
    if(support[0]||w<4||h<4)return false;
    const r=d[0],g=d[1],b=d[2];
    for(let i=0;i<support.length;i++){
      if(d[4*i+3]!==255)return false;
      if(support[i]){
        if(i<w||i>=support.length-w||i%w===0||i%w===w-1)return false;
      }else{
        const j=i*4;
        if(d[j]!==r||d[j+1]!==g||d[j+2]!==b)return false;
      }
    }
    for(let i=0;i<support.length;i++){
      const j=4*i;
      if(support[i]){d[j]=r;d[j+1]=g;d[j+2]=b}
      else d[j+3]=0;
    }
    return true;
  }
  // Reconstruct only the original mask. Interpolate between the closest unmasked
  // neighbors horizontally and vertically, weighting nearby pairs more heavily.
  function patch(img,a,s,peers=[],pair){
    const ready=a.wordFringe&&patches.get(a);
    if(ready){
      patches.delete(a);
      if(ready.img===img&&ready.x===a.x&&ready.y===a.y&&ready.w===a.w&&ready.h===a.h&&
        ready.s===s&&ready.bits===a.photoMask&&a.kind==='text')return ready.ground;
    }
    const w=a.w*s,h=a.h*s,n=w*h;
    // For a freshly measured word, the editor already read the
    // untouched, full-size crop. Work on a separate copy so the fringe
    // estimate still sees the original. Reloads read the source anew.
    let frame;
    if(pair){
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      frame={canvas,ctx:canvas.getContext('2d',{willReadFrequently:true}),
        image:new ImageData(pair.data.slice(),w,h)};
    }else frame=pixels(img,a.x*s,a.y*s,w,h);
    const {canvas,ctx,image}=frame,d=image.data;
    const bits=atob(a.photoMask),occupied=i=>(bits.charCodeAt(i>>3)>>(i&7))&1;
    if(a.tightMark&&AnteForeground.tightField(d,w,h,s,occupied)){
      // Paint the measured field only where the original ink was lifted.
      for(let i=0;i<n;i++){
        if(occupied(i)){for(let k=0;k<3;k++)d[4*i+k]=d[k]}
        else d[4*i+3]=0;
      }
      ctx.putImageData(image,0,0);return canvas;
    }
    // On reload derive the identical edge and ground from the immutable
    // capture. Older edits and hand-corrected masks retain their own patch.
    if(a.wordFringe&&!pair&&n<=120000){
      const mask=new Uint8Array(n);
      for(let i=0;i<n;i++)mask[i]=occupied(i);
      pair={mask,data:d.slice(),inspectPaper:!!a.wordPaper};
    }
    const support=new Uint8Array(n);
    const object=a.kind==='image'&&!a.detail,radius=a.flat?.[3]==='back'?0:object?Math.min(10,Math.max(4,Math.ceil(w/80))):1;
    for(let i=0;i<n;i++)if(occupied(i)){
      const x=i%w,y=Math.floor(i/w);
      for(let j=Math.max(0,y-radius);j<=Math.min(h-1,y+radius);j++)support.fill(1,j*w+Math.max(0,x-radius),j*w+Math.min(w,x+radius+1));
    }
    if(a.flat?.[3]==='back'&&AnteForeground.field(a,w,h,d,support)){
      for(let i=0;i<n;i++)if(!support[i])d[4*i+3]=0;
      ctx.putImageData(image,0,0);return canvas;
    }
    if(pair&&a.kind==='text'&&!a.flat&&n<=20000&&plainWordPatch(d,support,w,h)){
      pair.ink=AnteMatte.wordEdges(pair.data,d,pair.mask);
      ctx.putImageData(image,0,0);
      return canvas;
    }
    const sum=new Float32Array(n*4);
    function fill(start,step,length){
      for(let j=0;j<length;){
        if(!support[start+step*j]){j++;continue}
        const from=j-1;while(j<length&&support[start+step*j])j++;
        if(from===-1&&j===length)continue;
        const left=(start+step*(from<0?j:from))*4,right=(start+step*(j===length?from:j))*4;
        const weight=object&&step!==1 ? 1e-10:1/((j-from)**2);
        for(let k=from+1;k<j;k++){
          const f=(k-from)/(j-from),idx=4*(start+k*step);
          sum[idx+3]+=weight;
          for(let c=0;c<3;c++)sum[idx+c]+=weight*(d[left+c]*(1-f)+d[right+c]*f);
        }
      }
    }
    for(let y=0;y<h;y++)fill(y*w,1,w);
    for(let x=0;x<w;x++)fill(x,w,h);
    for(let i=0;i<d.length;i+=4)if(sum[i+3])for(let c=0;c<3;c++)d[i+c]=sum[i+c]/sum[i+3];
    if(object){
      const scale=Math.min(1,400/Math.max(w,h));
      const pad=Math.ceil(w*.8),x0=Math.max(0,a.x*s-pad),y0=Math.max(0,a.y*s-pad);
      const x1=Math.min(img.naturalWidth,(a.x+a.w)*s+pad),y1=Math.min(img.naturalHeight,(a.y+a.h)*s+pad);
      const sw=Math.ceil((x1-x0)*scale),sh=Math.ceil((y1-y0)*scale);
      const strip=document.createElement('canvas');strip.width=sw;strip.height=sh;
      const row=strip.getContext('2d',{willReadFrequently:true});
      row.drawImage(img,x0,y0,x1-x0,y1-y0,0,0,sw,sh);
      const sx=sw/(x1-x0),sy=sh/(y1-y0),l=Math.round((a.x*s-x0)*sx),t=Math.round((a.y*s-y0)*sy);
      const estimate=backdrop(row.getImageData(0,0,sw,sh).data,sw,sh,l,l+Math.round(w*sx),t,t+Math.round(h*sy));
      for(let y=0;y<h;y++){
        const bg=estimate(Math.min(sh-1,t+Math.floor(y*sy)));
        if(!bg)continue;
        for(let x=0;x<w;x++){
          const i=y*w+x;
          if(!support[i])continue;
          const distance=Math.max(Math.abs(bg[0]-d[i*4]),Math.abs(bg[1]-d[i*4+1]),Math.abs(bg[2]-d[i*4+2]));
          // Preserve the interpolated gradient near the measured row tone.
          // Only a strong disagreement suggests contaminated edge samples.
          const blend=clamp((distance-16)/54,0,1);
          for(let j=0;j<3;j++)d[i*4+j]+=blend*(bg[j]-d[i*4+j]);
        }
      }
    }
    if(a.flat?.[3]==='front'){
      const paired=peers.some(p=>p.flat?.[3]==='back'&&p.x<a.x+a.w&&p.x+p.w>a.x&&p.y<a.y+a.h&&p.y+p.h>a.y&&
        p.flat.slice(0,3).every((v,i)=>v===a.flat[i]));
      AnteForeground.restore(img,a,s,d,support,paired);
    }
    // Leave padding transparent so a neighboring repair is never painted back.
    for(let i=0;i<n;i++)if(!support[i])d[i*4+3]=0;
    if(pair){
      const paper=pair.inspectPaper&&AnteMatte.wordPaper(pair.data,w,h,pair.mask,support);
      if(paper){
        const clean=d.slice();
        for(let i=0;i<n;i++)if(support[i]){
          clean[4*i]=paper[0];clean[4*i+1]=paper[1];clean[4*i+2]=paper[2];
        }
        pair.ink=AnteMatte.wordEdges(pair.data,clean,pair.mask);
        if(pair.ink){pair.paper=true;d.set(clean)}
      }
      if(!pair.ink)pair.ink=AnteMatte.wordEdges(pair.data,d,pair.mask);
    }
    ctx.putImageData(image,0,0);
    return canvas;
  }
  function guess(a){
    if(!active())return '';
    if(a.originalMark)a=a.originalMark;
    if(guesses.has(a))return guesses.get(a);
    const p={x:a.x+a.w/2,y:a.y+a.h/2};
    const matches=words.filter(v=>contains(v,p)||contains(a,{x:v.x+v.w/2,y:v.y+v.h/2}));
    const textOf=v=>guesses.get(v?.line&&(a.kind==='button'||a.w>v.line.w*.86)?v.line:v)||'';
    const part=matches.find(v=>/[\p{L}\p{N}]/u.test(textOf(v)))||matches[0];
    if(part?.line&&(a.kind==='button'||a.w>part.line.w*.86))return guesses.get(part.line)||'';
    return guesses.get(part)||'';
  }
  return {get generation(){return generation},hasScene,frameAt,displayBox:a=>displayBoxes.get(a),sample,blankEdge,controls,corrected,encode,install,begin,at,wordAt,lineAt,detailAt,printAt,highlight,candidates,broad,subjectAt,occupied,canParent,groupControl,groupWord,labelMembers,copyLabels,insert,prepared,copies,overlaps,sharedText,disjoint,flatIcon,cut,cropPixels,patch,miss,guess,get waiting(){return waiting}};
})();
