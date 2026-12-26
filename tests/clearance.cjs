'use strict';
// A known frame and independently rasterized reference for the bottom stroke.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const path=require('node:path'),{pathToFileURL}=require('node:url'),fs=require('node:fs');
const demo=pathToFileURL(path.resolve('dist/Try Field notes.html')).href;
async function specimen({scale,guard}){
  const width=487,height=304,c=document.createElement('canvas');
  c.width=width*scale;c.height=height*scale;
  const g=c.getContext('2d');g.scale(scale,scale);
  await document.fonts.load('900 29px Hanken');
  g.fillStyle='#141315';g.fillRect(0,0,width,height);
  g.fillStyle='#f6f3ef';g.font='900 29px Hanken';
  g.fillText('more',100,137);
  if(guard==='rule'){g.fillStyle='#151315';g.fillRect(94,143,86,1/scale)}
  if(guard==='corner'){g.fillStyle='#3b3030';g.fillRect(171,142,1/scale,1/scale)}
  if(guard==='line')g.fillText('field',102,164);
  const b=await Capture.adopt({surface:c,metadata:{source:'manual',width,height,scale}},false,()=>true,true);
  InPlace.reopen();InPlace.layout(false);
  const o=KD.object('text','more',96,114,76,28,{
    id:'lineone',text:'more',font:'Hanken',weight:900,fill:'#f6f3ef',size:29,align:'left',fitType:true,
    tracking:0,leading:28/29,typeLayout:{mode:'preserve',baseline:23/28,inset:4/28},autoName:true,
    lift:{source:b.items[0].id,kind:'text',method:'suggested',unit:'word',x:96,y:114,w:76,h:28,fill:'#141315',repair:false}
  });
  b.items.push(o);
  if(guard==='shape')b.items.push(KD.object('rect','Rule',113,143,66,2,{lock:true,r:1,fill:'#847460'}));
  const rect=(x,y,w,h)=>[(x+.1)/width,(y+.1)/height,(w-.2)/width,(h-.2)/height];
  const lines=[{rect:rect(96,114,76,28),guess:'more',words:[rect(96,114,76,28)],guesses:['more']}];
  if(guard==='words')lines.push({rect:rect(103,143,86,22),guess:'details',words:[rect(103,143,86,22)],guesses:['details']});
  Photo.install({lines});sync();paint();validate(doc);
}
function start(){
  if(!TypeEditor.open(current().items[1]))throw Error('Could not edit type');
}
function state(){
  const b=TypeEditor.preview(current()),o=b.items[1];
  const l=layoutType(document.createElement('canvas').getContext('2d'),o)[0];
  return {x:o.x,y:o.y,w:o.w,h:o.h,base:o.y+l.baseline,factor:l.factor,paper:[o.lift.x,o.lift.y,o.lift.w,o.lift.h],
    inset:o.h*o.typeLayout.inset,font:o.font,weight:o.weight,size:o.size,text:o.text,
    pixels:Review.imagesFor(b,[],widthOf(b),false).url};
}
async function inspect(before){
  const b=current(),o=b.items[1],k=b.capture.scale;
  const after=await Review.packet();KD.validateCopy(snapshot());
  const decode=async src=>{
    const img=new Image();img.src=src;await img.decode();const c=document.createElement('canvas');
    c.width=img.width;c.height=img.height;const g=c.getContext('2d');g.drawImage(img,0,0);
    return {w:img.width,data:g.getImageData(0,0,img.width,img.height).data};
  };
  const {w,data}=await decode(after.image),old=(await decode(before)).data;
  const c=document.createElement('canvas');c.width=w;c.height=304*k;
  const g=c.getContext('2d');g.scale(k,k);
  g.fillStyle='#141315';g.fillRect(0,0,487,304);
  g.fillStyle='#f6f3ef';g.font='900 29px Hanken';
  g.fillText('go',100+g.measureText('go').actualBoundingBoxLeft,137);
  const ref=g.getImageData(0,0,w,c.height).data;
  let off=0,miss=0,changed=0,lower=0;
  for(let j=0;j<data.length;j+=4){
    const x=j/4%w,y=Math.floor(j/4/w);
    const original=[0,1,2,3].every(i=>data[j+i]===old[j+i]);
    if(!original){changed++;if(y<114*k||y>=(114+o.h)*k||x<96*k||x>=172*k)off++}
    if(y>=114*k&&y<150*k&&x>=96*k&&x<172*k){
      if([0,1,2,3].some(i=>data[j+i]!==ref[j+i]))miss++;
      if(y>=142*k&&data[j]>20)lower++;
    }
  }
  return {off,miss,lower,changed,pixels:after.image,text:after.text};
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    for(const width of [390,1050]){
      const errors=[],rows=[];
      const page=await browser.newPage({viewport:{width,height:816},offline:true,reducedMotion:'reduce'});
      page.setDefaultTimeout(4500);
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
      await page.goto(demo);
      const f=await (await page.locator('#editor').elementHandle()).contentFrame();
      await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
      const field=f.locator('#inlineType'),apply=()=>f.locator('#typeDone').click(),cancel=()=>f.locator('#typeCancel').click();
      for(const scale of [1,2]){
        for(const guard of ['rule','line','shape','corner','words','']){
          await f.evaluate(specimen,{scale,guard});
          await f.waitForFunction(()=>Picker.status().status==='ready');
          const original=await f.evaluate(state);
          await f.evaluate(start);
          await field.fill('go');
          const {pixels,...v}=await f.evaluate(state);
          assert.deepEqual(v.paper,[96,114,76,28]);
          assert.deepEqual([v.x,v.y,v.w,v.size,v.weight,v.factor],[96,114,76,29,900,1]);
          assert(Math.abs(v.inset-4)<.001);
          rows.push({scale,guard,v});
          if(guard){
            assert.equal(v.h,28,guard+' was crossed');assert(v.base<136);
            await cancel();assert((await f.evaluate(state)).pixels===original.pixels);continue;
          }
          assert(v.h>28&&v.h<=31&&Math.abs(v.base-137)<.001,JSON.stringify(v));
          await field.fill('to');assert.equal((await f.evaluate(state)).h,28);
          await field.fill('go');assert((await f.evaluate(state)).pixels===pixels);
          await apply();
          const result=await f.evaluate(inspect,original.pixels);
          const {pixels:packet,...summary}=result;
          assert(packet===pixels);
          assert(summary.text.includes('baseline at y = 137 px'));
          assert(summary.changed>0&&summary.off===0&&summary.miss===0&&summary.lower>0,JSON.stringify(summary));
          rows[rows.length-1].summary=summary;
          await f.evaluate(()=>step(false));assert((await f.evaluate(state)).pixels===original.pixels);
          await f.evaluate(()=>step(true));assert((await f.evaluate(state)).pixels===pixels);
          await f.evaluate(start);await cancel();assert((await f.evaluate(state)).pixels===pixels);
          await f.evaluate(()=>step(false));await f.evaluate(start);await field.fill('go');
          const changing=await f.evaluate(()=>[inlineLayer.h,inlineLayer.text,current().items[1].text]);
          await f.evaluate(scale=>{
            current().items.push(KD.object('rect','Late',100,143,30,1,{lock:true}));validate(doc);
            if(scale===1)$('inlineType').dispatchEvent(new Event('selectionchange'));
          },scale);
          await apply();
          const hold=await f.evaluate(()=>[inlineLayer?.h,inlineLayer?.text,current().items[1].text,$('typeStatus').textContent]);
          console.log({scale,changing,hold});
          assert.deepEqual(changing,[v.h,'go','more']);
          assert.deepEqual(hold.slice(0,3),[28,'go','more']);
          await cancel();
        }
      }
      assert.deepEqual(errors,[]);
      // Verify OCR word replacement strictly preserves a 1 px hairline divider right below descenders (1x & 2x, dark & light)
      for(const scale of [1,2])for(const dark of [true,false]){
        const beforeRule=await f.evaluate(async({scale,dark})=>{
          const width=487,height=304,c=document.createElement('canvas');
          c.width=width*scale;c.height=height*scale;
          const g=c.getContext('2d');g.scale(scale,scale);
          await document.fonts.load('900 29px Hanken');
          const bg=dark?'#141315':'#ffffff',fg=dark?'#f6f3ef':'#141315',rule=dark?'#444248':'#c8c6cc';
          g.fillStyle=bg;g.fillRect(0,0,width,height);
          g.fillStyle=fg;g.font='900 29px Hanken';g.fillText('more',100,137);
          const ruleY=137+Math.ceil(29*0.15); // 142
          g.fillStyle=rule;g.fillRect(40,ruleY,360,1);
          await Capture.adopt({surface:c,metadata:{source:'manual',width,height,scale}},false,()=>true,true);
          InPlace.reopen();InPlace.layout(false);
          const rect=(x,y,w,h)=>[(x+.1)/width,(y+.1)/height,(w-.2)/width,(h-.2)/height];
          Photo.install({lines:[{rect:rect(98,114,72,27),guess:'more',words:[rect(98,114,72,27)],guesses:['more']}]});
          sync();paint();
          return {ruleY,before:Review.imagesFor(current(),[],widthOf(current()),false).url};
        },{scale,dark});
        await f.waitForFunction(()=>Picker.status().status==='ready');
        const opened=await f.evaluate(()=>TypeEditor.flat(Photo.at({x:130,y:128}),{x:130,y:128},'word'));
        assert(opened,'OCR word opened for inline replacement');
        await field.fill('go');
        await apply();
        const ruleDiff=await f.evaluate(async({scale,ruleY,before})=>{
          const after=Review.imagesFor(current(),[],widthOf(current()),false).url;
          const dec=async src=>{
            const i=new Image();i.src=src;await i.decode();
            const c=document.createElement('canvas');c.width=i.width;c.height=i.height;
            const g=c.getContext('2d');g.drawImage(i,0,0);
            return {w:i.width,d:g.getImageData(0,0,i.width,i.height).data};
          };
          const a=await dec(before),b=await dec(after);
          let ruleChanged=0,wordChanged=0;
          for(let y=110*scale;y<142*scale;y++)for(let x=90*scale;x<180*scale;x++){
            const j=4*(y*a.w+x);
            if(a.d[j]!==b.d[j]||a.d[j+1]!==b.d[j+1]||a.d[j+2]!==b.d[j+2])wordChanged++;
          }
          for(let y=ruleY*scale;y<(ruleY+1)*scale;y++)for(let x=40*scale;x<400*scale;x++){
            const j=4*(y*a.w+x);
            if(a.d[j]!==b.d[j]||a.d[j+1]!==b.d[j+1]||a.d[j+2]!==b.d[j+2])ruleChanged++;
          }
          step(false);
          const undone=Review.imagesFor(current(),[],widthOf(current()),false).url===before;
          return {ruleChanged,wordChanged,undone};
        },{scale,...beforeRule});
        assert(ruleDiff.wordChanged>40,`word replacement actually rendered at ${scale}x dark=${dark}: ${JSON.stringify(ruleDiff)}`);
        assert.equal(ruleDiff.ruleChanged,0,`1px hairline rule touched at ${scale}x dark=${dark}: ${JSON.stringify(ruleDiff)}`);
        assert.equal(ruleDiff.undone,true,`undo restored pixels at ${scale}x dark=${dark}`);
      }
      fs.writeFileSync('evidence/clearance-'+width+'.json',JSON.stringify(rows,null,2));
      console.log('PASS',width,'natural descender, two densities, free pixels, obstruction, stale check, undo and reopen');
      await page.close();
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
