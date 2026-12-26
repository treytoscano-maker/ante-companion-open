'use strict';
// Cover the same object with known clean pixels and nearly identical displaced
// plates. A false registration is worse than returning to the review panel.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),path=require('node:path'),fs=require('node:fs');
async function runCases(){
  const trials=[];
  for(const scale of [1,2])for(const mode of ['linen','fog','stone','edge']){
    const W=320*scale,H=164*scale,x=(mode==='edge'?0:80)*scale,y=55*scale,w=139*scale,h=43*scale;
    const canvas=()=>{const c=document.createElement('canvas');c.width=W;c.height=H;return c};
    const c=canvas(),p=c.getContext('2d',{willReadFrequently:true}),f=p.createImageData(W,H);
    // Deliberately low contrast. All close translations satisfy a loose
    // aggregate color threshold, even though local features visibly move.
    function draw(dx,dy,noise){
      for(let j=0;j<H;j++)for(let i=0;i<W;i++){
        const u=i-dx,v=j-dy,index=4*(W*j+i);
        const t=mode==='linen'?((u*7+v*11+u*v)%19):
           mode==='fog'?7*Math.cos(u*.11)+6*Math.sin(v*.22):
           mode==='stone'?5*Math.sin(u*.33-v*.18)+(v>51*scale?6:0)+((u*v)%4):((u*3-v*5+u*v)%17);
        const shade=Math.round(t)+(noise?((i*11+j*17+17)%3-1):0);
        f.data.set([157+shade,151+shade,137-shade,255],index);
      }
      p.putImageData(f,0,0);
    }
    draw(0,0,false);
    const base=new Uint8ClampedArray(f.data);
    p.fillStyle='#292826';p.fillRect(x,y,w,h);p.fillStyle='#fff';p.font=(16*scale)+'px sans-serif';
    p.fillText('Discover',x+22*scale,y+27*scale);
    const image=new Image();image.src=c.toDataURL();await image.decode();
    const layer={x:x/scale,y:y/scale,w:w/scale,h:h/scale,kind:'manual',manual:true,scene:{mode:'photo',radius:0}};
    for(const [dx,dy,noise=false] of [[0,0],[0,0,true],[1,0],[0,1],[-1,1],[3,-2],[-4,0],[0,4],[2,1,true]]){
      draw(dx,dy,noise);
      const expected=dx===0&&dy===0;
      let accepted=true,message='',mismatched=0;
      try{
        const plate=Scene.reference(image,layer,scale,c),[l,t,ww,hh,rgb]=plate;
        if(l!==x||t!==y||ww!==w||hh!==h)throw Error('test bounds');
        const samples=atob(rgb);
        for(let j=0;j<h;j++)for(let i=0;i<w;i++)for(let k=0;k<3;k++)
          if(Math.abs(samples.charCodeAt(3*(j*w+i)+k)-base[4*(W*(j+y)+i+x)+k])>(noise?1:0))mismatched++;
      }catch(error){if(!/line up|shift|alignment/i.test(error.message))throw error;accepted=false;message=error.message}
      trials.push({mode,scale,dx,dy,noise,expected,accepted,mismatched,message});
    }
  }
  return trials;
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({offline:true,reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.goto(pathToFileURL(path.resolve('Try Precision.html')).href);
  const f=await(await page.locator('#editor').elementHandle()).contentFrame();
  await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  const trials=await f.evaluate(runCases);
  fs.writeFileSync('evidence/registration.json',JSON.stringify(trials,null,1));
  const aligned=trials.filter(t=>t.accepted&&t.expected&&!t.mismatched),wrong=trials.filter(t=>t.accepted&&!t.expected);
  console.log('Aligned',aligned.length,'of 16. Wrongly accepted',wrong.length,'of 56 displaced plates.');
  assert.deepEqual(errors,[]);assert.equal(trials.length,72);assert.equal(aligned.length,16);assert.equal(wrong.length,0);
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
