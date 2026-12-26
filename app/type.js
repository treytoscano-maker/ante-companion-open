'use strict';
// Ranges use the same offsets as native textarea selections. Store only
// deviations from the layer, so responsive projections and scale still work.
const TypeRanges=(()=>{
  const attrs=['font','weight','fill','scale'];
  const segments=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
  const words=segments&&new Intl.Segmenter(undefined,{granularity:'word'});
  function stops(s){
    const points=[0];
    if(segments){for(const g of segments.segment(s))points.push(g.index+g.segment.length)}
    else for(const g of s)points.push(points.at(-1)+g.length);
    return points;
  }
  function extent(text,at,scope='letter'){
    if(scope==='all'||!text)return [0,text.length];
    at=Math.max(0,Math.min(at,text.length-1));
    if(scope==='line')return [text.slice(0,at).lastIndexOf('\n')+1,text.indexOf('\n',at)<0?text.length:text.indexOf('\n',at)];
    const seg=scope==='word'?words:segments;
    if(seg){
      const piece=seg.segment(text).containing(at);
      if(piece)return [piece.index,piece.index+piece.segment.length];
    }
    if(scope==='word'){
      const parts=text.matchAll(/\S+|\s+/gu);
      for(const part of parts)if(at<part.index+part[0].length)return [part.index,part.index+part[0].length];
    }
    const list=stops(text),i=list.findIndex(x=>x>at);return [list[i-1],list[i]];
  }
  function full(text,from,to){
    if(from===to)return [from,to];
    return [extent(text,from)[0],extent(text,to-1)[1]];
  }
  const style=(o,k,i)=>o.runs?.find(r=>r.from<=i&&i<r.to)?.[k]??(k==='scale'?1:o[k]);
  function spans(o,from=0,to=o.text.length){
    const parts=[];
    let i=from;
    for(const r of o.runs||[]){
      if(r.to<=i)continue;
      if(r.from>=to)break;
      if(i<r.from)parts.push({from:i,to:r.from});
      i=Math.min(to,r.to);
      parts.push({...r,from:Math.max(from,r.from),to:i});
    }
    if(i<to)parts.push({from:i,to});
    return parts;
  }
  function normalize(o,list){
    const runs=[];
    for(const r of list){
      if(r.to<=r.from)continue;
      const a={from:r.from,to:r.to};
      for(const k of attrs)if(r[k]!=null&&r[k]!== (k==='scale'?1:o[k]))a[k]=r[k];
      if(!attrs.some(k=>a[k]!=null))continue;
      const prev=runs.at(-1);
      if(prev?.to===a.from&&attrs.every(k=>prev[k]===a[k]))prev.to=a.to;
      else runs.push(a);
    }
    if(runs.length)o.runs=runs;
    else delete o.runs;
  }
  function change(o,from,to,key,value){
    [from,to]=full(o.text,from,to);
    if(!attrs.includes(key))return;
    if(from===0&&to===o.text.length){
      if(o.lift||o.styleSource){
        if(key==='font')o.explicitFont=true;
        if(key==='fill')o.explicitFill=true;
        if(key==='weight')o.explicitWeight=true;
        if(key==='scale')o.explicitSize=true;
      }
      if(key==='scale')o.size*=value;
      else o[key]=value;
      normalize(o,(o.runs||[]).map(r=>({...r,[key]:undefined})));return;
    }
    if(from===to)return;
    normalize(o,[...spans(o,0,from),...spans(o,from,to).map(r=>({...r,[key]:value})),...spans(o,to)]);
  }
  function update(o,text,before){
    if(text===o.text)return;
    if(!o.runs){o.text=text;return}
    const old=o.text;
    let begin=0,end=old.length,after=text.length;
    if(before&&text.startsWith(old.slice(0,before[0]))&&text.endsWith(old.slice(before[1]))&&
       text.length>=before[0]+old.length-before[1]){
      [begin,end]=before;after=begin+text.length-(old.length-end+begin);
    }else{
      while(begin<end&&old[begin]===text[begin])begin++;
      while(end>begin&&after>begin&&old[end-1]===text[after-1]){end--;after--}
    }
    const active=begin===end?Math.max(0,begin-1):begin;
    const inherited=o.runs.find(a=>a.from<=active&&active<a.to);
    const delta=after-end;
    const list=[...spans(o,0,begin),{...inherited,from:begin,to:after},
      ...spans(o,end).map(r=>({...r,from:r.from+delta,to:r.to+delta}))];
    o.text=text;
    // Never split a combined glyph when a user pastes a combining mark or
    // uses a system input method to finish composing a character.
    const edges=stops(text);let p=0;
    for(const r of list){
      r.from=edges[p];
      while(p<edges.length-1&&edges[p]<r.to)p++;
      r.to=edges[p];
    }
    normalize(o,list);
  }
  return {change,extent,full,spans,stops,style,update};
})();
if(typeof module!=='undefined')module.exports=TypeRanges;
