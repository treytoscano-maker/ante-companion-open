'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const symbols=require('../app/symbols.js'),controls=require('../app/small.js'),rows=require('../app/rowparts.js');

function canvas(w,h,bg){
  const data=new Uint8ClampedArray(w*h*4);
  const fill=(x,y,rw,rh,v)=>{
    const c=Array.isArray(v)?v:[v,v,v,255];
    for(let j=Math.max(0,y);j<Math.min(h,y+rh);j++)
      for(let i=Math.max(0,x);i<Math.min(w,x+rw);i++)data.set(c,(j*w+i)*4);
  };
  fill(0,0,w,h,bg);
  const sample=r=>{
    if(r.x<0||r.y<0||r.x+r.w>w||r.y+r.h>h)return null;
    const out=new Uint8ClampedArray(r.w*r.h*4);
    for(let j=0;j<r.h;j++){
      const i=4*((r.y+j)*w+r.x);
      out.set(data.subarray(i,i+4*r.w),j*r.w*4);
    }
    return {x:r.x,y:r.y,w:r.w,h:r.h,data:out};
  };
  return {w,h,data,fill,sample};
}

function drawBag(c,x,y,ink,bg){
  // Shopping bag silhouette: arched handle + rectangular body
  c.fill(x+6,y,10,2,ink);
  c.fill(x+5,y+2,2,5,ink);
  c.fill(x+15,y+2,2,5,ink);
  c.fill(x,y+6,22,18,ink);
  c.fill(x+2,y+8,18,14,bg);
}

function drawMenu(c,x,y,ink){
  // Three evenly spaced horizontal bars
  c.fill(x,y,24,2,ink);
  c.fill(x,y+8,24,2,ink);
  c.fill(x,y+16,24,2,ink);
}

function drawHeader(light,scale){
  const cap={width:390,height:200,scale};
  const c=canvas(cap.width,cap.height,light?248:22);
  const ink=light?24:240,bg=light?248:22;
  // Left wordmark block
  c.fill(45,18,90,20,ink);
  // Bag at [302, 16, 22, 24] and 3-bar menu at [356, 18, 24, 18]
  drawBag(c,302,16,ink,bg);
  drawMenu(c,356,18,ink);
  return {cap,c,bag:{x:313,y:28},menu:{x:368,y:27}};
}

const read=o=>o.text||'';
const bounds=a=>a&&[a.x,a.y,a.w,a.h];

test('mobile header single-click resolves bag and menu across light/dark surfaces and 1x/2x scales',()=>{
  for(const light of [true,false])for(const scale of [1,2]){
    const {cap,c,bag,menu}=drawHeader(light,scale);
    const words=[{kind:'text',photo:'word',x:351,y:11,w:35,h:31,text:'三'}];
    const resolve=p=>{
      const crop=c.sample(controls.tile(p,cap.width,cap.height));
      const hits=controls.scan(crop,rows,cap.width,cap.height,p);
      return symbols.solve(hits,p,c.sample,rows.controls,words,read);
    };
    const row=resolve(bag);
    assert.equal(row.length,2,`expected 2 symbols (light=${light}, scale=${scale})`);
    // Marquee resolves both marks
    const marq=symbols.marquee({x:284,y:8,w:102,h:43},words,resolve,()=>true);
    assert.equal(marq?.length,2);
    // Broad header without label
    const bareHeader={kind:'button',x:0,y:0,w:390,h:57};
    assert.deepEqual(bounds(symbols.click(bareHeader,bag,cap,resolve)),bounds(row[0]));
    assert.deepEqual(bounds(symbols.click(bareHeader,menu,cap,resolve)),bounds(row[1]));
    // Broad header with flat-color merged label (>65% of bar width, matching 11.json)
    const mergedHeader={kind:'button',x:0,y:0,w:390,h:57,label:{x:45,y:16,w:279,h:24}};
    assert.deepEqual(bounds(symbols.click(mergedHeader,bag,cap,resolve)),bounds(row[0]),`bag click on merged header (light=${light}, scale=${scale})`);
    assert.deepEqual(bounds(symbols.click(mergedHeader,menu,cap,resolve)),bounds(row[1]),`menu click on merged header (light=${light}, scale=${scale})`);
    // Broad header with disjoint logo label on the left
    const disjointHeader={kind:'button',x:0,y:0,w:390,h:57,label:{x:45,y:16,w:110,h:24}};
    assert.deepEqual(bounds(symbols.click(disjointHeader,bag,cap,resolve)),bounds(row[0]));
    assert.deepEqual(bounds(symbols.click(disjointHeader,menu,cap,resolve)),bounds(row[1]));
  }
});

test('preserve real words, numbers, mixed scripts, compact labels, full-width controls and manual/rejected items',()=>{
  const {cap,c,bag,menu}=drawHeader(true,1);
  const scanAt=p=>controls.scan(c.sample(controls.tile(p,cap.width,cap.height)),rows,cap.width,cap.height,p);
  const hits=scanAt(bag);
  // Real words, numbers, and mixed scripts over a symbol must block splitting
  for(const text of ['Shop','3','12','A1','メニュー','Go']){
    const words=[{kind:'text',photo:'word',x:351,y:11,w:35,h:31,text}];
    assert.deepEqual(symbols.solve(hits,bag,c.sample,rows.controls,words,read),[],`should preserve word "${text}"`);
  }
  // A single letter over an uncorroborated non-menu icon must block splitting
  assert.deepEqual(symbols.solve(hits,bag,c.sample,rows.controls,
    [{kind:'text',photo:'word',x:298,y:12,w:30,h:30,text:'A'}],read),[]);
  // A real text line over a symbol must block splitting
  assert.deepEqual(symbols.solve(hits,bag,c.sample,rows.controls,
    [{kind:'text',photo:'word',line:{},x:351,y:11,w:35,h:31,text:'三'}],read),[]);

  const resolve=p=>symbols.solve(scanAt(p),p,c.sample,rows.controls,[],read);
  // Compact button label overlapping the icons must NOT be split
  const compactLabelBtn={kind:'button',x:0,y:0,w:390,h:57,label:{x:290,y:14,w:96,h:28}};
  assert.equal(symbols.click(compactLabelBtn,bag,cap,resolve),undefined);
  assert.equal(symbols.click(compactLabelBtn,menu,cap,resolve),undefined);

  // Specialized full-width buttons, pills, surfaces, manual and committed items stay intact
  const base={kind:'button',x:0,y:0,w:390,h:57};
  for(const extra of [
    {unit:'control'},{pill:true},{track:{}},{segment:{}},{surface:{}},
    {background:{}},{manual:true},{id:'layer-1'},{w:240},{h:80}
  ]){
    assert.equal(symbols.click({...base,...extra},bag,cap,resolve),undefined);
  }
  // Disabled or manually rejected icon candidates are ignored
  const manualHits=hits.map(o=>({...o,manual:true}));
  assert.deepEqual(symbols.solve(manualHits,bag,c.sample,rows.controls,[],read),[]);
  const idHits=hits.map(o=>({...o,id:'k1'}));
  assert.deepEqual(symbols.solve(idHits,bag,c.sample,rows.controls,[],read),[]);
  // Uncorroborated pair (no menu, <3 icons) must not split
  const plain=canvas(390,120,248);
  drawBag(plain,302,16,24,248);
  drawBag(plain,356,16,24,248);
  const plainHits=controls.scan(plain.sample(controls.tile(bag,390,120)),rows,390,120,bag);
  assert.deepEqual(symbols.solve(plainHits,bag,plain.sample,rows.controls,[],read),[]);
});

test('floating bar with two flanking labels and distinct central mark resolves for click and marquee while preserving ordinary buttons',()=>{
  for(const light of [true,false])for(const scale of [1,2]){
    const cap={width:390,height:844,scale};
    const bg=light?248:24,ink=light?20:242;
    const c=canvas(390,120,light?180:60);
    // Floating pill [100, 20, 190, 55] (relative to y=749 -> y=20)
    c.fill(100,20,190,55,bg);
    // Distinct central mark at [177, 32, 28, 31]
    c.fill(177,32,28,31,ink);
    c.fill(183,38,16,19,bg);
    const bar={kind:'button',unit:'control',x:100,y:20,w:190,h:55};
    const leftWord={kind:'text',photo:'word',x:120,y:42,w:41,h:13,text:'Menu'};
    const rightWord={kind:'text',photo:'word',x:221,y:42,w:50,h:14,text:'Search'};
    const words=[leftWord,rightWord];
    const scan=p=>controls.scan(c.sample(controls.tile(p,390,120)),rows,390,120,p);
    const parts=symbols.floatingBar(bar,words,read,scan);
    assert.equal(parts.length,3,`expected 3 parts (light=${light}, scale=${scale})`);
    assert.deepEqual(bounds(parts[0]),[120,42,41,13]);
    assert.deepEqual(bounds(parts[2]),[221,42,50,14]);
    assert(parts[1].unit==='symbol'&&parts[1].x>=175&&parts[1].x<=178);
    // Single-click inside each child returns that child; empty pill edge returns undefined (keeps pill)
    const resolveBar=host=>symbols.floatingBar(host,words,read,scan);
    assert.deepEqual(symbols.floatingClick(bar,{x:139,y:48},resolveBar),parts[0]);
    assert.deepEqual(symbols.floatingClick(bar,{x:191,y:48},resolveBar),parts[1]);
    assert.deepEqual(symbols.floatingClick(bar,{x:246,y:48},resolveBar),parts[2]);
    assert.equal(symbols.floatingClick(bar,{x:106,y:48},resolveBar),undefined);
    // Marquee over all 3 returns all 3; partial over 2 returns those 2
    assert.equal(symbols.floatingMarquee({x:108,y:10,w:177,h:75},bar,resolveBar,()=>true)?.length,3);
    assert.equal(symbols.floatingMarquee({x:108,y:10,w:105,h:75},bar,resolveBar,()=>true)?.length,2);
    assert.equal(symbols.floatingMarquee({x:100,y:10,w:25,h:75},bar,resolveBar,()=>true),undefined);
    // Negative controls: ordinary 2-word CTA button (no central mark, tight word gap)
    assert.deepEqual(symbols.floatingBar(bar,[
      {kind:'text',photo:'word',x:140,y:42,w:44,h:13,text:'Enter'},
      {kind:'text',photo:'word',x:190,y:42,w:34,h:13,text:'now'}
    ],read,scan),[]);
    // Three words inside the bar -> reject
    assert.deepEqual(symbols.floatingBar(bar,[
      leftWord,rightWord,{kind:'text',photo:'word',x:176,y:42,w:28,h:13,text:'Mid'}
    ],read,scan),[]);
    // Specialized/manual/labeled buttons stay intact
    for(const extra of [{label:{x:120,y:42,w:150,h:14}},{surface:{}},{track:{}},{segment:{}},{manual:true},{id:'b1'}]){
      assert.deepEqual(symbols.floatingBar({...bar,...extra},words,read,scan),[]);
    }
  }
});

test('mirrored bare chevrons over textured photography resolve without fixed color lookup and reject ornamental strokes',()=>{
  for(const bright of [true,false]){
    const cap={width:390,height:600};
    const c=canvas(390,120,bright?52:215);
    // Textured photographic background (varying gradient + subtle grain)
    for(let y=0;y<120;y++)for(let x=0;x<390;x++){
      const v=(bright?48:210)+((x*7+y*13)%17)-8;
      c.fill(x,y,1,1,v);
    }
    const ink=bright?242:22;
    const drawChevron=(cx,cy,w,h,dir,color=ink)=>{
      const half=h>>1,halfW=w/2;
      for(let dy=-half;dy<=half;dy++){
        const px=Math.round(cx+dir*(halfW-(w*Math.abs(dy))/half));
        c.fill(px,cy+dy,2,1,color);
      }
    };
    const r={x:18,y:25,w:354,h:62};
    // Single chevron only -> rejected
    drawChevron(40,56,20,36,-1);
    assert.equal(symbols.opposingChevrons(r,cap,c.sample),undefined);
    // Opposite-polarity pair -> rejected
    drawChevron(350,56,20,36,1,bright?12:248);
    assert.equal(symbols.opposingChevrons(r,cap,c.sample),undefined);
    // Matching-polarity mirrored pair -> accepted
    for(let y=25;y<87;y++)for(let x=320;x<375;x++)c.fill(x,y,1,1,(bright?48:210)+((x*7+y*13)%17)-8);
    drawChevron(350,56,20,36,1,ink);
    const pair=symbols.opposingChevrons(r,cap,c.sample);
    assert.equal(pair?.length,2,`expected mirrored pair (bright=${bright})`);
    assert(pair[0].x>=26&&pair[0].x<=33&&pair[1].x>=336&&pair[1].x<=344);
    // Single-click on either chevron resolves it; center photo click and unit/manual priors stay untouched
    const photo={kind:'image',x:0,y:0,w:390,h:120};
    const lClick=symbols.chevronClick(photo,{x:38,y:56},cap,c.sample);
    const rClick=symbols.chevronClick(photo,{x:350,y:56},cap,c.sample);
    assert(lClick&&Math.abs(lClick.x-pair[0].x)<=2&&Math.abs(lClick.y-pair[0].y)<=2);
    assert(rClick&&Math.abs(rClick.x-pair[1].x)<=2&&Math.abs(rClick.y-pair[1].y)<=2);
    assert.equal(symbols.chevronClick(photo,{x:195,y:56},cap,c.sample),undefined);
    assert.equal(symbols.chevronClick({...photo,manual:true},{x:38,y:56},cap,c.sample),undefined);
    assert.equal(symbols.chevronClick({kind:'button',unit:'control',x:0,y:0,w:390,h:120},{x:38,y:56},cap,c.sample),undefined);
    // Closing the triangle (ornamental stroke) must reject
    c.fill(49,38,2,36,ink);
    assert.equal(symbols.opposingChevrons(r,cap,c.sample),undefined);
  }
});
