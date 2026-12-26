'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),url=require('node:url'),path=require('node:path');
const dir=path.resolve('evidence/ante');fs.mkdirSync(dir,{recursive:true});
async function run(browser,width){
  const page=await browser.newPage({viewport:{width,height:880},offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(5500);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
  const file=url.pathToFileURL(path.resolve('dist/Try Field notes.html'));
  await page.goto(file.href);
  const f=await(await page.locator('#editor').elementHandle()).contentFrame();
  const bar=page.frameLocator('#tools'),btn=id=>bar.locator('[data-id='+id+']'),get=id=>f.locator('#'+id);
  const open=async()=>{await btn('ante').click();await get('anteTitle').waitFor({state:'visible'})};
  const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  const shot=kind=>page.screenshot({path:path.join(dir,kind+'-'+width+'.png')});
  await ready();await open();assert.equal(await get('anteMode').inputValue(),'partner');
  await shot('initial');await page.keyboard.press('Escape');await get('anteCheck').waitFor({state:'hidden'});
  await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=760;c.height=450;
    const g=c.getContext('2d');g.fillStyle='#e2d0bb';g.fillRect(0,0,760,450);
    g.fillStyle='#202324';g.font='bold 54px Arial';g.fillText('Orchard',56,110);
    g.fillStyle='#fffcf2';g.beginPath();g.roundRect(58,190,214,56,28);g.fill();
    g.fillStyle='#ffffff';g.font='bold 22px Arial';g.fillText('Still, Moving',78,226);
    await InPlace.load(c.toDataURL());
  });await ready();
  await f.evaluate(()=>{
    const pill=Picker.makeCut({kind:'button',pill:true,name:'Button',x:58,y:190,w:214,h:56},true);
    pill.design={mode:'pill',base:'#fffcf2',tone:'#f7f3ed',ink:'#ffffff',label:'Still, Moving',family:'Hanken',weight:700};
    pill.x+=20;edit(()=>current().items.push(pill));picture(pill.src);
    Select.assign([pill]);
  });
  const digest=()=>f.evaluate(()=>JSON.stringify([doc,original,selected,Review.snapshot()]));
  const prior=await digest();
  await open();
  assert.equal(await get('anteMode').inputValue(),'partner');
  assert.match(await get('anteRows').textContent(),/Increase lettering contrast/);
  assert.match(await get('anteMetrics').textContent(),/:1/);
  assert.equal(await get('anteLocal').isVisible(),false);
  await shot('contrast');
  await f.locator("#anteExact summary").click();
  await get('anteCopy').fill('Still Moving');
  assert.match(await get('anteExact').textContent(),/Different wording/);
  await get('anteCopy').fill('Still, Moving');
  assert.match(await get('anteExact').textContent(),/Exact match/);
  await shot('partner');
  for(const mode of ['assistant','director']){
    await get('anteMode').selectOption(mode);
    assert.equal(await get('anteRoutes').locator('li').count(),mode==='director'?2:0);
    if(mode==='assistant')assert.equal(await get('anteRows').locator('li').count(),0);
    await shot(mode);
    assert(await get('anteCheck').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().top>=0));
  }
  if(width===1200){
    assert.equal(await f.locator('#anteRoutes .ac-preview').count(),2);
    await f.locator('#anteRoutes .ac-preview').last().click();
    await get('appearance').waitFor();
    assert.notEqual(await get('paint-tone').inputValue(),'#f7f3ed');
    assert((await digest())===prior);
    await page.keyboard.press('Escape');await f.waitForFunction(()=>!Appearance.active);
    console.log('PASS both palette directions preview on the real layer, cancel is lossless');
  }else await get('anteBack').click();
  assert((await digest())===prior,'modes and wording check must be nonmutating');
  await open();assert.equal(await get('anteMode').inputValue(),'partner');
  assert.equal(await get('anteCopy').inputValue(),'');
  if(width===1200){
    await f.locator('.ac-preview').click();
    await get('appearance').waitFor();
    assert.equal(await get('paint-ink').inputValue(),'#000000');
    assert.equal((await digest())===prior,true,'no commit on preview');
    await page.keyboard.press('Escape');
    await f.waitForFunction(()=>!Appearance.active);
    assert.equal((await digest())===prior,true,'cancel restores original');
    await open();await f.locator('.ac-preview').click();
    await get('useStyle').click();await f.waitForFunction(()=>!Appearance.active);
    assert.equal(await f.evaluate(()=>Select.members()[0].design.ink),'#000000');
    const changed=await f.evaluate(()=>Review.packet().then(p=>p.text));
    assert.match(changed,/#000000/);
    await btn('undo').click();
    await f.waitForFunction(()=>current().items.some(o=>o.design?.ink==='#ffffff'));
    await f.evaluate(()=>Select.assign([current().items.find(o=>o.design?.label)]));
    await open();
    console.log('PASS preview without committing, cancel, apply, Done wording, undo');
  }
  await get('anteReview').click();await get('replyText').waitFor();
  assert(!(await get('replyText').inputValue()).includes('Qwen'));
  await get('cancelReview').click();await f.waitForFunction(()=>!Review.active());
  await f.evaluate(()=>{
    window.calls=[];
    window.webkit={messageHandlers:{kodo:{postMessage:async msg=>{
      if(msg.op==='creativeContext')return {context:'test',hasProject:true,personal:'assistant',projectMode:'director'};
      if(msg.op==='rankDesign'){
        window.calls.push(msg);return new Promise(resolve=>{window.completeRank=resolve});
      }
    }}}};
  });
  await open();assert.equal(await get('anteMode').inputValue(),'director');
  await get('anteRank').click();
  const payload=await f.evaluate(()=>window.calls[0]);
  assert.deepEqual(payload,{op:'rankDesign',context:'test',mode:'director',flags:['contrast','type']});
  await get('anteMode').selectOption('assistant');
  await f.evaluate(()=>window.completeRank({context:'test',pick:'type'}));
  assert.equal(await f.locator('.ac-choice').count(),0);
  await get('anteMode').selectOption('partner');await get('anteRank').click();
  await f.evaluate(()=>window.completeRank({context:'test',pick:'bad'}));
  await f.waitForFunction(()=>$('anteResult').textContent.includes('No verified'));
  await get('anteRank').click();
  await f.evaluate(()=>window.completeRank({context:'test',pick:'contrast'}));
  await f.locator('.ac-choice').waitFor({state:'attached'});
  assert.equal(await get('anteRank').textContent(),'Show first check');
  await get('anteRank').click();
  assert(await f.evaluate(()=>document.activeElement.matches('.ac-choice')&&window.calls.length===3));
  await get('anteBack').click();await open();await get('anteRank').click();
  await f.evaluate(()=>window.completeRank({context:'different',pick:'type'}));
  await get('anteCheck').waitFor({state:'hidden'});
  await open();await get('anteRank').click();
  await f.evaluate(()=>window.completeRank({context:'test',agreed:false}));
  await f.waitForFunction(()=>$('anteResult').textContent.includes('order changed'));
  assert.equal(await f.locator('.ac-choice').count(),0);
  assert.doesNotMatch(await get('anteEngine').textContent(),/Qwen/);
  await shot('unsettled');
  await get('anteRank').click();await get('anteRank').click();
  await f.evaluate(()=>window.completeRank({context:'test',pick:'contrast'}));
  assert.match(await get('anteResult').textContent(),/Canceled/);
  assert.equal(await f.locator('.ac-choice').count(),0);
  await f.evaluate(()=>{
    window.originalTimer=window.setTimeout;
    window.setTimeout=(fn,delay,...args)=>{
      if(delay===12000)window.deadline=fn;
      return window.originalTimer(fn,delay,...args);
    };
  });
  await get('anteRank').click();
  await f.evaluate(()=>{
    window.setTimeout=window.originalTimer;
    window.deadline();
    window.completeRank({context:'test',pick:'contrast'});
  });
  assert.match(await get('anteResult').textContent(),/too long/);
  assert.equal(await f.locator('.ac-choice').count(),0);
  await f.evaluate(()=>{window.webkit.messageHandlers.kodo.postMessage=async()=>{throw Error('Unavailable')}});
  await get('anteRank').click();
  await f.waitForFunction(()=>$('anteResult').textContent.includes('No verified'));
  assert.equal(await f.locator('.ac-choice').count(),0);
  await get('anteBack').click();
  if(width===1200){
    await f.evaluate(()=>{delete window.webkit;window.originalDemo=window.inPlaceDemo;
      window.delivered=[];window.inPlaceDemo=(op,p)=>{if(op==='packet')window.delivered.push(p);return true}});
    await f.locator('[data-quick=style]').click();await get('phrase').fill('Keep rolling');
    await get('useStyle').click();await f.waitForFunction(()=>!Appearance.active);
    await btn('done').click();await f.waitForFunction(()=>delivered.length===1&&!$('art').inert);
    const delivered=await f.evaluate(async()=>{
      const packet=await Review.packet(),p=delivered[0];KD.validateCopy(snapshot());
      window.inPlaceDemo=window.originalDemo;
      return [p.image===packet.image&&p.image.startsWith('data:image/png;base64,'),
        p.text===packet.text&&p.text.includes('Keep rolling')&&!/Qwen|No verified|order changed|Unavailable/.test(p.text),delivered.length];
    });
    assert.deepEqual(delivered,[true,true,1]);
    console.log('PASS disputed, canceled and unavailable ranking leave manual editing and one local Done packet usable');
    await f.evaluate(async()=>{
      delete window.webkit;
      const c=document.createElement('canvas');c.width=760;c.height=450;
      const g=c.getContext('2d');g.fillStyle='#f9f6ee';g.fillRect(0,0,760,450);
      g.fillStyle='white';g.font='bold 32px Arial';g.fillText('Field notes',222,170);
      await InPlace.load(c.toDataURL());
    });
    await ready();
    const host=await page.locator('#editor').boundingBox();
    const [x,y]=await f.evaluate(()=>[cam.x+(current().left+275)*cam.z,cam.y+(current().top+156)*cam.z]);
    await page.mouse.click(host.x+x,host.y+y);
    await f.waitForFunction(()=>!!Select.members()[0]?.faint);
    const pre=await digest();
    await open();
    assert.match(await get('anteMetrics').textContent(),/≈ 1/);
    assert.equal(await get('anteExact').count(),0);
    await shot('cream');await f.locator('.ac-preview').click();await get('appearance').waitFor();
    assert.equal(await get('paint-ink').inputValue(),'#000000');
    await page.keyboard.press('Escape');await f.waitForFunction(()=>!Appearance.active);
    assert.equal((await digest())===pre,true);
    console.log('PASS real raw white on cream sample, estimated ratio, no OCR assertion, reversible color preview');
  }
  assert.deepEqual(errors,[]);await page.close();
  console.log('PASS',width,'toolbar, modes, literal punctuation, private project priority, cancellation, stale results, immutable document');
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const w of [1200,640,390,320])await run(browser,w)}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
