'use strict';
// T17 contract shared with intelligence/evidence.py. Inputs come from a
// trusted host, never from model output. Rejection is distinct from unknown.
const AnteEvidence=(()=>{
  const owns=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const fields=(o,...keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>owns(o,k));
  const ident=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(v);
  const text=v=>typeof v==='string'&&v.length<=2048&&Array.from(v).length<=1024&&!/[\x00-\x08\x0b-\x1f\uD800-\uDFFF]/u.test(v);
  const natural=n=>Number.isSafeInteger(n)&&n>=0;
  const valid=c=>fields(c,'project','revision','digest','epoch','authorized')&&c.authorized===true&&ident(c.project)&&
    typeof c.digest==='string'&&/^[0-9a-f]{64}$/.test(c.digest)&&natural(c.epoch)&&natural(c.revision);
  const literal=(a,b)=>!text(a)||!text(b)?'unknown':a===b?'passed':'failed';
  function compare({frozen,measuredAt,current,returned,cancelled,rules,observations}){
    if(cancelled!==false||!valid(frozen)||![measuredAt,current,returned].every(c=>valid(c)&&Object.keys(frozen).every(k=>c[k]===frozen[k])))return null;
    if(!Array.isArray(rules)||!rules.length||rules.length>32||!Array.isArray(observations)||observations.length>rules.length)return null;
    const expected=new Map(),received=new Map(),result={passed:[],failed:[],unknown:[]};
    for(const r of rules){
      if(!fields(r,'id','kind','required','width')||!ident(r.id)||expected.has(r.id)||!text(r.required))return null;
      if(r.kind==='text'?r.width!==null:r.kind!=='link'||!natural(r.width)||!r.width||r.width>16384||r.required!=='opens')return null;
      expected.set(r.id,r);
    }
    for(const o of observations){
      if(!fields(o,'id','observed','source','width')||!expected.has(o.id)||received.has(o.id))return null;
      const r=expected.get(o.id);
      if(r.width!==o.width||o.observed!==null&&!text(o.observed))return null;
      if(['ocr','screenshot','unmeasured'].includes(o.source)){received.set(o.id,null);continue}
      if(r.kind==='link'?o.source!=='interaction'||!['opens','missing','wrong',null].includes(o.observed):o.source!=='text')return null;
      received.set(o.id,o.observed);
    }
    for(const [id,r] of expected){
      const observed=received.get(id);
      result[literal(r.required,observed)].push(id);
    }
    return result;
  }
  return Object.freeze({compare,literal});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteEvidence;
