'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Room=require('../app/room.js'),Backdrop=require('../app/backdrop.js'),Texture=require('../app/texture.js');
const KD=require('../app/engine.js'),Changes=require('../app/changes.js');
function plate(w,h,draw){
  const data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)data.set([...draw(x,y),255],4*(y*w+x));
  return {width:w,height:h,data};
}
function studio(left,right){
  return plate(680,360,(x,y)=>{
    const line=168+Math.round(.052*x);
    if(y>=line&&y<=line+1&&(left&&x<153||right&&x>=546))return [7,6,5];
    if(y>line)return [62,52,44];
    return x>421-.06*y?[204,113,47]:[48,80,94];
  });
}
const box=[153,94,393,159];
test('Separate two panels and floor only with a confirmed seam on both sides',()=>{
  const {floor,joint}=Room.infer(studio(true,true),box);
  assert.ok(Math.abs(168-floor[0])<=2);assert.ok(Math.abs(.052-floor[1])<.006);
  assert.ok(Math.abs(421-joint[0])<3);assert.ok(Math.abs(-.06-joint[1])<.023);
  for(const sides of [[false,true],[true,false],[false,false]])assert.equal(Room.infer(studio(...sides),box),undefined);
  assert.equal(Room.infer(studio(true,true),[0,10,500,250]),undefined);
});
test('A wall repair carries the correct panel color and floor through the subject',()=>{
  const photo=studio(true,true),plan=Room.infer(photo,box),[x,y,w,h]=box;
  const mask=new Uint8Array(w*h);
  for(let i=0;i<w*h;i++){
    const u=x+i%w,v=y+Math.floor(i/w);
    if(((u-x-w/2)/(w/2))**2+((v-y-h/2)/(h/2))**2<1){
      mask[i]=1;photo.data.set([255,0,221,255],4*(v*photo.width+u));
    }
  }
  const {pixels}=Room.restore(photo,{...plan,shadow:true},{x,y,w,h,mask},new Uint8ClampedArray(photo.data.length));
  const pixel=(u,v)=>Array.from(pixels.slice(4*(v*680+u),4*(v*680+u)+4));
  assert.deepEqual(pixel(20,23),[0,0,0,0]);
  assert.ok(pixel(220,158)[2]>pixel(220,158)[0]);assert.ok(pixel(462,158)[0]>pixel(462,158)[2]);
  assert.ok(pixel(266,183)[0]<20);assert.ok(pixel(340,212)[2]<125);
  assert.equal(pixel(340,212)[3],255);
});
test('Unknown smooth pixels use their entire surround with no mutation of known pixels',()=>{
  const W=163,H=81,photo=plate(W,H,(x,y)=>[x+y,92+y,x/2+16]),base=photo.data;
  const hole=new Uint8Array(W*H),input=base.slice();
  for(let y=8;y<65;y++)for(let x=31;x<142;x++){
    const i=y*W+x;hole[i]=1;input.set([239,3,8,100],4*i);
  }
  const next=Backdrop.extend(input,W,H,hole);
  let sum=0,peak=0,count=0;
  for(let i=0;i<hole.length;i++){
    if(!hole[i]){for(let c=0;c<4;c++)assert.equal(next[4*i+c],base[4*i+c]);continue}
    assert.equal(next[4*i+3],255);
    for(let k=0;k<3;k++){
      const delta=Math.abs(next[4*i+k]-base[4*i+k]);sum+=delta;peak=Math.max(peak,delta);count++;
    }
  }
  assert.ok(sum/count<1.9,'average channel error '+sum/count);assert.ok(peak<=6,'peak error '+peak);
  assert.equal(Backdrop.extend(input,W,H,hole.fill(1)),undefined);
});
test('Round controls protect all four exposed corners and include the center',()=>{
  const shape=Backdrop.footprint(120,44,22);
  for(const p of [0,119,5160,5279])assert.equal(shape[p],0);
  for(const p of [22,50,22*120,22*120+119])assert.equal(shape[p],1);
});
test('Colored foreground marks stay separate on a mixed background',()=>{
  const photo=plate(280,100,(x,y)=>x>=30&&x<98&&y>=37&&y<40?[243,224,17]:x<52?[21,26,36]:[102,118,122]);
  const letter=Room.lettering(photo,[[24,30,111,28]]);
  for(let x=30;x<98;x++)assert.equal(letter[4*(38*280+x)+3],255);
  assert.equal(letter[4*(33*280+51)+3],0);
});
function saved(){
  const doc=KD.demo(),b=KD.board('Test',680,360),src='data:image/png;base64,AA==';
  doc.boards=[b];b.capture={source:'manual',ref:'test',digest:null,width:680,height:360,scale:1,pixelWidth:680,pixelHeight:360};
  b.items=[KD.object('image','Base',0,0,680,360,{id:'base',lock:true,role:'source',src}),
    KD.object('image','Watch',155,87,393,159,{src,lift:{source:'base',kind:'image',method:'suggested',repair:false,estimated:true,
      x:153,y:94,w:393,h:159,fill:'#cccccc',photoMask:Buffer.alloc(Math.ceil(393*159/8),255).toString('base64'),
      scene:{mode:'studio',shadow:true,plan:{box:[...box],floor:[168,.052],joint:[421,-.06]},words:[[56,236,125,28]]}}})];
  return {doc,b,a:b.items[1].lift};
}
test('Reject malformed saved scene measurements, masks and source bytes',()=>{
  const {doc}=saved();assert.deepEqual(KD.validate(KD.clone(doc)),doc);
  for(const change of [
    q=>q.mode='css',q=>q.plan.floor[1]=1,q=>q.plan.floor[0]=NaN,q=>q.plan.box[1]=-3,
    q=>q.plan.joint[0]=Infinity,q=>q.words[0][0]=640,q=>q.words.push(null),q=>q.words=Array(41).fill(q.words[0]),
    q=>q.shadow=1,q=>q.manual=1,q=>q.mode='source',q=>q.plate=[0,0,1,1,'AABB'],q=>q.stencil='AAAA',q=>q.radius=3,
    q=>q.plan.corners=[],q=>q.url='file:example',q=>{q.mode='source';q.plate=[0,0,1,2,'ABCD']}
  ]){
    const {doc,a}=saved();change(a.scene);assert.throws(()=>KD.validate(doc),/Invalid Ante Companion/);
  }
});
test('Photo texture never borrows covered material or reserved page lettering',()=>{
  const W=460,H=280,box={x:119,y:88,w:210,h:114},words=[[90,54,110,28]];
  const support=Uint8Array.from({length:box.w*box.h},(_,p)=>{
    const x=p%box.w,y=Math.floor(p/box.w);
    return +(x===41||x>=15&&x<194&&y>=20&&y<98);
  });
  const fill=rgb=>{
    const img=plate(W,H,(x,y)=>{
      if((x>=90&&x<200&&y>=54&&y<82)||
        x>=box.x&&y>=box.y&&x<box.x+box.w&&y<box.y+box.h&&support[(y-box.y)*box.w+x-box.x])return rgb;
      return [62+(x+y*3)%31,54+y*.32,131+(x*y)%40];
    });
    const copy=img.data.slice();
    const patch=Texture.material(img,box,support,words,Backdrop.extend);
    assert.deepEqual(img.data,copy);assert.ok(patch);
    return patch;
  };
  const result=fill([255,220,4]),changed=fill([8,245,239]);
  assert.ok(result.every((v,i)=>v===changed[i]));
  const samples=new Set();
  for(let i=0;i<support.length;i++){
    assert.equal(result[i*4+3],support[i]*255);
    if(support[i])samples.add(result[i*4]);
  }
  assert.ok(samples.size>=9);
  assert.equal(Texture.material(plate(60,40,()=>[9,20,27]),{x:0,y:0,w:60,h:40},
    new Uint8Array(2400).fill(1),[],Backdrop.extend),undefined);
});
test('A broad shadow must end at the next text row or page divider',()=>{
  const W=400,H=240,cut={x:70,y:70,w:240,h:75,mask:new Uint8Array(240*75).fill(1)};
  const image=plate(W,H,(x,y)=>y>=168?[230,230,230]:[69,72,74]);
  const cast={base:145,depth:85,bottom:new Int16Array(240).fill(144)};
  assert.ok(!Texture.under(plate(W,H,()=>[83,90,91]),cut));
  for(const maximum of [157,168]){
    const words=maximum===157?[[138,157,74,12]]:[];
    const {box,support}=Texture.footprint(image,cut,words,Room.extent(cut),cast);
    const has=y=>support[(y-box.y)*box.w+174-box.x];
    assert.equal(has(153),1);assert.equal(has(maximum),0);assert.equal(has(maximum+2),0);
  }
});
test('The brief describes scene intent and keeps source samples local',()=>{
  const {doc,b,a}=saved();
  let msg=Changes.describe(b,null,680,{compact:true});
  assert.match(msg,/wall panels/);assert.match(msg,/contact shadow/);assert.match(msg,/page lettering/);
  a.scene.mode='source';a.scene.plate=[200,160,2,1,'ABCDDEFG'];a.scene.shadow=false;
  KD.validate(doc);msg=Changes.describe(b,null,680,{compact:true});
  assert.match(msg,/supplied background/);assert.match(msg,/unshadowed/);
  assert.doesNotMatch(msg,/ABCDDEFG|data:image|hatch/i);
});

test('A translated text grid has a lossless group brief within the Mac transfer budget',()=>{
  const b=KD.board('Grid',3000,1200);
  const source=KD.object('image','Source',0,0,b.width,b.height,{role:'source',lock:true});
  b.items=[source];b.capture={width:b.width,height:b.height,scale:1};
  for(let row=0;row<30;row++)for(let col=0;col<40;col++){
    const x=18+col*54,y=21+row*34;
    b.items.push(KD.object('image','Word',x-8.5,y+15,40,18,
      {lift:{x,y,w:40,h:18,source:source.id,kind:'text',method:'suggested',photoMask:'AAAA'}}));
  }
  const note=Changes.describe(b,null,b.width,{compact:true,protect:'Keep the footer.'});
  assert(note.length+2000<24000);
  assert.match(note,/1200 selected words together 8.5 px left and 15 px down/);
  assert.match(note,/typeface, size, weight, color, spacing/);
  assert.match(note,/Keep the footer\./);
  const values=key=>note.match(new RegExp(key+' = ([0-9, ]+)'))[1].split(', ').map(Number);
  const xs=values('X'),ys=values('Y');
  assert.deepEqual(ys.flatMap(y=>xs.map(x=>[x,y])),b.items.slice(1).map(o=>[o.lift.x,o.lift.y]));
  assert.match(note,/40 × 18 px/);
});

test('Sparse, partly hidden and separately styled layers never imply an unselected frame',()=>{
  const b=KD.board('Mixed',750,640);
  const s=KD.object('image','Source',0,0,b.width,b.height,{role:'source',lock:true});
  b.items=[s];b.capture={width:b.width,height:b.height,scale:2};
  for(let row=0;row<4;row++)for(let col=0;col<3;col++){
    const x=52+col*60,y=60+row*30;
    b.items.push(KD.object('image','Word',x+10,y,40,18,
      {lift:{x,y,w:40,h:18,source:s.id,kind:'text',method:'suggested',photoMask:'AAAA'}}));
  }
  b.items[1].hidden=true;b.items[2].privateNote=true;
  b.items[3].w=70;b.items[4].r=12;b.items[5].x+=4;
  b.items[6].name='Brand seal';
  b.items[7].design={mode:'ink',ink:'#ff3232'};
  const msg=Changes.describe(b,null,b.width,{compact:true});
  assert.doesNotMatch(msg,/combination|\(52,60|\(112,60/);
  assert.match(msg,/5 selected words together 10 px right/);
  for(const k of b.items.slice(8).map(o=>o.lift))assert(msg.includes('('+[k.x,k.y,k.w,k.h].join(',')+')'));
  assert.match(msg,/Resize/);assert.match(msg,/rotated 12°/);assert.match(msg,/14 px right/);
  assert.match(msg,/Brand seal/);assert.match(msg,/#ff3232/);
  assert.doesNotMatch(Changes.describe(b,null,b.width,{compact:true,button:{x:1,y:1,w:5,h:5}}),/selected words together/);
  const copy=KD.clone(b);
  assert.doesNotMatch(Changes.describe(b,copy,b.width,{compact:true}),/selected words together/);
  for(const scale of [1,2]){
    b.capture.scale=scale;
    const center=8+.5/scale;
    for(const o of b.items.slice(8))o.x=o.lift.x+center-.001;
    b.items[12].x=b.items[12].lift.x+center+.001;
    const split=Changes.describe(b,null,b.width,{compact:true});
    assert.ok(split.includes('4 selected words together '+(center-.001)+' px right'));
    assert.ok(split.includes((center+.001)+' px right'));
    assert.doesNotMatch(split,/5 selected words together/);
  }
});

test('only connected, faint corner coverage can extend a square on uniform paper',()=>{
  const w=52,h=50,W=w+8,d=new Uint8ClampedArray(4*W*(h+8));
  const base=[232,214,220,255],face=[32,114,20,255],shade=[212,204,200,255];
  const set=(x,y,rgb)=>d.set(rgb,4*((y+4)*W+x+4));
  const read=()=>Backdrop.squareFringe(d,w,h);
  for(let y=-4;y<h+4;y++)for(let x=-4;x<w+4;x++)
    set(x,y,x<0||x>=w||y<0||y>=h?base:face);
  assert.equal(read(),undefined);
  for(const [i,[x,y]] of [[-1,5],[8,-1],[w,6],[w-9,h]].entries()){
    set(x,y,shade);
    assert.deepEqual(read(),[0,1,2,3].map(j=>+(i===j)));
    set(x,y,base);
  }
  set(-1,7,shade);set(w,7,shade);
  assert.deepEqual(read(),[1,0,1,0]);
  for(const [x,y,color] of [[-1,20,shade],[-2,7,shade],[-1,8,[212,204,210,255]],
      [-1,6,face],[-1,-1,shade],[w+3,h,shade],[w,2,[232,214,220,251]]]){
    set(x,y,color);assert.equal(read(),undefined);set(x,y,base);
  }
  set(0,7,base);assert.equal(read(),undefined);
  set(1,7,base);assert.equal(read(),undefined);
  assert.equal(Backdrop.squareFringe(d.subarray(1),w,h),undefined);
});
test('A single flat seam can continue across a product only with matching evidence on both sides',()=>{
  for(const s of [1,2])for(const alongColumn of [false,true]){
    const W=180*s,H=150*s,box={x:29*s,y:15*s,w:118*s,h:120*s},support=new Uint8Array(box.w*box.h);
    for(let v=5*s;v<box.h-5*s;v++){
      const r=Math.max(0,15*s-Math.min(v,box.h-v));
      support.fill(1,v*box.w+4*s+r,(v+1)*box.w-4*s-r);
    }
    const solid=[34,55,11],dark=[48,87,125],light=[202,189,173];
    const covered=(x,y)=>x>=box.x&&x<box.x+box.w&&y>=box.y&&y<box.y+box.h&&support[(y-box.y)*box.w+x-box.x];
    const paint=(x,y)=>covered(x,y)?solid:(alongColumn?x:y)<80*s?dark:light;
    const base=plate(W,H,paint),same=base.data.slice();
    const fit=im=>Texture.splitField(im,box,support);
    const patch=fit(base);assert(patch);assert.deepEqual(base.data,same);
    const truth=new Uint8ClampedArray(patch.length);
    for(let i=0;i<support.length;i++)if(support[i]){
      const x=box.x+i%box.w,y=box.y+Math.floor(i/box.w);
      truth.set([...((alongColumn?x:y)<80*s?dark:light),255],4*i);
    }
    assert.deepEqual(patch,truth);
    const reject=fn=>assert.equal(fit(plate(W,H,(x,y)=>fn(x,y,paint(x,y))||paint(x,y))),undefined);
    reject((x,y,c)=>c===light&&(alongColumn?y:x)<50*s&&(alongColumn?x:y)<81*s&&dark);
    reject((x,y,c)=>c===light&&(alongColumn?x:y)===95*s&&dark);
    reject((x,y,c)=>c===light&&(alongColumn?x:y)===85*s&&[202,188,173]);
    reject((x,y,c)=>c===light&&dark);
    const transparent=plate(W,H,paint);
    transparent.data[4*((alongColumn?20*s-2:82*s)*W+(alongColumn?82*s:33*s-2))+3]=0;
    assert.equal(fit(transparent),undefined);
    const hole=65*s*box.w+60*s;support[hole]=0;
    assert.equal(fit(base),undefined);
  }
});
