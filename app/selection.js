'use strict';
// Treat pending pixel regions and real layers as separate members of a selection.
// No capture layer is created until a transform crosses the drag threshold.
const Select = (()=>{
  let extra=[],owner=null,signature='',cycle=null,multi=false;
  const noLayers='No layers found. Drag around more of each item or try Pixels.';
  const keys=a=>[a.x,a.y,a.w,a.h,a.kind,a.surface?.shape].join('/');
  const same=(a,b)=>a.id||b.id?a.id===b.id:keys(a)===keys(b);
  const pickable=o=>o.role!=='source'&&!o.hidden&&!o.lock&&!attached(o)&&(!o.direction||marks);
  const frame=a=>a.id?projected(a):{...a,px:.5,py:.5,r:a.r||0};
  const rect=a=>bounds([frame(a)]);
  const within=(p,b)=>p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h;
  const intersects=(a,b)=>a.x<b.x+b.w&&a.y<b.y+b.h&&a.x+a.w>b.x&&a.y+a.h>b.y;
  const contains=(a,b)=>a.x<=b.x&&a.y<=b.y&&a.x+a.w>=b.x+b.w&&a.y+a.h>=b.y+b.h;
  const enabled=()=>!before&&!inlineLayer&&!Refine.active&&['select','inside','group'].includes(tool);
  // A reverse marquee can start partway through a small control.
  // Show one excluded neighbor and let the user opt in. The automatic
  // selection, including strict enclosure, keeps its normal threshold.
  let edgeOption;
  function skimmed(r,pool,found){
    if(!found.length||found.length>24||pool.length>640)return;
    let pick;
    for(const a of pool){
      if(a.surface||a.background||a.manual||a.w>420||a.h>94||
         !(a.unit==='symbol'||a.unit==='control'||a.kind==='button'))continue;
      const box=a.rowLabel||a;
      if(!intersects(r,box)||covered(r,box))continue;
      const w=Math.min(r.x+r.w,box.x+box.w)-Math.max(r.x,box.x);
      const h=Math.min(r.y+r.h,box.y+box.h)-Math.max(r.y,box.y);
      if(w*h<.35*box.w*box.h||found.some(o=>intersects(a,o.id?rect(o):o)))continue;
      if(pick&&!same(pick,a))return;
      pick=a;
    }
    return pick;
  }
  // Some icons exist only after measuring the whole row. A clipped
  // marquee can miss the evidence needed to identify them. At release,
  // look for one extra end mark in a slightly wider view. Never replace
  // or expand the actual selection without an explicit click.
  function edgeAtRelease(d){
    if(!d.offer||d.edgeGeneration!==Photo.generation||Picker.disabled||Photo.waiting)return;
    if(d.edge)return d.edge;
    const cap=current().capture,r=d.rect,list=d.matches;
    if(!cap||!r||r.y>135||r.h<8||r.h>68||r.w<40||r.w<r.h*2||
       !d.pool||d.pool.length>180||!list.length||list.length>5||
       list.some(a=>a.id||a.manual||a.background||a.surface||a.correction||a.roughStrip))return;
    const x=Math.max(0,r.x-24),y=Math.max(0,r.y-8);
    const wider=fromBox({x,y,w:Math.min(cap.width,r.x+r.w+24)-x,h:Math.min(cap.height,r.y+r.h+8)-y});
    if(wider.length!==list.length+1)return;
    // A little more space can reveal the clear margin around a text
    // logo. Keep the original lettering and only match that margin
    // when every edge agrees and there is exactly one counterpart.
    for(const a of list){
      const match=wider.filter(o=>same(o,a)||!a.unit&&a.kind==='text'&&o.unit==='symbol'&&
        !o.menu&&o.rowLabel&&a.w>=40&&a.w>a.h*2&&Math.abs(o.x-a.x)<=3&&Math.abs(o.y-a.y)<=3&&
        Math.abs(o.x+o.w-a.x-a.w)<=3&&Math.abs(o.y+o.h-a.y-a.h)<=3);
      if(match.length!==1)return;
      wider.splice(wider.indexOf(match[0]),1);
    }
    const mark=wider[0];
    if(!mark||mark.id||mark.unit!=='symbol'||mark.manual||mark.surface||mark.roughStrip||
       mark.background||mark.correction||mark.w>50||mark.h>50||mark.w<4||mark.h<6||
       list.some(a=>intersects(a,mark))||Picker.conflict(mark))return;
    const box=mark.rowLabel||mark;
    const horizontal=Math.min(r.x+r.w,box.x+box.w)-Math.max(r.x,box.x);
    const vertical=Math.min(r.y+r.h,box.y+box.h)-Math.max(r.y,box.y);
    if(horizontal<Math.min(4,box.w*.5)||horizontal<box.w*.18||horizontal>=box.w||
       vertical<box.h*.5||!list.some(a=>Math.abs(a.y+a.h/2-box.y-box.h/2)<=Math.max(a.h,box.h)*.5))return;
    return mark;
  }
  function neighbor(list){
    if(!edgeOption||multi||tool!=='select')return;
    const {capture,revision,items,a}=edgeOption;
    if(current().capture!==capture||doc.revision!==revision||Picker.disabled||
       edgeOption.generation!==Photo.generation||
       list.length!==items.length||!list.every((o,i)=>o===items[i])||Picker.conflict(a)){
      edgeOption=null;return;
    }
    return a;
  }
  function includeEdge(){
    const list=members(),a=neighbor(list);
    if(a&&!drag&&enabled()&&!list.some(o=>intersects(a,o.id?rect(o):o)))assign([...list,a]);
  }
  let preview;
  function previewLayer(o){
    if(preview?.item===o)return;
    preview=o?{board:current(),item:o}:null;
    paint();
  }
  // Prepare text and measured frames in short slices while the user reviews the
  // selection. They are disposable previews. No artwork, history or
  // global image cache is changed until the entire move has been accepted.
  let batch;
  const measuredBox=a=>a.kind==='button'&&(a.strokeBox||a.solidBox)&&!a.track&&!a.labelIds&&!a.surface&&!a.clipped;
  const simple=a=>(a.kind==='text'&&(!a.photo||a.photo==='word')||measuredBox(a))&&
    !a.manual&&!a.background&&!a.correction&&!a.originalMark&&!a.parentButton;
  const stamp=a=>keys(a)+'/'+a.leftLimit+'/'+a.rightLimit+'/'+!!a.strokeBox+'/'+!!a.solidBox;
  function prepare(list,gesture,staged){
    if(!gesture)batch=null;
    const board=current(),capture=board.capture;
    if(!capture||list.length<32&&!list.some(measuredBox)||list.length>1200||Photo.waiting||Picker.disabled)return;
    // Use the intervals between marquee events. Dragging back over an
    // earlier area reuses its candidates. Changes to the final rectangle
    // are always resolved again, including after a reversal.
    // A completed cut belongs to one capture and recognition generation.
    const valid=job=>job?.board===board&&job.rev===doc.revision&&job.generation===Photo.generation&&
      job.source===board.items[0]?.src&&job.capture===board.capture;
    if(!valid(staged))staged=null;
    const job=(valid(gesture?.batch)?gesture.batch:null)||{board,rev:doc.revision,source:board.items[0].src,capture,generation:Photo.generation,
      // Only completed cuts transfer to the next job. Charging the
      // remaining queue again could starve the released selection.
      cuts:staged?.cuts||new WeakMap(),queue:[],seen:new WeakSet(),
      pixels:staged?.prepared||0,prepared:staged?.prepared||0};
    if(gesture)gesture.batch=job;
    else {job.list=extra;batch=job}
    // Account for the actual crop. A small OCR word typically needs
    // two points per side, while a large word may need more than four.
    const pixelsFor=a=>a.photo==='word'?Photo.cropPixels(a,board):(a.w+8)*(a.h+8)*capture.scale**2;
    for(const a of list){
      if(a.id||job.seen.has(a)||job.cuts.has(a)||!simple(a)||a.w*a.h>(measuredBox(a)?45000:14000))continue;
      const cost=pixelsFor(a);
      if(job.queue.length>=1200)break;
      if(cost+job.pixels>1600000)continue;
      job.pixels+=cost;job.queue.push(a);job.seen.add(a);
    }
    if(job.running||!job.queue.length)return;
    function slice(){
      if(!valid(job)||board!==current()||!enabled()||
         document.hidden||Picker.disabled||Photo.waiting)return;
      // While the same selection is pressed but stationary there is
      // still time for a short slice. Never reuse it across actual moves.
      const pressed=drag?.kind==='selection'&&!drag.moved&&drag.mode==='move'&&drag.has;
      if(gesture?drag!==gesture:
        drag&&!pressed||job!==batch||job.list!==extra||signature!==selected.join(','))return;
      const until=performance.now()+(gesture?4:6);
      do{
        const a=job.queue.pop();
        try{
          const cut=Picker.makeCut(a,true,true);
          if(cut){
            const image=new Image();
            image.src=cut.src;
            job.cuts.set(a,{cut,image,key:stamp(a)});
            job.prepared+=pixelsFor(a);
          }
        }catch{
          // A speculative crop may exceed the available canvas memory.
          // Release this batch and leave the normal move checks in charge.
          job.queue.length=0;job.running=false;
          if(batch===job)batch=null;
          return;
        }
      }while(job.queue.length&&performance.now()<until);
      if(job.queue.length)setTimeout(slice,1);
      else job.running=false;
    }
    job.running=true;setTimeout(slice,0);
  }
  function reset(){edgeOption=null;batch=null;extra=[];owner=null;cycle=null;preview=null;multi=false}
  function toggleMulti(){edgeOption=null;multi=!multi;preview=null;paint()}
  function pending(){
    if(owner!==current()||signature!==selected.join(',')||!enabled())extra=[];
    return extra.length?extra:Picker.pending?[Picker.pending]:[];
  }
  function members(){return [...chosen().filter(pickable),...pending()]}
  function assign(list,staged,edge){
    edgeOption=null;preview=null;
    list=list.filter(child=>!child.id||!list.some(a=>a.id?
      child.lift?.parentId===a.id:Photo.canParent(a,child)));
    const pixels=list.filter(a=>!a.id);
    if(!list.length)multi=false;
    else if($('toast').textContent===noLayers)$('toast').classList.remove('show');
    selected=list.filter(a=>a.id).map(a=>a.id);
    if(!enabled())tool='select';
    Picker.clear();
    if(list.length===1&&pixels.length===1)Picker.resume(pixels[0]);
    extra=list.length>1?pixels:[];
    owner=current();signature=selected.join(',');
    if(edge&&list.length)edgeOption={items:[...list],capture:current().capture,revision:doc.revision,generation:Photo.generation,a:edge};
    prepare(extra,null,staged);
    dir=!!list.length&&list.every(a=>a.direction);
    $('pickAnnouncement').textContent=list.length===1?(list[0].name||list[0].kind)+' selected':list.length+' selected';
    sync();
  }
  function toggle(list,a){
    if(list.some(t=>same(t,a)))return list.filter(t=>!same(t,a));
    // Don't punch overlapping rectangles in the same bitmap. A child
    // replaces its parent unless the latter is a separable surface.
    return [...list.filter(t=>a.id||t.id||!intersects(a,t)||Surfaces.contains(t,a)||Surfaces.contains(a,t)),a];
  }
  // Add more is a selection-only gesture. A second box can overlap the
  // first one. Keep existing hits and never cut the same pixels twice.
  function extend(old,hits){
    const ids=new Set(old.filter(a=>a.id).map(a=>a.id));
    const regions=new Set(old.filter(a=>!a.id).map(keys));
    const additions=hits.filter(a=>a.id?!ids.has(a.id):!regions.has(keys(a)));
    if(!additions.length)return old;
    const pixels=additions.filter(a=>!a.id);
    return old.filter(o=>o.id||!pixels.some(a=>intersects(a,o)&&
      !Surfaces.contains(a,o)&&!Surfaces.contains(o,a))).concat(additions);
  }
  function candidates(){
    if(!current().capture||Picker.disabled)return [];
    return [...Photo.candidates(),...Picker.status().regions.filter(a=>!Photo.broad(a))].filter(a=>!Picker.conflict(a));
  }
  // The marquee has the same meaning whether started in empty space
  // or with Group. Require 55% of the area, which also covers a majority
  // on both axes.
  // Option still requests exact enclosure and Inside still prefers words.
  function covered(a,b){
    const w=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x);
    const h=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);
    if(w<=0||h<=0||w*h<.5*b.w*b.h)return false;
    if(w*h>=.55*b.w*b.h)return true;
    // A subpixel pointer release at low zoom can contain the center of
    // the last required pixel. Count whole pixel centers for small
    // integer-bounded marks. Never promote less than half of a layer.
    if(Math.max(b.w,b.h)>(b.unit==='control'?64:32)||![b.x,b.y,b.w,b.h].every(Number.isInteger))return false;
    const cols=Math.min(Math.round(a.x+a.w),b.x+b.w)-Math.max(Math.round(a.x),b.x);
    const rows=Math.min(Math.round(a.y+a.h),b.y+b.h)-Math.max(Math.round(a.y),b.y);
    return cols*rows>=.55*b.w*b.h;
  }
  const visibleWords=new WeakMap();
  // A measured icon pair can miss the threshold at a corner even when
  // both axes clearly cross the center. Limit that allowance to compact
  // menus in a corroborated pair. A graze or half-width icon stays out.
  function iconCovered(r,a,strict){
    if(strict)return contains(r,a);
    const b=a.rowLabel||a;
    if(covered(r,b))return true;
    if(!(a.menu||a.signal==='dots')||b.w>40||b.h>40)return false;
    const w=Math.min(r.x+r.w,b.x+b.w)-Math.max(r.x,b.x);
    const h=Math.min(r.y+r.h,b.y+b.h)-Math.max(r.y,b.y);
    return w>=b.w*.55&&h>=b.h*.55&&w*h>=b.w*b.h*.5;
  }
  function includesWord(r,a){
    if(a.photo!=='word'||!a.line||a.w>260||a.h>48||a.w<10||a.w>r.w||
        !within({x:a.x+a.w/2,y:a.y+a.h/2},r))return false;
    if(!visibleWords.has(a)){
      const crop=Photo.sample(a);
      visibleWords.set(a,crop&&AnteRows.visibleWord(crop));
    }
    const ink=visibleWords.get(a);
    return ink&&covered(r,ink);
  }
  function iconRow(r,targets){
    const cap=current().capture;
    if(!cap||Picker.disabled||r.w<34||r.w>660||r.h<10||r.h>74||r.w<r.h*1.3||
      targets.length>2||targets.some(a=>a.unit||a.kind==='button'||a.surface||
        a.photo==='word'&&/[\p{L}\p{N}]{2}/u.test(Photo.guess(a))))return [];
    const x=Math.max(0,Math.floor(r.x)-12),y=Math.max(0,Math.floor(r.y)-10);
    const w=Math.min(cap.width,Math.ceil(r.x+r.w)+12)-x;
    const h=Math.min(cap.height,Math.ceil(r.y+r.h)+10)-y;
    const crop=Photo.sample({x,y,w,h});
    if(!crop)return [];
    const known=AnteRows.controls(crop);
    const row=known.length?known:AnteRows.symbols(crop);
    if(row.length<2){
      const pair=Picker.iconPair(r);
      if(pair.length===2)return pair;
    }
    return row.filter(a=>
      a.x>=0&&a.y>=0&&a.x+a.w<=cap.width&&a.y+a.h<=cap.height&&!Picker.conflict(a));
  }
  function edgeMenus(r,targets,strict){
    const cap=current().capture;
    if(!cap||Picker.disabled||r.w<52||r.w>920||r.h<9||r.h>74||r.w<r.h*1.5||
       !targets.length||targets.length>36)return [];
    const labels=targets.filter(o=>o.h<=60&&o.w<=210&&
      (o.kind==='text'||o.kind==='button'||o.kind==='shape'||o.unit));
    if(!labels.length)return [];
    const y=Math.max(0,Math.floor(r.y)-10),h=Math.min(cap.height,Math.ceil(r.y+r.h)+10)-y;
    const result=[];
    // Only seek an independent menu beyond the first or last visible
    // control. A letter or an equal sign inside a text run stays put.
    for(const left of [true,false]){
      const anchor=left?r.x:r.x+r.w;
      const x=Math.max(0,Math.floor(anchor)-(left?12:48)),w=Math.min(cap.width-x,60);
      const crop=Photo.sample({x,y,w,h});
      if(!crop)continue;
      const header=r.y<=Math.min(135,cap.height*.25)&&r.h<=62;
      for(const m of AnteRows.menuBars(crop,header)){
        if(m.bars===2&&m.w<18&&(!header||!labels.some(a=>a.kind==='button'&&
           Math.abs(a.y+a.h/2-m.y-m.h/2)<=4&&Math.max(m.x-a.x-a.w,a.x-m.x-m.w)>=10&&
           Math.max(m.x-a.x-a.w,a.x-m.x-m.w)<=60)))continue;
        const box={x:m.x-2,y:m.y-2,w:m.w+4,h:m.h+4,unit:'symbol',kind:'group',menu:true,rowLabel:m,name:'Menu'};
        if(!(strict?contains(r,box):covered(r,m))||m.x<2||m.y<2||m.x+m.w+2>cap.width||m.y+m.h+2>cap.height)continue;
        // OCR can mistake an isolated two-bar menu for a large '='.
        // Only defer to the measured parallel strokes beside a button.
        const relevant=labels.filter(a=>!(a.photo==='word'&&m.bars===2&&a.h>=m.h*1.5&&
          contains(a,m)&&/^(=|＝)$/u.test(Photo.guess(a))&&labels.some(b=>b.kind==='button'&&
            Math.abs(m.y+m.h/2-b.y-b.h/2)<=5&&Math.max(b.x-m.x-m.w,m.x-b.x-b.w)>=10)));
        if(relevant.some(a=>intersects(a,m)||left&&a.x<m.x||!left&&a.x>m.x))continue;
        const peers=relevant.filter(a=>Math.abs(m.y+m.h/2-a.y-a.h/2)<=Math.max(5,a.h*.5)&&
          (left?a.x-m.x-m.w:m.x-a.x-a.w)>=6);
        // A compact mobile header may contain only a menu and a logo.
        // Two strokes on their own can be an equal sign. Require a
        // centered, wide wordmark before treating that pair as a menu.
        const edge=left?m.x:cap.width-m.x-m.w;
        const sparse=header&&cap.width<=720&&edge<=cap.width*.155&&
          peers.some(a=>{
            if(Math.abs(m.y+m.h/2-a.y-a.h/2)>5)return false;
            const centered=Math.abs(a.x+a.w/2-cap.width/2)<cap.width*.055;
            if(m.bars===2)return centered&&m.w>=18&&a.kind==='text'&&!a.unit&&a.w>=a.h*3&&
              a.w>=cap.width*.19&&/^[\p{L}\p{M}]{3,}$/u.test(Photo.guess(a));
            const opposite=left?cap.width-a.x-a.w:a.x;
            return a.photo==='word'&&opposite<=cap.width*.16&&
              Math.abs(opposite-edge)<Math.max(24,cap.width*.06);
          });
        if(!peers.length||!sparse&&(m.bars===2&&peers.filter(a=>a.photo==='word').length<2||
          !peers.some(a=>Math.abs(a.x-m.x)<=Math.max(260,a.w+80))))continue;
        if(!Picker.conflict(box)&&!result.some(a=>intersects(a,box)))result.push(box);
      }
    }
    return result;
  }
  // A tall one-pixel OCR artifact beside a logo can pin a whole
  // selection. Ignore only a demonstrably empty strip in a complete header.
  function blankStroke(a){
    if(a.photo!=='word'||a.w>2||a.h<20||a.h>72||a.x<2)return false;
    const crop=Photo.sample({x:a.x-2,y:a.y,w:a.w+4,h:a.h});
    if(!crop)return false;
    const d=crop.data;
    for(let j=0;j<d.length;j+=4){
      if(d[j+3]!==255)return false;
      for(let i=0;i<3;i++)if(Math.abs(d[j+i]-d[i])>2)return false;
    }
    return true;
  }
  // A decorated word can generate a separate image for each character.
  // Require a second, independent caption on the same baseline and
  // confirmation from the letter shapes before preferring the whole word.
  function rowWords(targets,pool,add){
    if(targets.length<3||targets.length>22||pool.length>480)return;
    const words=targets.filter(a=>a.photo==='word'&&!a.line&&a.w>=15&&a.h>=9&&
      a.h<=64&&a.w<=260&&a.w>a.h*1.55&&!a.unit&&Photo.guess(a));
    if(!words.length||words.length>6)return;
    const labels=targets.filter(a=>a.photo==='word'||a.unit==='navigation');
    const middle=a=>a.y+a.h*.5;
    for(const word of words){
      const neighbor=(min,a=word)=>labels.some(o=>o!==word&&Math.max(o.h,a.h)>=min&&
         Math.abs(middle(o)-middle(a))<Math.max(o.h,a.h)*.35&&
         Math.max(word.x-o.x-o.w,o.x-word.x-word.w)>word.h*.8);
      const visible=neighbor(14);
      // A clipped top can push the perceived center below its peers.
      // Recheck alignment against the measured ink before grouping.
      if(!visible&&(labels.length<3||!neighbor(14,{y:word.y-5,h:word.h+5})))continue;
      const box={x:word.x-2,y:word.y-2,w:word.w+4,h:word.h+4};
      if(pool.some(o=>o!==word&&intersects(box,o)&&(o.photo||o.unit||o.kind==='button'||
         o.background||o.manual||o.surface)))continue;
      const parts=targets.filter(o=>!o.photo&&!o.unit&&!o.surface&&contains(box,o)&&
        Math.abs(middle(o)-middle(word))<=word.h*.26&&o.h>word.h*.52);
      if(parts.length>12)continue;
      const overflow=!visible||!parts.length||Math.max(...parts.map(o=>o.x+o.w))-Math.min(...parts.map(o=>o.x))<word.w*.74;
      if(!overflow&&!neighbor(20))continue;
      if(overflow&&(word.h>38||!/^\p{L}[\p{L}\p{M}.-]{2,30}$/u.test(Photo.guess(word))))continue;
      const fit=Photo.groupWord(word,overflow);
      if(fit&&(visible||fit.y<word.y&&neighbor(14,fit))&&(!overflow||!pool.some(o=>o!==word&&(o.photo||o.kind==='button'||o.unit||
        o.manual||o.surface||o.background)&&intersects(fit,o))))add(fit);
    }
  }
  function splitRisk(a,word,gesture){
    const board=current(),cap=board.capture,s=cap.scale;
    const key=keys(a)+'/'+Photo.guess(word),cache=gesture.splits??=new Map();
    if(cache.has(key))return cache.get(key);
    const x=a.x-3,y=a.y-7,w=a.w+6,h=a.h+14;
    if(![x,y,w,h].every(Number.isInteger)||x<0||y<0||x+w>cap.width||y+h>cap.height||
       w*h*s*s>60000||![1,2].includes(s))return false;
    const img=picture(board.items[0].src);
    if(!img?.naturalWidth)return false;
    const data=Backdrop.read(img,x*s,y*s,w*s,h*s).data;
    const result=AnteMatte.splitCaption(data,w*s,h*s,s,Photo.guess(word));
    cache.set(key,result);
    return result;
  }
  // An entire label can also appear as a shorter pixel rectangle. Recheck
  // the chosen rectangle against the matching isolated word, after ranking.
  // Do this only for separated captions, never for the children of a button.
  function finishLabels(found,pool,r,fits,gesture){
    if(found.length<2||found.length>6||pool.length>480||r.h<16||r.h>90||r.w<110||r.w<=r.h*2.2||
       !found.every(a=>!a.id&&a.kind==='text'&&(!a.photo||a.photo==='word')&&
         !a.line&&!a.manual&&!a.correction&&!a.surface&&!a.background&&!a.parentButton))return;
    const middle=a=>a.y+a.h/2;
    for(let i=0;i<found.length;i++){
      const a=found[i];
      const aligned=(box,slack)=>found.some(o=>o!==a&&
        Math.abs(middle(o)-middle(box))<Math.max(o.h,box.h)*.45+slack&&
        Math.max(box.x-o.x-o.w,o.x-box.x-box.w)>Math.max(box.h,o.h));
      // Confirm alignment on the measured lettering rather than the
      // shortened OCR box. An omitted top shifts the perceived center.
      if(a.unit||a.rowLabel||a.w<15||a.w>260||a.h<8||a.h>38||!aligned(a,6))continue;
      const readings=pool.filter(o=>o.photo==='word'&&!o.line&&!o.unit&&
        Math.abs(o.x-a.x)<=5&&Math.abs(o.x+o.w-a.x-a.w)<=5&&
        Math.abs(middle(o)-middle(a))<=6&&o.h>=9&&o.h<=38&&o.w>=o.h*1.45);
      if(readings.length!==1)continue;
      const word=readings[0];
      if(!/^[a-z]{3,30}$/.test(Photo.guess(word))||word.manual||word.correction||word.parentButton)continue;
      const obstacle=o=>o!==word&&(o.photo||o.unit||o.kind==='button'||o.manual||o.surface||o.background);
      if(pool.some(o=>obstacle(o)&&intersects(word,o)))continue;
      const fit=Photo.groupWord(word,true,true);
      if(!fit){
        // Reuse the same explicit gap review as an uncertain icon.
        // Keep the real detector candidate for a subsequent retry.
        if(splitRisk(a,word,gesture))found[i]={...a,roughStrip:a};
        continue;
      }
      const ink={x:fit.x+1,y:fit.y+1,w:fit.w-2,h:fit.h-2};
      if(contains(a,ink)||!aligned(fit,0)||pool.some(o=>obstacle(o)&&intersects(fit,o))||
         found.some(o=>o!==a&&intersects(fit,o))||Picker.conflict(fit))continue;
      if(fits(r,fit))found[i]=fit;
      else found.splice(i--,1);
    }
  }
  function outlineStack(found,pool,r,fits,gesture){
    if(found.length<2||found.length>6||pool.length>400||r.h<56||r.h>480||
       !found.every(a=>!a.id&&a.kind==='button'&&(!a.unit||a.unit==='control')&&
       !a.manual&&!a.surface&&!a.correction&&!a.tangent&&!a.track&&!a.background&&
       (!a.pill||a.label)&&!a.clipped&&!a.labelIds&&a.w>2.4*a.h&&a.w<=432&&a.h>=24&&a.h<=82))return;
    const column=found.slice().sort((a,b)=>a.y-b.y),first=column[0];
    if(column.some((a,i)=>Math.abs(a.x+a.w/2-first.x-first.w/2)>2||Math.abs(a.w-first.w)>38||
       Math.abs(a.h-first.h)>12||i&&(a.y-column[i-1].y-column[i-1].h<2||
       a.y-column[i-1].y-column[i-1].h>a.h*.75)||
       !pool.some(t=>t.photo==='word'&&t.x>a.x&&t.x+t.w<a.x+a.w&&
         Math.abs(t.y+t.h/2-a.y-a.h/2)<=a.h*.16&&t.h<a.h*.68)))return;
    const board=current(),image=picture(board.items[0].src);
    if(!image?.naturalWidth)return;
    const cache=gesture.outlines??=new Map();
    const narrow=Math.min(...column.map(a=>a.w));
    const measured=column.map(a=>{
      // The sides of a dialog sometimes get paired with the rails of
      // the button. Center the search on the two narrower neighbors.
      const ref=a.w-narrow>12?{...a,x:Math.round(a.x+(a.w-narrow)*.5),w:narrow}:a;
      const key=keys(ref);
      if(!cache.has(key))cache.set(key,Backdrop.stackBounds(image,ref,board.capture.scale));
      return cache.get(key)||a;
    });
    if(!measured.some(a=>a.strokeBox))return;
    const width=a=>a.frameWidth??a.w;
    // Some rows place the border outside an otherwise identical face.
    // Compare the full inner frame only if every side was measured.
    const solid=measured.find(a=>a.solidBox);
    const equalFaces=solid&&measured.every(a=>{
      const inset=a.solidBox?0:a.strokeBox?a.inset:undefined;
      return inset!=null&&a.x+inset===solid.x&&a.w-2*inset===solid.w&&a.h-2*inset===solid.h;
    });
    if(measured.some((a,i)=>!fits(r,a)||Picker.conflict(a)||
       !equalFaces&&Math.abs(width(a)-width(measured[0]))>3||i&&a.y-measured[i-1].y-measured[i-1].h<2||
       found.some(o=>o!==column[i]&&intersects(a,o))))return;
    return found.map(a=>measured[column.indexOf(a)]);
  }
  // Dragging through a row of small labels often spans the x-height but
  // clips the leading. Recover vertical line spacing only for a single
  // corroborated row. Never grow towards another horizontal neighbor.
  function textBand(r,pool){
    if(r.h<6||r.h>18||r.w<110||r.w<r.h*6||pool.length>480)return r;
    const lines=new Set();
    for(const word of pool){
      if(word.photo!=='word')continue;
      const a=word.line||word;
      if(a.w<24||a.w>210||a.h<9||a.h>28||a.w<a.h*1.5||
         !within({x:a.x+a.w/2,y:a.y+a.h/2},r))continue;
      const w=Math.min(r.x+r.w,a.x+a.w)-Math.max(r.x,a.x);
      const h=Math.min(r.y+r.h,a.y+a.h)-Math.max(r.y,a.y);
      if(w>=a.w*.72&&h>=a.h*.5&&w*h>=a.w*a.h*.42)lines.add(a);
    }
    if(lines.size<2||lines.size>12)return r;
    const row=Array.from(lines).sort((a,b)=>a.x-b.x);
    if(!row.every((a,i)=>Math.abs(a.y+a.h/2-r.y-r.h/2)<a.h*.28&&
        (!i||a.x-row[i-1].x-row[i-1].w>=4)))return r;
    const y=Math.min(r.y,...row.map(a=>a.y)),bottom=Math.max(r.y+r.h,...row.map(a=>a.y+a.h));
    const band={...r,y,h:bottom-y};
    if(band.h>r.h+14||pool.some(o=>intersects(o,band)&&!intersects(o,r)&&
      (o.photo||o.unit||o.kind==='button'||o.surface)))return r;
    return band;
  }
  function fromBox(r,all=false,strict=false,gesture){
    const fits=strict?contains:covered;
    const found=current().items.filter(pickable).filter(o=>all||fits(r,rect(o)));
    // A large capture can contain hundreds of candidates. Reuse the
    // conflict checks for this gesture once both detectors have settled.
    const pool=gesture?.pool||candidates();
    if(gesture&&!gesture.pool&&!Photo.waiting&&Picker.status().status==='ready')gesture.pool=pool;
    if(!all&&!strict&&tool==='group'&&!found.length)r=textBand(r,pool);
    let targets=pool.filter(o=>all||fits(r,o)||!strict&&tool!=='inside'&&
      (o.rowLabel&&covered(r,o.rowLabel)||includesWord(r,o)));
    // A measured masthead binds three menu strokes to one opposite logo.
    // In Group only, accept the first pixel center past the midpoint if
    // all three bars fit vertically and that exact logo is already in.
    if(!all&&!strict&&tool==='group'&&!found.length&&r.y<=150&&r.h<=74){
      const menu=pool.find(o=>o.pairedInk);
      if(menu&&!targets.includes(menu)&&targets.some(o=>o.rowLabel===menu.pairedInk)){
        const b=menu.rowLabel;
        if(r.y<=b.y&&r.y+r.h>=b.y+b.h&&r.x+r.w>=b.x+b.w/2+.5)targets.push(menu);
      }
    }
    if(!all&&tool!=='inside'&&current().capture&&!Picker.disabled&&
       found.some(o=>o.kind==='text'&&o.lift?.photoMask)){
      // A relabeled button can come from either the initial OCR tiles or
      // the measured row. Its own label rules it out of the ordinary pool.
      const parents=Photo.controls().slice();
      for(const a of Picker.status().regions)
        if(a.tangent&&!parents.some(p=>p.tangent&&same(p,a)))parents.push(a);
      for(const a of parents){
        if(!fits(r,a))continue;
        const parent=Photo.groupControl(a,found);
        if(parent&&!Picker.conflict(parent))targets.push(parent);
      }
    }
    const rowLabels=new Set();
    if(!all&&tool!=='inside'){
      if(!strict&&targets.length<=90&&pool.length<=650){
        targets=targets.filter(a=>AnteRows.stops(a,pool).filter(o=>covered(r,o)).length<2);
      }
      const cap=current().capture;
      let header;
      if(cap&&!Picker.disabled&&r.y<=135&&r.h>=23&&r.h<=92&&r.w>=cap.width*.68){
        // Foreground measurements are fixed for a gesture, even as the
        // marquee crosses the center or reverses direction.
        header=gesture?.header||AnteRows.balancedHeader(pool,Photo.guess,Photo.sample,cap.width,cap.height);
        if(gesture?.pool)gesture.header=header;
      }
      if(header?.length&&header.every(a=>fits(r,strict?a:a.rowLabel)&&!Picker.conflict(a))){
        targets=targets.filter(a=>!blankStroke(a));
        targets.push(...header);
      }else{
        const symbols=iconRow(r,targets).filter(o=>iconCovered(r,o,strict));
        if(symbols.length>=2)targets.push(...symbols);
        else targets.push(...edgeMenus(r,targets,strict));
      }
      const add=a=>{
        if(a.x>=0&&a.y>=0&&a.x+a.w<=cap.width&&a.y+a.h<=cap.height&&
           fits(r,strict?a:a.rowLabel||a)&&!Picker.conflict(a)){
          targets.push(a);return true;
        }
        return false;
      };
      if(cap&&r.y<105&&r.h>=10&&r.h<=100&&targets.length<=40&&pool.length<=520){
        if(r.y<42&&r.h>=32&&r.w>cap.width*.42&&targets.some(o=>o.kind==='shape'&&o.w<=56&&o.h<=56)){
          const emblem=gesture?.emblem??AnteRows.headerEmblem(pool,Photo.sample,cap.width,cap.height);
          if(gesture?.pool)gesture.emblem=emblem||false;
          if(emblem&&add(emblem)){
            // A small plus or close control can also look like a much
            // larger single punctuation tile to text recognition.
            targets=targets.filter(t=>t.photo!=='word'||!/^[+×−]$/.test(Photo.guess(t))||
              !targets.some(o=>o.kind==='shape'&&o.w>=12&&o.h>=12&&contains(t,o)&&
                t.w>=o.w*1.55&&t.h>=o.h*1.55&&Math.abs(o.x+o.w/2-t.x-t.w/2)<5&&
                Math.abs(o.y+o.h/2-t.y-t.h/2)<5));
          }
        }
        if(r.w>=cap.width*.65){
          const row=gesture?.sparse||AnteRows.sparseRow(pool,Photo.guess,Photo.sample,cap.width,cap.height);
          if(gesture?.pool)gesture.sparse=row;
          if(row.length&&row.every(o=>iconCovered(r,o,strict)&&!Picker.conflict(o)))targets.push(...row);
        }
        // Validate at the actual pixel density before preferring a wordmark.
        // Cache by gesture only. A different capture gets fresh evidence.
        if(r.w>=96&&targets.length>=2&&targets.length<=18){
          let parents=gesture?.raised;
          if(!parents){
            // Only the header can support this match. Offscreen paragraphs
            // must not consume its candidate limit.
            const headerParts=pool.filter(o=>o.y<196);
            parents=AnteRows.raisedMarks(headerParts,Photo.guess,Photo.sample).filter(o=>{
              const s=cap.scale,w=o.w*s,h=o.h*s,source=picture(current().items[0].src);
              if(!source.naturalWidth||o.x+o.w+2>cap.width||o.y+o.h+2>cap.height)return false;
              const data=Backdrop.read(source,(o.x-2)*s,(o.y-2)*s,w+4*s,h+4*s).data;
              return !!AnteMatte.separate(data,w,h,s,'flatMark');
            });
            if(gesture?.pool)gesture.raised=parents;
          }
          for(const o of parents)if(targets.some(a=>!intersects(o,a)&&
            (a.kind==='shape'||a.kind==='button')&&a.w<=60&&a.h<=60&&
            Math.abs(a.y+a.h/2-o.y-o.h/2)<o.h*.33))add(o);
        }
        if(r.w>=80)AnteRows.marksByAction(targets,strict?targets:pool,Photo.guess,Photo.sample).forEach(add);
      }
      if(cap&&r.h>=56&&r.h<300&&r.w>140&&targets.length>=2&&targets.length<=36)
        AnteRows.captioned(targets,Photo.sample,pool.length>520?targets:pool).forEach(add);
      if(cap&&targets.length>2&&targets.length<=64){
        // Allow the same label evidence when a box includes two
        // stacked actions and the space below them. Bound work by
        // control size, and keep long passages out of label detection.
        const stack=r.h>150&&targets.some(a=>a.kind==='button'&&a.h<=82&&r.h<=a.h*4.5&&
          targets.some(t=>t.kind==='button'&&!intersects(a,t)&&Math.abs(a.x-t.x)<=4&&
            Math.abs(a.w-t.w)<=6&&Math.abs(a.h-t.h)<=4&&Math.abs(a.y-t.y)<a.h*2));
        if(r.h<=150||stack)for(const label of AnteRows.actionLabels(targets,Photo.guess,Photo.sample,strict?targets:pool)){
          const a=label.actionFrame;
          if(!a||!fits(r,a)||!add(a))add(label);
        }
        if(r.h<=72&&r.w>150)AnteRows.dropdowns(targets,Photo.sample).forEach(add);
        if(r.y<115&&r.h<54&&r.w>115&&r.w<1150)
          AnteRows.actions(r,targets,Photo.sample,cap.width,cap.height).forEach(add);
        if(r.h>60&&r.h<=360)AnteRows.focusFrame(targets,Photo.sample).forEach(add);
      }
      if(r.h<=76&&r.w>r.h*1.8&&targets.length>1){
        if(cap)for(const a of AnteRows.rowLabels(targets,Photo.guess,strict?targets:pool))rowLabels.add(a);
        if(cap){
          // A partly covered icon can still corroborate a *different*
          // complete mark. It must clear the coverage test to be selected.
          const peers=strict||targets.length>45?targets:targets.concat(pool.filter(a=>
            (a.kind==='shape'||a.photo==='subject')&&a.w<=44&&a.h<=44&&intersects(r,a)&&!targets.includes(a)));
          AnteRows.pairedMarks(peers,Photo.guess).forEach(add);
          if(r.w>=55&&r.w<=358&&r.h>=14&&r.h<=60)
            AnteRows.captionIcons(targets,pool,Photo.guess,Photo.sample,cap).forEach(add);
          AnteRows.phrases(targets,Photo.guess,Photo.sample,strict?[]:pool).forEach(add);
        }
      }
      if(cap)Picker.boxControls(r,targets,pool,add);
      if(cap&&r.h>=16&&r.h<=90&&r.w>=110&&r.w>r.h*2.2)rowWords(targets,pool,add);
    }
    // A flat control may also have a separately selectable background.
    // Never turn that duplicate into a higher-priority card during marquee.
    // Select All enumerates editable layers, including the children.
    const pixels=all||tool==='inside'?targets:targets.filter(a=>a.surface?.shape!=='card'||
      !targets.some(o=>o.unit&&intersects(o,a)&&o.w>=a.w*.7&&o.h>=a.h*.7))
      .map(Picker.wholeCard);
    // A box around a control should select the same layer as clicking its
    // fill. Inside reverses this priority for lettering and printed marks.
    function rank(a){
      if(tool==='inside')return a.kind==='text'||a.photo==='detail'?0:1;
      if(a.menuFace)return -1.25;
      if(a.unit)return a.unit==='card'?-2:a.unit==='tabs'?2:-1;
      if(a.kind==='button')return 0;
      return a.photo==='subject'?1:2;
    }
    // Overlapping detections can use the bottom border of the preceding
    // button as the top of the next one. Prefer repeated frame geometry
    // over either the oversized span or an inset label-sized match.
    const buttons=pixels.filter(o=>o.kind==='button'&&(!o.unit||o.unit==='control'));
    const peers=new Set(buttons.filter(a=>buttons.some(b=>!intersects(a,b)&&
      Math.abs(a.w-b.w)<=4&&Math.abs(a.h-b.h)<=3&&
      (Math.abs(a.x-b.x)<=3||Math.abs(a.y-b.y)<=3))));
    // A detached initial or dot can otherwise beat an entire word by
    // area. Keep tight single-piece glyph bounds when a word is intact.
    const fragments=pixels.filter(o=>!o.photo&&(o.kind==='text'||o.kind==='shape'));
    // The resampled shape detector can turn the ink of a short word
    // into a smaller rectangle. In dense multiword rows prefer the
    // measured word when both frames describe the same lettering.
    const lines=new Map();
    if(pixels.length>=32&&fragments.length)
      for(const a of pixels)if(a.photo==='word'&&a.line)lines.set(a.line,(lines.get(a.line)||0)+1);
    const intact=new Set();
    for(const a of pixels)if(a.photo==='word'&&fragments.length){
      const row=lines.get(a.line)>=4;
      if(fragments.some(t=>t.h<=a.h+3&&within({x:t.x+t.w/2,y:t.y+t.h/2},a)&&
        (t.w<a.w*.72||row&&!t.surface&&!t.unit&&t.h>=a.h*.55&&
          Math.abs(t.x-a.x)<=3&&t.x+t.w<=a.x+a.w+4&&
          /\p{L}/u.test(Photo.guess(a)))))intact.add(a);
    }
    // Large, spaced lettering can also be detected as several narrow
    // image subjects. Promote a matching OCR word only for a row of
    // distinct marks within it. Keep controls, Inside and single icons.
    const marks=all||tool==='inside'?[]:pixels.filter(o=>o.photo==='subject').sort((a,b)=>a.x-b.x);
    const lettering=new Set();
    if(marks.length>=3)for(const word of pixels){
      if(word.photo!=='word'||!/\p{L}{3}/u.test(Photo.guess(word)))continue;
      let count=0,left=0,right=0;
      for(const m of marks){
        if(m.x>word.x+word.w)break;
        if(m.x<word.x-2||m.x+m.w>word.x+word.w+2||m.y<word.y-2||m.y+m.h>word.y+word.h+2||
           m.h<word.h*.45||m.w>word.w*.42||m.x<right-1)continue;
        if(!count)left=m.x;
        right=m.x+m.w;
        if(++count>=3&&right-left>=word.w*.6){lettering.add(word);break}
      }
    }
    const priority=a=>tool==='inside'?rank(a):a.joinedArrow||a.actionCluster?-1.75:peers.has(a)?-1.5:lettering.has(a)?0.5:rowLabels.has(a)?1.25:intact.has(a)?1.5:rank(a);
    pixels.sort((a,b)=>priority(a)-priority(b)||a.w*a.h-b.w*b.h);
    const index=pixels.length>=64?KD.regionIndex():null;
    for(const p of pixels){
      const covers=o=>!o.id&&(o.unit&&contains(o,p)||
        intersects(o,p)&&!Surfaces.contains(p,o)&&!Surfaces.contains(o,p));
      if(index?index.some(p,covers):found.some(covers))continue;
      found.push(p);
      index?.add(p);
    }
    if(!all&&tool!=='inside'&&current().capture&&!Picker.disabled){
      const row=AnteRows.artworkStrip(r,found,Photo.sample);
      if(row&&row.every(a=>(!strict||contains(r,a))&&!Picker.conflict(a)))
        found.splice(0,found.length,...row);
      if(gesture){
        const frames=outlineStack(found,pool,r,fits,gesture);
        if(frames)found.splice(0,found.length,...frames);
        finishLabels(found,pool,r,fits,gesture);
        if(!strict&&gesture.group&&!gesture.add&&!gesture.collect){
          const joined=AnteAssembly.resolve(found,pool,Photo.guess,Photo.sample,
            a=>fits(r,a)&&!Picker.conflict(a));
          if(joined!==found)found.splice(0,found.length,...joined);
          const row=AnteSymbols.marquee(r,found,Picker.symbolRow,fits);
          if(row)found.splice(0,found.length,...row);
          if(found.length===1){
            const bar=AnteSymbols.floatingMarquee(r,found[0],Picker.floatingBar,fits);
            if(bar)found.splice(0,found.length,...bar);
          }
        }
      }
    }
    // A button can grow by up to three points when its rim is measured
    // for the cut. Option means the entire final control must fit. Only
    // check candidates near an edge, once per gesture and OCR result.
    if(strict&&!all&&current().capture){
      if(gesture&&gesture.checkGeneration!==Photo.generation){
        gesture.checkGeneration=Photo.generation;gesture.enclosures=new WeakMap();
      }
      const cache=gesture?.enclosures,inner={x:r.x+3,y:r.y+3,w:r.w-6,h:r.h-6};
      for(let i=found.length-1;i>=0;i--){
        const a=found[i];
        if(a.id||a.kind!=='button'||a.manual||a.photo||a.strokeBox||a.solidBox||contains(inner,a)||
           !(a.pill||a.unit==='control'||a.label||a.signal==='square'))continue;
        const fit=cache?.has(a)?cache.get(a):Picker.makeCut(a,true,true)?.lift;
        cache?.set(a,fit);
        if(!fit||!contains(r,fit))found.splice(i,1);
      }
    }
    if(gesture){
      gesture.offer=!strict&&tool!=='inside'&&!gesture.add&&!gesture.collect;
      gesture.edgeGeneration=Photo.generation;
      gesture.edge=gesture.offer?skimmed(r,pool,found):null;
    }
    // The count should describe the controls a drag will actually move.
    if(all||tool==='inside'||!found.some(a=>a.id||a.labelIds))return found;
    const carried=new Set(found.flatMap(a=>a.labelIds||[]));
    const ids=new Set(found.filter(a=>a.id).map(a=>a.id));
    for(const a of found)if(a.lift?.parentId&&ids.has(a.lift.parentId))carried.add(a.id);
    return carried.size?found.filter(a=>!carried.has(a.id)):found;
  }
  let probe;
  // Resolve each child separately. A previous text edit may block the whole
  // button while leaving its isolated background available for recoloring.
  function layersAt(a){
    const box=rect(a),p=probe?.board===current()&&within(probe.p,box)?probe.p:{x:box.x+box.w/2,y:box.y+box.h/2};
    const hits=stack(p);
    if(!hits.some(v=>same(a,v)))hits.unshift(a);
    return {hits,index:hits.findIndex(v=>same(v,a))};
  }
  function stack(p,reach=0){
    const real=current().items.filter(pickable).reverse().filter(o=>onShape(projected(o),p));
    const regions=current().capture&&!Picker.disabled?Picker.status().regions:[];
    const list=regions.filter(o=>within(p,o)&&Surfaces.within(o,p)).sort((a,b)=>a.w*a.h-b.w*b.h);
    const layers=real.filter(o=>!o.lift?.surface).flatMap(o=>[...Photo.printAt(o,p),o]);
    function add(o){if(o&&!Picker.conflict(o)&&!layers.some(t=>same(t,o)))layers.push(o)}
    const primary=current().capture?Picker.candidate(p,reach):null;
    // Plain Select keeps the whole control as its default. Inside prefers
    // the word or component. Every path can still reach the same alternatives.
    if(tool!=='inside')add(primary);
    if(tool==='inside'||primary?.kind==='button')add(Picker.component(p,primary,regions));
    const word=Photo.wordAt(p);
    add(word);add(word?.line||Photo.lineAt(p));add(Photo.detailAt(p));
    for(const a of list){
      if(Photo.broad(a))continue;
      if(a.label&&(tool!=='inside'||within(p,a.label)))add({...a.label,kind:'text',background:a.backdrop,parentButton:a});
      if(a.segment&&within(p,a.segment))add({...a.segment,background:a.backdrop});
      if(a.surface?.shape==='card')add(Picker.wholeCard(a));
      add(a);add(a.backdrop);
    }
    add(Photo.subjectAt(p));add(primary);
    return layers.concat(real.filter(o=>o.lift?.surface));
  }
  function target(p,e,old,advance=false){
    const hits=stack(p,e.pointerType==='touch'?7:3);
    if(e.metaKey||e.ctrlKey||tool==='inside'){
      if(!hits.length)return;
      if(!e.metaKey&&!e.ctrlKey)return hits[0];
      const i=cycle&&cycle.board===current()&&Math.hypot(p.x-cycle.p.x,p.y-cycle.p.y)*cam.z<=5?
        (cycle.i+1)%hits.length:Math.max(0,(hits.findIndex(o=>old.some(v=>same(v,o)))+1)%hits.length);
      if(advance)cycle={board:current(),p,i};
      return hits[i];
    }
    if(advance)cycle=null;
    const next=hits[0];
    if(next?.id){
      // Dragging from a revised label inside the active group must not
      // silently replace the whole selection with that one word.
      const parent=tool==='select'&&!multi&&!e.shiftKey&&old.find(o=>
        o.id?o.id===next.lift?.parentId:o.labelIds?.includes(next.id));
      return parent||next;
    }
    const held=old.find(o=>!o.id&&within(p,o)&&(!o.surface||!next||next.surface||next.background&&same(o,next.background)));
    if(!held||held.kind==='image'&&!held.photo&&next?.photo)return next;
    // An ink-tight word and its larger OCR hit area own one gesture.
    if(held.photo&&!hits.some(o=>same(held,o)||held.photo==='word'&&o===held.rowLabel))return next;
    return held;
  }
  function handlesFor(list){
    if(!list.length)return;
    const box=list.length===1?frame(list[0]):bounds(list.map(frame));
    if(tool==='inside'&&list.length===1&&box.points?.length){
      const grips=box.points.map(([x,y],index)=>({...point(box,x,y),kind:'node',index}));
      return {box,grips,nodes:true};
    }
    const grips=cutHandles(box,list.length>1);
    // Leave the first and last row of lettering available for dragging.
    // Group boxes are axis-aligned, even for rotated members.
    if(list.length>1)for(const g of grips){
      if(g.u===.5)g.y+=(2*g.t-1)*4/cam.z;
      if(g.t===.5)g.x+=(2*g.u-1)*4/cam.z;
    }
    return {box,grips};
  }
  function grip(p,list,touch){
    const h=handlesFor(list);if(!h)return;
    const {box,grips}=h;
    if(h.nodes){
      let nearest,dist=(touch?15:8)/cam.z;
      for(const g of grips){
        const gap=Math.hypot(p.x-g.x,p.y-g.y);
        if(gap<dist){nearest=g;dist=gap}
      }
      return nearest;
    }
    const control=nearGrip(grips,p,box,touch);
    if(control){
      // Generous reach outside the group. Inside, only the painted
      // square takes the gesture away from the selected layers.
      const smallControl=list.length===1&&(box.kind==='button'||box.lift?.kind==='button')&&
        !box.r&&Math.min(box.w,box.h)*cam.z<32;
      if((list.length>1||smallControl)&&within(p,box)&&
         Math.max(Math.abs(control.x-p.x),Math.abs(control.y-p.y))*cam.z>4.1)return;
      return control;
    }
    // Rotation starts just outside a corner. The center stays draggable.
    const q=pivot(box),v=rotate(p.x-q.x,p.y-q.y,-box.r);
    const x=v.x+box.w*box.px,y=v.y+box.h*box.py;
    if(x<0||x>box.w||y<0||y>box.h){
      if(grips.some(g=>g.u!==.5&&g.t!==.5&&Math.hypot(g.x-p.x,g.y-p.y)*cam.z<16))return {kind:'turn'};
    }
  }
  function groupGap(p,e,list,a){
    if(tool!=='select'||list.length<2||multi||e.shiftKey||e.metaKey||e.ctrlKey)return false;
    // Allow the space between selected items as a grab point. An
    // unselected foreground layer is still clickable through the gap.
    const box=bounds(list.map(frame));
    if(!within(p,box))return false;
    if(!a)return true;
    if(a.id||a.manual||list.some(o=>same(o,a)))return false;
    // A line spanning the selected words is not another object in the
    // gap. Neither is a competing frame that would cut through a member.
    if(a.photo==='line')return list.some(o=>o.line===a||o.rowLabel?.line===a);
    if(a.photo)return false;
    if(contains(a,box))return true;
    return !a.surface&&list.some(o=>!o.id&&covered(a,o));
  }
  function down(e,m,prev,origSel){
    const p=local(m),old=members();
    if(tool==='group'){
      drag={kind:'selection',mode:'marquee',group:true,alt:e.altKey,pointerId:e.pointerId,prev,origSel,p,m,old,add:e.shiftKey};
      paint();return;
    }
    if(multi){
      const a=target(p,e,old,true);
      drag={kind:'selection',mode:'marquee',collect:true,alt:e.altKey,pointerId:e.pointerId,prev,origSel,p,m,old,a};
      preview=null;paint();return;
    }
    const h=grip(p,old,e.pointerType==='touch');
    if(!h)probe={board:current(),p};
    const a=h?null:target(p,e,old,true);
    const has=a&&old.some(o=>same(o,a));
    const d=drag={kind:'selection',pointerId:e.pointerId,prev,origSel,p,m,old,h,a,alt:e.altKey,add:e.shiftKey,has};
    if(!h&&groupGap(p,e,old,a)){
      d.mode='move';d.gap=true;
    }else if(!h&&!a){
      d.mode='marquee';if(!d.add)assign([]);
    }else{
      d.mode=h?.kind||'move';
      if(!h&&!has)assign(d.add?toggle(old,a):[a]);
      else if(!h&&has&&tool==='inside'&&!d.add)assign([a]);
    }
    d.members=members();
  }
  function insert(list,copy=false,b=current(),onBlocked,forScene=false){
    // Construct the whole set before inserting any part of it.
    const made=[];
    const previews=batch&&batch.board===b&&batch.rev===doc.revision&&batch.list===extra&&
      batch.capture===b.capture&&batch.generation===Photo.generation&&
      b.items[0]?.src===batch.source&&signature===selected.join(',')?batch.cuts:null;
    const decoded=new Map(),labels=new Map(),pendingText=[];
    // Only overlapping source masks can contaminate one another.
    const nearby=list.length>=64?KD.regionIndex():null;
    for(const a of list){
      if(!a.id&&(Picker.conflict(a)||a.labelIds&&!Photo.labelMembers(a,b)))return;
      const entry=!a.id&&previews?.get(a);
      const ready=entry&&simple(a)&&entry.key===stamp(a);
      const o=a.id?a:ready?entry.cut:Picker.makeCut(a,true,false,copy);
      if(!o)return;
      // Picker already checks layers on the board. Cuts waiting in this
      // group are still invisible to it. Reject the whole move atomically.
      if(!copy&&!a.id&&o.lift?.kind==='text'&&o.lift.photoMask){
        const shares=t=>Photo.sharedText(o.lift,t,b.capture.scale);
        if(nearby?nearby.some(o.lift,shares):pendingText.some(shares)){
          if(b===current())toast('These words share pixels. Select the whole line or adjust the selection.');
          return;
        }
        if(nearby)nearby.add(o.lift);
        else pendingText.push(o.lift);
      }
      if(a.labelIds)labels.set(o.id,a.labelIds);
      if(ready&&entry.image.naturalWidth)decoded.set(o.src,entry.image);
      if(!a.id&&(o.lift.repair||a.roughStrip||a.fullSymbol&&o.lift.matte!=='flatSymbol')&&
         !copy&&!(forScene&&b!==current())){
        onBlocked?.(a);
        if(b===current()&&!window.InPlace?.warn(a))toast(a.manual&&InkLift.inspect(a)?'Try Lift white text, or Cut pixels for the entire area.':'Use Adjust or Cut pixels to confirm this selection.');
        return;
      }
      if(copy){
        made.push(...Photo.copies([o]));
      }else made.push(o);
    }
    for(const o of made){
      if(b.items.includes(o))continue;
      if(o.lift?.surface){
        const i=b.items.findIndex(a=>a.role!=='source'&&(!a.lift?.surface||Surfaces.contains(o.lift,a.lift)));
        b.items.splice(i<0?b.items.length:i,0,o);
      }else Photo.insert(b.items,o,labels.get(o.id));
      if(o.src){
        if(!images.has(o.src)&&decoded.has(o.src))images.set(o.src,decoded.get(o.src));
        picture(o.src);
      }
    }
    if(b===current()){reset();selected=made.map(o=>o.id);Picker.clear()}
    return made;
  }
  // Large detected backdrops can cover a whole modal, including the
  // empty margin where a person starts boxing a row of smaller controls.
  function besideControls(a,p){
    const cap=current().capture;
    if(cap&&a.kind==='button'&&a.w>=154&&a.h<=120){
      const stops=AnteRows.stops(a,Photo.candidates());
      if(stops.length&&stops.every(o=>!within(p,o))&&Photo.blankEdge(a,p,true))return true;
      if(a.unit==='control'){
        const controls=Picker.status().regions.filter(o=>o.kind==='button'&&o!==a&&
          o.w<a.w*.62&&contains(a,o));
        const aligned=controls.length>=2&&controls.length<=10&&!controls.some(o=>within(p,o))&&
          controls.some(o=>Math.max(o.x-p.x,o.y-p.y,p.x-o.x-o.w,p.y-o.y-o.h)<=9&&
            controls.some(t=>o!==t&&!intersects(o,t)&&Math.abs(o.h-t.h)<4&&Math.abs(o.y-t.y)<4));
        if(aligned&&Photo.blankEdge(a,p,true))return true;
      }
    }
    if(cap&&a.unit==='card'&&a.background?.surface?.shape==='card'&&a.w*a.h>=9000){
      // A narrow gutter beside a stack of controls can belong to the
      // card too. Require an aligned sibling and a blank starting patch.
      // A selected card, its rim and its normal interior still drag.
      const children=Picker.status().regions.filter(o=>o.kind==='button'&&contains(a,o)&&o.w*o.h<a.w*a.h*.45);
      if(children.length<2||children.some(o=>within(p,o)))return false;
      const atGap=children.some(o=>
        Math.max(o.x-p.x,o.y-p.y,p.x-o.x-o.w,p.y-o.y-o.h)<=10&&children.some(t=>
          o!==t&&!intersects(o,t)&&Math.abs(o.h-t.h)<=4&&
          (Math.abs(o.y-t.y)<=3||Math.abs(o.x-t.x)<=3&&Math.abs(o.w-t.w)<=5)));
      return atGap&&Math.min(p.x-a.x,p.y-a.y,a.x+a.w-p.x,a.y+a.h-p.y)>10&&
        Photo.blankEdge(a.background,p,true);
    }
    if(cap&&a.kind==='button'&&(!a.unit||a.unit==='control')&&!a.background&&
        !a.surface&&a.w>=cap.width*.78&&a.w>=a.h*2.9&&a.h>=38&&
        Math.min(p.x-a.x,p.y-a.y,a.x+a.w-p.x,a.y+a.h-p.y)>5&&Photo.blankEdge(a,p,true)){
      // A narrow toolbar or full-width prompt may itself look like a
      // button. Allow boxing from an empty corner just outside two real
      // controls, without changing a drag from the face or border.
      const corners=(l,r)=>{
        if(r.x-l.x-l.w<10||Math.abs(l.y+l.h/2-r.y-r.h/2)>Math.max(5,Math.min(l.h,r.h)*.45))return false;
        const x=l.x,y=Math.min(l.y,r.y),w=r.x+r.w-x,h=Math.max(l.y+l.h,r.y+r.h)-y;
        return (Math.abs(p.x-x)<=9||Math.abs(p.x-x-w)<=9)&&
          (Math.abs(p.y-y)<=9||Math.abs(p.y-y-h)<=9)&&!within(p,l)&&!within(p,r);
      };
      const contents=[...Photo.candidates(),...Photo.controls()].filter(o=>contains(a,o));
      const marks=contents.filter(o=>o.unit==='symbol'&&o.rowLabel);
      if(marks.length>=2&&marks.length<=5){
        marks.sort((l,r)=>l.x-r.x);
        const left=marks[0],right=marks.at(-1);
        if(corners(left,right)||marks.length>=3&&
           marks.every(o=>!within(p,o)&&Math.abs(o.y+o.h/2-left.y-left.h/2)<=6)&&
           (Math.abs(p.x-left.x)<=9||Math.abs(p.x-right.x-right.w)<=9)&&
           (Math.abs(p.y-Math.min(...marks.map(o=>o.y)))<=9||
              Math.abs(p.y-Math.max(...marks.map(o=>o.y+o.h)))<=9))return true;
      }
      const buttons=[...contents,...Picker.status().regions].filter(o=>o!==a&&o.kind==='button'&&
        o.w<=a.w*.46&&o.h>=20&&o.h<=82&&contains(a,o));
      const words=contents.filter(o=>o.photo==='word'&&o.line&&o.h>=8&&o.h<=28);
      if(buttons.length<=12&&words.length<=96&&buttons.some(t=>words.some(o=>
        o.line.w<=a.w*.45&&o.line.w>=24&&o.line.h<=t.h*.84&&
        (corners(t,o.line)||corners(o.line,t)))))return true;
    }
    if(!cap||a.unit||a.surface||a.background||a.pill||a.w<120||
        a.photo&&a.photo!=='subject'||a.w*a.h<9000)return false;
    const near=o=>o!==a&&o.w*o.h<a.w*a.h*.45&&!within(p,o)&&
      Math.max(o.x-p.x,o.y-p.y,p.x-o.x-o.w,p.y-o.y-o.h)<=10;
    if(a.kind==='button'){
      if(a.w<cap.width*.8||a.w<a.h*9)return false;
      const words=Photo.candidates().filter(o=>o.photo==='word'&&contains(a,o));
      return words.length>=3&&words.some(near)&&Photo.blankEdge(a,p,true);
    }
    return Picker.status().regions.some(o=>near(o)&&(o.kind==='button'||o.kind==='shape'||o.unit==='navigation'))&&
      Photo.blankEdge(a,p,true);
  }
  // A sweep can begin on the padding around an unrelated target.
  // Limit the alternate interpretation to motion toward an aligned
  // row. A click, selected item, direct grip or duplicate stays literal.
  function towardRow(d,cap){
    const {a,p,last,m}=d,dx=last.x-m.x,dy=last.y-m.y;
    const dist=o=>Math.max(o.x-p.x,p.x-o.x-o.w,o.y-p.y,p.y-o.y-o.h);
    const toward=o=>(o.x+o.w/2-p.x)*dx+(o.y+o.h/2-p.y)*dy>0;
    const card=a.unit==='card'&&a.background?.surface?.shape==='card';
    const photo=a.photo==='subject'&&a.w*a.h>9000;
    // A full-width banner can end partway through a row of controls.
    // A sweep from the side gutter toward that row should work from
    // either end. The armed background and Option-drag still move it.
    if(a.kind==='shape'&&!a.unit&&!a.surface&&!a.background&&a.w>=cap.width*.92&&
       a.h>=34&&a.h<cap.height*.5&&Math.abs(dx)>Math.abs(dy)*1.4&&
       (dx>0?p.x-a.x:a.x+a.w-p.x)<Math.min(28,a.w*.09)&&
       (dy>0?a.y+a.h-p.y:p.y-a.y)<=32){
      const across=o=>o!==a&&!within(p,o)&&!o.manual&&!o.background&&o.w<=a.w*.47&&
        o.h>=12&&o.h<=64&&Math.abs(o.y+o.h/2-p.y)<=44&&toward(o)&&
        Math.abs(o.y+o.h/2-(dy>0?a.y+a.h:a.y))<=o.h*.65;
      const labels=Photo.candidates().filter(o=>o.photo==='word'&&o.line&&across(o));
      if(labels.length>=2&&labels.length<=16&&labels.some(o=>dist(o)<=24&&
         (o.y+o.h/2-p.y)*dy>0&&labels.some(b=>b!==o&&o.line===b.line)&&
         Picker.status().regions.some(t=>across(t)&&
           Math.abs(t.x+t.w/2-o.x-o.w/2)>a.w*.48)))return true;
    }
    const corner=a.unit==='symbol'&&a.signal==='close'&&
      Math.min(p.x-a.x,a.x+a.w-p.x)<a.w*.2&&Math.min(p.y-a.y,a.y+a.h-p.y)<a.h*.2;
    if(!(card||photo||corner))return false;
    const row=Picker.status().regions.filter(o=>o.kind==='button'&&o.w>=32&&o.h>=18&&o.h<=96&&
      (!card||contains(a,o))&&toward(o));
    const peers=(t,o)=>!intersects(t,o)&&Math.abs(t.h-o.h)<=5&&
      (Math.abs(t.y-o.y)<=4||Math.abs(t.x-o.x)<=4&&Math.abs(t.w-o.w)<=6);
    if(row.length>=2&&row.length<=32&&!row.some(o=>within(p,o))){
      // A clipped button can meet the corner of a dismiss icon or the
      // upper edge of the next photograph. Keep its peers selectable.
      if(corner||photo&&p.y-a.y<12){
        // Preserve a normal drag from the photograph directly below
        // a button. A box around the row starts beyond its left or
        // right side and sweeps inward toward the other controls.
        const side=o=>p.x<o.x&&dx>0||p.x>o.x+o.w&&dx<0;
        if(row.some(o=>dist(o)<=(corner?18:10)&&(corner||side(o))&&row.some(t=>peers(t,o))))return true;
      }
      if(card&&Math.min(p.x-a.x,p.y-a.y,a.x+a.w-p.x,a.y+a.h-p.y)>10&&Photo.blankEdge(a.background,p,true)){
        const nearSide=o=>Math.min(Math.abs(o.x-p.x),Math.abs(o.x+o.w-p.x))<=10;
        const nearText=Photo.candidates().some(t=>t.photo==='word'&&contains(a,t)&&
          dist(t)<=16&&nearSide(t)&&t.y<p.y&&toward(t));
        if(row.some(o=>row.some(t=>peers(t,o))&&
          (nearSide(o)&&dist(o)<=o.h*1.25||nearText&&Math.abs(p.y-o.y-o.h)<=10)))return true;
      }
    }
    if(photo&&a.w>=cap.width*.5&&Photo.blankEdge(a,p,true)){
      // Small icons can sit on an unrecognized translucent header.
      // Reuse the two-icon evidence for a nearby pair on the swept side.
      const x=Math.max(0,p.x-(dx<0?65:7)),y=Math.max(0,p.y-(dy<0?29:13));
      const pair=Picker.iconPair({x,y,w:Math.min(72,cap.width-x),h:Math.min(42,cap.height-y)});
      if(pair.length===2&&pair.every(o=>!within(p,o)&&toward(o))&&pair.some(o=>dist(o)<=9))return true;
    }
    return false;
  }
  function beginsBox(d,e){
    if(d.pairs||d.gap||d.mode!=='move'||!d.a||d.has||d.add||d.a.id||d.a.manual||tool!=='select')return false;
    const a=d.a;
    if(!a.photo&&(a.surface?.shape==='card'||a.kind==='image'))return true;
    if(d.alt||e.altKey)return false;
    // A small target's reach can cover empty canvas outside both
    // sides of a corner at fit zoom. Starting there and sweeping in
    // on both axes is a box. Keep center, armed and touch drags intact.
    if(e.pointerType!=='touch'&&a.unit==='symbol'){
      const crosses=(v,l,h,delta)=>v<l-1&&delta>0||v>l+h+1&&delta<0;
      if(crosses(d.p.x,a.x,a.w,d.last.x-d.m.x)&&crosses(d.p.y,a.y,a.h,d.last.y-d.m.y))return true;
    }
    // A grid can fill the board, leaving no bare canvas for a box
    // around the previous row. Reserve the outer corner when sweeping
    // out of this cell. Its body and a deliberately armed card still drag.
    if(a.gridCell){
      const rim=Math.min(12/cam.z,a.w*.08,a.h*.08);
      const u=d.p.x-a.x,v=d.p.y-a.y;
      if(Math.min(u,a.w-u)<=rim&&Math.min(v,a.h-v)<=rim&&
         ((u-a.w/2)*(d.last.x-d.m.x)>0||(v-a.h/2)*(d.last.y-d.m.y)>0))return true;
    }
    // A nearly full-canvas photo mask is often the scenery underneath
    // an entire interface. Require an explicit click before moving it.
    const cap=current().capture;
    if(cap&&a.photo==='subject'&&a.w>=cap.width*.96&&a.h>=cap.height*.96&&
       Photo.candidates().some(o=>o.photo==='word'&&Math.abs(d.p.y-o.y-o.h/2)<=Math.max(32,o.h*1.6)))return true;
    if(cap&&a.photo==='subject'&&a.w>=cap.width*.66&&a.h>=cap.height*.68&&
       d.p.y<Math.min(cap.height*.22,144)){
      // A hero photograph can stop short of the far edge. Protect a
      // sweep near a clearly separated header row on top of it. A
      // second drag on a deliberately selected photo still moves it.
      const row=Photo.candidates().concat(Photo.controls()).filter(o=>
        (o.photo==='word'||o.unit==='symbol')&&o.h<=48&&
        Math.abs(d.p.y-o.y-o.h/2)<=Math.max(24,o.h*1.25));
      if(row.length>=2&&row.length<=32&&row.some(o=>
        Math.max(o.x-d.p.x,d.p.x-o.x-o.w)<Math.max(16,o.h)&&
        row.some(t=>Math.abs(o.y+o.h/2-t.y-t.h/2)<Math.max(7,Math.min(o.h,t.h)*.55)&&
          Math.max(t.x-o.x-o.w,o.x-t.x-t.w)>cap.width*.16)))return true;
    }
    return e.pointerType!=='touch'&&a.w*cam.z>=32&&!within(d.p,a)||
      Photo.blankEdge(a,d.p)||besideControls(a,d.p)||cap&&towardRow(d,cap);
  }
  // Compute the extents once per gesture, including linked labels. Keep a
  // single scale per axis so a clipped end never drifts from its neighbors.
  function resizeLimits(pairs,handle,box,area,children=[]){
    if(!current().capture)return;
    const {width,height,scale}=current().capture;
    const members=pairs.map(pair=>pair[1]).concat(children),buttons=new Map();
    let uncertain=false;
    for(const [o,f] of pairs){
      const fit=AnteButtonFit.plan(o,scale);
      if(fit)buttons.set(o,{fit,f});
      else if(AnteButtonFit.labeled(o,scale))uncertain=true;
    }
    // The movement limits of an ordinary single object are intentionally
    // open. A fitted single button still needs its own minimum dimensions.
    if(!area){
      if(pairs.length!==1||!buttons.size&&!uncertain)return;
      area=box;
    }
    function axis(key,size,end,fraction){
      const near=area[key],far=near+area[size];
      let min=Math.min(1,1/Math.min(...members.map(o=>o[size])));
      for(const {fit,f} of buttons.values()){
        const kept=(size==='w'?fit.minW:fit.minH)*(f.labelZoom||1)/(scale*f[size]);
        min=Math.max(min,Math.min(1,kept));
      }
      function maximum(anchor){
        const p=box[key]+box[size]*anchor;
        return Math.max(1,Math.min(near<p?p/(p-near):Infinity,far>p?(end-p)/(far-p):Infinity));
      }
      return {min,opposite:maximum(1-fraction),pivot:maximum(.5)};
    }
    return {x:axis('x','w',width,handle.u),y:axis('y','h',height,handle.t),
      rotated:members.some(o=>o.r),buttons,uncertain};
  }
  function resizeLayers(pairs,handle,dx,dy,shift,alt,gesture){
    const {u,t}=handle,one=pairs.length===1,corner=!one&&u!==.5&&t!==.5;
    const box=gesture?.base||(one?pairs[0][1]:bounds(pairs.map(pair=>pair[1])));
    const limits=gesture?gesture.limits:resizeLimits(pairs,handle,box,travelArea(pairs.map(([o])=>o),box));
    const edge=u===.5||t===.5;
    if(limits?.uncertain&&edge){
      const note='Could not separate a label. Use a corner to scale the whole selection.';
      if(!gesture)throw Error(note);
      gesture.held=note;gesture.stationary=true;
      doc=gesture.prev;
      assign(gesture.old.map(a=>a.id?current().items.find(o=>o.id===a.id):a).filter(Boolean));
      return;
    }
    const first=pairs[0][0];
    const proportional=one&&(first.lift?.photoMask||first.lift?.kind==='button'&&
      (!edge||!limits?.buttons.has(first))||first.fixedLabel&&!edge);
    const uniform=corner||proportional||shift||limits?.rotated;
    const dest=resize(box,u,t,dx,dy,uniform?'project':false,alt);
    let sx=dest.w/box.w,sy=dest.h/box.h;
    if(limits){
      const {x,y}=limits,at=alt?'pivot':'opposite';
      const fitX=uniform?clamp(sx,Math.max(x.min,y.min),Math.min(x[at],y[at])):clamp(sx,x.min,x[at]);
      const fitY=uniform?fitX:clamp(sy,y.min,y[at]);
      const limited=Math.abs(sx-fitX)+Math.abs(sy-fitY)>1e-8;
      if(limited){
        dest.x=box.x+(alt?.5:1-u)*box.w*(1-fitX);
        dest.y=box.y+(alt?.5:1-t)*box.h*(1-fitY);
        if(one&&limits.buttons.size){dest.w=box.w*fitX;dest.h=box.h*fitY}
        sx=fitX;sy=fitY;
      }
      if(gesture){
        gesture.stationary=Math.abs(sx-1)+Math.abs(sy-1)<1e-8;
        gesture.boundary=limited?'Limit · '+round(box.w*sx)+' × '+round(box.h*sy)+' px':'';
      }
    }
    for(const [o,f] of pairs){
      const changed=one?dest:{...f,x:dest.x+(f.x-box.x)*sx,y:dest.y+(f.y-box.y)*sy,w:f.w*sx,h:f.h*sy};
      if(corner||shift||limits?.rotated||f.fitType){
        changed.size=f.size*sy;changed.tracking=f.tracking*sy;
        if(corner)changed.radius=f.radius*sy;
      }else if(f.kind==='text')changed.wrap=true;
      if(limits?.buttons.has(o))changed.fixedLabel=limits.buttons.get(o).fit.s;
      storeObject(o,changed);
    }
  }
  // A marquee leaves gaps. Warn only for a new overlap under a moving
  // member, never for a word in the blank space between two members.
  function overlapTargets(d){
    const b=current();
    if(!b.capture||!['move','resize'].includes(d.mode)||d.pairs.length<2||
       d.pairs.length>32||b.items.length>160||Picker.disabled||
       d.pairs.some(([o,a])=>a.r||o.direction||a.w*a.h>b.capture.width*b.capture.height*.24))return;
    const origins=d.pairs.map(pair=>pair[1]),moving=new Set(d.pairs.map(pair=>pair[0]));
    const selectedBox=o=>origins.some(a=>intersects(a,o));
    const removed=b.items.filter(o=>o.lift&&!o.hidden).map(o=>o.lift);
    const list=[];
    // Never warn for a second copy of a word already lifted off the
    // capture. For an edited text layer use its actual position.
    for(const o of b.items){
      if(moving.has(o)||o.hidden||o.opacity===0||o.r||o.direction||o.role==='source'||
          o.kind!=='text'&&o.lift?.kind!=='text')continue;
      const a=projected(o);
      if(!selectedBox(a))list.push(a);
    }
    const boxes=Picker.status().regions||[],words=Photo.candidates();
    if(words.length+boxes.length>1400)return;
    for(const a of [...words,...boxes]){
      if(a.kind!=='text'||a.w<8||a.h<6||a.h>122||a.w>580||a.w*a.h<80||
         a.surface||a.background||selectedBox(a)||removed.some(o=>intersects(o,a)))continue;
      list.push(a);
      if(list.length>480)return;
    }
    return list.length?list:undefined;
  }
  function checkOverlap(d){
    if(!d.obstacles)return;
    const frames=d.pairs.map(([o])=>projected(o)),hits=[];
    for(const b of d.obstacles){
      if(!frames.some(a=>{
        if(!intersects(a,b))return false;
        const w=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x);
        const h=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);
        return w>=5&&h>=4&&w*h>=Math.min(a.w*a.h,b.w*b.h)*.22;
      }))continue;
      if(hits.some(a=>intersects(a,b)))continue;
      hits.push(b);
      if(hits.length===6)break;
    }
    if(!!hits.length!==!!d.overlaps?.length)
      $('pickAnnouncement').textContent=hits.length?'Overlaps other content':'Overlap cleared';
    d.overlaps=hits;
  }
  // Canvas-only feedback. Export and original comparison never draw this.
  function markOverlap(c,hits,z){
    if(!hits?.length)return;
    c.save();c.scale(1/z,1/z);
    c.lineWidth=1.7;c.strokeStyle='#913500';c.fillStyle='#ffad3545';
    for(const {x,y,w,h} of hits){
      c.fillRect(x*z-2,y*z-2,w*z+4,h*z+4);
      c.setLineDash([]);c.strokeStyle='#fff4e4';c.strokeRect(x*z-2,y*z-2,w*z+4,h*z+4);
      c.setLineDash([5,3]);c.strokeStyle='#a63d00';c.strokeRect(x*z-2,y*z-2,w*z+4,h*z+4);
    }
    const a=hits[0],b=current(),left=-cam.x-b.left*z,top=-cam.y-b.top*z;
    const x=clamp((a.x+a.w/2)*z-44,left+6,left+art.clientWidth-94);
    const y=clamp(a.y*z>=top+36?a.y*z-33:(a.y+a.h)*z+9,top+6,top+art.clientHeight-28);
    c.setLineDash([]);c.beginPath();c.roundRect(x,y,88,23,11.5);
    c.fillStyle='#532207';c.fill();c.lineWidth=1;c.strokeStyle='#fff2d6';c.stroke();
    c.fillStyle='#ffc16a';c.fillRect(x+10,y+7,7,7);
    c.strokeStyle='#fff4d8';c.strokeRect(x+13.5,y+10.5,7,7);
    c.font='600 12px -apple-system, system-ui, sans-serif';
    c.textBaseline='middle';c.textAlign='left';c.fillStyle='#fff';
    c.fillText('Overlap',x+27,y+12);c.restore();
  }
  // The pointer may be far from the opposite end of a picked row.
  // Limit the shared displacement, never clamp members individually.
  // Use the lifted pixels (including any rim), not the smaller snap box.
  function travelArea(items,box){
    if(!current().capture||items.length<2||items.some(o=>o.direction))return;
    const ids=new Set(items.map(o=>o.id));
    const linked=current().items.filter(o=>!o.hidden&&ids.has(o.lift?.parentId)&&!ids.has(o.id));
    return linked.length?bounds([box,...linked.map(projected)]):box;
  }
  function travel(area,x,y,constrain=false,lines){
    if(!area)return {x,y};
    const {width,height}=current().capture;
    // Leave room to bring a partially cropped item back in. Oversize
    // groups still pan on the axis where they cannot fit.
    const limit=(v,p,size,end)=>size>end+.00001?v:
      clamp(v,Math.min(0,-p),Math.max(0,end-p-size));
    if(Math.abs(x)<1e-8)x=0;
    if(Math.abs(y)<1e-8)y=0;
    let dx=limit(x,area.x,area.w,width),dy=limit(y,area.y,area.h,height);
    if(lines&&(dx!==x||dy!==y)){
      lines.length=0;
      if(x!==dx&&(!constrain||!y||dx/x<=dy/y))lines.push({key:'x',value:x<0?0:width});
      if(y!==dy&&(!constrain||!x||dy/y<=dx/x))lines.push({key:'y',value:y<0?0:height});
    }
    if(constrain&&x&&y){
      const t=Math.min(dx/x,dy/y);
      dx=x*t;dy=y*t;
    }
    return {x:dx,y:dy};
  }
  function move(e,m){
    const d=drag,dx=m.x-d.m.x,dy=m.y-d.m.y;
    if(d.held)return;
    if(d.blocked){d.last=m;d.shift=e.shiftKey;return}
    if(!d.moved&&Math.hypot(dx,dy)*cam.z<3)return;
    d.last=m;d.moved=true;
    if(beginsBox(d,e)){
      // An explicit click still arms a deliberate drag from any part of it.
      d.mode='marquee';assign([]);
    }
    if(d.mode==='marquee'){
      const r={x:d.p.x+Math.min(0,dx),y:d.p.y+Math.min(0,dy),w:Math.abs(dx),h:Math.abs(dy)};
      const strict=!!(e.altKey||d.alt),board=current(),stamp=d.proposal;
      // Reuse the exact preview on a stationary release. WebKit can
      // deliver a different final coordinate without a preceding move.
      if(d.group&&stamp){
        if(stamp.board!==board||stamp.rev!==doc.revision||stamp.capture!==board.capture||
           stamp.generation!==Photo.generation||stamp.disabled!==Picker.disabled){
          for(const key of ['pool','batch','header','emblem','sparse','raised','splits','enclosures','checkGeneration'])delete d[key];
        }else if(d.pool&&!Photo.waiting&&strict===stamp.strict&&
            r.x===d.rect.x&&r.y===d.rect.y&&r.w===d.rect.w&&r.h===d.rect.h)return;
      }
      if(d.group)d.proposal={board,rev:doc.revision,capture:board.capture,generation:Photo.generation,disabled:Picker.disabled,strict};
      d.rect=r;
      const hits=fromBox(r,false,strict,d);
      d.matches=d.collect?extend(d.old,hits):hits;
      prepare(d.matches,d);
      paint();return;
    }
    if(!d.pairs){
      const real=insert(d.members,d.mode==='move'&&(d.alt||e.altKey));
      if(!real?.length){d.blocked=true;d.shift=e.shiftKey;return}
      d.pairs=real.map(o=>[o,projected(o)]);
      d.linked=[];
      const frames=new Map(d.pairs.map(pair=>[pair[0].id,pair]));
      for(const child of current().items){
        const pair=frames.get(child.lift?.parentId);
        if(pair&&!frames.has(child.id))d.linked.push({parent:pair[0],from:pair[1],child,initial:projected(child)});
      }
      d.base=d.pairs.length===1?d.pairs[0][1]:bounds(d.pairs.map(v=>v[1]));
      if(d.mode==='move')d.travel=travelArea(real,d.base);
      if(d.mode==='resize')d.limits=resizeLimits(d.pairs,d.h,d.base,travelArea(real,d.base),d.linked.map(m=>m.initial));
      // Snap fresh text to its selection. The transparent repair margin
      // belongs to the source mask, not the visible label or baseline.
      const lettering=d.members.every(a=>!a.id&&(a.photo==='word'||a.photo==='line'))&&
        real.every(o=>o.lift?.kind==='text'&&o.lift.photoMask);
      d.singleText=lettering&&real.length===1;
      d.snapBox=lettering?bounds(d.members.map(frame)):bounds(d.pairs.map(v=>v[1]));
      d.obstacles=overlapTargets(d);
      renderInspector();renderTree();
    }
    const b=d.base,center=pivot(b);
    if(d.mode==='node'){
      const [o,original]=d.pairs[0],q=pivot(original);
      const delta=rotate(dx,dy,-original.r);
      const pts=original.points.map(([u,v],i)=>[u*original.w+(i===d.h.index?delta.x:0),v*original.h+(i===d.h.index?delta.y:0)]);
      const xs=pts.map(a=>a[0]),ys=pts.map(a=>a[1]);
      const x=Math.min(...xs),y=Math.min(...ys);
      const w=Math.max(1,Math.max(...xs)-x),h=Math.max(1,Math.max(...ys)-y);
      const offset=rotate(x+(w-original.w)*original.px,y+(h-original.h)*original.py,original.r);
      storeObject(o,{...original,x:q.x+offset.x-original.px*w,y:q.y+offset.y-original.py*h,w,h,
        points:pts.map(([x1,y1])=>[(x1-x)/w,(y1-y)/h])});
    }else if(d.mode==='move'){
      let x=dx,y=dy;guides=[];
      if(e.shiftKey){
        const angle=Math.round(Math.atan2(y,x)/(Math.PI/4))*Math.PI/4;
        const dist=x*Math.cos(angle)+y*Math.sin(angle);
        x=dist*Math.cos(angle);y=dist*Math.sin(angle);
      }else if(snapping&&!e.ctrlKey){
        const ids=new Set(selected);
        const stops=current().items.filter(o=>!o.hidden&&!ids.has(o.id)&&!o.direction).map(o=>bounds([projected(o)]));
        const width=widthOf(current());
        const height=size(current(),width).height;
        stops.push({x:0,y:0,w:width,h:height});
        // A two-pixel correction to a board-spanning selection shifts
        // every line at once. Keep that guide close to the release.
        const radius=d.snapBox.w>=width/2||d.snapBox.h>=height/2?1.5:3;
        // At fit zoom a five-screen-pixel magnet can erase an intentional
        // six-point text indent. Keep the guide inside a small nudge.
        const tolerance=d.singleText?Math.min(1.5,3/cam.z):
          d.pairs.length>1?Math.min(radius,radius/cam.z):5/cam.z;
        const s=snap({...d.snapBox,x:d.snapBox.x+x,y:d.snapBox.y+y},stops,tolerance,d.snapBox);
        x+=s.delta.x;y+=s.delta.y;guides=s.guides;
      }
      if(d.travel){
        const next=travel(d.travel,x,y,e.shiftKey,guides);
        const limited=Math.abs(x-next.x)+Math.abs(y-next.y)>.001;
        ({x,y}=next);
        d.boundary=limited?('Edge · x '+round(x)+'  y '+round(y)+' px').replaceAll('-','−'):'';
        d.stationary=Math.abs(x)<.00001&&Math.abs(y)<.00001;
      }
      for(const [o,p] of d.pairs)storeObject(o,{...p,x:p.x+x,y:p.y+y});
    }else if(d.mode==='resize'){
      resizeLayers(d.pairs,d.h,dx,dy,e.shiftKey,e.altKey||d.alt,d);
      if(d.held){paint();return}
    }else{
      const p=local(m);
      let delta=(Math.atan2(p.y-center.y,p.x-center.x)-Math.atan2(d.p.y-center.y,d.p.x-center.x))*180/Math.PI;
      if(e.shiftKey)delta=Math.round((b.r+delta)/45)*45-b.r;
      for(const [o,f] of d.pairs){
        const a=pivot(f),rot=rotate(a.x-center.x,a.y-center.y,delta);
        storeObject(o,{...f,x:f.x+center.x+rot.x-a.x,y:f.y+center.y+rot.y-a.y,r:round(f.r+delta)});
      }
    }
    for(const {parent,from,child,initial} of d.linked){
      storeObject(child,KD.followFrame({...initial},from,projected(parent)));
    }
    checkOverlap(d);
    paint();
  }
  // Keep membership alongside the history entry. No OCR or transient
  // candidates enter the saved document. A new recognition invalidates
  // pending regions, even when the restored pixels happen to match.
  const transforms=new WeakMap();
  function rememberGroup(d){
    const b=current();
    if(timeline.previous()!==d.prev||!b.capture||!d.members.length||
       d.pairs.length!==d.members.length||!d.members.some(a=>!a.id))return;
    transforms.set(d.prev,{board:b.id,ref:b.capture.ref,generation:Photo.generation,
      pending:d.members.map(o=>o.id||o),moved:d.pairs.map(([o])=>o.id)});
  }
  function revisit(next){
    const note=transforms.get(next?timeline.previous():doc),b=current();
    if(!note||note.board!==b.id||b.capture?.ref!==note.ref||!enabled()||Picker.disabled||
       Photo.generation!==note.generation||Photo.waiting||drag)return;
    const items=new Map(b.items.map(o=>[o.id,o]));
    const restored=(next?note.moved:note.pending).map(a=>typeof a==='object'?a:items.get(a));
    if(restored.some(a=>!a||(a.id?!pickable(a):Picker.conflict(a))))return;
    assign(restored);
  }
  function finish(d,cancel){
    if(d.held){if(!cancel)toast(d.held);return}
    if(d.overlaps||d.boundary)$('pickAnnouncement').textContent=!cancel&&d.boundary||d.pairs.length+' selected';
    if(d.collect){
      if(cancel)assign(d.old);
      else if(d.moved)assign(d.matches,d.batch);
      else if(d.a)assign(toggle(d.old,d.a));
      else paint();
      return;
    }
    if(d.group){
      tool='select';
      if(cancel||!d.matches?.length){
        assign(d.old);
        if(!cancel)toast(noLayers);
      }else assign(d.add?d.matches.reduce(toggle,d.old):d.matches,d.batch,edgeAtRelease(d));
      return;
    }
    if(cancel||d.stationary){
      if(d.pairs)doc=d.prev;
      assign(d.old.map(a=>a.id?current().items.find(o=>o.id===a.id):a).filter(Boolean));return;
    }
    if(d.blocked){
      if(d.last&&['move','resize'].includes(d.mode))
        SceneView.remember(d.members,d.last.x-d.m.x,d.last.y-d.m.y,d.mode==='resize'?d.h:null,d.shift,d.alt);
      paint();return;
    }
    if(d.mode==='marquee'){
      if(!d.moved&&!d.old.length)Photo.miss(d.p);
      if(d.moved)assign(d.add?d.matches.reduce(toggle,d.old):d.matches,d.batch,edgeAtRelease(d));
      return;
    }
    if(!d.moved){
      if(d.gap)assign(d.a?[d.a]:[]);
      else if(d.has&&d.add)assign(toggle(d.old,d.a));
      else if(d.has&&d.old.length>1&&!d.add)assign([d.a]);
      if(window.InPlace?.colorMode&&!d.add&&members().length===1){
        Appearance.open(members()[0]);
      }
      return;
    }
    if(d.pairs){
      const pending=d.mode==='move'&&!d.alt&&Picker.checkFill(d.members,d.pairs);
      if(pending){
        const [item,start]=d.pairs[0],end=projected(item);
        doc=d.prev;
        const refs=d.members.map(a=>a.id?current().items.find(o=>o.id===a.id):a);
        const choice=pending(refs);
        assign(refs);
        InPlace.warn(choice);
        SceneView.remember(refs,end.x-start.x,end.y-start.y);
        const question=Picker.fillChoice(choice);
        toast(question?.corners?'Preview the move to choose blended or solid corners.':
          question?.fill?'This background is different. Choose a fill opacity before moving.':
          'The fill is uncertain. Check the new background before moving.');
        return;
      }
      commit(d.prev);rememberGroup(d);sync();
      if(d.overlaps?.length)$('pickAnnouncement').textContent='Selection overlaps other content';
      if(d.members.some(a=>a.clipped))toast('Only the visible part moved. Check the covered edge.');
      else if(d.members.some(a=>!a.id)&&d.pairs.some(([o])=>o.lift?.scene))
        toast('Background estimated. Review it in Scene.');
      else if(d.members.some(a=>!a.id)&&d.pairs.some(([o])=>o.lift?.matte||o.lift?.inkMask))
        toast('Background estimated. Use Compare to check the original area.');
      if(d.mode==='move'&&current().capture&&doc.revision!==d.prev.revision)
        AnteMatte.checkMove(d.pairs.map(([o])=>o)).catch(()=>{});
    }
  }
  // Keep provisional cuts and transforms out of the editable document.
  // The preview lives outside the live document until the whole selection
  // passes the size, ownership and lock checks and the user accepts it.
  function sceneDraft(){
    const board=current(),revision=doc.revision,list=members(),width=widthOf(board);
    if(!board.capture||!list.length||list.some(o=>o.lock||o.hidden||o.direction))return;
    const draft=clone(board),refs=list.map(o=>o.id?draft.items.find(v=>v.id===o.id):o);
    if(refs.some(o=>!o))return;
    const items=insert(refs,false,draft,null,true);
    if(!items||items.length!==list.length)return;
    const valid=()=>board===current()&&doc.revision===revision&&widthOf(board)===width&&enabled()&&
      members().length===list.length&&members().every((a,i)=>a===list[i]);
    const ids=items.map(o=>o.id);
    function check(){
      if(!valid())throw Error('Selection changed. Close and select again.');
      // Recompute attached children from their original pose on every
      // preview, including a second correction in the same dialog.
      for(const child of draft.items)if(ids.includes(child.lift?.parentId)){
        const original=board.items.find(a=>a.id===child.id);
        if(original)for(const key of ['x','y','w','h','r','px','py','size','tracking','radius'])child[key]=original[key];
      }
      KD.follow(draft,board);
      const next={...doc,boards:doc.boards.map(b=>b===board?draft:b)};
      validate(next);
      if(!fitsCopy({...snapshot(),doc:next}))throw Error('This edit exceeds the editable file limit.');
      const locks=board.items.filter(o=>!o.hidden&&o.lock&&o.role!=='source');
      for(const item of items)if(locks.some(o=>intersects(rect(o),rect(item))&&
        !intersects(rect(o),list[items.indexOf(item)])))throw Error('A locked layer is in the way.');
      if(locks.some(o=>o.lift?.parentId&&JSON.stringify(draft.items.find(v=>v.id===o.id))!==JSON.stringify(o)))
        throw Error('A linked layer is locked.');
    }
    function place({dx,dy,handle,shift,alt}){
      const pairs=items.map(o=>[o,projected(o)]);
      if(!handle){
        for(const [o,p]of pairs)storeObject(o,{...p,x:p.x+dx,y:p.y+dy});
        return;
      }
      resizeLayers(pairs,handle,dx,dy,shift,alt);
    }
    function apply(){
      check();
      edit(()=>{board.items=draft.items;reset();Picker.clear();selected=ids});
      return doc.revision!==revision;
    }
    return {draft,board,items,list,valid,check,place,apply};
  }
  // A pair of equal, measured cells can exchange places without
  // estimating hidden pixels. Keep the underlying capture unchanged.
  function canSwap(list=members()){
    const b=current(),cap=b.capture;
    if(!cap||list.length!==2||tool==='inside'||Picker.disabled||before||b.items.length>2998||
       list.some(a=>a.id||!a.gridCell||a.manual||a.background||a.correction||
         a.r||a.unit!=='card'||a.kind!=='group'||a.w*a.h*cap.scale**2>1600000))return false;
    const [a,c]=list;
    if(a.w!==c.w||a.h!==c.h||intersects(a,c))return false;
    const regions=Picker.status().regions;
    if(!list.every(k=>regions.includes(k)&&!Picker.conflict(k)))return false;
    return !b.items.some(o=>o.role!=='source'&&!o.direction&&list.some(k=>
      intersects(k,rect(o))||o.lift&&intersects(k,o.lift)));
  }
  function swapCards(){
    const list=members();
    if(drag||!canSwap(list))return;
    const b=current(),s=b.capture.scale,source=b.items[0],image=picture(source.src);
    if(!image.naturalWidth)return;
    const pair=[];
    for(const a of list){
      const dst=a===list[0]?list[1]:list[0];
      const canvas=document.createElement('canvas'),w=a.w*s,h=a.h*s;
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,a.x*s,a.y*s,w,h,0,0,w,h);
      const d=ctx.getImageData(0,0,w,h).data;
      for(let j=3;j<d.length;j+=4)if(d[j]!==255){
        toast('These cards contain transparent pixels. Choose two opaque cards.');return;
      }
      const src=canvas.toDataURL();
      if(!src.startsWith('data:image/png;base64,'))return;
      pair.push(object('image','Card',dst.x,dst.y,a.w,a.h,{src,stretch:true,
        cardOrigin:{source:source.id,x:a.x,y:a.y,w:a.w,h:a.h}}));
    }
    for(const o of pair)picture(o.src);
    edit(()=>{
      b.items.push(...pair);
      reset();Picker.clear();selected=pair.map(o=>o.id);
    });
  }
  // Each new option starts at the same positions, including after Reverse.
  function layoutTrial(copies=false,onBlocked){
    const board=current(),revision=doc.revision,list=members();
    if(list.length<2||list.some(o=>o.direction||o.r||o.lock||o.hidden))return;
    const base=clone(board);
    const refs=list.map(o=>o.id?base.items.find(v=>v.id===o.id):o);
    const made=insert(refs,copies,base,onBlocked);
    if(!made||made.length!==list.length||made.some(o=>o.lift?.repair||copies&&o.lift))return;
    const ids=made.map(o=>o.id);
    const originals=made.map(o=>projected(o));
    const spacing=DesignCheck.spacing(originals);
    const area=bounds(originals),axis=spacing?(spacing.axis==='row'?'x':'y'):area.w>=area.h?'x':'y';
    const order=originals.map((_,i)=>i).sort((i,j)=>originals[i][axis]-originals[j][axis]);
    const locks=board.items.filter(o=>o.lock&&!o.hidden&&o.role!=='source').map(rect);
    const width=widthOf(board),height=size(board,width).height;
    const valid=()=>{
      if(board!==current()||revision!==doc.revision||width!==widthOf(board)||!enabled())return false;
      const live=new Set(members());
      return list.length===live.size&&list.every(o=>live.has(o));
    };
    let candidate,extentBox;
    function preview(mode,gap,reverse,factor=1){
      candidate=null;extentBox=area;
      if(!valid())return 'Selection changed. Close and select again.';
      if(mode==='original')return '';
      const scaling=mode==='scale';
      if(scaling&&copies)return 'Choose a row or column.';
      if(!['row','column','scale'].includes(mode)||!Number.isFinite(gap)||gap<0)return 'Choose a layout and spacing.';
      const row=mode==='row',main=row?'x':'y',cross=row?'y':'x',length=row?'w':'h',depth=row?'h':'w';
      const limit=row?width:height;
      const extent=originals.reduce((s,p)=>s+p[length],0)+gap*(ids.length-1);
      if(scaling){
        if(!Number.isFinite(factor)||area.w*factor>width||area.h*factor>height||
          originals.some(p=>Math.min(p.w,p.h)*factor<1))return 'This group cannot fit at that size.';
      }else if(extent>limit||originals.some(p=>p[depth]>(row?height:width))){
        return 'Too wide or tall. Reduce spacing or switch layout.';
      }
      const draft=clone(base),items=new Map(draft.items.map(o=>[o.id,o]));
      let offset=clamp(Math.round(area[main]+(area[length]-extent)/2),0,limit-extent);
      let centerLine=area[cross]+area[depth]/2;
      if(copies){
        // Never put a photo copy on top of the protected original. Place the
        // row or column on its nearest free side, or refuse before applying.
        const size=Math.max(...originals.map(o=>o[depth])),crossLimit=row?height:width;
        const occupied=[area,...board.items.filter(o=>!o.hidden&&o.role!=='source').map(rect)];
        // A phone can fit two columns one above the other even when it
        // cannot fit a second column to the left or right. Try all four
        // edges without shifting, shrinking or covering the originals.
        const middle=clamp(Math.round(centerLine-size/2),0,crossLimit-size);
        const options=[
          [offset,Math.ceil(area[cross]+area[depth]+8)],
          [offset,Math.floor(area[cross]-8-size)],
          [Math.ceil(area[main]+area[length]+8),middle],
          [Math.floor(area[main]-8-extent),middle]
        ];
        const start=options.find(([along,across])=>{
          const region={[main]:along,[cross]:across,[length]:extent,[depth]:size};
          return along>=0&&along+extent<=limit&&across>=0&&across+size<=crossLimit&&
            !occupied.some(o=>intersects(o,region));
        });
        if(!start)return 'No clear space beside the originals. Try the other layout.';
        offset=start[0];centerLine=start[1]+size/2;
      }
      for(const i of reverse?[...order].reverse():order){
        const p=originals[i],o=items.get(ids[i]);
        const center=clamp(Math.round(centerLine-p[depth]/2),0,(row?height:width)-p[depth]);
        const target=scaling?{
          ...p,x:clamp(area.x+area.w*(1-factor)/2,0,width-area.w*factor)+(p.x-area.x)*factor,
          y:clamp(area.y+area.h*(1-factor)/2,0,height-area.h*factor)+(p.y-area.y)*factor,
          w:p.w*factor,h:p.h*factor,size:p.size*factor,tracking:p.tracking*factor,radius:p.radius*factor
        }:{...p,[main]:offset,[cross]:center};
        if(locks.some(l=>intersects(l,target)&&!intersects(l,p)))return 'A locked layer is in the way.';
        storeObject(o,target);
        if(scaling&&o.fixedLabel)AnteButtonFit.scaled(o,factor);
        offset+=p[length]+gap;
      }
      KD.follow(draft,board);
      if(board.items.some(o=>o.lock&&o.lift?.parentId&&JSON.stringify(items.get(o.id))!==JSON.stringify(o)))
        return 'A linked layer is locked.';
      const next={...doc,boards:doc.boards.map(b=>b===board?draft:b)};
      try{validate(next)}catch{return 'These layers cannot be separated safely.'}
      candidate=draft;extentBox=bounds([...ids.map(id=>projected(items.get(id))),...(copies?originals:[])]);
      return '';
    }
    function apply(){
      if(!candidate||!valid())return false;
      edit(()=>{board.items=candidate.items;reset();Picker.clear();selected=ids});
      return doc.revision!==revision;
    }
    function copyAxis(gap){
      if(spacing)return spacing.axis;
      const wide=originals.reduce((sum,p)=>sum+p.w,0)+gap*(originals.length-1)>width;
      return wide?'column':'row';
    }
    return {board,preview,apply,copies,spacing,copyAxis,get shown(){return candidate||board},get area(){return extentBox}};
  }
  function scaleGroup(factor){
    const trial=layoutTrial();
    if(!trial){toast('Choose separate layers that can move without a repair.');return}
    const error=trial.preview('scale',0,false,factor);
    if(error){toast(error);return}
    if(!trial.apply())toast('Could not resize this selection.');
  }
  function arrange(how){
    const list=members();
    if(list.length<2||list.some(o=>!o.id||o.lock||o.hidden||o.direction||o.r))return;
    const vertical=how==='top'||how==='vertical',coord=vertical?'y':'x',dim=vertical?'h':'w';
    const ordered=list.map(o=>[o,projected(o)]).sort((a,b)=>a[1][coord]-b[1][coord]);
    const start=ordered[0][1][coord],last=ordered.at(-1)[1];
    const space=last[coord]+last[dim]-start-ordered.reduce((sum,[,o])=>sum+o[dim],0);
    const distribute=how==='horizontal'||how==='vertical';
    if(distribute&&(list.length<3||space<0)){toast('Allow more space between these layers.');return}
    let next=start;
    const plan=ordered.map(([o,p])=>{
      const target={...p,[coord]:next};
      if(distribute)next+=p[dim]+space/(list.length-1);
      return [o,target];
    });
    const locks=current().items.filter(o=>o.lock&&!o.hidden&&o.role!=='source').map(rect);
    if(plan.some(([o,p])=>locks.some(l=>intersects(l,p)&&!intersects(l,rect(o))))){
      toast('Locked artwork is in the way.');return;
    }
    edit(()=>{for(const [o,p] of plan)storeObject(o,p)});
  }
  function draw(c,z){
    if(window.Appearance?.active)return;
    const list=members(),d=drag?.kind==='selection'?drag:null;
    const h=handlesFor(list);
    c.save();c.lineWidth=1.3/z;c.strokeStyle=light?'#354cb8':'#99b1ff';
    // Two chosen ends can enclose a third, unselected item. Keep the
    // group grips but distinguish the members from the space between.
    // These marks live only on the interactive canvas.
    const emphasize=!d&&list.length<=24;
    const membersOutline=()=>{
      for(const a of list){
        const f=frame(a);
        selection(c,f,z,c.strokeStyle,false);
        if(!emphasize||f.r||f.w*z<10||f.h*z<6)continue;
        c.save();
        if(multi){
          c.fillStyle='#5773ff29';
          c.fillRect(f.x,f.y,f.w,f.h);
        }
        const inset=Math.min(6/z,f.w*.18);
        c.lineCap='round';c.beginPath();
        c.moveTo(f.x+inset,f.y-2/z);c.lineTo(f.x+f.w-inset,f.y-2/z);
        c.lineWidth=4/z;c.strokeStyle='#ffffffda';c.stroke();
        c.lineWidth=2.5/z;c.strokeStyle='#415add';c.stroke();c.restore();
      }
    };
    if(multi&&!d?.rect){
      membersOutline();
    }else if(h&&!multi&&tool!=='group'){
      if(list.length>1)membersOutline();
      if(!h.nodes){
        c.save();
        if(list.length>1&&emphasize)c.setLineDash([4/z,3/z]);
        selection(c,h.box,z,c.strokeStyle,false);
        c.restore();
      }
      else stroke(c,h.grips.map(g=>[g.x,g.y]),c.strokeStyle,1.2/z);
      let prev;
      for(const g of h.grips){
        if(prev&&g.index!==h.grips.length-1&&Math.hypot(prev.x-g.x,prev.y-g.y)*z<9)continue;
        prev=g;
        const k=7.5/z;c.fillStyle='#fff';c.fillRect(g.x-k/2,g.y-k/2,k,k);
        c.strokeRect(g.x-k/2,g.y-k/2,k,k);
      }
    }
    markOverlap(c,d?.overlaps,z);
    if(d?.boundary){
      c.save();c.scale(1/z,1/z);
      c.font='600 12px -apple-system, system-ui, sans-serif';
      const w=c.measureText(d.boundary).width+22;
      const x=clamp(d.last.sx-w/2,6,art.clientWidth-w-6)-cam.x-current().left*z;
      const y=clamp(d.last.sy>40?d.last.sy-34:d.last.sy+14,6,art.clientHeight-30)-cam.y-current().top*z;
      c.beginPath();c.roundRect(x,y,w,24,12);c.fillStyle='#202432';c.fill();
      c.lineWidth=1;c.strokeStyle='#dce1ff';c.stroke();
      c.textBaseline='middle';c.textAlign='left';c.fillStyle='#fff';
      c.fillText(d.boundary,x+11,y+12);c.restore();
    }
    if(preview?.board===current()&&!d){
      const item=preview.item,a=frame(item);
      c.save();c.lineWidth=2/z;c.strokeStyle='#633bd8';c.fillStyle='#9574ff38';
      Photo.highlight(c,item);c.strokeRect(a.x,a.y,a.w,a.h);c.restore();
    }
    const near=d?.rect?d.edge:!d&&!preview&&neighbor(list);
    if(near){
      const {x,y,w,h}=near;
      c.save();c.setLineDash([4/z,3/z]);c.strokeStyle=light?'#904600':'#ffbb61';
      c.lineWidth=1.7/z;c.strokeRect(x,y,w,h);c.restore();
    }
    if(d?.rect){
      for(const a of d.matches)selection(c,frame(a),z,c.strokeStyle,false);
      c.setLineDash([4/z,3/z]);const {x,y,w,h}=d.rect;
      c.fillStyle='#879aff18';c.fillRect(x,y,w,h);c.strokeRect(x,y,w,h);
    }
    c.restore();
  }
  function hover(p,e){
    if(tool==='group'){Picker.move(null,null);return 'crosshair'}
    const list=members(),g=!multi&&grip(p,list,e.pointerType==='touch');
    if(g)Picker.move(p,null);
    if(g)return g.kind==='node'?'crosshair':g.kind==='turn'?'crosshair':g.u===.5?'ns-resize':g.t===.5?'ew-resize':g.u===g.t?'nwse-resize':'nesw-resize';
    const a=target(p,e,list);
    if(multi){
      Picker.move(p,null);
      previewLayer(a);
      return list.some(member=>a&&same(member,a))?'pointer':a?'copy':'default';
    }
    if(groupGap(p,e,list,a)){Picker.move(p,null,null);return 'move'}
    Picker.move(p,a&&!a.id?current().items[0]:null,a);
    return a&&list.some(member=>same(member,a))?'move':'default';
  }
  // A path's transparent bounding box should not block the artwork below.
  function onShape(o,p,scale=current().capture?.scale||1){
    if(!hit(o,p.x,p.y,6/cam.z))return false;
    if(o.lift?.kind==='image'&&o.lift.photoMask&&o.kind==='image'){
      const q=pivot(o),v=rotate(p.x-q.x,p.y-q.y,-o.r);
      return Photo.occupied(o.lift,v.x/o.w+o.px,v.y/o.h+o.py,scale);
    }
    if(o.kind==='ellipse'){
      const q=pivot(o),v=rotate(p.x-q.x,p.y-q.y,-o.r);
      return Math.hypot((v.x/o.w+o.px-.5)*2,(v.y/o.h+o.py-.5)*2)<=1;
    }
    if(!o.points?.length)return hit(o,p.x,p.y,1/cam.z);
    let a;
    for(const [x,y] of o.points){
      const b=point(o,x,y);
      if(a){
        const dx=b.x-a.x,dy=b.y-a.y;
        const t=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
        if(Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)<Math.max(6/cam.z,o.size/2))return true;
      }
      a=b;
    }
    return false;
  }
  function shiftSelection(k,n=1){
    if(!enabled())return;
    const old=members(),fresh=old.some(o=>!o.id);
    if(!fresh&&(k==='d'||!current().capture||old.length<2))return;
    edit(()=>{
      // A provisional lift may gain a few pixels while its mask is
      // resolved. If that leaves no room, undo the insert as well.
      const board=current(),prior=fresh&&old.length>1&&k!=='d'?board.items.slice():null;
      const made=fresh?insert(old,k==='d'):old;if(!made)return;
      const area=made.length>1&&k!=='d'?travelArea(made,bounds(made.map(projected))):null;
      const {x,y}=travel(area,k==='d'?18:k==='arrowleft'?-n:k==='arrowright'?n:0,
        k==='d'?18:k==='arrowup'?-n:k==='arrowdown'?n:0);
      if(area&&Math.abs(x)<.00001&&Math.abs(y)<.00001){
        if(prior){board.items=prior;assign(old)}
        return;
      }
      for(const o of made){
        const a=projected(o);
        a.x+=x;a.y+=y;
        storeObject(o,a);
      }
    });
  }
  function key(e,k,cmd){
    if(!enabled())return false;
    if(k==='escape'&&tool==='group'){setTool('select');return true}
    if(k==='escape'&&members().length){assign([]);return true}
    if(k==='escape'&&tool==='inside'){setTool('select');return true}
    if(cmd&&k==='a'){
      assign(e.shiftKey?[]:fromBox(null,true));return true;
    }
    const arrows=k.startsWith('arrow');
    if((arrows||cmd&&k==='d')&&(pending().length||arrows&&current().capture&&members().length>1)){
      shiftSelection(k,e.shiftKey?10:1);
      return true;
    }
    return false;
  }
  return {duplicatePending:()=>shiftSelection("d"),arrange,scaleGroup,enabled,reset,revisit,layersAt,previewLayer,onShape,down,move,finish,draw,hover,key,members,assign,pending,
    get multi(){return multi},toggleMulti,canSwap,swapCards,layoutTrial,sceneDraft,neighbor,includeEdge};
})();
