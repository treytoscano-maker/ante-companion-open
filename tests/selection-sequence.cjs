'use strict';
// No OS capture, project storage, clipboard or network. Exercise the real
// editor through its demo frame. Only this fixture owns diagnostic probes.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),url=require('node:url');
const root=path.resolve('evidence',process.env.SEQUENCE_STAGE||'sequence');
fs.mkdirSync(root,{recursive:true});
const strict=!process.env.SEQUENCE_PROBE;
async function scene(mirror){
  const c=document.createElement('canvas'),w=900,h=640;c.width=w;c.height=h;
  const p=c.getContext('2d'),x=mirror?188:668,side=mirror?406:54;
  const shape=(x,y,w,h,r,fill)=>{p.fillStyle=fill;p.beginPath();p.roundRect(x,y,w,h,r);p.fill()};
  const lines=[];
  function line(label,left,y,sz,color,weight=700){
    p.font=weight+' '+sz+'px "Hanken"';p.fillStyle=color;p.fillText(label,left,y);
    const metrics=p.measureText(label),height=sz*.84;
    const rect=(x,width)=>[x/w,(y-height)/h,width/w,sz/h];
    const row={rect:rect(left,metrics.width),guess:label,words:[],guesses:label.split(' ')};
    if(row.guesses.length>1){
      let prefix='';
      for(const word of row.guesses){
        row.words.push(rect(left+p.measureText(prefix).width,p.measureText(word).width));
        prefix+=word+' ';
      }
    }
    lines.push(row);return metrics.width;
  }
  await document.fonts.load('700 68px "Hanken"');
  const cream='#fff0cc',ink='#133f34',color=mirror?'#57459c':'#d65814';
  shape(0,0,w,h,0,'#97dbe6');shape(0,438,w,202,0,cream);
  line(mirror?'Stay bright.':'Citrus club.',side,190,65,ink);line('A new season',side,242,26,ink);
  shape(side,314,254,54,27,ink);line('Shop the range',side+23,349,23,cream);
  p.fillStyle=cream;p.fillRect(side+214,340,18,3);
  // Test-only ground truth, captured before adding the product.
  window.backing=p.getImageData(0,0,w,h).data;
  shape(x-108,75,216,410,36,color);
  shape(x-93,72,186,19,9,'#c6c6c6');
  shape(x-92,467,184,18,9,'#bebaba');
  p.fillStyle=cream;p.beginPath();
  for(let i=0;i<20;i++){
    const a=i*Math.PI/10,r=i%2?23:37;
    p.lineTo(x+r*Math.cos(a),168+r*Math.sin(a));
  }
  p.closePath();p.fill();
  line(mirror?'MINT':'FIZZ',x-76,281,68,cream,700);
  const flavor=mirror?'MINT SODA':'CITRUS SIP';
  line(flavor,x-66,338,19,'#221c26');
  const gap=Math.round(x-66+p.measureText(flavor.split(' ')[0]+' ').width-2);
  const leaf=x+(mirror?1:-1)*168;
  shape(leaf-50,398,100,88,44,'#238457');
  shape(0,539,w,60,0,ink);line('Crisp and bright',48,577,21,cream);
  // Exact synthetic foreground instances, separate from OCR boxes.
  const raw=p.getImageData(0,0,w,h).data,mask=new Uint8Array(w*h);
  for(let y=70;y<490;y++)for(let i=0;i<w;i++){
    const j=y*w+i;
    if(Math.abs(i-x)<=110&&![151,255].includes(raw[j*4])&&raw[j*4+1]!==219)mask[j]=1;
    if(raw[j*4]===35&&raw[j*4+1]===132)mask[j]=2;
  }
  // Printed ink belongs to the parent silhouette.
  for(let y=110;y<448;y++)mask.fill(1,y*w+x-108,y*w+x+108);
  let bits='';for(let i=0;i<mask.length;i+=8192)bits+=String.fromCharCode(...mask.subarray(i,i+8192));
  await InPlace.load(c.toDataURL());Photo.install({lines,width:w,height:h,map:btoa(bits)});
  return {logo:[x-35,254],sun:[x,168],body:[x+55,397],space:[gap,331],leaf:[leaf,445],sky:[x-125,111]};
}
async function run(browser,mirror){
  const page=await browser.newPage({viewport:{width:mirror?880:1210,height:910},offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  const errors=[],id=mirror?'left':'right',rows=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.goto(url.pathToFileURL(path.resolve('dist/Try Field notes.html')).href);
  const host=page.locator('#editor'),f=await(await host.elementHandle()).contentFrame();
  const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  await ready();const targets=await f.evaluate(scene,mirror);await ready();
  await f.evaluate(()=>{
    const move=Picker.move;
    window.traceTarget=o=>o?.photo||o?.lift?.kind||o?.kind||'none';
    Picker.move=function(p,obj,hit){window.hovered=traceTarget(hit);return move(p,obj,hit)};
  });
  const mouse=page.mouse,q=k=>f.locator('[data-quick='+k+']');
  const pos=async pt=>{
    const b=await host.boundingBox();
    const [x,y]=await f.evaluate(([x,y])=>[cam.x+(current().left+x)*cam.z,cam.y+(current().top+y)*cam.z],pt);
    return [x+b.x,y+b.y];
  };
  const snap=name=>f.locator('body').screenshot({path:path.join(root,id+'-'+name+'.png')});
  const reset=()=>f.evaluate(()=>Select.assign([]));
  const hit=async(key,pt=targets[key])=>{
    const [x,y]=await pos(pt);await mouse.move(x,y);
    const hover=await f.evaluate(()=>window.hovered);
    await mouse.click(x,y);
    const picked=await f.evaluate(()=>{
      const o=Select.members()[0];return {click:traceTarget(o),layers:o?Select.layersAt(o).hits.map(traceTarget):[],zoom:cam.z};
    });
    rows.push({key,hover,...picked});return picked.click;
  };
  const drag=async(pt,dx,dy)=>{
    const [x,y]=await pos(pt);await mouse.move(x,y);await mouse.down();
    await mouse.move(x+dx,y+dy,{steps:7});await mouse.up();
  };
  const save=()=>{
    fs.writeFileSync(path.join(root,id+'.json'),JSON.stringify(rows,null,2));
    console.log(id,rows.map(r=>r.key+'='+r.hover+'/'+r.click).join(' '));
  };
  for(const key of ['sun','space','leaf','sky','body','logo']){
    await reset();await hit(key);
    if(key==='sun'||key==='logo')await snap(key);
  }
  // A raw foreground candidate has no parent or document ID yet.
  await reset();await hit('leaf-raw',targets.leaf);
  const brush=key=>f.locator('[data-brush='+key+']');
  await q('refine').click();await brush('remove').click();
  await page.keyboard.press('Escape');await f.waitForFunction(()=>!MaskEditor.active);
  assert.equal(await f.evaluate(()=>Select.members()[0]?.photo),'subject');
  await q('refine').click();await brush('remove').click();
  const canvas=f.locator('#maskEdit canvas');
  await canvas.click();await brush('reset').click();await brush('add').click();
  await canvas.click({position:{x:6,y:6}});await brush('remove').click();await canvas.click();
  await brush('apply').click();await f.waitForFunction(()=>!MaskEditor.active);
  assert(await f.evaluate(()=>{
    const a=Select.members()[0],k=Picker.makeCut(a,true).lift;
    return a.correction&&!Photo.occupied(k,.5,.5,current().capture.scale);
  }));
  await drag([targets.leaf[0]+21,targets.leaf[1]-5],0,-17);
  assert(await f.evaluate(()=>current().items.length===2&&!Photo.occupied(current().items[1].lift,.5,.5,1)));
  await page.frameLocator('#tools').locator('[data-id=undo]').click();
  assert.equal(await f.evaluate(()=>current().items.length),1);
  console.log('PASS  Refine untouched shape, Escape, brush, apply, drag and undo');
  await reset();await hit('logo-again',targets.logo);
  await drag(targets.logo,0,11);await reset();
  const moved=await f.evaluate(()=>current().items.slice(1).map(o=>[o.lift?.kind,o.y-o.lift?.y]));
  const parent=await hit('after-logo',targets.body);
  rows.at(-1).lifted=moved;await snap('after-logo');save();
  if(parent==='subject'){
    const q=id=>f.locator('[data-quick='+id+']');
    const btn=id=>page.frameLocator('#tools').locator('[data-id='+id+']');
    await q('style').click();
    await f.locator('#hex-tone').fill('#734fad');
    await f.locator('#useStyle').click();
    const state=()=>f.evaluate(()=>{
      const [source,body,logo]=current().items;
      KD.validateCopy(snapshot());
      if(!body?.lift||!logo?.lift)throw new Error('Missing objects: '+current().items.map(o=>o.name)+' '+$('toast').textContent);
      return {n:current().items.length,parent:body.id,link:logo.lift.parentId,child:logo.id,ink:body.design?.tone,
        ratio:[(logo.x-body.x)/body.w,(logo.y-body.y)/body.h,logo.w/body.w,logo.h/body.h],
        w:body.w,h:body.h,x:body.x,y:body.y,origin:[body.lift.x,body.lift.y,body.lift.w,body.lift.h],
        word:[logo.x+logo.w*.4,logo.y+logo.h*.48],text:logo.text};
    });
    const first=await state();
    assert.equal(first.n,3);assert.equal(first.link,first.parent);assert.equal(first.ink,'#734fad');
    const check=s=>{
      assert.equal(s.link,first.parent);assert.equal(s.child,first.child);
      assert(s.ratio.every((n,i)=>Math.abs(n-first.ratio[i])<.0001),JSON.stringify({s,first}));
    };
    await snap('color');
    await q('larger').click();await q('larger').click();
    const resized=await state();check(resized);assert(Math.abs(resized.w/first.w-1.2)<.005);
    const pt=[resized.x+resized.w*.73,resized.y+resized.h*.77];
    await drag(pt,mirror?25:-25,4);
    const shifted=await state();check(shifted);
    assert(Math.abs(shifted.x-resized.x)>8);
    await snap('transformed');
    const mapToBody=pt=>[shifted.x+(pt[0]-shifted.origin[0])*shifted.w/shifted.origin[2],
      shifted.y+(pt[1]-shifted.origin[1])*shifted.h/shifted.origin[3]];
    await reset();
    const sun=mapToBody(targets.sun),detail=await hit('moved-emblem',sun);
    await snap('moved-emblem');save();
    assert.equal(detail,'detail','A new detail must be reachable after a body move');
    const brush=key=>f.locator('[data-brush='+key+']');
    const baseline=()=>f.evaluate(()=>JSON.stringify([current(),cam]));
    const start=await baseline();
    const refine=async cancel=>{
      await q('refine').click();
      const mask=f.locator('#maskEdit canvas');
      await brush('remove').click();await mask.click();
      if(cancel)await snap('edge');
      await brush('add').click();await brush('remove').click();
      await brush(cancel?'cancel':'apply').click();
      await f.waitForFunction(()=>!MaskEditor.active);
      assert.equal(await baseline()===start,true);
    };
    await refine(true);await refine(false);
    assert(await f.evaluate(()=>!!Select.members()[0].correction));
    await drag(sun,9,3);
    assert(await f.evaluate(()=>{
      const items=current().items;KD.validateCopy(snapshot());
      return items.length===4&&!Photo.occupied(items[3].lift,.5,.5,current().capture.scale)&&items[3].lift.detail&&items[3].lift.parentId===items[1].id;
    }));
    await btn('undo').click();assert.deepEqual(await state(),shifted);
    await reset();assert.equal(await hit('moved-line',mapToBody(targets.space)),'line');
    await reset();
    await btn('undo').click();assert.deepEqual(await state(),resized);
    await btn('redo').click();assert.deepEqual(await state(),shifted);
    assert(await f.evaluate(()=>{
      const copy=JSON.parse(JSON.stringify(snapshot()));
      const b=copy.doc.boards.find(a=>a.id===copy.activeId);
      const reject=mutate=>{
        const invalid=structuredClone(copy);
        mutate(invalid.doc.boards.find(v=>v.id===copy.activeId).items);
        try{loadState(invalid);return false}catch{return current().items[1].id===b.items[1].id}
      };
      if(!reject(a=>a[2].lift.parentId='missing')||!reject(a=>a[2].lift.parentId=a[2].id)||
         !reject(a=>a[2].lift.x=0)||!reject(a=>a[1].lift.parentId=a[2].id))return false;
      loadState(copy);sync();return true;
    }));
    assert.deepEqual(await state(),shifted);
    await reset();await hit('reopen',shifted.word);
    assert.equal(await f.evaluate(()=>Select.members()[0]?.id),first.child);
    await q('edit').click();await f.locator('#inlineType').fill('ZEST');await f.locator('#typeDone').click();
    const rewritten=await state();
    assert.equal(rewritten.text,'ZEST');assert.equal(rewritten.link,first.parent);
    await reset();await snap('rewritten');
    await btn('undo').click();assert.deepEqual(await state(),shifted);
    await btn('redo').click();assert.deepEqual(await state(),rewritten);
    const out=await f.evaluate(async()=>{
      const packet=await Review.packet(),board=current(),[source,body,word]=board.items;
      const img=new Image();img.src=packet.image;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d',{willReadFrequently:true});
      const pixels=()=>ctx.getImageData(0,0,c.width,c.height).data;
      ctx.drawImage(img,0,0);
      const result=pixels();renderBoard(ctx,board,c.width,false);
      const preview=pixels();ctx.drawImage(picture(source.src),0,0);
      const original=pixels(),inside=(o,x,y)=>x>=o.x-1&&x<=o.x+o.w+1&&y>=o.y-1&&y<=o.y+o.h+1;
      let mismatch=0,spill=0,changed=0,vacated=0;
      for(let i=0;i<result.length;i+=4){
        const x=i/4%c.width,y=Math.floor(i/4/c.width);
        // Only the newly exposed strip straddling the seam. The leaf
        // sits on the opposite side of the product in both arrangements.
        if(y>=390&&y<465&&inside(body.lift,x,y)&&!inside(body,x,y)){
          for(let j=0;j<4;j++)if(result[i+j]!==window.backing[i+j])throw Error('Vacated strip at '+x+','+y);
          vacated++;
        }
        for(let j=i;j<i+4;j++){
          if(result[j]!==preview[j])mismatch++;
          if(result[j]!==original[j]){
            changed++;if(!inside(body,x,y)&&!inside(body.lift,x,y))spill++;
          }
        }
      }
      if(vacated<500)throw Error('Expected to see the original background seam');
      const copies=Photo.copies([body]);
      if(copies.length!==2||copies[0].src===body.src||copies[1].text!==word.text||
         copies.some(v=>v.lift))throw Error('Duplicate did not preserve new lettering');
      const hidden={...word,hidden:true,lift:{...word.lift}};delete hidden.lift.parentId;
      const items=[source,hidden];Photo.insert(items,body);
      if(!items[2].hidden||items[2].lift.parentId!==body.id||hidden.lift.parentId)throw Error('Hidden child lost');
      return {image:packet.image,text:packet.text,mismatch,spill,changed};
    });
    fs.writeFileSync(path.join(root,id+'-export.png'),Buffer.from(out.image.split(',')[1],'base64'));
    fs.writeFileSync(path.join(root,id+'-instructions.txt'),out.text);
    assert(out.text.includes('ZEST')&&out.text.includes('#734fad')&&out.text.includes('attached'));
    assert.equal(out.mismatch,0,'PNG differs from full-size preview');
    assert.equal(out.spill,0,'Changed pixels outside original and final can bounds');
    assert(out.changed>1000);
    console.log('PASS  '+id+' edited PNG matches preview, unchanged exterior, instructions, duplicate and hidden logo');
    fs.writeFileSync(path.join(root,id+'-geometry.json'),JSON.stringify({first,resized,shifted,rewritten},null,2));
    console.log('PASS  '+id+' rename after parent color, 120%, drag, undo, redo and reload');
  }
  if(strict){
    assert.equal(rows[0].click,'detail');assert.equal(rows[1].click,'line');
    assert.equal(rows[2].click,'subject');assert.equal(rows[3].click,'none');
    assert.equal(rows[4].click,'subject');assert.equal(rows[5].click,'word');
    assert(rows.slice(0,6).every(r=>r.hover===r.click));
    assert(moved.length===1&&moved[0][0]==='text'&&moved[0][1]>0);
    assert.equal(parent,'subject','Can must be selectable after a logo move');
  }
  assert.deepEqual(errors,[]);await page.close();
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{for(const flip of [false,true])await run(browser,flip)}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
