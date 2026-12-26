'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),{pathToFileURL}=require('node:url'),path=require('node:path');
async function sample({day,soft}){
  const c=document.createElement('canvas');c.width=780;c.height=354;
  const g=c.getContext('2d',{willReadFrequently:true}),lines=[];
  const color=day?'#fafafa':'#161922',text=day?'#222633':'#f1edfa';
  const rail=soft?(day?'#d7d9df':'#393945'):text;
  // Draw the same three outlines. Compositing pre-painted corner pixels
  // and drawing the path anew are different only on the other background.
  const draw=(dx,solid)=>{
    g.fillStyle=color;g.fillRect(0,0,c.width,c.height);
    g.fillStyle=day?'#6532ae':'#988bff';g.fillRect(410,0,370,c.height);
    for(const [i,label] of ['Join now','Make a copy','View settings'].entries()){
      const l=50+dx,t=72+60*i;
      g.beginPath();g.roundRect(l+.5,t+.5,225,39,0);g.lineWidth=1;g.strokeStyle=rail;g.stroke();
      if(solid)for(const u of [0,225])for(const v of [0,39])
        g.putImageData(solid,dx,0,50+u,t+v,1,1);
      g.font='600 15px Arial';g.textBaseline='middle';g.textAlign='center';g.fillStyle=text;g.fillText(label,l+113,t+20);
      if(!dx){
        const w=g.measureText(label).width,rect=[(l+113-w/2)/780,(t+12)/354,w/780,16/354];
        lines.push({rect,words:[rect],guess:label,guesses:[label]});
      }
    }
    return g.getImageData(0,0,c.width,c.height);
  };
  const original=draw(0),src=c.toDataURL();
  window.testCorners={original,blend:draw(392),solid:draw(392,original)};
  if(!await InPlace.load(src))throw Error('load');
  Photo.install({lines});snapping=false;setTool('group');window.unedited=JSON.stringify(current());
}
async function inspect(intent){
  const b=current(),packet=await Review.packet(),img=new Image();img.src=packet.image;await img.decode();
  const {width,height,data}=testCorners[intent],actual=Backdrop.read(img,0,0,width,height).data;
  let count=0,max=0,holes=0;
  for(let j=0;j<data.length;j+=4){
    const d=Math.max(...[0,1,2,3].map(k=>Math.abs(data[j+k]-actual[j+k])));
    if(d>2)count++;if(d>max)max=d;if(actual[j+3]!==255)holes++;
  }
  validate(JSON.parse(JSON.stringify(doc)));
  return {count,max,holes,reopen:Review.imagesFor(JSON.parse(JSON.stringify(b)),[],widthOf(b),false).url===packet.image,
    transparent:/interior transparent|openings transparent/.test(packet.text)};
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const errors=[],report=[];
    const page=await browser.newPage({offline:true,viewport:{width:1200,height:850},reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
    await page.goto(pathToFileURL(path.resolve('Try Precision.html')).href);
    const host=page.locator('#editor'),f=await(await host.elementHandle()).contentFrame();
    const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
    await ready();
    const dialog=f.locator('#sceneReview'),choice=dialog.locator('[data-corner=solid]');
    const action=id=>dialog.locator('[data-action="'+id+'"]');
    const clean=()=>f.evaluate(()=>!drag&&JSON.stringify(current())===unedited);
    const draw=async(x,y,u,v)=>{
      const box=await host.boundingBox();
      const [ox,oy,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
      const pt=(a,b)=>[box.x+ox+a*z,box.y+oy+b*z];
      await page.mouse.move(...pt(x,y));await page.mouse.down();
      await page.mouse.move(...pt(u,v),{steps:6});await page.mouse.up();
    };
    const open=async()=>{
      await f.locator('[data-quick=lift]').click();await choice.waitFor();
      await f.waitForFunction(()=>!document.querySelector('#sceneReview [data-action=apply]').disabled);
      assert.equal(await choice.getAttribute('aria-pressed'),'false');
      assert(await f.evaluate(()=>{const p=document.querySelectorAll('[data-corner] img');return p[0].src.length>0&&p[0].src!==p[1].src}));
    };
    for(const day of [true,false])for(const soft of [false,true])for(const intent of ['blend','solid']){
      const example=day&&!soft&&intent==='blend';
      await f.evaluate(sample,{day,soft});await ready();
      await draw(41,63,285,241);assert(await clean());
      assert.equal(await f.evaluate(()=>Select.members().length),3);
      if(example){
        await draw(163,92,222,92);assert(!(await clean()),'unchanged surround stays direct');
        await f.evaluate(()=>{step(false);Select.assign([]);setTool('group')});assert(await clean());
        await draw(41,63,285,241);
      }
      await draw(163,92,555,92);assert(await clean(),'first move should wait for a choice');
      if(example)await page.screenshot({path:'evidence/corners-ask.png'});
      await open();
      if(example){
        await choice.click();await action('cancel').click();assert(await clean());
        await open();await page.screenshot({path:'evidence/corners-preview.png'});
      }
      if(intent==='solid'){
        await choice.click();
        const slider=dialog.locator('[data-field=opacity]');
        await slider.press('End');await slider.press('Home');
        assert.equal(await choice.getAttribute('aria-pressed'),'true');
      }
      assert(await clean());await action('apply').click();await dialog.waitFor({state:'hidden'});
      const result=await f.evaluate(inspect,intent);report.push({day,soft,intent,...result});
      fs.writeFileSync('evidence/corner-choice.json',JSON.stringify(report,null,1));
      console.log('Corner choice',day,soft,intent,result);
      assert(result.reopen&&result.transparent&&!result.count&&!result.holes);
      await f.evaluate(()=>step(false));assert(await clean());
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
