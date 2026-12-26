'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),url=require('node:url');
const folder=process.env.PHOTO_EXAMPLES||'evidence';
const base=n=>fs.readFileSync(n).toString('base64');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 for(const name of ['can','home','canChat','homeChat']){
  const chat=name.endsWith('Chat'),can=name.startsWith('can');
  const w=chat?2680:1536,h=chat?1680:1024;
  const file=path.resolve(folder,name+'.png'),dest=path.resolve('evidence/Example-'+name+'.html');
  const render=fs.readFileSync('Try Precision.html','utf8')
    .replace(base('native/Landscape.png'),()=>base(file)).replace('1024/620',w+'/'+h)
    .replace('Landscape example','Soda mockup').replace('*1.65','*'+(w/h).toFixed(4))
    .replace('Click a layer or drag with <b>Group</b> to select several. Drag a corner to resize, then choose <b>Done</b>.','Select the lettering or the can. Scroll over a detail to zoom in or out.')
    .replace("el('original').src);",()=>"el('original').src); e.Photo.install("+fs.readFileSync(file+'.json','utf8')+");");
  fs.writeFileSync(dest,render);
  const page=await browser.newPage({viewport:{width:1150,height:888}});
  page.setDefaultTimeout(4600);
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(String(e))});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.goto(url.pathToFileURL(dest).href,{timeout:30000});
  const f=await (await page.locator('#editor').elementHandle()).contentFrame();
  await f.waitForFunction(()=>InPlace.active()&&Picker.status().status!=='searching');
  const bar=page.frameLocator('#tools'),btn=id=>bar.locator('[data-id='+id+']'),q=id=>f.locator('[data-quick='+id+']');
  const box=await page.locator('#editor').boundingBox(),mouse=page.mouse;
  const pos=(x,y)=>[box.x+box.width*(chat?(280+x*780)/1340:x),box.y+box.height*(chat?(148+y*520)/840:y)];
  const pick=async()=>f.evaluate(()=>Select.members().map(a=>[a.photo||a.lift?.kind||a.kind,Math.round(a.x),Math.round(a.y),Math.round(a.w),Math.round(a.h)]));
  const log=async key=>console.log(name,key,await pick());
  const drag=async([x,y],dx,dy)=>{await mouse.move(x,y);await mouse.down();await mouse.move(x+dx,y+dy,{steps:9});await mouse.up()};
  const emblem=can?pos(.50,.332):pos(.723,.313);
  await mouse.click(...emblem);await log('emblem');
  await page.screenshot({path:'evidence/'+name+'-emblem.png'});
  assert(await f.evaluate(()=>{
    const a=Select.members()[0];
    if(a?.photo!=='detail')return false;
    const obj=Picker.makeCut(a,true);
    return obj?.lift.detail&&Photo.occupied(obj.lift,.5,.5,current().capture.scale)&&
      !Photo.occupied(obj.lift,0,0,current().capture.scale)&&Select.layersAt(a).hits.some(t=>t.photo==='subject');
  }),'A printed mark must have its own mask and a route back to the can');
  await f.evaluate(()=>Select.assign([]));
  const logo=can?pos(.49,.462):pos(.72,.412);
  await mouse.click(...logo);await log('logo');
  await page.screenshot({path:'evidence/'+name+'-logo.png'});
  assert.equal((await pick())[0]?.[0],'word');
  await q('style').click();
  await f.locator('#hex-ink').fill('#224422');
  await f.locator('#useStyle').click();
  assert(await f.evaluate(()=>current().items.some(o=>o.design?.ink==='#224422'&&!o.design.label)));
  await page.screenshot({path:'evidence/'+name+'-tinted.png'});
  if(name==='home'){
    // The transparent top of Sway's cut overlaps the sun. Real ink does
    // not. It must stay possible to pick either after transforming the can.
    await mouse.click(...emblem);
    assert.equal((await pick())[0]?.[0],'detail');
    assert(await f.evaluate(()=>{
      const a=Select.members()[0],letter=current().items[1].lift,mark=Picker.makeCut(a,true).lift;
      return a.y+a.h>letter.y&&Photo.disjoint(a,letter)&&!Photo.disjoint(a,{...mark,kind:'text'});
    }));
    const body=pos(.728,.595);
    await mouse.click(...body);
    await q('larger').click();await q('larger').click();
    await drag(body,-13,-5);
    const mapped=async(u,v)=>pos(...await f.evaluate(([u,v])=>{
      const p=current().items[1],s=p.lift;
      return [(p.x+(u*1536-s.x)*p.w/s.w)/1536,(p.y+(v*1024-s.y)*p.h/s.h)/1024];
    },[u,v]));
    await mouse.click(...await mapped(.723,.313));
    assert.equal((await pick())[0]?.[0],'detail');
    assert(await f.evaluate(()=>{
      const [,p,logo]=current().items,child=Picker.makeCut(Select.members()[0],true);
      return child?.lift.parentId===p.id&&logo.lift.parentId===p.id&&Math.abs(p.w/p.lift.w-1.2)<.01;
    }));
    await mouse.click(...await mapped(.72,.412));
    assert(await f.evaluate(()=>Select.members()[0]?.id===current().items[2].id));
    for(let i=0;i<3;i++)await btn('undo').click();
    assert(await f.evaluate(()=>current().items.length===2&&current().items[1].design?.ink==='#224422'));
    console.log('PASS  Sway sun and logo remain distinct through 120% resize and drag');
  }
  if(name==='can'){
    assert(await f.evaluate(()=>{
      edit(duplicate);
      KD.validateCopy(snapshot());
      const items=current().items;
      return items.length===3&&items[2].design?.ink==='#224422'&&!items[2].lift;
    }));
    await btn('undo').click();
    await mouse.click(...logo);
    await q('edit').click();
    await f.locator('#inlineType').fill('Zest');
    await f.locator('#typeDone').click();
    assert(await f.evaluate(()=>current().items.some(o=>o.text==='Zest'&&o.fill==='#224422'&&!o.design)));
    await btn('undo').click();
    console.log('PASS  Duplicate or rewrite styled logo and undo');
  }
  await btn('undo').click();await mouse.click(...logo);
  await q('subject').click();await log('parent');
  assert.equal((await pick())[0]?.[0],'subject');
  await q('style').click();
  await f.locator('#hex-tone').fill('#734fad');
  await f.locator('#useStyle').click();
  assert(await f.evaluate(()=>{
    KD.validateCopy(snapshot());
    return current().items.some(o=>o.design?.mode==='object'&&o.design.tone==='#734fad'&&o.lift.photoMask);
  }));
  await page.screenshot({path:'evidence/'+name+'-recolored.png'});
  await btn('undo').click();await mouse.click(...logo);
  await drag(logo,0,chat?9:15);
  await log('move');await page.screenshot({path:'evidence/'+name+'-moved.png'});
  const packet=await f.evaluate(async()=>{
    const o=current().items.find(o=>o.lift);
    if(!o?.lift.photoMask||o.lift.repair)throw Error('Missing isolated mask');
    KD.validateCopy(snapshot());return Review.packet();
  });
  assert(packet.text.includes('lettering')&&packet.image.startsWith('data:image/png;base64,'));
  fs.writeFileSync('evidence/'+name+'-result.png',Buffer.from(packet.image.split(',')[1],'base64'));
  await btn('undo').click();
  assert(await f.evaluate(()=>current().items.length===1));
  const body=can?pos(.5,.702):pos(.728,.595);
  await mouse.click(...body);await log('body');
  assert.equal((await pick())[0]?.[0],'subject');
  await drag(body,45,0);
  assert(await f.evaluate(()=>current().items.some(o=>o.lift?.photoMask&&o.lift.kind==='image')));
  await page.screenshot({path:'evidence/'+name+'-object.png'});
  if(!can){
    // Same physical features in a standalone image and in a scaled chat image.
    const fruit=pos(.536,.60),leaf=pos(.915,.65);
    const before=await f.evaluate(()=>current().items[1].src);
    await mouse.click(...fruit);await log('fruit');
    assert.equal((await pick())[0]?.[0],'subject');
    const size=(await pick())[0],width=chat?1560:1536,height=chat?1040:1024;
    assert(size[3]>width*.13&&size[3]<width*.22&&size[4]>height*.205&&size[4]<height*.27);
    await drag(fruit,-58,-52);
    const check=async count=>f.evaluate(({count,before})=>{
      KD.validateCopy(snapshot());
      const items=current().items;
      return items.length===count+1&&items[1].src===before&&items.slice(1).every(o=>o.lift?.photoMask&&o.lift.kind==='image');
    },{count,before});
    assert(await check(2));
    await page.screenshot({path:'evidence/'+name+'-fruit.png'});
    await btn('undo').click();
    assert(await check(1));
    await btn('undo').click();
    await mouse.click(...leaf);await log('leaf');
    assert.equal((await pick())[0]?.[0],'subject');
    const boxLeaf=(await pick())[0];
    assert(boxLeaf[3]>width*.055&&boxLeaf[3]<width*.21&&boxLeaf[4]<height*.17);
    await drag(leaf,5,-54);
    assert(await f.evaluate(()=>current().items.length===2&&!!current().items[1].lift?.photoMask));
    await page.screenshot({path:'evidence/'+name+'-leaf.png'});
    await btn('undo').click();
    assert(await f.evaluate(()=>current().items.length===1));
    await mouse.click(...pos(.43,.15));
    assert(!(await pick()).some(o=>o[0]==='subject'));
    console.log('PASS  Neighboring fruit, leaf, original can, empty sky, undo',name);
  }else await btn('undo').click();
  if(!can){
    const headline=pos(.21,.265);
    await mouse.click(...headline);await log('headline');assert.equal((await pick())[0]?.[0],'word');
    await q('edit').click();
    await f.locator('#inlineType').fill('Breezy');
    await f.locator('#typeDone').click();
    assert(await f.evaluate(()=>current().items.some(o=>o.text==='Breezy'&&o.lift.photoMask)));
    await btn('undo').click();
  }
  if(chat){
    await mouse.click(box.x+box.width*.34,box.y+box.height*.134);await log('chat text');
    assert.equal((await pick())[0]?.[0],'word');
  }
  if(!can){
    await f.evaluate(()=>Select.assign([]));
    await mouse.click(...pos(.0515,.667));await log('rendered button');
    assert.equal((await pick())[0]?.[0],'button');
    assert(await f.evaluate(()=>{
      const a=Select.members()[0],item=Picker.makeCut(a,true);
      return a.rounded&&item.lift.grid&&!item.lift.repair&&!Surfaces.within(a,{x:a.x+1,y:a.y+1});
    }),'Isolate the rounded control on a mildly shaded background');
    await q('style').click();
    assert(await f.locator('#hex-arrow').isVisible(),'The arrow must remain separate');
    await f.locator('#hex-arrow').fill('#ffbb44');
    await f.locator('#hex-tone').fill('#1e3456');
    await f.locator('#phrase').fill('Shop Berry Soda');
    await f.locator('#useStyle').click();
    assert(await f.evaluate(()=>{
      KD.validateCopy(snapshot());
      const a=current().items[1];
      return a.design?.label==='Shop Berry Soda'&&a.design.arrow==='#ffbb44'&&a.design.tone==='#1e3456';
    }));
    await q('clear').click();
    await page.screenshot({path:'evidence/'+name+'-pill.png'});
    const packet=await f.evaluate(()=>Review.packet());
    assert(packet.text.includes('Shop Berry Soda')&&packet.text.includes('#ffbb44'));
    await btn('undo').click();
    assert(await f.evaluate(()=>current().items.length===1));
    console.log('PASS  Shaded mockup pill, fill, arrow, rename, export and undo',name);
  }
  await mouse.move(...logo);await mouse.wheel(0,-100);
  await f.waitForFunction(()=>Lens.factor>1);
  await mouse.wheel(0,150);await f.waitForFunction(()=>Lens.factor===1);
  assert.deepEqual(errors,[]);
  console.log('PASS  Sway photo pointer input',name);
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
