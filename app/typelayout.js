'use strict';
// Keep the source mask fixed. Preview geometry is recomputed from the starting
// frame on every keystroke so an undo, cancellation or mode change is lossless.
const TypeLayout=(()=>{
  const row=$('typeLayout'),tracking=$('typeTracking'),hint=$('typeMeasure');
  const buttons=[...row.querySelectorAll('[data-flow]')];
  const choice=$('baselineChoice'),note=$('baselineNote');
  const actions=[...choice.querySelectorAll('[data-baseline]')];
  const space=$('wordSpace'),spaceNote=$('wordSpaceNote'),spaceButton=$('useWordSpace');
  const ctx=document.createElement('canvas').getContext('2d');
  function inspect(s,o){
    const b=s.board,a=o.lift,k=b.capture.scale,region=s.region;
    if(a.kind!=='text'||a.repair||a.inkMask||o.r||a.x!==o.x||a.y!==o.y||a.h!==o.h||
       ![a.x,a.y,a.w,a.h].every(Number.isInteger)||a.h>320||a.w<3)return;
    const end=a.x+a.w,width=b.capture.width-a.x,h=a.h*k,w=width*k;
    if(w*h>2200000||w<=0)return;
    const bitmap=picture(b.items[0].src);
    if(!bitmap.naturalWidth)return;
    const strip=document.createElement('canvas');strip.width=w;strip.height=h;
    const c=strip.getContext('2d',{willReadFrequently:true});
    c.drawImage(bitmap,-a.x*k,-a.y*k);
    const pixels=c.getImageData(0,0,w,h).data;
    // Require a dominant, opaque paper color even for a Vision word. On a
    // curved label or photo keep the original box rather than erasing texture.
    const counts=new Map(),edge=a.w*k;
    let peak=0,background=0;
    for(let y=0;y<h;y++)for(let x=0;x<edge;x++){
      const i=4*(y*w+x);if(pixels[i+3]!==255)return;
      const v=(pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2];
      const n=(counts.get(v)||0)+1;counts.set(v,n);
      if(n>peak){peak=n;background=v}
    }
    if(peak<edge*h*.48)return;
    const rgb=[background>>16,background>>8&255,background&255];
    const delta=i=>Math.max(Math.abs(pixels[i]-rgb[0]),Math.abs(pixels[i+1]-rgb[1]),Math.abs(pixels[i+2]-rgb[2]),255-pixels[i+3]);
    let top=h,bottom=0,left=edge,right=0;
    const occupied=new Uint8Array(width);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const diff=delta((y*w+x)*4);
      if(diff>2)occupied[Math.floor(x/k)]=1;
      if(x>=edge||diff<4)continue;
      top=Math.min(top,y);bottom=Math.max(bottom,y+1);
      left=Math.min(left,x);right=Math.max(right,x+1);
    }
    if(bottom-top<3||right-left<2)return;
    const ink={top:top/k,bottom:bottom/k,width:(right-left)/k,left:left/k};
    // On flat artwork a mask's average includes antialiased edge pixels.
    // Prefer repeated solid ink consistent with the existing color estimate.
    if(s.replacing&&!s.raw&&a.photoMask&&/^#[0-9a-f]{6}$/i.test(o.fill)){
      const seed=o.fill.slice(1).match(/../g).map(v=>parseInt(v,16));
      const distance=(u,v)=>Math.max(...u.map((n,i)=>Math.abs(n-v[i])));
      const contrast=distance(seed,rgb);
      let best=contrast;
      for(const [value,count] of counts){
        if(count<Math.max(4,k*k)||value===background)continue;
        const colour=[value>>16,value>>8&255,value&255],d=distance(colour,rgb);
        if(d>best&&distance(colour,seed)<=Math.max(2,contrast*.25)){
          best=d;ink.solid='#'+value.toString(16).padStart(6,'0');
        }
      }
    }
    const stop=(u)=>{
      let j=u-a.x;
      while(j<width&&!occupied[j])j++;
      return a.x+j;
    };
    // Respect existing transforms and locks as well as pixels in the source.
    const blockers=b.items.filter(v=>v!==s.raw&&v.role!=='source'&&!v.hidden)
      .map(v=>bounds([projected(v)])).filter(r=>r.y<a.y+a.h&&r.y+r.h>a.y&&r.x+r.w>end);
    const limit=Math.min(b.capture.width,...blockers.map(r=>r.x));
    function room(x){return Math.max(0,Math.floor(Math.min(limit,stop(x))-x-1))}
    const next=stop(end);
    const clear=room(end);
    const container=region?.parentButton||region?.background?.surface?.shape==='button'||
      Picker.status().regions.find(r=>r.kind==='button'&&a.x>=r.x&&end<=r.x+r.w&&a.y>=r.y&&a.y+a.h<=r.y+r.h);
    const result={ink,paper:background,clear,center:!!container||a.unit==='letter'};
    // A suffix must belong to the same detected line and be safe to lift
    // independently. Never infer a relationship from empty space alone.
    const line=region?.line||(s.analysis&&a.unit==='word'?s.base?.lift:null);
    if(container||s.raw||!line||line.y<a.y||line.y+line.h>a.y+a.h||a.unit==='letter'||next>=line.x+line.w||
       next-end>a.h*1.25||next<end||line.x+line.w>limit||a.y<1||a.y+a.h>=b.capture.height)return result;
    let last=Math.min(b.capture.width-1,Math.ceil(line.x+line.w));
    while(last>next&&!occupied[last-1-a.x])last--;
    if(last-next<3||occupied[last-a.x]||occupied[next-1-a.x])return result;
    const tail={x:Math.max(end,next-1),y:a.y,w:0,h:a.h,kind:'text',name:'Following text'};
    tail.w=last-tail.x;
    if(Picker.conflict(tail))return result;
    const cut=Picker.makeCut(tail,true);
    if(!cut||cut.lift.repair||cut.lift.estimated||cut.lift.photoMask||cut.lift.inkMask||
        parseInt(cut.lift.fill.slice(1),16)!==background)return result;
    // No shifted pixels may cover other ink or a previously edited layer.
    const space=room(last);
    if(space<=clear||blockers.some(r=>r.x<last&&r.x+r.w>end))return result;
    picture(cut.src);
    return {...result,tail:cut,space};
  }
  function geometry(o){
    const runs=o.runs?.filter(r=>r.font||r.weight||r.scale).map(r=>[r.from,r.to,r.font,r.weight,r.scale]);
    return JSON.stringify([o.text,o.font,o.size,o.weight,o.tracking,runs||[]]);
  }
  function start(s){
    const o=s.draft;
    // A measured poster word has its own mask on a non-uniform photo.
    // Pin its cap baseline and leading edge, without claiming space beyond it.
    const ink=s.replacing&&!s.raw&&s.region&&!s.region.correction&&Photo.displayBox(s.region);
    const scan=ink?{ink,center:true,poster:true,clear:0}:inspect(s,o);
    if(scan?.ink.solid)o.fill=scan.ink.solid;
    const mode=o.typeLayout?.mode||(!scan||scan.center?'fit':'preserve');
    return {draft:o,x:o.x,w:o.w,h:o.h,align:o.align,size:o.size,initial:geometry(o),base:o.typeLayout,
      mode:mode==='reflow'?'preserve':mode,scan,original:s.guess?o.text:'',originalFont:o.font,originalWeight:o.weight};
  }
  // The same rasterizer used for export can measure the actual top and
  // bottom of the old glyphs. Only trust a sample that fits both dimensions.
  function measuredBaseline(t,k){
    const o=t.draft,ink=t.scan.ink;
    const key=JSON.stringify([t.original,o.font,o.weight,o.size,k]);
    if(t.sample?.key===key)return t.sample.y;
    t.sample={key};
    const w=Math.ceil(ink.width*k)+16,h=Math.ceil(o.h*k*3)+8;
    if(w*h>190000||o.size>o.h*2||t.original.length>120)return;
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d',{willReadFrequently:true}),y=Math.floor(h*.65);
    fontFor(c,{...o,size:o.size*k,tracking:0});c.textBaseline='alphabetic';
    const metrics=c.measureText(t.original);
    c.fillText(t.original,8+Math.round(metrics.actualBoundingBoxLeft),y);
    const alpha=c.getImageData(0,0,w,h).data;
    let l=w,r=0,top=h,bottom=0;
    for(let i=0;i<w*h;i++){
      if(alpha[i*4+3]<6)continue;
      const x=i%w,row=Math.floor(i/w);
      l=Math.min(l,x);r=Math.max(r,x+1);
      top=Math.min(top,row);bottom=Math.max(bottom,row+1);
    }
    if(!l||!top||r>=w||bottom>=h||r<=l||Math.abs(r-l-ink.width*k)>1||
        Math.abs(bottom-top-(ink.bottom-ink.top)*k)>1)return;
    t.sample.y=clamp((ink.top+(y-top)/k)/o.h,.18,.97);
    return t.sample.y;
  }
  function calibrate(s,t){
    const o=t.draft,ink=t.scan?.ink;
    if(!s.replacing||!ink||!t.original||t.original.includes('\n'))return;
    const sample={...o,font:t.originalFont,weight:t.originalWeight,size:100,tracking:0};
    fontFor(ctx,sample);ctx.textBaseline='alphabetic';
    const m=ctx.measureText(t.original),height=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
    if(height<10)return;
    const size=100*(ink.bottom-ink.top)/height;
    if(size<.45*t.size||size>1.45*t.size)return;
    if(!s.choseSize){o.size=round(size);o.leading=o.h/o.size}
    t.baseline=clamp((ink.top+m.actualBoundingBoxAscent*size/100)/o.h,.18,.97);
    const precise=measuredBaseline(t,s.board.capture.scale);
    if(precise!=null){
      t.baseline=precise;
      if(!s.choseTracking)o.tracking=0;
      return;
    }
    if(!s.choseTracking&&t.original.length>=3){
      const spacing=(ink.width-(m.actualBoundingBoxLeft+m.actualBoundingBoxRight)*size/100)/(t.original.length-1);
      const repeat=t.spaced&&spacing>0&&spacing<=Math.min(20,size*.46);
      o.tracking=repeat||Math.abs(spacing)<size*.05?round(spacing):0;
    }
  }
  // OCR groups the words but cannot supply a baseline. Compare only the
  // two actual lines of type that the renderer can draw in this capture.
  function measured(o,parts){
    const a=o.lift;
    const sameEdge=o.typeLayout?.mode==='preserve'&&a&&o.x<a.x&&o.x+o.w===a.x+a.w;
    if(!o.fitType||!o.typeLayout||a?.kind!=='text'||a.x!==o.x&&!sameEdge||a.y!==o.y||
       a.parentId||a.unit==='letter'||a.unit==='line'||o.privateNote||o.runs||
       !fonts.includes(o.font)||!/^\p{Script=Latin}[\p{Script=Latin}\p{M}'’.\-]*$/u.test(o.text))return;
    const hits=parts.filter(p=>p.line&&a.x+a.w/2>=p.x&&a.x+a.w/2<p.x+p.w&&
      a.y+a.h/2>=p.y&&a.y+a.h/2<p.y+p.h);
    if(hits.length!==1)return;
    const line=layoutType(ctx,o)[0];
    if(!line?.pinned||line.factor<.995)return;
    return {...o,source:a.source,run:hits[0].line,axis:'horizontal',script:'latin',
      role:'word',metrics:'layout',baseline:o.y+line.baseline};
  }
  function neighbor(s){
    const o=s.draft,b=s.board;
    if(!o.typeLayout||s.suffix||s.pieces||s.replacing&&!s.changed||b!==current()||
       s.revision!==doc.revision||b.mode!=='Freeform')return;
    const parts=Photo.candidates(),target=measured(o,parts);
    if(!target)return;
    const peers=b.items.filter(p=>p!==s.raw&&p.kind==='text'&&p.id!==o.id&&
      Math.abs(p.y-o.y)<o.h&&p.x<=o.x+o.w+o.h&&p.x+p.w>=o.x-o.h)
      .map(p=>measured(p,parts)).filter(p=>p&&p.run===target.run);
    if(peers.length!==1)return;
    const peer=peers[0],offer=DesignCheck.pair(target,{...peer,approved:true});
    if(offer)return {peer,offer};
  }
  function proposal(s,pair){
    if(!pair||Math.abs(pair.offer.offset)<=.5)return;
    const o=s.draft,{peer,offer}=pair;
    const ratio=(offer.y-o.y)/o.h;
    if(ratio<.01||ratio>.99)return;
    const trial={...o,typeLayout:{...o.typeLayout,baseline:ratio}};
    if(Math.abs(o.y+layoutType(ctx,trial)[0].baseline-offer.y)>.001){
      const more=TypeClearance.extend(s,trial,ctx);
      if(!more)return;
      Object.assign(trial,more);
    }
    const next={h:trial.h,typeLayout:trial.typeLayout};
    const key=JSON.stringify([o.id,geometry(o),geometry(peer),offer,o.typeLayout,next,o.fill,o.align,Photo.generation]);
    return {offer,next,key,label:peer.text,neighbor:peer};
  }
  function alignment(s,pair){
    const o=s.draft;
    const option=proposal(s,pair);
    s.option=option;
    if(option?.key!==s.decision?.key)s.decision=null;
    choice.hidden=!option||!!o.baselineChoice&&!s.changed&&!s.decision;
    if(choice.hidden)return;
    const {offer,next,label}=option,{y,observed,offset,peer,gap}=offer;
    const mode=s.decision?.mode;
    if(mode){
      if(mode==='align')Object.assign(o,next);
      o.baselineChoice={mode,peer,gap,y,observed};
    }
    const short=v=>v.length>18?v.slice(0,16)+'…':v;
    const offsetText=round(Math.abs(offset))+' px '+(offset>0?'low':'high');
    note.textContent=mode==='align'?'Aligned with “'+short(label)+'” · y '+round(y):
      mode==='keep'?'Keeping y '+round(observed)+' · '+offsetText:
      '“'+short(o.text)+'” is '+offsetText+' in this preview';
    note.title='Compared with “'+label+'” in the edited line. Only this word will change.';
    for(const el of actions)el.hidden=(el.dataset.baseline==='undo')!==!!mode;
  }
  function spacing(s,pair){
    const o=s.draft;
    const proposal=pair&&LetterSpace.suggest(s.board,pair.peer,o);
    s.spaceKey=proposal&&JSON.stringify([proposal,geometry(o),geometry(pair.peer),Photo.generation]);
    if(!s.spaceKey||s.spaceKey!==s.spaceVote)s.spaceVote=null;
    if(!proposal){
      if(pair&&!choice.hidden){
        const m=LetterSpace.measure(o,pair.peer,s.board.capture.scale);
        if(m)note.textContent+=' · '+m.frame+' px between frames · '+m.visible+' px between letters';
      }
      return;
    }
    space.hidden=false;
    const {before,frame,visible,x,peer}=proposal;
    if(s.spaceVote){
      o.x=x;o.wordSpacing={peer,x,visible};
      spaceNote.textContent=visible+' px between letters · was '+before+' px';
      spaceButton.textContent='Undo spacing';
    }else{
      spaceNote.textContent=frame+' px between frames · '+before+' px between letters';
      spaceButton.textContent='Use '+visible+' px';
    }
    spaceButton.title=s.spaceVote?'Return to the original horizontal position':
      'Use the spacing measured in this font. Only this word will move.';
  }
  function intent(s,t){
    const o=s.draft;
    return JSON.stringify([geometry(o),o.fill,s.changed,s.chosenAlign,t.mode,t.explicit,t.widthVote,s.decision,s.spaceVote]);
  }
  function update(s){
    const o=s.draft,b=s.board;
    row.hidden=!(o.fitType&&o.lift&&b.capture&&o.lift.kind==='text');
    choice.hidden=space.hidden=true;TypeWidth.hide();s.fitRequired=false;
    if(row.hidden){s.option=s.decision=s.spaceVote=s.spaceKey=null;return}
    const t=s.layout?.draft===o?s.layout:(s.layout=start(s));
    // A focus or selection event can redraw before Apply. Remember a
    // revoked choice through those redraws until the person checks it.
    const repeat=t.input===intent(s,t);
    o.h=t.h;
    if(s.spaceKey||s.changed){
      o.x=t.x;
      delete o.wordSpacing;
    }
    if(!s.changed&&s.raw?.wordSpacing)o.wordSpacing=s.raw.wordSpacing;
    if(s.option||s.changed)delete o.baselineChoice;
    if(!s.changed&&s.raw?.baselineChoice)o.baselineChoice=s.raw.baselineChoice;
    if(!s.changed&&s.guess)t.original=o.text;
    const scan=t.scan;
    s.suffix=null;
    const single=!o.text.includes('\n')&&!o.wrap;
    const canGrow=single&&scan&&!scan.center&&(!s.chosenAlign||s.chosenAlign==='left');
    if(!s.replacing&&!t.explicit&&t.initial===geometry(o)){
      o.w=t.w;o.align=s.chosenAlign||t.align;
      if(t.base)o.typeLayout=t.base;
      else delete o.typeLayout;
    }else if(s.changed){
      calibrate(s,t);
      o.w=t.w;o.align=s.chosenAlign||t.align;
      const baseline=t.base?.baseline??t.baseline??(scan?clamp(scan.ink.bottom/o.h,.4,.92):null);
      if(single&&baseline!=null){
        o.typeLayout={mode:'fit',baseline};
        if(t.base?.inset!=null)o.typeLayout.inset=t.base.inset;
        if(scan?.poster&&!s.chosenAlign){
          o.align='left';o.typeLayout.inset=Math.min(4,scan.ink.left/o.h);
        }
        if(canGrow){
          o.align='left';
          o.typeLayout.inset=t.base?.inset??Math.min(4,scan.ink.left/o.h);
          const natural=layoutType(ctx,{...o,w:100000})[0];
          const right=Math.max(.85,o.typeLayout.inset*o.h)+(natural.inkWidth||0);
          const width=Math.max(t.w,Math.ceil(right+.85));
          const delta=Math.ceil(right-scan.ink.left-scan.ink.width);
          const shift=t.mode==='reflow'&&scan.tail&&delta>0&&delta<=scan.space;
          // Use the original boundary even when reopening an expanded word.
          if(t.mode!=='fit'&&(width<=o.lift.w+scan.clear||shift)){
            o.w=width;
            o.typeLayout.mode=shift?'reflow':'preserve';
            if(shift)s.suffix={...scan.tail,x:scan.tail.lift.x+delta};
          }
        }
      }else delete o.typeLayout;
    }
    TypeWidth.update(s,ctx);
    const extension=TypeClearance.extend(s,o,ctx);
    if(extension)Object.assign(o,extension);
    const pair=neighbor(s);
    alignment(s,pair);
    spacing(s,pair);
    const proof=s.decision||s.spaceVote||o.h>t.h||t.widthVote?
      JSON.stringify([o.x,o.w,o.h,o.typeLayout,s.decision,s.spaceVote,t.widthVote,Photo.generation]):null;
    if(!repeat)t.recheck=false;
    else if(t.proof&&t.proof!==proof)t.recheck=true;
    t.proof=proof;t.input=intent(s,t);
    if(document.activeElement!==tracking)tracking.value=round(o.tracking);
    const actual=s.changed?o.typeLayout?.mode||'fit':canGrow?t.mode:'fit';
    for(const el of buttons){
      const mode=el.dataset.flow;
      el.disabled=mode!=='fit'&&(!canGrow||mode==='reflow'&&!scan?.tail);
      el.setAttribute('aria-pressed',String(mode===actual));
    }
    const factor=layoutType(ctx,o)[0].factor;
    const fit=actual==='fit'&&t.mode!=='fit'&&s.changed;
    hint.textContent=s.suffix?'Following text +'+(s.suffix.x-s.suffix.lift.x)+' px':
      s.changed&&factor<.99?'Fits at '+round(o.size*factor)+' px':fit?'Limited room · Fit':!canGrow?'Fixed area':
      s.changed?Math.round(o.w)+' px wide':'Keep baseline';
    hint.title=hint.textContent;
  }
  function setup(getSession,redraw){
    TypeWidth.setup(getSession,redraw);
    spaceButton.onclick=()=>{
      const s=getSession();
      if(!s?.spaceKey||space.hidden)return;
      s.spaceVote=s.spaceVote?null:s.spaceKey;
      redraw();
      if(!space.hidden)spaceButton.focus({preventScroll:true});
    };
    for(const button of actions)button.onclick=()=>{
      const s=getSession(),mode=button.dataset.baseline;
      if(!s?.option||choice.hidden||button.hidden)return;
      s.decision=mode==='undo'?null:{mode,key:s.option.key};
      redraw();
      if(!choice.hidden)actions.find(el=>!el.hidden)?.focus({preventScroll:true});
    };
    for(const button of buttons)button.onclick=()=>{
      const s=getSession();if(!s?.layout)return;
      s.layout.mode=button.dataset.flow;s.layout.explicit=true;
      s.layout.widthVote=null;
      if(!s.replacing)s.changed=true;
      redraw();
    };
    tracking.oninput=()=>{
      const s=getSession();if(!s||!tracking.validity.valid||!Number.isFinite(tracking.valueAsNumber))return;
      if(s.draft.lift)s.draft.explicitTracking=true;
      s.draft.tracking=tracking.valueAsNumber;s.choseTracking=true;s.changed=true;redraw();
    };
    tracking.onchange=()=>{const s=getSession();if(s)tracking.value=round(s.draft.tracking)};
  }
  function valid(s){
    const t=s.layout;
    if(s.fitRequired)return false;
    if(!t?.proof&&!t?.recheck)return true;
    const expected=t.proof;
    update(s);
    const valid=!s.fitRequired&&!t.recheck&&t===s.layout&&t.proof===expected&&s.board===current()&&s.revision===doc.revision;
    t.recheck=false;
    return valid;
  }
  return {update,setup,valid};
})();
