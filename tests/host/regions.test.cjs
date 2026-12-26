'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {findRegions,regionAt}=require('../../app/regions.js');
function raster(){
  const w=360,h=180,bytes=Buffer.alloc(w*h*4);
  const field=(x,y,width,height,ink=250)=>{
    for(let v=y;v<y+height;v++)for(let u=x;u<x+width;u++){
      const i=(v*w+u)*4;
      bytes.fill(ink,i,i+3);bytes[i+3]=255;
    }
  };
  field(0,0,w,h,20);
  return {field,detect:()=>findRegions(bytes,w,h)};
}
test('The end of a line can sit in the empty corner of a larger illustration',()=>{
  const {field,detect}=raster();
  // Right angle with a long foot under the last two strokes.
  field(151,16,108,132,119);field(102,110,93,38,119);
  for(const x of [42,62,82,102,122])field(x,38,11,46);
  field(133,38,1,46,29);
  const areas=detect(),first=regionAt(areas,45,50);
  assert.deepEqual(first,{x:42,y:38,w:92,h:46,kind:'text'});
  assert.equal(regionAt(areas,128,50),first);
  assert.notEqual(regionAt(areas,240,50),first);
});
test('Open vertical strokes do not form a button. Solid label padding still does.',()=>{
  const {field,detect}=raster();
  field(42,20,60,40);
  for(let x of [60,80])field(x,20,6,25,20);
  field(124,20,130,40);
  for(let x of [164,176,188,200])field(x,32,5,16,20);
  const regions=detect();
  assert.notEqual(regionAt(regions,79,48)?.kind,'button');
  const button=regionAt(regions,169,41);
  assert.equal(button.kind,'button');assert.equal(button.label.x,164);
  assert.equal(regions.filter(r=>r.x>124&&r.x<254&&r.y>20&&r.y<60).length,0);
});
test('Text adjacent to a neighboring row never absorbs the separate row',()=>{
  const {field,detect}=raster();
  for(const x of [120,135,150,165,180]){field(x,48,11,34);field(x,85,11,34)}
  const areas=detect(),top=regionAt(areas,150,60),lower=regionAt(areas,150,88);
  assert.equal(top.y+top.h,82);assert.equal(lower.y,85);
  assert.notEqual(top,lower);
});
test('A pale card has selectable children, a clear ring and a distinct interior',()=>{
  const {field,detect}=raster();field(10,48,300,114,25);
  for(let x=50;x<174;x+=18)field(x,66,9,16,150);
  field(45,112,50,24,225);
  const found=detect(),card=regionAt(found,289,70),line=regionAt(found,61,73);
  assert.equal(card.surface.shape,'card');assert.equal(card.surface.color,'#191919');
  assert.equal(card.surface.base,'#141414');assert.equal(line.kind,'text');assert.ok(line.w>110);
  assert.equal(regionAt(found,59,118).kind,'shape');
});
test('Large shapes without an opaque and isolated perimeter do not promise a movable background',()=>{
  const {field,detect}=raster();field(10,48,300,114,25);
  for(let x=0;x<10;x++)field(x,48,1,114,x+30);
  assert.ok(!detect().some(a=>a.surface));
});
test('A small hollow square and its adjacent label stay separate',()=>{
  const {field,detect}=raster();
  field(12,64,14,14);field(13,65,12,12,20);
  for(const x of [34,43,52,61])field(x,64,5,14);
  const a=detect();assert.deepEqual(regionAt(a,17,68),{x:12,y:64,w:14,h:14,kind:'shape'});
  assert.equal(regionAt(a,42,69).kind,'text');
});
test('Only near-flat surrounds qualify for a compression-tolerant cover',()=>{
  const {surround}=require('../../app/regions.js');
  const ring=f=>Uint8ClampedArray.from(Array.from({length:100},(_,i)=>[f(i),197,184,255]).flat());
  const solid=surround(()=>ring(()=>210),50);
  assert.equal(solid.repair,false);assert.equal(solid.estimated,undefined);
  const compressed=surround(k=>ring(i=>k?210+(i%6)-3:210+(i%17)-8),50);
  assert.ok(!compressed.repair&&compressed.estimated);
  assert.equal(surround(k=>ring(i=>k?210:120+i),50).repair,true);
  assert.equal(surround(k=>ring(i=>k?100+i:207+i%6),50).repair,true);
  assert.equal(surround(()=>new Uint8Array(400),50).repair,true);
});
test('One rounded control on a faint grid keeps the label together and rejects a busy edge',()=>{
  const {field,detect}=raster();
  for(let x=10;x<360;x+=20)field(x,0,1,180,27);
  for(let y=10;y<180;y+=20)field(0,y,360,1,27);
  for(let y=0;y<40;y++){
    const trim=Math.round(20-Math.sqrt(400-Math.pow(y-19.5,2)));
    field(60+trim,60+y,220-2*trim,1,230)
  }
  for(let x=130;x<210;x+=12)field(x,71,6,17,35);
  const areas=detect(),btn=regionAt(areas,143,75);
  assert.equal(btn.kind,'button');assert.ok(btn.label);
  assert.deepEqual([btn.x,btn.y,btn.w,btn.h],[60,60,220,40]);
  assert.equal(areas.filter(a=>a.x>=130&&a.x<=210&&a.y>60&&a.y<100).length,0);
  field(106,55,40,5,142);
  assert.ok(!detect().some(a=>a.pill&&a.x===60&&a.y===60));
});
