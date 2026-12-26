'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {findRegions}=require('../../app/regions.js');
function actions({open=false,empty=false,single=false,mirror=false}={}){
  const w=572,h=146,data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let r=x<290?30:24+(x*3+y*5)%17+Math.floor(y/2);
    const u=x-300,v=y-50;
    if(!single&&x>=35&&x<275&&v>=0&&v<46){
      r=234;
      if(x>120&&x<190&&v>16&&v<30&&x%6<3)r=20;
    }
    if(u>=0&&u<240&&v>=0&&v<46){
      // The four corners fade into the background.
      const dx=Math.min(u,239-u),dy=Math.min(v,45-v);
      if((dx+dy>=4&&Math.min(dx,dy)===0)&&(!open||u!==239))r=241;
      if(!empty&&u>77&&u<163&&v>16&&v<30&&x%6<3)r=241;
    }
    data.set([r,r,r,255],(y*w+(mirror?w-1-x:x))*4);
  }
  return findRegions(data,w,h).filter(o=>o.name==='Outlined button');
}
test('Recognize a complete outlined action beside its filled peer over a varying backdrop',()=>{
  for(const mirror of [false,true]){
    const boxes=actions({mirror});
    assert.deepEqual(boxes.map(o=>[o.x,o.y,o.w,o.h]),[[mirror?32:300,50,240,46]]);
  }
});
test('Open, blank and unpaired borders cannot earn an inferred action',()=>{
  for(const flags of [{open:true},{empty:true},{single:true}])assert.deepEqual(actions(flags),[]);
});
