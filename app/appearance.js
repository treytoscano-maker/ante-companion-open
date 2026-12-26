'use strict';
// Styles are reversible instructions on a single selection. The underlying
// pixels stay in the document so recoloring never stacks successive filters.
window.Appearance=(()=>{
  let state;
  const dialog=document.createElement('dialog'),cache=new WeakMap();
  dialog.id='appearance';dialog.setAttribute('aria-label','Selection style');
  dialog.innerHTML=`<form><header><strong>Style</strong><button type="button" aria-label="Cancel changes">×</button></header>
   <div id="swatches"></div>
   <label id="colorScopeRow" hidden>Apply to<select id="colorScope"><option value="one">Selection</option><option value="linked">Linked labels</option><option value="detach">Detach this label</option></select></label>
   <label>Label<input id="phrase" type="text" autocomplete="off" maxlength="120" placeholder="Keep original lettering"></label>
   <div id="faceRow"><label for="family">Typeface</label><select id="family"></select><button type="button" id="browseStyle" title="Browse fonts" aria-label="Browse fonts">Aa</button></div>
   <label>Weight<select id="faceWeight"></select></label>
   <label id="pillOptions">Width<select id="pillWidth"><option value="fixed">Fixed · fit text</option><option value="hug">Hug label</option></select></label>
   <small role="status" id="growthWarning"></small><small id="match"></small>
   <footer><button type="button">Cancel</button><button id="useStyle">Apply</button></footer></form>`;
  document.body.append(dialog);
  const families=fonts;
  const hex=a=>'#'+a.map(c=>clamp(Math.round(c),0,255).toString(16).padStart(2,'0')).join('');
  const rgb=v=>v.slice(1).match(/../g).map(c=>parseInt(c,16));
  const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  // Exclude the rim of a captured button from the lettering sample.
  function labelPixel(i,w,h){
    const x=i%w,y=Math.floor(i/w);
    return y>=h*.1&&y<h*.9&&x>=h*.23&&x<w-h*.23;
  }
  function stats(img,mode){
    const w=img.naturalWidth,h=img.naturalHeight,c=canvas(w,h),ctx=c.getContext('2d');
    ctx.drawImage(img,0,0);
    const data=ctx.getImageData(0,0,w,h).data,entries=new Map();
    const stride=Math.max(1,Math.floor(w*h/85000));
    for(let i=0;i<data.length;i+=stride*4){
      if(data[i+3]<180||mode==='pill'&&!labelPixel(i/4,w,h))continue;
      const key=(data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4);
      if(!entries.has(key))entries.set(key,{count:0,color:[data[i],data[i+1],data[i+2]]});
      entries.get(key).count++;
    }
    const colors=[...entries.values()].sort((a,b)=>b.count-a.count);
    const base=colors[0]?.color||[32,34,42],ink=mode==='pill'?
      colors.find(o=>dist(o.color,base)>70)?.color||colors.find(o=>dist(o.color,base)>10)?.color:base;
    return {base:hex(base),ink:hex(ink||[255,255,255]),measured:!!ink};
  }
  // A gap alone also occurs before literal text such as "Add +". Look for
  // a shaft and a head that narrows toward the tip, beyond the midpoint.
  function rightArrow(columns){
    const n=columns.length,shaft=Math.floor(n*.38);
    if(shaft<3)return false;
    const span=c=>c.b-c.t;
    const stem=columns.slice(0,shaft),head=columns.slice(shaft);
    const axis=(stem[0].b+stem[0].t)/2;
    if(!stem.every(c=>span(c)<n*.32&&c.t<=axis+1&&c.b>=axis-1))return false;
    const peak=Math.max(...head.map(span));
    const shoulder=columns[Math.floor(n*.72)];
    return peak>n*.5&&span(shoulder)>=peak*.5&&span(columns.at(-1))<peak*.45;
  }
  const measures=new WeakMap();
  function measurePill(img){
    if(measures.has(img))return measures.get(img);
    const w=img.naturalWidth,h=img.naturalHeight;
    const ctx=canvas(w,h).getContext('2d');ctx.drawImage(img,0,0);
    const data=ctx.getImageData(0,0,w,h).data,colors=stats(img,'pill'),base=rgb(colors.base);
    const threshold=clamp(dist(base,rgb(colors.ink))*.36,10,65),columns=[];
    for(let x=0;x<w;x++){
      let t=h,b=-1;
      for(let y=0;y<h;y++){
        const i=y*w+x,j=i*4;
        if(labelPixel(i,w,h)&&data[j+3]>180&&dist(data.subarray(j,j+3),base)>threshold){
          t=Math.min(t,y);b=Math.max(b,y);
        }
      }
      if(b>=t)columns.push({x,t,b});
    }
    if(!columns.length)return;
    // An isolated pixel at the rounded cap is neither a letter nor an icon.
    // Keep the captured pixel, but omit it from both sets of measurements.
    const tail=columns.at(-1);
    if(columns.length>1&&tail.t===tail.b&&tail.x>=w-h*.25&&
       (tail.t<=h*.12||tail.t>=h*.88)&&tail.x-columns.at(-2).x>h*.12)columns.pop();
    let icon=null;
    const right=columns.at(-1).x+1;
    for(let i=columns.length-1;i>0;i--){
      const l=columns[i].x,gap=l-columns[i-1].x-1;
      if(right-l>h*.88)break;
      if(l>w*.56&&right-l>h*.21&&gap>=h*.12&&right-l===columns.length-i&&rightArrow(columns.slice(i))){
        icon={left:l,right,gap};columns.length=i;break;
      }
    }
    const left=columns[0].x,end=columns.at(-1).x+1;
    const top=Math.min(...columns.map(c=>c.t)),bottom=Math.max(...columns.map(c=>c.b));
    const result={w,h,left,end,top,height:bottom-top+1,icon};
    measures.set(img,result);return result;
  }
  function glyph(c,label,family,weight,x,y,w,h){
    c.font=weight+' 96px "'+family+'", sans-serif';
    const m=c.measureText(label),up=m.actualBoundingBoxAscent,down=m.actualBoundingBoxDescent;
    const width=Math.max(1,m.actualBoundingBoxLeft+m.actualBoundingBoxRight);
    const sy=Math.min(h/Math.max(1,up+down),w/width);
    c.save();c.translate(x+(w-width*sy)/2,y+(h-(up+down)*sy)/2);
    c.scale(sy,sy);c.fillText(label,m.actualBoundingBoxLeft,up);c.restore();
  }
  // Match shape, not the name of an unknown font. Compare candidate rasterizations
  // at the same ink height, including the observed width, weight and letter spacing.
  function match(img,label,mode,base){
    const fallback={family:'Hanken',weight:700,ranked:[]};
    if(!label||label.length>80)return fallback;
    const w=246,h=60,sample=canvas(w,h),c=sample.getContext('2d',{willReadFrequently:true});
    const r=Math.min(w/img.naturalWidth,h/img.naturalHeight);
    c.drawImage(img,0,0,r*img.naturalWidth,r*img.naturalHeight);
    const d=c.getImageData(0,0,w,h).data,ref=new Uint8Array(w*h);
    let x0=w,y0=h,x1=0,y1=0;
    // Match the same lettering that will be replaced. Including a spaced
    // arrow or a rim speck skews both the aspect ratio and the ink density.
    const box=mode==='pill'?measurePill(img):null;
    if(mode==='pill'&&!box)return fallback;
    const threshold=box?Math.max(5,dist(rgb(stats(img,'pill').ink),base)*.5):0;
    for(let i=0;i<w*h;i++){
      const j=i*4,x=i%w,y=Math.floor(i/w);
      if(d[j+3]<125||box&&(x+1<=r*box.left||x>=r*box.end||y+1<=r*box.top||
         y>=r*(box.top+box.height)||dist(d.subarray(j,j+3),base)<threshold))continue;
      ref[i]=1;
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    if(y1-y0<4||x1-x0<5)return fallback;
    // Rank the whole recognized word, then refine weights on the best faces.
    // Keep the OCR sample and candidate scores outside the saved document.
    const candidates=new Map();
    // Compare ink within its own bounds. A one-pixel baseline offset on a
    // small label otherwise changes the result more than the shapes do.
    const cols=Math.min(144,2*(x1-x0+1)),rows=32;
    function descriptor(mask,l,t,right,bottom){
      const width=right-l+1,height=bottom-t+1;
      const values=new Float32Array(cols*rows);
      let total=0;
      for(let v=t;v<=bottom;v++)for(let u=l;u<=right;u++){
        const a=mask[v*w+u];
        if(!a)continue;
        total+=a;
        const x=Math.min(cols-1,Math.floor((u-l+.5)*cols/width));
        const y=Math.min(rows-1,Math.floor((v-t+.5)*rows/height));
        values[y*cols+x]+=a;
      }
      // Integrate neighboring cells to tolerate hinting and antialiasing.
      const blur=new Float32Array(values.length);
      for(let i=0;i<values.length;i++){
        const n=values[i]/(width*height);
        blur[i]+=4*n;
        if(i>=cols)blur[i-cols]+=2*n;
        if(i+cols<values.length)blur[i+cols]+=2*n;
        if(i%cols)blur[i-1]+=n;
        if(i%cols<cols-1)blur[i+1]+=n;
      }
      return {shape:blur,ratio:width/height,ink:total/(width*height)};
    }
    const reference=descriptor(ref,x0,y0,x1,y1);
    // Condensed display type needs an actual narrow face. Normalizing every
    // candidate to the same grid can otherwise erase its defining proportion.
    const narrow=/^\p{Lu}{2,}$/u.test(label)&&y1-y0>=18&&reference.ratio/Array.from(label).length<.59;
    const spaced=mode==='ink'&&'letterSpacing' in c&&AnteWordGap.spaced(ref,w,x0,y0,x1,y1,label);
    const count=Array.from(label).length;
    function compare(family,weight){
      c.clearRect(0,0,w,h);
      if(spaced){
        c.font=weight+' 96px "'+family+'", sans-serif';
        c.letterSpacing='0px';
        const m=c.measureText(label);
        const cap=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
        const span=m.actualBoundingBoxLeft+m.actualBoundingBoxRight;
        const extra=clamp((reference.ratio*cap-span)/(count-1),0,44);
        c.letterSpacing=extra+'px';
      }
      glyph(c,label,family,weight,1,1,w-2,h-2);
      const actual=c.getImageData(0,0,w,h).data;
      let l=w,t=h,right=0,bottom=0;
      for(let i=0;i<ref.length;i++){
        ref[i]=+(actual[i*4+3]>124);
        if(ref[i]){
          const x=i%w,y=Math.floor(i/w);
          l=Math.min(l,x);right=Math.max(right,x);t=Math.min(t,y);bottom=Math.max(bottom,y);
        }
      }
      if(right<=l||bottom<=t)return;
      const a=descriptor(ref,l,t,right,bottom);
      let diff=0,norm=0;
      for(let i=0;i<a.shape.length;i++){
        const x=a.shape[i],y=reference.shape[i];
        diff+=(x-y)**2;norm+=x*x+y*y;
      }
      // For widely spaced type, blank space dominates the entire word.
      // Compare the relative density of strokes too. A 3% change in total
      // ink can make a fine headline visibly heavier.
      const density=.65*Math.abs(reference.ink-a.ink)+(spaced ? .5*Math.abs(Math.log(reference.ink/a.ink)):0);
      const score=diff/Math.max(1e-8,norm)+(narrow?1.08:.32)*Math.abs(Math.log(reference.ratio/a.ratio))+density;
      if(!candidates.has(family)||score<candidates.get(family).score)candidates.set(family,{family,weight,score});
    }
    for(const family of families)for(const weight of (spaced&&reference.ink<.24?[400,200]:[400,700]))compare(family,weight);
    const sorted=()=>[...candidates.values()].sort((a,b)=>a.score-b.score);
    const refine=spaced?[100,200,300,500,600,700,800,900]:[300,500,600,800,900];
    for(const {family} of sorted().slice(0,5))for(const weight of refine)compare(family,weight);
    const rank=sorted();
    if(!rank.length)return fallback;
    const best={...rank[0],ranked:rank.slice(0,3).map(v=>v.family)};
    if(spaced)best.spaced={left:x0/r,width:(x1-x0+1)/r,top:y0/r,bottom:(y1+1)/r};
    return best;
  }
  // For a word inside one recognized button, use the whole label as the
  // font sample. Only the selected word's visible ink sets its baseline.
  async function matchText(src,label,lift){
    const img=picture(src),pill=lift?.photoMask&&Photo.controls().find(p=>
      lift.x>=p.x&&lift.x+lift.w<=p.x+p.w&&lift.y>=p.y&&lift.y+lift.h<=p.y+p.h);
    const phrase=pill&&Photo.guess(pill);
    const cut=phrase&&phrase.split(/\s+/).includes(label)&&Picker.makeCut(pill,true);
    await img.decode();
    await document.fonts.ready;
    if(cut?.lift.grid){
      const whole=picture(cut.src);
      await whole.decode();
      const colors=stats(whole,'pill'),base=rgb(colors.base);
      const w=img.naturalWidth,h=img.naturalHeight,k=h/lift.h;
      const c=canvas(w,h).getContext('2d');c.drawImage(img,0,0);
      const data=c.getImageData(0,0,w,h).data,contrast=dist(rgb(colors.ink),base);
      let left=w,right=0,top=h,bottom=0;
      for(let i=0;i<w*h;i++){
        const j=4*i;
        if(data[j+3]<125||dist(data.subarray(j,j+3),base)<contrast*.5)continue;
        const x=i%w,y=Math.floor(i/w);
        left=Math.min(left,x);right=Math.max(right,x+1);
        top=Math.min(top,y);bottom=Math.max(bottom,y+1);
      }
      if(contrast>40&&bottom-top>=3&&right-left>=2){
        const ink={left:left/k,width:(right-left)/k,top:top/k,bottom:bottom/k};
        return {...match(whole,phrase,'pill',base),ink};
      }
    }
    const best=match(img,label,'ink',null);
    if(best.spaced&&lift?.photoMask&&lift.kind==='text'&&img.naturalHeight>=lift.h){
      const k=img.naturalHeight/lift.h;
      best.ink=Object.fromEntries(Object.entries(best.spaced).map(([key,n])=>[key,n/k]));
    }
    return best;
  }
  function render(img,d){
    if(!(img.naturalWidth??img.width))return img;
    const key=JSON.stringify(d),record=cache.get(img);
    if(record?.key===key)return record.result;
    const w=img.naturalWidth??img.width,h=img.naturalHeight??img.height,c=canvas(w,h),ctx=c.getContext('2d');
    ctx.drawImage(img,0,0);
    const frame=ctx.getImageData(0,0,w,h),pixels=frame.data;
    const source=rgb(d.base),tone=rgb(d.tone||d.base),ink=rgb(d.ink||d.base);
    const original=d.mode==='pill'?rgb(stats(img,'pill').ink):source;
    const span=Math.max(1,dist(original,source));
    const box=d.mode==='pill'?measurePill(img):null;
    const arrow=d.arrow?rgb(d.arrow):original;
    let top=h,bottom=0;
    for(let j=0;j<pixels.length;j+=4){
      if(!pixels[j+3])continue;
      const x=j/4%w,y=Math.floor(j/(4*w));
      // Leave the photographed fill and antialiased edges intact outside
      // the measured lettering. One extra pixel covers faint glyph edges.
      const outside=box&&(x<box.left-1||x>box.end||y<box.top-1||y>box.top+box.height);
      const inArrow=box?.icon&&x>=box.icon.left-1&&x<=box.icon.right&&labelPixel(j/4,w,h);
      if(box&&!d.tone&&(inArrow?!d.arrow:outside||(!d.ink&&!d.label)))continue;
      const diff=dist(pixels.subarray(j,j+3),source);
      if(inArrow){
        const coverage=clamp(diff/span,0,1);
        for(let k=0;k<3;k++)pixels[j+k]=tone[k]+coverage*(arrow[k]-tone[k]);
        continue;
      }
      if(d.mode==='pill'&&labelPixel(j/4,w,h)&&diff>Math.min(7,span*.18)||d.mode==='ink'){
        if(!outside&&diff>span*.32||d.mode==='ink'){
          top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        if(d.label){
          if(d.mode==='ink')pixels[j+3]=0;
          else pixels.set(tone,j);
        }else if(d.mode==='pill'){
          const coverage=clamp(diff/span,0,1);
          for(let k=0;k<3;k++)pixels[j+k]=tone[k]+coverage*((d.ink?ink:original)[k]-tone[k]);
        }else if(d.ink)pixels.set(ink,j);
      }else if(d.tone){
        const weight=clamp(1-(diff-16)/(d.mode==='object'?140:32),0,1);
        for(let k=0;k<3;k++)pixels[j+k]+=weight*(tone[k]-source[k]);
      }
    }
    ctx.putImageData(frame,0,0);
    let result=c,output=ctx;
    const growth=box&&d.hug?Math.max(0,d.hug-w):0;
    if(growth){
      result=canvas(w+growth,h);output=result.getContext('2d');
      // Extend only the flat middle. Both caps and the icon keep their size.
      const seam=Math.round(w/2);
      output.drawImage(c,0,0,seam,h,0,0,seam,h);
      output.drawImage(c,seam,0,1,h,seam,0,growth,h);
      output.drawImage(c,seam,0,w-seam,h,seam+growth,0,w-seam,h);
    }
    if(d.label){
      const pill=d.mode==='pill',height=bottom>top?bottom-top+1:h*(pill ? .58 : .86);
      const reserve=box&&(box.icon||d.hug),width=reserve?box.end-box.left+growth:pill?w*.84:w;
      output.fillStyle=d.ink;
      glyph(output,d.label,d.family,d.weight,reserve?box.left:(w-width)/2,bottom>top?top:(h-height)/2,width,height);
    }
    cache.set(img,{key,result});return result;
  }
  function preview(b){
    if(!state||state.board!==b||!state.draft.design&&state.draft.kind!=='text')return b;
    const {raw,draft}=state;
    const items=b.items.slice();
    install(items,raw,draft);
    for(const [other,copy] of state.related)install(items,other,copy);
    return {...b,items};
  }
  function install(items,raw,draft){
    if(raw){items[items.indexOf(raw)]=draft;return}
    if(draft.lift?.photoMask){Photo.insert(items,draft);return}
    // Match the normal lift order. A card's editable children must stay above it.
    const slot=draft.lift?.surface?items.findIndex(v=>v.role!=='source'&&
      (!v.lift?.surface||Surfaces.contains(draft.lift,v.lift))):-1;
    items.splice(slot<0?items.length:slot,0,draft);
  }
  function palette(b,sampledOnly=false){
    const img=picture(b.items[0].src),tile=canvas(120,80),c=tile.getContext('2d');
    c.imageSmoothingEnabled=false;c.drawImage(img,0,0,120,80);
    const data=c.getImageData(0,0,120,80).data,counts=new Map();
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<210)continue;
      const color=hex([data[i],data[i+1],data[i+2]]);
      counts.set(color,(counts.get(color)||0)+1);
    }
    const list=[];
    for(const [code] of [...counts].sort((a,b)=>b[1]-a[1])){
      if(!list.some(v=>dist(rgb(v),rgb(code))<40))list.push(code);
      if(list.length===5)break;
    }
    if(sampledOnly)return list;
    return [...new Set([...list,'#ffffff','#181a23','#6654dc','#2871df','#219260','#da4945','#f5ba44'])].slice(0,9);
  }
  function swatch(title,id,value){
    const row=document.createElement('label');
    row.textContent=title;
    const color=document.createElement('input'),code=document.createElement('input');
    color.type='color';color.value=value;color.id='paint-'+id;color.setAttribute('aria-label',title);
    code.type='text';code.value=value.toUpperCase();code.maxLength=7;code.pattern='#[0-9a-fA-F]{6}';code.required=true;
    code.setAttribute('aria-label',title+' hex');code.id='hex-'+id;
    code.oninput=()=>{if(code.validity.valid){color.value=code.value;update()}};
    color.oninput=()=>{code.value=color.value.toUpperCase();update()};
    const choices=document.createElement('div');
    choices.className='colorChips';
    for(const value of state.palette){
      const chip=document.createElement('button');
      chip.type='button';chip.title=title+' '+value;chip.setAttribute('aria-label',chip.title);
      chip.style.backgroundColor=value;
      chip.onclick=()=>{color.value=value;color.oninput()};
      choices.append(chip);
    }
    row.append(color,code);$('swatches').append(row,choices);
  }
  function growth(state,d){
    const {board:b,draft:o,raw,box}=state;
    o.w=state.originalWidth;
    if(!box||$('pillWidth').value!=='hug'||!d.label)return '';
    if(!o.lift||!b.capture||o.r||o.lift.repair)return 'Use Fixed for this button.';
    const ctx=canvas(1,1).getContext('2d');
    ctx.font=d.weight+' 96px "'+d.family+'", sans-serif';
    const m=ctx.measureText(d.label);
    const needed=Math.round((m.actualBoundingBoxLeft+m.actualBoundingBoxRight)*box.height/
      Math.max(1,m.actualBoundingBoxAscent+m.actualBoundingBoxDescent));
    const extra=Math.max(0,needed-(box.end-box.left)),s=b.capture.scale;
    const width=state.originalWidth*(1+extra/box.w);
    const right=o.x+width,start=o.x+o.w;
    const blocked='No room here. Choose Fixed to fit the label or Cancel.';
    if(right>b.width||box.w+extra>6000||box.h*(box.w+extra)>4000000)return blocked;
    if(extra){
      if(b.items.some(k=>{
        if(k===raw||k.role==='source'||k.hidden)return false;
        const v=bounds([projected(k)]);
        return v.x<right&&v.x+v.w>start&&v.y<o.y+o.h&&v.y+v.h>o.y;
      }))return blocked;
      const w=Math.ceil((right-start)*s),h=Math.ceil(o.h*s);
      if(w*h>4000000||start<0||o.y<0||o.y+o.h>b.height)return blocked;
      const ctx=canvas(w,h).getContext('2d');
      ctx.drawImage(picture(b.items[0].src),Math.round(start*s),Math.round(o.y*s),w,h,0,0,w,h);
      const data=ctx.getImageData(0,0,w,h).data;
      const bg=rgb(o.lift.fill);
      for(let i=0;i<data.length;i+=4)if(dist(data.subarray(i,i+3),bg)>20)return blocked;
    }
    d.hug=box.w+extra;o.w=width;return '';
  }
  function update(){
    if(!state)return;
    const {draft,mode,base,guess,matchInfo}=state;
    const fill=$('paint-tone')?.value,ink=$('paint-ink')?.value;
    if(draft.kind==='text'){
      draft.fill=ink;
      if(draft.lift){
        if(ink!==state.origInk)draft.explicitFill=true;
        else if(state.raw.explicitFill!=null)draft.explicitFill=state.raw.explicitFill;
        else delete draft.explicitFill;
      }
      state.related=[];
      const scope=$('colorScope').value;
      if(state.raw.colorLink){
        if(scope==='detach')delete draft.colorLink;else draft.colorLink=state.raw.colorLink;
        if(scope==='linked')for(const o of state.targets){
          const copy={...o,fill:ink};
          if(o.lift&&ink!==o.fill)copy.explicitFill=true;
          if(o.runs)copy.runs=o.runs.map(r=>({...r,fill:ink}));
          state.related.push([o,copy]);
        }
      }
      if(state.raw.runs)draft.runs=ink===state.origInk?state.raw.runs:state.raw.runs.map(r=>({...r,fill:ink}));
      paint();return
    }
    const d={mode,base};
    if(mode==='pill'&&$('paint-arrow')&&$('paint-arrow').value!==state.origInk)d.arrow=$('paint-arrow').value;
    if(fill&&fill!==base)d.tone=fill;
    if(ink&&ink!==state.origInk)d.ink=ink;
    const label=$('phrase').value.trim();
    const explicit=$('family').value!=='auto'||$('faceWeight').value!=='auto';
    if(ink&&label&&(label!==guess||explicit)){
      d.ink=ink;d.explicitInk=ink!==state.origInk;d.label=label;d.family=$('family').value==='auto'?matchInfo.family:$('family').value;
      d.weight=Number($('faceWeight').value)||matchInfo.weight;
      if($('family').value!=='auto')d.explicitFont=true;
      if(explicit)d.explicitWeight=$('faceWeight').value!=='auto';
    }
    let problem=mode==='pill'?growth(state,d):'';
    draft.design=d;
    if(!problem&&draft.fixedLabel&&!AnteButtonFit.valid(draft))
      problem='Cannot keep the label separate at this size. Enlarge the button or cancel.';
    $('growthWarning').textContent=problem;$('useStyle').disabled=!!problem;
    paint();
  }
  // Inspect a single control on demand, without inserting it into the document.
  async function previewPair(a){
    if(a.w*a.h>1000000||a.opacity!=null&&a.opacity!==1)return;
    const o=a.id?a:Picker.makeCut(a,true);
    if(!o?.lift||o.lift.repair)return;
    if(a.faint&&!a.id)return {ink:o.fill,fill:o.lift.fill,estimated:true};
    if(o.lift.kind!=='button'||!o.src)return;
    const img=new Image();img.src=o.src;
    try{await img.decode()}catch{return}
    if(img.naturalWidth*img.naturalHeight>4000000)return;
    const pair=stats(img,'pill'),d=o.design||{};
    if(!d.ink&&!pair.measured)return;
    return {ink:d.ink||pair.ink,fill:d.tone||d.base||pair.base,estimated:!(d.ink&&d.tone)};
  }
  async function open(a,previewInk,previewFill){
    if(state||InPlace.busy())return;
    const b=current(),raw=a.id?a:null;
    const draft=raw?clone(a):Picker.makeCut(a,true);
    if(!draft||draft.lift?.track||draft.lift?.surface?.shape==='track'){
      toast('Choose Pixels to style a section.');return
    }
    const kind=draft.lift?.kind,authored=draft.kind==='text',surface=draft.lift?.surface;
    const mode=draft.design?.mode||(kind==='button'?'pill':kind==='text'||draft.lift?.inkMask||authored?'ink':
      kind==='image'&&draft.lift.photoMask?'object':'background');
    if(draft.lift&&!surface&&(mode==='background'||draft.lift.repair)){
      if(!raw&&mode==='background'){
        // The move tool strips flat surrounds. An area color edit needs those pixels.
        const z=b.capture.scale,tile=canvas(a.w*z,a.h*z);
        tile.getContext('2d').drawImage(picture(b.items[0].src),a.x*z,a.y*z,tile.width,tile.height,0,0,tile.width,tile.height);
        draft.src=tile.toDataURL();
      }
      draft.lift.repair=false;draft.lift.overlay=true;
    }
    const img=authored?null:picture(draft.src);
    if(img)try{await img.decode()}catch{toast('Could not load this region.');return}
    if(b!==current()||state||Select.members()[0]!==a||(!InPlace.active()&&!raw?.lift))return;
    const colors=img?stats(img,mode):{base:draft.fill,ink:draft.fill};
    const base=draft.design?.base||surface?.color||colors.base;
    const guess=mode==='ink'||mode==='pill'?Photo.guess(raw?.lift||a):'';
    if(img&&guess)await document.fonts.ready;
    if(b!==current()||state||Select.members()[0]!==a||(!InPlace.active()&&!raw?.lift))return;
    const changes=draft.design||{};
    const matchInfo=img?match(img,guess,mode,rgb(base)):{family:draft.font,weight:draft.weight,ranked:[]};
    if(changes.label&&!changes.explicitFont){
      matchInfo.family=changes.family;matchInfo.weight=changes.weight;
    }
    let preferHug=false;
    if(!raw&&mode==='pill'&&NativeChannel.available()){
      try{preferHug=!!(await NativeChannel.send('designDefaults')).hug}catch{}
      if(b!==current()||state||Select.members()[0]!==a)return;
    }
    state={board:b,raw,draft,mode,base,guess,matchInfo,origInk:colors.ink,palette:palette(b)};
    state.related=[];
    state.targets=raw?.colorLink?b.items.filter(o=>o!==raw&&o.colorLink===raw.colorLink&&o.kind==='text'&&
      !o.hidden&&!o.lock&&!o.direction&&!o.lift?.photoMask):[];
    $('colorScopeRow').hidden=!raw?.colorLink;
    $('colorScope').value='one';$('colorScope').onchange=update;
    $('colorScope').options[1].textContent='Linked labels ('+(state.targets.length+1)+')';
    $('colorScope').options[1].disabled=!state.targets.length;
    state.box=mode==='pill'?measurePill(img):null;
    state.originalWidth=changes.hug&&state.box?draft.w*state.box.w/changes.hug:draft.w;
    $('pillOptions').hidden=!state.box;
    $('pillWidth').value=changes.hug||preferHug?'hug':'fixed';
    $('pillOptions').firstChild.textContent=preferHug?'Project width':'Width';$('pillWidth').onchange=update;
    $('useStyle').disabled=false;$('growthWarning').textContent='';
    $('swatches').replaceChildren();
    if(mode!=='ink')swatch(mode==='pill'?'Pill fill':mode==='object'?'Object':'Background','tone',changes.tone||base);
    if(mode==='ink'||mode==='pill')swatch('Lettering','ink',changes.ink||colors.ink);
    if(mode==='pill'&&measurePill(img)?.icon)swatch('Arrow','arrow',changes.arrow||colors.ink);
    const writing=(mode==='pill'||mode==='ink')&&!authored;
    $('phrase').parentElement.hidden=$('faceRow').hidden=$('faceWeight').parentElement.hidden=!writing;
    $('family').replaceChildren(new Option('≈ '+matchInfo.family,'auto'),...families.map(v=>new Option(v,v)));
    const missing=changes.family&&!families.includes(changes.family);
    if(missing&&changes.explicitFont)$('family').add(new Option(changes.family+' (unavailable)',changes.family));
    $('family').value=changes.explicitFont?changes.family:'auto';
    $('faceWeight').replaceChildren(new Option('≈ '+matchInfo.weight,'auto'),...[100,200,300,400,500,600,700,800,900].map(n=>new Option(n,n)));
    $('faceWeight').value=(changes.explicitWeight??changes.explicitFont)?String(changes.weight):'auto';
    $('phrase').value=changes.label||guess;
    $('match').textContent=missing?'Saved font unavailable. Choose another with Aa.':writing?'≈ is a visual estimate. Browse fonts with Aa.':
      mode==='background'?'Changes similar colors in this area.':mode==='object'?'Changes the main color and retains shading.':'Use Type to edit the words.';
    dialog.querySelector('strong').textContent=mode==='pill'?'Pill style':mode==='ink'?'Lettering':'Color';
    dialog.showModal();
    const center=cam.x+(b.left+a.x+a.w/2)*cam.z;
    dialog.style.left=(center>innerWidth/2?8:Math.max(8,innerWidth-dialog.offsetWidth-8))+'px';
    const top=cam.y+(b.top+a.y)*cam.z,bottom=top+a.h*cam.z;
    const y=bottom+dialog.offsetHeight+16<=innerHeight?bottom+10:
      top>dialog.offsetHeight+16?top-dialog.offsetHeight-10:(innerHeight-dialog.offsetHeight)/2;
    dialog.style.top=Math.max(5,y)+'px';
    if(typeof previewFill==='string'&&/^#[a-f0-9]{6}$/i.test(previewFill)&&$('paint-tone')){
      $('paint-tone').value=previewFill;$('paint-tone').oninput();
    }
    if(typeof previewInk==='string'&&/^#[a-f0-9]{6}$/i.test(previewInk)&&$('paint-ink')){
      $('paint-ink').value=previewInk;$('paint-ink').oninput();
    }
    if(writing){$('phrase').focus();$('phrase').select()}
    paint();
  }
  function finish(apply){
    if(!state)return;
    if(apply){update();if($('useStyle').disabled)return}
    const {board,raw,draft,related}=state;
    state=null;dialog.close();
    const changed=raw?JSON.stringify(raw)!==JSON.stringify(draft)||related.some(([a,b])=>JSON.stringify(a)!==JSON.stringify(b)):
      draft.design?.ink||draft.design?.tone||draft.design?.label||draft.design?.arrow;
    if(apply&&changed&&board===current()){
      edit(()=>{
        install(board.items,raw,draft);
        for(const [other,copy] of related)if(board.items.includes(other)&&!other.lock&&!other.hidden)install(board.items,other,copy);
        selected=[draft.id];Picker.clear();Select.reset();tool='select';
      });
    }
    art.focus({preventScroll:true});paint();
  }
  FontBook.attach($('browseStyle'),$('family'),()=>({
    preview:$('phrase').value,weight:Number($('faceWeight').value)||state.matchInfo.weight,ranked:state.matchInfo.ranked
  }));
  $('faceWeight').onchange=$('family').onchange=$('phrase').oninput=update;
  dialog.querySelector('form').onsubmit=e=>{e.preventDefault();finish(true)};
  dialog.oncancel=e=>{e.preventDefault();finish(false)};
  for(const b of dialog.querySelectorAll('header button,footer [type=button]'))b.onclick=()=>finish(false);
  return {get active(){return !!state},close:()=>finish(false),preview,open,render,matchText,measurePill,previewPair,sampledColors:b=>palette(b,true)};
})();
