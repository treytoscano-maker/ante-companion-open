const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const check=(ok,name)=>{assert(ok,name);console.log('PASS',name)};
(async()=>{
const b=await chromium.launch({args:['--disable-background-networking']});
try{
 for(const width of [1410,900,390]){
  const p=await b.newPage({viewport:{width,height:width===390?740:920},colorScheme:width===900?'light':'dark',offline:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(5500);
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.log('ERR',e.message.slice(0,150))});
  p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,180))});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
  await p.goto(pathToFileURL(path.resolve('Try Precision.html')).href);
  const e=await (await p.$('#editor')).contentFrame(),t=await (await p.$('#tools')).contentFrame();
  const snap=name=>p.screenshot({path:'evidence/inplace-'+width+'-'+name+'.png'});
  const select=id=>t.locator('[data-id='+id+']').click();
  const rect=()=>p.locator('#editor').boundingBox();
  await e.waitForFunction(()=>window.InPlace?.active()&&Picker.status().status==='ready'&&art.clientWidth>10);
  await snap('start');
  const before=await rect();
  check(JSON.stringify(before)===JSON.stringify(await p.locator('#original').boundingBox()),'Overlay lands on exact example bounds '+width);
  check(await t.evaluate(()=>document.body.scrollWidth===innerWidth&&[...document.querySelectorAll('button')].every(n=>n.getBoundingClientRect().right<=innerWidth+0.1)),'Toolbar fits '+width);
  check(await e.evaluate(()=>art.clientWidth===innerWidth&&art.clientHeight===innerHeight&&$('bar').offsetHeight===0&&tool==='select'),'No desktop chrome or hidden margin '+width);
  await p.mouse.move(before.x+before.width*.18,before.y+before.height*345/620);
  await p.mouse.down();await p.mouse.move(before.x+before.width*.18,before.y+before.height*410/620,{steps:8});await p.mouse.up();
  await e.waitForFunction(()=>current().items.some(a=>(a.lift?.inkMask||a.lift?.matte==='letters')&&picture(a.src).naturalWidth));
  check(await e.evaluate(()=>{
    const [source,word]=current().items;
    if(current().items.length!==2||!word||word.lift.repair||word.lift.source!==source.id||
       Math.abs(word.x-word.lift.x)>1||Math.abs(word.y-word.lift.y-65)>1)return false;
    const img=picture(word.src),c=document.createElement('canvas');
    c.width=img.naturalWidth;c.height=img.naturalHeight;
    const g=c.getContext('2d');g.drawImage(img,0,0);
    const p=g.getImageData(0,0,c.width,c.height).data;
    let space=0,ink=0;
    for(let j=3;j<p.length;j+=4){
      if(p[j]===0)space++;
      if(p[j]>=200&&Math.min(p[j-1],p[j-2],p[j-3])>=220)ink++;
    }
    return space>c.width*c.height*.5&&ink>60;
  }),'Drag lifts white letters, leaves transparent gaps and travels 65 points '+width);
  await snap('move');
  check(JSON.stringify(before)===JSON.stringify(await rect()),'Direct V drag preserves crop '+width);
  await select('undo');await e.waitForFunction(()=>current().items.length===1);
  await select('comment');
  await p.mouse.click(before.x+before.width*.5,before.y+before.height*.48);
  await e.locator('#commentBody').fill('Keep the title anchored');
  await snap('note');
  await select('hide');
  check(await p.locator('#editor').isHidden()&&await p.locator('#new').isVisible(),'Hide and show original '+width);
  await p.click('#new');check(await e.locator('#commentBody').inputValue()==='Keep the title anchored','Retains note '+width);
  await e.click('#addComment');
  await p.click('#review');await e.waitForFunction(()=>$('replyText')?.value.includes('Keep the title anchored'));
  await snap('review');
  await e.click('#cancelReview');
  await select('expand');await e.waitForFunction(()=>!InPlace.active());
  await select('expand');await e.waitForFunction(()=>InPlace.active());
  check(JSON.stringify(before)===JSON.stringify(await rect()),'Same location after expansion '+width);
  check(!errors.length,'No page errors or HTTP requests '+width);
  await p.close();
 }
}finally{await b.close()}
})().catch(e=>{console.error(e.stack.slice(0,680));process.exitCode=1});
