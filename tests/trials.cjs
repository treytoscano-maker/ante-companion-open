'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),url=require('node:url'),path=require('node:path');
const dest=path.resolve('evidence/integrated');
fs.mkdirSync(dest,{recursive:true});
async function demo(block){
  const c=document.createElement('canvas');c.width=760;c.height=400;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#f4f2ed';ctx.fillRect(0,0,760,400);
  ctx.fillStyle='#144333';ctx.beginPath();ctx.roundRect(45,162,194,52,26);ctx.fill();
  ctx.fillStyle='#ffffff';ctx.font='700 20px "Hanken"';ctx.fillText('Shop now',68,194);
  ctx.strokeStyle='#ffffff';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(190,188);ctx.lineTo(212,188);
  ctx.moveTo(203,180);ctx.lineTo(212,188);ctx.lineTo(203,196);ctx.stroke();
  if(block){ctx.fillStyle='#e84809';ctx.fillRect(250,133,45,112)}
  await InPlace.load(c.toDataURL());
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1130,height:870},offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.goto(url.pathToFileURL(path.resolve('dist/Try Field notes.html')).href);
  const f=await (await page.locator('#editor').elementHandle()).contentFrame();
  const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  const ctrl=id=>f.locator('#'+id),q=id=>f.locator('[data-quick='+id+']');
  const snap=key=>f.locator('body').screenshot({path:path.join(dest,key+'.png')});
  await ready();
  await f.evaluate(demo,false);await ready();
  await f.evaluate(()=>{
    const raw=Picker.makeCut({kind:'button',pill:true,name:'Shop',x:45,y:162,w:194,h:52},true);
    raw.design={mode:'pill',base:'#144333',tone:'#1e3456'};
    raw.x+=118;edit(()=>current().items.push(raw));picture(raw.src);
    Review.open();
  });
  await f.waitForFunction(()=>$('attachment')?.naturalWidth>0);
  const clean=await ctrl('attachment').getAttribute('src');
  await ctrl('diffTab').click();await snap('difference');
  assert((await ctrl('attachmentInfo').textContent()).includes('All within'),await ctrl('attachmentInfo').textContent());
  assert.notEqual(await ctrl('attachment').getAttribute('src'),clean);
  assert(await f.evaluate(async clean=>{
    const b=current(),base=original.boards.find(v=>v.id===b.id),capture=b.capture;
    const c=document.createElement('canvas');c.width=capture.width;c.height=capture.height;
    const after=c.cloneNode(),before=c.cloneNode(),ctx=after.getContext('2d');
    renderBoard(before.getContext('2d'),base,c.width);renderBoard(ctx,b,c.width);
    const permit=Fidelity.allowed(b,base,c.width,c.width,c.height);
    ctx.fillStyle='#000000';ctx.fillRect(3,7,1,1);
    const d=Fidelity.diff(before,after,permit);
    const {text,image}=await Review.packet();
    return d.spill===1&&d.first.join(',')==='3,7'&&image===clean&&Fidelity.matches(text,text)&&
      !Fidelity.matches(text,text.replace('#1e3456','#ffffff'))&&!Fidelity.matches(text,text+' Add a flower.');
  },clean));
  await f.locator('[data-view=clean]').click();assert.equal(await ctrl('attachment').getAttribute('src'),clean);
  console.log('PASS  Difference finds one stray pixel at 3,7, rejects false color and extra change, clean PNG stays identical');
  const text=ctrl('replyText'),custom='Keep the rest of the can as shown.';
  await text.fill(custom);
  const state=()=>f.evaluate(()=>JSON.stringify([doc,original,selected]));
  const baseline=await state();
  const start=async()=>{
    await ctrl('testMode').click();await f.locator('[data-choose="0"]').waitFor();
  };
  await start();await snap('test-mode');
  assert.deepEqual(await f.locator('#trialChoices b').allTextContents(),['Draft A','Draft B']);
  await ctrl('discardTrial').click();
  assert.equal(await text.inputValue(),custom);assert.equal(await state()===baseline,true);
  await start();await ctrl('revealTrial').click();
  const index=(await f.locator('#trialChoices b').allTextContents()).findIndex(v=>v.includes('compact'));
  assert(index>=0);
  await f.locator('[data-choose="'+index+'"]').click();
  const chosen=await text.inputValue();assert(chosen!==custom&&chosen.includes('#1e3456'));
  assert.equal(await state()===baseline,true);
  await start();await ctrl('undoTrial').click();assert.equal(await text.inputValue(),custom);
  await start();
  await f.evaluate(()=>{const t=$('replyText');t.value='New unsaved edit';t.dispatchEvent(new Event('input'))});
  await f.locator('[data-choose="0"]').click();
  assert((await ctrl('trialState').textContent()).includes('changed'));
  await ctrl('discardTrial').click();assert.equal(await text.inputValue(),'New unsaved edit');
  assert.equal(await state()===baseline,true);
  console.log('PASS  Both blind drafts preserve the unsaved original and allow discard, explicit apply and undo');
  console.log('PASS  Newer unsaved instructions invalidate pending choices');
  await ctrl('regenerate').click();const long=await text.inputValue();
  await start();await ctrl('revealTrial').click();
  const currentChoice=(await f.locator('#trialChoices b').allTextContents()).findIndex(v=>v.includes('Current'));
  await f.locator('[data-choose="'+currentChoice+'"]').click();
  await ctrl('cancelReview').click();await f.waitForFunction(()=>!$('replyText'));
  const packet=await f.evaluate(()=>Review.packet());
  assert.equal(packet.text,long);assert.equal(packet.custom,false);
  console.log('PASS  Explicit original choice reaches Done exactly and retains the project guidance policy');
  assert.deepEqual(errors,[]);await page.close();
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
