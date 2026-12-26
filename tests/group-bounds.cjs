'use strict';
// Exercise real pointer capture, side and corner handles, and interruption.
// The middle card is not a member, even though it is inside the group's box.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const demo=pathToFileURL(path.resolve('Try Precision.html')).href;
async function fixture(scale){
  const width=408,height=248,c=document.createElement('canvas');
  c.width=width*scale;c.height=height*scale;
  const ctx=c.getContext('2d');ctx.fillStyle='#fbf8f1';ctx.fillRect(0,0,c.width,c.height);
  const b=await Capture.adopt({surface:c,metadata:{source:'manual',width,height,scale}},false,()=>true,true);
  InPlace.reopen();InPlace.layout(false);Photo.install({lines:[]});
  for(const [name,x,y,fill] of [['One',24,30,'#422518'],['Two',161,99,'#895a24'],['Three',296,174,'#1f4c55']]){
    b.items.push(object('rect',name,x,y,88,46,{fill,radius:13}));
  }
  validate(doc);snapping=false;
  const z=1.4;cam={x:art.clientWidth/2-(b.left+width/2)*z,y:art.clientHeight/2-(b.top+height/2)*z,z,fit:null};
  setTool('select');Select.assign([b.items[1],b.items[3]]);art.focus();paint();
}
const measure=()=>{
  const b=current(),pair=[b.items[1],b.items[3]];
  const {x,y,w,h}=bounds(pair.map(projected));
  return {x,y,w,h,items:pair.map(o=>[o.x,o.y,o.w,o.h]),other:JSON.stringify(b.items[2]),
    movement:drag?.mode,interrupted:!!drag?.blocked,notice:drag?.boundary,history:timeline.state(),
    busy:InPlace.busy(),count:Select.members().length,revision:doc.revision};
};
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1520,height:1150},offline:true,reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
    page.setDefaultTimeout(8000);await page.goto(demo);
    const host=page.locator('#editor'),f=await(await host.elementHandle()).contentFrame();
    await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
    const mouse=page.mouse,key=page.keyboard;
    const offset=await host.boundingBox();
    for(const scale of [1,2]){
      await f.evaluate(fixture,scale);
      const [ox,oy,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
      const at=(x,y)=>[offset.x+ox+x*z,offset.y+oy+y*z];
      const base=await f.evaluate(measure);
      const start=async(x,y,u,v,mode)=>{
        await mouse.move(...at(x,y));await mouse.down();
        await mouse.move(...at(u,v),{steps:4});
        const d=await f.evaluate(measure);
        assert.equal(d.movement,mode);assert(!d.interrupted);
        assert.equal(d.other,base.other);assert.equal(d.count,mode==='marquee'?0:2);
        return d;
      };
      const close=(x,y)=>assert(Math.abs(x-y)<.01,JSON.stringify([x,y]));
      const stable=async()=>{
        const d=await f.evaluate(measure);
        assert.deepEqual(d.items,base.items);assert.equal(d.other,base.other);
        assert(!d.busy);assert.equal(d.count,2);assert.equal(d.history[0],0);
      };
      const undo=async()=>{
        await mouse.up();
        const d=await f.evaluate(measure);
        assert(!d.busy);assert.equal(d.history[0],1);
        await f.evaluate(()=>{step(false);Select.assign([current().items[1],current().items[3]]);art.focus()});
        await stable();
      };
      for(const l of [false,true])for(const t of [false,true]){
        const a=await start(l?24:384,t?30:220,l?-61:469,t?-25:275,'resize');
        assert(a.x>=-.001&&a.y>=-.001&&a.x+a.w<=408.001&&a.y+a.h<=248.001,'capture overflow '+JSON.stringify([a.x,a.y,a.w,a.h]));
        assert(a.w>360&&a.h>190);
        close(a.w/360,a.h/190);close(l?a.x+a.w:a.x,l?384:24);close(t?a.y+a.h:a.y,t?220:30);
        assert(a.notice?.includes('px'));
        if(!l&&!t)await host.screenshot({path:'evidence/group-limits-'+scale+'.png'});
        await undo();
      }
      const side=await start(384+4/z,125,470,125,'resize');
      close(side.w,384);close(side.h,190);await undo();
      await key.down('Alt');
      try{
        const center=await start(384,220,467,271,'resize');
        close(center.x+center.w/2,204);close(center.y+center.h/2,125);close(center.w,408);
        await undo();
      }finally{await key.up('Alt')}
      const reverse=await start(384,220,8,12,'resize');
      assert(reverse.items.every(a=>a[2]>=.999&&a[3]>=.999),'tiny member');
      await key.press('Escape');await mouse.up();await stable();
      const edge=await start(65,52,-45,42,'move');
      close(edge.x,0);close(edge.y,20);assert(edge.notice?.includes('−24'));
      await key.press('Escape');await mouse.up();await stable();
      for(const event of ['lostpointercapture','pointercancel','blur','Escape']){
        await f.evaluate(()=>{Select.assign([]);setTool('group')});
        await start(2,2,372,200,'marquee');
        await mouse.wheel(0,-80);
        assert.equal(await f.evaluate(()=>cam.z),z);
        if(event==='Escape')await key.press('Escape');
        else await f.evaluate(name=>{
          if(name==='blur')window.dispatchEvent(new Event(name));
          else art.dispatchEvent(new PointerEvent(name,{isPrimary:true,pointerId:drag.pointerId,buttons:1}));
        },event);
        await mouse.up();
        assert(await f.evaluate(()=>!drag&&!InPlace.busy()&&tool==='select'&&!Select.members().length));
        await f.evaluate(()=>Select.assign([current().items[1],current().items[3]]));
        await start(60,45,69,52,'move');await key.press('Escape');await mouse.up();await stable();
      }
      console.log('PASS',scale,'corners, pivot, side, reversal, edge movement, cancel and four next-gesture recoveries');
    }
    for(const [width,height,scale] of [[324,614,1],[324,614,2],[820,270,2]]){
      await f.evaluate(async([width,height,scale])=>{
        const c=document.createElement('canvas');c.width=width*scale;c.height=height*scale;
        const ctx=c.getContext('2d');ctx.fillStyle=scale===1?'#122637':'#eeeae0';ctx.fillRect(0,0,c.width,c.height);
        ctx.fillStyle='#a65023';ctx.fillRect(c.width*.15-9,c.height*.19-9,18,18);
        await Capture.adopt({surface:c,metadata:{source:'manual',width,height,scale}},false,()=>true,true);
        InPlace.reopen();InPlace.layout(false);Photo.install({lines:[]});setTool('select');paint();
      },[width,height,scale]);
      await f.waitForFunction(()=>InPlace.active()&&Picker.status().status!=='searching'&&Lens.factor===1);
      const camera=()=>f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z,doc.revision]);
      const fit=await camera(),x=width*.15,y=height*.19;
      const hostRect=await host.boundingBox();
      const pixel=([ox,oy,z])=>[hostRect.x+ox+x*z,hostRect.y+oy+y*z];
      const [a,b]=pixel(fit);
      await mouse.move(a,b);await mouse.wheel(0,-75);
      await f.waitForFunction(()=>Lens.factor>1);
      const closer=await camera(),[u,v]=pixel(closer),delta=Math.hypot(u-a,v-b);
      assert(delta<=1,'wheel anchor drifted '+delta+' px');
      assert.equal(closer[3],fit[3]);
      await mouse.wheel(0,94);await f.waitForFunction(()=>Lens.factor===1);
      assert.deepEqual(await camera(),fit);
      console.log('PASS pointer on',width,height,scale,'drift',delta.toFixed(3),'and exact fit');
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
