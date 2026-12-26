'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const assembly=require('../app/assembly.js');
function specimen(){
  const width=440,height=190,data=new Uint8ClampedArray(width*height*4);data.fill(255);
  const box=(x,y,w,h,props={})=>({x,y,w,h,...props});
  const draw=(r,tone=10)=>{
    for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++)data.set([tone,tone,tone,255],4*(x+y*width));return r;
  };
  const sample=({x,y,w,h})=>{
    if(x<0||y<0||x+w>width||y+h>height)return;
    const out=new Uint8ClampedArray(w*h*4);
    for(let j=0;j<h;j++)out.set(data.slice(4*((y+j)*width+x),4*((y+j)*width+x+w)),j*w*4);
    return {x,y,w,h,data:out};
  };
  const ink=(x,y,w,h)=>draw(box(x,y,w,h,{kind:'text'}));
  const word=(x,y,w,h,body,line)=>box(x,y,w,h,{kind:'text',photo:'word',body,line});
  const choose=(selected,pool=selected,allow=()=>true)=>assembly.resolve(selected,pool,a=>a.body||'',sample,allow);
  return {draw,sample,box,ink,word,choose};
}
test('A centered shape needs a real perimeter and a matching peer before it owns the short label',()=>{
  const {draw,box,word,choose}=specimen();
  const a=box(18,20,42,32,{kind:'shape'}),b=box(72,20,86,32,{kind:'button'});
  const t=draw(word(29,29,20,14,'OK')),items=[t,b];
  assert.deepEqual(choose(items,[a,b,t]),items);
  draw(a,227);draw(t);
  const list=choose(items,[a,b,t]);
  assert.equal(list.length,2);assert.deepEqual(list.find(o=>o.x===18)?.label,box(t.x,t.y,t.w,t.h));
  assert.deepEqual(choose(items,[a,t,b],o=>o.x!==18),items);
  assert.deepEqual(choose([t],[a,t,b]),[t]);
});
test('Complete phrases can include a rule, but two words alone or a crossing rule cannot prove a link',()=>{
  const {draw,box,word,choose}=specimen();
  const line=box(29,20,90,16);
  const a=draw(word(29,20,28,16,'Try',line)),b=draw(word(63,20,56,16,'Again',line));
  const peer=box(150,13,75,30,{kind:'button'}),both=[a,b,peer],pixel=box(29,20,90,16,{kind:'text'});
  assert.deepEqual(choose(both),both);
  const rule=draw(box(29,42,90,2));
  const grouped=choose(both,[a,b,peer,pixel]);
  assert.equal(grouped.length,2);const mark=grouped.find(o=>o.unit==='navigation');
  assert(mark&&mark.y+mark.h>rule.y+rule.h);
  assert.deepEqual(choose(both,[a,b,peer,pixel],()=>false),both);
  draw(box(17,42,124,2));assert.deepEqual(choose(both,[a,b,peer,pixel]),both);
});
test('Separate links, hand adjustments, incomplete coverage and a lone action retain the same member identities',()=>{
  const {draw,box,word,choose}=specimen();
  const line=box(25,40,127,15),a=draw(word(25,40,45,15,'Side',line)),b=draw(word(95,40,57,15,'View',line));
  const peer=box(240,29,82,33,{kind:'button'}),pixel=box(25,40,127,15,{kind:'text'});
  const all=[a,b,pixel,peer];
  assert.deepEqual(choose([a,b,peer],all),[a,b,peer]);
  assert.deepEqual(choose([a,peer],all),[a,peer]);
  b.manual=true;assert.deepEqual(choose([a,b,peer],all),[a,b,peer]);
  assert.deepEqual(choose([a,b],all),[a,b]);
});
test('An arrow needs visual evidence, a shared line, a separate peer and no overlapping control',()=>{
  const {draw,box,word,choose}=specimen();
  const line=box(22,20,100,18),a=word(22,20,65,18,'Pricing',line),b=word(98,20,24,18,'→',line);
  const peer=box(210,13,80,32,{kind:'button'}),choices=[a,b,peer];
  draw(box(23,23,62,12));draw(box(99,22,20,14));
  assert.deepEqual(choose(choices),choices);
  draw(box(99,22,20,14),255);draw(box(99,28,20,2));
  for(let i=0;i<7;i++){draw(box(112+i,22+i,2,2));draw(box(112+i,34-i,2,2))}
  const joined=choose(choices);
  assert.equal(joined.length,2);assert(joined.some(o=>o.joinedArrow));
  assert.deepEqual(choose(choices,[...choices,box(95,17,32,24,{kind:'button'})]),choices);
  b.line=null;assert.deepEqual(choose(choices),choices);
});

test('Only a detached underline matching an isolated caption can bridge all column gaps',()=>{
  const matte=require('../app/cutout.js');
  for(const s of [1,2]){
    const w=74*s,h=24*s,p=2*s,W=w+2*p;
    const d=new Uint8ClampedArray(W*(h+2*p)*4);
    const draw=(x,y,width,height,tone=12)=>{
      for(let j=y*s;j<(y+height)*s;j++)for(let i=x*s;i<(x+width)*s;i++)d.set([tone,tone,tone,255],4*((j+p)*W+i+p));
    };
    const reset=()=>{
      d.fill(255);
      for(let x=2;x<=68;x+=6)draw(x,3,4,10);
      draw(2,20,70,2);
    };
    const link=()=>matte.separate(d,w,h,s,'flatRule');
    reset();
    assert.equal(matte.separate(d,w,h,s,'flatMark'),undefined);
    const layer=link();assert(layer);
    assert(layer.patch.every(n=>n===255));
    for(let i=0;i<w*h;i++){
      const src=4*((Math.floor(i/w)+p)*W+p+i%w);
      assert.equal(layer.fg[i*4+3],d[src]===255?0:255);
    }
    for(const vandal of [
      ()=>draw(50,16,1,1),()=>draw(-1,20,2,1),()=>draw(22,20,3,2,255),
      ()=>draw(2,20,70,2,64),()=>draw(2,18,70,3),()=>draw(2,3,70,10),
      ()=>draw(2,1,70,1),()=>draw(2,15,70,1),()=>draw(2,13,1,7),
      ()=>{d[4*((8*s+p)*W+p+70*s)+1]=230},()=>{d[3]=254}
    ]){reset();vandal();assert.equal(!!link(),false,String(vandal))}
  }
});
test('A stray mark above a rule cannot be swept into the word',()=>{
  const {draw,box,word,choose}=specimen();
  const line=box(29,20,90,16),a=draw(word(29,20,28,16,'Try',line)),b=draw(word(63,20,56,16,'Again',line));
  const peer=box(150,13,75,30,{kind:'button'}),both=[a,b,peer],pixel=box(29,20,90,16,{kind:'text'});
  const pool=[a,b,peer,pixel];
  draw(box(29,44,90,2));draw(box(91,40,1,1));
  assert.deepEqual(choose(both,pool),both);
});
test('Single-click promotes peer shape buttons, underlined links with tight descenders, and solid buttons over imagery',()=>{
  // 1. Peer shape button
  const s1=specimen();
  s1.draw(s1.box(100,40,48,36),210);
  const ux=s1.word(112,50,24,16,'UX');
  const shape=s1.box(100,40,48,36,{kind:'shape'});
  const peer=s1.box(160,40,60,36,{kind:'button',unit:'control'});
  assert.equal(assembly.shapeButton(ux,[shape],[ux],s1.sample),undefined);
  const btn=assembly.shapeButton(ux,[shape,peer],[ux],s1.sample);
  assert.equal(btn?.kind,'button');assert.equal(btn?.w,48);
  // 2. Underlined link with tight 2px gap below descenders
  const s2=specimen();
  for(let u=40;u<190;u+=5)s2.draw(s2.box(u,40,3,15),25);
  s2.draw(s2.box(40,57,150,2),25);
  const line=s2.box(40,40,150,15,{kind:'text',photo:'line'});
  const w1=s2.word(40,40,65,15,'Explore',line);
  const w2=s2.word(112,40,78,15,'possible',line);
  const run=s2.box(40,40,150,15,{kind:'text'});
  const ulink=assembly.underlinedLink(w1,[run],[w1,w2],o=>o.body,s2.sample);
  assert(ulink?.underlined&&ulink.h>=20,'tight underline link resolved');
  // Without underline -> undefined
  s2.draw(s2.box(40,57,150,2),255);
  assert.equal(assembly.underlinedLink(w1,[run],[w1,w2],o=>o.body,s2.sample),undefined);
  // 3. Solid button over textured photo
  const s3=specimen();
  s3.draw(s3.box(0,0,440,190),70);
  s3.draw(s3.box(110,40,172,34),250);
  for(let u=147;u<242;u+=5)s3.draw(s3.box(u,50,3,13),20);
  const cta=s3.box(147,50,95,13,{kind:'text',photo:'line',body:'SHOP NOW'});
  const solid=assembly.solidButton(cta,[cta],s3.sample,{width:440,height:190});
  assert(solid?.kind==='button'&&solid.x===110&&solid.y===40&&solid.w===172&&solid.h===34);
  // Extra word inside -> rejected
  assert.equal(assembly.solidButton(cta,[cta,s3.word(115,50,20,12,'Extra')],s3.sample,{width:440,height:190}),undefined);
});
test('Icon+label actions pair real UI icons and brand marks while rejecting tiny prose bullets',()=>{
  // 1. OCR leading symbol + 2-word label beside a button (e.g., * Save PNG)
  const s1=specimen();
  s1.draw(s1.box(162,42,12,12),20); // 12x12 download icon
  s1.draw(s1.box(180,43,32,12),20); // Save
  s1.draw(s1.box(216,43,30,12),20); // PNG
  const line=s1.box(160,40,88,16,{kind:'text',photo:'line'});
  const w0=s1.word(160,40,16,16,'*',line);
  const w1=s1.word(180,40,32,16,'Save',line);
  const w2=s1.word(216,40,30,16,'PNG',line);
  const btn=s1.box(40,34,100,28,{kind:'button',unit:'control'});
  const hit=assembly.iconAction(w1,[btn],[w0,w1,w2],o=>o.body,s1.sample,{width:440,height:190});
  assert(hit?.unit==='navigation'&&hit.x<=162&&hit.x+hit.w>=246,'pairs leading icon + Save PNG');
  // Clicking directly on the leading icon itself keeps the icon independently selectable
  assert.equal(assembly.iconAction(w0,[btn],[w0,w1,w2],o=>o.body,s1.sample,{width:440,height:190}),undefined);
  // Tiny 3x3 bullet dot must be rejected
  const sb=specimen();
  sb.draw(sb.box(165,46,3,3),20);
  sb.draw(sb.box(180,43,32,12),20);
  const lb=sb.box(160,40,56,16,{kind:'text',photo:'line'});
  const bw0=sb.word(160,40,14,16,'•',lb),bw1=sb.word(180,40,32,16,'Note',lb);
  assert.equal(assembly.iconAction(bw1,[btn],[bw0,bw1],o=>o.body,sb.sample,{width:440,height:190}),undefined);
  // 2. Un-OCR'd leading brand mark left of isolated header word (e.g., Linear)
  const s2=specimen();
  s2.draw(s2.box(40,40,18,18),20); // 18x18 brand icon
  s2.draw(s2.box(66,42,56,14),20); // Linear
  const brand=s2.word(66,42,56,14,'Linear');
  const bHit=assembly.iconAction(brand,[],[brand],o=>o.body,s2.sample,{width:440,height:190});
  assert(bHit?.unit==='navigation'&&bHit.x<=40&&bHit.x+bHit.w>=122,'pairs un-OCR brand logo + word');
});
test('Vertical flat menu stack resolves mid-row clicks across aligned icon rows and optional shortcuts',()=>{
  const s=specimen();
  const rows=[];
  const allWords=[];
  const defs=[['Open',true],['Help',false],['Live',false]];
  defs.forEach(([label,hasKey],idx)=>{
    const y=26+idx*42;
    s.draw(s.box(44,y,14,14),40); // 14x14 icon
    s.draw(s.box(64,y+1,label.length*8,13),40);
    const line=s.box(42,y,24+label.length*8,15,{kind:'text',photo:'line'});
    const w0=s.word(42,y,18,15,'•',line);
    const w1=s.word(64,y,label.length*8,15,label,line);
    allWords.push(w0,w1);
    rows.push({y,line});
    if(hasKey){
      s.draw(s.box(260,y+2,44,12),80);
      allWords.push(s.word(260,y+2,44,12,'Cmd+O'));
    }
  });
  // Clicking in the empty horizontal space between 'Open' and 'Cmd+O' resolves Row 0
  const hit=assembly.menuRow({x:180,y:33},null,allWords,o=>o.body,s.sample,{width:440,height:190});
  assert(hit?.name==='Menu item'&&hit.x<=42&&hit.x+hit.w>=304&&hit.h>=30&&hit.h<=42,'resolves flat menu row');
  // Clicking outside stack vertical range returns undefined
  assert.equal(assembly.menuRow({x:180,y:170},null,allWords,o=>o.body,s.sample,{width:440,height:190}),undefined);
});
test('Subtle bordered inputs, shortcut pills, and hollow outline icons resolve cleanly on null hits',()=>{
  // 1. Subtle light-gray 1px outlined capsule (e.g., ⌘K pill)
  const s1=specimen();
  s1.draw(s1.box(120,40,56,24),225); // 1px light-gray rim
  s1.draw(s1.box(121,41,54,22),250); // #fafafa interior
  s1.draw(s1.box(130,46,10,10),90);  // icon inside
  s1.draw(s1.box(148,47,16,10),90);  // ⌘K inside
  const pill=assembly.enclosedField({x:144,y:52},[],s1.sample,{width:440,height:190});
  assert(pill?.kind==='button'&&pill.w>=54&&pill.w<=58&&pill.h>=22&&pill.h<=26,'resolves subtle 1px capsule');
  // Empty rectangle without content must stay rejected
  const sEmpty=specimen();
  sEmpty.draw(sEmpty.box(120,40,120,34),220);
  sEmpty.draw(sEmpty.box(121,41,118,32),245);
  assert.equal(assembly.enclosedField({x:180,y:57},[],sEmpty.sample,{width:440,height:190}),undefined);
  // 2. Subtle input field with placeholder OCR word on left, clicked in empty right half
  const s2=specimen();
  s2.draw(s2.box(40,60,240,40),200);
  s2.draw(s2.box(41,61,238,38),240);
  const ph=s2.word(52,72,96,15,'Enter email');
  const inp=assembly.enclosedField({x:210,y:80},[ph],s2.sample,{width:440,height:190});
  assert(inp?.kind==='button'&&inp.name==='Field'&&inp.w>=238&&inp.h>=38,'resolves subtle input field');
  // 3. Hollow outline icon (magnifying glass circle + handle) clicked at hollow center
  const s3=specimen();
  s3.draw(s3.box(0,0,440,190),10); // dark bg
  for(let a=0;a<360;a+=5){
    const u=Math.round(100+11*Math.cos(a*Math.PI/180)),v=Math.round(80+11*Math.sin(a*Math.PI/180));
    s3.draw(s3.box(u,v,2,2),240);
  }
  for(let k=0;k<9;k++)s3.draw(s3.box(108+k,88+k,2,2),240);
  const ico=assembly.hollowIcon({x:100,y:80},s3.sample,{width:440,height:190});
  assert(ico?.unit==='symbol'&&ico.w>=24&&ico.h>=24,'resolves hollow outline icon');
  assert.equal(assembly.hollowIcon({x:300,y:80},s3.sample,{width:440,height:190}),undefined);
});
