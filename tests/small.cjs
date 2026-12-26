'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const controls=require('../app/small.js'),rows=require('../app/rowparts.js'),faces=require('../app/faces.js');
function tile(w=208,h=112,x=0,y=0){
  const data=new Uint8ClampedArray(w*h*4);
  const rect=(l,t,width,height,v=240)=>{for(let j=t;j<t+height;j++)for(let i=l;i<l+width;i++)
    data.set(Array.isArray(v)?v:[v,v,v,255],(j*w+i)*4)};
  const disk=(a,b,r,v)=>{for(let j=-r;j<r;j++)for(let i=-r;i<r;i++)if(Math.hypot(i+.5,j+.5)<r)rect(a+i,b+j,1,1,v)};
  const pill=(a,b,r,length,v)=>{disk(a,b,r,v);disk(a+length,b,r,v);rect(a,b-r,length,2*r,v)};
  rect(0,0,w,h,30);
  return {x,y,w,h,data,rect,disk,pill};
}
const read=o=>o.text;
test('An overlapping color block needs two visible junctions and one complete face',()=>{
  const box={x:12,y:18,w:72,h:65,kind:'shape'};
  for(const flipX of [true,false])for(const flipY of [true,false]){
    const x=i=>flipX?box.w+1-i:i,y=j=>flipY?box.h+1-j:j;
    const t=tile(box.w+2,box.h+2,box.x-1,box.y-1);
    const ink=(i,j,v)=>t.rect(x(i),y(j),1,1,v);
    for(let j=1;j<=65;j++)for(let i=1;i<=72;i++){
      if(i>=19&&j>=16)ink(i,j,120);
      if(i<=36&&j<=36)ink(i,j,230);
    }
    const resolve=(i=13,j=21,o=box)=>controls.frontBlock(o,{x:x(i)+t.x,y:y(j)+t.y},()=>t);
    assert.deepEqual(bounds(resolve()),[flipX?48:12,flipY?47:18,36,36]);
    assert.equal(resolve(56,59),undefined);
    for(const extra of [{manual:true},{surface:{}},{unit:'control'}])assert.equal(resolve(12,12,{...box,...extra}),undefined);
    for(const [i,j,v,was] of [[29,20,120,230],[23,37,30,120],[37,23,30,120],[1,0,120,30],[37,4,180,30]]){
      ink(i,j,v);assert.equal(resolve(),undefined);ink(i,j,was);
    }
  }
});
test('A one-pixel rule is a separate move only with a clear, unbroken margin',()=>{
  const {findRegions}=require('../app/regions.js');
  for(const vertical of [true,false])for(const thick of [1,2]){
    const t=tile(180,180);
    const paint=(x,y,w,h,value)=>vertical?t.rect(y,x,h,w,value):t.rect(x,y,w,h,value);
    const rules=()=>findRegions(t.data,t.w,t.h).filter(a=>a.divider);
    paint(30,82,120,thick,180);
    assert.deepEqual(rules().map(a=>vertical?[a.y,a.x,a.h,a.w]:[a.x,a.y,a.w,a.h]),[[26,78,128,thick+8]]);
    assert(!findRegions(t.data,t.w,t.h,true).some(a=>a.divider));
    for(const [x,y,w,h,v] of [[49,82,1,1,30],[45,82,1,1,130],[46,78,57,1,130],[32,75,1,16,180],[0,82,31,1,180],
        [30,71,84,1,180],[66,93,84,1,180]]){
      paint(x,y,w,h,v);assert.deepEqual(rules(),[]);
      t.rect(0,0,180,180,30);paint(30,82,120,thick,180);
    }
  }
});
function resolve(t,x,y,old,word){
  const p={x:x+t.x,y:y+t.y},items=controls.scan(t,rows,t.w+t.x,t.h+t.y,p);
  return controls.choose(items,p,old,word,read);
}
const bounds=a=>a&&[a.x,a.y,a.w,a.h];
test('short OCR hints can resolve to a search toolbar only with three matching glyphs',()=>{
  const items=[
    {x:20,y:15,w:18,h:20,signal:'ink'},
    {x:56,y:15,w:21,h:21,signal:'search'},
    {x:91,y:19,w:33,h:12,signal:'bars',menu:true}
  ].map(o=>({...o,unit:'symbol'}));
  const words=items.map((a,i)=>({kind:'text',x:a.x-2,y:14,w:a.w+4,h:22,photo:'word',text:['°','Q','='][i]}));
  const stroke={kind:'text',x:22,y:15,w:14,h:20};
  const run=(list=words,icons=items)=>controls.iconStrip(list,read,()=>icons);
  assert.deepEqual(run(),items);assert.deepEqual(run([stroke,...words].reverse()),items);
  assert.deepEqual(run([{...stroke,w:30},...words]),[]);
  for(const change of [{manual:true},{unit:'card'},{text:'A'},{text:'My'},{text:'4'},{id:7}]){
    assert.deepEqual(run([{...words[0],...change},...words.slice(1)]),[]);
  }
  for(const change of [{signal:'ink'},{x:65},{y:20},{ring:true}]){
    assert.deepEqual(run(words,[items[0],{...items[1],...change},items[2]]),[]);
  }
  assert.deepEqual(run(words,items.slice(0,2)),[]);
});
test('opposing ring controls require a closed rim and a single centered turn',()=>{
  for(const side of [-1,1])for(const light of [true,false]){
    const seed={x:160,y:80,w:40,h:40},ink=light?248:34,base=light?30:237;
    const mark=(type='arrow')=>{
      const t=tile(80,80,140,60);
      t.rect(0,0,80,80,base);
      t.disk(40,40,20,ink);t.disk(40,40,18,base);
      if(type==='open')t.rect(20,18,24,11,base);
      if(type==='dot')t.disk(40,40,6,ink);
      else if(type!=='empty')for(let v=-8;v<8;v++){
        const dx=type==='slash'?v:type==='bar'?0:4-Math.abs(v+.5);
        t.rect(39+side*Math.round(dx),40+v+(type==='offset'?4:0),2,1,ink);
      }
      return t;
    };
    const t=mark(),a=controls.arrowRing(t,seed,side);
    assert.deepEqual(bounds(a),[159,79,42,42]);
    assert.deepEqual(bounds(a.rowLabel),bounds(seed));
    assert.equal(a.light,light);assert(a.ring&&a.rounded&&a.outlined);
    const glyph={x:175,y:92,w:10,h:16,signal:'chevron'};
    assert.deepEqual(controls.arrowRing(t,glyph,side),a);
    assert(!controls.arrowRing(t,seed,-side));
    for(const type of ['open','empty','dot','bar','slash','offset'])
      assert(!controls.arrowRing(mark(type),seed,side),type);
    t.data[4*(39*80+40)+3]=0;
    assert(!controls.arrowRing(t,seed,side));
    assert(!controls.arrowRing({...t,data:t.data.slice(4)},seed,side));
    assert(!controls.arrowRing(tile(),seed,side));
  }
});
test('A separate circle and centered symbol can sit flush against a closed pill',()=>{
  const a={x:84,y:20,w:96,h:38,arc:true,closed:true,kind:'button',unit:'control',label:{}};
  for(const x of [46,180,189]){
    const b={x,y:20,w:38,h:38,signal:'disk'},m={x:x+11,y:14+20,w:16,h:10,signal:'menu'};
    const find=(glyph={},face={},icon={})=>controls.menuBeside({...a,...face},[{...m,...glyph},{...b,...icon}]);
    for(const signal of ['menu','bars','dots'])assert.deepEqual(find({signal}),b);
    assert.equal(controls.menuBeside(a,[b]),undefined);
    for(const patch of [{manual:true},{closed:false},{arc:false},{label:null},{clipped:true},{surface:{}}])
      assert.equal(find({},patch),undefined);
    for(const patch of [{signal:'ink'},{x:x+6},{w:2,h:2},{h:32},{y:29}])
      assert.equal(find(patch),undefined);
    for(const patch of [{signal:'square'},{w:35},{y:23},{halo:4},{x:169},{x:212}])
      assert.equal(find({},{},patch),undefined);
  }
});
test('one local scan per cell including misses, reset after replacement, bounded eviction',()=>{
  let calls=0;
  const find=controls.resolver(),cap={ref:'a',width:4800,height:2160},p={x:64,y:24};
  const sample=box=>{
    assert(box.w<=208&&box.h<=112&&box.x>=0&&box.y>=0&&box.x+box.w<=cap.width&&box.y+box.h<=cap.height);
    calls++;return tile(box.w,box.h,box.x,box.y);
  };
  assert.deepEqual(find(cap,p,sample,rows),[]);
  assert.deepEqual(find(cap,{x:68,y:25},sample,rows),[]);assert.equal(calls,1);
  cap.ref='b';find(cap,p,sample,rows);assert.equal(calls,2);
  for(let i=0;i<41;i++)find(cap,{x:380+i*36,y:400},sample,rows);
  find(cap,p,sample,rows);assert.equal(calls,44);
  find(cap,{x:4799,y:2159},sample,rows);
  assert.deepEqual(find(cap,{x:-2,y:7},sample,rows),[]);assert.equal(calls,45);
  assert.deepEqual(controls.tile({x:2,y:2},18,12),{x:0,y:0,w:18,h:12});
});
test('a detached menu, tight bars and vertical overflow have independent bounds',()=>{
  const a=tile();
  [18,24,30].forEach((v,i)=>a.rect(41,v,23-i*4,2));
  [15,19,23].forEach(v=>a.rect(114,v,17,2));
  [15,21,27].forEach(v=>a.rect(165,v,3,3));
  const [one,two,more]=[[52,24],[122,20],[166,22]].map(p=>resolve(a,...p));
  assert(one?.menu&&two?.menu);assert(one.w<=27&&two.w<=21);
  assert(more&&more.w<=9&&more.h>=14);
  assert.equal(resolve(a,93,24),undefined);
});
test('dim switch selects its entire track, irrespective of thumb side',()=>{
  for(const flip of [true,false]){
    const a=tile(208,112,42,400);
    a.pill(73,56,11,20,38);
    a.disk(flip?73:93,56,9,217);
    for(const x of [70,81,94]){
      const hit=resolve(a,x,56);
      assert.equal(hit?.signal,'switch');assert.deepEqual(bounds(hit),[104,445,42,22]);
    }
    // A dot on its own has no track.
    a.rect(0,0,208,112,30);a.disk(73,56,9,217);
    assert.notEqual(resolve(a,73,56)?.signal,'switch');
  }
});
test('disc takes precedence over a spurious string of carousel symbols, never real labels',()=>{
  const t=tile();
  for(const center of [60,110]){
    t.disk(center,56,18,255);t.rect(center-6,55,12,2,12);t.rect(center-1,50,2,12,12);
  }
  const word={x:35,y:36,w:139,h:40,line:{},text:'•-.00'};
  for(const x of [60,110]){
    const a=resolve(t,x,56,word,word);
    assert.deepEqual(bounds(a),[x-18,38,36,36]);
    assert.equal(a.unit,'icon');
    assert(!resolve(t,x,56,word,{...word,text:'View collection'}));
    const fixed={x:26,y:34,w:149,h:44,kind:'button',unit:'control',label:{x:30,y:48,w:85,h:18}};
    assert(!resolve(t,x,56,fixed));
    assert(!resolve(t,x,56,{manual:true}));
    assert(!resolve(t,x,56,{id:'moved'}));
  }
});
test('short words, manual selections and a small photo detail keep their identity',()=>{
  const mark={x:85,y:36,w:14,h:18,signal:'ink',score:65},point={x:91,y:40};
  for(const text of ['I','A','q','56','in','夜','OK','на','é']){
    const word={...mark,line:{},text};
    assert.equal(controls.choose([mark],point,word,word,read),undefined);
  }
  for(const old of [{manual:true},{photo:'detail',w:50,h:28},{unit:'navigation'},
    {kind:'shape',w:18,h:14},{unit:'symbol',w:64,h:44}]){
    assert.equal(controls.choose([mark],point,old,null,read),undefined);
  }
});
test('a complete soft border and its visible fill belong to one button',()=>{
  const a=tile(),words=[{x:78,y:49,w:52,h:14}];
  a.pill(59,56,15,90,95);a.pill(59,56,14,90,55);
  a.rect(78,49,52,14);
  const box=faces.local(a,words).find(o=>o.rounded);
  assert.deepEqual(bounds(box),[44,41,120,30]);
  assert.deepEqual(faces.local(a,[]),[]);
  const open=tile();
  open.rect(58,40,92,1);open.rect(58,71,92,1);
  assert(!faces.local(open,words).some(o=>o.arc));
});
test('do not infer a control from missing, transparent or out-of-budget pixels',()=>{
  const a=tile();a.rect(80,40,24,24);
  a.data[3]=0;
  for(const crop of [null,a,tile(22,11),tile(209,119),{...a,data:a.data.subarray(0,37)}])
    assert.deepEqual(controls.scan(crop,rows,210,112,{x:91,y:52}),[]);
});
test('a faint disk around a centered mark outranks its inner shape only with full support',()=>{
  const a=tile(),old={x:92,y:44,w:24,h:24,kind:'shape'};
  a.disk(104,56,25,45);a.disk(104,56,12,210);
  assert.deepEqual(bounds(resolve(a,104,56,old)),[79,31,50,50]);
  a.rect(79,31,12,50,30);
  assert.notEqual(resolve(a,104,56,old)?.signal,'disk');
});
test('close glyph can be separated at an edge, grid menu stays together',()=>{
  const a=tile();
  for(let i=0;i<14;i++){a.rect(175+i,22+i,1,1);a.rect(188-i,22+i,1,1)}
  const bar={x:0,y:4,w:204,h:50,kind:'button'};
  assert.equal(resolve(a,183,30,bar)?.signal,'close');
  assert(!resolve(a,183,30,{...bar,label:{x:175,y:22,w:15,h:16}}));
  for(const x of [40,52])for(const y of [22,34])a.rect(x,y,4,4);
  assert.equal(resolve(a,48,30)?.signal,'grid');
});
test('a filled switch is a track, even if the thumb matches the page',()=>{
  const a=tile();a.pill(92,56,12,24,235);a.disk(116,56,9,30);
  const control=resolve(a,116,56);
  assert.equal(control?.signal,'switch');
  assert.deepEqual(bounds(control),[80,44,48,24]);
});
test('the transfer distinguishes sparse outlines from almost-solid button masks',()=>{
  const {sparse}=require('../app/backdrop.js');
  const packed=(...bytes)=>Buffer.from(bytes).toString('base64');
  assert(!sparse());assert(!sparse(packed(255,255,255,249,255,255,255,191)));
  assert(sparse(packed(255,129,129,129,129,129,129,255)));
});

test('a matching image keeps all colors and a framed shape keeps its outer edge',()=>{
  const p={x:45,y:56},image={x:33,y:44,w:23,h:25,kind:'image'};
  const mark={x:32,y:43,w:25,h:27,kind:'group',unit:'symbol',signal:'ink',score:65};
  const shape={x:30,y:41,w:30,h:30,kind:'shape'};
  const face={x:31,y:42,w:28,h:28,kind:'button',unit:'icon',signal:'square',score:92};
  const pick=(a,old)=>controls.choose([a],p,old,null,read);
  assert.equal(pick(mark,image),undefined);
  assert.equal(pick(face,shape),undefined);
  assert.equal(pick(mark,{...image,w:85,h:60}),mark);
  assert.equal(pick(face,{...shape,x:38,y:49,w:14,h:14}),face);
  const track={...face,w:51,signal:'switch',score:98};
  assert.equal(pick(track,shape),track);
  assert.equal(pick(mark,{...image,kind:'text'}),mark);
});
test('wide containers keep labels, edges, overrides and ordinary controls intact',()=>{
  const host={x:16,y:6,w:584,h:60,kind:'button',unit:'control'};
  const child={x:327,y:17,w:171,h:38};
  assert(controls.container(host,616));
  for(const extra of [{w:280},{h:142},{id:'edited'},{manual:true},{unit:'tab'},
    {pill:true},{segment:{}},{surface:{}},{track:{}},{background:{}},{clipped:true}])
    assert(!controls.container({...host,...extra},616));
  assert(controls.enclosed(host,child));
  assert(!controls.enclosed(host,{...child,y:4}));
  assert(!controls.enclosed(host,{...child,x:441}));
  assert(!controls.enclosed(host,{...child,h:56}));
  assert(!controls.enclosed({...host,label:{x:339,y:20,w:88,h:22}},child));
  assert(controls.enclosed({...host,label:{x:42,y:20,w:88,h:22}},child));
});
test('an independent icon needs a peer, and does not replace a framed action or field',()=>{
  const host=Object.freeze({x:16,y:6,w:584,h:60,kind:'button',unit:'control'});
  const a=Object.freeze({x:510,y:26,w:20,h:20,unit:'symbol',signal:'ink',score:65});
  const b={...a,x:554},p={x:520,y:36},pair=Object.freeze([a,b]);
  const word={x:435,y:28,w:66,h:16,photo:'word',text:'Find'};
  const pick=(items=pair,words=[],at=p)=>controls.rowChild(host,items,at,null,read,()=>words);
  assert.equal(pick(),a);
  assert.equal(pick(pair,[],{x:564,y:36}),b);
  assert.equal(pick(pair,[],{x:544,y:36}),undefined);
  assert.equal(pick([a]),undefined);
  assert.equal(pick([a,{...b,y:41}]),undefined);
  assert.equal(pick([{...a,signal:'search'},b],[word]),undefined);
  assert.equal(pick(pair,[{...word,x:89}]),a);
  const frame={x:502,y:18,w:36,h:36,kind:'button',unit:'icon',signal:'square',score:92};
  const framed=[a,b,frame,{...frame,x:546}];
  assert.equal(pick(framed),undefined);
  assert.equal(controls.choose(framed,p,host,null,read),frame);
  assert.equal(pick([a,b,{...frame,unit:'symbol',ring:true}]),undefined);
});
test('a corner dismiss control needs a separate notice and a matching ink contour',()=>{
  const host={x:0,y:30,w:720,h:98,kind:'button',label:{x:48,y:44,w:504,h:16}};
  const close={x:686,y:43,w:18,h:18,signal:'close',unit:'symbol'};
  const ink={x:687,y:44,w:16,h:16,signal:'ink',unit:'symbol'};
  const pick=(items,word)=>controls.rowChild(host,items,{x:696,y:52},word,read,()=>[]);
  assert.equal(pick([close]),undefined);
  assert.equal(pick([close,ink],{text:'X'}),undefined);
  assert.equal(pick([close,{...ink,w:10}]),undefined);
  const child=pick([ink,close]);
  assert.equal(child.signal,'close');assert.deepEqual(bounds(child),bounds(ink));
});

test('Loose text runs stop before an independent solid icon on either end',()=>{
  const {findRegions}=require('../app/regions.js');
  for(const left of [false,true])for(const gap of [4,16])for(const tone of [85,207]){
    const t=tile(340,140);
    const ink=[85,160,232,255],accent=[tone,160,232,255];
    const start=left?80+gap:60;
    for(let i=0;i<6;i++){
      const x=start+i*15;
      t.rect(x,48,4,24,ink);t.rect(x,48,12,4,ink);t.rect(x,58,11,4,ink);
    }
    const icon=left?60:start+87+gap;
    t.disk(icon+10,60,10,accent);t.rect(icon+5,58,10,4,30);
    const boxes=findRegions(t.data,t.w,t.h),label=boxes.find(a=>a.kind==='text');
    assert(label);
    const split=tone===207&&gap===16;
    assert.equal(boxes.some(a=>a.isolated&&a.x===icon&&a.w===20),split);
    assert.equal(label.w<=88,split);
  }
});

test('A pair of ordinary ink marks requires both nearby text and the visible end of a bar',()=>{
  const cap={width:460,height:600};
  const box={x:300,y:34,w:78,h:30};
  const glyph=(x,signal='ink')=>({x,y:42,w:16,h:16,signal,unit:'symbol',score:65});
  const a=glyph(312),b=glyph(348),words=[{x:217,y:42,w:77,h:16,photo:'word',text:'Navigation'}];
  const check=(items,{labels=words,changed=false,rect=box}={})=>controls.marqueePair(items,rect,cap,roi=>{
    const {w,h,x,y}=roi,s=tile(w,h,x,y);
    if(!changed)s.rect(377-x,0,x+w-377,h,204);
    return s;
  },labels,read);
  assert.deepEqual(check([b,a]),[a,b]);
  assert.deepEqual(check([a,b],{changed:true}),[]);
  assert.deepEqual(check([a,b],{labels:[]}),[]);
  for(const text of ['A','3','$8','09','next']){
    const label={...a,photo:'word',text};
    assert.deepEqual(check([a,b],{labels:[...words,label]}),[]);
  }
  for(const other of [{x:329},{y:50},{w:11},{x:400}]){
    assert.deepEqual(check([a,{...b,...other}]),[]);
  }
  assert.deepEqual(check([a,glyph(331),b]),[]);
  // Lettering in the middle of the page cannot use an unrelated bar.
  assert.deepEqual(check([{...a,y:185},{...b,y:185}],{rect:{...box,y:179}}),[]);
});
test('A menu and an independent icon share click bounds without duplicating the menu',()=>{
  const r={x:220,y:20,w:77,h:28},cap={width:350,height:580};
  const a={x:224,y:25,w:19,h:20,signal:'ink',score:65,unit:'symbol'};
  const b={...a,x:269,signal:'menu',score:85,menu:true};
  const pair=(items,words=[])=>controls.marqueePair(items,r,cap,()=>undefined,words,read);
  assert.deepEqual(pair([a,b,{...b,x:270,signal:'bars',score:84}]),[a,b]);
  assert.deepEqual(pair([{...a,signal:'dots'},{...b,signal:'dots'}]),[]);
  assert.deepEqual(pair([a,b],[{...a,photo:'word',text:'$9'}]),[]);
  assert.deepEqual(pair([a,{...b,y:56}]),[]);
  assert.deepEqual(pair([a,{...b,x:302}]),[]);
  assert.deepEqual(pair([a,{...b,unit:'control'}]),[]);
});

test('A complete row needs visible gutters, corner support, opacity and independent tops',()=>{
  const {findRegions}=require('../app/regions.js');
  function row(size=100,cols=3){
    const t=tile(cols*(size+1)+1,24+size+20);
    t.rect(0,0,t.w,t.h,12);
    const expected=[];
    for(let i=0;i<cols;i++){
      const x=1+i*(size+1),bottom=24+size;
      expected.push([x,24,size,size]);
      t.rect(x,24,size,size,211-17*i);t.rect(x,bottom+1,size,16,160);
      for(const edge of [x,x+size-1]){
        t.rect(edge,bottom-3,1,3,12);
        t.rect(edge===x?edge:edge-2,bottom-1,3,1,12);
      }
      t.disk(x+size/2,24+size/2,size*.1|0,80);
    }
    return {t,expected};
  }
  const found=t=>findRegions(t.data,t.w,t.h).filter(o=>o.gridCell).map(bounds).sort((a,b)=>a[0]-b[0]);
  for(const [size,n] of [[100,3],[142,4],[92,2]]){
    const {t,expected}=row(size,n);
    assert.deepEqual(found(t),expected);
  }
  for(const corrupt of [
    t=>t.rect(0,24,t.w,100,206), // poster
    t=>t.rect(1,121,3,3,211), // square corner
    t=>t.rect(101,53,1,8,132), // broken seam
    t=>t.rect(1,23,100,1,211), // missing independent top
    t=>t.rect(118,65,1,1,[194,194,194,252]), // one translucent pixel
    t=>t.rect(1,125,100,10,12), // missing next row
    t=>t.rect(280,0,24,t.h,12), // incomplete last neighbor
  ]){
    const {t}=row();corrupt(t);assert.deepEqual(found(t),[],String(corrupt));
  }
  assert.deepEqual(found(row(190,1).t),[]);
});

test('two diagonal strokes form a separate side chevron in either direction',()=>{
  for(const sign of [1,-1])for(const h of [14,18,24]){
    const t=tile(),cx=100,cy=50;
    for(let y=0;y<h;y++){
      const u=Math.floor(Math.min(y,h-1-y)*.94);
      t.rect(cx+sign*(u-Math.floor(h/4))-1,cy-h/2+y,3,1,[231,178,76,255]);
    }
    const p={x:cx,y:cy},items=controls.scan(t,rows,t.w,t.h,p);
    const hit=controls.choose(items,p,null,null,read);
    assert.equal(hit?.signal,'chevron');
    const text={x:cx-25,y:cy-h/2,w:40,h,text:'x > y',line:{}};
    assert.notEqual(controls.choose(items,p,null,text,read)?.signal,'chevron');
    const icon={...hit,signal:'ink',score:65};
    for(const expression of ['x > y','a < b'])
      assert.equal(controls.choose([icon,hit],p,null,{...text,line:null,text:expression},read),undefined);
    const rim={x:cx-20,y:cy-20,w:40,h:41,kind:'group',unit:'symbol',signal:'ink',score:65};
    assert.equal(controls.choose([rim,hit,icon],p,null,null,read),rim);
    for(const nearby of [{...rim,x:rim.x+7},{...rim,y:rim.y-7},{...rim,w:22,x:cx-11}])
      assert.equal(controls.choose([nearby,hit],p,null,null,read),hit);
    const field={kind:'button',unit:'control',label:text,x:4,y:cy-20,w:125,h:40};
    assert.equal(controls.choose(items,p,field,null,read),undefined);
  }
});
test('a bracket, slash, cross and thin rule do not acquire an arrow action',()=>{
  for(const type of ['bracket','slash','cross','rule']){
    const t=tile(),cx=100,cy=50;
    for(let y=0;y<20;y++){
      const dx=Math.floor(y*.5)-5;
      if(type==='bracket'){
        t.rect(cx+4,cy+y-10,2,1);
        if(y===0||y===19)t.rect(cx-5,cy+y-10,11,1);
      }else{
        t.rect(type==='rule'?cx:cx+dx,cy+y-10,2,1);
        if(type==='cross')t.rect(cx-dx,cy+y-10,2,1);
      }
    }
    assert(!controls.scan(t,rows,t.w,t.h,{x:cx,y:cy}).some(a=>a.signal==='chevron'));
  }
});

test('compact dismiss ink keeps extra room for thin strokes and faint edges',()=>{
  for(const side of [10,11,12]){
    const t=tile();
    for(let i=0;i<side;i++){
      t.rect(60+i,50+i,1,1);t.rect(60+side-i-1,50+i,1,1);
    }
    const p={x:65,y:55},mark=()=>controls.scan(t,rows,t.w,t.h,p).find(a=>a.signal==='close');
    assert.deepEqual(bounds(mark()),side<12?[58,48,side+4,side+4]:[59,49,side+2,side+2]);
    for(let j=0;j<side;j++)for(let i=0;i<side;i++)
      if(Math.min(Math.abs(i-j),Math.abs(i+j+1-side))<=1)t.rect(60+i,50+j,1,1);
    assert.deepEqual(bounds(mark()),[59,49,side+2,side+2]);
    t.rect(59,50,1,1,36);
    assert.deepEqual(bounds(mark()),[58,48,side+4,side+4]);
  }
});
