'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {calibrate}=require('../../work/calibrate-type.cjs');
const sample=(brand,reference,holdout=false)=>({brand,reference,preview:20,holdout});
const fit=[sample('one',16),sample('two',16),...Array(25).fill(sample('three',20))];
test('Typography lab separates brands and withholds any correction on insufficient data',()=>{
  assert.equal(calibrate(fit).status,'insufficient brands');
  assert.throws(()=>calibrate([...fit,sample(' ONE ',17,true)]),/both sets/);
  assert.throws(()=>calibrate([sample('bad',0)]),/Invalid/);
});
test('Held-out brands never change the fitted ratio or conceal a regression',()=>{
  const good=calibrate([...fit,sample('four',16,true),sample('five',17,true)]);
  assert.equal(good.factor,.8);
  assert.equal(good.status,'review only');
  const mixed=calibrate([...fit,sample('four',16,true),sample('four',16,true),sample('five',20,true)]);
  assert.equal(mixed.factor,good.factor);
  assert.equal(mixed.regressions,1);
  assert.equal(mixed.status,'hold');
});
