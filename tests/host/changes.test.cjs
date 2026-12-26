'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const KD=require('../../app/engine.js'),Brief=require('../../app/changes.js');
test('E01 · a resized image never requests typography and a stroke is identified by width',()=>{
 const base=KD.demo().boards[0],b=KD.clone(base),heart=b.items.find(o=>o.name==='Glass heart');
 heart.size+=7;heart.tracking+=3;heart.w+=30;heart.opacity=.72;
 b.items.push(KD.object('ink','Line',10,10,200,18,{size:7,points:[[0,0],[1,1]]}));
 const brief=Brief.describe(b,base,1160);
 assert.match(brief,/Glass heart .*resize .*opacity 72%/);
 assert.match(brief,/Add Line .*stroke width 7 px/);
 assert.doesNotMatch(brief,/type size|tracking|typeface/);
});
test('E01 · new text and shapes carry the appearance the user chose',()=>{
 const b=KD.board('Layout',600,450);
 b.items.push(KD.object('text','Label',5,10,110,34,{text:'Go',font:'Hanken',size:21,fill:'#fe4160'}));
 b.items.push(KD.object('rect','Button',10,100,110,46,{radius:14,fill:'#322ada'}));
 const brief=Brief.describe(b,null,600);
 assert.match(brief,/Add Label .*color #fe4160.*typeface Hanken.*type size 21 px/);
 assert.match(brief,/Add Button .*color #322ada.*corner radius 14 px/);
});
test('D04/E01 · pure order changes have exactly one accurate stacking instruction',()=>{
 const base=KD.demo().boards[1],b=KD.clone(base);
 KD.reorder(b,'item-1-4','below','item-1-3');
 assert.deepEqual(Brief.order(b,base),['Place Spark behind Wave heart.']);
 assert.match(Brief.describe(b,base,660),/Place Spark behind Wave heart\./);
 KD.reorder(b,'item-1-4','up');
 assert.deepEqual(Brief.order(b,base),[]);
});
test('E01 · moves, rotations, typography, removal and addition compare only final state',()=>{
 const base=KD.demo().boards[0],b=KD.clone(base);
 b.items[1].x=75;b.items[1].x=220;b.items[1].x=123;b.items[1].size=128;b.items[1].r=3;b.items[1].font='Hanken';
 b.items.splice(2,1);b.items.push(KD.object('text','City',10,200,220,40,{text:'MIAMI'}));
 const result=Brief.describe(b,base,1160,{rule:'Keep the city under the date.'});
 assert.match(result,/from \(58, 212\) to \(123, 212\)/);assert.doesNotMatch(result,/\(75, 212\)|\(220, 212\)/);
 assert.match(result,/typeface Hanken/);assert.match(result,/type size 128 px/);assert.match(result,/rotate to 3°/);
 assert.match(result,/Remove Tour emblem/);assert.match(result,/Add City “MIAMI”/);assert.match(result,/under the date/);
});
test('E02 · source of spacing is clear on a native layout and a still',()=>{
 const base=KD.demo().boards[0],b=KD.clone(base);KD.together(b);
 const exact=Brief.describe(b,base,1160);assert.match(exact,/26 px gap/);assert.doesNotMatch(exact,/estimate/);
 const flat=KD.board('Still',1160,760);flat.capture={source:'manual'};
 const a=KD.object('image','Label',302,550,65,22,{lift:{kind:'text',x:841,y:704,w:65,h:22,repair:true}});
 flat.items.push(a);const result=Brief.describe(flat,null,1160,{button:{x:62,y:534,w:214,h:62}});
 assert.match(result,/approximately 26 px/);assert.match(result,/repair request/);
});
test('E03 · only selected and visible direction enters either outbound channel',()=>{
 const b=KD.demo().boards[0],base=KD.clone(b);
 const note=(text,flags)=>KD.object('note','Note',50,50,200,30,{direction:true,text,...flags});
 const n=[note('Share this'),note('Leave this out'),note('Classified',{privateNote:true}),note('Invisible',{hidden:true})];
 b.items.push(...n);const ids=[n[0].id,n[2].id,n[3].id];
 const text=Brief.describe(b,base,1160,{markIds:ids});
 assert.match(text,/Share this/);assert.doesNotMatch(text,/Leave this out|Classified|Invisible/);
 assert.deepEqual(Brief.layerSet(b,ids).items.filter(o=>o.direction),[n[0]]);
 assert.equal(Brief.layerSet(b).items.filter(o=>o.direction).length,0);
});
test('A lost or hidden target never becomes a page mark without an explicit choice',()=>{
  const b=KD.demo().boards[0],base=KD.clone(b),target=b.items[0];
  const pin=KD.object('note','Note',55,40,170,40,{direction:true,text:'Recheck this curve',target:target.id});
  b.items.push(pin);
  const emitted=()=>Brief.describe(b,base,1160,{markIds:[pin.id]}).includes(pin.text);
  const visible=()=>Brief.layerSet(b,[pin.id]).items.includes(pin);
  assert.ok(emitted()&&visible());
  target.hidden=true;assert.ok(!visible()&&!emitted());
  b.items.shift();assert.ok(!visible()&&!emitted());
  pin.target='';assert.ok(visible()&&emitted());
});
test('Captured text keeps its source font unless a specific change was requested',()=>{
 const b=KD.board('Layout',600,450);
 const o=KD.object('text','Word',16,20,120,25,{text:'Journeys',font:'Preview Face',weight:700,
   size:19,tracking:1.25,align:'center',lift:{kind:'text',x:16,y:20,w:120,h:25}});
 b.items.push(o);
 const brief=()=>Brief.describe(b,null,600,{compact:true});
 assert.match(brief(),/Replace .*“Journeys”.*Keep the original typeface/);
 assert.doesNotMatch(brief(),/Preview Face|700|19 px|1.25 px|alignment center/);
 o.explicitWeight=true;
 assert.match(brief(),/weight 700/);assert.doesNotMatch(brief(),/Preview Face/);
 o.explicitFont=true;o.explicitSize=true;o.explicitTracking=true;
 assert.match(brief(),/typeface Preview Face.*weight 700.*type size 19 px.*tracking 1.25 px/);
 assert.doesNotMatch(brief(),/Keep the original typeface/);
 o.kind='image';o.lift.kind='button';o.design={mode:'pill',label:'Next',family:'Guess',weight:500};
 assert.match(brief(),/label to “Next”. Keep the original typeface/);
 assert.doesNotMatch(brief(),/Guess|500/);
 o.design.explicitWeight=true;
 assert.match(brief(),/weight 500/);assert.doesNotMatch(brief(),/Guess/);
 o.design.explicitFont=true;
 assert.match(brief(),/selected typeface Guess 500/);
});
test('Wording keeps exact spacing, distinguishes a picked style and suppresses estimated colors',()=>{
 const b=KD.board('Layout',600,450);
 const o=KD.object('text','Word',16,20,120,25,{text:'Nearly  ready',font:'Preview Face',weight:700,
   size:19,fill:'#abcdef',lift:{kind:'text',x:16,y:20,w:120,h:25}});
 b.items.push(o);
 const brief=()=>Brief.describe(b,null,600,{compact:true});
 assert.match(brief(),/"Nearly  ready".*Keep the original typeface/);
 assert.doesNotMatch(brief(),/abcdef|Preview Face/);
 o.styleSource={x:100,y:200,w:50,h:20};o.explicitFill=true;
 assert.match(brief(),/Reuse the source text style at \(100, 200\) within 50 × 20 px.*Apply color #abcdef/);
 o.text='two\nlines';assert(brief().includes(JSON.stringify(o.text)));
 o.kind='image';o.lift.kind='button';o.design={mode:'pill',ink:'#abcdef',label:'New',family:'Guess',weight:600,explicitInk:false};
 assert.doesNotMatch(brief(),/abcdef|Guess/);
 o.design.explicitInk=true;assert.match(brief(),/lettering color to #abcdef/);
});

test('Photo words use bounds instead of a literal layer title, and a rewrite never requests a move',()=>{
 const b=KD.board('Layout',600,450);
 const o=KD.object('text','Word',16,20,120,25,{text:'Fly',font:'Preview Face',weight:700,size:19,
   lift:{kind:'text',x:16,y:20,w:120,h:25,photoMask:'AAAA'}});
 b.items.push(o);
 const brief=()=>Brief.describe(b,null,600,{compact:true});
 assert.match(brief(),/Replace the selected word with “Fly” at \(16, 20\).*Keep the original typeface/);
 o.name='Text line';
 assert.match(brief(),/Replace the selected text line with “Fly”/);
 o.name='Custom title';
 assert.match(brief(),/Replace “Custom title” with “Fly”/);
 delete o.lift.photoMask;
 o.lift.matte='letters';
 assert.doesNotMatch(brief(),/Move only/);
 o.kind='image';o.fill='#ffffff';o.y+=20;
 assert.match(brief(),/Move only the white lettering/);
 o.fill='#1a2b3c';
 assert.doesNotMatch(brief(),/white lettering/);
});
