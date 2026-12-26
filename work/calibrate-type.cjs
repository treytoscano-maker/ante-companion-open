'use strict';
// Evaluate a proposed size correction without writing to the editor or
// importing text, images or project memory. Each brand gets one vote.
const median=a=>{
  const sorted=a.slice().sort((x,y)=>x-y);
  const n=sorted.length;
  return n?(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2:null;
};
function calibrate(samples){
  if(!Array.isArray(samples))throw Error('Provide size measurements as an array.');
  const brands=new Map();
  for(const s of samples){
    if(!s||typeof s.brand!=='string'||!s.brand.trim()||typeof s.holdout!=='boolean'||
      ![s.preview,s.reference].every(n=>Number.isFinite(n)&&n>0&&n<=4096))throw Error('Invalid size measurement.');
    const id=s.brand.trim().toLowerCase();
    if(!brands.has(id))brands.set(id,{holdout:s.holdout,rows:[]});
    const group=brands.get(id);
    if(group.holdout!==s.holdout)throw Error('A brand cannot be in both sets.');
    group.rows.push(s);
  }
  const fit=[...brands.values()].filter(b=>!b.holdout);
  const unseen=[...brands.values()].filter(b=>b.holdout);
  if(fit.length<3||unseen.length<2)return {status:'insufficient brands',fit:fit.length,unseen:unseen.length};
  const factor=median(fit.map(b=>median(b.rows.map(s=>s.reference/s.preview))));
  const error=(rows,k)=>median(rows.map(s=>Math.abs(s.preview*k-s.reference)));
  const compare=rows=>({count:rows.length,original:error(rows,1),candidate:error(rows,factor)});
  const perBrand=unseen.map(b=>compare(b.rows));
  const metrics=compare(unseen.flatMap(b=>b.rows));
  const regressions=perBrand.filter(r=>r.candidate>r.original).length;
  const better=metrics.candidate<metrics.original&&regressions===0;
  return {status:better?'review only':'hold',factor,fit:fit.length,unseen:unseen.length,metrics,regressions,perBrand};
}
module.exports={calibrate};
if(require.main===module){
  const rows=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  console.log(JSON.stringify(calibrate(rows),null,2));
}
