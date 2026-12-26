'use strict';
// Only measured edit metadata enters this module. Never interpret a screenshot
// as evidence of a working link, or an OCR suggestion as authored text.
const DesignCheck=(()=>{
  const profiles=Object.freeze({assistant:'Assistant',partner:'Design Partner',director:'Creative Director'});
  const has=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  const resolve=(personal,project,once)=>[once,project,personal].find(m=>has(profiles,m))||'partner';
  const rnd=v=>Math.round(v*100)/100;
  // A baseline belongs to a measured run in the editor. A glyph's ink box
  // (including its overhang, accents or descender) is never a baseline.
  function pair(target,reference){
    const eligible=o=>o?.kind==='text'&&o.run&&o.source&&o.id&&o.opacity>0&&
      !o.hidden&&!o.lock&&!o.direction&&!o.r&&!o.wrap&&!o.runs&&!o.offsetLocked&&
      o.axis==='horizontal'&&o.script==='latin'&&o.role==='word'&&o.metrics==='layout'&&
      [o.x,o.y,o.w,o.h,o.size,o.baseline].every(Number.isFinite)&&o.w>0&&o.h>0&&o.size>0&&
      o.baseline>o.y&&o.baseline<o.y+o.h;
    if(!eligible(target)||!eligible(reference)||!reference.approved||target.id===reference.id||
       target.source!==reference.source||target.run!==reference.run||
       Math.abs(target.size-reference.size)>.12*Math.min(target.size,reference.size))return;
    const [a,b]=target.x<reference.x?[target,reference]:[reference,target];
    const gap=b.x-a.x-a.w,offset=target.baseline-reference.baseline;
    if(gap<0||gap>Math.min(a.h,b.h)||Math.abs(offset)>3)return;
    return {peer:reference.id,gap,offset,y:reference.baseline,observed:target.baseline};
  }
  function baseline(target,reference){
    const match=pair(target,reference);
    if(match&&Math.abs(match.offset)>.5)return match;
  }
  function contrast(a,b){
    function light(hex){
      if(typeof hex!=='string'||!/^#[a-f0-9]{6}$/i.test(hex))return null;
      const [r,g,b]=hex.slice(1).match(/../g).map(v=>{
        const s=parseInt(v,16)/255;
        return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
      });
      return .2126*r+.7152*g+.0722*b;
    }
    const x=light(a),y=light(b);
    return x===null||y===null?null:(Math.max(x,y)+.05)/(Math.min(x,y)+.05);
  }
  // Compare a user-supplied literal with one explicitly selected authored
  // string. Whitespace, punctuation, case and accents are significant.
  function exact(required,observed,source){
    if(typeof required!=='string'||!required||required.length>1024||
        typeof observed!=='string'||source!=='authored')return 'unknown';
    const facts=typeof AnteEvidence!=='undefined'?AnteEvidence:require('./evidence.js');
    return facts.literal(required,observed);
  }
  // The same fixed-point geometry as Intelligence's layout check. Only a
  // single row or column can be measured. Gaps describe layer frames and
  // never establish a saved preference or the spacing of individual glyphs.
  function spacing(layers){
    if(!Array.isArray(layers)||layers.length<2||layers.length>64)return;
    const ids=new Set();
    const ticks=n=>Number.isFinite(n)&&Math.abs(n)<=2**24&&Number.isInteger(n*64);
    for(const o of layers){
      if(!o||typeof o.id!=='string'||!/^[0-9a-z][0-9a-z._-]{0,63}$/i.test(o.id)||ids.has(o.id)||
         o.hidden||o.lock||o.direction||o.privateNote||o.role==='source'||o.r!==0||o.opacity===0||
         o.lift?.parentId||o.parent!=null||![o.x,o.y,o.w,o.h].every(ticks)||o.w<=0||o.h<=0)return;
      ids.add(o.id);
    }
    for(const [axis,x,w,y,h] of [['row','x','w','y','h'],['column','y','h','x','w']]){
      if(Math.max(...layers.map(o=>o[y]))>=Math.min(...layers.map(o=>o[y]+o[h])))continue;
      const sorted=[...layers].sort((a,b)=>a[x]-b[x]);
      const gaps=sorted.slice(1).map((o,i)=>o[x]-sorted[i][x]-sorted[i][w]);
      if(gaps.some(n=>n<0))continue;
      const equal=gaps.every(n=>n===gaps[0]);
      const mean=gaps.reduce((a,b)=>a+b,0)/gaps.length;
      const suggested=Math.round(mean);
      const values=equal?String(gaps[0]):gaps.length<=4?gaps.join(', '):Math.min(...gaps)+'–'+Math.max(...gaps);
      const label=(axis==='row'?'Row':'Column')+' · '+(equal?'Frame gap ':'Frame gaps ')+values+' px';
      return {axis,gaps,equal,label,suggested:mean<=64?suggested:null};
    }
  }
  function colorDirections(pair,sampled=[]){
    if(!pair||contrast(pair.ink,pair.fill)===null)return [];
    const choices=Array.from(new Set([...sampled,pair.ink,pair.fill,'#181a23','#ffffff','#000000']))
      .filter(value=>contrast(value,'#ffffff')!==null);
    const choose=fill=>choices.find(v=>v!==fill&&contrast(v,fill)>=4.5);
    const ink=choices.find(v=>v!==pair.ink&&contrast(v,pair.fill)>=4.5)||choose(pair.fill);
    // Preserve the existing fill for a low-impact variant, then explore
    // a different value using the reference image's own colors first.
    const alt=choices.find(v=>v!==pair.fill&&contrast(v,pair.fill)>=3&&choose(v));
    const plans=[];
    if(ink&&ink!==pair.ink)plans.push({title:'Keep the fill',previewInk:ink,previewFill:pair.fill});
    if(alt)plans.push({title:'Reverse the emphasis',previewInk:choose(alt),previewFill:alt});
    for(const plan of plans){
      const {previewInk:i,previewFill:f}=plan;
      plan.description=i.toUpperCase()+' on '+f.toUpperCase()+' · '+rnd(contrast(i,f))+':1';
    }
    return plans;
  }
  function inspect(items,canvas,context={},once){
    const mode=resolve(context.personal,context.projectMode,once),issues=[],directions=[];
    const measures=[],tokens=new Set();
    function issue(a,key,title,description,priority){
      const stamp=JSON.stringify([a.id,key]);if(tokens.has(stamp))return;tokens.add(stamp);
      issues.push({id:a.id,key,title,description,priority});
    }
    const eligible=items.filter(a=>!a.hidden&&!a.privateNote&&!a.direction&&a.role!=='source');
    for(const a of eligible){
      const {x,y,w,h}=a;
      if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)continue;
      const spill=[['left',-x],['top',-y],['right',x+w-canvas.width],['bottom',y+h-canvas.height]].sort((a,b)=>b[1]-a[1])[0];
      const m={id:a.id,kind:a.kind,w:rnd(w),h:rnd(h),x:rnd(x),y:rnd(y)};
      measures.push(m);
      if(spill[1]>.5)issue(a,'crop','Check the '+spill[0]+' edge',rnd(spill[1])+' px of the layer frame falls outside the image. Keep the crop if it is intentional.',100);
      if(a.repair)issue(a,'repair','Check the exposed background','This move left an area that needs reconstruction. Inspect the original position before returning the edit.',95);
      if(a.scene){
        const q=a.scene;
        const sceneIssue=(key,title,text,priority)=>{
          const n=issues.length;issue(a,key,title,text,priority);
          if(issues.length>n)issues[n].scene=true;
        };
        if(Number.isFinite(q.rise)&&q.rise>0)sceneIssue('repair','Check ground contact',
          'A contact point sits about '+Math.ceil(q.rise)+' px above the estimated floor. Preview lowering it if you want the subject grounded.',97);
        else if(q.mode==='studio')sceneIssue('edge','Inspect the floor seam',
          'The wall and floor were reconstructed from visible edges. Check the reflections, lettering and '+(q.shadow?'moving shadow.':'area under the subject.'),68);
        else if(q.mode==='source')sceneIssue('edge','Check the source alignment',
          'A separate image supplies the hidden pixels. Inspect its edges against this capture before exporting.',35);
        else if(q.mode==='photo'||q.mode==='texture')sceneIssue('edge',q.outline?'Inspect the outline':'Check the estimated fill',
          q.outline?'The open center should show the new location. Check the label and border against its new background.':
          'Nearby pixels provide an estimate. Compare the old position with the original or supply a matching clean image.',60);
      }
      if(a.pair){
        const value=contrast(a.pair.ink,a.pair.fill);
        if(value!==null){
          m.contrast=rnd(value);m.estimated=a.pair.estimated===true;
          // A conservative editorial review trigger for small lettering.
          // Color tokens alone do not certify the rendered page.
          if(value<4.5){
            const ink=contrast('#ffffff',a.pair.fill)>contrast('#000000',a.pair.fill)?'#ffffff':'#000000';
            const alternative=rnd(contrast(ink,a.pair.fill));
            issue(a,'contrast','Increase lettering contrast','Try '+ink+' on the current fill for '+alternative+':1.',90);
            issues[issues.length-1].previewInk=ink;
          }
        }
      }
      if(Number.isFinite(a.fit)&&a.fit>0&&a.fit<.92){
        const pct=Math.round(100*a.fit);
        issue(a,'fit','Give the type more room','The tightest line fits at '+pct+'% of its intended scale. Try a wider frame or a shorter label.',85);
      }
      if(a.kind==='text'&&Number.isFinite(context.tracking)&&Number.isFinite(a.tracking)&&Math.abs(a.tracking-context.tracking)>.01){
        issue(a,'spacing','Check project spacing','This edit uses '+rnd(a.tracking)+' px of tracking. The project preference is '+rnd(context.tracking)+' px.',65);
      }
      if(a.approximate)issue(a,'type','Confirm the typeface','The family is a visual estimate. Compare a distinctive letter against the reference before committing.',40);
      if(a.overlap)issue(a,'repair','Check the overlap',a.overlap==='front'?
        'The covered surface is an estimate. Compare the exposed edge and nearby lettering at 200%.':
        'The front object hides part of this outline. Check the missing edge after moving the object.',95);
      else if(a.photo)issue(a,'edge','Inspect the cutout','Check the rim and shadow at 200% against the original. The mask alone cannot confirm a natural edge.',30);
    }
    issues.sort((a,b)=>b.priority-a.priority);
    if(mode==='director'&&measures.length){
      const focus=issues[0]?.id??measures[0].id;
      const a=eligible.find(v=>v.id===focus);
      const direction=(title,description)=>directions.push({id:focus,title,description});
      if(a.kind==='button'){
        const plans=colorDirections(a.pair,a.palette);
        for(const plan of plans)directions.push({id:focus,...plan});
        if(!plans.length)direction('Keep the label size','Preserve the label weight and maintain the original left and right padding as the button grows.');
        if(plans.length<2)direction('Keep the button width','Try a shorter action verb and compare its spacing with nearby controls.');
      }else if(a.kind==='text'){
        direction('Let the type lead','Try a shorter first line and align the next baseline to a neighboring label. Keep the current margins.');
        direction('Let the artwork lead','Set a quieter weight and move the line into negative space. Compare at the final viewing size.');
      }else{
        direction('Product study','Keep the silhouette intact and center the visual weight. Use a neutral field to separate edges from shadows.');
        direction('Editorial crop','Test an off-center composition, reserving a clear text column. Keep the primary mark fully visible.');
      }
    }
    return {mode,measures,issues:mode==='assistant'?[]:issues,directions};
  }
  return Object.freeze({inspect,contrast,profiles,resolve,exact,colorDirections,spacing,pair,baseline});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=DesignCheck;
