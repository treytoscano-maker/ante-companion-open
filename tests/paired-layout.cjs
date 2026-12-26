'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),url=require('node:url'),path=require('node:path');
const dest=path.resolve('evidence/paired');fs.mkdirSync(dest,{recursive:true});
async function check(browser,width){
  const page=await browser.newPage({viewport:{width,height:830},offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(6000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^http/.test(r.url()))errors.push('network')});
  await page.goto(url.pathToFileURL(path.resolve('dist/Try Field notes.html')).href);
  const f=await(await page.locator('#editor').elementHandle()).contentFrame();
  const wait=fn=>f.waitForFunction(fn);
  const ready=()=>wait(()=>InPlace.active()&&Picker.status().status==='ready');
  const get=id=>f.locator('#'+id),quick=name=>f.locator('[data-quick='+name+']');
  const snap=name=>page.screenshot({path:path.join(dest,name+'-'+width+'.png')});
  const layout=get('layoutPreview');
  const state=async()=>require('node:crypto').createHash('sha256').update(await f.evaluate(()=>JSON.stringify(snapshot()))).digest('hex');
  const artwork=()=>f.evaluate(async()=>{
    const b=InPlace.trialBoard(current())||current();
    await Promise.all(b.items.filter(o=>o.src).map(o=>picture(o.src).decode()));
    return Review.imagesFor(b,[],widthOf(b),false).url;
  });
  const close=async action=>{await layout.locator('[data-'+action+']').click();await layout.waitFor({state:'hidden'})};
  await ready();
  await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=760;c.height=450;
    const g=c.getContext('2d');g.fillStyle='#eee6d9';g.fillRect(0,0,760,450);
    g.fillStyle='#554d46';g.font='bold 14px Arial';g.fillText('INDEX    /   02',52,64);
    await InPlace.load(c.toDataURL());
  });
  await ready();
  await f.evaluate(()=>{
    const items=[50,210,426].map((x,i)=>object('text','Tab',x,155,148,48,
      {text:['Archive','About','Journal'][i],size:28,fill:'#282521'}));
    edit(()=>current().items.push(...items));Select.assign(items.reverse());
  });
  const base=await state(),raw=await artwork();
  const review=async()=>{await f.evaluate(()=>Ante.open());await get('anteSpacing').waitFor({state:'visible'})};
  await review();assert.match(await get('anteSpacing').textContent(),/12, 68 px/);
  assert.equal(await get('anteEngine').textContent(),'Local checks only');
  await get('anteMode').selectOption('assistant');assert.equal(await get('anteSpacing').locator('button').count(),0);
  await get('anteReset').click();await snap('gaps');
  await get('anteSpacing').locator('button').click();
  await layout.waitFor({state:'visible'});
  assert.equal(await layout.locator('output').textContent(),'40 px');
  assert.equal(await f.evaluate(()=>InPlace.perform('done')),false);
  assert.equal(await state(),base);const preview=await artwork();assert(preview!==raw);
  await snap('even');await close('cancel');assert.equal(await state(),base);assert.equal(await artwork(),raw);
  await quick('layout').click();
  assert.equal(await layout.locator('[data-even]').textContent(),'Even to 40 px');
  await layout.locator('[data-even]').click();await close('apply');
  assert.equal(await artwork(),preview);
  assert.deepEqual(await f.evaluate(()=>DesignCheck.spacing(Select.members().map(o=>projected(o))).gaps),[40,40]);
  await f.evaluate(()=>step(false));assert.equal(await artwork(),raw);
  // A line crosses both photo controls. Erasing the original is unsafe.
  await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=720;c.height=430;
    const g=c.getContext('2d');g.fillStyle='#1e2d35';g.fillRect(0,0,720,430);
    for(let i=0;i<720;i+=6){g.fillStyle='rgba(214,197,169,.12)';g.fillRect(i,0,2,430)}
    for(const [x,title] of [[80,'See it'],[290,'Explore']]){
      g.fillStyle='#b05836';g.fillRect(x,112,178,48);g.fillStyle='#ffffff';
      g.font='bold 19px Arial';g.fillText(title,x+42,143);
    }
    g.fillStyle='white';g.fillRect(98,95,2,88);
    await InPlace.load(c.toDataURL());
  });
  await ready();
  await f.evaluate(()=>Select.assign([80,290].map(x=>({x,y:112,w:178,h:48,kind:'button',unit:'control'}))));
  const before=await state(),still=await artwork();
  await quick('layout').click();await quick('copyLayout').waitFor({state:'visible'});await snap('protected');
  assert.equal(await state(),before);
  await quick('copyLayout').click();await layout.waitFor({state:'visible'});
  assert.equal(await layout.locator('[data-apply]').textContent(),'Add copies');
  assert.equal(await layout.locator('[data-copy-note]').isVisible(),true);
  await layout.locator('[data-order]').click();
  const copies=await artwork();assert(copies!==still);assert.equal(await state(),before);
  await snap('copies');await close('cancel');assert.equal(await artwork(),still);assert.equal(await state(),before);
  await quick('copyLayout').click();await layout.locator('[data-order]').click();await close('apply');
  assert.equal(await artwork(),copies);
  assert.equal(await f.evaluate(()=>{
    const b=current(),items=Select.members();KD.validateCopy(snapshot());
    return b.items.length===3&&items.length===2&&items.every(o=>o.id&&!o.lift&&o.y>=160&&o.y+o.h<=430);
  }),true);
  await f.evaluate(()=>step(false));assert.equal(await artwork(),still);
  const stale=await f.evaluate(()=>{
    Select.assign([80,290].map(x=>({x,y:112,w:178,h:48,kind:'button',unit:'control'})));
    const trial=Select.layoutTrial(true);
    const error=trial.preview('row',16,false);
    Select.assign([]);return !error&&!trial.apply()&&current().items.length===1;
  });
  assert(stale);
  // A full-width vertical stack may leave no space on either side.
  // Try both ends before refusing. All edits must keep the originals.
  await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=390;c.height=730;
    const g=c.getContext('2d');g.fillStyle='#eee6d9';g.fillRect(0,0,390,730);
    for(const y of [512,576]){
      g.fillStyle='#244366';g.fillRect(20,y,350,48);g.fillStyle='white';
      g.font='bold 16px Arial';g.fillText('Continue',145,y+27);
    }
    g.fillStyle='white';g.fillRect(52,480,3,204);
    await InPlace.load(c.toDataURL());
  });
  await ready();
  await f.evaluate(()=>Select.assign([512,576].map(y=>({x:20,y,w:350,h:48,kind:'button',unit:'control'}))));
  assert(await f.evaluate(()=>Select.members().every(a=>Picker.makeCut(a,true).lift.repair)));
  const prior=await state(),baseline=await artwork();
  await quick('layout').click();await quick('copyLayout').click();await layout.waitFor({state:'visible'});
  assert.equal(await layout.locator('[data-mode=column]').getAttribute('aria-pressed'),'true');
  assert.equal(await layout.locator('[data-apply]').isDisabled(),false);
  assert((await artwork())!==baseline);assert.equal(await state(),prior);
  await close('cancel');assert((await artwork())===baseline);assert.equal(await state(),prior);
  await quick('copyLayout').click();await layout.locator('[data-order]').click();
  const planned=await artwork();
  await close('apply');assert((await artwork())===planned);
  assert(await f.evaluate(()=>Select.members().every(o=>o.x===20&&o.w===350&&o.y>=0&&o.y+o.h<=504&&!o.lift)));
  await f.evaluate(()=>step(false));assert((await artwork())===baseline);
  assert(await f.evaluate(()=>{
    const board=current(),locked=object('rect','Locked',0,0,390,500,{lock:true});
    board.items.push(locked);
    try{
      Select.assign([512,576].map(y=>({x:20,y,w:350,h:48,kind:'button',unit:'control'})));
      const draft=Select.layoutTrial(true);
      return !!draft?.preview('column',16,false)&&!draft.apply()&&board.items.length===2;
    }finally{board.items.pop()}
  }));
  console.log('PASS',width,'narrow stack, four placement options, lock, apply, cancel and Undo');
  // Matching fills have no centerline edge. Each control must still
  // drag with its neighbors, without erasing text in a separate undo.
  await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=440;c.height=292;
    const g=c.getContext('2d');g.fillStyle='#36343b';g.fillRect(0,0,440,292);
    g.font='14px Arial';g.textAlign='center';
    const lines=['Home','Library','Gallery'].map((name,i)=>{
      const l=70+100*i;
      g.fillStyle='#faf9f4';g.beginPath();g.roundRect(l,121,100,38,19);g.fill();
      g.fillStyle='#212327';g.fillText(name,l+50,145);
      const w=g.measureText(name).width,rect=[(l+50-w/2)/440,132/292,w/440,16/292];
      return {guess:name,rect,words:[rect],guesses:[name]};
    });
    await InPlace.load(c.toDataURL());Photo.install({lines});setTool('group');
  });
  await ready();
  const original=await artwork(),undoState=await f.evaluate(()=>snapshot());
  // The document revision advances once for a move and once for undo.
  // A stale suggestion from before the move must stay invalidated.
  undoState.doc.revision+=2;
  const screen=await f.frameElement();
  const frame=await screen.boundingBox();
  const [dx,dy,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
  const point=(x,y)=>[frame.x+dx+x*z,frame.y+dy+y*z];
  const move=async(a,b)=>{
    await page.mouse.move(...point(...a));await page.mouse.down();
    await page.mouse.move(...point(...b),{steps:7});await page.mouse.up();
  };
  await move([64,114],[376,166]);
  assert.deepEqual(await f.evaluate(()=>Select.members().map(a=>a.x).sort((a,b)=>a-b)),[70,170,270]);
  await move([220,140],[220,211]);
  assert.equal(await f.evaluate(()=>Select.members().filter(o=>o.id&&o.lift&&!o.lift.repair&&o.y>175).length),3);
  const moved=await artwork();assert(moved!==original);
  assert(await f.evaluate(()=>{validate(JSON.parse(JSON.stringify(doc)));return !drag}));
  await f.evaluate(()=>step(false));
  assert.deepEqual(await f.evaluate(()=>snapshot()),undoState);
  assert((await artwork())===original);
  console.log('PASS',width,'tangent buttons, direct group movement, persistence and exact Undo');
  // Editing the middle word used to turn a three-control drag into
  // two controls plus a detached word. The count alone still looked right.
  await page.mouse.dblclick(...point(220,140));
  const editor=get('inlineType');
  await editor.waitFor({state:'visible'});assert.equal(await editor.inputValue(),'Library');
  await editor.fill('Books');await get('typeDone').click();
  const relabeled=await artwork();
  const manual=await f.evaluate(()=>JSON.stringify(current()));
  assert(await f.evaluate(()=>{
    const o=current().items.find(a=>a.text==='Books');
    const p=Photo.controls().find(a=>a.x===170);
    if(!o||!p||!Photo.groupControl(p,[o]))return false;
    return [{lock:true},{hidden:true},{r:25},{x:0},{lift:{...o.lift,source:'other'}},
      {lift:{...o.lift,parentId:'prior'}}].every(patch=>!Photo.groupControl(p,[{...o,...patch}]))&&
      !Photo.groupControl({...p,manual:true},[o])&&!Photo.groupControl({...p,correction:true},[o]);
  }));
  await f.evaluate(()=>setTool('group'));
  await move([64,114],[376,166]);
  assert.deepEqual(await f.evaluate(()=>Select.members().map(a=>a.kind)),['button','button','button']);
  assert.equal(await f.evaluate(()=>JSON.stringify(current())),manual);
  await move([220,140],[220,211]);
  const groupImage=await artwork();
  assert(await f.evaluate(async()=>{
    const b=current(),o=b.items.find(v=>v.text==='Books');
    const parent=b.items.find(v=>v.id===o.lift?.parentId);
    if(!parent?.lift?.carriesText||parent.y<175||Math.abs(parent.y-121-o.y+o.lift.y)>.01)return false;
    validate(doc);validate(JSON.parse(JSON.stringify(doc)));
    const packet=await Review.packet();
    return packet.image===Review.imagesFor(JSON.parse(JSON.stringify(b)),[],widthOf(b),false).url&&
      packet.text.includes('Books')&&packet.text.includes('Keep the original typeface')&&
      packet.text.includes('Keep the label inside the button')&&!packet.text.includes('Move the selected word');
  }));
  await f.evaluate(()=>step(false));assert.equal(await f.evaluate(()=>JSON.stringify(current())),manual);
  assert((await artwork())===relabeled);
  await f.evaluate(()=>step(true));assert((await artwork())===groupImage);
  await f.evaluate(()=>step(false));await f.evaluate(()=>step(false));assert((await artwork())===original);
  console.log('PASS',width,'rename first, group from label, follow, validate, export, Undo and redo');
  // A preview may preserve the original perfectly yet import square
  // corners from the photo into the duplicate. Inspect the new asset too.
  await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=440;c.height=292;
    const g=c.getContext('2d');
    const paper=g.createLinearGradient(0,0,370,292);
    paper.addColorStop(0,'#654217');paper.addColorStop(.5,'#5f523b');paper.addColorStop(1,'#203657');
    g.fillStyle=paper;g.fillRect(0,0,440,292);
    g.font='14px Arial';g.textAlign='center';
    const lines=['Home','Library','Gallery'].map((name,i)=>{
      const l=70+100*i;
      g.fillStyle='#faf9f4';g.beginPath();g.roundRect(l,121,100,38,19);g.fill();
      g.fillStyle='#212327';g.fillText(name,l+50,145);
      const w=g.measureText(name).width,rect=[(l+50-w/2)/440,132/292,w/440,16/292];
      return {guess:name,rect,words:[rect],guesses:[name]};
    });
    await InPlace.load(c.toDataURL());Photo.install({lines});setTool('group');
  });
  await ready();
  const intact=await artwork(),beforeCopy=await state();
  await move([64,114],[376,166]);
  assert(await f.evaluate(()=>Select.members().length===3&&Select.members().every(a=>a.tangent)));
  await move([220,140],[220,211]);
  assert.equal((await artwork())===intact,true);
  if(!await quick('copyLayout').isVisible())await quick('layout').click();
  await quick('copyLayout').click();await layout.waitFor({state:'visible'});
  await layout.locator('[data-order]').click();
  const proof=await artwork();assert(proof!==intact);
  await close('cancel');assert((await artwork())===intact);
  assert.equal(await state(),beforeCopy);
  await quick('copyLayout').click();await layout.locator('[data-order]').click();
  await close('apply');assert((await artwork())===proof);
  const corners=await f.evaluate(async()=>{
    const list=Select.members();
    return Promise.all(list.map(async a=>{
      const img=picture(a.src);await img.decode();
      const c=document.createElement('canvas'),w=c.width=img.naturalWidth,h=c.height=img.naturalHeight;
      const g=c.getContext('2d');g.drawImage(img,0,0);
      const data=g.getImageData(0,0,w,h).data;
      const at=(u,v)=>data[4*(v*w+u)+3];
      return [!!a.lift,at(0,0),at(0,h-1),at(w-1,0),at(w-1,h-1),at(w>>1,h>>1)];
    }));
  });
  assert.deepEqual(corners,Array.from({length:3},()=>[false,0,0,0,0,255]));
  await f.evaluate(()=>step(false));assert((await artwork())===intact);
  console.log('PASS',width,'protected pill copies preserve letter interiors, clip corners and undo');
  assert.deepEqual(errors,[]);await page.close();
  console.log('PASS',width,'frame gaps, review to preview, manual apply, exact cancel, protected copies, stale draft and Undo');
}
(async()=>{
 const browser=await chromium.launch();
 try{for(const w of [1130,480,320])await check(browser,w)}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
