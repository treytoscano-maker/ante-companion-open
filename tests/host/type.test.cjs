'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const KD=require('../../app/engine.js'),Type=require('../../app/type.js'),Brief=require('../../app/changes.js');
const layer=text=>KD.object('text','Headline',12,16,400,35,{text});
test('Range selection respects combined accents, emoji, words and lines',()=>{
 const text='A café e\u0301 👩🏽‍💻\nTest';
 const capture=(at,k)=>text.slice(...Type.extent(text,at,k));
 assert.equal(capture(5,'word'),'café');
 assert.equal(capture(8),'e\u0301');
 assert.equal(capture(12),'👩🏽‍💻');
 assert.equal(capture(text.length,'line'),'Test');
 const o=layer(text);Type.change(o,12,13,'font','Fraunces');
 assert.equal(text.slice(o.runs[0].from,o.runs[0].to),'👩🏽‍💻');
});
test('Adjacent runs combine. Partial overrides and base settings stay independent',()=>{
 const o=layer('Make it clear');
 Type.change(o,0,1,'font','Fraunces');Type.change(o,1,4,'font','Fraunces');
 assert.deepEqual(o.runs,[{from:0,to:4,font:'Fraunces'}]);
 Type.change(o,1,3,'fill','#112233');
 assert.equal(o.runs.length,3);
 assert.equal(Type.style(o,'fill',2),'#112233');assert.equal(Type.style(o,'fill',0),o.fill);
 Type.change(o,0,13,'font','Georgia');
 assert.deepEqual(o.runs,[{from:1,to:3,fill:'#112233'}]);
 assert.equal(o.font,'Georgia');
 Type.change(o,0,13,'fill','#0055ee');
 assert.equal(o.runs,undefined);
});
test('Typing into a styled word retains the range and shifting it retains the target letter',()=>{
 const o=layer('Fast and simple');
 Type.change(o,9,15,'font','Fraunces');Type.change(o,0,1,'weight',900);
 Type.update(o,'Fast and clean',[9,15]);
 Type.update(o,'Fast and clean!', [14,14]);
 assert.deepEqual(o.runs,[{from:0,to:1,weight:900},{from:9,to:15,font:'Fraunces'}]);
 Type.update(o,'Clean and clean!');
 assert.equal(o.text.slice(o.runs[1].from,o.runs[1].to),'clean!');
 Type.update(o,'Clean and');
 assert.equal(o.runs.length,1);
});
test('Same-letter deletions respect the actual selection and replace no neighbors',()=>{
 const o=layer('EEE');Type.change(o,1,2,'font','Georgia');
 Type.update(o,'EE',[0,1]);
 assert.deepEqual(o.runs,[{from:0,to:1,font:'Georgia'}]);
 Type.update(o,'E',[0,1]);assert.equal(o.runs,undefined);
});
test('Portable type validation rejects invalid boundaries or unsafe attributes',()=>{
 const d=KD.demo(),o=d.boards[0].items.find(v=>v.kind==='text');o.text='Hi 😊';
 o.runs=[{from:0,to:1,font:'Georgia',scale:1.2}];KD.validate(d);
 for(const runs of [[{from:1,to:8}],[{from:0,to:2,scale:0}],[{from:4,to:5,font:'Arial'}],
   [{from:1,to:2,font:'url(x)'}],[{from:0,to:1,extra:'invalid'}],[{from:1,to:3},{from:2,to:3}]]){
    o.runs=runs;assert.throws(()=>KD.validate(d));
 }
});
test('Only final visible styling is described at the current responsive size',()=>{
 const base=KD.demo().boards[0],b=KD.clone(base),o=b.items.find(v=>v.name==='Headline');
 Type.change(o,0,1,'font','Georgia');Type.change(o,0,1,'font','Fraunces');
 Type.change(o,0,1,'scale',.9);Type.change(o,0,1,'fill','#ff5522');
 const note=Brief.describe(b,base,390);
 assert.match(note,/Headline, style “A” \(character 1\) with Fraunces, #ff5522/);
 assert.doesNotMatch(note,/Georgia/);
 assert.ok(note.includes(KD.round(KD.project(b,o,false,390).size*.9)+' px'));
 o.hidden=true;assert.doesNotMatch(Brief.describe(b,base,390),/Fraunces/);
});
