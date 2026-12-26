'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
async function sample([scale,mixed]){
  const w=508,h=310,c=document.createElement('canvas');c.width=w*scale;c.height=h*scale;
  const g=c.getContext('2d');g.scale(scale,scale);
  await document.fonts.load("600 14px Hanken");
  g.fillStyle='#f3e9cf';g.fillRect(0,0,w,h);
  const buttons=[54,215,366].map((x,i)=>{
    const gradient=g.createLinearGradient(x,0,x+108,0);
    gradient.addColorStop(0,'#431293');gradient.addColorStop(1,'#637aed');
    g.fillStyle=i===1&&mixed?gradient:i===1?'#fff':'#17372a';
    g.fillRect(x,124,108,38);
    g.font="600 14px Hanken";g.fillStyle=i===1&&!mixed?'#35201c':'#fff';
    g.textBaseline='middle';g.textAlign='center';g.fillText(['Accept','Decline','Untouched'][i],x+54,143);
    return {x,y:124,w:108,h:38,kind:'button',name:'Action',unit:'control'};
  });
  await Capture.adopt({surface:c,metadata:{source:'manual',width:w,height:h,scale}},false,()=>true,true);
  InPlace.reopen();InPlace.layout(false);Photo.install({lines:[]});setTool('select');snapping=false;
  window.gripCases=buttons;
}
const started=()=>({
  hits:Select.members().map(a=>[a.x,a.y,a.w,a.h,!!a.id,a.fixedLabel||null]),
  time:timeline.state(),doc:JSON.stringify(current()),stuck:!!drag,toast:$('toast').textContent
});
const checkArt=async()=>{
  for(const a of current().items.filter(a=>a.src))await picture(a.src).decode();
  const raster=b=>Review.imagesFor(b,[],widthOf(b),false).url;
  validate(doc);
  const image=raster(current()),other=raster(JSON.parse(JSON.stringify(current())));
  if(image!==other)throw Error('A saved frame changed the artwork');
  const im=new Image();im.src=image;await im.decode();
  const c=document.createElement('canvas'),ctx=c.getContext('2d');c.width=im.naturalWidth;c.height=im.naturalHeight;ctx.drawImage(im,0,0);
  const s=current().capture.scale;
  if(c.width!==508*s||c.height!==310*s)throw Error('unexpected export scale');
  const hash=async(bytes)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
  const center=(x,y)=>hash(ctx.getImageData(Math.round(x*s)-35*s,Math.round(y*s)-11*s,70*s,22*s).data);
  const full=await hash(ctx.getImageData(0,0,c.width,c.height).data);
  const guard=await hash(ctx.getImageData(350*s,0,158*s,c.height).data);
  const sections=await Promise.all((current().items.length>1?current().items.slice(1):gripCases).map(a=>center(a.x+a.w/2,a.y+a.h/2)));
  return {full,guard,sections};
};
async function trial(browser,s,n,mixed){
  const page=await browser.newPage({viewport:{width:1300,height:953},offline:true,reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Remote request')});
  page.setDefaultTimeout(5700);
  try{
    await page.goto(pathToFileURL(path.resolve('Try Precision.html')).href);
    const host=page.locator('#editor'),f=await(await host.elementHandle()).contentFrame();
    const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready'&&!Photo.waiting);
    await ready();await f.evaluate(sample,[s,mixed]);await ready();
    // Isolate rendering from recognition. The pointer, preview and release
    // below all use the editor's ordinary cutout and history path.
    await f.evaluate(n=>{Select.assign(gripCases.slice(0,n));art.focus()},n);
    const box=await host.boundingBox(),m=page.mouse;
    const [left,top,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
    const at=(x,y)=>[box.x+left+x*z,box.y+top+y*z];
    const start=async(u,t,dx,dy)=>{
      const [x,y]=await f.evaluate(([u,t])=>{
        const list=Select.members().map(a=>a.id?projected(a):{...a,r:0,px:.5,py:.5});
        const b=list.length===1?list[0]:bounds(list);
        const g=cutHandles(b,list.length>1).find(g=>g.u===u&&g.t===t);
        if(!g)throw Error('missing edge grip');
        if(list.length>1){
          if(u===.5)g.y+=(2*t-1)*4/cam.z;
          if(t===.5)g.x+=(2*u-1)*4/cam.z;
        }
        return [g.x,g.y];
      },[u,t]);
      await m.move(...at(x,y));await m.down();
      assert.equal(await f.evaluate(()=>drag?.mode),'resize');
      await m.move(...at(x+dx,y+dy),{steps:9});
    };
    const read=()=>f.evaluate(started),view=()=>f.evaluate(checkArt);
    const initial=await read(),before=await view();
    await start(.5,0,0,-14);await page.keyboard.press('Escape');await m.up();
    const cancelled=await read();assert(initial.doc===cancelled.doc);assert.deepEqual(initial.hits,cancelled.hits);
    await start(.5,0,0,-14);await m.up();
    const changed=await read(),approved=await view();
    assert(!changed.stuck);
    if(mixed){
      assert(initial.doc===changed.doc,'uncertain group must stay intact');
      assert.equal(approved.full,before.full);assert.deepEqual(changed.hits,initial.hits);
      assert.deepEqual(changed.time,initial.time);assert.match(changed.toast,/separate|label|preview/i);
    }else{
      assert.equal(changed.hits.length,n);
      for(const a of changed.hits){
        assert(Math.abs(a[2]-108)<.02&&Math.abs(a[3]-52)<.02&&a[5]===s,JSON.stringify(a));
      }
      const compare=v=>{assert.equal(v.guard,before.guard);assert.deepEqual(v.sections,before.sections.slice(0,n))};
      compare(approved);
      const step=async next=>{await f.evaluate(next=>step(next),next);return read()};
      const undo=await step(false);assert(undo.doc===initial.doc);assert.deepEqual(undo.hits,initial.hits);
      assert.deepEqual(await view(),before);const redo=await step(true);assert.deepEqual(redo.hits,changed.hits);
      assert.deepEqual(await view(),approved);
      const guarded=await f.evaluate(async n=>{
        const freeze=Review.prepare();
        if(n===1)Picker.act('larger');else Select.scaleGroup(1.1);
        let stale=false;
        try{await freeze.render()}catch(error){stale=/changed/.test(error.message)}
        const layers=current().items.slice(1);
        const result={stale,scale:layers.map(o=>o.labelZoom),flags:layers.map(o=>o.fixedLabel),
          text:(await Review.packet()).text};
        step(false);
        const a=current().items[1],prior=a.w;
        try{a.w=4;await Review.packet()}catch(error){result.clipped=/label/i.test(error.message)}
        finally{a.w=prior}
        const old=a.design;
        try{
          a.design={mode:'pill',base:'#17372a',ink:'#bce1e2',tone:'#17372a'};
          const packet=await Review.packet();result.recolor=!!packet.image&&packet.text.includes('#bce1e2');
        }finally{if(old)a.design=old;else delete a.design}
        return result;
      },n);
      assert(guarded.stale&&guarded.clipped&&guarded.recolor,JSON.stringify(guarded));
      assert(guarded.flags.every(k=>k===s));
      assert(guarded.scale.every(k=>Math.abs(k-1.1)<1e-6));
      assert.match(guarded.text,/110%/);assert.deepEqual(await view(),approved);
      if(n===1){
        await start(1,.5,24,0);await m.up();const wideImage=await view();compare(wideImage);
        const wider=await read();assert(Math.abs(wider.hits[0][2]-132)<.02);
        await start(.5,0,0,46);await m.up();
        const min=await read();assert(min.hits[0][3]>14&&min.hits[0][3]<52);
        assert(Math.abs(min.hits[0][3]+min.hits[0][1]-162)<.02);
        await step(false);assert.deepEqual(await view(),wideImage);
      }
    }
    assert.deepEqual(errors,[]);console.log('PASS',s+'x',n,'layers',mixed?'uncertain group protected':'fixed label, guard, Escape, Undo and Redo');
  }finally{await page.close()}
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    for(const s of [1,2])for(const [n,uncertain] of [[1,false],[2,false],[2,true]]){
      try{await trial(browser,s,n,uncertain)}catch(e){console.error(s,n,uncertain,e.stack.slice(0,450));process.exitCode=1}
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack.slice(0,400));process.exitCode=1});
