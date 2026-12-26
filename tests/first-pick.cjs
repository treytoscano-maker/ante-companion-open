'use strict';
// Real pointer hits on a fictional storefront. OCR and the two foreground masks
// are known inputs, so this measures hit testing separately from Vision.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),url=require('node:url');
const mac=process.env.ANTE_VISION_TEST==='1';
const dest=path.resolve(mac?'evidence/vision-first':'evidence/first-pick');
fs.mkdirSync(dest,{recursive:true});
async function scene(mac){
  const c=document.createElement('canvas'),W=960,H=650;
  c.width=W;c.height=H;
  const g=c.getContext('2d'),targets=[],lines=[],mask=new Uint8Array(W*H);
  const bg='#f6f3ee',ink='#163a35',white='#ffffff';
  await document.fonts.load('700 20px "Hanken"');await document.fonts.ready;
  function block(x,y,w,h,r,color){
    g.fillStyle=color;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
  }
  const norm=([x,y,w,h])=>[(x+.01)/W,(y+.01)/H,(w-.02)/W,(h-.02)/H];
  function label(text,x,y,size,color,prefix,ocr=true){
    g.font='700 '+size+'px "Hanken"';g.fillStyle=color;g.fillText(text,x,y);
    const box=(s,x)=>[Math.round(x),y-Math.round(size*.83),Math.ceil(g.measureText(s).width),size];
    let at='',words=[],full=box(text,x);
    for(const word of text.split(' ')){
      const b=box(word,x+g.measureText(at).width);
      words.push(norm(b));at+=word+' ';
      if(prefix==='word')target('word '+word,'text',b);
    }
    if(ocr)lines.push({guess:text,guesses:text.split(' '),rect:norm(full),words});
    if(prefix&&prefix!=='word')target(prefix,'text',full);
    return full;
  }
  function target(name,kind,box,tool='select',point){
    const [x,y,w,h]=box;
    targets.push({name,kind,box,tool,point:point||[x+w/2,y+h/2]});
  }
  block(0,0,W,H,0,bg);
  label('Orchard',46,87,56,ink,'heading');
  label('Bright fruit from sunny coastlines',48,137,23,ink,'word');
  for(const [i,copy] of ['Explore','Shop','Details','Reserve'].entries()){
    const x=48+210*(i%2),y=181+82*Math.floor(i/2),w=182,h=52;
    block(x,y,w,h,26,[ink,'#ca5022','#573c80','#25616c'][i]);
    target('fill '+i,'button',[x,y,w,h],'select',[x+19,y+26]);
    const rect=label(copy,x+43,y+33,21,white,'');
    if(i<3)target('label '+copy,'text',rect,'inside');
  }
  block(48,362,380,203,24,'#dedfc9');
  label('Harvest notes',77,414,25,ink,'');label('Stored in a cool place',77,451,18,ink,'');
  target('card','card',[48,362,380,203],'select',[377,510]);
  for(const i of [0,1]){
    const x=86+52*i,y=499;
    g.fillStyle=i?'#903a1c':ink;g.beginPath();
    if(i){for(let k=0;k<8;k++){let a=Math.PI*k/4;let r=k%2?6:14;g.lineTo(x+r*Math.cos(a),y+r*Math.sin(a))}}
    else g.arc(x,y,12,0,2*Math.PI);
    g.closePath();g.fill();target('icon '+i,'icon',[x-12,y-12,24,24],'inside',[x,y]);
  }
  label('Cream',50,619,32,white,'low contrast',false);
  block(510,35,400,574,25,'#b6ddd2');
  block(570,120,180,414,36,'#e06720');
  block(577,116,166,24,10,'#999a9b');block(577,512,166,22,10,'#aaa7aa');
  label('DAWN',588,306,48,white,'word');
  window.cleanPlate=c.toDataURL();
  block(715,430,133,120,60,'#267c51');
  target('can','subject',[570,116,180,418],'select',[638,375]);
  target('fruit','subject',[715,430,133,120],'select',[775,490]);
  window.mockup=c.toDataURL();
  await InPlace.load(window.mockup);
  if(mac)return targets;
  const pix=g.getImageData(0,0,W,H).data;
  for(let y=110;y<555;y++)for(let x=565;x<860;x++){
    const i=y*W+x,k=pix[i*4];
    if(k===38&&pix[i*4+1]===124)mask[i]=2;
    else if(x>=570&&x<750&&y>=116&&y<534&&k!==182)mask[i]=1;
  }
  let buf='';for(let i=0;i<mask.length;i+=8192)buf+=String.fromCharCode(...mask.subarray(i,i+8192));
  Photo.install({lines,width:W,height:H,map:btoa(buf)});
  return targets;
}
function iou([x,y,w,h],[u,v,a,b]){
  const hit=Math.max(0,Math.min(x+w,u+a)-Math.max(x,u))*Math.max(0,Math.min(y+h,v+b)-Math.max(y,v));
  return hit/(w*h+a*b-hit);
}
(async()=>{
 const browser=await chromium.launch({headless:true}),width=Number(process.env.PICK_WIDTH||1210),rows=[];
 try{
  const page=await browser.newPage({viewport:{width,height:900},offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(6500);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
  await page.goto(url.pathToFileURL(path.resolve('dist/Try Field notes.html')).href);
  const host=page.locator('#editor'),f=await(await host.elementHandle()).contentFrame();
  const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  await ready();const cases=await f.evaluate(scene,mac);await ready();
  if(mac){
    const bytes=Buffer.from((await f.evaluate(()=>window.mockup)).split(',')[1],'base64');
    const data=JSON.parse(require('node:child_process').execFileSync(path.resolve('evidence/ocr'),[],{input:bytes,maxBuffer:4000000,timeout:30000}));
    assert(data.lines?.length>0&&data.map,'No Vision observations');
    fs.writeFileSync(path.join(dest,'source.png'),bytes);
    fs.writeFileSync(path.join(dest,'result.json'),JSON.stringify(data));
    await f.evaluate(raw=>{Photo.install(raw);paint()},data);
    console.log('Vision on rendered sample',data.lines.length,'lines, mask',data.width,data.height);
  }
  assert.equal(cases.length,20);
  const point=async pt=>{
    const b=await host.boundingBox();
    const [x,y]=await f.evaluate(([x,y])=>[cam.x+(current().left+x)*cam.z,cam.y+(current().top+y)*cam.z],pt);
    return [x+b.x,y+b.y];
  };
  const save=()=>fs.writeFileSync(path.join(dest,'picks-'+width+'.json'),JSON.stringify(rows,null,2));
  for(const zoom of [false,true])for(const test of cases){
    await f.evaluate(toolName=>{
      Select.assign([]);Select.reset();setTool(toolName);Lens.reset();paint();
    },test.tool);
    await f.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const {point:pt,name,box,kind,tool}=test;
    await page.mouse.move(...await point(pt));
    if(zoom){
      await page.mouse.wheel(0,-310);
      await f.waitForFunction(()=>Lens.factor>1.15);
    }
    await page.mouse.click(...await point(pt));
    const found=await f.evaluate(()=>{
      const items=Select.members(),o=items[0];
      return {zoom:Lens.factor,count:items.length,kind:o?.kind,photo:o?.photo,shape:o?.surface?.shape,unit:o?.unit,box:o?[o.x,o.y,o.w,o.h]:null};
    });
    const area=found.box?iou(box,found.box):0;
    const match=kind==='icon'?['shape','image'].includes(found.kind):kind==='card'?found.kind==='group'&&found.unit==='card':kind==='subject'?found.photo==='subject':kind===found.kind;
    const ok=found.count===1&&match&&area>=.57;
    rows.push({...test,found,area:+area.toFixed(3),ok});save();
    if(!ok)console.log('MISS',name,found.zoom,JSON.stringify(found),area.toFixed(2));
    if(!zoom&&(name==='card'||name==='can'||!ok))await page.screenshot({path:path.join(dest,name.replace(/ /g,'-')+'.png')});
  }
  assert.deepEqual(errors,[]);
  assert(rows.slice(0,20).every(t=>t.found.zoom===1));
  assert(rows.slice(20).every(t=>t.found.zoom>1.15));
  const score=rows.filter(t=>t.ok).length;
  console.log(score+'/40 correct first picks at '+width+' CSS px');
  assert(score>=38);
  if(mac)assert(rows.filter(r=>['fruit','can'].includes(r.name)).every(r=>r.ok),'Merged foreground');
  await f.evaluate(()=>{Select.assign([]);Select.reset();setTool('select');Lens.reset();paint()});
  const original=await f.evaluate(()=>JSON.stringify(current().items));
  const fruit=await point([775,490]),next=await point([814,width<560?362:380]);
  await page.mouse.move(...fruit);await page.mouse.down();await page.mouse.move(...next,{steps:10});await page.mouse.up();
  const packageOut=await f.evaluate(async targetDelta=>{
    const a=current().items[1],b=current();
    KD.validateCopy(snapshot());
    const invalid=clone(snapshot());const test=invalid.doc.boards.find(v=>v.id===b.id).items[1];
    test.lift.flat=['x',0,Infinity,'back'];
    let rejected=false;try{KD.validateCopy(invalid)}catch{rejected=true}
    if(!rejected)throw Error('Invalid repair metadata');
    if(!a?.lift?.photoMask||a.lift.w>180)throw Error('Unexpected foreground size');
    if(a.y+a.h>465||Math.abs(a.x-a.lift.x-39)>5/cam.z+2||Math.abs(a.y-a.lift.y+targetDelta)>5/cam.z+3)throw Error('Unexpected move');
    const packet=await Review.packet();
    const pixels=async src=>{
      const img=new Image();img.src=src;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const g=c.getContext('2d');g.drawImage(img,0,0);
      return g.getImageData(0,0,img.width,img.height);
    };
    const before=await pixels(window.mockup),after=await pixels(packet.image);
    const clean=await pixels(window.cleanPlate);
    let touched=0,moved=0,damaged=0,preserved=0;
    if(before.width!==after.width||before.height!==after.height)throw Error('Size changed');
    for(let y=0;y<before.height;y++)for(let x=0;x<before.width;x++){
      const i=(y*before.width+x)*4;
      if(x>=710&&x<856&&y>=449&&y<555){
        if([0,1,2,3].some(k=>Math.abs(clean.data[i+k]-after.data[i+k])>12))damaged++;
        else preserved++;
      }
      if(![0,1,2,3].some(k=>before.data[i+k]!==after.data[i+k]))continue;
      if(x<708||x>910||y<280||y>558)touched++;
      moved++;
    }
    return {packet,touched,moved,damaged,preserved,plate:window.cleanPlate};
  },width<560?128:110);
  fs.writeFileSync(path.join(dest,'moved.png'),Buffer.from(packageOut.packet.image.split(',')[1],'base64'));
  fs.writeFileSync(path.join(dest,'plate.png'),Buffer.from(packageOut.plate.split(',')[1],'base64'));
  const {damaged,preserved}=packageOut;
  console.log('Clean-plate error over 12 levels:',damaged,'of',preserved+damaged);
  assert(damaged/(damaged+preserved)<.01,'Vacated area differs from the clean reference');
  assert.match(packageOut.packet.text,/objects overlap/);
  assert.equal(packageOut.touched,0);assert(packageOut.moved>13000);
  await page.mouse.click(...await point([638,375]));
  assert(await f.evaluate(()=>Select.members()[0]?.photo==='subject'&&Select.members()[0]?.w<215));
  await f.evaluate(()=>step(false));
  assert(await f.evaluate(v=>JSON.stringify(current().items)===v,original));
  console.log('PASS  Fruit moves independently, product and distant pixels preserved, undo exact');
  await f.evaluate(()=>{Select.assign([]);Select.reset();paint()});
  const body=await point([638,375]),left=await point([548,375]);
  await page.mouse.move(...body);await page.mouse.down();await page.mouse.move(...left,{steps:10});await page.mouse.up();
  const reverse=await f.evaluate(async()=>{
    const b=current(),a=b.items[1];
    if(a.lift.flat?.[3]!=='back')throw Error('Expected a partially covered rear object');
    KD.validateCopy(snapshot());
    const packet=await Review.packet();
    const i=new Image();i.src=packet.image;await i.decode();
    const c=document.createElement('canvas');c.width=960;c.height=650;
    const g=c.getContext('2d');g.drawImage(i,0,0);
    const raw=g.getImageData(720,480,102,20).data;
    let bad=0;
    for(let n=0;n<raw.length;n+=4)if(raw[n]!==38||raw[n+1]!==124||raw[n+2]!==81)bad++;
    const pixel=(x,y)=>Array.from(g.getImageData(x,y,1,1).data);
    const dest=Math.round(a.x-a.lift.x);
    const edge=pixel(738+dest,490);
    const strip=g.getImageData(680,110,70,50).data;
    let ghosts=0;
    for(let n=0;n<strip.length;n+=4)if(Math.abs(strip[n]-182)>6||Math.abs(strip[n+1]-221)>6||Math.abs(strip[n+2]-210)>6)ghosts++;
    const seam=g.getImageData(712+dest,433,36,77).data;
    let contamination=0;
    for(let n=0;n<seam.length;n+=4)if(Math.abs(seam[n]-224)>12||Math.abs(seam[n+1]-103)>12||Math.abs(seam[n+2]-32)>12)contamination++;
    return {bad,packet,edge,ghosts,contamination};
  });
  fs.writeFileSync(path.join(dest,'rear-moved.png'),Buffer.from(reverse.packet.image.split(',')[1],'base64'));
  console.log('Pigment changes across the hidden flat band',reverse.contamination,'of',36*77);
  assert(reverse.contamination<12);
  assert.deepEqual(reverse.edge,[224,103,32,255]);assert(reverse.ghosts<5,'Streaks at original position: '+reverse.ghosts);
  assert.match(reverse.packet.text,/obscured contour/);assert.equal(reverse.bad,0);
  await f.evaluate(()=>step(false));
  assert(await f.evaluate(v=>JSON.stringify(current().items)===v,original));
  console.log('PASS  Rear movement keeps the front fruit intact and states the hidden contour in instructions');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
