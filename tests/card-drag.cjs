'use strict';
const {chromium}=require('playwright'),{pathToFileURL}=require('node:url'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true});try{
const page=await browser.newPage({offline:true,viewport:{width:1210,height:855},reducedMotion:'reduce'});
const errs=[];page.on('pageerror',e=>{errs.push(e.message);console.log(e.message)});page.setDefaultTimeout(25000);
async function load(file){
 await page.goto(pathToFileURL(path.resolve(file)).href);
 const f=await (await page.locator('#editor').elementHandle()).contentFrame();
 await f.waitForFunction(()=>window.InPlace?.active()&&Picker.status().status!=='searching');
 return f;
}
const f=await load('Try Precision.html');
async function panel(){
  const s=2,x=20;
  const w=380,h=562,canvas=document.createElement('canvas');canvas.width=w*s;canvas.height=h*s;
  const ctx=canvas.getContext('2d'),lines=[];
  ctx.scale(s,s);ctx.translate(.25,.25);
  const fg='#15344c',text=(str,x,y,sz=14,color=fg)=>{
    ctx.font='600 '+sz+'px system-ui';ctx.fillStyle=color;ctx.fillText(str,x,y);
    const rect=[x/w,(y-sz*.8)/h,ctx.measureText(str).width/w,sz/h];
    lines.push({rect,guess:str,guesses:[str],words:[rect]});
  },rect=(x,y,a,b,r,fill,edge)=>{
    ctx.beginPath();ctx.roundRect(x,y,a,b,r);
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(edge){ctx.strokeStyle=edge;ctx.lineWidth=1;ctx.stroke()}
  };
  rect(-1,-1,w+2,h+2,0,'#f1f6fc');
  const a=w-x*2;
  text('Get here',x+2,44,27);text('18 Market Street',x+2,72);
  rect(x,93,a,176,9,'#c7dbe0','#a4b7c8');
  for(let i=0;i<4;i++)rect(x+42+i*77,95,6,136,0,'#dcedf1');
  rect(x+1,172,a-2,5,0,'#e0edf1');rect(x+1,231,a-2,37,0,'#dfedf0');
  for(const [u,v] of [[116,157],[212,122],[269,196]])rect(u,v,16,16,8,fg);
  text('West Hall',x+14,254);
  rect(x,279,a,44,7,null,'#b9cad4');text('Open route',150,306);
  text('Schedule',x+2,371,25);
  rect(x,392,a,94,11,'#fff','#d9e3ef');rect(x+12,439,a-24,1,0,'#e9ecf3');
  text('Friday',x+12,421);text('10 to 6',x+a-69,421);text('Saturday',x+12,468);text('11 to 4',x+a-69,468);
  rect(x+64,404,56,22,11,fg);text('OPEN',x+76,419,11,'#fff');

  rect(x,503,a,41,8,'#e9f0fd');text('Full schedule',141,529);
  await InPlace.load(canvas.toDataURL());Photo.install({lines});
}
const host=page.locator('#editor');
for(const whole of [false,true]){
  await f.evaluate(panel);
  await f.waitForFunction(()=>Picker.status().status!=='searching');
  const hp=await host.boundingBox();
  const [px,py]=await f.evaluate(()=>[cam.x+(current().left+380)*cam.z,cam.y+(current().top+832)*cam.z]);
  const x=hp.x+px,y=hp.y+py;
  await page.mouse.click(x,y);
  const selection=await f.evaluate(()=>Select.members().map(o=>[o.unit,o.x/2,o.y/2,o.w/2,o.h/2]));
  assert.equal(selection.length,1);
  assert.equal(selection[0][0],'card');
  assert(selection[0].slice(1).every((v,i)=>Math.abs(v-[20,392,340,94][i])<=3));
  if(whole){
    await f.locator('[data-quick=background]').click();
    assert.equal(await f.evaluate(()=>Select.members()[0].surface.shape),'card');
    await f.locator('[data-quick=all]').click();
  }
  const label=whole?'whole':'default';
  await host.screenshot({path:'evidence/'+label+'-before.png'});
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y-18,{steps:9});await page.mouse.up();
  await host.screenshot({path:'evidence/'+label+'-after.png'});
  const info=await f.evaluate(()=>{const changes=current().items.slice(1).map(o=>[o.name,o.lift?.kind,o.lift?.surface?.shape,o.y-o.lift?.y]);if(changes.length)step(false);return changes});
  await host.screenshot({path:'evidence/'+label+'-undo.png'});

  assert.equal(info.length,1);
  assert.equal(info[0][1],'group');
  assert(info[0][3]<-10);
  assert.equal(await f.evaluate(()=>current().items.length),1);
  console.log('PASS',label,'card drag with badge, rows and Undo');
}
// The whole-card test and the raw-word test can pass separately while
// double-clicking a word after the move still fails. Replay both in order.
{
  await f.evaluate(panel);
  await f.waitForFunction(()=>Picker.status().status==='ready');
  const hp=await host.boundingBox();
  const point=async(u,v)=>f.evaluate(([u,v,l,t])=>[l+cam.x+(current().left+u*2)*cam.z,t+cam.y+(current().top+v*2)*cam.z],[u,v,hp.x,hp.y]);
  const [x,y]=await point(190,416);
  const [u,v]=await point(111,415);
  const dragCard=async(x,y,dx,dy)=>{
    await page.mouse.click(x,y);
    await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:3});await page.mouse.up();
  };
  await dragCard(x,y,7,5);
  const moved=await f.evaluate(()=>JSON.stringify(current()));
  const badge=()=>page.mouse.dblclick(u+7,v+5);
  assert(await f.evaluate(()=>{
    const o=current().items[1],p={x:o.x+222-o.lift.x,y:o.y+830-o.lift.y};
    return !Photo.printAt({...o,lock:true},p,true).length&&!Photo.printAt({...o,hidden:true},p,true).length;
  }));
  await badge();await f.waitForFunction(()=>$('inlineType').offsetWidth);
  assert.equal(await f.locator('#inlineType').inputValue(),'OPEN');
  await f.locator('#inlineType').fill('CANCEL');await f.locator('#typeCancel').click();
  assert.equal(await f.evaluate(()=>JSON.stringify(current())),moved);
  await badge();await f.waitForFunction(()=>$('inlineType').offsetWidth);
  await f.locator('#inlineType').fill('CLOSED');await f.locator('#typeDone').click();
  const edited=await f.evaluate(async()=>{
    KD.validateCopy(JSON.parse(JSON.stringify(snapshot())));
    const [a,b]=current().items.slice(1);
    const packet=await Review.packet();
    return {word:b.text,linked:b.lift.parentId===a.id,review:packet.text.includes('CLOSED'),data:JSON.stringify(current())};
  });
  assert.equal(edited.word,'CLOSED');assert(edited.linked&&edited.review);
  await f.evaluate(()=>step(false));assert.equal(await f.evaluate(()=>JSON.stringify(current())),moved);
  await f.evaluate(()=>step(true));assert.equal(await f.evaluate(()=>JSON.stringify(current())),edited.data);
  await dragCard(x+7,y+5,21,-15);
  assert(await f.evaluate(prior=>{
    KD.validateCopy(snapshot());
    const [a,b]=current().items.slice(1),[c,d]=JSON.parse(prior).items.slice(1);
    return Math.abs(a.x-c.x)>1&&Math.abs(a.y-c.y)>1&&b.text==='CLOSED'&&
      Math.abs(a.x-c.x-b.x+d.x)<.01&&Math.abs(a.y-c.y-b.y+d.y)<.01;
  },edited.data));
  console.log('PASS card move, locked and hidden guards, badge cancel, rename, saved data, Done text, undo, redo, follow');
}
// A rounded track touches the crop at two corners. Moving the tab
// must leave that rail intact, while crossing ink still needs repair.
for(const crossing of [false,true]){
  const result=await f.evaluate(async crossing=>{
    const canvas=document.createElement('canvas');canvas.width=498;canvas.height=270;
    const c=canvas.getContext('2d');
    c.translate(.25,.25);
    c.fillStyle='#f6f3ec';c.fillRect(-1,-1,500,272);
    c.beginPath();c.roundRect(36,158,426,44,12);c.fillStyle='white';c.fill();
    c.strokeStyle='#cac5b5';c.stroke();
    c.beginPath();c.roundRect(251,162,207,36,9);c.fillStyle='#191f2c';c.fill();
    if(crossing)c.fillRect(310,154,12,22);
    await InPlace.load(canvas.toDataURL());
    const cut=Picker.makeCut({x:251,y:162,w:208,h:37,kind:'button',unit:'tab'},true);
    if(cut.lift.repair)return 'repair';
    const b=current();b.items.push(cut);
    const ground=Picker.composite(b,b.items[0]).getContext('2d');
    const corner=ctx=>[...ctx.getImageData(458,162,1,1).data].join();
    const rail=corner(c)===corner(ground)&&corner(c)!=='255,255,255,255';
    const base=ground.getImageData(300,181,1,1).data.every(v=>v===255);
    const img=picture(cut.src);await img.decode();
    const output=document.createElement('canvas'),ctx=output.getContext('2d');
    ctx.drawImage(img,0,0);
    return [rail,base,ctx.getImageData(207,0,1,1).data[3],ctx.getImageData(54,17,1,1).data[3]];
  },crossing);
  assert.deepEqual(result,crossing?'repair':[true,true,0,255]);
}
console.log('PASS rounded tab preserves the rail and rejects a crossing stroke');
// A modal can be a valid whole card and contain several valid buttons.
// Starting in its quiet gutter boxes the controls. A deliberate selection
// still arms the whole card for dragging from that same location.
await f.evaluate(async()=>{
  const c=document.createElement('canvas');c.width=1040;c.height=520;
  const g=c.getContext('2d'),lines=[];
  g.fillStyle='#101113';g.fillRect(0,0,c.width,c.height);
  g.fillStyle='#ffffff';g.fillRect(212,208,780,265);
  function label(title,x,y,size,ink){
    g.font='600 '+size+'px Arial';g.fillStyle=ink;g.fillText(title,x,y);
    const rect=[x/c.width,(y-size*.84)/c.height,g.measureText(title).width/c.width,size/c.height];
    lines.push({rect,guess:title,guesses:[title],words:[rect]});
  }
  label('Project settings',242,318,18,'#18191b');
  label('Choose which layers to share with this project.',242,360,14,'#18191b');
  for(const [i,name] of ['Share','Private','Options'].entries()){
    g.fillStyle='#000000';g.fillRect(746,302+49*i,210,39);
    label(name,822,327+49*i,14,'#ffffff');
  }
  await InPlace.load(c.toDataURL());Photo.install({lines});setTool('select');
});
await f.waitForFunction(()=>Picker.status().status==='ready');
{
  const hp=await host.boundingBox(),[cx,cy,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
  const pt=(x,y)=>[hp.x+cx+x*z,hp.y+cy+y*z];
  const point=pt(741,297);
  const drag=async(from,to)=>{
    await page.mouse.move(...from);await page.mouse.down();await page.mouse.move(...to,{steps:9});await page.mouse.up();
  };
  const base=await f.evaluate(()=>JSON.stringify(current()));
  await drag(point,pt(961,444));
  const members=await f.evaluate(()=>Select.members().map(o=>[o.kind,o.x,o.y,o.w,o.h]));
  assert.equal(members.length,3,JSON.stringify(members));
  assert(members.every(o=>o[0]==='button'&&Math.abs(o[1]-746)<4));
  assert.equal(await f.evaluate(()=>JSON.stringify(current())),base);
  await drag(pt(840,319),pt(805,336));
  assert(await f.evaluate(()=>current().items.length===4&&Select.members().every(o=>o.id&&!o.lift?.repair)));
  await f.evaluate(()=>{step(false);Select.assign([])});
  assert.equal(await f.evaluate(()=>JSON.stringify(current())),base);
  await page.mouse.click(...point);
  assert.equal(await f.evaluate(()=>Select.members()[0]?.unit),'card');
  await drag(point,pt(705,278));
  assert(await f.evaluate(()=>current().items.length===2&&Select.members()[0]?.lift?.kind==='group'));
  await f.evaluate(()=>step(false));assert.equal(await f.evaluate(()=>JSON.stringify(current())),base);
  console.log('PASS button stack from a blank gutter, group move and explicit card drag, each with exact undo');
  // A single half-covered neighbor must be offered explicitly. No
  // automatic expansion, no extra edit, no offer for exact containment.
  const add=f.locator('[data-quick=edge]');
  const box=async(end,strict=false)=>{
    await f.evaluate(()=>{Select.assign([]);setTool('group')});
    if(strict)await page.keyboard.down('Alt');
    try{await drag(point,pt(961,end))}finally{if(strict)await page.keyboard.up('Alt')}
  };
  await box(369);
  assert.equal(await f.evaluate(()=>Select.members().length),1);
  assert.equal(await add.isVisible(),true);
  assert.equal(await add.textContent(),'Add button');
  await add.click({timeout:2500});
  assert.equal(await f.evaluate(()=>Select.members().length),2);
  assert.equal(await add.isVisible(),false);
  assert.equal(await f.evaluate(()=>JSON.stringify(current())),base);
  await box(369,true);assert.equal(await add.isVisible(),false);
  await box(409);
  assert.equal(await f.evaluate(()=>Select.members().length),2);
  assert.equal(await add.isVisible(),false);
  await box(418);assert.equal(await add.isVisible(),true);
  await add.click({timeout:2500});
  assert.equal(await f.evaluate(()=>Select.members().length),3);
  assert.equal(await f.evaluate(()=>JSON.stringify(current())),base);
  await box(369);await page.keyboard.press('Escape');
  await f.evaluate(()=>Select.includeEdge());
  assert.equal(await f.evaluate(()=>Select.members().length),0);
  assert.equal(await add.isVisible(),false);
  assert.equal(await f.evaluate(()=>JSON.stringify(current())),base);
  console.log('PASS explicit edge addition, partial hits, strict enclosure, cancel and intact document');
}
{
  // A large photo stops before the right edge. The header is still a
  // valid place to begin a marquee. A second deliberate drag may move it.
  await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=1024;c.height=640;
    const g=c.getContext('2d'),color=g.createLinearGradient(0,0,1024,0);
    color.addColorStop(0,'#1a3e58');color.addColorStop(1,'#754a26');
    g.fillStyle=color;g.fillRect(0,0,1024,640);
    const lines=[];
    for(const [text,x] of [['Index',58],['Gallery',480],['About',910]]){
      g.fillStyle='white';g.font='bold 18px Arial';g.fillText(text,x,59);
      const rect=[x/1024,43/640,g.measureText(text).width/1024,18/640];
      lines.push({rect,guess:text,guesses:[],words:[]});
    }
    const map=btoa(('a'.repeat(79)+'\0'.repeat(21)).repeat(64));
    await InPlace.load(c.toDataURL());Photo.install({lines,width:100,height:64,map});setTool('select');
  });
  await f.waitForFunction(()=>Picker.status().status==='ready');
  const rect=await host.boundingBox(),[x,y,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
  const point=(u,v)=>[rect.x+x+u*z,rect.y+y+v*z];
  const from=point(50,36);
  const base=await f.evaluate(()=>JSON.stringify(current()));
  await page.mouse.move(...from);await page.mouse.down();
  assert.equal(await f.evaluate(()=>drag?.a?.photo),'subject');
  await page.mouse.move(...point(980,74),{steps:7});
  assert.equal(await f.evaluate(()=>drag?.mode),'marquee');
  await page.mouse.up();
  assert(await f.evaluate(()=>!drag&&Select.members().length===3));
  assert((await f.evaluate(()=>JSON.stringify(current())))===base);
  await f.evaluate(()=>Select.assign([]));
  await page.mouse.click(...from);
  assert.equal(await f.evaluate(()=>Select.members()[0]?.photo),'subject');
  await page.mouse.move(...from);await page.mouse.down();
  await page.mouse.move(...point(66,49),{steps:3});
  assert.equal(await f.evaluate(()=>drag?.mode),'move');
  await page.keyboard.press('Escape');await page.mouse.up();
  assert((await f.evaluate(()=>JSON.stringify(current())))===base);
  console.log('PASS unselected backdrop below a header, deliberate photo drag and Escape');
}
// The real marquee skims a menu. Only a slightly wider measurement
// sees all three lines. OCR arriving after the gesture cancels the offer.
{
  const lines=await f.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=408;c.height=244;
    const g=c.getContext('2d');
    g.fillStyle='#fdfaf3';g.fillRect(0,0,c.width,c.height);
    g.fillStyle='#232436';g.font='600 23px Arial';g.fillText('Openway',28,54);
    for(let i=0;i<3;i++)g.fillRect(352,41+i*6,24,2);
    const rect=[28/408,35/244,Math.ceil(g.measureText('Openway').width)/408,24/244];
    const lines=[{rect,guess:'Openway',guesses:['Openway'],words:[]}];
    await InPlace.load(c.toDataURL());Photo.install({lines});
    return lines;
  });
  await f.waitForFunction(()=>Picker.status().status==='ready');
  const base=await f.evaluate(()=>JSON.stringify(current())),add=f.locator('[data-quick=edge]');
  const hp=await host.boundingBox(),[cx,cy,z]=await f.evaluate(()=>[cam.x+current().left*cam.z,cam.y+current().top*cam.z,cam.z]);
  const pt=(x,y)=>[hp.x+cx+x*z,hp.y+cy+y*z];
  async function skim(end,strict=false){
    await f.evaluate(()=>{Select.assign([]);setTool('group')});
    if(strict)await page.keyboard.down('Alt');
    try{
      await page.mouse.move(...pt(16,29));await page.mouse.down();
      await page.mouse.move(...pt(end,65),{steps:4});await page.mouse.up();
    }finally{if(strict)await page.keyboard.up('Alt')}
    assert.equal(await f.evaluate(()=>Select.members().length),1);
  }
  await skim(353);assert.equal(await add.isVisible(),false);
  await skim(359,true);assert.equal(await add.isVisible(),false);
  await skim(359);assert.equal(await add.isVisible(),true);
  assert.equal(await add.textContent(),'Add menu');
  await add.click({timeout:2500});
  assert.equal(await f.evaluate(()=>Select.members().length),2);
  await skim(359);assert.equal(await add.isVisible(),true);
  await f.evaluate(lines=>{Photo.install({lines});Select.includeEdge();paint()},lines);
  assert.equal(await add.isVisible(),false);
  assert.equal(await f.evaluate(()=>Select.members().length),1);
  assert.equal(await f.evaluate(()=>JSON.stringify(current())),base);
  console.log('PASS clipped menu stays optional and expires when recognition changes');
}
{
  // A one-pixel frame with four matching 75% corner samples should
  // let new paper through. A painted accent and a thicker joint stay solid.
  const alphas=await f.evaluate(async()=>{
    const cases=[];
    for(const [size,color] of [[1,'#585b64'],[1,'#585f64'],[1,'#bf533a'],[2,'#585b64']]){
      const w=200,h=42,canvas=document.createElement('canvas');
      canvas.width=w+4;canvas.height=h+4;
      const c=canvas.getContext('2d');
      c.fillStyle='#fafafa';c.fillRect(0,0,w+4,h+4);c.translate(2,2);
      c.fillStyle='#222633';c.fillRect(0,0,w,h);
      c.fillStyle='#fafafa';c.fillRect(size,size,w-2*size,h-2*size);
      c.fillStyle=color;
      for(const u of [0,w-size])for(const v of [0,h-size])c.fillRect(u,v,size,size);
      c.fillStyle='#202020';
      for(let i=74;i<128;i+=6)c.fillRect(i,14,3,14);
      const layer=Backdrop.strokeFrame(c.getImageData(0,0,w+4,h+4).data,w,h,1);
      const img=picture(layer.render(0));await img.decode();
      const pixels=Backdrop.read(img,0,0,w,h).data;
      cases.push([0,w-1,w*(h-1),w*h-1,4,6*w+6].map(i=>pixels[4*i+3]));
    }
    return cases;
  });
  for(const [n,a] of alphas.entries())assert.deepEqual(a,[...Array(4).fill(n===0?191:255),255,0]);
  console.log('PASS one-pixel corner coverage, opaque highlights and solid two-pixel joints');
}
assert.deepEqual(errs,[]);
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
