'use strict';
// Provisional picks are outside the document and undo stack. A drag or an
// explicit lift makes a real layer. Workers cannot write to either.
const Picker=(()=>{
  const cache=new Map();
  let picking,hover,worker,job=0,timer,slowTimer,loading,recovery,activeRef=null,disabled=false;
  const src=b=>b?.capture&&b.items.find(o=>o.role==='source'&&o.kind==='image'&&!o.hidden);
  function normalize(a,w,h){
    const x=clamp(Math.round(a.x),0,w-1),y=clamp(Math.round(a.y),0,h-1);
    return {...a,x,y,w:clamp(Math.round(a.x+a.w)-x,1,w-x),h:clamp(Math.round(a.y+a.h)-y,1,h-y)};
  }
  function stop(){
    job++;clearTimeout(timer);clearTimeout(slowTimer);worker?.terminate();worker=undefined;loading=undefined;
  }
  function scan(b,source){
    const ref=b.capture.ref;if(cache.has(ref)||loading===ref||disabled)return;
    stop();loading=ref;
    const slowNotice='Still finding layers. Use Pixels to select an area now.';
    const seq=job,start=performance.now(),img=picture(source.src);
    function done(result=[],status='manual'){
      if(job!==seq||ref!==activeRef)return;
      stop();
      if($('toast').textContent===slowNotice)$('toast').classList.remove('show');
      if(cache.size>=15)cache.delete(cache.keys().next().value);
      cache.set(ref,{regions:result,status,ms:Math.round(performance.now()-start)});
      // Late recognition is advisory. Never overwrite a correction in progress.
      if(!Refine.active&&!picking)ui();
    }
    // Manual editing remains usable during a slow scan. Do not cache a
    // permanent miss just because a busy machine took longer than usual.
    slowTimer=setTimeout(()=>{
      if(job===seq&&activeRef===ref&&canPick()&&!picking&&!selected.length&&!Refine.active&&!drag)
        toast(slowNotice);
    },2800);
    timer=setTimeout(()=>done([],'timeout'),10000);
    img.decode().then(()=>{
      if(job!==seq||activeRef!==ref)return;
      const c=document.createElement('canvas'),f=Math.min(1,1450/source.w,1450/source.h);
      c.width=Math.floor(source.w*f);c.height=Math.floor(source.h*f);
      const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,c.width,c.height);
      const data=ctx.getImageData(0,0,c.width,c.height);
      const code="'use strict';" +[fieldBand,controlFrames,flatPalette,labeledPill,findFields,faintLabels,findRegions].map(f=>f.toString()).join(';')+";self.onmessage=e=>self.postMessage(findRegions(e.data.pixels,e.data.width,e.data.height))";
      const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
      try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
      worker.onmessage=ev=>{
        if(job!==seq||ref!==activeRef)return;
        // Round outwards after resampling. Fractional scale and a floored
        // scan canvas otherwise lose the last source pixel at some widths.
        const map=a=>{
          const sx=source.w/c.width,sy=source.h/c.height;
          const x=Math.floor(a.x*sx),y=Math.floor(a.y*sy);
          return normalize({...a,x,y,w:Math.ceil((a.x+a.w)*sx)-x,h:Math.ceil((a.y+a.h)*sy)-y,
            ...(a.surface?{surface:{...a.surface,pad:a.surface.pad*sx,radius:a.surface.radius*sx,
              ...(a.surface.split?{split:Math.ceil((a.x+a.surface.split)*sx)-x}:{})}}:{}),
            ...(a.track?{track:{...a.track,width:Math.ceil((a.x+a.track.width)*sx)-x}}:{}),
            ...(a.backdrop?{backdrop:map(a.backdrop)}:{}),
            ...(a.segment?{segment:map(a.segment)}:{}),
            ...(a.label?{label:map(a.label)}:{})},source.w,source.h);
        };
        const candidates=Array.isArray(ev.data)?ev.data.slice(0,240).map(map).filter(a=>a.w>=3&&a.h>=3):[];
        let measured=candidates;
        try{
          measured=AnteFaces.refineRows(candidates,r=>Photo.sample(r,b),source.w,source.h);
        }catch{
          // Keep the initial picks if the source can no longer be sampled.
        }
        done(measured,candidates.length?'ready':'empty');
      };
      worker.onerror=e=>{e.preventDefault();done()};
      worker.postMessage({pixels:data.data,width:c.width,height:c.height},[data.data.buffer]);
    }).catch(()=>done());
  }
  function status(){
    const result=cache.get(activeRef)||{regions:[],status:loading?'searching':'manual'};
    const extra=[],controls=Photo.controls();
    if(!controls.length)return result;
    let regions=result.regions;
    for(const p of controls){
      // A segmented control has a shared outer rim. A second edge
      // measurement of that rim must leave the individual tabs clickable.
      if(p.measuredFrame&&regions.some(a=>(a.unit==='tabs'||a.unit==='tab')&&
         a.x>=p.x-3&&a.y>=p.y-3&&a.x+a.w<=p.x+p.w+3&&a.y+a.h<=p.y+p.h+3&&
         a.h>=p.h*.5&&a.w>=p.w*.2))continue;
      // Edge scans can pick up a halo a few pixels outside an
      // already measured face. Prefer the intact inner control.
      const match=a=>a.kind==='button'&&(
        Math.abs(a.x-p.x)+Math.abs(a.y-p.y)+Math.abs(a.w-p.w)+Math.abs(a.h-p.h)<10||
        p.measuredFrame&&Math.max(Math.abs(a.x-p.x),Math.abs(a.y-p.y),
          Math.abs(a.x+a.w-p.x-p.w),Math.abs(a.y+a.h-p.y-p.h))<=3);
      if(!regions.some(match)){extra.push(p);continue}
      // The full-resolution capsule passed both arc and surround checks.
      // Keep its outline when a downsampled box describes the same button.
      if(p.tangent||p.pill&&p.rounded){
        regions=regions.map(a=>match(a)&&(!a.tangent||p.tangent)&&!a.track&&!a.segment&&!a.surface&&!a.background&&
          !a.clipped&&(!a.unit||a.unit==='control')?{...p,unit:'control'}:a);
      }
    }
    return extra.length||regions!==result.regions?{...result,regions:extra.concat(regions)}:result;
  }
  function canPick(){
    return !before&&!!src(current())&&['select','inside','region'].includes(tool);
  }
  function refresh(){
    const b=current(),source=src(b),ref=source?b.capture.ref:null;
    if(source&&!before)art.setAttribute('aria-describedby','pickKeys');
    else art.removeAttribute('aria-describedby');
    if(activeRef!==ref){stop();picking=hover=null;activeRef=ref}
    if(source)scan(b,source);
    if((!canPick()&&tool!=='group')||selected.length){picking=hover=null}
    if(Refine.active&&!picking){Refine.close();recovery=null}
    ui();
  }
  // A card surface is a mask for editing its fill. Moving a card should
  // carry its rows and badges too, unless an existing cut overlaps them.
  function wholeCard(a){
    if(a?.surface?.shape!=='card')return a;
    const {x,y,w,h}=a;
    const card={x,y,w,h,kind:'group',unit:'card',name:a.shadow?'Card + shadow':'Whole card',background:a};
    return conflict(card)?a:card;
  }
  // A drawn pixel box is intentional. Only offer its measured parent,
  // never change that box while its handles are moving.
  function shadowCard(a){
    if(!a?.manual||a.kind!=='manual'||a.id||a.correction)return;
    for(const region of status().regions){
      if(!region.shadow||region.surface?.shape!=='card')continue;
      const {x,y,w,h}=region,pad=region.surface.pad;
      const near=[x+pad-a.x,y+pad-a.y,x+w-pad-a.x-a.w,y+h-pad-a.y-a.h];
      if(near.some(k=>Math.abs(k)>Math.min(4,.42*pad)))continue;
      const parent=wholeCard(region);
      if(parent!==region)return parent;
    }
  }
  const nearby=SmallControls.resolver();
  function symbolRow(p){
    const cap=current().capture;
    if(!cap||disabled||before)return [];
    const hits=nearby(cap,p,Photo.sample,AnteRows);
    if(hits.length<2)return [];
    const row=AnteSymbols.solve(hits,p,Photo.sample,AnteRows.controls,Photo.candidates(),Photo.guess);
    return row.every(o=>allowed(o)&&!conflict(o))?row:[];
  }
  function floatingBar(host){
    const cap=current().capture;
    if(!cap||disabled||before)return [];
    const parts=AnteSymbols.floatingBar(host,Photo.candidates(),Photo.guess,
      p=>nearby(cap,p,Photo.sample,AnteRows));
    return parts.length===3&&parts.every(o=>allowed(o)&&!conflict(o))?parts:[];
  }
  // Locally recovered controls never enter the worker's region array.
  // Honor Reject for the current capture, including neighboring tile fits.
  let rejected=[],rejectedRef;
  function allowed(a){
    return a&&(activeRef!==rejectedRef||!rejected.some(o=>o.kind===a.kind&&
      Math.max(Math.abs(o.x-a.x),Math.abs(o.y-a.y),Math.abs(o.w-a.w),Math.abs(o.h-a.h))<=2));
  }
  const bars=new WeakMap();
  function barChildren(a,cap){
    if(a.kind!=='button'||a.unit&&a.unit!=='control'||a.surface||a.pill||a.track||
       a.segment||a.background||a.manual||a.id||a.clipped||a.w<cap.width*.72||
       a.h<19||a.h>200||a.w<a.h*(a.h>96?1.8:4.2))return [];
    const prior=bars.get(a);
    if(prior?.generation===Photo.generation)return prior.parts;
    const data=Photo.candidates();
    const parts=data.length>650?[]:AnteRows.barParts(a,data,Photo.guess,Photo.sample,
      p=>nearby(cap,p,Photo.sample,AnteRows));
    bars.set(a,{generation:Photo.generation,parts});
    return parts;
  }
  function nested(p,host,regions){
    const cap=current().capture;
    if(!SmallControls.container(host,cap.width)||!inside(p,host))return;
    const measured=a=>a.kind==='button'&&a.unit==='control'&&!a.track&&!a.surface&&!a.segment;
    // The flat-color pass can join all foreground ink as one long label.
    // Only relax that boundary if it spans a separately measured control.
    if(!host.unit&&host.label?.w>host.w*.65){
      const row={...host,label:undefined,pill:false,unit:'control'};
      if(regions.some(a=>measured(a)&&SmallControls.enclosed(row,a)&&allowed(a)&&!conflict(a)&&
        a.x>=host.label.x&&a.x+a.w<=host.label.x+host.label.w&&
        Math.abs(a.y-host.label.y)<=2&&Math.abs(a.h-host.label.h)<=3))host=row;
    }
    if(host.pill)return;
    const fits=a=>allowed(a)&&SmallControls.enclosed(host,a)&&Surfaces.within(a,p)&&!conflict(a);
    // A measured control owns its icon and label, even when the bar was
    // detected first. Keep the surrounding bar available through Layers.
    const child=regions.find(a=>measured(a)&&inside(p,a)&&fits(a));
    if(child)return child;
    const face=Photo.frameAt(p,regions);
    if(fits(face))return face;
    if(host.label&&Math.min(p.x-host.x,host.x+host.w-p.x)>60)return;
    if(!host.label&&host.unit!=='control')return;
    const options=nearby(cap,p,Photo.sample,AnteRows);
    const icon=SmallControls.rowChild(host,options,p,Photo.wordAt(p),Photo.guess,Photo.candidates);
    if(fits(icon))return icon;
  }
  // The worker sees a switch thumb as a square, and a header as a single
  // button. Share the local click measurements with a small marquee without
  // storing synthetic regions in the worker or changing the active tool.
  function iconPair(r){
    const cap=current().capture;
    if(!cap||disabled||before||r.w<32||r.w>145||r.h<10||r.h>62)return [];
    const mid={x:r.x+r.w/2,y:r.y+r.h/2};
    const items=nearby(cap,mid,Photo.sample,AnteRows);
    const pair=SmallControls.marqueePair(items,r,cap,Photo.sample,Photo.candidates(),Photo.guess);
    return pair.every(a=>allowed(a)&&!conflict(a))?pair:[];
  }
  const measuredMenus=new WeakMap(),arrowFits=new WeakMap();
  function opposingArrows(r,cap,scan,targets){
    const pair=[];
    for(const sign of [-1,1]){
      const point={x:(sign<0?r.x:r.x+r.w)-sign*Math.min(29,r.h/2),y:r.y+r.h/2};
      const close=a=>Math.abs(a.x+a.w/2-point.x)<24&&Math.abs(a.y+a.h/2-point.y)<12;
      const seed=targets.find(a=>a.h>=23&&a.h<=74&&Math.abs(a.w-a.h)<=2&&close(a))||
        scan(point).find(a=>(a.signal==='chevron'||a.signal==='disk'&&a.ring&&a.outlined)&&close(a));
      if(!seed)return;
      let result=arrowFits.get(seed);
      if(result?.sign!==sign){
        const w=Math.min(cap.width,84),h=Math.min(cap.height,84);
        const x=clamp(Math.round(seed.x+seed.w/2-w/2),0,cap.width-w);
        const y=clamp(Math.round(seed.y+seed.h/2-h/2),0,cap.height-h);
        result={sign,icon:SmallControls.arrowRing(Photo.sample({x,y,w,h}),seed,sign)};
        arrowFits.set(seed,result);
      }
      if(!allowed(result.icon)||conflict(result.icon))return;
      pair.push(result.icon);
    }
    const [l,z]=pair;
    if(l.light===z.light&&Math.abs(l.w-z.w)<=2&&Math.abs(l.y-z.y)<=3&&
       Math.abs(l.x-(cap.width-z.x-z.w))<=Math.max(5,cap.width*.04))return pair;
  }
  function boxControls(r,targets,pool,add){
    if(disabled||before||!src(current())||targets.length>32||r.w<14||r.h<9)return;
    const cap=current().capture;
    const scan=p=>nearby(cap,p,Photo.sample,AnteRows);
    const center=a=>({x:a.x+a.w/2,y:a.y+a.h/2});
    if(r.y<=78&&r.h<=90&&r.w>=28&&pool.length<=650){
      for(const host of pool)if(host.kind==='button'&&host.h>96&&host.y<=12&&host.w>=cap.width*.72)
        for(const a of barChildren(host,cap))if(a.unit&&allowed(a))add(a);
    }
    const action=(kind,area)=>{
      const icon=SmallControls.rowAction(kind,area,scan(center(area)),pool,Photo.guess);
      if(allowed(icon)&&!conflict(icon))return icon;
    };
    AnteRows.pairedActions(r,targets,pool,Photo.guess,Photo.sample,action).forEach(add);
    if(r.w<=190&&r.h<=64&&r.w>r.h*1.55){
      const icons=SmallControls.iconStrip(targets,Photo.guess,scan);
      if(icons.every(o=>allowed(o)&&!conflict(o)))icons.forEach(add);
    }
    if(r.h>=18&&r.h<=88&&r.w>=Math.max(230,r.h*5,cap.width*.55)&&targets.length<=2&&
       targets.every(a=>!a.unit&&!a.photo&&!a.manual&&!a.surface&&(a.kind==='shape'||a.kind==='image'))){
      const pair=opposingArrows(r,cap,scan,targets)||
        AnteSymbols.opposingChevrons(r,cap,Photo.sample);
      if(pair&&pair.every(o=>allowed(o)&&!conflict(o)))pair.forEach(add);
    }
    if(r.h<=94&&r.w>=64&&r.w<=700){
      const actions=targets.filter(a=>a.kind==='button'&&a.unit==='control'&&a.w>=a.h*1.5&&
        a.h>=22&&a.h<=72&&!a.tangent&&!a.track&&!a.segment&&!a.manual&&!a.surface&&!a.background);
      if(actions.length<=3)for(const a of actions){
        for(const side of [-1,1]){
          const p={x:side<0?a.x-a.h/2:a.x+a.w+a.h/2,y:a.y+a.h/2};
          if(!inside(p,r)||targets.some(o=>o!==a&&o.unit&&inside(p,o)))continue;
          const options=scan(p);
          if(!options.some(o=>o.signal==='disk'))continue;
          // Prefer the local outline to a coarse region that overlaps
          // its neighbor. Both members must pass the normal box rules.
          const face=Photo.frameAt(center(a),pool);
          if(!allowed(face)||Math.max(Math.abs(face.x-a.x),Math.abs(face.y-a.y),
             Math.abs(face.x+face.w-a.x-a.w),Math.abs(face.y+face.h-a.y-a.h))>3)continue;
          const icon=SmallControls.menuBeside(face,options);
          if(!allowed(icon)||!inside(center(icon),r))continue;
          let measured=measuredMenus.get(icon);
          if(measured?.face!==face){
            measured={face,pair:AnteFaces.menuSeam(face,icon,Photo.sample)};
            measuredMenus.set(icon,measured);
          }
          const [pill,disk]=measured.pair||[face,icon];
          if(add(disk))add(pill);
        }
      }
    }
    const seeds=targets.filter(a=>a.kind==='shape'&&!a.manual&&!a.unit&&!a.surface&&
      !a.track&&!a.background&&a.w>=9&&a.w<=32&&Math.abs(a.w-a.h)<=1);
    if(seeds.length<=6)for(const seed of seeds){
      const toggle=scan(center(seed)).find(a=>a.signal==='switch'&&a.x<=seed.x&&a.y<=seed.y&&
        a.x+a.w>=seed.x+seed.w&&a.y+a.h>=seed.y+seed.h);
      if(allowed(toggle))add(toggle);
    }
    // Sample only the part of the bar covered by the box. A peer outside
    // the box may support a detection, but must not become a member.
    if(r.w>480||r.h>80||r.w<r.h||targets.some(a=>a.unit==='symbol'))return;
    const mid=center(r);
    const host=pool.find(a=>SmallControls.container(a,cap.width)&&inside(mid,a)&&
      r.w<a.w&&r.h<a.h&&Math.abs(mid.y-a.y-a.h/2)<a.h*.25);
    if(!host)return;
    const count=Math.ceil(r.w/120),seen=new Set();
    for(let i=0;i<count;i++){
      const p={x:r.x+(i+.5)*r.w/count,y:mid.y};
      for(const mark of scan(p)){
        if(mark.unit!=='symbol'||seen.has(mark)||seen.size>=16)continue;
        const q=center(mark);
        if(!inside(q,r)||!inside(q,host))continue;
        seen.add(mark);
        const child=nested(q,host,pool);
        if(child?.unit==='symbol'&&!targets.some(a=>a.unit&&inside(q,a)))add(child);
      }
    }
  }
  const softWindows=new WeakMap(),softChecks=new WeakMap();
  // A pointer near the rim can put the normal search window through
  // an unrelated line. Give a nearby baseline its own narrow window.
  function labelCenter(p){
    let distance=31,anchor;
    for(const word of Photo.candidates()){
      if(word.photo!=='word'||p.x<word.x-8||p.x>word.x+word.w+8)continue;
      const cy=word.y+word.h/2,d=Math.abs(p.y-cy);
      if(d<distance){distance=d;anchor=cy}
    }
    return distance>10?anchor:undefined;
  }
  function softAt(p){
    const b=current(),s=src(b),img=s&&picture(s.src);
    if(!img?.naturalWidth||!b.capture||![1,2].includes(b.capture.scale))return;
    const {width,height,scale}=b.capture;
    if(p.x<0||p.y<0||p.x>=width||p.y>=height)return;
    const w=Math.min(width,448);
    let windows=softWindows.get(img);
    if(!windows)softWindows.set(img,windows=new Map());
    const x=Math.max(0,Math.min(width-w,Math.round(p.x/48)*48-(w>>1)));
    for(const span of [108,64,0]){
      const cy=span?p.y:labelCenter(p);
      if(cy==null)continue;
      const h=Math.min(height,span||64);
      const y=Math.max(0,Math.min(height-h,Math.round(cy/12)*12-(h>>1)));
      const key=[scale,x,y,w,h].join('/');
      if(!windows.has(key)){
        if(windows.size>=32)windows.delete(windows.keys().next().value);
        windows.set(key,Backdrop.islands(Photo.sample({x,y,w,h})));
      }
      for(const a of windows.get(key)){
        if(!inside(p,a)||conflict(a))continue;
        // Cache a hit decision, never a buffer. A real lift must still
        // verify the current source and full set of recognized words.
        const old=softChecks.get(a);
        if(!old||old.version!==Photo.generation)
          softChecks.set(a,{version:Photo.generation,ok:!!tintFrame(img,a,scale,true)});
        if(softChecks.get(a).ok)return a;
      }
    }
  }
  function candidate(p,reach=0){
    if(disabled)return;
    const regions=status().regions;
    const prior=primary(p,reach,regions);
    if(tool!=='select'||before||!src(current())||prior?.manual)return prior;
    const symbol=AnteSymbols.click(prior,p,current().capture,symbolRow);
    if(symbol)return symbol;
    const barHit=AnteSymbols.floatingClick(prior,p,floatingBar);
    if(barHit)return barHit;
    if(!prior||!prior.unit&&!prior.surface&&!prior.background&&['text','image'].includes(prior.kind)){
      const face=softAt(p);
      if(allowed(face)){
        // A contrast island alone has no label or corner geometry. Preserve
        // a closed labeled arc only if all four boundaries agree.
        if(face.outline){
          const frame=Photo.frameAt(p,regions);
          if(allowed(frame)&&frame.closed&&frame.outlined&&frame.arc&&frame.label&&
             Math.max(Math.abs(frame.x-face.x),Math.abs(frame.y-face.y),
               Math.abs(frame.x+frame.w-face.x-face.w),Math.abs(frame.y+frame.h-face.y-face.h))<=2)return frame;
        }
        return face;
      }
    }
    // A coarse frame can span the gaps between stacked controls. Require
    // another equally sized face in the same column before moving a child.
    if(prior?.kind==='button'){
      // A narrow border can extend a pixel beyond the coarse hit area.
      // Require independent geometry and a verified transmissive layer.
      if(prior.unit==='control'&&!prior.pill&&!inside(p,prior)){
        const img=picture(src(current()).src);
        const edge=img?.naturalWidth&&tintFrame(img,prior,current().capture.scale,true);
        if(allowed(edge)&&inside(p,edge)&&Math.abs(edge.x-prior.x)<=3&&Math.abs(edge.y-prior.y)<=3&&
           Math.abs(prior.w-edge.w)<=6&&Math.abs(prior.h-edge.h)<=6)return edge;
      }
      // Preserve the complete hit area of a centered dismiss button
      // before considering a tighter fit on a multi-line notice.
      if(!prior.unit&&prior.w>=prior.h*4&&prior.w>=current().capture.width*.78&&
        !prior.surface&&Math.min(p.x-prior.x,prior.x+prior.w-p.x)<60){
        const items=nearby(current().capture,p,Photo.sample,AnteRows);
        const close=SmallControls.choose(items,p,prior,Photo.wordAt(p),Photo.guess);
        if(close?.signal==='close'&&allowed(close)&&!conflict(close))return close;
      }
      const inner=nested(p,prior,regions);
      if(inner)return inner;
      if(inside(p,prior)){
        const part=barChildren(prior,current().capture).find(a=>inside(p,a)&&allowed(a)&&!conflict(a));
        if(part)return part;
      }
      if(prior.unit==='control'&&!prior.surface&&!prior.pill&&!prior.track){
        const child=regions.find(a=>a.kind==='button'&&!a.unit&&inside(p,a)&&
          a.h*1.65<=prior.h&&Math.abs(prior.x-a.x)<=2&&Math.abs(prior.w-a.w)<=3&&
          a.y>=prior.y&&a.y+a.h<=prior.y+prior.h&&!conflict(a)&&regions.some(b=>
            b!==a&&b.kind==='button'&&Math.abs(a.x-b.x)<=2&&Math.abs(a.w-b.w)<=3&&
            Math.abs(a.h-b.h)<=2&&Math.abs(a.y-b.y)>=a.h&&Math.abs(a.y-b.y)<a.h*2.4));
        if(child)return child;
        if(prior.w>=prior.h*4&&!prior.label){
          const face=Photo.frameAt(p,regions);
          if(allowed(face)&&face.closed&&face.w<prior.w*.45&&face.h<prior.h*.8&&
            face.x>prior.x&&face.x+face.w<prior.x+prior.w&&
            face.y>prior.y&&face.y+face.h<prior.y+prior.h&&
            (prior.w>=prior.h*6||prior.w>=current().capture.width*.72&&face.outlined&&face.measuredFrame))return face;
        }
        if(prior.w>=prior.h*3.3&&!prior.label){
          const options=nearby(current().capture,p,Photo.sample,AnteRows);
          const icon=SmallControls.choose(options,p,prior,Photo.wordAt(p),Photo.guess);
          // A header can have a wordmark well away from two icons.
          // Adjacent text belongs to the button until proven otherwise.
          if(allowed(icon)&&!conflict(icon)&&!Photo.candidates().some(o=>o.photo==='word'&&
            inside({x:o.x+o.w/2,y:o.y+o.h/2},prior)&&/[\p{L}]{2}/u.test(Photo.guess(o))&&
            (prior.w<prior.h*5||Math.max(o.x-icon.x-icon.w,icon.x-o.x-o.w)<prior.h*1.4)))return icon;
        }
      }
      return prior;
    }
    if(!prior?.unit&&!prior?.surface&&!prior?.background){
      const face=Photo.frameAt(p,regions);
      if(allowed(face))return face;
      const peerBtn=AnteAssembly.shapeButton(prior,regions,Photo.candidates(),Photo.sample);
      if(allowed(peerBtn)&&!conflict(peerBtn))return peerBtn;
      const ulink=AnteAssembly.underlinedLink(prior,regions,Photo.candidates(),Photo.guess,Photo.sample);
      if(allowed(ulink)&&!conflict(ulink))return ulink;
      const solid=AnteAssembly.solidButton(prior,Photo.candidates(),Photo.sample,current().capture);
      if(allowed(solid)&&!conflict(solid))return solid;
      const menu=AnteAssembly.menuRow(p,prior,Photo.candidates(),Photo.guess,Photo.sample,current().capture);
      if(allowed(menu)&&!conflict(menu))return menu;
      const iconAct=AnteAssembly.iconAction(prior,regions,Photo.candidates(),Photo.guess,Photo.sample,current().capture);
      if(allowed(iconAct)&&!conflict(iconAct))return iconAct;
    }
    // A measured link and its final arrow belong to the same stop for
    // Select and Group. Inside and double-click still use the OCR word.
    const line=prior?.photo==='word'?prior.line:prior?.photo==='line'?prior:null;
    if(line&&line.w<=270&&line.h<=29&&Photo.guess(line).endsWith(' →')){
      const buttons=regions.filter(b=>b.kind==='button'&&b.h<=82&&
        Math.abs(b.y+b.h/2-line.y-line.h/2)<=line.h*.5&&
        Math.max(b.x-line.x-line.w,line.x-b.x-b.w)<line.h*5&&!conflict(b));
      if(buttons.some(b=>b.unit==='control')){
        const words=Photo.candidates().filter(w=>w.line===line&&w.photo==='word');
        const labels=AnteRows.actionLabels(words.concat(buttons),Photo.guess,Photo.sample,regions);
        const link=labels.find(a=>a.caption?.endsWith(' →')&&inside(p,a));
        if(allowed(link)&&!conflict(link))return link;
      }
    }
    const options=nearby(current().capture,p,Photo.sample,AnteRows);
    const hit=SmallControls.choose(options,p,prior,Photo.wordAt(p),Photo.guess);
    if(allowed(hit)&&!conflict(hit))return hit;
    const chev=AnteSymbols.chevronClick(prior,p,current().capture,Photo.sample);
    if(allowed(chev)&&!conflict(chev))return chev;
    if(!prior){
      const field=AnteAssembly.enclosedField(p,Photo.candidates(),Photo.sample,current().capture);
      if(allowed(field)&&!conflict(field))return field;
      const icon=AnteAssembly.hollowIcon(p,Photo.sample,current().capture);
      if(allowed(icon)&&!conflict(icon))return icon;
    }
    const part=SmallControls.frontBlock(prior,p,Photo.sample);
    return allowed(part)&&!conflict(part)?part:prior;
  }
  // A field and the magnifier inside it are two valid targets. Ordinary
  // Select moves the field. Inside and Layers can take just the icon,
  // even if OCR mistook it for a letter.
  function component(p,primary,regions){
    if(disabled||before||!src(current())||!['select','inside'].includes(tool))return;
    // Inside may reach an arrow that the coarse region merged with its
    // caption. A normal Select still owns the enclosing field.
    if(tool==='inside'&&!Photo.wordAt(p)){
      const option=nearby(current().capture,p,Photo.sample,AnteRows).find(o=>
        o.signal==='chevron'&&inside(p,o)&&allowed(o)&&!conflict(o));
      if(option)return option;
    }
    const host=primary?.kind==='button'?primary:tool==='inside'&&regions.find(o=>
      o.kind==='button'&&o.unit==='control'&&inside(p,o)&&!conflict(o));
    if(!host||host.w<host.h*2.4||host.h<20||host.h>90||host.manual||host.track||
       Math.min(p.x-host.x,host.x+host.w-p.x)>host.h*1.3)return;
    const parts=nearby(current().capture,p,Photo.sample,AnteRows).filter(o=>
      o.unit==='symbol'&&o.w<=host.h*.9&&o.h<=host.h*.9&&o.x>=host.x&&o.y>=host.y&&
      o.x+o.w<=host.x+host.w&&o.y+o.h<=host.y+host.h&&Math.abs(o.y+o.h/2-host.y-host.h/2)<=host.h*.2);
    const a=SmallControls.choose(parts,p,null,Photo.wordAt(p),Photo.guess);
    if(!allowed(a)||conflict(a))return;
    if(a.signal==='search'||a.menu||a.signal==='close'||a.signal==='dots')return a;
    if(a.signal==='ink'&&!Photo.wordAt(p)&&host.label&&
       Math.max(a.x-host.label.x-host.label.w,host.label.x-a.x-a.w)>=5)return a;
  }
  function primary(p,reach,regions){
    // Picking the control as a unit must win over the OCR word on it.
    // Inside and Layers still expose the original children.
    if(tool==='select'){
      const whole=regions.find(o=>o.unit&&inside(p,o)&&Surfaces.within(o,p)&&!conflict(o));
      if(whole?.unit==='card'){
        const child=regions.find(o=>o.kind==='button'&&inside(p,o)&&o.w<whole.w&&o.h<whole.h&&
          o.x>=whole.x&&o.y>=whole.y&&o.x+o.w<=whole.x+whole.w&&o.y+o.h<=whole.y+whole.h&&!conflict(o));
        if(child)return child;
      }
      if(whole)return whole;
    }
    let first=regionAt(regions,p.x,p.y);
    if(first?.faint&&!conflict(first))return first;
    if(first?.kind!=='button'||conflict(first)){
      const photo=Photo.at(p);
      if(photo)return photo;
    }
    // Don't let a broad card swallow a near miss on a tiny checkbox. The
    // visible ring of a disk stays available for directly moving the disk.
    if(reach&&(!first||first.surface?.shape==='card')){
      let shortest=Math.min(22,reach/cam.z);
      for(const o of regions){
        if(o.surface||Math.min(o.w,o.h)*cam.z>24)continue;
        const distance=Math.hypot(Math.max(o.x-p.x,p.x-o.x-o.w,0),Math.max(o.y-p.y,p.y-o.y-o.h,0));
        if(distance<shortest&&!conflict(o)){first=o;shortest=distance}
      }
    }
    if(!first||Photo.broad(first)||!Surfaces.within(first,p))return;
    if(!conflict(first))return tool==='select'?wholeCard(first):first;
    const inner=first.label?{...first.label,kind:'text'}:first.segment;
    if(inner&&inside(p,inner)&&!conflict(inner))return {...inner,background:first.backdrop};
    const parent=Surfaces.parent(regions,first);
    if(parent&&!conflict(parent))return parent;
  }
  const inside=(p,a)=>a&&p.x>=a.x&&p.y>=a.y&&p.x<=a.x+a.w&&p.y<=a.y+a.h;
  const kindName={text:'Text',image:'Image',button:'Button',shape:'Shape',manual:'Region',group:'Group'};
  const conflict=region=>{
    if(!region)return;
    const a=region.originalMark||region;
    // A swapped card covers older detection results from the source.
    // Never attach an edit to the stale artwork behind that replacement.
    return current().items.find(o=>{
      if(o.hidden||o===recovery?.old||o.id===(region.hostId||region.parentId))return false;
      if(o.cardOrigin){
        const b=bounds([projected(o)]);
        return b.x<a.x+a.w&&b.x+b.w>a.x&&b.y<a.y+a.h&&b.y+b.h>a.y;
      }
      return o.lift&&Photo.overlaps(a,o.lift)&&!Surfaces.contains(a,o.lift)&&!Surfaces.contains(o.lift,a)&&
        !Photo.canParent(a,o)&&!Photo.disjoint(a,o.lift);
    });
  };
  function corrected(area,attrs){
    return {...area,...attrs,manual:true,pill:undefined,parentButton:undefined,label:undefined,group:undefined,segment:undefined,track:undefined,backdrop:undefined,background:undefined};
  }
  function beginAdjustment(){
    const a=picking;
    if(a.surface){toast('Drag a corner to resize the background. Choose With contents to adjust the entire area.');return}
    Refine.open(src(current()),values=>{picking=corrected(a,values)},kindName[a.kind]);
  }
  function browse(step){
    if(!src(current())||before)return;
    const options=disabled?[]:status().regions.filter(a=>!conflict(a)).sort((a,b)=>a.y-b.y||a.x-b.x);
    if(!options.length){
      toast(status().status==='searching'?'Still finding suggestions. Choose Pixels and drag around the object.':'No available suggestions. Choose Pixels and drag around the object.');
      return;
    }
    const last=options.findIndex(a=>a.x===picking?.x&&a.y===picking?.y&&a.w===picking?.w&&a.h===picking?.h);
    const index=last<0?(step>0?0:options.length-1):(last+step+options.length)%options.length;
    const a=options[index];
    if(compact.matches)leftOpen=rightOpen=false;
    tool='select';selected=[];hover=null;dir=false;picking={...a};
    cam.fit='board';sync();art.focus({preventScroll:true});
    $('pickAnnouncement').textContent=(index+1)+' of '+options.length+'. Suggested '+a.kind+' at '+a.x+', '+a.y+
      '. Estimated size '+a.w+' by '+a.h+' pixels. E to adjust. Enter to lift.';
  }
  function startBox(){
    const s=src(current());if(!s||before)return;
    selected=[];hover=null;dir=false;
    const w=Math.max(3,Math.floor(s.w/3)),h=Math.max(3,Math.floor(s.h/5));
    picking={x:Math.floor((s.w-w)/2),y:Math.floor((s.h-h)/2),w,h,kind:'manual',manual:true};
    sync();beginAdjustment();
  }
  function scaleTarget(){
    if(!canPick()||Refine.active)return;
    if(picking)return !conflict(picking)&&picking.w>=3&&picking.h>=3?picking:null;
    const o=selected.length===1&&editable()[0];
    if(o?.lift)return o;
  }
  function percent(o){return o.lift?round(100*o.w/o.lift.w):100}
  function scaleControls(a){
    const title='Resize relative to original width · S. Drag to resize. Shift keeps proportions. Option resizes from center.';
    return '<div class="scaleControls" role="group" aria-label="Resize" title="'+title+'">'+
      '<b>Resize</b>'+btn('pick-smaller','minus','Shrink by 10 percentage points')+
      '<label><input id="pickPercent" aria-label="Resize percentage" inputmode="decimal" type="number" min="1" max="1000" step="any" value="'+percent(a)+'">%</label>'+
      btn('pick-larger','plus','Grow by 10 percentage points')+'</div>';
  }
  function scaleTo(n,focus){
    const target=scaleTarget();if(!target||drag)return;
    const previous=percent(target);
    if(!Number.isFinite(n)||n<1||n>1000){
      toast('Enter a size between 1% and 1,000%.');ui();return;
    }
    const factor=Math.max(n*(target.lift?.w||target.w)/(100*target.w),
      Math.min(4,target.w)/target.w,Math.min(4,target.h)/target.h);
    if(n===previous||Math.abs(factor-1)<.00001){ui();return}
    edit(()=>{
      if(!target.lift&&makeCut(target,true)?.lift.repair){
        if(!window.InPlace?.warn(target))toast('Adjust the selection or choose Cut pixels.');
        ui();return;
      }
      const o=target.lift?target:lift();if(!o)return;
      // An explicit percentage scales the whole selection, including its content.
      Object.assign(o,KD.scaleAtPivot(o,factor));
      if(o.fixedLabel)AnteButtonFit.scaled(o,factor);
    });
    const o=scaleTarget();
    if(o)$('pickAnnouncement').textContent='Resized to approximately '+round(o.w)+' by '+round(o.h)+' pixels.';
    if(focus)$('pickbar').querySelector('[data-do="pick-'+focus+'"]')?.focus({preventScroll:true});
  }
  const toolbar=document.getElementById('pickbar');
  toolbar.addEventListener('keydown',e=>{
    if(e.target.id!=='pickPercent'||e.isComposing)return;
    if(e.key==='Enter'||e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter'){
        // Removing a focused number field dispatches change synchronously
        // in some browsers. Enter owns this commit, including a first lift.
        e.target.defaultValue=e.target.value;scaleTo(e.target.valueAsNumber);
      }
      else e.target.value=percent(scaleTarget());
      art.focus({preventScroll:true});
    }
  });
  toolbar.addEventListener('change',e=>{
    if(e.target.id==='pickPercent'&&e.target.defaultValue!==e.target.value){
      e.target.defaultValue=e.target.value;scaleTo(e.target.valueAsNumber);
    }
  });
  function ui(){
    const bar=$('pickbar'),info=$('pickInfo');
    if(!bar)return;
    const a=picking,s=status();
    if(Refine.active){bar.hidden=true;Refine.refresh();return}
    if(info){
      info.textContent=!canPick()?'':tool==='region'?'Draw a region':disabled?'Manual only':s.status==='searching'?'Finding regions…':
        s.regions.length?s.regions.length+' suggestions':'Drag to select';
      info.hidden=!canPick();
      info.title=$('pickKeys').textContent;
    }
    const count=Select.enabled()?Select.members().length:0;
    if(count>1){
      bar.hidden=true;bar.replaceChildren();
      if(info){info.hidden=false;info.textContent=count+' selected'}
      return;
    }
    const selectedLift=chosen().find(o=>o.lift?.repair),resizable=scaleTarget();
    bar.hidden=(!a||!canPick())&&!resizable&&(!selectedLift||before);
    if(bar.hidden){bar.replaceChildren();return}
    if(!a||!canPick()){
      bar.innerHTML=(resizable?'<span class="pickTitle">'+esc(resizable.name)+' · ≈ '+round(resizable.w)+' × '+round(resizable.h)+'</span>'+scaleControls(resizable):'')+
        (resizable&&!resizable.lift.surface&&['text','manual'].includes(resizable.lift.kind)?btn('pick-edit','text','Edit letters and words · D','Edit text'):'')+
        (selectedLift?'<span class="repairMessage">Background needs repair</span>'+btn('pick-repair','prop','Inspect source patch','Repair'):'')+
        (resizable?btn('pick-original','back','Restore original pixels','Restore'):'');
      return;
    }
    const overlap=conflict(a);
    if(overlap){
      const name=Layers.name(overlap,current());
      bar.innerHTML='<span class="overlap" role="status">Overlaps “'+esc(name)+'”'+(overlap.lock?' · locked':'')+'</span>'+
        btn('pick-adjust','rect','Adjust the new selection','Adjust')+
        btn('pick-reject','x','Cancel this selection')+
        (overlap.lock?btn('pick-show','lock','Select locked cutout','Show layer','border'):
        btn('pick-recover','back','Restore '+name+' and adjust the selection','Restore &amp; adjust','solid'));
      return;
    }
    const parent=a.surface?null:Surfaces.parent(s.regions,a);
    const ink=!drag&&a.kind==='manual'&&InkLift.inspect(a);
    const lettering=a.kind==='text'&&!a.manual&&!a.background&&InkLift.inspect(a)&&makeCut(a,true)?.lift.inkMask;
    const title=lettering?'White text · estimated':a.name||(a.manual?'Selected ':'Suggested ')+kindName[a.kind].toLowerCase();
    bar.innerHTML='<span class="pickTitle">'+esc(title)+' · '+(a.manual?'':'≈ ')+a.w+' × '+a.h+'</span>'+
      (resizable?scaleControls(a):'')+
      '<div class="pickActions">'+(a.label?btn('pick-label','text','Select label separately','Label'):'')+
      (a.segment?btn('pick-segment','rect','Select progress fill independently','Fill'):'')+
      (ink?btn('pick-ink','text','Separate white lettering and estimate the area underneath','Lift white text'):['text','manual'].includes(a.kind)?btn('pick-edit','text','Edit letters and words · D','Edit text'):'')+
      (a.group?btn('pick-split','layers','Split group','Split'):'')+
      (parent&&!conflict(parent)?btn('pick-background','layers','Select '+parent.name+' independently',parent.surface.shape==='track'?'Track':'Background'):'')+
      (a.surface?btn('pick-all','layers','Select this area including the foreground','With contents'):
        btn('pick-adjust','rect','Adjust bounds and name the selection','Adjust'))+
      btn('pick-reject','x','Reject region')+btn('pick-lift','up','Make a separate cutout',lettering?'Lift white text':'Cut pixels','border')+'</div>';
  }
  function clear(){if(Refine.active)Refine.close();picking=hover=recovery=null;ui()}
  function move(p,hitObj,resolved){
    const adjacent=picking&&tool==='select'&&!Refine.active&&
      (resolved?.signal||resolved?.measuredFrame)&&!inside(p,picking);
    const next=canPick()&&(!picking||adjacent)&&hitObj?.role==='source'?(resolved||candidate(p,3)):undefined;
    if(hover!==next){hover=next;paint()}
    return !!next||!!(p&&picking&&inside(p,picking));
  }
  function gripAt(p,touch=false){
    if(!picking)return;
    const o={...picking,r:0,px:.5,py:.5};
    return nearGrip(Refine.active?handles(o).slice(0,8):cutHandles(o),p,o,touch);
  }
  function overlay(c,z){
    if(!canPick())return;
    const a=Refine.active?picking:drag?null:hover;
    const target=picking||(!selected.length?null:scaleTarget());
    if(target&&!Refine.active){
      const bar=$('pickbar'),top=cam.y+(current().top+target.y)*z;
      const lower=art.clientHeight-(art.clientWidth<=945?116:75)-bar.offsetHeight;
      bar.classList.toggle('lower',top<bar.offsetHeight+63&&top+target.h*z+9<lower);
      if(target.lift&&drag?.kind==='resize'){
        const title=bar.querySelector('.pickTitle');
        if(title)title.textContent=target.name+' · ≈ '+round(target.w)+' × '+round(target.h);
        if($('pickPercent'))$('pickPercent').value=percent(target);
      }
    }
    if(!a)return;
    c.save();
    if(Refine.active){
      c.fillStyle='#0b0c1290';c.beginPath();c.rect(-10000,-10000,26000,26000);c.rect(a.x,a.y,a.w,a.h);c.fill('evenodd');
    }else{c.fillStyle='#99afff22';Photo.highlight(c,a)}
    c.lineWidth=1.5/z;c.strokeStyle=conflict(a)?'#ffc780':'#adbbff';if(!Refine.active)c.setLineDash([5/z,3/z]);
    c.save();c.translate(a.x+a.w/2,a.y+a.h/2);c.rotate((a.r||0)*Math.PI/180);
    c.strokeRect(-a.w/2,-a.h/2,a.w,a.h);c.restore();
    const o={...a,r:0,px:.5,py:.5};
    if(Refine.active)for(const pt of handles(o).slice(0,8)){
      const k=10/z,x=pt.x-k/2,y=pt.y-k/2;
      c.fillStyle='white';c.fillRect(x,y,k,k);c.strokeRect(x,y,k,k);
    }
    c.restore();
  }
  function grab(base,hitObj,e){
    if(!canPick())return false;
    const {p}=base,b=current(),s=src(b);
    const last=picking;
    const point=gripAt(p,e.pointerType==='touch'),grip=point&&[point.u,point.t];
    if(Refine.active){
      if(grip||inside(p,last))drag={...base,kind:grip?'pick-size':'pick-position',last,grip};
      return true;
    }
    if(!inside(p,s)&&!grip)return false;
    if(!grip&&tool!=='region'&&hitObj?.role!=='source')return false;
    if(tool!=='region')return false;
    hover=null;selected=[];dir=false;
    picking={x:p.x,y:p.y,w:1,h:1,kind:'manual',manual:true};
    drag={...base,kind:'pick-box',last};
    renderInspector();renderTree();ui();paint();return true;
  }
  function adjust(d,p){
    const s=src(current());
    if(d.kind==='pick-size'){
      const [u,v]=d.grip;
      const a=resize({...d.last,r:0,px:.5,py:.5},u,v,p.x-d.p.x,p.y-d.p.y,false);
      picking=normalize(corrected(d.last,a),s.w,s.h);
      if(Refine.active&&(picking.w<3||picking.h<3))picking=d.last;
    }
    if(d.kind==='pick-position'){
      const a=d.last;
      picking=corrected(a,{x:clamp(Math.round(a.x+p.x-d.p.x),0,s.w-a.w),y:clamp(Math.round(a.y+p.y-d.p.y),0,s.h-a.h)});
    }
    if(d.kind==='pick-box'){
      picking=normalize({x:Math.min(d.p.x,p.x),y:Math.min(d.p.y,p.y),w:Math.abs(p.x-d.p.x),h:Math.abs(p.y-d.p.y),kind:'manual',manual:true},s.w,s.h);
    }
    ui();paint();return true;
  }
  function finish(d,cancel){
    if(cancel){picking=d.last;selected=d.origSel}
    else if(picking.w<3||picking.h<3){picking=null}
    if(!cancel&&picking)tool='select';
    sync();
  }
  // Cover pixels before the canvas is resampled. Painting a CSS-sized rect
  // after downscaling leaves a thin echo at fractional zoom levels.
  const bases=new WeakMap();
  function composite(b,source,inspect=false){
    const image=picture(source.src);
    if(!image?.naturalWidth||!b.capture)return;
    // A stationary styled button still covers its original ink. Rebuilding
    // the ground beneath its transparent corners would replace real texture.
    // Filter before caching so moving it and undoing use the right ground.
    const lifted=b.items.filter(o=>{
      const a=o.lift;
      if(!a||o.hidden||!inspect&&a.scene&&Scene.stationary(b,o))return false;
      return !(a.grid&&!a.cover&&o.design?.mode==='pill'&&o.opacity===1&&o.r===0&&
        o.x===a.x&&o.y===a.y&&o.w===a.w&&o.h===a.h);
    });
    if(!lifted.length){bases.delete(image);return}
    const cuts=lifted.map(o=>o.lift);
    // Keep full clean-plate and stencil strings out of the per-frame
    // serialization. Compare them by exact value, never a lossy digest.
    const payloads=[];
    const key=JSON.stringify(cuts,cuts.some(a=>a.scene)?(k,v)=>{
      if(typeof v==='string'&&v.length>1024){payloads.push(v);return null}
      return v;
    }:undefined);
    const prior=bases.get(image);
    if(prior?.key===key&&payloads.length===prior.payloads.length&&
      payloads.every((v,i)=>v===prior.payloads[i]))return prior.canvas;
    const canvas=document.createElement('canvas');
    canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    const c=canvas.getContext('2d',{willReadFrequently:cuts.some(a=>!!a.surface)});c.drawImage(image,0,0);
    c.scale(b.capture.scale,b.capture.scale);patch(c,b,source,lifted);
    const foreground=Surfaces.separate(canvas,cuts,b.capture.scale);
    bases.set(image,{key,payloads,canvas,foreground});return canvas;
  }
  function patch(c,b,source,lifted){
    // The original remains immutable under each reversible cutout.
    for(const o of lifted){
      const a=o.lift;if(a.overlay||a.surface||a.source!==source.id)continue;
      if(a.parentId&&b.items.some(parent=>parent.id===a.parentId&&!parent.hidden))continue;
      if(!a.cover&&(a.scene||a.repair)&&Scene.patch(c,picture(source.src),a,b.capture.scale))continue;
      c.save();c.beginPath();c.rect(a.x,a.y,a.w,a.h);c.clip();
      if(a.photoMask&&!a.cover){
        c.drawImage(Photo.patch(picture(source.src),a,b.capture.scale,a.flat?b.items.filter(o=>o.lift?.flat&&!o.hidden&&o.lift.source===source.id).map(o=>o.lift):[]),a.x,a.y,a.w,a.h);
        c.restore();continue;
      }
      if(a.matte&&!a.cover){
        const cut=AnteMatte.render(picture(source.src),a,b.capture.scale,a.matte,false);
        if(cut)c.drawImage(cut.patch,a.x,a.y,a.w,a.h);
        c.restore();continue;
      }
      if(a.estimated&&a.kind==='button'&&!a.grid&&!a.cover&&!a.repair){
        const s=b.capture.scale,args=[picture(source.src),a.x*s,a.y*s,a.w*s,a.h*s];
        const shade=smoothButton(...args,a.tint!=null)||(a.tabRail&&tabBackground(...args));
        if(shade){c.drawImage(shade.patch,a.x,a.y,a.w,a.h);c.restore();continue}
      }
      if(a.grid&&a.kind==='button'&&!a.cover){
        const s=b.capture.scale,grid=pillBackground(picture(source.src),a.x*s,a.y*s,a.w*s,a.h*s,true);
        if(grid){c.drawImage(grid.patch,a.x,a.y,a.w,a.h);c.restore();continue}
      }
      if(a.inkMask&&!a.cover){
        const ink=InkLift.inspect(a,b);
        if(ink)c.drawImage(ink.canvas,a.x,a.y,a.w,a.h);
        c.restore();continue;
      }
      c.fillStyle=a.fill;c.fillRect(a.x,a.y,a.w,a.h);
      if(a.track&&!a.cover&&!b.items.some(v=>!v.hidden&&Surfaces.contains(v.lift,a)&&v.lift.surface.shape==='track'))
        Surfaces.patchTrack(c,a,picture(source.src),b.capture.scale);
      c.restore();
    }
  }
  // Read the unmodified, full-size perimeter again before taking a control
  // off a subtle grid. Reject high-contrast edges, texture and transparency.
  function pillBackground(img,x,y,w,h,rounded=false){
    if(![x,y,w,h].every(Number.isInteger)||w<12||h<6||x<2||y<2||
       x+w+2>img.naturalWidth||y+h+2>img.naturalHeight||w*h>1600000)return;
    const patch=document.createElement('canvas');
    patch.width=w+4;patch.height=h+4;
    const ctx=patch.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,x-2,y-2,w+4,h+4,0,0,w+4,h+4);
    const data=ctx.getImageData(0,0,w+4,h+4).data,at=(u,v)=>4*((v+2)*(w+4)+u+2);
    const ring=[];
    for(let i=0;i<w;i++)ring.push(at(i,-2),at(i,h+1));
    for(let j=0;j<h;j++)ring.push(at(-2,j),at(w+1,j));
    const counts=new Map();
    let peak=0,key;
    for(const i of ring){
      if(data[i+3]!==255)return;
      const v=data[i]*65536+data[i+1]*256+data[i+2];
      const n=(counts.get(v)||0)+1;counts.set(v,n);
      if(n>peak){peak=n;key=v}
    }
    const base=[key>>16,key>>8&255,key&255];
    const distance=i=>Math.max(...base.map((n,c)=>Math.abs(n-data[i+c])));
    if(peak<ring.length*.52||ring.some(i=>distance(i)>23)){
      // A gently shaded exterior can be interpolated vertically, but
      // only for an already verified capsule with no crossing strokes.
      if(!rounded)return;
      const mean=[0,1,2].map(k=>Math.round(ring.reduce((sum,i)=>sum+data[i+k],0)/ring.length));
      if(ring.some(i=>mean.some((v,k)=>Math.abs(data[i+k]-v)>23)))return;
      const result=ctx.createImageData(w,h),r=h/2;
      for(let u=0;u<w;u++){
        const above=at(u,-2),below=at(u,h+1);
        for(let v=0;v<h;v++){
          const i=4*(v*w+u),f=(v+2)/(h+3);
          for(let k=0;k<3;k++)result.data[i+k]=data[above+k]*(1-f)+data[below+k]*f;
          // Use the same support for the repair and the moving layer.
          // Leave the subtle exterior shadow on the source. Interior
          // lettering may be the color of the backdrop and is still solid.
          const edge=Math.hypot(Math.max(0,r-u-.5,u+.5-w+r),v+.5-r)-r;
          if(edge>1)continue;
          if(edge>=-3){
            const j=at(u,v);
            if(Math.max(Math.abs(data[j]-result.data[i]),Math.abs(data[j+1]-result.data[i+1]),
              Math.abs(data[j+2]-result.data[i+2]))<=24)continue;
          }
          result.data[i+3]=255;
        }
      }
      patch.width=w;patch.height=h;ctx.putImageData(result,0,0);
      return {patch,base:mean,pixels:result.data,rounded:true};
    }
    // Lines that enter and leave along the same axis continue under the
    // source. An isolated blemish on just one side never gets extended.
    const matching=(a,b)=>base.every((_,c)=>Math.abs(data[a+c]-data[b+c])<4)?a:null;
    const xs=Array.from({length:w},(_,u)=>matching(at(u,-2),at(u,h+1)));
    const ys=Array.from({length:h},(_,v)=>matching(at(-2,v),at(w+1,v)));
    const result=ctx.createImageData(w,h);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const x1=xs[u],y1=ys[v],i=4*(v*w+u);
      for(let c=0;c<3;c++){
        const b=base[c],col=x1==null?0:data[x1+c]-b,row=y1==null?0:data[y1+c]-b;
        result.data[i+c]=b+col+row;
      }
      result.data[i+3]=255;
    }
    patch.width=w;patch.height=h;ctx.putImageData(result,0,0);
    return {patch,base,pixels:result.data};
  }
  // A verified hairline frame can sit on a smooth color ramp. Fit the
  // four corners at full resolution, then check the entire outside ring.
  // A crossing stroke or texture must still trigger the normal repair flow.
  // A square arrow touching a display edge has no outside sample on that
  // side. Require a continuous solid frame and agreement on all three
  // visible sides. Extend only a nearly flat field across that missing side.
  function edgeButton(img,x,y,w,h){
    const left=x===0;
    if(![x,y,w,h].every(Number.isInteger)||!left&&x+w!==img.naturalWidth||
       Math.abs(w-h)>2||w<22||w>148||w+2>img.naturalWidth||y<2||y+h+2>img.naturalHeight)return;
    const patch=document.createElement('canvas'),ctx=patch.getContext('2d',{willReadFrequently:true});
    patch.width=w+2;patch.height=h+4;
    ctx.drawImage(img,left?0:x-2,y-2,w+2,h+4,0,0,w+2,h+4);
    const data=ctx.getImageData(0,0,w+2,h+4).data;
    const at=(u,v)=>4*((v+2)*(w+2)+(left?u:w+1-u));
    const close=(i,j,d)=>data[i+3]===255&&data[j+3]===255&&
      Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]))<=d;
    const ink=at(0,0),paper=at(w,h/2|0);
    if(close(ink,paper,20))return;
    let glyphs=0;
    for(let u=0;u<w;u++){
      for(const v of [-1,h]){
        const p=at(u,v);
        if(!close(p,paper,19)||!close(p,at(u,v<0?-2:h+1),5)||u&&!close(p,at(u-1,v),8))return;
      }
      for(let v=0;v<h;v++){
        const p=at(u,v);
        if(data[p+3]!==255)return;
        if(close(p,ink,2))continue;
        if(Math.abs(u+.5-w/2)>w*.35||Math.abs(v+.5-h/2)>h*.35)return;
        glyphs++;
      }
    }
    if(glyphs<6||glyphs>w*h*.27)return;
    for(let v=0;v<h;v++){
      const p=at(w,v);
      if(!close(p,paper,19)||!close(p,at(w+1,v),5)||!close(p,at(w,v-1),8))return;
    }
    patch.width=w;patch.height=h;
    const result=ctx.createImageData(w,h);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=4*(v*w+(left?u:w-1-u)),f=(v+1)/(h+1);
      for(let k=0;k<3;k++){
        const across=a=>data[at(a,-1)+k]*(1-f)+data[at(a,h)+k]*f;
        result.data[i+k]=across(u)+(data[at(w,v)+k]-across(w))*((u+1)/(w+1));
      }
      result.data[i+3]=255;
    }
    ctx.putImageData(result,0,0);
    return {patch,base:Array.from(data.subarray(paper,paper+3)),pixels:result.data,smooth:true};
  }
  function clippedBase(img,a,s){
    const [x,y,w,h]=[a.x,a.y,a.w,a.h].map(v=>v*s);
    if(!a.clipped||![1,2].includes(s)||x<2||y<2||x+w+2>img.naturalWidth||y+h+2>img.naturalHeight||
       w*h>180000||![x,y,w,h].every(Number.isInteger))return;
    const canvas=document.createElement('canvas');canvas.width=w+4;canvas.height=h+4;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,x-2,y-2,w+4,h+4,0,0,w+4,h+4);
    const d=ctx.getImageData(0,0,w+4,h+4).data;
    const same=(i,j)=>d[i+3]===255&&d[j+3]===255&&
      Math.max(Math.abs(d[i]-d[j]),Math.abs(d[i+1]-d[j+1]),Math.abs(d[i+2]-d[j+2]))<=2;
    const at=(u,v)=>4*((v+2)*(w+4)+u+2);
    for(let u=-2;u<w+2;u++){
      if(!same(0,at(u,-2))||!same(0,at(u,-1))||!same(at(-2,h),at(u,h))||!same(at(-2,h+1),at(u,h+1)))return;
    }
    for(let v=0;v<h;v++)for(const u of [-2,-1,w,w+1])if(!same(0,at(u,v)))return;
    return Array.from(d.subarray(0,3));
  }
  function smoothButton(img,x,y,w,h,ramp=false){
    if(x===0||x+w===img.naturalWidth)return edgeButton(img,x,y,w,h);
    if(![x,y,w,h].every(Number.isInteger)||x<2||y<2||w<12||h<6||w*h>1600000||
       x+w+2>img.naturalWidth||y+h+2>img.naturalHeight)return;
    const patch=document.createElement('canvas');
    patch.width=w+4;patch.height=h+4;
    const ctx=patch.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,x-2,y-2,w+4,h+4,0,0,w+4,h+4);
    const src=ctx.getImageData(0,0,w+4,h+4).data;
    const index=(u,v)=>4*(v*(w+4)+u);
    const tl=0,tr=index(w+3,0),bl=index(0,h+3),br=index(w+3,h+3);
    const model=ramp&&Backdrop.ramp(src,w+4,h+4);
    if(ramp&&!model)return;
    const value=model||((u,v,k)=>{
      const f=u/(w+3),g=v/(h+3);
      return (src[tl+k]*(1-f)+src[tr+k]*f)*(1-g)+(src[bl+k]*(1-f)+src[br+k]*f)*g;
    });
    const base=[0,1,2].map(k=>Math.round(value((w+3)/2,(h+3)/2,k)));
    let gentle=false;
    function agrees(u,v,tolerance){
      const i=index(u,v);
      if(src[i+3]!==255)return false;
      let lo=Infinity,hi=-Infinity;
      for(let k=0;k<3;k++){
        const delta=src[i+k]-value(u,v,k);
        if(Math.abs(src[i+k]-base[k])>(ramp?96:18)||Math.abs(delta)>(ramp?5:tolerance))return false;
        lo=Math.min(lo,delta);hi=Math.max(hi,delta);
      }
      if(ramp&&Math.max(-lo,hi)>2.5){
        // A little correlated luminance variation is plausible. A new
        // colored edge cutting through the surround is not.
        if(hi-lo>2)return false;
        gentle=true;
      }
      return true;
    }
    for(let i=0;i<2;i++){
      const tolerance=i?6:3;
      for(let u=i;u<w+4-i;u++)if(!agrees(u,i,tolerance)||!agrees(u,h+3-i,tolerance))return;
      for(let v=i;v<h+4-i;v++)if(!agrees(i,v,tolerance)||!agrees(w+3-i,v,tolerance))return;
    }
    patch.width=w;patch.height=h;
    const result=ctx.createImageData(w,h);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const i=4*(v*w+u);
      for(let k=0;k<3;k++)result.data[i+k]=value(u+2,v+2,k);
      result.data[i+3]=255;
    }
    ctx.putImageData(result,0,0);
    return {patch,base,pixels:result.data,smooth:true,gentle};
  }
  // A rounded outer rail can enter the corners of a rectangular
  // tab crop. Keep those pixels in place only when a flat, fully
  // opaque strip separates every occupied corner from the tab.
  function tabBackground(img,x,y,w,h){
    if(![x,y,w,h].every(Number.isInteger)||x<1||y<1||w<h*1.5||h<18||
       x+w>=img.naturalWidth||y+h>=img.naturalHeight||w*h>1600000)return;
    const patch=document.createElement('canvas');
    patch.width=w+2;patch.height=h+2;
    const ctx=patch.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,x-1,y-1,w+2,h+2,0,0,w+2,h+2);
    const data=ctx.getImageData(0,0,w+2,h+2).data;
    const at=(u,v)=>4*((v+1)*(w+2)+u+1);
    const i=at(w>>1,-1),base=[data[i],data[i+1],data[i+2]];
    const quiet=j=>data[j]===base[0]&&data[j+1]===base[1]&&data[j+2]===base[2];
    const span=Math.floor(h*.2),paper=ctx.createImageData(w,h),pixels=paper.data;
    const occupied=new Map();
    for(let v=-1;v<=h;v++)for(let u=-1;u<=w;u++){
      const j=at(u,v);
      if(data[j+3]!==255)return;
      if(u>=0&&v>=0&&u<w&&v<h){
        const k=4*(w*v+u);
        pixels[k]=base[0];pixels[k+1]=base[1];pixels[k+2]=base[2];pixels[k+3]=255;
      }else if(!quiet(j)){
        if(Math.min(u,w-1-u)+Math.min(v,h-1-v)>=span)return;
        const corner=(u>=w/2?1:0)+(v>=h/2?2:0);
        const distance=Math.min(u,w-1-u)+Math.min(v,h-1-v);
        occupied.set(corner,Math.max(distance,occupied.get(corner)??-2));
      }
    }
    if(!occupied.size||occupied.size>2)return;
    for(const [corner,last] of occupied){
      const point=(a,b)=>[corner&1?w-1-a:a,corner&2?h-1-b:b];
      let split=-1;
      // Two consecutive diagonals exclude an eight-connected stroke.
      for(let d=Math.max(0,last+1);d<span;d++){
        let clear=true;
        for(let t=d;t<=d+1;t++)for(let a=-1;a<=t+1;a++){
          if(!quiet(at(...point(a,t-a))))clear=false;
        }
        if(clear){split=d;break}
      }
      if(split<0)return;
      for(let b=0;b<split;b++)for(let a=0;a<split-b;a++){
        const [u,v]=point(a,b),j=at(u,v);
        pixels.set(data.subarray(j,j+4),4*(w*v+u));
      }
    }
    patch.width=w;patch.height=h;ctx.putImageData(paper,0,0);
    return {patch,base,pixels,smooth:true,tabRail:true};
  }
  function extract(img,a,scale,copy=false){
    const area=document.createElement('canvas'),x=a.x*scale,y=a.y*scale,w=a.w*scale,h=a.h*scale;
    area.width=w;area.height=h;
    const c=area.getContext('2d',{willReadFrequently:true});
    c.drawImage(img,x,y,w,h,0,0,w,h);
    if(a.surface)return Surfaces.cut(area,a,scale);
    // Charge the source patch only to a flat, opaque surround. Lossy
    // captures can have a one-pixel compression fringe even over a uniform
    // fill. Require independent agreement from farther outside that fringe.
    const edge=document.createElement('canvas');edge.width=w+h;edge.height=2;
    const ctx=edge.getContext('2d',{willReadFrequently:true});
    function ring(offset){
      ctx.clearRect(0,0,w+h,2);
      for(const row of [0,1]){
        ctx.drawImage(img,x,row?y+h+offset:y-1-offset,w,1,0,row,w,1);
        ctx.save();ctx.translate(w,row+1);ctx.rotate(-Math.PI/2);
        ctx.drawImage(img,row?x+w+offset:x-1-offset,y,1,h,0,0,1,h);ctx.restore();
      }
      return ctx.getImageData(0,0,w+h,2).data;
    }
    // A verified flat fill also restores from the saved lift color on
    // reload. Keep the full interior opaque even when its letters match
    // the original background. Outside this case use normal repair checks.
    let tangent;
    if(a.tangent&&a.seam&&!a.manual&&!a.correction&&!a.background&&
       [x,y,w,h].every(Number.isInteger)&&x>=2&&y>=2&&w*h<=1600000&&
       x+w+2<=img.naturalWidth&&y+h+2<=img.naturalHeight){
      const crop=document.createElement('canvas');crop.width=w+4;crop.height=h+4;
      const context=crop.getContext('2d',{willReadFrequently:true});
      context.drawImage(img,x-2,y-2,w+4,h+4,0,0,w+4,h+4);
      const base=AnteFaces.flatSeam(context.getImageData(0,0,w+4,h+4).data,w,h,scale,a.seam);
      if(base)tangent={base,smooth:true,flatPill:true};
    }
    const grid=tangent||(a.pill?pillBackground(img,x,y,w,h,a.rounded):
      a.unit==='control'||a.unit==='tab'?smoothButton(img,x,y,w,h)||
        (a.unit==='tab'&&tabBackground(img,x,y,w,h)):null);
    const visible=a.clipped&&clippedBase(img,a,scale);
    const {bg,repair:needsRepair,estimated}=visible?{bg:visible,repair:false,estimated:true}:grid?{bg:grid.base,repair:false,estimated:true}:a.track?{bg:a.track.base.slice(1).match(/../g).map(s=>parseInt(s,16)),repair:false}:surround(ring,w+h);
    const colour=rgb=>'#'+rgb.map(x=>x.toString(16).padStart(2,'0')).join('');
    const data=c.getImageData(0,0,w,h);
    // An extremely thin line can occupy less than two percent of an
    // otherwise flat border. Treat a continuous crossing as a repair
    // even when the surrounding color has a strong majority.
    let crossing=!needsRepair&&a.kind==='button'&&!a.manual&&!a.background&&!a.track&&!a.correction&&
      Backdrop.cornerIsland(data.data,w,h,scale,bg,0,grid?.tabRail?grid.pixels:null,grid?.smooth&&!grid.flatPill?grid.pixels:null,estimated?6:0);
    if(!needsRepair&&!grid&&!visible&&!a.track&&a.kind==='button'&&w>=20&&h>=10&&
        x>=2&&y>=2&&x+w+2<=img.naturalWidth&&y+h+2<=img.naturalHeight){
      const near=ring(0),next=ring(1);
      const stride=4*(w+h);
      for(let k=0;k<stride;k+=4){
        if(Math.max(...bg.map((v,i)=>Math.abs(near[k+i]-v)))<23)continue;
        if(near[k+3]!==255||near[k+stride+3]!==255)continue;
        const matches=(d,j)=>Math.abs(d[j]-near[k])<=3&&Math.abs(d[j+1]-near[k+1])<=3&&
          Math.abs(d[j+2]-near[k+2])<=3&&d[j+3]===255;
        if(!matches(near,k+stride)||!matches(next,k)||!matches(next,k+stride))continue;
        const u=k/4,vertical=u<w;
        const length=vertical?h:w,step=vertical?w:1,start=vertical?u:(u-w)*w;
        let line=true;
        for(let v=0;v<length;v++)if(!matches(data.data,4*(start+step*v))){line=false;break}
        if(line){crossing=true;break}
      }
    }
    const repair=needsRepair||crossing;
    const rim=!repair&&grid?.flatPill&&AnteFaces.unblendRim(data.data,w,h,scale,bg,a.tone);
    let far=0,ink=[255,255,255];
    for(let i=0;i<data.data.length;i+=4){
      const d=data.data,delta=Math.max(Math.abs(bg[0]-d[i]),Math.abs(bg[1]-d[i+1]),Math.abs(bg[2]-d[i+2]));
      if(delta>far){far=delta;ink=[d[i],d[i+1],d[i+2]]}
      if(grid?.flatPill){
        if(rim)continue;
        const u=i/4%w+.5,v=Math.floor(i/4/w)+.5,r=h/2;
        const edge=Math.hypot(Math.max(0,r-u,u-w+r),v-r)-r;
        if(edge>=-1.5&&delta<=2)d[i+3]=0;
        continue;
      }
      if(grid){
        const paper=grid.pixels;
        const change=Math.max(Math.abs(d[i]-paper[i]),Math.abs(d[i+1]-paper[i+1]),Math.abs(d[i+2]-paper[i+2]));
        if(grid.rounded?!paper[i+3]:change<=3)d[i+3]=0;
        continue;
      }
      if(!repair&&delta<=(estimated?3:0))d[i+3]=0;
    }
    // Restore partial coverage for flat text too. A white edge on a black
    // glyph becomes visible when a header is rearranged over a photograph.
    if(!repair&&!a.faint&&!a.manual&&!a.background&&a.kind==='text'&&far>=32)
      Surfaces.unmatte(data.data,(bg[0]<<16)|(bg[1]<<8)|bg[2]);
    if(!repair&&!a.manual&&!a.background&&!a.track&&a.kind==='shape'&&far>=64&&
       Math.min(a.w,a.h)>=8&&Math.max(a.w,a.h)<=48&&a.w<=a.h*2&&a.h<=a.w*2&&AnteMatte.lineIcon(data.data,bg)){
      for(let i=0;i<data.data.length;i+=4){
        const d=data.data;
        if(Math.max(Math.abs(d[i]-bg[0]),Math.abs(d[i+1]-bg[1]),Math.abs(d[i+2]-bg[2]))<=3)d[i+3]=0;
      }
      Surfaces.unmatte(data.data,(bg[0]<<16)|(bg[1]<<8)|bg[2]);
    }
    // enclosed fills opaque holes, which would also flatten the recovered rim.
    if(!repair&&!rim&&a.kind==='button'&&!a.track&&AnteMatte.enclosed(data.data,w,h)==='outline'&&
       (!grid||!grid.rounded)&&far>=60)Surfaces.unmatte(data.data,(bg[0]<<16)|(bg[1]<<8)|bg[2]);
    // Recover real partial coverage instead of carrying a cream fringe when
    // moving the white letters onto a darker fill. Use full-resolution samples.
    if(a.faint&&!repair&&!estimated&&far>=5&&Math.min(...ink)>=253){
      const axis=bg.indexOf(Math.min(...bg)),span=255-bg[axis];
      if(span>=5)for(let i=0;i<data.data.length;i+=4){
        const d=data.data;
        d[i+3]=255*clamp((d[i+axis]-bg[axis])/span,0,1);
        d[i]=d[i+1]=d[i+2]=255;
      }
    }
    if(!repair&&a.background?.surface?.shape==='button')Surfaces.unmatte(data.data,parseInt(a.background.surface.color.slice(1),16));
    if(!repair&&!rim)Backdrop.cleanEdge(a,data.data,w,h,scale,bg);
    if(copy&&repair&&a.signal==='square'){
      const shape=Backdrop.square(img,a,scale);
      if(shape)data.data.set(shape.pixels);
    }
    if(copy&&!rim&&(repair||grid?.flatPill))AnteFaces.clipCopy(a,data.data,w,h);
    c.putImageData(data,0,0);
    if(copy&&a.labelIds&&!Photo.copyLabels(c,img,a,scale))return;
    return {url:area.toDataURL(),ink:colour(ink),fill:colour(bg),repair,crossing,estimated,
      buttonPixels:a.kind==='button'&&!repair?data:null,tabRail:grid?.tabRail,grid:!!grid&&!grid.smooth};
  }
  // The coarse detector sometimes starts on the inner rim of a pill.
  // Refit only a few pixels and require the complete four-sided test
  // again at the original scale before changing any source extent.
  function tintFrame(img,a,s,probe=false){
    if(a.kind!=='button'||a.unit!=='control'&&(a.unit||!a.label)||a.manual||a.correction||a.surface||a.tangent||
       a.background||a.track||a.labelIds||a.clipped||a.faint||(!a.soft&&a.w<1.7*a.h)||
       a.h<18||a.h>114||a.w>524||a.w*a.h*s*s>240000||![1,2].includes(s)||
       ![a.x,a.y,a.w,a.h].every(Number.isInteger))return;
    const words=Photo.candidates();
    // The native outline stencil already limits a hollow capsule to
    // its letters and curved rim. Do not replace it with a fill estimate.
    if(!probe&&a.closed&&a.arc&&a.outlined&&a.label&&Backdrop.outline(img,a,s,words))return;
    if(!a.soft&&!words.some(o=>o.photo==='word'&&o.x>a.x&&o.y>a.y&&o.x+o.w<=a.x+a.w&&o.y+o.h<=a.y+a.h))return;
    const verify=box=>{
      const x=box.x*s,y=box.y*s,w=box.w*s,h=box.h*s;
      if(x<2||y<2||x+w+2>img.naturalWidth||y+h+2>img.naturalHeight)return;
      const model=smoothButton(img,x,y,w,h,true);
      if(!model)return;
      const data=Backdrop.read(img,x,y,w,h).data;
      const evidence={};
      const ink=(!model.gentle&&Backdrop.tint(box,s,data,model.pixels,words))||
        (!a.outline&&Backdrop.material(w,h,s,data,model.pixels,model.gentle,evidence))||
        Backdrop.stroke(box,s,data,model.pixels,words,model.gentle);
      if(!ink||ink.tint>62&&ink.tint!==100||a.outline&&ink.tint!==0){
        if(!probe&&evidence.transmits)return {box,uncertain:true};
        return;
      }
      if(probe)return box;
      const color='#'+model.base.map(c=>c.toString(16).padStart(2,'0')).join('');
      return {box,cut:{url:Backdrop.put(ink.pixels,w,h).toDataURL(),tint:ink.tint,ink:color,fill:color,estimated:true,repair:false}};
    };
    const initial=verify(a);
    if(initial||a.soft)return initial;
    if(!a.measuredFrame&&a.unit==='control'){
      // A neighboring hairline may occupy the larger search area.
      const lateral={...a,x:a.x-1,w:a.w+2};
      const exact=!conflict(lateral)&&verify(lateral);
      if(exact&&!exact.uncertain)return exact;
    }
    const x=(a.x-3)*s,y=(a.y-3)*s,w=(a.w+6)*s,h=(a.h+6)*s;
    if(x<2||y<2||x+w+2>img.naturalWidth||y+h+2>img.naturalHeight)return;
    const model=smoothButton(img,x,y,w,h,true);
    if(!model)return;
    const d=Backdrop.read(img,x,y,w,h).data;
    let l=w,r=0,t=h,b=0;
    for(let i=0;i<d.length;i+=4){
      if(d[i+3]!==255)return;
      if([0,1,2].every(k=>Math.abs(d[i+k]-model.pixels[i+k])<=(model.gentle?7:4)))continue;
      const u=i/4%w,v=Math.floor(i/(4*w));
      l=Math.min(l,u);r=Math.max(r,u+1);t=Math.min(t,v);b=Math.max(b,v+1);
    }
    if(r<=l||b<=t)return;
    const box={...a,x:(x+l)/s,y:(y+t)/s,w:(r-l)/s,h:(b-t)/s};
    if(![box.x,box.y,box.w,box.h].every(Number.isInteger)||
       Math.max(Math.abs(a.x-box.x),Math.abs(a.x+a.w-box.x-box.w),
         Math.abs(a.y-box.y),Math.abs(a.y+a.h-box.y-box.h))>3||conflict(box))return;
    return verify(box);
  }
  // The same flat pixels on two different backgrounds can describe
  // different control colors. Pause only once a move exposes a visible
  // difference. Do not interrupt a move over the original surround.
  const questions=new WeakMap();
  function fillChoice(a){
    const option=questions.get(a);
    if(option&&option.src===src(current())?.src&&option.rev===doc.revision)return option;
  }
  // A square joint and a hand-painted pixel can match exactly on the source.
  // Ask only when the two interpretations produce a visible difference.
  function cornerChoice(img,o,origin){
    const k=o.lift;
    if(o.r||o.design||o.w!==k.w||o.h!==k.h||k.scene.mode==='source')return false;
    const frame=Backdrop.flatFill(img,k,1);
    if(!frame?.ambiguousCorners||origin&&o.src!==frame.render(k.scene.fillOpacity))return false;
    const changed=at=>{
      const x=Math.round(at.x),y=Math.round(at.y);
      if(x<0||y<0||x+k.w>img.naturalWidth||y+k.h>img.naturalHeight)return false;
      const data=Backdrop.read(img,x,y,k.w,k.h).data;
      for(const u of [0,k.w-1])for(const v of [0,k.h-1]){
        if(x+u>=k.x&&x+u<k.x+k.w&&y+v>=k.y&&y+v<k.y+k.h)continue;
        if(frame.base.some((c,j)=>Math.abs(data[4*(v*k.w+u)+j]-c)>16))return true;
      }
      return false;
    };
    return changed(o)&&(!origin||!changed(origin));
  }
  function checkFill(list,pairs){
    const b=current(),s=b.capture?.scale;
    if(!s||list.length!==pairs.length)return;
    const source=src(b),img=source&&picture(source.src);
    if(!img?.naturalWidth)return;
    const pending=[];
    for(let i=0;i<list.length;i++){
      const a=list[i],o=pairs[i][0],k=o.lift;
      if(s===1&&k?.scene?.outline&&cornerChoice(img,o,a.id&&pairs[i][1])){
        pending.push([i,null,true]);continue;
      }
      if((a.id?o.kind!=='image'||o.r||o.design||o.id!==a.id||k?.method!=='suggested':
           a.manual||a.correction||a.labelIds||a.background||a.kind!=='button'||a.unit&&a.unit!=='control')||
         !k||k.cover||k.inkMask||k.tint!=null||k.repair||k.scene||k.clipped||k.surface||k.track||
         k.tabRail||k.matte||k.parentId||o.w!==k.w||o.h!==k.h)continue;
      const hint={},fill=Backdrop.flatFill(img,k,s,hint),base=fill?.base||hint.base;
      if(!base)continue;
      const x=Math.round(o.x*s),y=Math.round(o.y*s),w=k.w*s,h=k.h*s;
      if(x<0||y<0||x+w>img.naturalWidth||y+h>img.naturalHeight)continue;
      const d=Backdrop.read(img,x,y,w,h).data;
      let tested=0,different=0;
      for(let v=0;v<h;v+=s)for(let u=0;u<w;u+=s){
        if(fill&&!fill.mask[v*w+u]||x+u>=k.x*s&&x+u<(k.x+k.w)*s&&y+v>=k.y*s&&y+v<(k.y+k.h)*s)continue;
        const p=4*(v*w+u);
        tested++;
        if(Math.max(Math.abs(base[0]-d[p]),Math.abs(base[1]-d[p+1]),Math.abs(base[2]-d[p+2]))>16)different++;
      }
      if(different>=Math.max(tested*.35,k.w*k.h*.04)){
        // A layer may already have moved over its original surface.
        // Reconstruct it only while its art still matches the source.
        if(a.id){
          const clean=extract(img,{...k,unit:k.estimated?'control':null,pill:k.grid},s);
          if(!clean||clean.repair||o.src!==clean.url||o.fill!==clean.ink)continue;
        }
        pending.push([i,fill]);
      }
    }
    // Rolling a gesture back replaces every real layer object.
    // Attach the question to the restored selection, not the old copy.
    if(pending.length)return refs=>{
      for(const [i,fill,corners] of pending)questions.set(refs[i],{src:source.src,rev:doc.revision,fill,corners});
      return refs[pending[0][0]];
    };
  }
  const liftColor=rgb=>'#'+rgb.map(z=>z.toString(16).padStart(2,'0')).join('');
  // The generic mark matte cannot preserve separate ink between words.
  // Test the native columns against their top and bottom paper samples
  // before letting it replace a declined flat matte.
  function occupiedGap(img,a,s){
    const h=a.h*s;
    return a.wordGaps.some(([l,r])=>{
      const w=(r-l)*s,d=Backdrop.read(img,(a.x+l)*s,a.y*s,w,h).data;
      for(let x=1;x<w-1;x++)for(let y=1;y<h-1;y++){
        const t=y/(h-1),i=4*(y*w+x);
        for(let k=0;k<3;k++){
          const col=4*x+k;
          if(Math.abs(d[i+k]-((1-t)*d[col]+t*d[col+4*(h-1)*w]))>8)return true;
        }
      }
      return false;
    });
  }
  function quietLink(img,a,s){
    const w=a.w*s,h=a.h*s;
    const d=Backdrop.read(img,a.x*s,a.y*s,w,h).data;
    const pixels=new Uint32Array(d.buffer,d.byteOffset,d.length/4);
    if(d[3]!==255)return false;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      if(v>=s&&v<h-s&&u===s)u=w-s;
      if(pixels[v*w+u]!==pixels[0])return false;
    }
    return true;
  }
  function makeCut(a,preview=false,quiet=false,copy=false){
    const b=current(),s=src(b);
    if(!a||!s||a.w<3||a.h<3)return;
    if(!preview&&conflict(a)){ui();$('pickbar').querySelector('button')?.focus();return}
    const img=picture(s.src);if(!img.naturalWidth)return;
    if(a.photo){
      // A warning should not break the original photo subject identity.
      // Copies and the reviewed preview still use its actual silhouette.
      const cut=Photo.cut(a.roughStrip||a,b,img);
      if(!cut&&!quiet)toast('Could not isolate these pixels. Choose Pixels to draw around them.');
      return cut;
    }
    if(a.labelIds&&!Photo.labelMembers(a,b))return;
    if(a.nearLine&&!a.manual&&!a.correction&&!a.labelIds&&a.kind==='group'&&!a.surface&&!a.background){
      const {x,y,w,h}=a.nearLine,n=b.capture.scale;
      const data=Backdrop.read(img,x*n,y*n,w*n,h*n).data;
      const layer=AnteRows.linkInk({x,y,w,h,data},n,true),r=layer?.frame;
      if(r&&r.x-1===a.x&&r.y-1===a.y&&r.w+2===a.w&&r.h+2===a.h){
        const url=Backdrop.put(layer.pixels,a.w*n,a.h*n).toDataURL();
        const lift={source:s.id,method:'suggested',kind:a.kind,x:a.x,y:a.y,w:a.w,h:a.h,
          fill:liftColor(layer.base),repair:false,estimated:true};
        return object('image',a.name,a.x,a.y,a.w,a.h,{src:url,fill:liftColor(layer.ink),stretch:true,lift});
      }
    }
    if(a.strokeBox||a.solidBox){
      const edge=Backdrop.stackLayer(img,a,b.capture.scale);
      if(!edge||a.strokeBox&&!edge.outline)return;
      const lift={source:s.id,method:'suggested',kind:'button',x:a.x,y:a.y,w:a.w,h:a.h,
        fill:liftColor(edge.base),repair:false,estimated:true};
      if(edge.outline)lift.scene={mode:'photo',stencil:Photo.encode(edge.mask),fillOpacity:0,outline:true};
      const url=edge.outline?edge.render(0):Backdrop.put(edge.pixels,edge.w,edge.h).toDataURL();
      return object('image',a.name,a.x,a.y,a.w,a.h,{src:url,fill:liftColor(edge.face||edge.base),stretch:true,lift});
    }
    const hit=a,separated=tintFrame(img,a,b.capture.scale);
    if(separated)a=separated.box;
    else{
      const exact=Backdrop.flatBox(img,a,b.capture.scale);
      if(exact&&!conflict(exact))a=exact;
    }
    let cut=separated?.cut||extract(img,a,b.capture.scale,copy);
    if(!cut)return;
    if(cut.repair&&!separated&&a.kind==='button'&&a.unit==='control'&&!a.manual&&!a.surface&&!a.background&&
       !a.track&&!a.correction&&!a.labelIds&&!a.clipped&&!a.faint){
      const s=b.capture.scale;
      for(const pad of [1,2]){
        const full={...a,x:a.x-pad,y:a.y-pad,w:a.w+pad*2,h:a.h+pad*2};
        if(full.x<2||full.y<2||(full.x+full.w+2)*s>img.naturalWidth||(full.y+full.h+2)*s>img.naturalHeight||conflict(full))continue;
        const expanded=extract(img,full,s,copy);
        if(expanded&&!expanded.repair&&!Backdrop.splitControl(img,full,s)){a=full;cut=expanded;break}
      }
    }
    if(cut.repair&&a.kind==='text'&&!a.manual&&!a.surface&&!a.background&&!a.faint&&
        !a.track&&!a.correction&&a.w<=260&&a.h<=40&&b.capture.scale===1){
      const full=AnteRows.inkEdge(a,Photo.sample({x:a.x-2,y:a.y-2,w:a.w+4,h:a.h+4}));
      if(full&&!conflict(full)){
        const expanded=extract(img,full,b.capture.scale);
        if(!expanded.repair){a=full;cut=expanded}
      }
    }
    const surface=a.surface?{...a.surface,neighbors:[...new Set(status().regions.filter(v=>v.surface&&v!==a).map(v=>v.surface.color))].slice(0,40)}:null;
    const o=object('image',a.name||kindName[a.kind]+' cutout',a.x,a.y,a.w,a.h,{src:cut.url,fill:cut.ink,stretch:true,
      lift:{...(surface?{surface}:{}),...(a.clipped?{clipped:true}:{}),...(a.track?{track:a.track}:{}),...(cut.estimated?{estimated:true}:{}),...(cut.grid?{grid:true}:{}),...(cut.tabRail?{tabRail:true}:{}),source:s.id,method:a.manual?'manual':'suggested',kind:a.kind,x:a.x,y:a.y,w:a.w,h:a.h,fill:cut.fill,repair:cut.repair}});
    if(a.unit==='card'&&a.background?.shadow&&!cut.repair)o.lift.shadowPad=a.background.surface.pad;
    if(cut.buttonPixels)AnteButtonFit.seed(o,cut,b.capture.scale);
    if(!copy&&(hit.overlap||hit.nearLine||hit.checkLink&&!quietLink(img,hit,b.capture.scale)||
        fillChoice(hit)||separated?.uncertain||Backdrop.splitControl(img,a,b.capture.scale))){
      o.lift.repair=true;return o;
    }
    if(a.menuFace&&!cut.crossing){
      const glass=Backdrop.roundMenu(img,a,b.capture.scale);
      if(glass){
        o.src=glass.render(glass.opacity);
        Object.assign(o.lift,{scene:{mode:'photo',stencil:Photo.encode(glass.mask),fillOpacity:glass.opacity},
          estimated:true,repair:false});
        return o;
      }
    }
    // A flat logo or menu can contain many independent pigments. The
    // photo estimator can reconstruct those colors in the vacated area.
    // Require identical pixels all around the artwork at native scale
    // and store the verified solid fill using the ordinary lift format.
    if(a.kind==='group'&&(a.captioned||a.stripIcon||a.menu&&a.rowLabel&&!a.etched)&&!a.manual&&
       !a.background&&!a.surface&&!a.correction&&!cut.crossing&&!a.labelIds){
      const layer=AnteMatte.render(img,a,b.capture.scale,'flatGroup');
      if(layer){
        o.src=layer.url;o.fill=layer.ink;
        Object.assign(o.lift,{fill:layer.fill,repair:false,estimated:true});
        return o;
      }
      if(a.captioned||a.stripIcon){o.lift.repair=true;return o}
    }
    if(cut.tint!=null){
      o.lift.tint=cut.tint;
      if(a.restoredId&&!b.items.some(v=>v.id===a.restoredId))o.id=a.restoredId;
      return o;
    }
    if(a.signal==='disk'&&a.halo){
      const edge=Backdrop.floating(img,a,b.capture.scale);
      if(edge){
        o.src=Backdrop.put(edge.pixels,edge.w,edge.h).toDataURL();
        Object.assign(o.lift,{scene:{mode:'photo',stencil:Photo.encode(edge.mask)},estimated:true,repair:false});
        return o;
      }
      // A conflicting edge at native resolution requires a preview.
      o.lift.repair=true;
      return o;
    }
    // An ambiguous texture keeps the original warning and copy option.
    // Never promote a manual rectangle or a user-adjusted mask.
    if(!a.labelIds&&!cut.crossing&&!a.manual&&!a.background&&!a.surface&&!a.track&&!a.correction&&!a.faint&&!a.pill){
      const compact=!cut.repair&&!a.tangent&&!a.halo&&!a.clipped&&!a.outlined&&!a.ring&&
        !a.pageInk&&!a.etched&&!cut.grid&&!cut.tabRail&&Math.max(a.w,a.h)<=56&&
        (a.unit==='icon'&&a.kind==='button'||a.unit==='symbol'&&a.kind==='group');
      let method=a.unit==='navigation'||a.unit==='symbol'?(a.etched||(a.ring?'disk':'mark')):
        !cut.repair&&!(compact&&cut.estimated)?null:a.kind==='button'?'panel':a.kind==='text'?'letters':null;
      let layer;
      if(method==='mark'&&compact&&!a.rowLabel&&!a.menu&&
         (a.signal==='chevron'||a.signal==='ink'||a.signal==='close')){
        layer=AnteMatte.render(img,a,b.capture.scale,'thinInk');
        if(layer)method='thinInk';
      }
      if(method==='mark'&&a.rowLabel&&!a.clipped&&!a.halo&&!a.ring&&!a.outlined&&
         !a.etched&&!a.menu&&!cut.grid&&!cut.tabRail&&!a.pageInk){
        const evidence=a.fullSymbol?'flatSymbol':'flatMark';
        layer=AnteMatte.render(img,a,b.capture.scale,evidence);
        if(layer)method=evidence;
      }
      // A lettering-only fallback can strand a colored emblem. Keep the
      // whole wordmark for review if a full-color matte is unavailable.
      if(!layer&&(a.wholeInk||a.wordGaps&&occupiedGap(img,a,b.capture.scale))){
        o.lift.repair=true;return o;
      }
      if(!layer&&method)layer=AnteMatte.render(img,a,b.capture.scale,method,true,compact&&cut.estimated);
      if(layer){
        o.src=layer.url;
        if(method!=='panel')o.fill=layer.ink;
        Object.assign(o.lift,{matte:method,estimated:true,repair:false});
        if(method==='flatMark'&&a.wordGaps)o.lift.wordGaps=a.wordGaps.map(pair=>pair.slice());
        return o;
      }
      if(compact&&!cut.estimated)o.src=Photo.flatIcon(img,a,b.capture.scale)||o.src;
    }
    const rim=a.outlined&&!a.rounded&&a.rimWidth&&a.measuredFrame;
    if((cut.repair||rim)&&!cut.crossing&&a.kind==='button'){
      if(!rim&&Backdrop.solid(img,a,b.capture.scale))
        Object.assign(o.lift,{scene:{mode:'photo'},estimated:true,repair:false});
      else{
        const edge=Backdrop.outline(img,a,b.capture.scale,Photo.candidates());
        if(edge){
          o.src=Backdrop.put(edge.pixels,edge.w,edge.h).toDataURL();
          Object.assign(o.lift,{scene:{mode:'photo',stencil:Photo.encode(edge.mask)},estimated:true,repair:false});
        }else if(rim)o.lift.repair=true;
      }
    }
    if(a.kind==='text'&&cut.repair&&!a.manual&&!a.background){
      const ink=InkLift.inspect(a,b);
      if(ink)InkLift.separate(o,ink);
    }
    if(a.restoredId&&!b.items.some(o=>o.id===a.restoredId))o.id=a.restoredId;
    return o;
  }
  function lift(){
    const b=current(),o=makeCut(picking);if(!o)return;
    if(o.lift.surface){
      const slot=b.items.findIndex(v=>v.role!=='source'&&(!v.lift?.surface||Surfaces.contains(o.lift,v.lift)));
      b.items.splice(slot<0?b.items.length:slot,0,o);
    }else Photo.insert(b.items,o,picking.labelIds);
    picture(o.src);selected=[o.id];picking=hover=null;tool='select';ui();return o;
  }
  function act(id){
    const a=picking,s=src(current());
    if(id==='smaller'||id==='larger'){
      const o=scaleTarget();if(o)scaleTo(clamp(percent(o)+(id==='smaller'?-10:10),1,1000),id);
      return;
    }
    if(id==='original')id='restore';
    if(id==='repair'){rightOpen=true;if(compact.matches)leftOpen=false;sync();return}
    if(id==='restore'){edit(()=>{current().items=current().items.filter(o=>!o.lift||!selected.includes(o.id)||o.lock);selected=[]});return}
    if(id==='disable'){disabled=!disabled;if(disabled)stop();clear();sync();return}
    if(id==='edit'||id==='type'){
      if(a)return TypeEditor.flat(a,null,'line');
      const o=editable()[0];if(!o?.lift||o.lift.surface)return;
      if(o.kind==='text')return TypeEditor.open(o);
      return TypeEditor.replace(o);
    }
    if(!a||!s)return;
    if(id==='ink'){
      const ink=InkLift.inspect(a);if(!ink||conflict(a))return;
      edit(()=>{
        const o=lift();if(!o)return;
        InkLift.separate(o,ink);
        picture(o.src);
      });
      toast('Estimated lettering and background. Compare with the original or undo.');art.focus();return;
    }
    if(id==='lift'){edit(()=>lift());if(!picking)art.focus();return}
    if(id==='adjust')return beginAdjustment();
    if(id==='frame')return Refine.frame();
    if(id==='apply'||id==='cancel'){
      const result=Refine.close(id==='apply');
      if(!result)return;
      const pending=recovery;recovery=null;
      picking=pending&&id==='cancel'?pending.selection:result;
      if(pending&&id==='apply'){
        const b=current();
        if(!b.items.includes(pending.old)||pending.old.lock){sync();return}
        edit(()=>{b.items=b.items.filter(o=>o!==pending.old)});
      }else sync();
      return;
    }
    if(id==='recover'||id==='show'){
      const old=conflict(a);
      if(!old)return;
      if(old.lock||id==='show'){
        clear();selected=[old.id];rightOpen=true;if(compact.matches)leftOpen=false;sync();return;
      }
      // Preview the original pixels without a write. Cancel retains the
      // earlier cut and undo history. Apply only restores the named cut.
      const name=old.name===kindName[old.lift.kind]+' cutout'?'':old.name;
      recovery={old,selection:a};
      picking=corrected(a,{kind:a.kind==='manual'?old.lift.kind:a.kind,name:a.name||name,restoredId:old.id});
      beginAdjustment();return;
    }
    if(id==='background'){
      const parent=Surfaces.parent(status().regions,a);
      if(parent&&!conflict(parent))picking={...parent};
    }
    if(id==='all'&&a.surface?.shape==='card'){
      const full=wholeCard(a);
      if(full===a)toast('The card overlaps another edit. Its background is still selectable.');
      else picking=full;
    }else if(id==='all'&&a.surface){
      const {x,y,w,h}=a;
      const full=status().regions.find(o=>o.backdrop&&o.x===x&&o.y===y&&o.w===w&&o.h===h);
      picking=full?{...full}:{x,y,w,h,kind:'group',name:'Circle with contents',background:a};
    }
    if(id==='label'&&a.label)picking={...a.label,kind:'text',background:a.backdrop};
    if(id==='segment'&&a.segment)picking={...a.segment,background:a.backdrop};
    if(id==='split'&&a.group)picking=a.group[0];
    if(id==='reject'){
      if(a.signal||a.measuredFrame){
        if(activeRef!==rejectedRef){rejectedRef=activeRef;rejected=[]}
        rejected.push({x:a.x,y:a.y,w:a.w,h:a.h,kind:a.kind});
        if(rejected.length>64)rejected.shift();
      }
      const entry=status();
      entry.regions=entry.regions.filter(r=>r.x!==a.x||r.y!==a.y||r.w!==a.w||r.h!==a.h);
      picking=null;
    }
    ui();paint();
  }
  return {refresh,makeCut,fillChoice,checkFill,wholeCard,shadowCard,clear,move,gripAt,foreground:source=>bases.get(picture(source.src))?.foreground,resume:a=>{picking=a},grab,adjust,finish,overlay,composite,act,status,candidate,component,boxControls,iconPair,symbolRow,floatingBar,conflict,browse,startBox,
    get pending(){return picking},get recovering(){return recovery?.old},get disabled(){return disabled}};
})();
