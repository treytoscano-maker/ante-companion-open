'use strict';
// Resolve fragments after ordinary layer ranking. Geometry from two different
// detectors has to agree. Neither a word nor a container owns a row by itself.
const AnteAssembly=(()=>{
  const right=a=>a.x+a.w, bottom=a=>a.y+a.h;
  const cx=a=>a.x+a.w/2, cy=a=>a.y+a.h/2;
  const inside=(a,b)=>cx(a)>=b.x&&cx(a)<=right(b)&&cy(a)>=b.y&&cy(a)<=bottom(b);
  const overlap=(a,b)=>a.x<right(b)&&a.y<bottom(b)&&right(a)>b.x&&bottom(a)>b.y;
  const fixed=a=>a.id||a.surface||a.manual||a.correction||a.background||a.labelIds||
    a.track||a.clipped||a.segment||a.parentButton||a.faint;
  const part=a=>!fixed(a)&&!a.unit&&a.kind!=='button'&&!a.pill;
  const pad=(a,n)=>({x:a.x-n,y:a.y-n,w:a.w+2*n,h:a.h+2*n});
  function bounds(list){
    const x=Math.min(...list.map(a=>a.x)),y=Math.min(...list.map(a=>a.y));
    return {x,y,w:Math.max(...list.map(right))-x,h:Math.max(...list.map(bottom))-y};
  }
  const sameBand=(a,b)=>Math.abs(cy(a)-cy(b))<=Math.max(a.h,b.h)*.33;
  const gap=(a,b)=>Math.max(a.x-right(b),b.x-right(a));
  const apart=(a,b)=>gap(a,b)>=4||Math.max(a.y-bottom(b),b.y-bottom(a))>=4;
  // A square and a short rounded tab can both come back as 'shape'.
  // Check the fill against all four outside edges, away from the label.
  function enclosed(a,sample){
    const crop=sample(pad(a,3));
    if(!crop)return false;
    const {data,w,h}=crop;
    const diff=(i,j)=>Math.max(...[0,1,2].map(c=>Math.abs(data[i+c]-data[j+c])));
    const at=(x,y)=>(y*w+x)*4,x=w>>1,y=h>>1;
    const inner=[at(5,y),at(w-6,y),at(x,5),at(x,h-6)];
    const outer=[at(0,y),at(w-1,y),at(x,0),at(x,h-1)];
    return inner.every((j,i)=>data[j+3]===255&&data[outer[i]+3]===255&&diff(j,inner[0])<=4&&
      diff(outer[i],outer[0])<=8&&diff(j,outer[i])>=10);
  }
  // Measure visible columns and their baseline over a flat margin. If a
  // crop intersects another object at the perimeter there is no safe join.
  function scan(b,sample,tol=2){
    const q=sample(pad(b,3));
    if(!q||q.w*q.h>46000)return;
    const {x,y,w,h,data}=q,cols=[],rows=new Uint16Array(h);
    for(let i=0;i<w;i++){
      let t=h,z=-1,n=0;
      for(let j=0;j<h;j++){
        const k=4*(i+j*w);
        if(data[k+3]!==255)return;
        const d=Math.max(Math.abs(data[k]-data[0]),Math.abs(data[k+1]-data[1]),Math.abs(data[k+2]-data[2]));
        if(d<=tol)continue;
        if(!i||!j||i===w-1||j===h-1)return;
        t=Math.min(t,j);z=j;n++;rows[j]++;
      }
      if(n)cols.push({x:i+x,y:t+y,w:1,h:z-t+1,n});
    }
    if(!cols.length)return;
    return {ink:bounds(cols),cols,rows,y};
  }
  function make(ink,name,gaps=[]){
    const a={...pad(ink,2),kind:'group',unit:'navigation',name,rowLabel:ink,wholeInk:true};
    const limits=gaps.map(([l,r])=>[l-a.x,r-a.x]).filter(([l,r])=>r-l>=3&&l>=2&&r<=a.w-2);
    if(limits.length)a.wordGaps=limits;
    return a;
  }
  // Only include a rule that stops at both ends of the lettering. Never
  // take an adjacent divider that continues beyond the word on either side.
  function underline(ink,sample){
    const reach=Math.min(16,Math.ceil(ink.h*.8));
    const crop=sample({x:ink.x-4,y:bottom(ink),w:ink.w+8,h:reach+3});
    if(!crop)return ink;
    const {w,h,data}=crop;
    let first,last,other=false;
    for(let y=0;y<h;y++){
      let n=0,l=w,r=-1;
      for(let x=0;x<w;x++){
        const j=4*(y*w+x);
        if(Math.max(Math.abs(data[j]-data[0]),Math.abs(data[j+1]-data[1]),Math.abs(data[j+2]-data[2]))<22)continue;
        n++;l=Math.min(l,x);r=x;
      }
      if(n<ink.w*.78){if(n)other=true;continue}
      if(l<2||r>=w-2||n<ink.w-4||n!==r-l+1||y<2||y>=h-2||last!=null&&last+1!==y)return;
      first??=y;last=y;
    }
    if(first==null)return ink;
    if(other||last-first>Math.max(2,ink.h*.16))return;
    const expanded={...ink,h:ink.h+last+1};
    const result=scan(expanded,sample);
    if(result&&result.ink.w<=ink.w+4)return result.ink;
  }
  // A terminal arrow must have a thin shaft or a tapered chevron, in
  // addition to the shared OCR line. A neighboring icon button is separate.
  function arrowInk(word,mark,read,sample){
    const hint=read(mark)?.trim();
    if(!/^[→⟶›>]$/u.test(hint)||!sameBand(word,mark)||mark.x<right(word)-2||mark.w>mark.h*2.5)return;
    const raster=scan(bounds([word,mark]),sample);
    if(!raster)return;
    const {ink,cols}=raster;
    const mid=(right(word)+mark.x)/2;
    const left=cols.filter(o=>o.x<mid),tail=cols.filter(o=>o.x>=mid);
    if(!left.length||tail.length<5)return;
    const arrow=bounds(tail),label=bounds(left);
    if(!sameBand(label,arrow)||!inside(arrow,mark)||arrow.h<5||arrow.h>word.h*1.2||
       arrow.x-right(label)<3||arrow.x-right(label)>word.h*1.15||
       Math.abs(word.x-label.x)>4||tail.length!==arrow.w)return;
    const part=tail.slice(0,Math.floor(tail.length/2));
    if(hint==='→'||hint==='⟶'){
      if(arrow.w<arrow.h||arrow.w>arrow.h*2.8||part.some(o=>o.h>arrow.h*.45||!sameBand(o,arrow))||
         !tail.some(o=>o.h>=arrow.h*.8)||tail.at(-1).h>=arrow.h*.7)return;
    }else if(arrow.h<arrow.w||arrow.w<arrow.h*.35||part[0].h<arrow.h*.68||
        tail.at(-1).h>arrow.h*.52||tail.some(o=>o.n>arrow.h*.7))return;
    return {...make(ink,'Label and arrow',[[right(label),arrow.x]]),joinedArrow:true};
  }
  // An emblem touching a fragmented word can be a single wordmark.
  // Require its color, scale and position to agree with the text.
  function wordmark(parts,word,sample){
    const glyphs=parts.filter(o=>o.photo==='subject'&&inside(o,word));
    if(glyphs.length<2||glyphs.length>6)return;
    const text=bounds(glyphs);
    if(Math.abs(text.x-word.x)>4||Math.abs(right(text)-right(word))>4)return;
    const icon=parts.filter(t=>t.photo==='subject'&&!inside(t,word)&&sameBand(t,text)&&
      t.w>=t.h*.77&&t.w<=t.h*1.3&&t.h>=text.h&&t.h<=2*text.h&&text.x>=right(t)&&text.x-right(t)<=3);
    if(icon.length!==1)return;
    const all=[...icon,...glyphs],box=bounds(all);
    const sampleInk=scan(box,sample),q=sample(pad(box,2));
    if(!sampleInk||!q||sampleInk.ink.w<box.w-4)return;
    function color(a){
      const hist=new Map();
      for(let v=a.y;v<bottom(a);v++)for(let u=a.x;u<right(a);u++){
        const j=4*((v-q.y)*q.w+u-q.x),d=q.data;
        if(Math.max(Math.abs(d[j]-d[0]),Math.abs(d[j+1]-d[1]),Math.abs(d[j+2]-d[2]))<46)continue;
        const code=(d[j]<<16)+(d[j+1]<<8)+d[j+2];
        hist.set(code,(hist.get(code)||0)+1);
      }
      const best=[...hist].sort((a,b)=>b[1]-a[1])[0];
      return best&&best[1]>=.06*a.w*a.h?best[0]:null;
    }
    const ink=color(text);
    if(ink==null||ink!==color(icon[0]))return;
    return {items:all,candidate:make(sampleInk.ink,'Wordmark')};
  }
  function resolve(selection,pool,read,sample,allowed){
    if(selection.length<2||selection.length>14||pool.length>520||selection.some(fixed))return selection;
    const words=pool.filter(a=>part(a)&&a.photo==='word'&&a.w>=3&&a.h>=7&&a.h<=76);
    if(!words.length)return selection;
    let current=selection;
    function replace(items,candidate){
      if(!candidate||!items.length||items.length===current.length||!allowed(candidate))return;
      const rest=current.filter(a=>!items.includes(a));
      if(rest.some(a=>overlap(a,candidate)))return;
      if(pool.some(a=>(fixed(a)||a.kind==='button')&&overlap(a,candidate)))return;
      current=current.flatMap(a=>a===items[0]?[candidate]:items.includes(a)?[]:[a]);
    }
    for(const a of pool){
      if(!part(a)||a.photo||a.kind!=='shape'||a.w<26||a.h<22||a.w>120||a.h>108||a.w<a.h*.8||a.w>a.h*3)continue;
      const children=current.filter(t=>inside(t,a));
      if(!children.length||!children.every(t=>part(t)&&t.kind==='text'))continue;
      const labels=words.filter(t=>inside(t,a));
      if(!labels.length||labels.length>4)continue;
      const label=bounds(labels);
      if(Math.abs(cx(label)-cx(a))>a.w*.1||Math.abs(cy(label)-cy(a))>a.h*.12||
         label.w>a.w-7||label.h>a.h-8||!children.every(t=>inside(t,label)))continue;
      const peer=current.some(o=>o.kind==='button'&&Math.abs(o.y-a.y)<=3&&
        Math.abs(bottom(o)-bottom(a))<=3&&gap(a,o)>=3&&gap(a,o)<a.h*2);
      const stack=labels.length>=2&&labels.every(t=>Math.abs(cx(t)-cx(label))<a.w*.12)&&
        labels.some(o=>labels.some(t=>t.y>=bottom(o)+2));
      if((peer||stack)&&enclosed(a,sample))replace(children,{...a,kind:'button',unit:'control',label,name:'Button'});
    }
    const runs=pool.filter(a=>a.kind==='text'&&!a.photo&&part(a)&&a.w>=16&&a.w<=380&&a.h>=7&&a.h<=72);
    for(const word of words){
      const body=read(word)?.trim();
      if(!body||!/^\p{L}[\p{L}\p{M}'’.-]*$/u.test(body))continue;
      const children=current.filter(t=>inside(t,word));
      if(!word.line&&children.length>=2&&children.every(part)){
        if(current.some(o=>o.kind==='button'&&sameBand(o,word)&&apart(o,word))){
          const logo=wordmark(current,word,sample);
          if(logo){replace(logo.items,logo.candidate);continue}
        }
        // Large text can be split into the stems and dots of individual
        // letters. Require an independent run spanning the same word.
        const measured=runs.find(a=>inside(a,word)&&Math.abs(word.x-a.x)<=5&&
          Math.abs(right(word)-right(a))<=5&&a.h>=word.h*.58&&a.h<=word.h+3);
        if(measured&&children.length>=3&&word.h>=25&&body.length>=3&&
            children.every(t=>t.w<word.w*.58&&t.h<word.h&&t.x>=word.x-2&&right(t)<=right(word)+2)&&
            !words.some(t=>t!==word&&overlap(word,t)))replace(children,word);
      }
      if(word.line&&children.length===1){
        const pair=words.filter(o=>o.line===word.line);
        if(pair.length!==2||!current.some(t=>t.kind==='button'||t.menu||t.unit==='symbol'))continue;
        const mark=pair.find(o=>o!==word);
        const members=current.filter(t=>inside(t,word)||inside(t,mark));
        if(members.length===2&&members.every(part))replace(members,arrowInk(word,mark,read,sample));
      }
    }
    // Select the actual text run rather than an OCR sentence crossing a
    // navigation row. Require distinct witnesses inside the measured run.
    for(const a of runs){
      const ws=words.filter(t=>inside(t,a)&&sameBand(t,a)).sort((p,q)=>p.x-q.x);
      if(ws.length<2||ws.length>6||!ws[0].line||ws.some(w=>w.line!==ws[0].line))continue;
      const items=current.filter(t=>inside(t,a)&&sameBand(t,a));
      if(items.length<2||items.length>=current.length||items.some(t=>!part(t)&&t.unit!=='navigation')||
         ws.some(w=>!items.some(t=>overlap(w,t)))||!current.some(t=>apart(t,a)))continue;
      const aligned=ws.every((w,i)=>!i||gap(w,ws[i-1])<=Math.min(w.h,ws[i-1].h)*.55);
      if(!aligned||ws.some(w=>!(read(w)||'').trim()))continue;
      const raster=scan(a,sample);
      if(!raster)continue;
      const {ink,cols}=raster;
      if(Math.abs(ink.x-a.x)>3||Math.abs(right(a)-right(ink))>3||Math.abs(ink.h-a.h)>4)continue;
      const spaces=cols.flatMap((c,i)=>i&&c.x-cols[i-1].x>2?[[cols[i-1].x+1,c.x]]:[]);
      if(spaces.some(([l,r])=>r-l>ink.h*.85))continue;
      // Protect at most the measured word boundaries. A wide space
      // inside a word can be part of a serif or a broken glyph.
      const edges=[];
      for(let i=1;i<ws.length;i++){
        const a=ws[i-1],b=ws[i],mid=(right(a)+b.x)/2;
        const edge=spaces.find(([l,r])=>cx(a)<l&&cx(b)>r&&l<=mid+1&&r>=mid-1);
        if(edge&&(!edges.length||edges.at(-1)[1]<edge[0]))edges.push(edge);
      }
      const full=underline(ink,sample);
      if(!full)continue;
      const caption=make(full,'Label',full===ink?edges:[]);
      if(full!==ink)caption.underlined=true;
      replace(items,caption);
    }
    return current;
  }
  function shapeButton(prior,regions,words,sample){
    if(!prior||prior.photo!=='word'||fixed(prior)||prior.unit)return;
    for(const a of regions){
      if(!part(a)||a.photo||a.kind!=='shape'||a.w<26||a.h<22||a.w>120||a.h>108||
         a.w<a.h*.8||a.w>a.h*3||!inside(prior,a))continue;
      const labels=words.filter(t=>t.photo==='word'&&!fixed(t)&&inside(t,a));
      if(!labels.length||labels.length>4)continue;
      const label=bounds(labels);
      if(Math.abs(cx(label)-cx(a))>a.w*.1||Math.abs(cy(label)-cy(a))>a.h*.12||
         label.w>a.w-7||label.h>a.h-8)continue;
      const peer=regions.some(o=>o.kind==='button'&&Math.abs(o.y-a.y)<=3&&
        Math.abs(bottom(o)-bottom(a))<=3&&gap(a,o)>=3&&gap(a,o)<a.h*2);
      if(peer&&enclosed(a,sample))return {...a,kind:'button',unit:'control',label,name:'Button'};
    }
  }
  function underlinedLink(prior,regions,words,read,sample){
    if(!prior||prior.photo!=='word'||!prior.line||fixed(prior)||prior.unit)return;
    for(const a of regions){
      if(a.kind!=='text'||a.photo||!part(a)||a.w<40||a.w>380||a.h<7||a.h>40||
         !inside(prior,a)||!sameBand(prior,a))continue;
      const ws=words.filter(t=>t.photo==='word'&&!fixed(t)&&inside(t,a)&&sameBand(t,a)).sort((p,q)=>p.x-q.x);
      if(ws.length<2||ws.length>6||ws.some(w=>w.line!==prior.line))continue;
      const aligned=ws.every((w,i)=>!i||gap(w,ws[i-1])<=Math.min(w.h,ws[i-1].h)*.55);
      if(!aligned||ws.some(w=>!(read(w)||'').trim()))continue;
      const raster=scan(a,sample);
      let ink;
      if(raster){
        const {cols}=raster;
        ink=raster.ink;
        if(Math.abs(ink.x-a.x)>3||Math.abs(right(a)-right(ink))>3||Math.abs(ink.h-a.h)>4)continue;
        const spaces=cols.flatMap((c,i)=>i&&c.x-cols[i-1].x>2?[[cols[i-1].x+1,c.x]]:[]);
        if(spaces.some(([l,r])=>r-l>ink.h*.85))continue;
      }else{
        // A tight underline 2-3 px below descenders can touch scan()'s bottom
        // border. Verify the underline directly from the measured text run.
        ink=a;
      }
      const full=underline(ink,sample);
      if(!full||full===ink||full.h<=ink.h)continue;
      return {...make(full,'Link'),underlined:true};
    }
  }
  // A solid flat-filled button over a photograph or gradient can be missed by
  // the coarse region pass. Require flat face margins around a centered short
  // line, all four bounded edges stepping cleanly, and no other words inside.
  function solidButton(prior,words,sample,cap){
    if(!prior||fixed(prior)||prior.unit||!['word','line'].includes(prior.photo))return;
    const line=prior.photo==='line'?prior:prior.line||prior;
    if(line.w<34||line.w>240||line.h<10||line.h>32)return;
    const padX=Math.min(100,Math.max(48,Math.round(line.w*.7)));
    const padY=Math.min(36,Math.max(18,Math.round(line.h*1.4)));
    const x0=Math.max(0,line.x-padX),y0=Math.max(0,line.y-padY);
    const x1=Math.min(cap.width,right(line)+padX),y1=Math.min(cap.height,bottom(line)+padY);
    const crop=sample({x:x0,y:y0,w:x1-x0,h:y1-y0});
    if(!crop)return;
    const {w,h,data}=crop;
    const at=(u,v)=>4*(v*w+u);
    const diff=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
    const lx=line.x-x0,ly=line.y-y0,lr=right(line)-x0,lb=bottom(line)-y0;
    if(ly<5||lb+5>=h||lx<5||lr+5>=w)return;
    const ref=at(Math.floor((lx+lr)/2),ly-3);
    if(data[ref+3]!==255)return;
    for(let u=lx;u<lr;u++){
      if(data[at(u,ly-3)+3]!==255||data[at(u,lb+2)+3]!==255||
         diff(at(u,ly-3),ref)>8||diff(at(u,lb+2),ref)>8)return;
    }
    const midX=Math.floor((lx+lr)/2);
    let top=ly-3,bt=lb+2,left=lx-1,end=lr;
    while(top>1&&diff(at(midX,top-1),ref)<=8)top--;
    while(bt<h-2&&diff(at(midX,bt+1),ref)<=8)bt++;
    while(left>1&&diff(at(left-1,ly-3),ref)<=8&&diff(at(left-1,lb+2),ref)<=8)left--;
    while(end<w-2&&diff(at(end+1,ly-3),ref)<=8&&diff(at(end+1,lb+2),ref)<=8)end++;
    const bw=end-left+1,bh=bt-top+1;
    if(left<=1||end>=w-2||top<=1||bt>=h-2||bh<line.h+10||bh>72||bh>line.h*3.8||
       bw<line.w+20||bw>line.w+180||bw<bh*1.6)return;
    const box={x:x0+left,y:y0+top,w:bw,h:bh};
    if(Math.abs(cx(box)-cx(line))>Math.max(6,bw*.06)||
       Math.abs(cy(box)-cy(line))>Math.max(5,bh*.14))return;
    // Verify all four edges step cleanly against the exterior surround.
    const marginX=Math.max(4,Math.round(bw*.15)),marginY=Math.max(3,Math.round(bh*.2));
    for(const [vIn,dir] of [[top,-1],[bt,1]]){
      const vOut1=vIn+2*dir,vOut2=vIn+4*dir;
      if(vOut2<0||vOut2>=h)return;
      let ok=0,tot=0;
      for(let u=left+marginX;u<=end-marginX;u++){
        tot++;
        if(diff(at(u,vIn),ref)<=9&&Math.max(diff(at(u,vOut1),ref),diff(at(u,vOut2),ref))>=12)ok++;
      }
      if(!tot||ok<tot*.85)return;
    }
    for(const [uIn,dir] of [[left,-1],[end,1]]){
      const uOut1=uIn+2*dir,uOut2=uIn+4*dir;
      if(uOut2<0||uOut2>=w)return;
      let ok=0,tot=0;
      for(let v=top+marginY;v<=bt-marginY;v++){
        tot++;
        if(diff(at(uIn,v),ref)<=9&&Math.max(diff(at(uOut1,v),ref),diff(at(uOut2,v),ref))>=12)ok++;
      }
      if(!tot||ok<tot*.85)return;
    }
    if(words.some(t=>t.photo==='word'&&!fixed(t)&&t!==line&&t.line!==line&&inside(t,box)))return;
    return {...box,kind:'button',unit:'control',label:line,name:'Button'};
  }
  // Measure visible ink inside a box against its local corner background.
  // Rejects tiny 3-4 px bullets and non-uniform photographic backdrops.
  function iconSpan(b,sample,minSize=8){
    const q=sample(pad(b,2));
    if(!q||q.w*q.h>12000)return;
    const {x,y,w,h,data}=q;
    const diff=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
    const bg=0;
    if(data[bg+3]!==255)return;
    // Verify the 4 corners agree on a flat surround.
    for(const k of [4*(w-1),4*(h-1)*w,4*((h-1)*w+w-1)])
      if(data[k+3]!==255||diff(k,bg)>10)return;
    let l=w,r=-1,t=h,bt=-1,n=0;
    for(let v=1;v<h-1;v++)for(let u=1;u<w-1;u++){
      const k=4*(v*w+u);
      if(diff(k,bg)<26)continue;
      l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);bt=Math.max(bt,v);n++;
    }
    if(r<l||n<12)return;
    const iw=r-l+1,ih=bt-t+1;
    if(iw<minSize||ih<minSize)return;
    return {x:x+l,y:y+t,w:iw,h:ih};
  }
  // Pair a compact leading icon (either OCR'd as a symbol or un-OCR'd raster
  // mark on a flat header) with its short action label (e.g., Save PNG, Linear,
  // Home). Requires a clean flat perimeter and structural context.
  function iconAction(prior,regions,words,read,sample,cap){
    if(!prior||fixed(prior)||prior.unit||prior.photo!=='word'||!cap)return;
    const line=prior.line;
    if(line&&line.h>=10&&line.h<=28&&line.w>=32&&line.w<=line.h*14){
      const ws=words.filter(w=>w.photo==='word'&&!fixed(w)&&w.line===line).sort((a,b)=>a.x-b.x);
      if(ws.length>=2&&ws.length<=3){
        const sym=ws[0],symText=(read(sym)||'').trim();
        const rest=ws.slice(1);
        const aligned=prior!==sym&&rest.every((w,i)=>sameBand(w,sym)&&gap(w,i?rest[i-1]:sym)<=line.h*.75);
        if(aligned&&Array.from(symText).length===1&&!/[\p{L}\p{N}]/u.test(symText)&&
           rest.some(w=>/[\p{L}\p{N}]{2}/u.test(read(w)||''))){
          const symInk=iconSpan(sym,sample,8);
          const witness=line.y<=90||
            regions.some(r=>r.kind==='button'&&sameBand(r,line)&&gap(r,line)<=line.h*8)||
            regions.some(r=>r.kind==='shape'&&inside(r,sym))||
            (symInk&&symInk.w>=11&&symInk.h>=11&&rest.length<=2);
          if(witness&&symInk){
            const raster=scan(line,sample,8);
            if(raster&&raster.ink.w>=line.w*.72){
              const labelBox=bounds(rest);
              return {...pad(raster.ink,2),kind:'group',unit:'navigation',name:'Icon and label',rowLabel:labelBox};
            }
          }
        }
      }
    }
    // Un-OCR'd leading brand/action icon directly left of an isolated short header word.
    const label=line&&line.w<=180?line:prior;
    const labelText=(read(label)||'').trim();
    if(label.y>150||label.h<11||label.h>30||label.w<24||label.w>180||
       !/^[\p{L}\p{N}][\p{L}\p{N}._-]{1,22}$/u.test(labelText))return;
    const h=label.h;
    if(words.some(w=>w.photo==='word'&&w!==prior&&w.line!==line&&sameBand(w,label)&&
       right(w)<=label.x+4&&label.x-right(w)<=h*2.4))return;
    const wx=Math.max(0,label.x-Math.round(h*2.05)),wy=Math.max(0,label.y-Math.round(h*.45));
    const ww=label.x-1-wx,wh=Math.min(cap.height-wy,label.h+Math.round(h*.9));
    if(ww<12||wh<12)return;
    const crop=sample({x:wx,y:wy,w:ww,h:wh});
    if(!crop)return;
    const {w,h:ch,data}=crop;
    const diff=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
    const bg=0;
    if(data[bg+3]!==255)return;
    for(let u=0;u<w;u++)if(diff(4*u,bg)>10||diff(4*((ch-1)*w+u),bg)>10)return;
    for(let v=0;v<ch;v++)if(diff(4*(v*w),bg)>10||diff(4*(v*w+w-1),bg)>10)return;
    const colInk=new Uint8Array(w);
    const colTop=new Int16Array(w).fill(ch),colBot=new Int16Array(w).fill(-1);
    for(let v=1;v<ch-1;v++)for(let u=1;u<w-1;u++){
      if(diff(4*(v*w+u),bg)<28)continue;
      colInk[u]=1;colTop[u]=Math.min(colTop[u],v);colBot[u]=Math.max(colBot[u],v);
    }
    let ir=w-2;
    while(ir>0&&!colInk[ir])ir--;
    if(ir<=1)return;
    let il=ir;
    while(il>1&&colInk[il-1])il--;
    // Allow 1-2 px interior anti-aliased gap inside a multi-stroke icon.
    while(il>3&&!colInk[il-1]&&(colInk[il-2]||colInk[il-3])){
      il-=colInk[il-2]?2:3;
      while(il>1&&colInk[il-1])il--;
    }
    let it=ch,ib=-1;
    for(let u=il;u<=ir;u++)if(colInk[u]){it=Math.min(it,colTop[u]);ib=Math.max(ib,colBot[u])}
    const icon={x:wx+il,y:wy+it,w:ir-il+1,h:ib-it+1};
    const iconGap=label.x-right(icon);
    if(iconGap<3||iconGap>h*1.15||icon.w<Math.max(10,h*.55)||icon.h<Math.max(10,h*.55)||
       icon.w>h*1.85||icon.h>h*1.85||icon.w<icon.h*.65||icon.w>icon.h*1.55||!sameBand(icon,label))return;
    const raster=scan(bounds([icon,label]),sample,8);
    if(!raster)return;
    return {...pad(raster.ink,2),kind:'group',unit:'navigation',name:'Icon and label',rowLabel:label};
  }
  // Detect a vertical stack of left-aligned flat menu rows (leading icon + label
  // + optional right-aligned shortcut) so clicking anywhere on a row selects it.
  function menuRow(p,prior,words,read,sample,cap){
    if(!p||!cap||prior&&(fixed(prior)||prior.unit||prior.photo!=='word'))return;
    const lineSet=new Set();
    for(const w of words)if(w.photo==='word'&&!fixed(w)&&w.line)lineSet.add(w.line);
    const items=[];
    for(const line of lineSet){
      if(line.h<10||line.h>24||line.w<36||line.w>260)continue;
      if(Math.abs(cy(line)-p.y)>170||line.x>p.x+20||line.x<p.x-330)continue;
      const ws=words.filter(w=>w.photo==='word'&&!fixed(w)&&w.line===line).sort((a,b)=>a.x-b.x);
      if(ws.length<2||ws.length>5)continue;
      const w0=ws[0],t0=(read(w0)||'').trim();
      const rest=ws.slice(1);
      if(Array.from(t0).length!==1||!/[\p{L}]{2}/u.test(rest.map(w=>read(w)||'').join('')))continue;
      const icon=iconSpan(w0,sample,8);
      if(!icon||icon.w>26||icon.h>26)continue;
      items.push({line,icon,text:bounds(rest)});
    }
    if(items.length<2)return;
    // Group left-aligned rows with uniform vertical pitch.
    items.sort((a,b)=>a.line.y-b.line.y);
    let bestStack=[];
    for(let i=0;i<items.length;i++){
      const base=items[i];
      const col=items.filter(o=>Math.abs(o.line.x-base.line.x)<=6&&Math.abs(o.line.h-base.line.h)<=5);
      if(col.length<2)continue;
      for(let j=0;j<col.length-1;j++){
        const pitch=cy(col[j+1].line)-cy(col[j].line);
        if(pitch<Math.max(26,base.line.h*1.8)||pitch>Math.min(64,base.line.h*3.8))continue;
        const run=[col[j],col[j+1]];
        for(let k=j+2;k<col.length;k++){
          const dy=cy(col[k].line)-cy(run.at(-1).line);
          if(Math.abs(dy-pitch)<=5)run.push(col[k]);
        }
        if(run.length>bestStack.length)bestStack=run;
      }
    }
    if(bestStack.length<2)return;
    const pitch=Math.round((cy(bestStack.at(-1).line)-cy(bestStack[0].line))/(bestStack.length-1));
    const minX=Math.min(...bestStack.map(o=>o.line.x));
    const maxLineR=Math.max(...bestStack.map(o=>right(o.line)));
    // Look for right-aligned keyboard shortcuts on the same row bands.
    const shortcuts=words.filter(w=>w.photo==='word'&&!fixed(w)&&!bestStack.some(o=>w.line===o.line)&&
      w.w<=95&&w.h<=20&&w.x>=maxLineR+12&&right(w)-minX<=340&&
      bestStack.some(o=>sameBand(w,o.line)));
    if(bestStack.length<3&&!shortcuts.length)return;
    const padX=Math.min(14,Math.round(pitch*.3));
    const left=Math.max(0,minX-padX);
    const maxR=Math.max(maxLineR,...shortcuts.map(right));
    const rightEdge=Math.min(cap.width,maxR+padX);
    const rw=rightEdge-left;
    if(rw<80||rw>360)return;
    // Verify flat uniform background between the first two rows.
    const midY=Math.round((cy(bestStack[0].line)+cy(bestStack[1].line))/2);
    const strip=sample({x:left+4,y:midY-2,w:rw-8,h:5});
    if(!strip)return;
    const d=strip.data;
    for(let i=0;i<d.length;i+=4){
      if(d[i+3]!==255||Math.max(Math.abs(d[i]-d[0]),Math.abs(d[i+1]-d[1]),Math.abs(d[i+2]-d[2]))>10)return;
    }
    const rowH=Math.min(pitch-2,Math.max(bestStack[0].line.h+16,Math.round(pitch*.92)));
    for(const item of bestStack){
      const ry=Math.max(0,Math.round(cy(item.line)-rowH/2));
      const box={x:left,y:ry,w:rw,h:Math.min(cap.height-ry,rowH)};
      if(p.x>=box.x&&p.x<=right(box)&&p.y>=box.y&&p.y<=bottom(box)){
        return {...box,kind:'group',unit:'navigation',name:'Menu item',rowLabel:item.text};
      }
    }
  }
  // When no region or word matched at p, resolve either a subtle-bordered
  // rectangular field / shortcut pill (e.g., input box or ⌘K capsule) or a
  // hollow monochrome outline icon (e.g., clicking inside a magnifying glass).
  function enclosedField(p,words,sample,cap){
    if(!p||!cap)return;
    const px=Math.round(p.x),py=Math.round(p.y);
    const rx=260,ry=42;
    const x0=Math.max(0,px-rx),y0=Math.max(0,py-ry);
    const x1=Math.min(cap.width,px+rx+1),y1=Math.min(cap.height,py+ry+1);
    const crop=sample({x:x0,y:y0,w:x1-x0,h:y1-y0});
    if(!crop)return;
    const {w,h,data}=crop;
    const u0=px-x0,v0=py-y0;
    if(u0<4||v0<4||u0>=w-4||v0>=h-4)return;
    const at=(u,v)=>4*(v*w+u);
    const diff=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
    // Pick the dominant flat interior color near (u0, v0) so clicks that land
    // directly on a short glyph inside a small pill (e.g., ⌘K) still resolve.
    const hist=new Map();
    let bestCode=null,bestCount=0;
    for(let dv=-6;dv<=6;dv++)for(let du=-6;du<=6;du++){
      const u=u0+du,v=v0+dv;
      if(u<2||u>=w-2||v<2||v>=h-2)continue;
      const k=at(u,v);
      if(data[k+3]!==255)return;
      const code=(data[k]<<16)|(data[k+1]<<8)|data[k+2];
      const n=(hist.get(code)||0)+1;hist.set(code,n);
      if(n>bestCount){bestCount=n;bestCode=code}
    }
    if(bestCount<40)return;
    let seedU=u0,seedV=v0,bestDist=Infinity;
    for(let dv=-6;dv<=6;dv++)for(let du=-6;du<=6;du++){
      const u=u0+du,v=v0+dv;
      if(u<2||u>=w-2||v<2||v>=h-2)continue;
      const k=at(u,v);
      if(((data[k]<<16)|(data[k+1]<<8)|data[k+2])!==bestCode)continue;
      const dist=du*du+dv*dv;
      if(dist<bestDist){bestDist=dist;seedU=u;seedV=v}
    }
    const ref=at(seedU,seedV);
    // Ray-cast vertically from (seedU, seedV) skipping thin interior ink strokes
    // only while the pixel beyond returns to ref, stopping at the real border.
    const rayY=dir=>{
      let v=seedV;
      while(v>1&&v<h-2){
        const nv=v+dir;
        if(diff(at(seedU,nv),ref)<=6){v=nv;continue}
        // Allow jumping over interior glyph ink (<= 14 px) if ref resumes.
        let jumped=false;
        for(let step=2;step<=15;step++){
          const jv=v+dir*step;
          if(jv<=1||jv>=h-2)break;
          if(diff(at(seedU,jv),ref)<=4){v=jv;jumped=true;break}
        }
        if(!jumped)break;
      }
      return v;
    };
    const top=rayY(-1),bot=rayY(1);
    const bh=bot-top+1;
    if(top<=1||bot>=h-2||bh<18||bh>58)return;
    // Scan horizontally along two clear interior tracks (2-3 px inside top & bottom).
    const inset=bh<=26?2:3;
    const yT=top+inset,yB=bot-inset;
    if(yB<=yT)return;
    const trackOk=u=>diff(at(u,yT),ref)<=6&&diff(at(u,yB),ref)<=6;
    if(!trackOk(seedU))return;
    let left=seedU,end=seedU;
    while(left>1&&trackOk(left-1))left--;
    while(end<w-2&&trackOk(end+1))end++;
    // Expand outward along midline to capture full width of semicircular capsule ends.
    const midV=Math.floor((top+bot)/2);
    const maxCap=Math.min(Math.floor(bh/2)+2,18);
    let bLeft=Math.max(0,left-1),bRight=Math.min(w-1,end+1);
    for(let k=1;k<=maxCap&&bLeft>1;k++){
      const u=left-k;
      if(diff(at(u,midV),ref)<=6)bLeft=u-1;
      else if(diff(at(u,midV),ref)>=12){bLeft=u;break}
      else break;
    }
    for(let k=1;k<=maxCap&&bRight<w-2;k++){
      const u=end+k;
      if(diff(at(u,midV),ref)<=6)bRight=u+1;
      else if(diff(at(u,midV),ref)>=12){bRight=u;break}
      else break;
    }
    const bTop=Math.max(0,top-1),bBot=Math.min(h-1,bot+1);
    const bw=bRight-bLeft+1,fullH=bBot-bTop+1;
    if(bLeft<=1||bRight>=w-2||bw<34||bw>420||bw<fullH*1.35)return;
    // Verify continuous top and bottom borders and curved-or-straight left/right edges.
    const mX=Math.max(5,Math.min(16,Math.round(fullH*.52)));
    const mY=Math.max(3,Math.round(fullH*.26));
    if(bRight-mX<=bLeft+mX||bBot-mY<=bTop+mY)return;
    for(const vEdge of [bTop,bBot]){
      let ok=0,tot=0;
      for(let u=bLeft+mX;u<=bRight-mX;u++){
        tot++;
        const step=Math.max(diff(at(u,vEdge),ref),vEdge>0&&vEdge===bTop?diff(at(u,vEdge-1),ref):0,
          vEdge+1<h&&vEdge===bBot?diff(at(u,vEdge+1),ref):0);
        if(step>=12)ok++;
      }
      if(!tot||ok<tot*.88)return;
    }
    const arcReach=Math.min(maxCap,Math.floor(bw*.25));
    for(const side of [-1,1]){
      let ok=0,tot=0;
      for(let v=bTop+mY;v<=bBot-mY;v++){
        tot++;
        let hit=false;
        for(let k=0;k<=arcReach;k++){
          const u=side<0?bLeft+k:bRight-k;
          if(u<0||u>=w)break;
          if(diff(at(u,v),ref)>=12){hit=true;break}
        }
        if(hit)ok++;
      }
      if(!tot||ok<tot*.82)return;
    }
    // Check flat interior + real interior content (OCR word or visible icon/glyph ink).
    let flat=0,ink=0,total=0;
    for(let v=top+1;v<=bot-1;v++)for(let u=bLeft+2;u<=bRight-2;u++){
      total++;
      const d=diff(at(u,v),ref);
      if(d<=8)flat++;
      else if(d>=26)ink++;
    }
    const box={x:x0+bLeft,y:y0+bTop,w:bw,h:fullH};
    const hasWord=words.some(t=>t.photo==='word'&&!fixed(t)&&inside(t,box));
    if(!total||flat<total*.45||(!hasWord&&(ink<Math.max(18,total*.02)||ink>total*.45)))return;
    return {...box,kind:'button',unit:'control',name:bw>140?'Field':'Button'};
  }
  function hollowIcon(p,sample,cap){
    if(!p||!cap)return;
    const px=Math.round(p.x),py=Math.round(p.y),rad=28;
    const x0=Math.max(0,px-rad),y0=Math.max(0,py-rad);
    const x1=Math.min(cap.width,px+rad+1),y1=Math.min(cap.height,py+rad+1);
    const crop=sample({x:x0,y:y0,w:x1-x0,h:y1-y0});
    if(!crop)return;
    const {w,h,data}=crop;
    const u0=px-x0,v0=py-y0;
    if(u0<6||v0<6||u0>=w-6||v0>=h-6)return;
    const at=(u,v)=>4*(v*w+u);
    const diff=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
    const ref=at(u0,v0);
    if(data[ref+3]!==255)return;
    // Require hollow center (flat background around click point) surrounded on >=3 sides by a stroke.
    for(let dv=-1;dv<=1;dv++)for(let du=-1;du<=1;du++)
      if(diff(at(u0+du,v0+dv),ref)>6)return;
    const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
    let seed,surrounded=0;
    for(const [dx,dy] of dirs){
      for(let t=4;t<=20;t++){
        const u=u0+dx*t,v=v0+dy*t;
        if(u<1||u>=w-1||v<1||v>=h-1)break;
        if(diff(at(u,v),ref)>=36){surrounded++;seed??=[u,v];break}
      }
    }
    if(surrounded<3||!seed)return;
    // Flood-fill the connected stroke (with 1-px gap bridge for antialiasing).
    const seen=new Uint8Array(w*h),q=[seed[0]+seed[1]*w];
    seen[q[0]]=1;
    let l=w,r=-1,t=h,bt=-1,count=0;
    for(let qi=0;qi<q.length;qi++){
      const idx=q[qi],u=idx%w,v=(idx-u)/w;
      if(u<=0||u>=w-1||v<=0||v>=h-1)return;
      l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);bt=Math.max(bt,v);count++;
      if(count>1200)return;
      for(let dv=-1;dv<=1;dv++)for(let du=-1;du<=1;du++){
        const nu=u+du,nv=v+dv,ni=nv*w+nu;
        if(seen[ni]||diff(at(nu,nv),ref)<28)continue;
        seen[ni]=1;q.push(ni);
      }
    }
    const iw=r-l+1,ih=bt-t+1;
    if(iw<16||ih<16||iw>46||ih>46||iw<ih*.65||iw>ih*1.55)return;
    if(u0<l||u0>r||v0<t||v0>bt||count>iw*ih*.65)return;
    const box={x:x0+l,y:y0+t,w:iw,h:ih};
    return {...pad(box,1),kind:'group',unit:'symbol',signal:'ink',name:'Icon',rowLabel:box};
  }
  return Object.freeze({resolve,shapeButton,underlinedLink,solidButton,iconAction,menuRow,enclosedField,hollowIcon});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteAssembly;
