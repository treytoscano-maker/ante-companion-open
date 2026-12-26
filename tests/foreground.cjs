'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {split}=require('../app/foreground.js');
function sample({x=160,y=166,r=35,rect=false,tint=0,scale=1,mirrored=false,turned=false,grain=false,ring=false}={}){
  const w=264,h=264,n=w*h,rgba=new Uint8ClampedArray(n*4);
  function point(i,j){if(turned)[i,j]=[j,i];return [mirrored?w-1-i:i,j]}
  let l=w,t=h,right=0,bottom=0;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const u=Math.abs(i-x),v=Math.abs(j-y),a=(u*u+v*v)/(r*r);
    const fruit=(rect?Math.max(u,v)<r:a<=1)&&(!ring||a>.3);
    const body=i>54&&i<145&&j>19&&j<226;
    if(!body&&!fruit)continue;
    const [m,k]=point(i,j);
    l=Math.min(l,m);t=Math.min(t,k);right=Math.max(right,m+1);bottom=Math.max(bottom,k+1);
    const fill=fruit?[[42,150,58],[249,195,34],[28,40,80]][tint]:[[208,67,37],[17,30,71],[240,215,218]][tint];
    const delta=grain?(17*i+29*j)%96-48:0;
    rgba.set([...fill.map(x=>x+delta),255],4*(k*w+m));
  }
  const pos=(x,y)=>point(x,y).map(u=>(u+.5)*scale);
  const region={subject:{photo:'subject',kind:'image',x:l*scale,y:t*scale,w:(right-l)*scale,h:(bottom-t)*scale},
    test:(u,v)=>!!rgba[4*(Math.floor(v/scale)*w+Math.floor(u/scale))+3]};
  return {region,body:pos(100,100),fruit:pos(x,y),parts:split(region,rgba,w,h,w*scale,h*scale),scale,w,h};
}
test('Foreground split keeps adjacent flat objects exclusive in 24 orientations, palettes and densities',()=>{
  for(const tint of [0,1,2])for(const scale of [1,2])for(const mirrored of [false,true])for(const turned of [false,true]){
    const {region,body,fruit,parts,w,h}=sample({scale,mirrored,turned,tint});
    assert.equal(parts?.length,2);
    assert(parts[0].test(...body)&&!parts[1].test(...body));
    assert(!parts[0].test(...fruit)&&parts[1].test(...fruit));
    for(let i=0;i<w*h;i++){
      const x=(i%w+.5)*scale,y=(Math.floor(i/w)+.5)*scale;
      assert.equal(+parts[0].test(x,y)+ +parts[1].test(x,y),+region.test(x,y));
    }
  }
});
test('No split for internal marks, rectangular stripes, rings, small dots or textured areas',()=>{
  for(const change of [{x:100,y:116},{rect:true},{ring:true},{r:7},{grain:true},{x:110,y:64},{x:124,r:22}]){
    assert.equal(sample(change).parts,undefined,JSON.stringify(change));
  }
});

// A single capture-resolution fringe is missing from the thumbnail.
function markSample(s,extra=()=>{}){
  const w=32*s,n=w*w,rgba=new Uint8ClampedArray(4*n),seed=new Uint8Array(n);
  const paint=(x,y,v,a=255)=>rgba.set([v,v,v,a],4*(x+y*w));
  for(let y=0;y<w;y++)for(let x=0;x<w;x++){
    const edge=Math.max(Math.abs(x+.5-16*s),Math.abs(y+.5-16*s));
    const body=edge<9*s&&edge>=4*s;
    paint(x,y,body?255:edge<9*s+1&&edge>=9*s?92:0);
    seed[x+y*w]=+body;
  }
  extra({paint,rgba,seed,w});
  return {w,rgba,seed,mark:require('../app/foreground.js').smallMark(rgba,w,w,s,seed)};
}
test('Recover only the measured missing edge and keep the hole open at each density',()=>{
  const {unmix}=require('../app/foreground.js');
  for(const s of [1,2,3]){
    const {w,rgba,seed,mark}=markSample(s);
    assert(mark);
    const original=rgba.slice();
    unmix(rgba,mark,new Uint8ClampedArray(4*256)); // black paper
    for(let i=0;i<w*w;i++){
      const tone=original[4*i];
      assert.equal(mark.mask[i],+(tone>0));
      assert.equal(seed[i],+(tone===255));
      if(tone){
        assert.equal(rgba[4*i+3],tone);
        assert.equal(rgba[4*i],255);
      }
    }
  }
});
test('Refuse neighboring marks, attached tails, multicolor paint and invalid samples',()=>{
  for(const s of [1,2])for(const extra of [
    ({paint})=>paint(0,0,180),
    ({paint})=>paint(3*s,3*s,255),
    ({paint})=>paint(9*s,10*s,255,93),
    ({rgba,w})=>rgba.set([180,5,60],4*(9*s+10*s*w)),
    ({paint})=>{for(let i=2*s;i<=7*s;i++)paint(i,16*s,255)},
    ({seed})=>seed.fill(0)
  ])assert.equal(markSample(s,extra).mark,undefined);
  const {smallMark}=require('../app/foreground.js'),{w,rgba,seed}=markSample(1);
  for(const bad of [0,.5,4,NaN])assert.equal(smallMark(rgba,w,w,bad,seed),undefined);
  assert.equal(smallMark(rgba,w,w,1,seed.slice(1)),undefined);
  assert.equal(smallMark(rgba.slice(1),w,w,1,seed),undefined);
});
test('Keep collinear interior detail opaque and exclude a second island even in a loose mask',()=>{
  const {unmix}=require('../app/foreground.js');
  const {w,rgba,mark}=markSample(1,({paint})=>paint(9,10,124));
  assert(mark);unmix(rgba,mark,new Uint8ClampedArray(4*256));
  const j=4*(10*w+9);
  assert.deepEqual(Array.from(rgba.slice(j,j+4)),[124,124,124,255]);
  const pair=markSample(1,({paint,seed})=>{paint(3,3,255);seed.fill(1)});
  assert.equal(pair.mark,undefined);
});
test('A one-pixel bridge cannot expand the capture mask into a recognized word',()=>{
  const {growsInto}=require('../app/foreground.js');
  for(const s of [1,2]){
    const w=28*s,seed=new Uint8Array(w*w),mask=seed.slice();
    for(let y=6*s;y<22*s;y++)seed.fill(1,y*w+6*s,y*w+22*s);
    mask.set(seed);
    for(let y=12*s;y<16*s;y++)mask.fill(1,y*w+23*s,y*w+24*s);
    mask.fill(1,13*s*w+22*s,13*s*w+23*s);
    const hit=(x,y)=>growsInto({mask,w},seed,14,14,s,{x,y,w:1,h:4});
    assert(hit(37,26));assert(hit(37.9,26.1));
    assert(!hit(38,26));assert(!hit(26,26));assert(!hit(37,30));
  }
});

test('A nearby stroke narrows a compact repair only on an observed flat field',()=>{
  const {tightField}=require('../app/foreground.js');
  for(const s of [1,2]){
    const w=28*s,paint=new Uint8ClampedArray(4*w*w).fill(255);
    const selected=i=>i%w>=6*s&&i%w<22*s&&i/w>=6*s&&i/w<22*s;
    for(let i=0;i<w*w;i++)if(selected(i))paint.set([0,0,0,255],4*i);
    const tested=()=>tightField(paint,w,w,s,selected);
    assert(!tested());
    for(let x=23*s;x<24*s;x++)for(let y=12*s;y<16*s;y++)paint.set([0,0,0,255],4*(y*w+x));
    assert(tested());
    for(const [k,v] of [[5,224],[7,31],[4*w*(w-1),120]]){
      paint[k]=v;assert(!tested());paint[k]=255;
    }
    for(let i=0;i<w*w;i+=4)if(!selected(i))paint[4*i]=129;
    assert(!tested());
  }
});
