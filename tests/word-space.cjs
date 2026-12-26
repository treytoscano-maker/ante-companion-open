'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const demo=pathToFileURL(path.resolve('dist/Try Field notes.html')).href;
async function sample({scale,delta=2,variant=''}){
  const c=document.createElement('canvas'),width=520,height=420;
  c.width=width*scale;c.height=height*scale;
  await document.fonts.load('700 16px Hanken');
  const g=c.getContext('2d');g.scale(scale,scale);g.fillStyle='#191a1b';g.fillRect(0,0,width,height);
  if(variant==='rule'){g.fillStyle='#202120';g.fillRect(70,52,1,34)}
  const b=await Capture.adopt({surface:c,metadata:{source:'manual',width,height,scale}},false,()=>true,true);
  InPlace.reopen();InPlace.layout(false);
  const word=(id,text,x,y,w,fill)=>KD.object('text',text,x,y,w,26,{
    id,text,font:'Hanken',weight:700,fill,size:16,align:'left',fitType:true,
    typeLayout:{mode:'preserve',baseline:18/26},autoName:true,
    lift:{source:b.items[0].id,kind:'text',method:'suggested',unit:'word',x,y,w,h:26,fill:'#191a1b',repair:false}
  });
  const left=word('prefix',"What's",6,56,63,'#77bb41'),right=word('tail','good',72,56+delta,44,'#ffffff');
  b.items.push(left,right);
  if(variant==='different')left.font='Georgia';
  if(variant==='missing')left.font='Missing font for a gap test';
  if(variant==='script')left.text='Hallo…';
  if(variant==='lock')left.lock=true;
  if(variant==='tracked')right.tracking=.2;
  if(variant==='blocker')b.items.push(KD.object('rect','Divider',68,60,1,16,{fill:'#919191',lock:true}));
  const rect=(x,y,w,h)=>[(x+.1)/width,(y+.1)/height,(w-.2)/width,(h-.2)/height];
  Photo.install({lines:[{rect:rect(6,52,110,34),guess:"What's good",
    words:[rect(6,56,63,26),rect(72,56+delta,44,26)],guesses:["What's",'good']}]});
  sync();paint();
}
function open(){
  if(!TypeEditor.open(current().items.find(o=>o.id==='tail')))throw Error('Editing unavailable');
}
function state(){
  const b=TypeEditor.preview(current()),left=b.items[1],right=b.items[2];
  const line=layoutType(document.createElement('canvas').getContext('2d'),right)[0];
  return {x:right.x,y:right.y+line.baseline,left:left.x,visible:LetterSpace.measure(left,right,b.capture.scale)?.visible,
    offered:!$('wordSpace').hidden,applied:!!right.wordSpacing,vertical:!$('baselineChoice').hidden,
    fit:$('typebar').scrollWidth<=$('typebar').clientWidth+1,rev:doc.revision};
}
async function proof(){
  const b=current(),p=await Review.packet();validate(doc);KD.validateCopy(snapshot());
  if(p.image!==Review.imagesFor(JSON.parse(JSON.stringify(b)),[],widthOf(b),false).url)throw Error('Mismatch on import');
  return {image:p.image,text:p.text,rev:doc.revision};
}
async function pixelGap({old,approved,scale,x}){
  const read=async src=>{
    const img=new Image();img.src=src;await img.decode();
    const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
    const g=c.getContext('2d');g.drawImage(img,0,0);
    return {w:c.width,d:g.getImageData(0,0,c.width,c.height).data};
  };
  const {w,d}=await read(approved),prev=(await read(old)).d;
  let right=w,left=-1,off=0,changed=0;
  for(let i=0;i<d.length;i+=4){
    const u=i/4%w,v=Math.floor(i/4/w);
    if(d[i+1]-26>=5){
      if(u<x*scale)left=Math.max(left,u);else right=Math.min(right,u);
    }
    for(let k=0;k<4;k++)if(d[i+k]!==prev[i+k]){
      changed++;
      if(u<x*scale||u>=116*scale||v<52*scale||v>=88*scale)off++;
      break;
    }
  }
  return {gap:(right-left-1)/scale,off,changed};
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    for(const width of [1050,390]){
      const page=await browser.newPage({viewport:{width,height:820},offline:true,reducedMotion:'reduce'});
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
      page.setDefaultTimeout(4500);await page.goto(demo);
      const f=await (await page.locator('#editor').elementHandle()).contentFrame();
      await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
      const use=()=>f.locator('#useWordSpace').click();
      const choose=m=>f.locator('[data-baseline='+m+']').click();
      const finish=()=>f.locator('#typeDone').click(),cancel=()=>f.locator('#typeCancel').click();
      const rows=[];
      for(const scale of [1,2]){
        for(const variant of ['rule','different','missing','script','lock','tracked','blocker','offset']){
          await f.evaluate(sample,{scale,variant,delta:variant==='offset'?6:2});
          await f.evaluate(open);
          const q=await f.evaluate(state);assert(!q.offered&&!q.applied&&q.x===72,variant);
          await cancel();
        }
        for(const [delta,decision,first]of [[2,'align',true],[-2,'align',false],[2,'keep',true],[0,null,true]]){
          await f.evaluate(sample,{scale,delta});
          const original=await f.evaluate(proof);
          await f.evaluate(open);
          const a=await f.evaluate(state);
          assert(a.offered&&a.fit&&a.visible>=15&&!a.applied&&a.y===74+delta&&a.x===72,JSON.stringify(a));
          assert.equal(a.vertical,!!delta);
          await use();assert.equal((await f.evaluate(state)).y,a.y);
          await use();assert.deepEqual(await f.evaluate(state),a);
          if(first)await use();
          if(decision)await choose(decision);
          if(!first)await use();
          const b=await f.evaluate(state),preview=await f.evaluate(()=>Review.imagesFor(TypeEditor.preview(current()),[],widthOf(current()),false).url);
          assert(b.fit&&b.applied&&b.x<72&&b.x>=57&&b.visible>=2&&b.visible<=7&&b.left===6,b.x+' '+b.visible);
          assert.equal(b.y,decision==='align'?74:a.y);assert.equal(b.rev,original.rev);
          await finish();
          const approved=await f.evaluate(proof);
          assert.equal(approved.rev,original.rev+1);assert(approved.image===preview);
          assert(approved.text.includes(b.visible+' px between the visible letters'));
          assert(!approved.text.includes('gap between text frames'));
          if(decision)assert(approved.text.includes('approved baseline at y = '+b.y+' px'));
          const png=await f.evaluate(pixelGap,{old:original.image,approved:approved.image,scale,x:b.x});
          assert.equal(png.off,0);assert(png.changed>20);assert.equal(png.gap,b.visible);
          await f.evaluate(()=>step(false));assert((await f.evaluate(proof)).image===original.image);
          await f.evaluate(()=>step(true));assert((await f.evaluate(proof)).image===approved.image);
          await f.evaluate(open);assert(!(await f.evaluate(state)).offered);await cancel();
          assert((await f.evaluate(proof)).image===approved.image);
          rows.push({scale,delta,decision,first,a,b,png});
        }
        await f.evaluate(sample,{scale});await f.evaluate(open);await use();
        await f.locator('#inlineType').fill('fair');
        const typed=await f.evaluate(state);assert(!typed.applied&&typed.x===72);await cancel();
        await f.evaluate(open);await use();await f.evaluate(scale=>{
          current().items[1].hidden=true;
          if(scale===2)$('inlineType').dispatchEvent(new Event('selectionchange'));
        },scale);await finish();
        assert(await f.evaluate(()=>!!inlineLayer&&!inlineLayer.wordSpacing&&inlineLayer.x===72));
        await cancel();assert(!(await f.evaluate(()=>Review.brief())).includes('between the visible letters'));
      }
      assert.deepEqual(errors,[]);
      fs.writeFileSync('evidence/spacing-'+width+'.json',JSON.stringify(rows,null,2));
      console.log('PASS',width,'8 independent word spacing choices, 16 refusals, both orders, exact pixels, reopen and stale peer');
      await page.close();
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
