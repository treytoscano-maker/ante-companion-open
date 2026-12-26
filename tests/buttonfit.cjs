'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fit=require('../app/buttonfit.js');
function control(s,mode){
 const w=98*s,h=34*s,data=new Uint8ClampedArray(w*h*4);
 const face=mode==='dark'?[12,31,55,255]:mode==='outline'?[0,0,0,0]:[255,255,255,255];
 const ink=mode==='dark'?[255,255,255,255]:[42,62,79,255];
 const rect=(x,y,width,height,tone=ink)=>{
   for(let j=y*s;j<(y+height)*s;j++)for(let i=x*s;i<(x+width)*s;i++)data.set(tone,4*(i+w*j));
 };
 rect(0,0,98,34,mode==='outline'?ink:face);
 rect(1,1,96,32,face);
 for(let i=0;i<8;i++)rect(22+7*i,10,5,14);
 rect(21,10,1,14,mode==='outline'?[42,62,79,95]:[107,98,112,255]);
 return {data,w,h,s,rect,face,ink};
}
for(const s of [1,2])for(const mode of ['light','dark','outline']){
 test('Label and border stay at native scale, '+mode+' at '+s+'x',()=>{
   const {data,w,h,face,ink}=control(s,mode);
   const keep=new Uint8ClampedArray(data);
   const f=fit.measure(data,w,h,s);
   assert(f);assert.deepEqual(f.box,[21*s,10*s,55*s,14*s]);
   for(const [u,v] of [[w,h],[w,h+12*s],[w+41*s,h],[w+9*s,h+9*s],[w-16*s,h-5*s]]){
    const out=fit.resize(data,f,u,v);
    assert(out);const l=Math.round((u-w)/2),t=Math.round((v-h)/2);
    for(let y=0;y<v;y++)for(let x=0;x<u;x++){
      const dst=(x+u*y)*4,src=((x-l)+w*(y-t))*4;
      const rim=x<s||x>=u-s||y<s||y>=v-s;
      const inside=x>=21*s+l&&x<76*s+l&&y>=10*s+t&&y<24*s+t;
      const expected=inside?data.subarray(src,src+4):rim&&mode==='outline'?ink:face;
      for(let c=0;c<4;c++)if(out[dst+c]!==expected[c])assert.fail([x,y,u,v,'changed channel',c]);
    }
   }
   assert.equal(fit.resize(data,f,28*s,20*s),undefined);
   assert.deepEqual(data,keep);
 });
}
test('Do not take a gradient, a mask break, corner collision or flat icon for an isolated label',()=>{
 for(const s of [1,2])for(const mode of ['light','outline']){
  for(const changed of [
    c=>c.rect(0,0,98,34,c.face),
    c=>c.rect(22,0,1,10),c=>c.rect(22,10,1,24),
    c=>c.rect(2,3,2,2),c=>c.rect(2,16,3,1),
    c=>{for(let x=0;x<98;x++)c.rect(x,1,1,32,[x*2,98,122,255])}
  ]){
   const c=control(s,mode);changed(c);assert(!fit.measure(c.data,c.w,c.h,s),String(changed));
  }
 }
 const d=control(1,'outline');d.rect(35,0,1,1,d.face);
 assert(!fit.measure(d.data,d.w,d.h,1));
});
