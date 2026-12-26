'use strict';
// In-place editing is a preview transaction. Source pixels, the revision,
// history, the reply and the saved file don't change until Apply.
const TypeEditor=(()=>{
  const bar=$('typebar'),input=$('inlineType'),status=$('typeStatus'),done=$('typeDone');
  const controls={font:$('typeFont'),weight:$('typeWeight'),scale:$('typeSize'),fill:$('typeColor')};
  const scopes=[...bar.querySelectorAll('[data-scope]')];
  const ctx=document.createElement('canvas').getContext('2d');
  let s,stroke,beforeInput;
  const setOptions=(el,list)=>el.replaceChildren(...list.map(v=>new Option(v,v)));
  setOptions(controls.font,fonts);setOptions(controls.weight,[100,200,300,400,500,600,700,800,900]);
  $('typeCancel').innerHTML=ico('x');
  FontBook.attach($('browseType'),controls.font,()=>({
    preview:s.draft.text,weight:Number(controls.weight.value)||s.draft.weight,ranked:s.ranked||[]
  }));
  function range(){
    return [input.selectionStart,input.selectionEnd];
  }
  function select(a,b=a,focus=true){
    if(focus)input.focus({preventScroll:true});
    input.setSelectionRange(a,b);
    refresh();paint();
  }
  function applying(){
    const [a,b]=range(),text=s.draft.text;
    if(a!==b)return TypeRanges.full(text,a,b);
    if(!text||s.replacing||s.creating)return [0,text.length];
    const at=a>0&&/\s/.test(text[a]||' ')&&!/\s/.test(text[a-1])?a-1:a;
    return TypeRanges.extent(text,at,'word');
  }
  function refresh(){
    if(!s)return;
    TypeLayout.update(s);
    const o=s.draft,frame=projected(o),[from,to]=applying();
    const ranges=TypeRanges.spans(o,from,to);
    for(const [k,field] of Object.entries(controls)){
      if(document.activeElement===field&&field.type==='number')continue;
      const base=k==='scale'?1:o[k],value=ranges[0]?.[k]??base;
      const mixed=ranges.some(r=>(r[k]??base)!==value);
      if(field.tagName==='SELECT'){
        for(const option of [...field.options])if(option.dataset.extra)option.remove();
        if(mixed||![...field.options].some(v=>v.value===String(value))){
          const extra=new Option(mixed?'Mixed':value,mixed?'':value);extra.dataset.extra='true';extra.disabled=mixed;field.add(extra);
        }
      }
      field.value=k==='fill'?value:mixed?'':k==='scale'?round(frame.size*value):value;
      if(k==='scale')field.placeholder=mixed?'Mixed':'';
      if(k==='fill')field.title=mixed?'Mixed colors':value;
      if(k==='font')field.title=mixed?'Mixed typefaces':value;
    }
    input.style.fontFamily=fonts.includes(controls.font.value)?'"'+controls.font.value+'"':'';
    input.style.fontWeight=controls.weight.value;
    const parts=!s.changed&&s.options;
    for(const el of scopes){
      const k=el.dataset.scope;
      el.hidden=!!parts&&k==='all';
      el.disabled=!!parts&&!parts[k];
      el.title=el.disabled?'No clear gap. Choose a wider range.':'Select '+k;
      el.setAttribute('aria-pressed',String(s.scope===k));
    }
    const tint=s.replacing&&o.lift?.repair;
    status.textContent=!fonts.includes(o.font)?'Font unavailable':tint?'Check background repair':s.replacing&&!s.changed?
      (s.guess?'Estimated · Check text':'Flat image · Retype to edit'):
      s.replacing?'Estimated type':input.selectionStart===input.selectionEnd?'Select on canvas':'Selection';
    input.rows=clamp(o.text.split('\n').length,1,art.clientHeight<470?1:3);
    done.disabled=!!(s.fitRequired||s.replacing&&!o.text.trim());
    if(!stroke&&s.barHeight!==bar.offsetHeight)position();
  }
  function position(){
    if(!s)return;
    const o=projected(s.draft),b=current(),h=art.clientHeight,w=art.clientWidth;
    const box=bounds([o]),targetY=cam.y+(b.top+box.y+box.h/2)*cam.z;
    // The type panel grows when a second decision appears. Reserve a
    // visible strip for the entire word even in a shallow embedded stage.
    const lower=s.barBelow??=targetY<h/2,small=h<330;
    bar.classList.toggle('atBottom',lower);
    bar.classList.toggle('shortType',small);
    s.barHeight=bar.offsetHeight;
    const pad=small?6:14,edge=s.barHeight+(small?13:24);
    const min=lower?pad:edge,max=lower?h-edge:h-pad,available=max-min;
    if(available<8)return;
    const center=cam.x+(b.left+box.x+box.w/2)*cam.z;
    const fit=Math.min((w-38)/box.w,available/box.h);
    const magnify=o.size*cam.z<17;
    const z=clamp(Math.min(fit,Math.max(cam.z,magnify?24/o.size:0)),.025,12);
    const dx=box.w*z*.5,dy=box.h*z*.5;
    const x=clamp(center,dx+15,w-dx-15),y=clamp(targetY,min+dy,max-dy);
    cam={x:x-(b.left+box.x+box.w/2)*z,y:y-(b.top+box.y+box.h/2)*z,z,fit:null};
    paint();
  }
  function enter(draft,options){
    if(before||s||sheet.open||Refine.active||drag)return false;
    s={draft,board:current(),revision:doc.revision,previous:{...cam},selection:selected.slice(),scope:'all',...options};
    if((compact.matches||atlas)&&(leftOpen||rightOpen)){
      s.panels={leftOpen,rightOpen};leftOpen=rightOpen=false;sync();
    }
    if(s.raw){
      selected=[s.raw.id];
      renderTree();renderInspector();
    }
    inlineLayer=s.draft;
    input.value=draft.text;
    input.placeholder='Type the replacement';
    bar.hidden=false;styleHint();
    if(s.creating&&!s.replacing&&NativeChannel.available()){
      const session=s;
      NativeChannel.send('designDefaults').then(v=>{
        if(session===s&&!s.changed&&!s.choseTracking&&Number.isFinite(v?.tracking)&&v.tracking>=-2&&v.tracking<=20){
          s.draft.tracking=v.tracking;refresh();position();paint();
        }
      }).catch(()=>{});
    }
    art.style.cursor='text';
    // While the draft is open keep the workspace visible but don't let a
    // keyboard shortcut, inspector or side panel mutate the backing layer.
    s.paused=[...document.querySelectorAll('#bar,#workspace > :not(#stage),#stage > :not(#art,#typebar)')].filter(v=>!v.inert);
    for(const el of s.paused)el.inert=true;
    select(0,draft.text.length);
    return true;
  }
  function preview(b){
    if(!s||s.board!==b||(s.replacing&&(!s.draft.text||!s.changed)))return b;
    const items=s.raw?b.items.flatMap(o=>o===s.raw?s.pieces||[s.draft]:[o]):[...b.items,s.draft];
    if(s.suffix)items.push(s.suffix);
    return {...b,items};
  }
  function end(accept){
    if(!s)return;
    if(accept&&!TypeLayout.valid(s)){
      refresh();
      status.textContent=s.fitRequired?'Choose a text size':'Line changed · Check text';
      if(s.fitRequired)$('widthNote').scrollIntoView({block:'nearest'});
      paint();return;
    }
    const {draft,raw,previous,selection,board,paused,creating,replacing,pieces,suffix}=s;
    if(accept&&suffix&&Picker.conflict(suffix.lift)){toast('Following words overlap an earlier edit. Choose Fit.');return}
    if(accept&&replacing&&!s.changed&&s.guess)accept=false;
    if(accept&&replacing&&!raw&&Picker.conflict(draft.lift)){toast('The area overlaps an earlier cut.');return}
    if(accept&&replacing&&!draft.text.trim()){input.focus();return}
    if(current()!==board||before||raw&&(!board.items.includes(raw)||raw.lock||raw.hidden||attached(raw)))accept=false;
    if(accept&&draft.kind==='text'&&(replacing||raw?.autoName||creating)&&
        (draft.name==='Text cutout'||draft.name==='Replacement text'||raw?.autoName)){
      draft.name=draft.text.replace(/\s+/g,' ').trim().slice(0,64)||'Replacement text';
      draft.autoName=true;
      if(raw&&raw.name!==draft.name)delete draft.number;
    }
    if(s.panels&&!accept)({leftOpen,rightOpen}=s.panels);
    stroke=beforeInput=s=inlineLayer=null;
    bar.hidden=true;input.value='';
    for(const el of paused)el.inert=false;
    cam=previous;tool='select';
    if(accept){
      Picker.clear();
      edit(()=>{
        if(raw)board.items.splice(board.items.indexOf(raw),1,...(pieces||[draft]));
        else board.items.push(draft);
        if(suffix)board.items.push(suffix);
        selected=[draft.id];
      });
    }else selected=selection;
    if(creating&&accept&&!compact.matches)rightOpen=true;
    sync();art.focus({preventScroll:true});
  }
  function replacement(image){
    const a={...image,kind:'text',fitType:true,text:'',size:image.h*.96,weight:700,leading:1/.96,align:'center'};
    if(image.design?.ink){
      a.fill=image.design.ink;
      if(image.design.explicitInk||!image.design.label)a.explicitFill=true;
    }
    if(image.design?.label&&image.design.mode==='ink'){
      const d=image.design;
      a.text=d.label;a.font=d.family;a.weight=d.weight;
      if(d.explicitFont)a.explicitFont=true;
      if(d.explicitWeight??d.explicitFont)a.explicitWeight=true;
    }
    if(image.lift?.overlay){
      a.lift={...image.lift};
      delete a.lift.overlay;
    }
    delete a.design;
    delete a.src;
    return a;
  }
  function seed(draft,region,src){
    // Never let a late estimate replace typing, a new selection, or a saved choice.
    const session=s;
    session.ranked=[];
    if(session.raw?.design?.label||region.kind!=='text'||!src)return;
    const text=Photo.guess(region);
    if(!text||!text.trim()||text.length>120||session.scope==='letter')return;
    draft.text=text;session.guess=true;
    input.value=text;select(0,text.length);
    Appearance.matchText(src,text,session.raw?null:draft.lift).then(match=>{
      if(s!==session||s.draft!==draft||!match.ranked.length)return;
      s.ranked=match.ranked;
      if(s.layout?.draft===draft){
        s.layout.originalFont=match.family;s.layout.originalWeight=match.weight;
        s.layout.spaced=!!match.spaced;
        if(!s.layout.scan&&match.ink)s.layout.scan={ink:match.ink,center:true,poster:!!match.spaced,clear:0};
      }
      if(!s.choseFamily)draft.font=match.family;
      if(!s.choseWeight)draft.weight=match.weight;
      refresh();paint();
    }).catch(()=>{}); // Keep the initial estimate when a crop cannot decode.
  }
  function sourceX(base,p){
    if(!p)return base.lift.x+base.lift.w/2;
    const a=projected(base),q=pivot(a),v=rotate(p.x-q.x,p.y-q.y,-a.r);
    return base.lift.x+base.lift.w*(v.x/a.w+a.px);
  }
  function subframe(o,x,w){
    const a=o.lift;
    if(x===a.x&&w===a.w)return {...o,lift:{...a}};
    const center=point(o,(x-a.x+w*.5)/a.w,.5),width=w*o.w/a.w;
    return {...o,x:center.x-width*.5,y:center.y-o.h*.5,w:width,px:.5,py:.5,lift:{...a,x,w}};
  }
  function keepSides(raw,text){
    const a=raw.lift,b=text.lift;
    // If the cut still coincides with the original we can simply reveal
    // its neighbors. Moved neighbors need their own reversible source
    // intervals so the same transform survives on both sides of the text.
    if(raw.x===a.x&&raw.y===a.y&&raw.w===a.w&&raw.h===a.h&&!raw.r&&raw.opacity===1&&!a.cover)return [text];
    const scale=current().capture.scale;
    function slice(x,w){
      if(w<=0)return [];
      const canvas=document.createElement('canvas');canvas.width=w*scale;canvas.height=a.h*scale;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(picture(raw.src),(x-a.x)*scale,0,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
      const src=canvas.toDataURL();picture(src);
      return [{...subframe(raw,x,w),id:uid(),src,name:'Text cutout',number:undefined}];
    }
    return [...slice(a.x,b.x-a.x),text,...slice(b.x+b.w,a.x+a.w-b.x-b.w)];
  }
  function replace(o,p,scope='line',event){
    if(o.lock||o.hidden||o.lift?.surface)return false;
    const a=o.lift,b=current();
    if(o.design?.mode==='pill'){Appearance.open(o);return true}
    if(o.design?.mode==='ink'&&o.design.label){
      if(!enter(replacement(o),{raw:o,replacing:true,guess:true}))return false;
      position();return true;
    }
    if(a.kind==='text'&&!a.photoMask&&!a.matte&&!a.repair&&picture(o.src).naturalWidth&&[a.x,a.y,a.w,a.h].every(Number.isInteger)){
      const analysis=Lettering.analyze(picture(b.items[0].src),a,b.capture.scale,a.fill);
      if(analysis){
        const options=analysis.at(sourceX(o,p));
        if(!enter(replacement(o),{raw:o,base:o,options,analysis,replacing:true}))return false;
        usePart(scope);
        if(event)stroke={initial:true,start:p,flat:true,id:event.pointerId};
        else position();
        return true;
      }
    }
    if(enter(replacement(o),{raw:o,replacing:true})){seed(s.draft,a,o.src);position();return true}
    return false;
  }
  function availableParts(analysis,x,raw=null){
    const parts=analysis.at(x);
    if(raw)return parts;
    for(const key of ['letter','word','line'])if(Picker.conflict(parts[key]))parts[key]=null;
    return parts;
  }
  function usePart(scope){
    s.ranked=[];
    const part=s.options[scope]||s.options.word||s.options.line||s.options.letter;
    if(!part)return;
    if(s.measured){
      const key=part===s.options.line?'line':'word';
      const cut=s.measured[key],o=replacement(cut);
      s.base=cut;s.region=part;s.scope=key;s.guess=false;
      s.draft=inlineLayer=o;input.value=o.text;select(0,o.text.length);
      seed(o,part,cut.src);return;
    }
    const o=replacement(subframe(s.base,part.x,part.w));
    const key=part===s.options.letter?'letter':part===s.options.word?'word':'line';
    if(s.analysis)o.lift.unit=key;
    const guessed=s.analysis?.guess(s.options[key+'Parts']);
    if(guessed){
      o.text=guessed.text;o.font=guessed.font;o.weight=guessed.weight;
    }
    if(s.analysis){
      fontFor(ctx,{...o,size:100});
      const m=ctx.measureText('H');
      o.size=(guessed?.size||round(s.analysis.inkHeight*100/(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent||75)))*o.h/o.lift.h;
      o.leading=o.h/o.size;
    }
    if(s.raw)s.pieces=keepSides(s.raw,o);
    s.draft=inlineLayer=o;input.value=o.text;
    s.scope=key;s.guess=!!guessed;
    select(0,o.text.length);
    if(key!=='letter'&&o.lift.kind==='text'){
      const crop=part.x===s.base.lift.x&&part.w===s.base.lift.w?s.base:Picker.makeCut({...part,kind:'text'},true);
      seed(o,o.lift,crop?.src);
    }
  }
  function flat(a,p,scope='word',event){
    if(!a||a.surface||a.track||a.w<3||a.h<3)return false;
    // A measured line may extend well beyond a single OCR word. Re-cut its
    // own bounds for Line so the original word mask cannot leak into it.
    if(!event&&p&&scope==='word'&&a.photo==='word'&&a.line&&!a.originalMark&&
       !Picker.conflict(a)&&!Picker.conflict(a.line)){
      const word=Picker.makeCut(a,true),line=Picker.makeCut(a.line,true);
      if(word&&line){
        if(!enter(replacement(word),{region:a,base:word,replacing:true,
          options:{word:a,line:a.line},measured:{word,line}}))return false;
        usePart('word');position();return true;
      }
    }
    const cut=Picker.makeCut(a,true);if(!cut)return false;
    const b=current();
    const analysis=cut.lift.repair||cut.lift.inkMask||cut.lift.photoMask||cut.lift.matte?undefined:Lettering.analyze(picture(b.items[0].src),a,b.capture.scale,cut.lift.fill);
    if(cut.lift.inkMask||cut.lift.photoMask||cut.lift.matte){
      if(!enter(replacement(cut),{region:a,base:cut,replacing:true}))return false;
      seed(s.draft,a,cut.src);position();return true;
    }
    const options=analysis?.at(p?.x??a.x+a.w/2)||{line:a};
    for(const key of ['letter','word','line'])if(Picker.conflict(options[key]))options[key]=null;
    if(!options.line&&!options.word&&!options.letter){
      Picker.resume(a);selected=[];tool='select';sync();return true;
    }
    if(!enter(replacement(cut),{region:a,base:cut,options,analysis,replacing:true}))return false;
    usePart(scope);
    if(event)stroke={initial:true,start:p,flat:true,id:event.pointerId};
    else position();
    return true;
  }
  function open(o,p,scope='all',event,creating=false){
    if(!o||o.kind!=='text'||o.hidden||o.lock||attached(o))return false;
    if(!enter(clone(o),{raw:creating?null:o,creating}))return false;
    const i=p?indexAt(p):null;
    if(i){
      s.at=i.letter;s.scope=scope;
      select(...TypeRanges.extent(s.draft.text,i.letter,scope));
    }
    if(event)stroke={initial:true,start:p,anchor:i.offset,id:event.pointerId};
    else position();
    return true;
  }
  function offset(o,line,i){
    const r=line.spans.find(r=>i<=r.to);
    if(!r)return line.x+line.width*line.factor;
    fontFor(ctx,o,r);
    const n=i<=r.from?0:i===r.to?r.w:ctx.measureText(o.text.slice(r.from,i)).width;
    return line.x+line.factor*(r.x+n);
  }
  function indexAt(p,o=projected(s.draft)){
    const q=pivot(o),v=rotate(p.x-q.x,p.y-q.y,-o.r);
    const x=v.x+o.px*o.w,y=v.y+o.py*o.h;
    const lines=layoutType(ctx,o),line=lines[clamp(Math.floor(y/lines[0].h),0,lines.length-1)];
    const stops=TypeRanges.stops(o.text.slice(line.from,line.to));
    let a=0,b=stops.length-1;
    while(a+1<b){
      const mid=Math.floor((a+b)/2);
      if(offset(o,line,line.from+stops[mid])<=x)a=mid;else b=mid;
    }
    const i=line.from+stops[a],j=line.from+stops[b];
    return {letter:i,offset:x<(offset(o,line,i)+offset(o,line,j))/2?i:j};
  }
  function overlay(c,z){
    if(!s)return;
    const o=projected(s.draft),p=pivot(o),[a,b]=range();
    const lines=layoutType(ctx,o);
    c.save();c.translate(p.x,p.y);c.rotate(o.r*Math.PI/180);c.translate(-o.px*o.w,-o.py*o.h);
    c.lineWidth=1.2/z;c.strokeStyle='#8196ff';
    c.strokeRect(0,0,o.w,Math.max(o.h,lines.length*lines[0].h));
    for(const line of lines){
      if(b<line.from||a>line.to)continue;
      const left=offset(o,line,Math.max(a,line.from)),right=offset(o,line,Math.min(b,line.to));
      const top=line.y-line.h/2;
      if(a!==b){
        c.fillStyle='#6783ff55';c.fillRect(left,top,right-left,line.h);
        c.fillStyle='#788fff';c.fillRect(left,top+line.h-1.7/z,right-left,1.7/z);
      }else if(o.text){
        c.fillStyle='#6376ff';c.fillRect(left,top,1.8/z,line.h);
      }
    }
    c.restore();
  }
  function choose(scope){
    if(s.options&&!s.changed){usePart(scope);position();return}
    const [start]=range();
    let at=s.at??start;
    if(at>0&&at===s.draft.text.length)at--;
    s.scope=scope;
    select(...TypeRanges.extent(s.draft.text,at,scope));
  }
  function pointer(e){
    if(!s)return;
    const p=local(mouse(e));
    if(!hit(projected(s.draft),p.x,p.y,6/cam.z)){
      if(s.analysis&&!s.changed&&hit(projected(s.base),p.x,p.y,4/cam.z)){
        s.options=availableParts(s.analysis,sourceX(s.base,p),s.raw);usePart(e.shiftKey?'letter':'word');position();return;
      }
      end(!s.replacing||!!s.changed);return;
    }
    if(s.options&&!s.changed){
      if(s.analysis){s.options=availableParts(s.analysis,sourceX(s.base,p),s.raw);usePart(e.shiftKey?'letter':s.scope)}
      else input.focus({preventScroll:true});
      return;
    }
    art.setPointerCapture(e.pointerId);
    const i=indexAt(p);
    stroke={start:p,anchor:i.offset,id:e.pointerId};
    s.at=i.letter;
    if(e.shiftKey||e.detail>=2)choose(e.shiftKey?'letter':'word');
    else{s.scope='';select(i.offset)}
  }
  function move(e){
    if(!s||!stroke||stroke.flat||e.pointerId!==stroke.id)return;
    const p=local(mouse(e)),start=stroke.start;
    if(!stroke.moved&&Math.hypot(p.x-start.x,p.y-start.y)*cam.z<3)return;
    stroke.moved=true;
    const a=stroke.anchor,b=indexAt(p).offset;
    s.scope='';s.at=Math.min(a,b);select(s.at,Math.max(a,b));
  }
  function release(e,cancel=false){
    if(!s||!stroke||stroke.id!==e.pointerId)return;
    const initial=stroke.initial;stroke=null;
    if(cancel&&initial)end(false);
    else if(initial)position();
  }
  let hint,last;
  function target(p,touch=false){
    const word=Photo.wordAt(p);
    if(word)return word;
    const exact=!Picker.disabled&&regionAt(Picker.status().regions,p.x,p.y);
    const a=exact?.kind==='text'||exact?.label?exact:Picker.candidate(p,touch?6:2);
    return a?.label?{...a.label,kind:'text',background:a.backdrop}:a;
  }
  function hover(o,p,single){
    const scope=single?'letter':'word';
    let area;
    if(o?.kind==='text'&&!o.lock&&!attached(o)){
      const frame=projected(o),i=indexAt(p,frame),[start,end]=TypeRanges.extent(frame.text,i.letter,scope);
      const line=layoutType(ctx,frame).find(a=>a.from<=i.letter&&a.to>=i.letter);
      if(line){
        const x=offset(frame,line,Math.max(start,line.from)),right=offset(frame,line,Math.min(end,line.to));
        const top=point(frame,x/frame.w,(line.y-line.h*.5)/frame.h);
        area={...top,w:right-x,h:line.h,r:frame.r};
      }
    }else if(o?.role==='source'){
      const a=target(p);
      if(a?.photo)area=a;
      else if(a?.kind==='text'&&a.w*a.h<180000){
        if(!last||last.id!==o.id||last.a.x!==a.x||last.a.y!==a.y||last.a.w!==a.w||last.a.h!==a.h){
          const b=current(),cut=Picker.makeCut(a,true);
          last={id:o.id,a,analysis:!cut||cut.lift.repair?null:Lettering.analyze(picture(o.src),a,b.capture.scale,cut.lift.fill)};
        }
        const parts=last.analysis&&availableParts(last.analysis,p.x);
        area=parts?parts[scope]||parts.word||parts.line||parts.letter:(!Picker.conflict(a)&&a);
      }
    }else if(o?.lift?.kind==='text'&&!o.lock){
      const b=current(),a=o.lift;
      if(!last||last.id!==o.id)last={id:o.id,analysis:a.repair?null:Lettering.analyze(picture(b.items[0].src),a,b.capture.scale,a.fill)};
      const parts=last.analysis?.at(sourceX(o,p));
      const region=parts&&(parts[scope]||parts.word);
      const frame=projected(region?subframe(o,region.x,region.w):o);
      area={...point(frame,0,0),w:frame.w,h:frame.h,r:frame.r};
    }
    const key=area?[area.x,area.y,area.w,area.h,area.r].join(','):null;
    if((hint?.key??null)!==key){hint=area?{...area,key}:null;paint()}
    return !!area;
  }
  function highlight(c,z){
    if(!hint||before||!['direct','text'].includes(tool)||drag)return;
    c.save();c.translate(hint.x,hint.y);c.rotate((hint.r||0)*Math.PI/180);
    c.fillStyle='#94a6ff33';c.fillRect(0,0,hint.w,hint.h);
    c.fillStyle='#8698ff';c.fillRect(0,hint.h,hint.w,1.6/z);c.restore();
  }
  function reset(){hint=last=null}
  art.addEventListener('pointerleave',()=>{if(hint){hint=null;paint()}});
  function direct(o,p,e){
    const scope=e.shiftKey?'letter':'word';
    if(o?.kind==='text'){
      if(o.lock||attached(o)){toast('Unlock or unlink this text to edit it.');return true}
      return open(o,p,scope,e);
    }
    if(o?.lift?.kind==='text'&&o.kind==='image'&&!o.lock)return replace(o,p,scope,e);
    if(o?.role==='source'){
      const text=target(p,e.pointerType==='touch');
      if(text?.kind==='text')return flat(text,p,scope,e);
    }
    return false;
  }
  // A picked style is confined to this board, and contains no lettering.
  let picked;
  function styleHint(){
    const live=picked?.boardId===s?.board?.id&&picked?.doc===doc.id;
    $('useTextStyle').disabled=!live||!fonts.includes(picked.font);
    $('pickedStyle').textContent=live?(picked.explicitFont?'':'≈ ')+picked.font+' · '+picked.weight+' · '+round(picked.size)+' px':'';
    $('useTextStyle').title=live&&!picked.explicitFont?'Match this sample and keep the original font in the instructions':'Apply the picked text style';
  }
  $('pickTextStyle').onclick=()=>{
    if(!s)return;
    const o=s.draft;
    if(!fonts.includes(o.font)||o.runs?.length){
      picked=null;styleHint();$('pickedStyle').textContent=o.runs?.length?'Choose a single style':'Font unavailable';return;
    }
    const {font,weight,size,tracking,leading,align,fill}=o;
    picked={boardId:s.board.id,doc:doc.id,font,weight,size,tracking,leading,align,fill};
    for(const k of ['explicitFont','explicitWeight','explicitSize','explicitTracking','explicitAlign','explicitFill'])
      picked[k]=!(o.lift||o.styleSource)||!!o[k];
    if(o.lift||o.styleSource){
      const {x,y,w,h}=o.styleSource||o.lift;
      picked.source={x,y,w,h};
    }
    styleHint();
  };
  $('useTextStyle').onclick=()=>{
    if(!s||picked?.boardId!==s.board.id||picked.doc!==doc.id||!fonts.includes(picked.font))return;
    const [from,to]=applying(),o=s.draft;
    const whole=from===0&&to===o.text.length;
    // A source sample is a location, not a verified font name. A range or
    // a fresh label cannot point at a single source style in the handoff.
    if(!picked.explicitFont&&(!whole||!(o.lift||o.styleSource))){
      $('pickedStyle').textContent='Choose a font or apply to a whole captured word';return;
    }
    if(whole){
      for(const k of ['font','size','weight','tracking','leading','align','fill'])o[k]=picked[k];
      delete o.runs;s.chosenAlign=picked.align;
      if(o.lift||o.styleSource){
        for(const k of ['explicitFont','explicitWeight','explicitSize','explicitTracking','explicitAlign','explicitFill'])
          o[k]=picked[k];
        if(picked.source)o.styleSource={...picked.source};else delete o.styleSource;
      }
    }else{
      const ratio=picked.size/o.size;
      if(ratio<.001||ratio>1000)return;
      for(const k of ['font','weight','fill','scale'])TypeRanges.change(o,from,to,k,k==='scale'?ratio:picked[k]);
    }
    s.choseFamily=s.choseWeight=s.choseSize=s.choseTracking=s.changed=true;
    refresh();position();paint();
  };
  TypeLayout.setup(()=>s,()=>{refresh();position();paint()});
  for(const el of scopes)el.onclick=()=>choose(el.dataset.scope);
  for(const [key,field] of Object.entries(controls)){
    field.addEventListener('input',()=>{
      if(!s||!field.value)return;
      let value=field.value;
      if(key==='scale'){
        const n=field.valueAsNumber;if(!Number.isFinite(n)||n<.1||n>4000)return;
        value=n/projected(s.draft).size;
        if(value<.001||value>1000)return;
        s.choseSize=true;
      }
      if(key==='weight')value=Number(value);
      const [from,to]=applying();
      if(key==='scale'&&s.replacing&&from===0&&to===s.draft.text.length)s.draft.leading/=value;
      TypeRanges.change(s.draft,from,to,key,value);
      if(key==='font'){
        s.choseFamily=true;
        if(from===0&&to===s.draft.text.length)s.draft.explicitFont=true;
      }
      if(key==='weight')s.choseWeight=true;
      s.changed=true;refresh();paint();
    });
    field.addEventListener('change',()=>{if(s){refresh();paint()}});
  }
  input.addEventListener('beforeinput',()=>{beforeInput=range()});
  input.addEventListener('input',()=>{
    if(!s)return;
    TypeRanges.update(s.draft,input.value,beforeInput);beforeInput=null;
    s.changed=true;s.scope='';s.at=null;refresh();paint();
  });
  input.addEventListener('select',()=>{if(s){refresh();paint()}});
  input.addEventListener('selectionchange',()=>{if(s){refresh();paint()}});
  input.addEventListener('pointerup',()=>{if(s){s.scope='';s.at=null;refresh();paint()}});
  input.addEventListener('keyup',e=>{if(s&&e.key.startsWith('Arrow')){s.scope='';s.at=null;refresh();paint()}});
  $('typeCancel').onclick=()=>end(false);done.onclick=()=>end(true);
  window.addEventListener('keydown',e=>{
    if(!s||document.querySelector('#fontLibrary[open]'))return;
    e.stopImmediatePropagation();
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();end(false)}
    else if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();end(true)}
    else if(e.key==='Enter'&&e.target===controls.scale){e.preventDefault();input.focus({preventScroll:true})}
    else if(e.key==='Tab'){
      const fields=[...bar.querySelectorAll('button,textarea,select,input')].filter(v=>!v.disabled&&!v.closest('[hidden]'));
      const next=fields.indexOf(document.activeElement)+(e.shiftKey?-1:1);
      e.preventDefault();fields[(next+fields.length)%fields.length]?.focus({preventScroll:true});
    }
  },true);
  window.addEventListener('resize',()=>{if(s)position()});
  return {open,flat,replace,preview,overlay,pointer,move,release,direct,highlight,reset,hover};
})();
