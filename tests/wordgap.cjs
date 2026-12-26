'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const gap=require('../app/wordgap.js');
function probe(columns,text){
  const w=columns.length,h=12,d=new Uint8ClampedArray(4*w*h).fill(255);
  for(let x=0;x<w;x++)if(columns[x]==='X')for(let y=2;y<10;y++)d.fill(5,4*(y*w+x),4*(y*w+x)+3);
  return gap.division(w,h,d,gap.parts(text));
}
test('A visible gap can distinguish quantity, reference number or a separated bullet',()=>{
  assert.deepEqual(gap.parts('450ml'),['450','ml']);
  assert.deepEqual(gap.parts('Nº26'),['Nº','26']);
  assert.deepEqual(gap.parts('•FROM'),['•','FROM']);
  assert(probe(' XXXX XXXX XXXX     XXXXXX XXX ','450ml')>.4);
  assert(probe(' XXX XXX      XXX XXX ','Nº26')>.4);
});
test('Tight lettering, absent or ambiguous gaps and unsupported guesses stay untouched',()=>{
  for(const word of ['7UP','450 mL','A24','Kodo','350-ml',undefined,'12.34','Link™'])assert(!gap.parts(word));
  for(const s of [' XXXXX XXX XXX  XXXXX XXX ',' XXXX     XXX     XXXX XXX ','XXXXXXXXXXXXXXX','            '])assert.equal(probe(s,'350ml'),undefined);
});
function poster(gaps=[3,3,13,3,3,3],glyphs='ICEBERG'){
  const w=gaps.reduce((a,b)=>a+b,0)+12*(gaps.length+1)+8,h=45,d=new Uint8ClampedArray(4*w*h).fill(255);
  let first=4;
  for(let j=0;j<=gaps.length;j++){
    for(let y=5;y<40;y++)for(let x=first;x<first+12;x++)d.set([60,90,130],4*(y*w+x));
    first+=12+gaps[j];
  }
  return {w,h,d,hit:gap.headline(w,h,d,glyphs)};
}
test('A single dominant gap in opaque, solid cap lettering can split two words',()=>{
  const {w,h,d,hit}=poster();
  assert.deepEqual(hit.labels,['ICE','BERG']);
  assert.equal(hit.ink,0x3c5a82);
  assert.equal(hit.ratio*w,52.5);
  d[3]=245;
  assert.equal(gap.headline(w,h,d,'ICEBERG'),undefined);
  for(const list of [[3,3,3,3,3,3],[3,13,3,14,3,3],[13,3,3,3,3,3],[3,3,3,3,3,11]])assert(!poster(list).hit);
  for(const text of ['Iceberg','ICE9ERG','ICEBER','I','ICE BERG','Ice berg',null])assert(!poster(undefined,text).hit);
});
test('A poster cut keeps the observed ink and its antialiasing inside one word',()=>{
  const {w,h,d,hit}=poster();
  d.set([100,115,173],4*(10*w+3));
  d.set([110,115,173],4*(10*w+2));
  const cut=gap.pigment(w,h,d,hit.ink,0,0,52,h);
  assert.deepEqual(cut.color,[60,90,130]);
  assert.equal(cut.mask[10*w+3],1);assert.equal(cut.mask[10*w+2],0);
  assert.equal(cut.mask[10*w+63],0);
  assert(!gap.pigment(w,h,d,0,0,0,52,h));
  assert(!gap.pigment(w,h,d,hit.ink,4,1,w,h));
});
test('A thin uppercase line can separate at one large gap without splitting a broken corner',()=>{
  const h=46,w=322,d=new Uint8ClampedArray(w*h*4);
  for(let i=0;i<w*h;i++)d.set([40+i%10,36+i%21,52+i%17,255],4*i);
  const paint=(x,y)=>d.set([237,218,60,255],4*(y*w+x));
  let x=9;
  for(let k=0;k<8;k++){
    for(let y=3;y<=42;y++){paint(x,y);paint(x+1,y);paint(x+19,y)}
    for(let i=0;i<20;i++)if(i<7||i>=9){paint(x+i,4);paint(x+i,5)}
    x+=k===3?58:37;
  }
  const split=gap.headline(w,h,d,'BOLDFORM');
  assert.deepEqual(split?.labels,['BOLD','FORM']);
  assert.equal(gap.headline(w,h,d,'BOLDFOR'),undefined);
  assert.equal(gap.headline(w,h,d,'BOLDform'),undefined);
});
test('Wide tracking requires a complete measured glyph for every letter or digit',()=>{
  const w=150,h=30,mark=new Uint8Array(w*h);
  for(let n=0;n<5;n++)for(let y=0;y<h;y++){
    const start=y*w+n*30;
    mark.fill(1,start,start+18);
  }
  assert(gap.spaced(mark,w,0,0,137,h-1,'HELLO'));
  assert(gap.spaced(mark,w,0,0,137,h-1,'12345'));
  assert(!gap.spaced(mark,w,0,0,137,h-1,'HELLO!'));
  assert(!gap.spaced(mark,w,0,0,137,h-1,'HellO'));
  assert(!gap.spaced(mark,w,0,0,137,h-1,'HELL'));
  for(let y=0;y<18;y++)mark.fill(0,y*w,y*w+18);
  assert(!gap.spaced(mark,w,0,0,137,h-1,'HELLO'));
});
test('A visible full underline and one internal space can separate two prose words',()=>{
  const w=84,h=17,d=new Uint8ClampedArray(w*h*4).fill(255);
  const dot=(x,y)=>d.fill(24,4*(w*y+x),4*(w*y+x)+3);
  for(let x=2;x<82;x++)if((x<39||x>=46)&&x%5>=2)for(let y=4;y<=11;y++)dot(x,y);
  const split=(s='river_banks.')=>gap.underlined(w,h,d,s);
  assert.equal(split(),undefined);
  for(let x=39;x<46;x++)dot(x,14);
  assert.equal(split(),undefined);
  for(let x=3;x<81;x++)dot(x,14);
  const hit=split();
  assert.deepEqual(hit.labels,['river','banks.']);
  assert(Math.abs(hit.ratio-.5)<.05);
  for(const s of ['IMG_0421','@a_b','river.banks','a_long_string','River_Banks','a_b'])assert.equal(split(s),undefined);
  d[3]=0;assert.equal(split(),undefined);
});
