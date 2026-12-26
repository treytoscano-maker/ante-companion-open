'use strict';
// The application only sees the flat image and simulated Vision text.
// Keep a clean plate here so exported pixel errors are measurable.
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const {pathToFileURL}=require('node:url'),path=require('node:path');
async function fixture({scale,empty=false,rows=false,mark=false}){
  const w=720,h=420,canvas=document.createElement('canvas'),lines=[];
  canvas.width=w*scale;canvas.height=h*scale;
  const p=canvas.getContext('2d'),pixels=p.createImageData(canvas.width,canvas.height);
  for(let v=0,j=0;v<canvas.height;v++)for(let u=0;u<canvas.width;u++,j+=4){
    const axis=rows?v:u;
    const c=v<120*scale?28:Math.round(31+Math.sin(axis/(31*scale))*14+(axis/scale+w*.2)*.054);
    pixels.data.set([c,c+5,c+12,255],j);
  }
  p.putImageData(pixels,0,0);p.scale(scale,scale);
  const box=(l,t,r,b,guess)=>lines.push({rect:[l/w,t/h,r/w,b/h],words:[],guess});
  if(mark){p.fillStyle='#cb5a62';p.fillRect(110,205,1,4)}
  if(!empty){
    p.fillStyle='#f6f6f6';for(let k=0;k<3;k++)p.fillRect(123,51+k*6,22-4*k,2);
    box(120,48,25,20,'=');
    p.fillStyle='rgb(36,41,48)';p.beginPath();p.roundRect(364,46,42,22,11);p.fill();
    p.fillStyle='white';p.beginPath();p.arc(375,57,9,0,Math.PI*2);p.fill();
    p.strokeStyle='white';p.lineWidth=1;p.beginPath();p.roundRect(78.5,201.5,187,43,21.5);p.stroke();
    p.font='bold 15px Arial';p.textAlign='center';p.fillText('DISCOVER',172,228);
    const len=p.measureText('DISCOVER').width;
    box(172-len/2,215,len,16,'DISCOVER');
  }
  await window.adoptSample(canvas,scale);
  Photo.install({lines});
  window.clean=pixels.data;window.reference=p.getImageData(0,0,canvas.width,canvas.height).data;
}
// With no DOM, the white bar looks like one long button whose label
// spans every mark. The field has its own frame and the other icons do not.
async function header(){
  const canvas=document.createElement('canvas'),w=720,h=420;
  canvas.width=w;canvas.height=h;
  const c=canvas.getContext('2d');
  c.fillStyle='#264361';c.fillRect(0,0,w,h);
  c.fillStyle='#ffffff';c.fillRect(22,26,676,68);
  c.fillStyle='#f0f0f0';c.fillRect(360,42,170,36);
  c.fillStyle='#202020';c.font='16px sans-serif';c.fillText('Search',402,65);
  c.lineWidth=2;c.beginPath();c.arc(378,58,7,0,2*Math.PI);c.moveTo(383,63);c.lineTo(389,69);c.stroke();
  for(let k=0;k<3;k++)c.fillRect(44,52+6*k,22,2);
  c.beginPath();c.arc(586,60,9,0,2*Math.PI);c.stroke();
  c.strokeRect(616,51,18,18);
  for(const y of [156,196,236]){
    c.fillStyle='#304c6c';c.beginPath();c.roundRect(342,y,48,24,12);c.fill();
    c.fillStyle='white';c.beginPath();c.arc(y===196?378:354,y+12,9,0,Math.PI*2);c.fill();
  }
  if(!await InPlace.load(canvas.toDataURL()))throw Error('Header was not adopted');
  Photo.install({lines:[{rect:[402/w,52/h,54/w,16/h],words:[],guess:'Search'}]});
}
// A pale, floating button casts a shadow across a section boundary.
function checkShadow(s){
  const sample=Backdrop.make(100*s,100*s),c=sample.getContext('2d');
  c.scale(s,s);c.fillStyle='white';c.fillRect(0,0,100,100);
  c.fillStyle='rgb(224,208,193)';c.fillRect(0,77,100,23);
  c.fillStyle='rgba(0,0,0,.08)';c.beginPath();c.arc(50,50,29,0,Math.PI*2);c.fill();
  c.fillStyle='rgb(236,236,236)';c.beginPath();c.arc(50,50,25,0,Math.PI*2);c.fill();
  const frame={x:20,y:20,w:60,h:60,kind:'button',signal:'disk',halo:5};
  const img={naturalWidth:sample.width,naturalHeight:sample.height};
  Object.assign(sample,img);
  const edge=Backdrop.floating(sample,frame,s);
  if(!edge)return false;
  const {pixels,mask,w}=edge;
  frame.scene={mode:'photo',stencil:Photo.encode(mask)};
  const patch=Backdrop.fill(sample,frame,s,mask);
  const gap=4*(57*s*w+30*s);
  const outside=4*(30*s*w+2*s);
  if(!patch||patch[gap]!==224||patch[gap+1]!==208||patch[gap+2]!==193||
     patch[gap+3]!==255||patch[outside]!==255||pixels[3]||pixels[gap+3]<14||
     pixels[gap+3]>25||pixels[gap]||pixels[gap+1]||pixels[gap+2])return false;
  c.fillStyle='blue';c.fillRect(17,40,3,8);
  return !Backdrop.floating(sample,frame,s);
}
async function exercise(browser,scale){
  const page=await browser.newPage({viewport:{width:1220,height:860},offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Unexpected external request')});
  await page.goto(pathToFileURL(path.resolve('Try Precision.html')).href);
  const host=page.locator('#editor'),f=await(await host.elementHandle()).contentFrame();
  const ready=()=>f.waitForFunction(()=>InPlace.active()&&Picker.status().status==='ready');
  const pos=async(x,y)=>{
    const b=await host.boundingBox();
    const [u,v]=await f.evaluate(([x,y])=>[cam.x+(current().left+x)*cam.z,cam.y+(current().top+y)*cam.z],[x,y]);
    return [b.x+u,b.y+v];
  };
  const pointer=async(method,x,y)=>page.mouse[method](...await pos(x,y));
  const clear=()=>f.evaluate(()=>Select.assign([]));
  const state=()=>f.evaluate(()=>{
    const a=Select.members()[0];
    return a&&{kind:a.kind,signal:a.signal,box:[a.x,a.y,a.w,a.h],label:!!a.label,photo:a.photo,arc:a.arc,outlined:a.outlined};
  });
  await ready();assert(await f.evaluate(checkShadow,scale),'shadow and boundary separation');
  await f.evaluate(()=>{
    window.adoptSample=async(canvas,scale)=>{
      const decode=Capture.decode;
      try{
        // Simulate native @2x metadata for the PNG file adapter.
        if(scale===2)Capture.decode=async(...args)=>{
          const frame=await decode(...args);
          Object.assign(frame.metadata,{scale,width:canvas.width/scale,height:canvas.height/scale});
          return frame;
        };
        if(!await InPlace.load(canvas.toDataURL()))throw Error('Test board was not adopted');
      }finally{Capture.decode=decode}
    };
  });
  const strokes=await f.evaluate(s=>{
    const found=[],words=[{photo:'word',x:76,y:32,w:30,h:14}];
    const img=Backdrop.make(184*s,78*s),c=img.getContext('2d',{willReadFrequently:true});
    Object.assign(img,{naturalWidth:img.width,naturalHeight:img.height});
    const box={x:18,y:18,w:146,h:42,kind:'button',unit:'control',measuredFrame:true,outlined:true,closed:true};
    for(const width of [1,2,3]){
      for(let i=0;i<img.width;i++){
        const g=22+Math.floor(i/(s*2));
        c.fillStyle='rgb('+g+','+(g+14)+','+(g+8)+')';c.fillRect(i,0,1,img.height);
      }
      const a={...box,rimWidth:width},original=c.getImageData(18*s,18*s,146*s,42*s).data;
      c.lineWidth=s*width;c.strokeStyle=c.fillStyle='#fff';
      c.strokeRect((18+width/2)*s,(18+width/2)*s,(146-width)*s,(42-width)*s);
      for(const x of [76,86,96])c.fillRect(x*s,32*s,6*s,14*s);
      const source=c.getImageData(18*s,18*s,146*s,42*s).data;
      const lift=Backdrop.outline(img,a,s,words);
      if(!lift)return found;
      a.scene={mode:'photo',stencil:Photo.encode(lift.mask)};
      const patch=Backdrop.fill(img,a,s,lift.mask);
      if(!patch)return found;
      for(let i=0;i<lift.mask.length;i++){
        const p=i*4,on=original[p]!==source[p];
        if(on!==!!lift.mask[i]||lift.pixels[p+3]!==255*Number(on))return found;
        if(on&&original.subarray(p,p+4).some((v,k)=>v!==patch[p+k]))return found;
      }
      c.fillStyle='#224455';c.fillRect(18*s,38*s,1,1);
      if(Backdrop.outline(img,a,s,words))return found;
      found.push(width);
    }
    return found;
  },scale);
  assert.deepEqual(strokes,[1,2,3],'Only the native border and letters move. A broken rim must fail.');
  const detached=await f.evaluate(async s=>{
    const line={x:20,y:26,w:43,h:16,text:'HI →'},a={...line,line,photo:'word',w:21,text:'HI'};
    const b={...a,x:49,w:14,text:'→'},other={x:85,y:18,w:82,h:32,unit:'control',kind:'button'};
    const samples=[];
    for(const [size,ramp] of [[0,false],[2,false],[4,false],[0,true],[4,true]]){
      const draw=n=>{
        const c=Backdrop.make(370*n,216*n).getContext('2d');c.scale(n,n);
        c.fillStyle='#f9f8f5';c.fillRect(0,0,370,216);
        if(ramp)for(let x=0;x<100;x++){
          const v=239-Math.floor(x/3);
          c.fillStyle='rgb('+[v,v,v].join()+')';c.fillRect(x,0,1,216);
        }
        c.fillStyle='#1b1d20';
        for(const x of [20,30,38])c.fillRect(x,26,3,16);
        c.fillRect(23,33,7,2);c.fillRect(49,33,14,2);
        for(let i=0;i<6;i++)for(const y of [28+i,39-i])c.fillRect(56+i,y,2,1);
        c.fillRect(other.x,other.y,other.w,other.h);
        if(!ramp)c.fillStyle='#d11d0d';
        c.fillRect(45-size/2,27,size,size);
        return c;
      };
      const ctx=draw(1),img=draw(s).canvas;
      Object.assign(img,{naturalWidth:img.width,naturalHeight:img.height});
      const [target]=AnteRows.actionLabels([a,b,other],o=>o.text,box=>({...box,
        data:ctx.getImageData(box.x,box.y,box.w,box.h).data}));
      if(!target)return samples;
      await window.adoptSample(img,s);
      const picked=Picker.makeCut(target,true,true);
      if(!picked)return samples;
      if(ramp){
        samples.push([picked.lift.repair,!!picked.lift.matte]);continue;
      }
      if(!picked.lift.wordGaps||picked.lift.repair)return samples;
      const layer=AnteMatte.render(img,picked.lift,s,picked.lift.matte);
      if(!layer)return samples;
      const fg=new Image();fg.src=layer.url;await fg.decode();
      const w=target.w*s,h=target.h*s,ink=Backdrop.make(w,h).getContext('2d');
      ink.drawImage(fg,0,0);
      const alpha=ink.getImageData(0,0,w,h).data;
      const fill=layer.patch.getContext('2d').getImageData(0,0,w,h).data;
      let moved=0,bad=0;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=4*(y*w+x),u=x+s*target.x,v=y+s*target.y;
        const dot=u>=(45-size/2)*s&&u<(45+size/2)*s&&v>=27*s&&v<(27+size)*s;
        if(alpha[i+3])moved++;
        if((dot&&alpha[i+3])||(dot?[209,29,13,255]:[249,248,245,255]).some((n,k)=>fill[i+k]!==n))bad++;
      }
      samples.push([moved,bad]);
    }
    return samples;
  },scale);
  assert.deepEqual(detached,[...Array(3).fill([206*scale*scale,0]),[false,true],[true,false]],
    'Keep the gap clear on solid paper and pause only the occupied ramp');
  const marks=await f.evaluate(async s=>{
    const samples=[];
    for(const ramp of [false,true]){
      const img=Backdrop.make(370*s,216*s),c=img.getContext('2d');c.scale(s,s);
      for(let u=0;u<370;u++){
        const v=ramp?25+Math.floor(u/4):40;
        c.fillStyle='rgb('+[v,v,v].join()+')';c.fillRect(u,0,1,216);
      }
      c.fillStyle='#2168f3';c.fillRect(24,32,28,28);
      c.fillStyle='#fff';
      for(let x=59;x<127;x+=9)c.fillRect(x,39,6,14);
      await window.adoptSample(img,s);
      const rowLabel={x:24,y:32,w:104,h:28};
      const cut=Picker.makeCut({x:23,y:31,w:106,h:30,rowLabel,unit:'navigation',
        kind:'group',name:'Wordmark',wholeInk:true},true,true);
      if(!cut)return samples;
      if(ramp){samples.push(cut.lift.repair);continue}
      const fg=new Image();fg.src=cut.src;await fg.decode();
      const ink=Backdrop.make(fg.width,fg.height).getContext('2d');
      ink.drawImage(fg,0,0);
      const d=ink.getImageData(s,s,28*s,28*s).data;
      let pigment=0;
      for(let i=0;i<d.length;i+=4)if(d[i+2]-d[i]>100&&d[i+3])pigment++;
      samples.push([cut.lift.matte,pigment]);
    }
    return samples;
  },scale);
  assert.deepEqual(marks,[['flatMark',28*28*scale*scale],true],
    'Preserve every colored pixel and refuse a monochrome substitution on a ramp');
  const foreign=await f.evaluate(async s=>{
    const box={x:16,y:16,w:148,h:38,kind:'button',unit:'control'},w=box.w*s;
    const img=document.createElement('canvas');img.width=180*s;img.height=70*s;
    const c=img.getContext('2d'),words=[{x:80,y:27,w:24,h:16,photo:'word'}];
    const rows=[];
    for(const dark of [false,true])for(const tone of [4,22,26,31,38]){
      const color=v=>'rgb('+[v,v,v].join(',')+')',level=v=>dark?255-v:v;
      const paper=x=>level(35+Math.floor(x/(2*s)));
      for(let x=0;x<img.width;x++){c.fillStyle=color(paper(x));c.fillRect(x,0,1,img.height)}
      c.fillStyle=c.strokeStyle=color(level(244));c.lineWidth=s;
      c.strokeRect(16.5*s,16.5*s,147*s,37*s);
      for(const x of [80,88])c.fillRect(x*s,27*s,4*s,16*s);
      c.fillRect(81*s,33*s,9*s,2*s);
      c.fillRect(100*s,27*s,4*s,16*s);
      const mark=105*s;
      c.fillStyle=color(paper(mark)+(dark?-tone:tone));c.fillRect(mark,28*s,1,14*s);
      const raw=new Image();raw.src=img.toDataURL();await raw.decode();
      const q=Backdrop.outline(raw,box,s,words);
      if(!q){rows.push({tone,dark,declined:true});continue}
      const removed=Backdrop.fill(raw,{...box,scene:{mode:'photo',stencil:Photo.encode(q.mask)}},s,q.mask);
      let taken=0;
      for(let y=12*s;y<26*s;y++){
        const i=y*w+mark-16*s;
        if(q.mask[i]||q.pixels[4*i+3]||removed[4*i+3])taken++;
      }
      rows.push({tone,dark,taken,ink:q.mask[18*s*w+85*s]});
    }
    return rows;
  },scale);
  assert(foreign.every(o=>o.taken===0&&o.ink),JSON.stringify(foreign));
  console.log('PASS Separate one-pixel rules remain outside the source repair and moved ink at',scale);
  for(const mark of [false,true]){
    await f.evaluate(fixture,{scale,rows:true,mark});await ready();
    const report=await f.evaluate(()=>{
      const b=current(),s=b.capture.scale,img=picture(b.items[0].src);
      const target=Picker.candidate({x:172,y:222});
      const result=Backdrop.outline(img,target,s,Photo.candidates());
      if(!result)return {declined:true};
      const patch=Backdrop.fill(img,{...target,scene:{mode:'photo',stencil:Photo.encode(result.mask)}},s,result.mask);
      let worst=0,changedNeighbors=0,markLifted=0;
      for(let j=0;j<result.mask.length;j++){
        const u=target.x*s+j%result.w,v=target.y*s+Math.floor(j/result.w),p=4*(v*img.naturalWidth+u);
        if(u>=110*s&&u<111*s&&v>=205*s&&v<209*s&&result.mask[j])markLifted++;
        for(let k=0;k<3;k++){
          const next=result.mask[j]?patch[4*j+k]:reference[p+k];
          if(reference[p+k]===clean[p+k]&&next!==reference[p+k])changedNeighbors++;
          worst=Math.max(worst,Math.abs(next-clean[p+k]));
        }
      }
      return {worst,changedNeighbors,markLifted};
    });
    if(mark)assert(report.declined||!report.markLifted);
    else assert(!report.declined&&report.worst<=2&&!report.changedNeighbors,JSON.stringify(report));
  }
  await f.evaluate(fixture,{scale});await ready();
  await f.evaluate(()=>{
    const move=Picker.move;
    Picker.move=function(p,o,hit){
      const result=move(p,o,hit);
      window.previewed=result&&hit?[hit.x,hit.y,hit.w,hit.h]:null;return result;
    };
    window.original=JSON.stringify(current());
  });
  const check=async(x,y)=>{
    await pointer('move',x,y);
    const hover=await f.evaluate(()=>window.previewed);
    await pointer('click',x,y);
    const a=await state();assert(a,'no control under the cursor');assert.deepEqual(a.box,hover);
    assert(await f.evaluate(()=>JSON.stringify(current())===window.original));return a;
  };
  for(const z of [.74,1.35]){
    await clear();await f.evaluate(z=>zoom(z),z);
    const menu=await check(131,57);
    assert(['bars','menu','tight'].includes(menu.signal),JSON.stringify(menu));
    const track=await check(376,56);
    assert.equal(track.signal,'switch',JSON.stringify(track));
    assert(Math.abs(track.box[2]-42)<=1);
    const pill=await check(173,223);
    assert(pill.label&&pill.arc&&pill.outlined,JSON.stringify(pill));
    assert.deepEqual(pill.box,[78,201,188,44]);
  }
  await clear();await pointer('dblclick',130,56);
  assert(await f.evaluate(()=>!inlineLayer),'a menu must not enter false OCR');
  await f.evaluate(()=>Picker.act('reject'));
  assert(!await f.evaluate(()=>Picker.candidate({x:130,y:56})?.signal));
  await clear();await f.evaluate(()=>setTool('inside'));
  await pointer('click',172,222);
  assert.equal((await state())?.photo,'word');
  await clear();await f.evaluate(()=>setTool('select'));
  await pointer('dblclick',172,222);await f.waitForFunction(()=>!!inlineLayer);
  await page.keyboard.press('Escape');await f.waitForFunction(()=>!inlineLayer);
  await clear();
  const [x,y]=await pos(172,222),[u,v]=await pos(450,260);
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(u,v,{steps:6});await page.mouse.up();
  const metrics=await f.evaluate(async()=>{
    const b=current(),o=b.items[1],s=b.capture.scale;
    if(!o?.lift?.scene?.stencil)throw Error('Outline move needs a stencil '+JSON.stringify([o?.lift?.scene?.mode,o?.lift?.matte,Picker.pending?.name]));
    const a=o.lift,img=picture(o.src);await img.decode();
    const {w,h,mask}=Backdrop.mask({...a,photoMask:a.scene.stencil},s);
    const layer=Backdrop.read(img,0,0,w,h).data;
    const packet=await Review.packet(),merged=new Image();merged.src=packet.image;await merged.decode();
    const W=b.capture.pixelWidth,H=b.capture.pixelHeight,render=Backdrop.read(merged,0,0,W,H).data;
    let holes=0,plate=0,foreign=0,retained=0,stale=0,ink=0,err=0,empty=0,fringe=0,peak=0;
    const diff=(one,i,two,j)=>Math.max(...[0,1,2].map(k=>Math.abs(one[i+k]-two[j+k])));
    for(let v=0;v<H;v++)for(let u=0;u<W;u++){
      const i=4*(v*W+u),l=u-a.x*s,t=v-a.y*s;
      if(render[i+3]!==255)holes++;
      if(l>=0&&l<w&&t>=0&&t<h){
        const j=t*w+l,d=diff(reference,i,clean,i),error=diff(render,i,clean,i);
        peak=Math.max(peak,error);if(error>2)fringe++;
        if(!mask[j]&&diff(reference,i,render,i))foreign++;
        if(!mask[j]&&layer[4*j+3])retained++;
        if(d>120){ink++;if(error>50)stale++;err+=error}
        if(d===0){empty++;if(layer[4*j+3]>25)plate++}
      }else if((u<Math.floor(o.x*s)-1||u>=Math.ceil(o.x*s)+w+1||
                v<Math.floor(o.y*s)-1||v>=Math.ceil(o.y*s)+h+1)&&diff(reference,i,render,i))foreign++;
    }
    const saved=JSON.parse(JSON.stringify(b));
    return {holes,plate,foreign,retained,stale,ink,mae:err/ink,empty,fringe,peak,
      transparent:packet.text.includes('openings transparent'),
      reload:Review.imagesFor(saved,[],widthOf(b),false).url===packet.image};
  });
  assert(metrics.ink>300&&metrics.empty>4000&&metrics.mae<6&&metrics.fringe===0,JSON.stringify(metrics));
  assert(metrics.transparent&&metrics.reload&&metrics.plate===0&&metrics.foreign===0&&metrics.retained===0&&
    metrics.holes===0&&metrics.stale===0,JSON.stringify(metrics));
  assert(await f.evaluate(()=>{step(false);return JSON.stringify(current())===window.original}));
  assert(await f.evaluate(()=>{step(true);return !!current().items[1]?.lift.scene.stencil}));
  await f.evaluate(()=>step(false));
  await f.evaluate(fixture,{scale,empty:true});
  await f.waitForFunction(()=>InPlace.active()&&['ready','empty'].includes(Picker.status().status));
  assert(await f.evaluate(()=>!Picker.candidate({x:131,y:56})?.signal&&!Picker.candidate({x:167,y:222})?.measuredFrame));
  if(scale===1){
    await f.evaluate(header);await ready();
    await f.evaluate(()=>{
      window.original=JSON.stringify(current());
      window.regionList=JSON.stringify(Picker.status().regions);
    });
    const bar=[22,26,676,68],field=[360,42,170,36];
    for(const [x,box] of [[55,[43,51,24,16]],[237,bar],[378,field],[427,field],
      [586,[575,49,22,22]],[625,[614,49,22,22]]]){
      await clear();
      assert.deepEqual((await check(x,60)).box,box);
      const layers=await f.evaluate(()=>Select.layersAt(Select.members()[0]).hits.map(a=>[a.x,a.y,a.w,a.h]));
      assert(layers.some(a=>a.every((v,i)=>v===bar[i])),'bar remains in Layers');
    }
    assert(await f.evaluate(()=>JSON.stringify(Picker.status().regions)===window.regionList));
    await clear();await f.evaluate(()=>setTool('inside'));await pointer('click',378,60);
    assert.equal((await state()).signal,'search');
    const boxes=()=>f.evaluate(()=>Select.members().map(a=>[a.x,a.y,a.w,a.h]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]));
    const group=async(x,y,r,d,strict=false)=>{
      await clear();await f.evaluate(()=>setTool('group'));
      if(strict)await page.keyboard.down('Alt');
      await pointer('move',x,y);await page.mouse.down();
      await page.mouse.move(...await pos(r,d),{steps:5});await page.mouse.up();
      if(strict)await page.keyboard.up('Alt');
      assert(await f.evaluate(()=>!drag&&JSON.stringify(current())===window.original));
      return boxes();
    };
    const marks=[[575,49,22,22],[614,49,22,22]],mixed=[field,...marks];
    assert.deepEqual(await group(353,38,649,82),mixed);
    assert.deepEqual(await group(649,82,353,38),mixed);
    assert.deepEqual(await group(570,44,643,78),marks);
    assert.deepEqual(await group(350,36,606,83),mixed.slice(0,2));
    assert.deepEqual(await group(350,36,591,83,true),[field]);
    assert.deepEqual(await group(350,36,591,83),mixed.slice(0,2));
    await f.evaluate(()=>Select.toggleMulti());
    await pointer('move',551,40);await page.mouse.down();
    await page.mouse.move(...await pos(650,80),{steps:4});await page.mouse.up();
    assert.deepEqual(await boxes(),mixed);
    assert(await f.evaluate(()=>JSON.stringify(current())===window.original));
    await clear();
    const switches=[[342,156,48,24],[342,196,48,24],[342,236,48,24]];
    assert.deepEqual(await group(334,149,399,268),switches);
    assert.deepEqual(await group(399,268,334,149,true),switches);
    assert(await f.evaluate(()=>JSON.stringify(Picker.status().regions)===window.regionList));
  }
  assert.deepEqual(errors,[]);await page.close();console.log('Small controls and outline lift',scale+'x',metrics);
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{for(const s of [1,2])await exercise(browser,s)}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
