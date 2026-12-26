'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),url=require('node:url');
const example=url.pathToFileURL(path.resolve('dist/Try Field notes.html')).href;
// Compare pixels before encoding. Preserve antialiasing and the single rim
// speck, even when the arrow has a different color from the text.
async function buttonLabels(){
 const check=(pass,message)=>{if(!pass)throw new Error(message)};
 const source=async c=>{const img=new Image();img.src=c.toDataURL();await img.decode();return img};
 const pixels=c=>new Uint32Array(c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer);
 const style={mode:'pill',base:'#094632',ink:'#ffffff',label:'Buy now',family:'Arial',weight:700};
 for(const h of [40,62,94,113]){
  const c=document.createElement('canvas'),w=c.width=h*4;c.height=h;
  const g=c.getContext('2d',{willReadFrequently:true});
  g.fillStyle=style.base;g.fillRect(0,0,w,h);
  g.fillStyle='#fff';g.textBaseline='middle';g.font='bold '+Math.round(h*.5)+'px Arial';
  g.fillText('Try now',h*.43,h*.5);
  const end=Math.round(3.42*h),mid=h/2;
  g.strokeStyle='#fff1cd';g.lineWidth=Math.max(2,Math.floor(h*.06));g.lineJoin=g.lineCap='round';
  g.beginPath();g.moveTo(Math.round(2.95*h),mid);g.lineTo(end,mid);
  g.moveTo(end-h*.14,mid-h*.14);g.lineTo(end,mid);g.lineTo(end-h*.14,mid+h*.14);g.stroke();
  let clean;
  for(const rim of [false,true]){
   if(rim)g.fillRect(w-Math.floor(.24*h),Math.floor(.89*h),1,1);
   const img=await source(c),box=Appearance.measurePill(img);
   check(box?.icon?.left>h*2.8,'Missed arrow at '+h);
   const original=pixels(c),after=pixels(Appearance.render(img,style));
   const tinted=pixels(Appearance.render(img,{...style,arrow:'#ff0000'}));
   let changed=0,red=0;
   for(let i=0;i<after.length;i++){
    const x=i%w;
    if(original[i]!==after[i]){
     check(x<h*2.75,'Edited outside label at '+h);changed++;
    }
    if(after[i]!==tinted[i]){
     check(x>h*2.8&&x<h*3.55,'Tint leaked at '+h);red++;
    }
    if(rim&&x<h*2.75)check(clean[i]===after[i],'Rim shifted text at '+h);
   }
   check(changed>10&&red>10,'Empty edit at '+h);clean=after;
  }
  c.width=h*5;
  g.font='bold '+Math.round(h*.47)+'px Arial';g.textAlign='right';g.textBaseline='middle';
  for(const text of ['Keep.','Save!','Pay 1','Buy…','','0.99','Shop','Next?','Add +','3.14']){
   g.fillStyle='#024812';g.fillRect(0,0,c.width,h);g.fillStyle='#fff';g.fillText(text,c.width-h*.38,h*.5);
   check(!Appearance.measurePill(await source(c))?.icon,'False icon in '+text+' at '+h);
  }
 }
}


async function stationaryButton(){
 // The transparent edge of a lifted pill must show the actual source.
 // A second nearby cut forces the composite cache to stay active.
 const c=document.createElement('canvas');c.width=240;c.height=100;
 const g=c.getContext('2d');
 g.fillStyle='#faebc0';g.fillRect(0,0,240,100);
 g.fillStyle='#094632';g.beginPath();g.roundRect(20,20,160,40,20);g.fill();
 const source={id:'photo',src:c.toDataURL()};
 await picture(source.src).decode();
 const lift={source:source.id,grid:true,kind:'button',x:20,y:20,w:160,h:40};
 const button={...lift,lift,r:0,opacity:1,design:{mode:'pill',label:'Buy'}};
 const neighbor={lift:{source:source.id,x:200,y:40,w:10,h:10,fill:'#ffffff'}};
 const board={items:[source,button,neighbor],capture:{scale:1}};
 const green=()=>Picker.composite(board,source).getContext('2d').getImageData(80,40,1,1).data[1];
 const results=[green()];
 for(const change of [{x:25},{w:130},{r:15},{opacity:.5}]){
  board.items[1]={...button,...change};results.push(green());
  board.items[1]=button;results.push(green());
 }
 return results;
}

(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 for(const width of [1050,390]){
  const page=await browser.newPage({viewport:{width,height:820},offline:true,reducedMotion:'reduce',colorScheme:width===390?'dark':'light'});
  const errors=[];
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.goto(example);
  const f=await (await page.locator('#editor').elementHandle()).contentFrame();
  const q=id=>f.locator('[data-quick='+id+']'),ctrl=s=>f.locator('#'+s);
  const snap=n=>f.locator('body').screenshot({path:'evidence/'+n+'-'+width+'.png'});
  await f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  if(width===1050){
   await f.evaluate(buttonLabels);
   assert.deepEqual(await f.evaluate(stationaryButton),[0x46,0xeb,0x46,0xeb,0x46,0xeb,0x46,0xeb,0x46]);
   console.log('PASS  Clean and noisy arrows, independent tints, 40 text controls and reversible background repair');
  }
  if(process.env.PHOTO_EXAMPLES)await f.evaluate(data=>Photo.install(data),JSON.parse(fs.readFileSync(process.env.PHOTO_EXAMPLES+'/field.png.json','utf8')));
  const getPill=()=>f.evaluate(()=>{
    const pill=Picker.status().regions.find(a=>a.pill);
    return {x:cam.x+(current().left+pill.x+pill.w/2)*cam.z,y:cam.y+(current().top+pill.y+pill.h/2)*cam.z};
  });
  const pressPill=async()=>ctrl('art').click({position:await getPill()});
  await pressPill();await q('layers').click();
  await ctrl('layerChooser').waitFor();
  const names=await ctrl('layerChooser [data-layer]').allTextContents();
  console.log('Choices',width,names);
  assert(names.some(n=>n.includes('Label'))&&names.some(n=>n.includes('Whole pill')));
  await snap('layers');
  await ctrl('layerChooser [data-layer]').filter({hasText:'Label'}).first().click();
  assert(await f.evaluate(()=>Picker.pending?.kind==='text'&&current().items.length===1));
  await q('edit').click();
  await ctrl('inlineType').waitFor();
  await ctrl('typeCancel').click();
  await f.evaluate(()=>Select.assign([Picker.status().regions.find(a=>a.pill)]));
  await q('style').click();
  await ctrl('phrase').fill('Field journal');await ctrl('browseStyle').click();
  await ctrl('fontSearch').fill('no match here');
  assert.equal(await ctrl('fontResults button').count(),0);
  await ctrl('fontSearch').fill('');await snap('library');
  await ctrl('fontSearch').fill('frau');await ctrl('fontResults button').first().click();
  assert.equal(await ctrl('family').inputValue(),'Fraunces');
  await ctrl('faceWeight').selectOption('700');
  const chip=ctrl('swatches .colorChips').first().locator('button:visible').last();
  await chip.click();
  assert((await chip.getAttribute('title')).endsWith(await ctrl('paint-tone').inputValue()));
  await ctrl('hex-tone').fill('#dfe8ff');await ctrl('hex-ink').fill('#233566');
  await snap('styles');await ctrl('useStyle').click();
  const info=await f.evaluate(async()=>{
    KD.validateCopy(snapshot());const a=current().items.at(-1);
    return [a.design,(await Review.packet()).text];
  });
  assert.equal(info[0].label,'Field journal');assert.equal(info[0].family,'Fraunces');assert.equal(info[0].weight,700);
  assert(info[0].explicitFont&&info[1].includes('Fraunces 700')&&!info[1].includes('Preserve the original typeface'));
  await snap('after-type');
  await q('style').click();
  assert.equal(await ctrl('family').inputValue(),'Fraunces');
  assert.equal(await ctrl('faceWeight').inputValue(),'700');
  await ctrl('phrase').fill('Field guide');await ctrl('useStyle').click();
  assert(await f.evaluate(()=>current().items.at(-1).design.family==='Fraunces'&&current().items.at(-1).design.label==='Field guide'));
  await f.evaluate(()=>step(false));assert.equal(await f.evaluate(()=>current().items.at(-1).design.label),'Field journal');
  await f.evaluate(()=>step(false));assert.equal(await f.evaluate(()=>current().items.length),1);
  console.log('PASS  Layer picker, search, explicit font, two colors, reuse and undo',width);
  // A saved file may request a local family absent on another Mac.
  await f.evaluate(()=>{
    step(true);
    const item=current().items.at(-1);
    item.design.family='Unavailable Test Face';
    Select.assign([item]);
  });
  await q('style').click();
  assert.equal(await ctrl('family').inputValue(),'Unavailable Test Face');
  await ctrl('hex-ink').fill('#fbd512');await ctrl('useStyle').click();
  assert(await f.evaluate(()=>{KD.validateCopy(snapshot());return current().items.at(-1).design.family==='Unavailable Test Face'}));
  console.log('PASS  A color edit retains an unavailable family name',width);
  const benchmarks=await f.evaluate(async()=>{
    await document.fonts.ready;
    const results=[];
    for(const name of ['Fraunces','Georgia','Spline Mono','Arial','Instrument Sans']){
      const canvas=document.createElement('canvas');canvas.width=600;canvas.height=110;
      const c=canvas.getContext('2d'),sample='Garden 48';
      await document.fonts.load('700 64px "'+name+'"');
      c.font='700 64px "'+name+'"';c.fillText(sample,10,82);
      const match=await Appearance.matchText(canvas.toDataURL(),sample);
      results.push([name,match.family,match.weight,match.ranked]);
    }
    return results;
  });
  console.log('Font samples',JSON.stringify(benchmarks));
  assert(benchmarks.every(v=>v[0]===v[1]));
  console.log('PASS  Visual font ranking on known lettering',width);
  if(width===1050){
    const signs=await f.evaluate(async()=>{
      const results=[];
      for(const [family,weight,word,gap] of [['Hanken',200,'SOLAR',12],['Instrument Sans',400,'DESIGN',10],['Arial',400,'TEAM',8],['Hanken',400,'CAMERA',0]]){
        for(const k of [1,2]){
          const canvas=document.createElement('canvas');canvas.width=400*k;canvas.height=80*k;
          const c=canvas.getContext('2d');c.font=weight+' '+54*k+'px "'+family+'"';
          await document.fonts.load(c.font,word);
          c.letterSpacing=gap*k+'px';c.fillText(word,6*k,62*k);
          const best=await Appearance.matchText(canvas.toDataURL(),word);
          results.push({family,word,picked:best.family,weight:best.weight,expected:!!gap,spaced:!!best.spaced});
        }
      }
      return results;
    });
    for(const sign of signs){
      assert.equal(sign.picked,sign.family,JSON.stringify(sign));
      assert.equal(sign.spaced,sign.expected,JSON.stringify(sign));
      if(sign.word==='SOLAR')assert(sign.weight<400,JSON.stringify(sign));
    }
    console.log('PASS  Spaced capitals, thin strokes and plain lettering at two render scales');
  }
  if(width===1050){
    const uri='data:image/png;base64,'+fs.readFileSync('app/assets/sample.png').toString('base64');
    await f.evaluate(data=>InPlace.load(data),uri);
    await f.waitForFunction(()=>Picker.status().status==='ready'&&Picker.status().regions.some(a=>a.surface?.shape==='card'));
    await f.evaluate(()=>Select.assign([Picker.status().regions.find(a=>a.surface?.shape==='card')]));
    console.log('Surface',await f.evaluate(()=>Picker.pending.surface));
    await q('style').click();await ctrl('hex-tone').fill('#a4d2f2');await ctrl('useStyle').click();
    const sample=await f.evaluate(async()=>{
      KD.validateCopy(snapshot());
      const b=current(),a=b.items.find(o=>o.lift?.surface);
      const c=document.createElement('canvas');c.width=b.capture.width;c.height=b.capture.height;
      const ctx=c.getContext('2d');renderBoard(ctx,b,c.width);
      const px=ctx.getImageData(0,0,c.width,c.height).data;
      let blue=0;
      for(let i=0;i<px.length;i+=4)if(px[i]===164&&px[i+1]===210&&px[i+2]===242)blue++;
      return [blue,a.design.tone,(await Review.packet()).text.includes('#a4d2f2')];
    });
    console.log('Surface pixels',sample);
    assert(sample[0]>2000&&sample[1]==='#a4d2f2'&&sample[2]);
    await snap('surface');await f.evaluate(()=>step(false));assert.equal(await f.evaluate(()=>current().items.length),1);
    console.log('PASS  Separated card background recolor, handoff and undo');
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
