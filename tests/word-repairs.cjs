'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const board={capture:{width:128,height:64,scale:1}};
const ctx=vm.createContext({window:{},current:()=>board,atob,btoa});
vm.runInContext(fs.readFileSync('app/photo.js','utf8'),ctx);
const {sharedText,overlaps,encode}=ctx.window.Photo;
function lift(s,x,y,i,j){
  const mask=new Uint8Array(24*18*s*s);
  mask[j*24*s+i]=1;
  return {x,y,w:24,h:18,kind:'text',source:'capture',photoMask:encode(mask)};
}
test('the second word can extend into a repair even when raw OCR bounds just touch',()=>{
  const a=lift(1,0,0,23,7),b={kind:'text',photo:'word',x:24,y:1,w:20,h:10};
  assert.equal(overlaps(b,a),true);
  assert.equal(overlaps({...b,leftLimit:24},a),false);
  assert.equal(overlaps({...b,x:27},a),false);
  assert.equal(overlaps({...b,kind:'button'},a),false);
});
for(const scale of [1,2]){
  test('real support intersections in both directions at '+scale+'x',()=>{
    board.capture.scale=scale;
    // Directly enumerate the intersection of two clipped repairs. Include
    // origin shifts that leave one ink center outside the opposing crop.
    const s=scale;
    const area=(a,i,j)=>{
      const pixels=new Set();
      for(let y=Math.max(0,j-1);y<=Math.min(j+1,a.h*s-1);y++)
        for(let x=Math.max(0,i-1);x<=Math.min(i+1,a.w*s-1);x++)pixels.add((y+a.y*s)*512+x+a.x*s);
      return [...pixels];
    };
    for(const dx of [18,21,23,24])for(const dy of [0,15,17,18]){
      for(let d=-2;d<=3;d++)for(let g=-2;g<=3;g++){
        const i=Math.min(24*s-1,dx*s+d),j=Math.min(18*s-1,Math.max(0,dy*s+g));
        const a=lift(s,0,0,i,j),b=lift(s,dx,dy,1,1);
        const left=area(a,i,j),right=area(b,1,1);
        const overlap=left.some(t=>right.includes(t));
        assert.equal(sharedText(a,b,s),overlap);
        assert.equal(sharedText(b,a,s),overlap);
        assert.equal(sharedText(a,{...b,source:'another'},s),false);
      }
    }
  });
}
test('inline save uses the completed source mask and preserves blocking on mismatched sources',()=>{
  board.capture.scale=1;
  board.items=[{id:'capture'}];
  const first={...lift(1,0,0,22,7),kind:'text'};
  const next={...lift(1,20,0,6,7),kind:'text'};
  const {disjoint}=ctx.window.Photo;
  assert.equal(disjoint(next,first),true);
  assert.equal(disjoint({...lift(1,20,0,4,7),kind:'text'},first),false);
  assert.equal(disjoint({...next,source:'stale'},first),false);
  assert.equal(disjoint({...next,repair:true},first),false);
  assert.equal(disjoint({...next,parentId:'button'},first),false);
});
test('clipped repairs at opposite corners give the same verdict in either order',()=>{
  const mark=x=>({x,y:x,w:3,h:3,source:'capture',kind:'text',photoMask:encode([1,0,0,0,0,0,0,0,0])});
  for(const [x,overlap] of [[1,false],[2,true]]){
    assert.equal(sharedText(mark(x),mark(3),1),overlap);
    assert.equal(sharedText(mark(3),mark(x),1),overlap);
  }
});

test('a flat repair matches opaque paper and preserves unmasked neighboring marks',()=>{
  const frame={window:{},atob,btoa,current:()=>board,
    ImageData:class {constructor(data){this.data=data}},
    AnteMatte:require('../app/cutout.js'),
    document:{createElement:()=>({getContext(){return {putImageData:image=>{this.data=image.data}}}})}};
  vm.runInNewContext(fs.readFileSync('app/photo.js','utf8'),frame);
  for(const s of [1,2])for(const rgb of [[0,0,0],[246,224,123]])for(const neighbor of [false,true]){
    const w=26*s,h=16*s,n=w*h,d=new Uint8ClampedArray(4*n),mask=new Uint8Array(n);
    const fg=rgb[0]?[35,19,4]:[243,246,255];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x;mask[i]=+(x>=8*s&&x<14*s&&y>=4*s&&y<11*s);
      d.set([...(mask[i]||neighbor&&x===2&&y>2&&y<h-3?fg:rgb),255],i*4);
    }
    const a={kind:'text',x:0,y:0,w:w/s,h:h/s,photoMask:encode(mask)};
    const pair={data:d,mask,inspectPaper:true};
    const patch=frame.window.Photo.patch(null,a,s,[],pair);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=4*(y*w+x);
      // The one-pixel fringe has the exact paper color already.
      // Leave it transparent, just as on the interpolation path.
      const paint=mask[y*w+x];
      if(paint)assert.deepEqual([...patch.data.subarray(j,j+4)],[...rgb,255]);
      else assert.equal(patch.data[j+3],0);
    }
    assert.deepEqual(Array.from(pair.ink),fg);
  }
});

test('the spatial shortcut retains every intersecting pair, including a row boundary and a tall span',()=>{
  const {regionIndex}=require('../app/engine.js');
  for(const s of [1,2]){
    const words=Array.from({length:480},(_,k)=>lift(s,31*(k%16),Math.floor(k/16)*16,4*s,14*s));
    words.push({...words[0],y:0,w:24,h:479,photoMask:encode(new Uint8Array(24*479*s*s))});
    for(const y of [14,30,46,126,174])words.push(lift(s,0,y,4*s,1));
    words.push({...words[0],source:'second'});
    for(const list of [words,[...words].reverse()]){
      const index=regionIndex(),stack=[];
      let positive=0;
      for(const a of list){
        const match=b=>sharedText(a,b,s);
        const expected=stack.some(match);if(expected)positive++;
        assert.equal(index.some(a,match),expected);
        index.add(a);stack.push(a);
      }
      assert(positive>0);
    }
  }
});
