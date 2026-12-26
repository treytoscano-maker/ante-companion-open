'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const example=pathToFileURL(path.resolve('dist/Try Field notes.html')).href;
async function sample({delta,scale}){
  const c=document.createElement('canvas'),width=629,height=574;
  c.width=width*scale;c.height=height*scale;
  await document.fonts.load('700 16px Hanken');
  const ctx=c.getContext('2d');ctx.scale(scale,scale);
  ctx.fillStyle='#191a1b';ctx.fillRect(0,0,width,height);
  ctx.fillStyle='#c6c7c6';ctx.font='14px Hanken';
  ctx.fillText('A quick look at the latest design tools',10,28);
  ctx.fillText('Choose a word or a line to edit it.',20,108);
  ctx.fillText('View font',37,295);ctx.fillText('View color',265,295);
  ctx.fillText('How it should',10,439);
  const b=await Capture.adopt({surface:c,metadata:{source:'manual',width,height,scale}},false,()=>true,true);
  InPlace.reopen();InPlace.layout(false);
  const rect=(x,y,w,h)=>[(x+.1)/width,(y+.1)/height,(w-.2)/width,(h-.2)/height];
  const word=(id,text,x,y,w,fill,weight=700)=>KD.object('text',text,x,y,w,26,{
    id,text,font:'Hanken',weight,fill,size:16,align:'left',fitType:true,
    typeLayout:{mode:'preserve',baseline:18/26},autoName:true,
    lift:{source:b.items[0].id,kind:'text',method:'suggested',unit:'word',
      x,y,w,h:26,fill:'#191a1b',repair:false}
  });
  b.items.push(word('left',"What's",6,56,63,'#77bb41'),
    word('right','good',72,56+delta,44,'#ffffff'),
    word('library','libraries',112,277,69,'#3d7f9d',400),
    word('news','news',353,277,47,'#3d7f9d',600),
    word('feel','feal.',61,465,41,'#9c9d9d',400));
  validate(doc);KD.validateCopy(snapshot());
  Photo.install({lines:[{rect:rect(6,52,110,34),guess:"What's good",
    words:[rect(6,56,63,26),rect(72,56+delta,44,26)],guesses:["What's",'good']}]});
  sync();paint();
}
function start(){
  const o=current().items.find(o=>o.id==='right');
  if(!TypeEditor.open(o))throw Error('Could not open right');
  const line=layoutType(document.createElement('canvas').getContext('2d'),o)[0];
  return {note:$('baselineNote').textContent,hidden:$('baselineChoice').hidden,
    baseline:o.y+line.baseline,factor:line.factor,rev:doc.revision,parts:Photo.candidates().map(a=>[a.x,a.y,a.w,a.h,!!a.line])};
}
async function after(){
  const b=current(),o=b.items.find(o=>o.id==='right');
  KD.validateCopy(snapshot());
  const {image,text}=await Review.packet();
  const ref=Review.imagesFor(b,[],widthOf(b),false).url;
  if(image!==ref)throw Error('Reviewed pixels differ');
  return {image,text,baseline:o.y+layoutType(document.createElement('canvas').getContext('2d'),o)[0].baseline,
    revision:doc.revision,choice:o.baselineChoice,history:timeline.state()};
}
function save(name,state){
  fs.writeFileSync('evidence/'+name+'.png',Buffer.from(state.image.split(',')[1],'base64'));
  fs.writeFileSync('evidence/'+name+'.txt',state.text);
}
async function mask(f,before,after,delta,scale){
  const info=await f.evaluate(async({a,b,delta,scale})=>{
    async function pixels(url){
      const img=new Image();img.src=url;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      if(c.width!==629*scale||c.height!==574*scale)throw Error('Size');
      return ctx.getImageData(0,0,c.width,c.height).data;
    }
    const [l,r]=await Promise.all([pixels(a),pixels(b)]);
    const w=629*scale;
    let outside=0,changed=0,oldY=0,newY=0,n=0,m=0;
    for(let i=0;i<l.length;i+=4){
      const x=i/4%w,y=Math.floor(i/4/w);
      const inside=x>=72*scale&&x<116*scale&&y>=(56+delta)*scale&&y<(82+delta)*scale;
      if(inside){
        if(l[i]>100){oldY+=y;n++}
        if(r[i]>100){newY+=y;m++}
      }
      if(l[i]===r[i]&&l[i+1]===r[i+1]&&l[i+2]===r[i+2]&&l[i+3]===r[i+3])continue;
      changed++;if(!inside)outside++;
    }
    return {changed,outside,travel:newY/m-oldY/n};
  },{a:before.image,b:after.image,delta,scale});
  assert.equal(info.outside,0);
  assert(info.changed>20);
  assert(Math.abs(info.travel+delta*scale)<.05,'Vertical movement '+JSON.stringify(info));
  return info;
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    for(const width of [1050,390]){
      const page=await browser.newPage({viewport:{width,height:820},offline:true,reducedMotion:'reduce',colorScheme:width===390?'dark':'light'});
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
      page.setDefaultTimeout(4500);await page.goto(example);
      const f=await(await page.locator('#editor').elementHandle()).contentFrame();
      await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
      const choose=id=>f.locator('[data-baseline='+id+']').click();
      const finish=()=>f.locator('#typeDone').click();
      const cancel=()=>f.locator('#typeCancel').click();
      const snap=name=>f.locator('body').screenshot({path:'evidence/baseline-'+name+'-'+width+'.png'});
      const proof=[];
      for(const scale of [1,2])for(const delta of [2,0,-3,-2,-1,1,3]){
        await f.evaluate(sample,{scale,delta});
        const before=await f.evaluate(after),status=await f.evaluate(start);
        assert.equal(status.hidden,!delta,JSON.stringify(status));
        assert.equal(status.baseline,74+delta);
        if(!delta){await cancel();proof.push({scale,delta,quiet:true});continue}
        const keepProof=scale===1&&delta===2;
        assert(status.note.includes(Math.abs(delta)+' px '+(delta>0?'low':'high')));
        if(keepProof){
          save('baseline-before',before);
          await snap('offer');await choose('align');await snap('aligned');
          await choose('undo');await cancel();
          assert.deepEqual(await f.evaluate(after),before);
          await f.evaluate(start);
        }
        const noOverflow=await f.evaluate(()=>$('typebar').scrollWidth<=$('typebar').clientWidth+1);
        assert(noOverflow,'typebar width');
        await choose('align');
        const preview=await f.evaluate(()=>({
          rev:doc.revision,
          shown:Review.imagesFor(TypeEditor.preview(current()),[],widthOf(current()),false).url,
          old:Review.imagesFor(current(),[],widthOf(current()),false).url
        }));
        assert.equal(before.revision,preview.rev);
        assert(preview.old===before.image);
        await finish();
        const aligned=await f.evaluate(after);
        assert.equal(aligned.baseline,74);
        assert.equal(aligned.revision,before.revision+1);
        assert(preview.shown===aligned.image,'preview must match approved image');
        assert.equal(aligned.choice.mode,'align');
        assert(aligned.text.includes('y = 74 px, level with “What\'s”'),aligned.text);
        assert(aligned.text.includes('3 px gap'));
        assert.equal(aligned.text.split('Keep the original typeface.').length,2);
        assert.equal(aligned.text.split('Replace the word').length,6);
        assert.equal(aligned.text.split('Preview text origin x = ').length,6);
        for(const target of ["What's",'good','libraries','news','feal.'])
          assert(aligned.text.includes('with “'+target+'” at ('));
        assert(aligned.text.length<1500&&!aligned.text.includes('Hanken'));
        const pixels=await mask(f,before,aligned,delta,scale);
        await f.evaluate(()=>step(false));
        const undone=await f.evaluate(after);
        assert(undone.image===before.image&&undone.text===before.text);
        await f.evaluate(()=>step(true));
        assert((await f.evaluate(after)).image===aligned.image);
        await f.evaluate(()=>step(false));await f.evaluate(start);
        await choose('keep');await finish();
        const kept=await f.evaluate(after);
        assert(kept.image===before.image);
        assert(kept.text.includes('y = '+(74+delta)+' px, '+Math.abs(delta)+' px '+(delta>0?'below ':'above ')+'“What\'s”'));
        assert(!kept.text.includes('level with'));
        assert((await f.evaluate(start)).hidden,'keep stays quiet on reopen');
        await cancel();
        if(keepProof){
          save('baseline-keep',kept);save('baseline-align',aligned);save('baseline-undo',undone);
          await f.evaluate(()=>step(false));await f.evaluate(start);await choose('align');
          await f.locator('#inlineType').fill('great');
          assert(await f.evaluate(()=>!inlineLayer.baselineChoice),'new wording invalidates previous decision');
          await cancel();
          await f.evaluate(start);await choose('align');
          await f.evaluate(()=>{current().items.find(o=>o.id==='left').hidden=true});
          await finish();
          assert(await f.evaluate(()=>!!inlineLayer&&!inlineLayer.baselineChoice));
          await cancel();
          const text=await f.evaluate(()=>Review.brief());
          assert(!text.includes('level with')&&!text.includes("What's"));
        }
        proof.push({scale,delta,baseline:aligned.baseline,kept:kept.baseline,...pixels});
      }
      fs.writeFileSync('evidence/baseline-'+width+'.json',JSON.stringify(proof,null,2));
      assert.deepEqual(errors,[]);
      console.log('PASS',width,'12 offers, 2 quiet controls, preview, align, undo, redo, keep, cancel, exact frame and no exterior changes');
      await page.close();
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(String(e).slice(0,1500),e.stack.split('\n').slice(-5).join('\n').slice(-400));process.exitCode=1});
