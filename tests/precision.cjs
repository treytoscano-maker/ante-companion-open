'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const file=require('node:url').pathToFileURL(require('node:path').resolve('Try Precision.html')).href;
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1250,height:820}});
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on('pageerror',e=>{console.error(e);errors.push(String(e))});
 page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
 await page.goto(file);
 const frame=await page.locator('#editor').contentFrame().owner().elementHandle().then(el=>el.contentFrame());
 const t=page.frameLocator('#tools'),btn=id=>t.locator('[data-id='+id+']');
 const wait=s=>frame.waitForFunction(s);
 await wait(()=>InPlace.active()&&Picker.status().status!=='searching'&&art.clientWidth>200);
 const state=()=>frame.evaluate(()=>({z:cam.z,x:cam.x,y:cam.y,rev:doc.revision}));
 const box=await page.locator('#editor').boundingBox(),initial=await state();
 const mouse=page.mouse;
 const drag=async(x,y,dx,dy)=>{await mouse.move(box.x+x,box.y+y);await mouse.down();await mouse.move(box.x+x+dx,box.y+y+dy,{steps:9});await mouse.up()};
 await btn('zoom').click();
 await mouse.move(box.x+50,box.y+50);await mouse.down();await mouse.move(box.x+155,box.y+135);
 await page.keyboard.press('Escape');await mouse.up();
 assert(await frame.evaluate(()=>!Lens.drawing&&!Lens.armed));assert.deepEqual(await state(),initial);
 await btn('zoom').click();
 await drag(box.width*.08,box.height*.14,box.width*.38,box.height*.47);
 const z=await state();
 assert(z.z>initial.z*2);assert.equal(z.rev,initial.rev);
 assert(Math.abs((box.width*.5-z.x)/z.z-(box.width*.27-initial.x)/initial.z)<3);
 await page.screenshot({path:'evidence/zoom.png'});
 await page.keyboard.down('Space');await drag(220,180,-60,-55);await page.keyboard.up('Space');
 assert(Math.abs((await state()).x-z.x+60)<1);
 await page.keyboard.press('0');assert.deepEqual(await state(),initial);
 await page.keyboard.press('1');assert.equal((await state()).z,1);
 await page.keyboard.press('0');
 await mouse.move(box.x+120,box.y+95);await mouse.wheel(0,-112);await wait(()=>Lens.factor>1);
 const plain=await state();
 assert(Math.abs((120-plain.x)/plain.z-(120-initial.x)/initial.z)<2);
 await mouse.wheel(0,140);await wait(()=>Lens.factor===1);assert.deepEqual(await state(),initial);
 await mouse.move(box.x+120,box.y+95);await page.keyboard.down('Alt');await mouse.wheel(0,-64);await page.keyboard.up('Alt');
 await wait(()=>Lens.factor>1);
 const pos=await state();assert(Math.abs((120-pos.x)/pos.z-(120-initial.x)/initial.z)<2);
 await btn('zoom').click();assert.deepEqual(await state(),initial);
 console.log('Area focus, pan, fit, 100%, anchored wheel and document revision verified');
 for(const w of [590,480,390,320]){
   await page.setViewportSize({width:w,height:700});
   assert(await t.locator('nav').evaluate(n=>n.scrollWidth<=n.clientWidth+1),'overflow '+w);
 }
 await page.setViewportSize({width:1250,height:820});
 if(process.argv.includes('faint'))await require('./faint.cjs')({page,frame,wait,btn,state,drag,box});
 if(process.argv.includes('paste'))await require('./paste.cjs')({page,frame,wait,btn,state,drag,box});
 assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
