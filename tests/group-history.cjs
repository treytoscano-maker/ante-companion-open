'use strict';
// Pending detection objects belong to this capture only. A history entry
// must never save OCR content or revive an expired recognition result.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
async function scene(s){
  const w=480,h=272,c=document.createElement('canvas');
  c.width=w*s;c.height=h*s;
  const g=c.getContext('2d');g.scale(s,s);
  g.fillStyle='#f9f7ef';g.fillRect(0,0,w,h);
  g.fillStyle='#1c4c41';
  g.fillRect(42,95,102,44);g.fillRect(214,95,102,44);g.fillRect(374,95,64,44);
  await Capture.adopt({surface:c,metadata:{source:'manual',width:w,height:h,scale:s}},false,()=>true,true);
  InPlace.reopen();InPlace.layout(false);Photo.install({lines:[]});
  setTool('group');Select.assign([]);snapping=false;art.focus();
}
const summary=()=>({
  hits:Select.members().map(a=>[a.x,a.y,a.w,a.h,!!a.id]),
  snapshot:JSON.stringify(current()),mark:timeline.state(),stuck:!!drag
});
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    for(const s of [1,2]){
      const page=await browser.newPage({viewport:{width:1280,height:924},offline:true,reducedMotion:'reduce'});
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Remote request')});
      page.setDefaultTimeout(7000);
      await page.goto(pathToFileURL(path.resolve('Try Precision.html')).href);
      const host=page.locator('#editor'),f=await(await host.elementHandle()).contentFrame();
      await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
      await f.evaluate(scene,s);
      await f.waitForFunction(()=>Picker.status().status==='ready'&&!Photo.waiting);
      const box=await host.boundingBox(),m=page.mouse;
      const [left,top,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
      const at=(x,y)=>[box.x+left+x*z,box.y+top+y*z];
      const read=()=>f.evaluate(summary);
      const move=async(x,y,u,v)=>{await m.move(...at(x,y));await m.down();await m.move(...at(u,v),{steps:4})};
      await move(27,75,333,158);
      const preview=await f.evaluate(()=>{window.lastProposal=drag.matches;return drag.matches.map(t=>[t.x,t.y,t.w,t.h,!!t.id])});
      await m.up();const picked=await read();
      assert.equal(picked.hits.length,2);assert.deepEqual(picked.hits,preview);
      assert(await f.evaluate(()=>Select.members().every((a,i)=>a===window.lastProposal[i])));
      await move(92,118,92,88);await page.keyboard.press('Escape');await m.up();
      const escaped=await read();assert.deepEqual(escaped,picked);
      const drag=async()=>{await move(92,118,92,88);await m.up();return read()};
      const changed=await drag();assert.notEqual(changed.snapshot,picked.snapshot);
      assert(changed.hits.length===2&&changed.hits.every(o=>o[4]));
      await f.evaluate(()=>step(false));
      const undo=await read();assert.equal(undo.snapshot,picked.snapshot);assert.deepEqual(undo.hits,picked.hits);
      await f.evaluate(()=>step(true));const redo=await read();assert.deepEqual(redo.hits,changed.hits);assert.equal(redo.snapshot,changed.snapshot);
      await f.evaluate(()=>step(false));assert.deepEqual((await read()).hits,picked.hits);
      const again=await drag();assert(again.hits.length===2);assert.equal(again.mark[1],0);
      await f.evaluate(()=>{Photo.install({lines:[]});step(false)});
      const expired=await read();assert.equal(expired.snapshot,picked.snapshot);assert.deepEqual(expired.hits,[]);
      assert.deepEqual(errors,[]);await page.close();
      console.log('PASS · '+s+'× · group preview, cancel, move, Undo, Redo, branch and stale recognition');
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
