'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const file=require('node:url').pathToFileURL(require('node:path').resolve('dist/Try Field notes.html')).href;
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 for(const width of [1050,390]){
  const page=await browser.newPage({viewport:{width,height:850},deviceScaleFactor:width===390?2:1});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(String(e))});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.goto(file);
  const f=await (await page.locator('#editor').elementHandle()).contentFrame();
  const t=page.frameLocator('#tools'),btn=id=>t.locator('[data-id='+id+']');
  const quick=id=>f.locator('[data-quick='+id+']');
  await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  const box=await page.locator('#editor').boundingBox(),mouse=page.mouse;
  const drag=async(x,y,dx,dy)=>{
    await mouse.move(box.x+x,box.y+y);await mouse.down();
    await mouse.move(box.x+x+dx,box.y+y+dy,{steps:10});await mouse.up()
  };
  const pill=await f.evaluate(()=>{
    const r=Picker.status().regions.find(a=>a.pill);
    return {x:cam.x+(current().left+r.x)*cam.z,y:cam.y+(current().top+r.y)*cam.z,w:r.w*cam.z,h:r.h*cam.z,pixels:r.w};
  });
  const {x,y,w,h}=pill;
  if(width===390)await f.evaluate(()=>{
    window.addEventListener('pointerup',event=>{
      window.testMissedRelease=event.target===art;
      event.stopImmediatePropagation();
    },{capture:true,once:true});
  });
  await mouse.click(box.x+x+w/2,box.y+y+h/2);
  if(width===390){
    assert(await f.evaluate(()=>window.testMissedRelease&&!InPlace.busy()));
    assert(await quick('style').isVisible());
    console.log('PASS  A completed click recovers a missing pointerup');
  }
  const selected=()=>f.evaluate(()=>Select.members().map(a=>[a.kind,a.w,a.h,a.lift?.repair||false]));
  console.log('Picked',width,await selected());
  assert.equal((await selected())[0][0],'button');
  if(process.env.PHOTO_EXAMPLES){
    const data=require('node:fs').readFileSync(process.env.PHOTO_EXAMPLES+'/field.png.json','utf8');
    await f.evaluate(payload=>Photo.install(JSON.parse(payload)),data);
    await quick('style').click();
    await f.locator('#phrase').waitFor();
    assert.equal(await f.locator('#phrase').inputValue(),'Field notes');
    await f.locator('#phrase').fill('Journal');
    await f.locator('#hex-tone').fill('#d8fbb7');
    await f.locator('#hex-ink').fill('#3b4c29');
    await page.screenshot({path:'evidence/style-'+width+'.png'});
    await f.locator('#useStyle').click();
    const instructions=await f.evaluate(async()=>{KD.validateCopy(snapshot());return (await Review.packet()).text});
    assert(instructions.includes('Journal')&&instructions.includes('#d8fbb7')&&instructions.includes('#3b4c29'));
    await page.screenshot({path:'evidence/restyled-'+width+'.png'});
    await btn('undo').click();
    assert(await f.evaluate(()=>current().items.length===1));
    await mouse.click(box.x+x+w/2,box.y+y+h/2);
    console.log('PASS  Pill rename, font estimate, two colors and undo',width);
  }
  await quick('label').click();
  assert.equal((await selected())[0][0],'text');
  await quick('whole').click();
  assert.equal((await selected())[0][0],'button');
  await page.screenshot({path:'evidence/pill-'+width+'.png'});
  await drag(x+w,y+h,w*.23,h*.23);
  const [resized]=await selected();
  console.log('Resized',resized);
  assert(resized[1]>pill.pixels*1.15 && !resized[3]);
  assert(Math.abs(resized[1]/resized[2]-w/h)<0.1);
  await quick('larger').click();
  assert((await selected())[0][1]>resized[1]);
  await btn('undo').click();
  assert.equal(await f.evaluate(()=>current().items.find(a=>a.lift).w),resized[1]);
  await btn('redo').click();
  await page.screenshot({path:'evidence/resized-'+width+'.png'});
  const packet=await f.evaluate(()=>Review.packet());
  console.log('Instructions',packet.text.slice(0,320));
  assert(packet.image.startsWith('data:image/png;base64,') && /resize|scale|enlarge|size|width/i.test(packet.text));
  await btn('done').click();
  await page.locator('#accept').selectOption('text');
  const msg=page.locator('#message'),before=await msg.inputValue();
  await page.locator('#paste').click();
  const expected=before+'\n\n'+packet.text;
  assert.equal(await msg.inputValue(),expected);
  assert(await page.locator('#attachment').isHidden());
  await page.locator('[data-part=image]').click();await page.keyboard.press('Meta+v');
  assert.equal(await msg.inputValue(),expected);
  assert.equal(await page.locator('#attachment').getAttribute('src'),packet.image);
  await page.screenshot({path:'evidence/recovered-'+width+'.png'});
  await page.locator('#back').click();
  await btn('region').click();
  await drag(box.width*.07,box.height*.2,box.width*.28,box.height*.12);
  assert(await f.evaluate(()=>Picker.pending?.manual));
  await quick('style').click();
  await f.locator('#hex-tone').fill('#217b46');
  await f.locator('#useStyle').click();
  assert(await f.evaluate(()=>{
    KD.validateCopy(snapshot());
    const o=current().items.find(o=>o.design?.mode==='background');
    if(!o?.lift.overlay||o.design.tone!=='#217b46')return false;
    const c=Appearance.render(picture(o.src),o.design);
    const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    return pixels.some((_,i)=>!(i%4)&&pixels[i]===33&&pixels[i+1]===123&&pixels[i+2]===70&&pixels[i+3]===255);
  }));
  await btn('undo').click();
  await btn('region').click();
  await drag(box.width*.07,box.height*.2,box.width*.28,box.height*.12);
  console.log('PASS  Area fill changes visible pixels and undoes',width);
  await quick('region').click();
  assert(await f.evaluate(()=>tool==='region'));
  await drag(box.width*.01,box.height*.04,box.width*.24,box.height*.15);
  await quick('larger').click();
  assert(await quick('lift').isVisible(),'Uncertain background should offer explicit repair');
  await quick('region').click();
  assert.equal(await f.evaluate(()=>current().items.filter(a=>a.lift).length),1);
  assert.deepEqual(errors,[]);
  console.log('PASS  Field notes, label, pointer resize, +, undo/redo, partial paste and area tool',width);
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
