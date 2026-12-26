'use strict';
const {findRegions}=require('../app/regions.js'),assert=require('node:assert/strict');
function draw(dark,scale,type){
  const w=250*scale,h=118*scale,buf=new Uint8ClampedArray(4*w*h),base=dark?28:245;
  function mark(x,y,d){
    const i=4*(x+y*w);
    buf[i]=buf[i+1]=buf[i+2]=base+(dark?d:-d);buf[i+3]=255;
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=(x+.5)/scale,v=(y+.5)/scale;
    let d=0;
    if(v>=62&&v<102){
      if(v<63||v>=101||u<1||u>=249&&type!=='open')d=19;
      if(type==='fill')d=10;
      if(type!=='blank'&&v>=75&&v<89&&u>94&&u<156&&Math.floor(u)%9>3)d=130;
    }
    const dist=Math.hypot(u-55,v-31);
    if(Math.abs(dist-17)<=.75&&!(type==='open'&&u>=68)&&type!=='square')d=27;
    if(type==='square'&&Math.abs(Math.max(Math.abs(u-55),Math.abs(v-31))-17)<=.75)d=27;
    if(type!=='blank'&&dist<7&&Math.abs(Math.abs(u-55)-Math.abs(v-31))<=1.4)d=156;
    mark(x,y,d);
  }
  return findRegions(buf,w,h);
}
for(const dark of [false,true])for(const scale of [1,2]){
  for(const type of ['solid','fill','open','blank','square']){
    const hits=draw(dark,scale,type);
    const icon=hits.find(o=>o.unit==='icon'),button=hits.find(o=>o.unit==='control'&&o.w>=248*scale);
    assert.equal(!!icon,['solid','fill'].includes(type),JSON.stringify({dark,scale,type,icon}));
    assert.equal(!!button,!['open','blank'].includes(type),JSON.stringify({dark,scale,type,button}));
    if(icon)assert([icon.x,icon.y,icon.w,icon.h].every((n,i)=>Math.abs(n/scale-[38,14,34,34][i])<=3));
  }
}
console.log('PASS 20 scenes with light and dark crop edges and rings, including open, blank and square controls');

// A one-pixel stroke on a curved edge doesn't make a long vertical
// line. Test the closed shape, not just text or two parallel rules.
for(const dark of [true,false])for(const type of ['outline','fill','blank','open','disk','swatch']){
  const w=212,h=84,data=new Uint8ClampedArray(4*w*h);
  const disk=['disk','swatch'].includes(type);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x+.5-w/2,v=y+.5-h/2;
    const d=Math.hypot(Math.max(0,Math.abs(u)-(disk?0:50)),v);
    let delta=0;
    if(d<20&&(type!=='open'||u<60)&&(type==='fill'||disk||d>=19))delta=12;
    if(!['blank','swatch'].includes(type)&&Math.abs(v)<6&&
      (disk?Math.abs(u)<2:Math.abs(u)<26&&x%8<4))delta=142;
    const i=4*(w*y+x);
    data[i]=data[i+1]=data[i+2]=dark?14+delta:247-delta;
    data[i+3]=255;
  }
  const hits=findRegions(data,w,h);
  const unit=hits.find(o=>o.unit===(disk?'icon':'control')&&Math.abs(o.x+o.w/2-w/2)<3);
  assert.equal(!!unit,['outline','fill','disk'].includes(type),type+' dark='+dark);
  if(unit)assert(Math.abs(unit.w-(disk?40:140))<=2&&Math.abs(unit.h-40)<=2);
}
console.log('PASS 12 light and dark curved controls, open edges, empty frames and unmarked disks');
