'use strict';
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const {pathToFileURL}=require('node:url'),path=require('node:path');
// A private, in-memory test card. Only this fixture has a known clean plate.
function card(type){
  const W=640,H=360,out=document.createElement('canvas');out.width=type==='small'?320:W;out.height=H;
  const ctx=out.getContext('2d'),data=ctx.createImageData(W,H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=4*(y*W+x),r=(x*5+y*9+x*y)%31;
    const dark=(y<x*.31+74)!==(type==='wrong');
    data.data.set([r+(dark?38:196),r+(dark?115:68),r+128,255],i);
  }
  ctx.putImageData(data,0,0);
  if(type==='large'){ctx.fillStyle='#d48313';ctx.fillRect(120,80,400,200)}
  if(type==='source'||type==='group'){
    ctx.fillStyle='#eafa70';ctx.fillRect(110,95,172,57);
    ctx.fillStyle='#12263e';ctx.font='bold 17px sans-serif';ctx.fillText('Discover',158,129);
    if(type==='group'){
      ctx.fillStyle='#80317a';ctx.fillRect(390,95,172,57);
      ctx.fillStyle='white';ctx.fillText('Explore',433,130);
    }
  }
  if(type==='empty')ctx.clearRect(117,105,28,10);
  if(type==='clean'){ctx.fillStyle='#010203';ctx.fillRect(0,0,44,44)}
  return out.toDataURL();
}
async function exercise(browser,width){
  const page=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width,height:920}}),errors=[];
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network request')});
  await page.goto(pathToFileURL(path.resolve('Try Precision.html')).href);
  const host=page.locator('#editor'),f=await(await host.elementHandle()).contentFrame();
  const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  await ready();
  const tool=name=>f.locator('[data-quick='+name+']'),dialog=f.locator('#sceneReview');
  const act=name=>dialog.locator('[data-action='+name+']'),field=name=>dialog.locator('[data-field='+name+']');
  const open=async key=>{
    await tool(key).click();
    await f.waitForFunction(()=>SceneView.active&&!document.querySelector('#sceneReview [data-action=apply]').disabled);
    assert(await f.evaluate(()=>InPlace.busy()));
  };
  const settings=async()=>{if(!await field('name').isVisible())await act('details').click()};
  const send=async type=>{
    await settings();
    const url=await f.evaluate(card,type),buffer=Buffer.from(url.split(',')[1],'base64');
    await field('file').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer});
    await f.waitForFunction(()=>!document.querySelector('#sceneReview [data-action=choose]').disabled);
    return dialog.locator('[data-status]').innerText();
  };
  const setup=async group=>{
    assert(await f.evaluate(s=>InPlace.load(s),await f.evaluate(card,group?'group':'source')));
    await ready();
    await f.evaluate(two=>{
      const a={kind:'manual',x:110,y:95,w:172,h:57,manual:true,name:'First'};
      Select.assign(two?[a,{...a,x:390,name:'Second'}]:[a]);
    },group);
  };
  const drag=async(x,y,dx,dy)=>{
    const b=await host.boundingBox();
    const [cx,cy,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
    const u=b.x+cx+z*x,v=b.y+cy+z*y;
    await page.mouse.move(u,v);await page.mouse.down();
    await page.mouse.move(u+dx*z,v+dy*z,{steps:9});await page.mouse.up();
  };
  const state=()=>f.evaluate(()=>JSON.stringify(current()));
  const pose=()=>f.evaluate(()=>current().items.slice(1).map(o=>[o.name,Math.round(o.x),Math.round(o.y),o.lift?.scene?.mode]));
  await setup(false);
  const before=await state();
  await drag(186,123,219,86);
  assert.ok(before===await state(),'A difficult photo must remain unchanged before approval');
  await open('lift');
  await page.keyboard.press('Escape');
  assert.ok(!await dialog.isVisible()&&before===await state());
  await open('lift');
  await settings();await field('name').fill('Green action');
  assert.match(await send('small'),/640 × 360/);
  assert.match(await send('wrong'),/line up/);
  assert.match(await send('empty'),/opaque/);
  assert.match(await send('source'),/still looks present/);
  assert.match(await send('clean'),/alignment/);
  assert.ok(before===await state());
  await act('apply').click();
  assert.deepEqual(await pose(),[['Green action',329,181,'source']]);
  const saved=await state();
  const report=await f.evaluate(async clean=>{
    const b=current(),source=b.items[0],a=b.items[1].lift,c=Picker.composite(b,source);
    const d=c.getContext('2d').getImageData(0,0,640,360).data;
    const img=new Image();img.src=clean;await img.decode();
    const base=Backdrop.read(picture(source.src),0,0,640,360).data;
    const expected=Backdrop.read(img,0,0,640,360).data;
    let hidden=0,outside=0;
    for(let v=0;v<360;v++)for(let u=0;u<640;u++){
      const k=4*(640*v+u);
      const inside=u>=110&&u<282&&v>=95&&v<152;
      for(let ch=k;ch<k+4;ch++){
        if(inside&&d[ch]!==expected[ch])hidden++;
        if(!inside&&d[ch]!==base[ch])outside++;
      }
    }
    const snapshotCopy=JSON.parse(portable(snapshot()));
    KD.validateCopy(snapshotCopy);
    const p=await Review.packet(),reloaded=snapshotCopy.doc.boards.find(v=>v.id===b.id);
    return {hidden,outside,length:a.scene.plate[4].length,brief:p.text,clean:p.image===Review.imagesFor(reloaded,[],widthOf(b),false).url};
  },await f.evaluate(card,'clean'));
  assert.equal(report.outside,0);assert.equal(report.hidden,0);assert.equal(report.length,172*57*4);
  assert.ok(report.clean);assert.match(report.brief,/Green action/);
  assert.match(report.brief,/supplied background/);assert.doesNotMatch(report.brief,/hatch|base64|fixture.png/);
  await f.evaluate(()=>step());assert.ok(before===await state(),'Undo restores the exact prior board');
  await f.evaluate(()=>step(true));assert.ok(saved===await state(),'Redo retains clean pixels and position');
  console.log('PASS  Supplied pixels exact, untouched outside, bad sizes, mismatch, alpha, duplicate, Escape, reopen, undo and redo',width);
  await setup(true);
  const pair=await state();
  await drag(183,123,12,97);
  assert.ok(pair===await state());
  await open('lift');await settings();
  assert.equal(await field('layers').locator('option').count(),2);
  await field('layers').selectOption('1');
  await field('name').fill('Berry action');
  await act('cancel').click();assert.ok(pair===await state());
  await open('lift');await settings();
  await field('layers').selectOption('1');await field('name').fill('Berry action');await act('apply').click();
  assert.deepEqual(await pose(),[['First',122,192,'photo'],['Berry action',402,192,'photo']]);
  await f.evaluate(()=>step());assert.ok(pair===await state());
  console.log('PASS  Two risky layers share one preview, cancel and one-step undo',width);
  await setup(false);
  const reference=await state();
  await drag(181,121,124,70);await open('lift');await settings();
  await f.evaluate(()=>{
    const previous=Capture.decode;
    Capture.decode=(...args)=>new Promise(resolve=>{window.finishPlate=()=>{Capture.decode=previous;resolve(previous(...args))}});
  });
  await field('file').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from((await f.evaluate(card,'clean')).split(',')[1],'base64')});
  assert(await act('apply').isDisabled());await act('cancel').click();
  await f.evaluate(()=>window.finishPlate());
  assert.ok(reference===await state());await open('lift');
  await f.evaluate(()=>doc.revision++);
  await act('apply').click();assert(await act('apply').isDisabled());
  assert.ok(reference===await state());await act('cancel').click();
  console.log('PASS  Late local image and stale revision cannot apply',width);
  // Use a known foreground and a differently textured source. No website
  // captures or user files are needed in the regression suite.
  assert(await f.evaluate(s=>InPlace.load(s),await f.evaluate(card,'large')));
  await f.waitForFunction(()=>InPlace.active()&&['empty','ready'].includes(Picker.status().status));
  const initial=await state();
  await f.evaluate(()=>{
    const [width,height]=[160,90];
    const values=Array.from({length:width*height},(_,i)=>{
      const x=i%width,y=Math.floor(i/width);
      return String.fromCharCode(+(x>=30&&x<130&&y>=20&&y<70));
    });
    const packet={width,height,map:btoa(values.join(''))};
    const prepare=Scene.prepareLayer;
    window.warmResult=new Promise(resolve=>{
      Scene.prepareLayer=(...v)=>{
        const done=v.pop();
        return prepare(...v,out=>{done(out);resolve(out)});
      };
    });
    Photo.install(packet);
    const a=Photo.candidates().find(v=>v.photo==='subject');
    Select.assign([a]);
  });
  await f.waitForFunction(()=>window.warmResult.then(v=>!!v.layer));
  assert.ok(initial===await state());
  await open('scene');
  const tabs=k=>dialog.locator('[data-view='+k+']');
  if(!await tabs('cut').isVisible())await act('details').click();
  await tabs('cut').click();
  const cw=()=>dialog.locator('canvas').evaluate(c=>c.width);
  const full=await cw();
  await act('focus').click();assert.ok(await cw()<full);
  await act('focus').click();assert.equal(await cw(),full);
  await tabs('ground').click();
  await send('background');
  assert.equal(await field('mode').inputValue(),'source');
  await act('apply').click();
  const exact=await f.evaluate(async clean=>{
    const expected=picture(clean),b=current(),o=b.items[1];
    await expected.decode();
    const pixels=img=>Backdrop.read(img,0,0,640,360).data;
    const k=Picker.composite(b,b.items[0],true);
    const left=pixels(expected),right=pixels(k);
    const stationary=Scene.stationary(b,o);
    return [stationary,left.every((v,i)=>right[i]===v)];
  },await f.evaluate(card,'background'));
  assert.deepEqual(exact,[true,true]);
  await f.evaluate(()=>step());
  assert.ok(initial===await state());
  const mask=await f.evaluate(async()=>{
    const a=Photo.candidates().find(v=>v.photo==='subject'),b=current();
    const raw=Picker.makeCut(a,true),cut=Backdrop.mask(raw.lift,b.capture.scale);
    const custom=cut.mask.slice();
    // Remove an individual pixel at the center and add another outside.
    custom[Math.floor(cut.h/2)*cut.w+Math.floor(cut.w/2)]=0;
    custom[1]=1;
    const edited=Photo.corrected(a,raw.lift,Photo.encode(custom));
    const o=Picker.makeCut(edited,true),bitmap=picture(o.src);await bitmap.decode();
    const pixels=Backdrop.read(bitmap,0,0,cut.w,cut.h).data;
    const ok=custom.every((v,i)=>pixels[4*i+3]===255*v);
    const warm=await window.warmResult;
    return [ok,!!o.lift.scene.manual,warm.src!==o.src];
  });
  assert.deepEqual(mask,[true,true,true]);
  console.log('PASS  Foreground preview, worker isolation, corrected alpha, clean photo, exact stationary and undo',width);
  assert.deepEqual(errors,[]);await page.close();
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{for(const width of [1460,468])await exercise(browser,width)}finally{await browser.close()}
})().catch(e=>{console.error(String(e.stack).slice(0,1000));process.exitCode=1});
