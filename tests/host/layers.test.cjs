'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const KD=require('../../app/engine.js');
test('D03 · locked, hidden, linked and protected layers cannot move',()=>{
 const b=KD.demo().boards[0];KD.together(b);
 for(const id of [b.ticket.date,b.ticket.place])assert.equal(KD.reorder(b,id,'lower'),false);
 for(const attrs of [{lock:true},{hidden:true},{role:'source'}]){
  const a=KD.clone(b);Object.assign(a.items[4],attrs);
  assert.equal(KD.reorder(a,a.items[4].id,'above',a.items[7].id),false);
 }
});
test('D04 · moving artwork past a direction is impossible, role and undo survive stack changes',()=>{
 const b=KD.demo().boards[1],s=b.items[4],h=b.items[3];
 const arrow=KD.object('note','Mark',40,80,130,44,{direction:true,target:h.id});
 b.items.splice(4,0,arrow);
 assert.equal(KD.reorder(b,s.id,'above',arrow.id),false);
 assert.equal(KD.reorder(b,s.id,'below',h.id),true);
 assert.equal(KD.stack(b,false)[3],s);
 assert.equal(b.items[4],arrow);
 assert.equal(KD.reorder(b,s.id,'up'),true);
 assert.equal(KD.stack(b,false)[4],s);
 assert.equal(KD.reorder(b,s.id,'below',s.id),false);
});
test('D05 · private flags cannot hide ordinary artwork from review',()=>{
 const d=KD.demo();d.boards[1].items[0].privateNote=true;
 assert.throws(()=>KD.validate(d));
});
test('D04 · duplicate numbers belong to the same ids after drag, save, reopen and keyboard reorder',()=>{
 const b=KD.demo().boards[1],a=b.items[1],sibling=b.items[5];a.name=sibling.name='Text cutout';
 const ids=b=>KD.siblings(b.items,a).map(o=>o.id);
 const first=ids(b);assert.equal(a.number,undefined);
 assert.ok(KD.reorder(b,a.id,'above',sibling.id));assert.deepEqual(ids(b),first);
 const copy=KD.clone(b);
 assert.ok(KD.reorder(copy,a.id,'lower'));assert.deepEqual(ids(copy),first);
});
