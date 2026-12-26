'use strict';
// A change brief compares two projections of the same board. No edit history,
// raw image, file name, hidden mark or private note is a prompt input.
const Changes=(()=>{
  const engine=typeof KD!=='undefined'?KD:require('./engine.js');
  const {round,project,size,stack}=engine;
  const background=typeof Backdrop!=='undefined'?Backdrop:require('./backdrop.js');
  const tidy=s=>String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
  const visible=o=>!o.hidden&&!o.privateNote;
  const art=o=>visible(o)&&!o.direction&&o.role!=='source';
  // A deliberately placed page mark has no layer target. A mark with a lost
  // target must not quietly become a page instruction when artwork changes.
  const detached=(b,o)=>!!o.direction&&!!o.target&&!b.items.some(a=>a.id===o.target&&art(a));
  const marks=b=>b.items.filter(o=>visible(o)&&o.direction&&!detached(b,o));
  const point=a=>'('+round(a.x)+', '+round(a.y)+')';
  const dimensions=a=>round(a.w)+' × '+round(a.h)+' px';
  const quoted=s=>'“'+tidy(s)+'”';
  // Layers share a geometry record. A resize can scale the common size
  // field even when that field has no effect on the pixels of this layer.
  function styling(o,a,old,captured=false){
    const fields={opacity:'opacity',rule:'placement'};
    if(o.kind!=='image')fields.fill='color';
    if(o.kind==='rect')fields.radius='corner radius';
    if(o.kind==='ink'||o.kind==='arrow')fields.size='stroke width';
    if(o.kind==='text')Object.assign(fields,{font:'typeface',weight:'weight',size:'type size',
      tracking:'tracking',leading:'line height',wrap:'wrap',align:'alignment'});
    // Captured type starts with local estimates. Only the user's choices
    // can override source typography in the instructions.
    if(captured){
      delete fields.rule;delete fields.leading;delete fields.wrap;
      if(!o.explicitFont)delete fields.font;
      if(!o.explicitFill)delete fields.fill;
      if(!o.explicitWeight)delete fields.weight;
      if(!o.explicitSize)delete fields.size;
      if(!o.explicitTracking)delete fields.tracking;
      if(!o.explicitAlign)delete fields.align;
    }
    const defaults={opacity:1,rule:'Flow',radius:0,tracking:0,wrap:false,align:'left'};
    if(captured){delete defaults.tracking;delete defaults.align}
    const details=[];
    for(const [key,label] of Object.entries(fields)){
      if((old||defaults)[key]===o[key]||a[key]==null)continue;
      const value=key==='opacity'?Math.round(a[key]*100)+'%':key==='wrap'?(a[key]?'on':'off'):
        ['size','tracking','radius'].includes(key)?round(a[key])+' px':key==='leading'?round(a[key]):tidy(a[key]);
      details.push(label+' '+value);
    }
    return details;
  }
  // For a wording edit, the build or source artwork outranks local approximations.
  const originalType='Keep the original typeface. Edit the wording in place using the existing text style or design token. Preserve weight, size, color, spacing and baseline except for explicit changes. If only pixels are available, match the original lettering visually.';
  const wording=s=>/[“”\r\n\t]|^\s|\s$| {2}/u.test(s)?JSON.stringify(s):quoted(s);
  function title(o,b){
    const matches=engine.siblings(b.items.filter(visible),o);
    return tidy(o.name)+(matches.length>1?' '+(matches.indexOf(o)+1):'');
  }
  function order(b,base){
    if(!base)return [];
    const prior=stack(base,false).filter(art),now=stack(b,false).filter(art);
    const ranks=new Map(prior.map((o,n)=>[o.id,n]));
    const lines=[];
    for(let i=0;i<now.length;i++){
      const a=now[i];if(!ranks.has(a.id))continue;
      for(let j=i+1;j<now.length;j++){
        const d=now[j];if(!ranks.has(d.id)||ranks.get(a.id)<ranks.get(d.id))continue;
        lines.push('Place '+title(a,b)+' behind '+title(d,b)+'.');
        if(lines.length===9)return ['Use this back-to-front order — '+now.map(o=>title(o,b)).join(', ')+'.'];
      }
    }
    return lines;
  }
  // A single translation of a large selection should fit in the
  // instructions attachment. Only combine unmodified text cutouts.
  // A sparse selection always keeps every original frame.
  // Keep displacements on opposite sides of a pixel boundary distinct.
  // Normalize only arithmetic noise from subtracting board coordinates.
  const shift=v=>Number(v.toFixed(9));
  const distance=v=>Math.abs(v-Math.round(v))<.0001?Math.round(v):shift(v);
  function wordMoves(b,width,prior,options){
    const batches=new Map(),result=new Map();
    if(!b.capture||width!==b.capture.width||options.button||b.items.length<5)return result;
    for(const o of b.items){
      const k=o.lift;
      if(!art(o)||prior.has(o.id)||o.kind!=='image'||o.design||o.r||o.opacity!==1||
         !['Word','Text line'].includes(o.name)||!k?.photoMask||k.kind!=='text'||
         k.method!=='suggested'||k.source!==b.items[0].id||k.parentId||k.cover||k.flat||
         k.detail||k.scene||k.overlay||k.repair||k.matte||k.surface||k.clipped||k.inkMask)continue;
      const a=project(b,o,false,width);
      if(a.w!==k.w||a.h!==k.h)continue;
      const x=shift(a.x-k.x),y=shift(a.y-k.y);
      if(!distance(x)&&!distance(y)||round(k.x+x)!==round(a.x)||round(k.y+y)!==round(a.y))continue;
      const key=[o.name,x,y].join('/');
      if(!batches.has(key))batches.set(key,{items:[],x,y});
      batches.get(key).items.push(o);
    }
    const move=(v,pos,neg)=>distance(v)?distance(Math.abs(v))+' px '+(v>0?pos:neg):'';
    const numeric=(a,b)=>a-b;
    for(const {items,x,y} of batches.values()){
      if(items.length<4)continue;
      const frames=items.map(o=>o.lift).sort((a,b)=>a.y-b.y||a.x-b.x);
      const first=frames[0],count=frames.length;
      const xs=new Set(frames.map(k=>k.x)),ys=new Set(frames.map(k=>k.y));
      const regular=frames.every(k=>k.w===first.w&&k.h===first.h)&&xs.size*ys.size===count&&
        new Set(frames.map(k=>k.x+','+k.y)).size===count;
      const direction=[move(x,'right','left'),move(y,'down','up')].filter(Boolean).join(' and ');
      const targets=regular?'Each original frame is '+dimensions(first)+'. Use every combination of these original top-left coordinates. '+
        'X = '+[...xs].sort(numeric).join(', ')+'. Y = '+[...ys].sort(numeric).join(', ')+'.':
        'Original frames in px (x,y,width,height) are '+
        frames.map(k=>'('+[k.x,k.y,k.w,k.h].join(',')+')').join(' ')+'.';
      const what=items[0].name==='Word'?'words':'lines of text';
      const line='Move the '+count+' selected '+what+' together '+direction+'. '+targets+
        ' Move only this lettering. Keep its exact typeface, size, weight, color, spacing and relative alignment. Restore the original background texture at the vacated positions.';
      for(const o of items)result.set(o,o===items[0]?line:'');
    }
    return result;
  }
  function baselineDirection(b,o,a,y,width,spacing){
    const c=o.baselineChoice;
    if(!c||!o.typeLayout||o.wrap||o.text.includes('\n')||o.r||
       y!==round(c.mode==='align'?c.y:c.observed))return;
    const peer=b.items.find(p=>p.id===c.peer&&art(p)&&p.kind==='text'&&p.typeLayout&&
      !p.r&&!p.wrap&&!p.text.includes('\n')&&p.opacity>0);
    if(!peer)return;
    const p=project(b,peer,false,width);
    const line=typeof layoutType==='function'&&typeof document!=='undefined'?
      layoutType(document.createElement('canvas').getContext('2d'),p)[0]:null;
    const original=spacing&&spacing.peer.id===peer.id?o.lift:a;
    if(round(p.y+(line?.baseline??p.h*p.typeLayout.baseline))!==round(c.y)||
       round(original.x<p.x?p.x-original.x-original.w:original.x-p.x-p.w)!==round(c.gap))return;
    const offset=c.observed-c.y;
    const where=c.mode==='align'?'level with ':round(Math.abs(offset))+' px '+(offset>0?'below ':'above ');
    if(spacing)return 'Keep the approved baseline at y = '+y+' px, '+where+quoted(p.text)+'.';
    const space=typeof LetterSpace!=='undefined'&&b.capture&&LetterSpace.measure(a,p,b.capture.scale);
    const gap='Preserve the '+round(c.gap)+' px gap between text frames';
    const ink=space?' and '+space.visible+' px between visible letters':'';
    return 'Keep the approved baseline at y = '+y+' px, '+where+quoted(p.text)+
      '. '+gap+ink+'. The edited PNG already shows this placement.';
  }
  function describe(b,base,width,options={}){
    const rules=tidy(options.rule),protect=tidy(options.protect),guide=tidy(options.guide);
    const chosen=new Set(options.markIds||[]);
    const flat=!!b.capture,imageOnly=flat&&options.imageOnly===true;
    const height=size(b,width).height;
    const from=base?.items||[],priorById=new Map(from.map(o=>[o.id,o]));
    const kept=new Set(b.items.map(o=>o.id)),lines=[],notes=[],fitted=[];
    // Scope a single preservation rule to an all-text rewrite. Never
    // collapse manual text or a mix of sampled and explicitly chosen faces.
    const rewrites=options.compact&&flat?b.items.filter(art):[];
    const shareTypeRule=rewrites.length>1&&rewrites.every(o=>!priorById.has(o.id)&&
      o.kind==='text'&&o.lift?.kind==='text'&&!o.explicitFont&&!o.styleSource&&!o.r&&
      o.typeLayout?.mode==='preserve'&&!o.wrap);
    const source=imageOnly?'Use the clean image as a visual reference. Bounds, spacing and replacement type are estimates.':flat?'The source is a flat image. Treat bounds, spacing and replacement type as estimates. Confirm the layout against the build.':'Coordinates are in artboard pixels, measured from the upper left.';
    const heading=(imageOnly?'Edit the image at ':'Update '+tidy(b.name)+' to match the clean reference at ')+width+' × '+height+' px.';
    if(base&&base.bg!==b.bg)lines.push('Change the background from '+base.bg+' to '+b.bg+'.');
    if(base&&base.mode!==b.mode)lines.push('Use '+b.mode.toLowerCase()+' placement.');
    if(base&&base.stack!==b.stack)lines.push((b.stack?'Stack elements':'Keep elements side by side')+' on narrow screens.');
    if(b.ticket&&(!base?.ticket||base.ticket.gap!==b.ticket.gap)){
      const narrow=size(b,width).narrow;
      lines.push(narrow?'Stack the first stop and date under Get tickets. The desktop gap is '+b.ticket.gap+' px.':
        'Move the first stop and date beside Get tickets with a '+round(b.ticket.gap*width/b.base)+' px gap. Stack them underneath on narrow screens.');
    }else if(base?.ticket&&!b.ticket)lines.push('Return the first stop and date to their independent positions.');
    if(b.items.some(o=>art(o)&&o.lift?.clipped&&!priorById.has(o.id)))
      lines.push('Only the visible portion of the covered button is shown. Keep the overlapping panel fixed and preserve its stacking order.');
    const mattes=b.items.filter(o=>art(o)&&o.lift?.matte&&!o.lift.cover&&!priorById.has(o.id));
    if(mattes.some(o=>o.lift.matte==='thinInk'))
      lines.push('Move each selected symbol independently. Keep its color and stroke edges. Leave nearby lettering in place unless separately edited.');
    const flatArtwork=o=>o.lift.matte==='flatMark'||o.lift.matte==='flatSymbol';
    if(mattes.some(flatArtwork))
      lines.push('Move each selected mark as a whole. Preserve its artwork, lettering, colors and spacing. Match the exposed background to its surroundings.');
    if(mattes.some(o=>o.lift.matte!=='thinInk'&&!flatArtwork(o)))lines.push('Keep the surrounding photograph fixed. Restore the texture under the moved artwork. The preview estimates the hidden background.');
    const letters=mattes.filter(o=>o.lift.matte==='letters'&&o.kind==='image'&&!o.design);
    if(letters.length){
      const white=letters.every(o=>o.fill?.toLowerCase()==='#ffffff');
      lines.push('Move only the '+(white?'white ':'')+'lettering. Keep its exact appearance and the underlying photograph intact.');
    }
    if(mattes.some(o=>['mark','bars','lens'].includes(o.lift.matte)))lines.push('Keep the icons, arrows and labels together with their original spacing.');
    // Describe a precise exchange once, only while both full cards
    // still cover one another's original frames. Edits can break a pair.
    const cards=b.items.filter(o=>o.cardOrigin&&art(o)&&!priorById.has(o.id));
    const exchanged=new Set();
    const fitsCard=(o,p)=>o!==p&&o.cardOrigin.source===b.items[0]?.id&&o.stretch&&!o.r&&o.opacity===1&&
      o.x===p.cardOrigin.x&&o.y===p.cardOrigin.y&&o.w===p.cardOrigin.w&&o.h===p.cardOrigin.h&&
      o.h===o.cardOrigin.h&&o.w===o.cardOrigin.w&&
      (Math.abs(o.x-o.cardOrigin.x)>=o.w||Math.abs(o.y-o.cardOrigin.y)>=o.h);
    const words=wordMoves(b,width,priorById,options);
    for(const o of b.items.filter(art)){
      if(words.has(o)){
        if(words.get(o))lines.push(words.get(o));
        continue;
      }
      const name=title(o,b),old=priorById.get(o.id),a=project(b,o,false,width);
      if(!old&&o.cardOrigin){
        if(exchanged.has(o))continue;
        const p=cards.find(p=>!exchanged.has(p)&&fitsCard(o,p)&&fitsCard(p,o));
        if(p){
          exchanged.add(o);exchanged.add(p);
          lines.push('Swap the two whole cards at '+point(o.cardOrigin)+' and '+point(p.cardOrigin)+
            '. Each is '+dimensions(a)+'. Move each card with all of its text and artwork. Keep the gutters and surrounding layout unchanged.');
          continue;
        }
        if(!o.r&&o.opacity===1){
          lines.push('Place a copy of the original card from '+point(o.cardOrigin)+' at '+point(a)+', '+dimensions(a)+'.');
          continue;
        }
      }
      const prev=old&&base?project(base,old,false,width):o.lift;
      if(!old&&o.lift){
        const kind=o.lift.kind==='manual'?'region':o.lift.kind;
        // A detected layer's UI name is not the wording to look for.
        // Identify the target by its frame, even with many "Word" layers.
        const detected=kind==='text'&&o.lift.photoMask&&(o.name==='Word'||o.name==='Text line');
        const button=o.lift.parentId&&b.items.find(p=>p.id===o.lift.parentId&&p.lift?.carriesText);
        const carried=button&&o.kind==='text'&&!o.r&&!button.r&&
          round(button.w)===round(button.lift.w)&&round(button.h)===round(button.lift.h)&&
          round(o.x-o.lift.x)===round(button.x-button.lift.x)&&
          round(o.y-o.lift.y)===round(button.y-button.lift.y);
        const subject=carried?'the label in '+quoted(title(button,b)):detected?'the selected '+o.name.toLowerCase():
          o.autoName&&o.lift.unit?'the '+o.lift.unit:o.name.toLowerCase()===kind+' cutout'&&name===o.name?'the '+kind:quoted(name);
        const change=o.x!==o.lift.x||o.y!==o.lift.y?'Move '+subject+' from '+point(o.lift)+' to '+point(a):'Use '+subject+' at '+point(a);
        const resized=round(a.w)!==round(o.lift.w)||round(a.h)!==round(o.lift.h);
        const proportional=Math.abs(a.w/o.lift.w-a.h/o.lift.h)<.0001;
        const request=resized?'Resize '+subject+' from about '+dimensions(o.lift)+' at '+point(o.lift)+' to '+dimensions(a)+
          (proportional?' ('+round(100*a.w/o.lift.w)+'%)':'')+' at '+point(a):change+' at about '+dimensions(a);
        const inline=o.kind==='text'&&(!resized||o.typeLayout)&&(carried||a.x===o.lift.x&&a.y===o.lift.y)&&!o.r;
        // Displacements survive a crop and identify intentional offsets.
        if(options.compact&&!resized&&!inline&&!o.r&&(o.x!==o.lift.x||o.y!==o.lift.y)){
          const axis=(v,start,pos,neg)=>{
            if(!distance(v))return '';
            // Match the precision of the destination, except where doing so
            // changes its raster position or hides a deliberate tiny move.
            const brief=round(v);
            const midpoint=Number.isInteger(brief*4)&&!Number.isInteger(brief);
            const same=brief&&!midpoint&&round(start+brief)===round(start+v)&&[1,2].every(s=>
              Math.round((start+brief)*s)===Math.round((start+v)*s)&&
              Math.round(brief*s)===Math.round(v*s));
            return Math.abs(same?brief:distance(v))+' px '+(v>0?pos:neg);
          };
          const by=[axis(a.x-o.lift.x,o.lift.x,'right','left'),axis(a.y-o.lift.y,o.lift.y,'down','up')].filter(Boolean);
          if(by.length)lines.push('Move '+subject+' at '+point(o.lift)+' '+by.join(' and ')+' to '+point(a)+'. Keep its size.');
        }else if(!inline){
          const left=o.kind==='text'&&o.typeLayout?.mode==='preserve'&&!o.r&&a.y===o.lift.y&&
            a.x<o.lift.x&&a.x+a.w===o.lift.x+o.lift.w;
          if(left)lines.push('Widen only the text box from '+dimensions(o.lift)+' at '+point(o.lift)+
            ' to '+dimensions(a)+' at '+point(a)+'. Keep its right edge fixed. Preserve the type size.');
          else lines.push(request+(o.r?', rotated '+round(o.r)+'°':'')+'.');
        }
        if(o.lift.shadowPad){
          lines.push('The bounds include the soft shadow. Keep the card contents together and preserve the shadow’s falloff and offset. Restore the flat surface under the previous position.');
        }
        if(resized&&o.fixedLabel){
          if(o.labelZoom&&round(o.labelZoom*100)!==100)
            lines.push('Center the label in '+subject+' at '+round(100*o.labelZoom)+'% of its original size, scaled uniformly.');
          else fitted.push(subject);
        }
        if(['text','group'].includes(kind)&&options.button&&!imageOnly){
          const target=options.button,gap=a.x-target.x-target.w;
          if(gap>=0&&gap<=Math.min(260,width/3)&&a.y<target.y+target.h&&a.y+a.h>target.y)
            lines.push('The gap to the suggested button is approximately '+round(gap)+' px. Confirm the spacing before implementing it.');
        }
        if(o.kind==='text'){
          const layout=o.typeLayout;
          const line=layout&&typeof layoutType==='function'&&typeof document!=='undefined'?
            layoutType(document.createElement('canvas').getContext('2d'),a)[0]:null;
          const factor=line?.factor||1;
          const style=styling(o,{...a,size:a.size*factor,tracking:a.tracking*factor},null,true);
          const area=inline?' at '+point(a)+' within about '+dimensions(a):'';
          const sample=o.styleSource;
          const face=sample?'Reuse the source text style at '+point(sample)+' within '+dimensions(sample)+'. Keep the target baseline. Only override the settings listed here.':
            o.explicitFont?'Use the selected type settings.':originalType;
          lines.push('Replace '+subject+' with '+wording(o.text)+area+'.'+(shareTypeRule?'':' '+face)+(style.length?' Apply '+style.join(', ')+'.':''));
          if(layout&&!o.r){
            const y=round(a.y+(line?.baseline??layout.baseline*a.h));
            const method=layout.mode==='fit'?'Fit proportionally inside the frame':
              layout.mode==='reflow'?'Move the following words as specified, keeping the same gap':
              'Keep natural spacing and the displayed size';
            const spacing=typeof LetterSpace!=='undefined'&&LetterSpace.approved(b,o,a,width);
            const baseline=baselineDirection(b,o,a,y,width,spacing)||
              (o.explicitSize?'Set the':shareTypeRule?'Preview':'Use the original baseline when available. Preview')+' baseline at y = '+y+' px.';
            const placement=baseline+(spacing?' Leave '+spacing.visible+' px between the visible letters of '+
              quoted(spacing.peer.text)+' and '+quoted(o.text)+'. Keep the first word fixed.':'');
            // A glyph's pen origin can sit on either side of its frame edge.
            // Give a renderer this hint only for a measured, unscaled run.
            const pen=shareTypeRule&&line?.pinned&&line.factor===1&&line.spans.length===1&&
              /^[\x20-\x7e]+$/.test(o.text)&&Number.isFinite(line.x)?
              ' Preview text origin x = '+round(a.x+line.x)+' px.':'';
            lines.push(shareTypeRule?placement+pen:method+'. '+placement+' Do not stretch the lettering.');
          }
        }
        else if(o.opacity!==1)lines.push('Set the cutout opacity to '+Math.round(o.opacity*100)+'%.');
        if(o.design){
          const d=o.design;
          if(d.label){
            const face=d.explicitFont?'Use the selected typeface '+d.family+(d.explicitWeight===false?'':' '+d.weight)+'.':
              originalType+(d.explicitWeight?' Apply weight '+d.weight+'.':'');
            lines.push('Set the '+(d.mode==='pill'?'label':'lettering')+' to '+wording(d.label)+'. '+face);
          }
          if(d.ink&&(!d.label||d.explicitInk))lines.push('Set the lettering color to '+d.ink+'.');
          if(d.hug)lines.push('Keep the left edge, end caps, label padding and arrow gap fixed as the button grows.');
          if(d.arrow)lines.push('Keep the arrow separate and set it to '+d.arrow+'.');
          if(d.tone)lines.push('Set the '+(d.mode==='pill'?'pill fill':d.mode==='background'?'selected background':'subject color')+' to '+d.tone+' and preserve surrounding details.');
        }
        if(o.lift.flat&&!o.lift.cover)lines.push(o.lift.flat[3]==='front'?
          'The objects overlap. Continue the visible outline and flat colors behind the moved piece. Preserve nearby lettering.':
          'The objects overlap. Complete only the obscured contour of the moved object. Keep its original visible lettering and proportions.');
        if(button)lines.push('Keep the label inside the button. Its final coordinates already include the button movement.');
        else if(o.lift.parentId)lines.push('Keep this detail attached to the edited subject. Its final position and size already include the subject transform.');
        const scene=o.lift.scene;
        if(scene&&!o.lift.cover&&!o.lift.overlay){
          if(scene.mode==='source')lines.push('Use the supplied background shown in the edited reference at the original location. Keep the rest of the photograph intact.');
          else if(scene.mode==='studio')lines.push('Keep the subject intact. Continue the wall panels, floor seam and reflections across its old position. The hidden background is estimated.');
          else if(scene.fillOpacity!=null&&o.lift.w>o.lift.h)
            lines.push('Restore the flat background at the old position. Preserve the border, lettering and any focus ring on the control.');
          else lines.push('Preserve the photograph around the moved '+(o.lift.kind==='button'?'control and its contents':'layer')+'. Blend the estimated fill at the old position into the surrounding texture.');
          if((scene.plan||scene.cast)&&scene.mode!=='photo')lines.push(scene.shadow?'Move the contact shadow with the subject. Remove its old shadow.':'Remove the original shadow and leave the moved subject unshadowed.');
          if(o.capsule){
            const {tone,fill,stroke,weight}=o.capsule;
            const color='#'+tone.map(n=>n.toString(16).padStart(2,'0')).join('');
            const edge=weight?' and a '+round(weight*(o.labelZoom||1)/o.fixedLabel)+' px border at '+stroke+'% opacity':'';
            const approx=scene.veil?' Estimated from the visible rim.':'';
            lines.push('Recreate the rounded control in '+color+' with '+fill+'% fill opacity'+edge+
              '.'+approx+' Preserve the lettering separately. Let the new background show through any transparency.');
          }
          if(scene.fillOpacity===0)lines.push('Keep the button interior transparent.');
          else if(scene.fillOpacity!=null)lines.push(o.lift.w===o.lift.h&&scene.stencil?
            'Use '+scene.fillOpacity+'% opacity for the circular fill only. Keep the menu bars solid and the background lettering in place.':
            'Use '+scene.fillOpacity+'% opacity for the button fill only. Keep the lettering fully opaque and preserve the original corners.');
          if(background.sparse(scene.stencil))lines.push('Keep the openings transparent. Move only the outline and its lettering or symbols.');
          if(scene.words?.length)lines.push(scene.followInk?'Keep lettering inside the selected subject attached to it.':
            'Keep the independent page lettering anchored unless separately edited.');
        }else if(!button&&o.lift.photoMask&&!o.lift.cover)lines.push(o.lift.detail?
          'Change only this printed detail. Preserve the surrounding surface and lettering.':o.lift.kind==='text'?
          'Change only the selected lettering. Preserve its surroundings and restore the texture behind the original lettering.':
          'Keep the selected subject intact. Reconstruct the background and adjust its shadow to match.');
        if(o.lift.inkMask&&!o.lift.cover&&!options.compact)lines.push((o.kind==='text'?'Change':'Move')+' only the white lettering. The background under the original text is an estimate. Keep the underlying photo intact.');
        if(o.lift.tint===100&&!o.lift.cover)lines.push('Keep the button fill opaque, the edges smooth and the original lettering intact. Continue the background at the old position.');
        else if(o.lift.tint!=null&&!o.lift.cover)lines.push((o.lift.tint?
          'Keep the translucent fill at approximately '+o.lift.tint+'% opacity.':'Leave the interior transparent except for the lettering.')+
          ' Preserve the control edges and original type. Let the new background show through. Continue the gradient at the old position.');
        if(o.lift.repair&&!scene)lines.push('Treat the estimated fill at '+point(o.lift)+' as a repair request. Continue the surrounding detail through the original position.');
      }else if(!old){
        const sample=o.kind==='text'&&o.styleSource;
        const style=styling(o,a,null,!!sample);
        lines.push('Add '+(sample?'a copy of the lettering':name)+(o.kind==='text'?' '+wording(o.text):'')+' at '+point(a)+', '+dimensions(a)+(o.r?', rotated '+round(o.r)+'°':'')+
          (sample?'. Reuse the source text style at '+point(sample)+' within '+dimensions(sample)+'. Style only the duplicate':'')+
          (style.length?(sample?'. Apply ':', ')+style.join(', '):'')+'.');
      }else{
        const linked=[b.ticket?.place,b.ticket?.date].includes(o.id),details=[];
        if(!linked&&(prev.x!==a.x||prev.y!==a.y))details.push('move from '+point(prev)+' to '+point(a));
        if(!linked&&(prev.w!==a.w||prev.h!==a.h))details.push('resize from '+dimensions(prev)+' to '+dimensions(a));
        if(prev.r!==a.r)details.push('rotate to '+round(a.r)+'°');
        if(old.name!==o.name)details.push('rename from '+quoted(old.name));
        if(o.kind==='text'&&old.text!==o.text){
          details.push('set wording to '+wording(o.text));
          if(o.font===old.font)details.push('keep the original typeface');
        }
        details.push(...styling(o,a,old));
        if(details.length)lines.push(name+' — '+details.join(', ')+'.');
      }
      if(o.kind==='text'&&JSON.stringify(o.runs)!==JSON.stringify(old?.runs)){
        if(!o.runs)lines.push('Use the base type style throughout '+name+'.');
        else for(const r of o.runs){
          const details=[r.font,r.weight?'weight '+r.weight:'',r.fill,r.scale?round(r.scale*a.size)+' px':''].filter(Boolean);
          const start=Array.from(o.text.slice(0,r.from)).length+1,end=Array.from(o.text.slice(0,r.to)).length;
          const where=start===end?'character '+start:'characters '+start+'–'+end;
          lines.push('In '+name+', style '+quoted(o.text.slice(r.from,r.to))+' ('+where+') with '+details.join(', ')+'.');
        }
      }
      if(o.lift&&!o.lift.repair&&o.lift.cover)
        lines.push('Use '+o.lift.fill+' to cover the original region.');
    }
    const surfaces=b.items.filter(o=>art(o)&&o.lift?.surface&&!priorById.has(o.id));
    if(surfaces.length){
      const names=surfaces.map(o=>quoted(title(o,b))).join(' and ');
      lines.push('For '+names+', change the background only. Keep foreground elements in place unless separately specified.');
    }
    for(const o of from.filter(art))if(!kept.has(o.id))lines.push('Remove '+title(o,base)+'.');
    lines.push(...order(b,base));
    const selected=marks(b).filter(o=>chosen.has(o.id));
    for(const o of selected){
      const target=b.items.find(a=>o.target===a.id&&art(a)),a=project(b,o,false,width);
      const anchor=o.kind==='arrow'&&a.points?.length?engine.point(a,...a.points.at(-1)):a;
      const text=tidy(o.instruction||o.text);
      notes.push((target?title(target,b):o.regionKind?'Suggested '+o.regionKind:imageOnly?'Image':'Page')+' at '+point(anchor)+' — '+(text||'Follow the '+o.kind+' on the marked copy.'));
    }
    if(fitted.length){
      const which=fitted.length===1?fitted[0]:fitted.join(', ');
      lines.push('Center the '+(fitted.length===1?'label':'labels')+' in '+which+'. Keep the original type size and spacing. Do not stretch the lettering.');
    }
    const instructions=[guide,rules,protect].filter(Boolean);
    if(options.compact){
      if(!lines.length&&!notes.length&&!instructions.length)return '';
      const changes=lines.concat(instructions);
      if(shareTypeRule)changes.unshift('The edited PNG shows the approved result. Apply each change once. '+
        originalType+' Use natural spacing for each replacement. Do not stretch the lettering.');
      const location='Use the '+width+' × '+height+' reference. Positions are measured from its top left. Scale to the actual layout.';
      const marks=notes.length?'Follow these notes and omit the annotation marks. '+notes.join(' '):'';
      return [location,...changes,marks,'Preserve everything else, including the framing.'].filter(Boolean).join(' ');
    }
    return [heading,source,lines.join('\n'),instructions.join('\n'),
      notes.length?'Direction from the marked copy\n'+notes.join('\n')+'\nLeave the marks out of the finished '+(imageOnly?'image.':'page.'):'',
      imageOnly?'Keep everything else as shown. Preserve the original framing.':'Keep everything else as shown. Show the revised page at desktop and phone widths for review.'].filter(Boolean).join('\n\n');
  }
  function layerSet(b,markIds=[]){
    const include=new Set(markIds);
    return {...b,items:b.items.filter(o=>visible(o)&&(!o.direction||include.has(o.id)&&!detached(b,o)))};
  }
  // Edit data is plain JSON. Copy mutable containers, sharing the immutable
  // strings (including large image data). Never freeze the editor's objects.
  function freezeCopy(v){
    if(!v||typeof v!=='object')return v;
    if(Array.isArray(v))return Object.freeze(v.map(freezeCopy));
    return Object.freeze(Object.fromEntries(Object.entries(v).map(([k,x])=>[k,freezeCopy(x)])));
  }
  function equal(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
  }
  // Only the local renderer receives board. The record uses source coordinates,
  // with no device density, original image, paths, prompt, or private mark.
  function snapshot(b,markIds,width,revision){
    const board=freezeCopy(layerSet(b,markIds));
    const ids=Object.freeze(board.items.filter(o=>o.direction).map(o=>o.id));
    const targets=board.items.filter(art).map(o=>{
      const {x,y,w,h,r}=project(board,o,false,width);
      const type=o.kind!=='text'?null:o.explicitFont?'selected':o.lift?'preserve':'authored';
      return {id:o.id,frame:[x,y,w,h,r],type,estimated:!!o.lift};
    });
    const record=freezeCopy({revision,origin:'top-left',sourceSize:[width,size(board,width).height],targets});
    return Object.freeze({board,ids,record,matches:(current,marks)=>equal(board,layerSet(current,marks))});
  }
  return {order,describe,layerSet,marks,detached,title,tidy,snapshot};
})();
if(typeof module!=='undefined')module.exports=Changes;
