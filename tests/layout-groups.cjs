'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),url=require('node:url'),path=require('node:path');
const dest=path.resolve('evidence/integrated');
fs.mkdirSync(dest,{recursive:true});
async function demo(block){
  const c=document.createElement('canvas');c.width=760;c.height=400;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#f4f2ed';ctx.fillRect(0,0,760,400);
  ctx.fillStyle='#144333';ctx.beginPath();ctx.roundRect(45,162,194,52,26);ctx.fill();
  ctx.fillStyle='#ffffff';ctx.font='700 20px "Hanken"';ctx.fillText('Shop now',68,194);
  ctx.strokeStyle='#ffffff';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(190,188);ctx.lineTo(212,188);
  ctx.moveTo(203,180);ctx.lineTo(212,188);ctx.lineTo(203,196);ctx.stroke();
  if(block){ctx.fillStyle='#e84809';ctx.fillRect(250,133,45,112)}
  await InPlace.load(c.toDataURL());
}
async function controlsScene(){
  const c=document.createElement('canvas'),w=c.width=840,h=c.height=510;
  const g=c.getContext('2d'),lines=[];
  g.fillStyle='#f9f5ec';g.fillRect(0,0,w,h);
  await document.fonts.ready;
  g.fillStyle='#153d32';g.font='700 44px "Hanken"';g.fillText('The field guide',64,80);
  g.font='500 20px "Hanken"';g.fillText('Find your next weekend walk.',65,116);
  for(const [i,text] of ['Trails','Map','Places'].entries()){
    const x=[65,313,544][i],y=[188,249,207][i],width=186;
    g.fillStyle=['#184e3d','#be4c20','#394983'][i];g.beginPath();g.roundRect(x,y,width,56,28);g.fill();
    g.fillStyle='#fff';g.font='700 22px "Hanken"';
    const len=Math.ceil(g.measureText(text).width),tx=Math.round(x+(width-len)/2);
    g.fillText(text,tx,y+36);
    const rect=[(tx+.1)/w,(y+18.1)/h,(len-.2)/w,21.8/h];
    lines.push({guess:text,guesses:[text],rect,words:[rect]});
  }
  await InPlace.load(c.toDataURL());
  Photo.install({lines});
}

async function softScene([s=1,light=false,labels=true,reverse=false,variation=0]=[]){
  const c=document.createElement('canvas'),w=324,h=614;
  c.width=w*s;c.height=h*s;
  const g=c.getContext('2d'),lines=[];
  g.scale(s,s);await document.fonts.ready;
  const base=light?'#f6f3ed':'#102f26',ink=light?'#102f26':'#eef5f1',quiet=light?'#6b746e':'#91a99a';
  g.fillStyle=base;g.fillRect(0,0,w,h);
  function shape(x,y,a,b,r,color,outline){
    g.beginPath();g.roundRect(x,y,a,b,r);
    if(color){g.fillStyle=color;g.fill()}
    if(outline){g.strokeStyle=outline;g.lineWidth=1;g.stroke()}
  }
  function label(t,x,y,k,color,weight=600){
    g.font=weight+' '+k+'px Hanken';g.fillStyle=color;g.fillText(t,x,y);
    const rect=[x/w,(y-k*.8)/h,g.measureText(t).width/w,k/h];
    lines.push({rect,guess:t,guesses:[t],words:[rect]});
  }
  const soft=light?'rgba(0,0,0,.047)':'rgba(255,255,255,.055)',edge=light?'rgba(0,0,0,.21)':'rgba(255,255,255,.24)';
  label('COVE   /   CITY GUIDE',25,31,11,quiet);
  label('This weekend',24,79,33,ink);
  const pad=24+variation;
  shape(pad+.5,102.5,323-pad*2,35,9,null,edge);
  g.strokeStyle=quiet;g.beginPath();g.arc(45,119,5,0,Math.PI*2);g.moveTo(49,123);g.lineTo(53,127);g.stroke();
  label('Coffee, music, markets…',62,124,12,quiet,500);
  shape(24.5,150.5,275,39,9,soft,edge);
  shape(reverse?164:28,154,132,32,6,ink);
  label('Deals',75,174,12,reverse?quiet:base);
  label('Businesses',199,174,12,reverse?base:quiet);
  shape(24.5,203.5,79,31,9,null,edge); label('Filters',46,224,13,ink);
  shape(122,203,96,32,8,soft); label('Nearby',149,224,13,ink);
  g.fillStyle=edge;g.fillRect(24,253,276,1);
  label('Local picks',24,291,22,ink);
  for(const i of [0,1]){
    const y=309+i*122;
    shape(24,y,276,108,12,ink);
    g.save();g.beginPath();g.roundRect(34,y+10,84,88,9);g.clip();
    const sky=g.createLinearGradient(34,y+10,106,y+99);
    sky.addColorStop(0,i?'#728bcc':'#efb67a');sky.addColorStop(1,i?'#eeae92':'#ab5d46');
    g.fillStyle=sky;g.fillRect(34,y+10,84,88);
    g.fillStyle='#fff1bd';g.beginPath();g.arc(86,y+39,15,0,Math.PI*2);g.fill();
    g.fillStyle=i?'#1c395a':'#833e31';g.beginPath();g.moveTo(34,y+80);g.lineTo(89,y+51);g.lineTo(118,y+65);g.lineTo(118,y+99);g.lineTo(34,y+99);g.fill();g.restore();
    label(i?'Sunset pier':'Terrace café',128,y+28,14,base,700);
    label(i?'Harbor walk':'Open garden',128,y+49,11,base,500);
    shape(242,y+12,46,20,10,base);label('PASS',253,y+26,9,ink);
    label('Save  +',247,y+91,11,base);
  }
  const png=c.toDataURL();
  await InPlace.load(png);
  if(labels)Photo.install({lines});
  return {png,lines};
}

async function glass([s=1,offset=0,day=false,flip=false,shade=0,faint=.16,wide=false]=[]){
  const canvas=document.createElement('canvas'),w=wide?1032:360,h=wide?850:374;
  canvas.width=w*s;canvas.height=h*s;
  const ctx=canvas.getContext('2d');
  ctx.scale(s,s);
  const ink=day?'#172539':'#f4f8fa',base=day?'#f6f4ef':'#112f39';
  const gradient=ctx.createLinearGradient(0,0,360,380);
  gradient.addColorStop(0,base);gradient.addColorStop(1,shade?(day?'#e6e3e5':'#183d48'):base);
  ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);
  const left=wide?330:0;ctx.translate(left+offset,offset);
  const tint=a=>'rgba('+(day?'0,0,0':'255,255,255')+','+a+')';
  function shape(x,y,a,b,r,fill,stroke){
    ctx.beginPath();ctx.roundRect(x,y,a,b,r);
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.lineWidth=.9;ctx.strokeStyle=stroke;ctx.stroke()}
  }
  function text(t,x,y,c=ink,sz=13){
    ctx.fillStyle=c;ctx.font='600 '+sz+'px system-ui';ctx.fillText(t,x,y);
  }
  text('City sessions',26,45,ink,27);
  shape(24,70,312,40,9,null,tint(faint));
  ctx.strokeStyle=tint(.54);ctx.beginPath();ctx.arc(43,89,5,0,2*Math.PI);ctx.moveTo(47,93);ctx.lineTo(51,97);ctx.stroke();
  text('Find a show…',61,95,tint(.55));
  shape(24,122,312,44,9,tint(.046),tint(faint));
  shape(flip?182:28,126,150,36,6,ink);
  text('Shows 42',71,149,flip?tint(.65):base);text('Venues 21',216,149,flip?base:tint(.65));
  shape(24,180,86,35,9,null,tint(faint));text('Sort by',42,202);
  shape(126,180,93,35,9,tint(.038));text('Genre',153,202);
  shape(24,242,312,40,9,null,tint(faint));
  ctx.fillStyle=tint(.3);ctx.fillRect(24,328,312,1);
  await InPlace.load(canvas.toDataURL());
  return {left,s,offset};
}

(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1130,height:870},offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.goto(url.pathToFileURL(path.resolve('dist/Try Field notes.html')).href);
  const f=await (await page.locator('#editor').elementHandle()).contentFrame();
  const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  const ctrl=id=>f.locator('#'+id),q=id=>f.locator('[data-quick='+id+']');
  const snap=key=>f.locator('body').screenshot({path:path.join(dest,key+'.png')});
  await ready();
  for(const blocked of [false,true]){
    await f.evaluate(demo,blocked);await ready();
    await f.evaluate(()=>Select.assign([{kind:'button',pill:true,name:'Shop',x:45,y:162,w:194,h:52}]));
    await q('style').click();
    await ctrl('phrase').fill('Shop the orange collection');
    await ctrl('hex-arrow').fill('#ffbd30');
    await ctrl('hex-tone').fill('#1e3456');
    await ctrl('pillWidth').selectOption('hug');await snap(blocked?'growth-blocked':'growth-open');
    if(blocked){
      assert(await ctrl('useStyle').isDisabled());await ctrl('pillWidth').selectOption('fixed');
      assert(await ctrl('useStyle').isEnabled());
    }
    await ctrl('useStyle').click();
    const result=await f.evaluate(async()=>{
      KD.validateCopy(snapshot());
      const b=current(),o=b.items.at(-1),img=picture(o.src);await img.decode();
      const box=Appearance.measurePill(img);
      const rendered=Appearance.render(img,o.design),r=rendered.getContext('2d');
      const dx=rendered.width-img.naturalWidth;
      const pixel=Array.from(r.getImageData(200-45+dx,26,1,1).data);
      const packet=await Review.packet();
      const preview=new Image();preview.src=rendered.toDataURL();await preview.decode();
      const ink=Appearance.measurePill(preview);
      return {width:o.w,x:o.x,box,ink,pixel,dx,instructions:packet.text};
    });
    console.log('Measured',JSON.stringify(result).slice(0,390));
    assert.equal(result.x,45);assert.equal(result.width,result.dx+194);
    assert(blocked?result.dx===0:result.dx>30);
    assert.deepEqual(result.pixel,[255,189,48,255]);
    assert(result.instructions.includes('#ffbd30')&&result.instructions.includes('Shop the orange collection'));
    assert.match(result.instructions,/Keep the original typeface/);
    assert.doesNotMatch(result.instructions,/Closest local preview/);
    if(!blocked){
      assert(Math.abs(result.ink.left-result.box.left)<=1);
      assert(Math.abs(result.ink.icon.gap-result.box.icon.gap)<=1);
      assert.equal(result.ink.icon.right-result.box.icon.right,result.dx);
    }
    await f.evaluate(()=>Select.assign([]));await snap(blocked?'button-fit':'button-hug');
    await f.evaluate(()=>step(false));assert.equal(await f.evaluate(()=>current().items.length),1);
    console.log('PASS  '+(blocked?'Growth stops, fixed fit and undo':'Hug preserves padding, arrow gap and its separate color'));
  }
  await f.evaluate(()=>{
    const list=[20,140,440].map((x,i)=>object('text','Caption',x,40+i*15,80,40,{text:'Item '+i}));
    edit(()=>current().items.push(...list));Select.assign(list);
  });
  await q('top').click();await q('horizontal').click();
  assert.deepEqual(await f.evaluate(()=>Select.members().map(o=>[o.x,o.y])),[[20,40],[230,40],[440,40]]);
  await f.evaluate(()=>step(false));assert.deepEqual(await f.evaluate(()=>current().items.slice(1).map(o=>o.x)),[20,140,440]);
  console.log('PASS  Align and distribute independent labels, then undo');
  await f.evaluate(()=>{
    const a=current().items[1];edit(()=>Object.assign(a,{font:'Hanken',weight:700,tracking:1.2,size:22,align:'center',fill:'#202d49'}));
    TypeEditor.open(a);
  });
  await ctrl('pickTextStyle').click();await ctrl('typeCancel').click();
  await f.evaluate(()=>TypeEditor.open(current().items[2]));
  await ctrl('useTextStyle').click();await ctrl('inlineType').fill('Breeze');
  await snap('type-transfer');await ctrl('typeDone').click();
  assert(await f.evaluate(()=>{
    const state=structuredClone(snapshot());KD.validateCopy(state);loadState(state);sync();
    const [,a,b]=current().items;
    return b.text==='Breeze'&&a.text==='Item 0'&&['font','weight','tracking','size','align','leading','fill'].every(k=>b[k]===a[k]);
  }));
  console.log('PASS  Pick and apply a type style, rewrite and reload');
  await f.evaluate(()=>Select.assign(current().items.slice(1)));
  await q('link').click();
  await f.evaluate(()=>Select.assign([current().items[3]]));await q('style').click();
  await ctrl('colorScope').selectOption('detach');await ctrl('useStyle').click();
  const beforeColors=await f.evaluate(()=>current().items.slice(1).map(o=>o.fill));
  await f.evaluate(()=>Select.assign([current().items[1]]));await q('style').click();
  await ctrl('colorScope').selectOption('linked');await ctrl('hex-ink').fill('#155560');
  await snap('linked-style');await ctrl('useStyle').click();
  const fills=()=>f.evaluate(()=>{KD.validateCopy(snapshot());return current().items.slice(1).map(o=>o.fill)});
  assert.deepEqual(await fills(),['#155560','#155560',beforeColors[2]]);
  await f.evaluate(()=>step(false));assert.deepEqual(await fills(),beforeColors);
  console.log('PASS  Linked color excludes detached labels and undo restores both');
  const host=page.locator('#editor'),dialog=f.locator('#layoutPreview');
  const mode=m=>dialog.locator('[data-mode='+m+']');
  const pos=async(x,y)=>{
    const b=await host.boundingBox();
    return f.evaluate(([x,y,u,v])=>[u+cam.x+(current().left+x)*cam.z,v+cam.y+(current().top+y)*cam.z],[x,y,b.x,b.y]);
  };
  const click=async(x,y)=>page.mouse.click(...await pos(x,y));
  const box=async(x,y,x2,y2)=>{
    await page.mouse.move(...await pos(x,y));await page.mouse.down();
    await page.mouse.move(...await pos(x2,y2),{steps:7});await page.mouse.up();
  };
  const group=()=>box(41,155,760,329);
  const kinds=()=>f.evaluate(()=>Select.members().map(o=>o.lift?.kind||o.kind));
  const docState=()=>f.evaluate(()=>JSON.stringify(snapshot()));
  const artwork=()=>f.evaluate(()=>{
    const b=InPlace.trialBoard(current())||current(),c=document.createElement('canvas');
    c.width=b.width;c.height=b.height;renderBoard(c.getContext('2d'),b,b.width);
    return c.toDataURL();
  });
  const close=async step=>{
    if(step==='escape')await page.keyboard.press('Escape');
    else await dialog.locator('[data-'+step+']').click();
    await dialog.waitFor({state:'hidden'});
  };
  const buttons=['button','button','button'];
  await f.evaluate(controlsScene);await ready();
  const original=await docState(),start=await artwork();
  await group();
  assert.deepEqual(await kinds(),buttons);
  await snap('selected');
  await q('layout').click();
  assert.equal(await artwork()===start,true);
  assert(await dialog.locator('[data-apply]').isDisabled());
  await mode('column').click();
  assert.equal(await f.evaluate(()=>InPlace.perform('done')),false);
  await f.evaluate(async()=>Promise.all(InPlace.trialBoard(current()).items.filter(o=>o.src).map(o=>picture(o.src).decode())));
  const column=await artwork();assert(column!==start);await snap('column');
  await mode('row').click();assert((await artwork())!==column);await snap('row');
  await mode('original').click();assert((await artwork())===start);
  await close('cancel');assert((await docState())===original);
  assert.deepEqual(await kinds(),buttons);
  await q('layout').click();await mode('row').click();
  await dialog.locator('[data-order]').click();
  await dialog.locator('input').press('ArrowRight');
  assert.equal(await dialog.locator('output').textContent(),'17 px');
  assert.deepEqual(await f.evaluate(()=>InPlace.trialBoard(current()).items.slice(1).map(o=>o.x)),[508,305,102]);
  const planned=await artwork();assert((await docState())===original);
  await close('apply');assert((await artwork())===planned);
  assert.equal(await f.evaluate(()=>doc.revision),JSON.parse(original).doc.revision+1);
  await f.evaluate(()=>{KD.validateCopy(snapshot());step(false)});
  assert((await artwork())===start);assert.equal(await f.evaluate(()=>current().items.length),1);
  console.log('PASS  Box selects three captured buttons, preview, reverse, gap, cancel, Apply and one Undo');
  await click(87,215);await q('multi').click();await click(337,278);await click(565,230);
  assert.deepEqual(await kinds(),buttons);
  await click(337,278);assert.deepEqual(await kinds(),buttons.slice(1));
  await q('layout').click();await mode('column').click();await close('escape');
  assert((await artwork())===start);assert.deepEqual(await kinds(),buttons.slice(1));
  await q('clear').click();assert.equal(await f.evaluate(()=>Select.multi),false);
  await page.frameLocator('#tools').locator('[data-id=inside]').click();await group();
  assert.deepEqual(await kinds(),['text','text','text']);
  await page.frameLocator('#tools').locator('[data-id=select]').click();
  await q('clear').click();
  console.log('PASS  Multi adds and removes without modifiers, Escape cancels, Inside selects lettering');
  await f.evaluate(()=>edit(()=>current().items.push(object('rect','Guard',380,152,30,25,{lock:true}))));
  await group();assert.deepEqual(await kinds(),buttons);
  await q('layout').click();await mode('column').click();
  assert(await dialog.locator('[data-apply]').isDisabled());
  assert.match(await dialog.locator('[role=status]').innerText(),/locked/i);
  await mode('row').click();assert(await dialog.locator('[data-apply]').isEnabled());
  await f.evaluate(()=>edit(()=>{current().name='Later edit'}));
  await dialog.locator('[data-apply]').click();
  assert(await dialog.locator('[data-apply]').isDisabled());await close('cancel');
  assert.deepEqual(await f.evaluate(()=>[current().name,current().items.length]),['Later edit',2]);
  console.log('PASS  Locked layer and changed revision block an unsafe trial');
  await f.evaluate(controlsScene);await ready();
  await page.mouse.move(...await pos(402,241));await page.mouse.wheel(0,-28);
  await f.waitForFunction(()=>Lens.factor>1);
  const camera=()=>f.evaluate(()=>[cam.x,cam.y,cam.z,Lens.factor]);
  const zoom=await camera();
  await group();assert.deepEqual(await kinds(),buttons);
  await q('layout').click();await mode('column').click();await close('cancel');
  assert.deepEqual(await camera(),zoom);
  await q('clear').click();
  await box(97,210,119,228);
  assert.equal(await f.evaluate(()=>current().items.length),2);
  await q('multi').click();await click(337,278);await click(565,230);
  assert.deepEqual(await kinds(),buttons);
  const mixed=await docState();
  const left=await f.evaluate(()=>Math.round((current().items[1].x+730-(186*3+16*2))/2));
  await q('layout').click();await mode('row').click();
  assert((await docState())===mixed);await close('apply');
  assert.deepEqual(await f.evaluate(()=>current().items.slice(1).map(o=>o.x)),[left,left+202,left+404]);
  await f.evaluate(()=>step(false));
  assert.equal(await f.evaluate(()=>current().items.length),2);
  assert.deepEqual(await camera(),zoom);
  console.log('PASS  Wheel zoom, mixed moved and captured buttons, layout and undo');
  for(const args of [[1],[2,true,true,true],[2,false,false,false,3]]){
    const s=args[0];
    await f.evaluate(softScene,args);await ready();
    const area=(...coords)=>box(...coords.map(v=>v*s));
    const press=(x,y)=>click(x*s,y*s);
    const geometry=()=>f.evaluate(s=>Select.members().map(o=>[o.unit||o.lift?.kind||o.kind,...[o.x,o.y,o.w,o.h].map(v=>Math.round(v/s))]),s);
    const original=await artwork();
    const undo=async()=>{
      await f.evaluate(()=>step(false));
      assert.equal(await f.evaluate(()=>current().items.length),1);
      assert(await artwork()===original);
    };
    const pad=24+(args[4]||0);
    for(const [x,y,expected] of [[140,120,['control',pad,102,324-2*pad,36]],
      [80,170,['tab',28,154,132,32]],[212,170,['tab',164,154,132,32]],
      [60,220,['control',24,203,80,32]],[169,221,['control',122,203,96,32]],
      [165,337,['card',24,309,276,108]],[59,470,['card',24,431,276,108]]]){
      await press(x,y);
      assert.deepEqual(await geometry(),[expected]);
      if(s===1)await snap('pick-'+x);
      await area(x,y,x+11,y+9);
      const info=await f.evaluate(()=>current().items.slice(1).map(o=>[o.lift.kind,o.lift.repair,o.x!==o.lift.x]));
      assert.deepEqual(info,[[expected[0]==='card'?'group':'button',false,true]]);
      await undo();
    }
    if(args[2]!==false){
      await page.frameLocator('#tools').locator('[data-id=inside]').click();
      await press(212,170);
      assert.equal((await geometry())[0][0],'text');
      await page.frameLocator('#tools').locator('[data-id=select]').click();
      await f.evaluate(()=>Select.assign([]));
    }
    console.log('PASS  Soft controls, independent tabs, whole cards, move, pixel Undo',args);
    const pair=()=>area(8,298,307,558);
    await pair();assert.deepEqual(await geometry(),[['card',24,309,276,108],['card',24,431,276,108]]);
    await q('shrinkGroup').click();
    const state=()=>f.evaluate(s=>current().items.slice(1).map(o=>[o.x/s,o.y/s,o.w/s,o.h/s]),s);
    const resized=await state();assert.equal(resized.length,2);
    for(const [x,y,w,h] of resized){assert(Math.abs(w-248.4)<.01&&Math.abs(h-97.2)<.01)}
    assert(Math.abs(resized[1][1]-resized[0][1]-109.8)<.01);
    assert.equal(await f.evaluate(()=>InPlace.busy()),false);
    await q('growGroup').click();
    assert.equal(await f.evaluate(()=>current().items.length),3);
    await f.evaluate(()=>step(false));
    assert.deepEqual(await state(),resized);
    await undo();
    await pair();await area(300,539,273,516);
    const scaled=await state();assert.equal(scaled.length,2);
    assert(scaled[0][2]<275&&Math.abs(scaled[0][2]/276-scaled[0][3]/108)<.0001);
    assert.equal(await f.evaluate(()=>InPlace.busy()),false);
    await snap('group-resize-'+s);
    await undo();
    await pair();await area(300,424,279,424);
    const stretched=await state();
    assert.equal(stretched.length,2);assert(stretched[1][2]<276&&Math.abs(stretched[0][3]-108)<.001);
    await undo();
    await pair();await area(250,370,258,390);
    const moved=await state();assert.equal(moved.length,2);
    assert(Math.abs(moved[1][1]-moved[0][1]-122)<.01);
    await undo();
    console.log('PASS  Two card move, +/−, proportional corner, edge stretch, one undo',args);
  }
  await f.evaluate(softScene,[1]);await ready();
  for(let i=0;i<12;i++){
    await box(10,297,312,554);
    assert.equal(await f.evaluate(()=>Select.members().length),2);
    await q('clear').click();
  }
  await box(10,297,312,554);
  await page.mouse.move(...await pos(160,344));await page.mouse.down();
  await page.mouse.move(...await pos(171,360),{steps:4});
  await f.evaluate(()=>art.releasePointerCapture(drag.pointerId));
  await page.mouse.move(...await pos(172,360));await page.mouse.up();
  assert.deepEqual(await f.evaluate(()=>[InPlace.busy(),current().items.length,Select.members().length]),[false,1,2]);
  await q('shrinkGroup').click();assert.equal(await f.evaluate(()=>current().items.length),3);
  await f.evaluate(()=>step(false));
  console.log('PASS  Repeated box selections and lost capture mid-drag recover without restarting');
  {
    const strip=id=>page.frameLocator('#tools').locator('[data-id='+id+']');
    const picked=()=>f.evaluate(()=>Select.members().map(o=>o.unit||o.lift?.kind||o.kind));
    const toolState=()=>f.evaluate(()=>[tool,!!drag,Select.multi,current().items.length]);
    await f.evaluate(glass,[1,.25]);await ready();
    const start=await artwork();
    await click(101,92);
    assert.deepEqual(await picked(),['control']);
    assert.equal(await f.locator('[data-picked]').textContent(),'Input field');
    await snap('faint-field');
    await strip('group').click();
    assert.equal(await strip('group').getAttribute('aria-pressed'),'true');
    await ctrl('selectionHint').waitFor({state:'visible'});
    await page.keyboard.press('Escape');
    assert.deepEqual(await picked(),['control']);
    assert.deepEqual(await toolState(),['select',false,false,1]);
    await strip('group').click();
    await box(12,306,50,318);
    assert.deepEqual(await picked(),['control']);
    assert.deepEqual(await toolState(),['select',false,false,1]);
    await strip('group').click();
    await page.mouse.move(...await pos(29,183));await page.mouse.down();
    await page.mouse.move(...await pos(218,218),{steps:6});
    assert.equal(await ctrl('selectionHint').textContent(),'2 layers');
    await snap('group-live');
    await page.mouse.up();
    assert.deepEqual(await picked(),['control','control']);
    assert.deepEqual(await toolState(),['select',false,false,1]);
    assert.equal(await strip('select').getAttribute('aria-pressed'),'true');
    await snap('group-ready');
    {
      const menu=f.locator('#layerChooser'),members=menu.locator('[data-member]'),apply=menu.locator('[data-keep]');
      await q('members').click();
      assert.equal(await members.count(),2);
      await members.first().hover();await members.first().click();await snap('group-choose');
      assert.equal(await apply.textContent(),'Keep 1 layer');
      await members.last().click();assert(await apply.isDisabled());
      await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
      assert.deepEqual(await picked(),['control','control']);assert.equal(await artwork(),start);
      await q('members').click();await members.first().click();await apply.click();
      await menu.waitFor({state:'hidden'});assert.deepEqual(await picked(),['control']);
      assert.equal(await artwork(),start);assert.equal(await f.evaluate(()=>current().items.length),1);
      await strip('group').click();await box(218,217,28,182);
      assert.deepEqual(await picked(),['control','control']);
    }
    await box(60,196,82,212);
    assert.deepEqual(await toolState(),['select',false,false,3]);
    await f.evaluate(()=>step(false));
    assert.equal(await artwork(),start);
    await strip('group').click();await box(218,217,28,182);
    assert.deepEqual(await picked(),['control','control']);
    await q('shrinkGroup').click();
    assert.deepEqual(await toolState(),['select',false,false,3]);
    await f.evaluate(()=>step(false));
    assert.equal(await artwork(),start);
    await click(60,196);assert.equal(await q('multi').textContent(),'Add more');
    await q('multi').click();assert.equal(await q('multi').textContent(),'Finish');
    await page.mouse.move(...await pos(162,196));
    await snap('adding');
    await click(162,196);assert.deepEqual(await picked(),['control','control']);
    await q('multi').click();assert.deepEqual(await toolState(),['select',false,false,1]);
    await strip('region').click();assert.match(await ctrl('selectionHint').textContent(),/pixels/);
    await box(12,28,176,52);
    assert.equal(await f.evaluate(()=>Select.members().length===1&&Select.members()[0].manual),true);
    await strip('select').click();await f.evaluate(()=>Select.assign([]));
    assert.equal(await artwork(),start);
    assert.deepEqual(errors,[]);
    console.log('PASS  Group over controls, live count, move, scale, Undo, Escape, no hit, Add more, Pixels');
    // A slightly inset drag should keep the two complete chips. Moving
    // from the gap should carry them, even after zooming or reversing.
    for(const z of [.8,1.6]){
      await f.evaluate(z=>{cam.fit=null;cam.z=z;cam.x=90-current().left*z;cam.y=85-current().top*z;paint()},z);
      for(const mode of ['group','select']){
        await f.evaluate(()=>Select.assign([]));
        await strip(mode).click();
        const corners=mode==='group'?[210,210,32,185]:[13,185,210,210];
        await box(...corners);
        assert.deepEqual(await picked(),['control','control'],mode+' at '+z);
        const before=await f.evaluate(()=>Select.members().map(o=>[o.x,o.y]));
        await box(118,197,138,212);
        const moved=await f.evaluate(()=>Select.members().map(o=>[o.x,o.y]));
        assert.equal(moved.length,2);
        moved.forEach(([x,y],i)=>{
          assert(Math.abs(x-before[i][0]-20)<2&&Math.abs(y-before[i][1]-15)<2);
        });
        await f.evaluate(()=>step(false));assert.equal(await artwork(),start);
      }
    }
    await strip('group').click();await box(16,172,221,246);
    assert.deepEqual(await picked(),['control','control'],'grazing the next field');
    await page.mouse.move(...await pos(118,197));await page.mouse.down();
    await page.mouse.move(...await pos(144,229),{steps:4});
    await page.keyboard.press('Escape');await page.mouse.up();
    assert.deepEqual(await picked(),['control','control']);assert.equal(await artwork(),start);
    assert.deepEqual(await toolState(),['select',false,false,1]);
    await q('shrinkGroup').click();assert.equal(await f.evaluate(()=>current().items.length),3);
    await f.evaluate(()=>step(false));assert.equal(await artwork(),start);
    await f.evaluate(()=>{cam.fit='board';sync()});
    console.log('PASS  Inset and reversed marquee, gap drag at two zooms, grazing, Escape, resize and undo');
    // A gradient is safe to estimate only when it continues across all four
    // sides. Preserve the untouched exterior and undo to the original frame.
    for(const args of [[1,.75,true,true],[2,.1,false,false,1],[2,.6,false,true,1,.12,true]]){
      const {s,left}=await f.evaluate(glass,args);await ready();
      const counts=await f.evaluate(({s,left})=>{
        const hits=[[130,90],[81,144],[211,144],[60,196],[175,196]].map(([x,y])=>
          Picker.candidate({x:(left+x)*s,y:y*s}));
        return hits.map(o=>o?.unit||o?.kind);
      },{s,left});
      assert.deepEqual(counts,['control','tab','tab','control','control']);
      const old=await artwork();
      await strip('group').click();
      await box((left+27)*s,183*s,(left+220)*s,218*s);
      assert.deepEqual(await picked(),['control','control']);
      await q('shrinkGroup').click();
      assert.equal(await f.evaluate(()=>current().items.length),3);
      assert(await f.evaluate(()=>current().items.slice(1).every(o=>!o.lift.repair)));
      await f.evaluate(()=>step(false));assert.equal(await artwork(),old);
    }
    const blocked=await f.evaluate(async()=>{
      const c=document.createElement('canvas');c.width=240;c.height=120;
      const g=c.getContext('2d');g.fillStyle='#112f39';g.fillRect(0,0,240,120);
      g.fillStyle='#273d41';g.fillRect(50,35,140,40);
      g.fillStyle='white';g.fillRect(95,28,4,75);
      await InPlace.load(c.toDataURL());
      await picture(current().items[0].src).decode();
      const a={x:50,y:35,w:140,h:40,kind:'button',unit:'control'};
      return Picker.makeCut(a,true).lift.repair;
    });
    assert.equal(blocked,true);
    await ready();
    const initial=await artwork();
    await f.evaluate(()=>Select.assign([
      {x:50,y:35,w:140,h:40,kind:'button',unit:'control'},
      {x:8,y:35,w:30,h:40,kind:'shape'}
    ]));
    await box(78,54,96,66);
    assert.equal(await artwork(),initial);
    assert.equal(await f.evaluate(()=>current().items.length),1);
    await q('members').click();
    assert.equal(await f.locator('#layerChooser .risky').count(),1);
    await snap('group-review-risk');
    await page.keyboard.press('Escape');await ctrl('layerChooser').waitFor({state:'hidden'});
    assert.equal(await artwork(),initial);
    await q('duplicate').click();
    assert(await f.evaluate(()=>current().items.length===3&&Select.members().length===2&&
      current().items.slice(1).every(o=>!o.lift&&o.src)));
    await f.evaluate(()=>step(false));assert.equal(await artwork(),initial);
    await f.evaluate(()=>step(true));
    await f.evaluate(()=>{Select.assign(current().items.slice(1));act('trash')});
    assert.equal(await f.evaluate(()=>current().items.length),1);
    await f.evaluate(()=>step(false));
    assert.equal(await f.evaluate(()=>current().items.length),3);
    await f.evaluate(()=>Select.assign([current().items[1]]));
    await page.keyboard.press('Backspace');
    assert.equal(await f.evaluate(()=>current().items.length),2);
    const prior=await f.evaluate(()=>{Select.assign([current().items[1]]);return current().items[1].x});
    await page.keyboard.press('ArrowRight');
    assert.equal(await f.evaluate(()=>current().items[1].x),prior+1);
    await f.evaluate(()=>{step(false);step(false);step(false)});
    assert.equal(await artwork(),initial);
    console.log('PASS  A surviving group member moves after its sibling is deleted');
    console.log('PASS  Blocked group move explains the risk, offers a safe copy, and undoes in one step');
    console.log('PASS  Fractional, shaded and resampled controls move as a set. A crossing line still requires repair.');
  }
  assert.deepEqual(errors,[]);await page.close();
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
