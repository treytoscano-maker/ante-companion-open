'use strict';
// The local contour scan can find a run of controls which the page-wide
// scanner combined into one word or one strip. Keep both witnesses separate.
const AnteSymbols=(()=>{
  const right=a=>a.x+a.w,bottom=a=>a.y+a.h,mx=a=>a.x+a.w/2,my=a=>a.y+a.h/2;
  const center=a=>({x:mx(a),y:my(a)});
  const contains=(a,p)=>p.x>=a.x&&p.y>=a.y&&p.x<right(a)&&p.y<bottom(a);
  const same=(a,b)=>Math.abs(mx(a)-mx(b))<=3&&Math.abs(my(a)-my(b))<=3;
  const named=o=>o.signal==='search'||o.menu||o.signal==='bars';
  const weight=o=>named(o)?3:o.signal==='ink'?2:1;
  function marks(items){
    const list=[];
    for(const a of items){
      if(a.unit!=='symbol'||a.kind!=='group'||a.ring||a.manual||a.id||a.h<10||a.h>38||
         a.w<10||a.w>40||a.w<a.h*.57||a.w>a.h*2.25||
         !['search','ink','menu','bars','row'].includes(a.signal))continue;
      const i=list.findIndex(b=>same(a,b));
      if(i===-1)list.push(a);
      else if(weight(a)>weight(list[i]))list[i]=a;
    }
    return list.sort((a,b)=>a.x-b.x);
  }
  function peers(a,b){
    const gap=b.x-right(a),size=Math.max(a.h,b.h);
    return Math.abs(my(a)-my(b))<=Math.min(5,.2*size)&&
      Math.min(a.h,b.h)>=size*.55&&gap>=Math.max(6,.36*size)&&gap<=size*2.2;
  }
  // A menu and a neighbor both need a second reading from their strokes.
  function pairMenu(a,b,sample,controls){
    const x=a.x-4,y=Math.min(a.y,b.y)-4,w=right(b)+4-x,h=Math.max(bottom(a),bottom(b))+4-y;
    if(x<0||y<0)return;
    const crop=sample({x,y,w,h});
    if(!crop)return;
    const row=controls(crop);
    if(row.length===2&&same(row[0],a)&&same(row[1],b))return row;
  }
  function solve(items,p,sample,controls,words,read){
    const icons=marks(items);
    if(icons.length<2||icons.length>12||words.length>650)return [];
    let best=[];
    for(let i=0;i<icons.length;i++){
      const row=[icons[i]];
      for(const b of icons.slice(i+1)){
        if(!peers(row.at(-1),b))continue;
        if(Math.abs(my(b)-my(row[0]))>5)break;
        row.push(b);
      }
      if(row.length<2||row.length>5)continue;
      const a=row[0],b=row.at(-1);
      if(p.x<a.x||p.x>right(b)||Math.abs(p.y-my(a))>Math.max(12,a.h*.78))continue;
      let menu;
      if(row.length===2)menu=pairMenu(a,b,sample,controls);
      if(!menu&&(!row.some(named)||row.length<3))continue;
      // A real OCR word wins unless it spans at least two distinct marks
      // on a corroborated icon row. A single ambiguous glyph also needs
      // independent evidence from a named shape or measured menu strokes.
      if(words.some(w=>{
        if(w.photo!=='word')return false;
        const inside=row.filter(q=>contains(w,center(q)));
        if(!inside.length)return false;
        const text=read(w)?.trim()||'';
        if(w.line)return true;
        if(inside.length>=2)return w.w<2*w.h||right(inside.at(-1))-inside[0].x<w.w*.78||
          !row.some(q=>named(q)&&!inside.includes(q));
        const q=inside[0],measured=menu?.find(k=>k.name==='Menu'&&same(k,q));
        return Array.from(text).length>1||/\p{N}/u.test(text)||
          !named(q)&&!measured;
      }))continue;
      if(row.length>best.length)best=row;
    }
    return best;
  }
  function torn(o,icons){
    return o?.photo==='word'&&!o.line&&o.w>=o.h*2&&icons.filter(a=>contains(o,center(a))).length>=2;
  }
  function click(prior,p,cap,resolve){
    const header=prior?.kind==='button'&&!prior.unit&&!prior.manual&&!prior.id&&!prior.pill&&
      !prior.track&&!prior.segment&&!prior.surface&&!prior.background&&
      prior.w>=cap.width*.72&&prior.w>=prior.h*5;
    if(!header&&!(prior?.photo==='word'&&!prior.line&&prior.w>=prior.h*2))return;
    const row=resolve(p);
    if(!row.length||!header&&!torn(prior,row))return;
    if(header){
      if(!row.every(q=>q.x>=prior.x&&right(q)<=right(prior)&&q.y>=prior.y&&
         bottom(q)<=bottom(prior)&&q.h<prior.h*.82))return;
      if(prior.label&&prior.label.w<=prior.w*.65&&
         !row.every(q=>right(q)<=prior.label.x-4||q.x>=right(prior.label)+4))return;
    }
    return row.find(a=>contains(a,p));
  }
  function marquee(r,found,resolve,fits){
    if(r.w<32||r.h<12||r.w>162||r.h>70||r.w<r.h*1.2||found.length>3||
       found.some(o=>o.id||o.manual||o.unit||o.surface||o.background||o.kind!=='text'))return;
    const row=resolve(center(r));
    const chosen=row.filter(a=>contains(r,center(a))&&fits(r,a));
    if(chosen.length<2)return;
    if(found.length>=chosen.length&&!found.some(o=>torn(o,row)))return;
    for(const o of found)if(!torn(o,row)&&!chosen.some(q=>contains(o,center(q))&&
        o.w<=q.w*1.6&&o.h<=q.h*1.65))return;
    return chosen;
  }
  // A floating pill bar can hold two flanking text controls around a distinct
  // central emblem. Keep the enclosing pill available through Layers.
  function floatingBar(host,words,read,scan){
    if(!host||host.kind!=='button'||host.label||host.manual||host.id||host.surface||
       host.track||host.segment||host.background||host.w<120||host.w>360||
       host.h<34||host.h>80||host.w<host.h*2.4||host.w>host.h*6)return [];
    const insideWords=words.filter(w=>w.photo==='word'&&!w.manual&&!w.id&&!w.unit&&
      w.x>host.x+6&&right(w)<right(host)-6&&w.y>host.y+4&&bottom(w)<bottom(host)-4&&
      Math.abs(my(w)-my(host))<=host.h*.22);
    if(insideWords.length!==2)return [];
    const [l,r]=insideWords.slice().sort((a,b)=>a.x-b.x);
    if(!/^[\p{L}]{2,18}$/u.test((read(l)||'').trim())||
       !/^[\p{L}]{2,18}$/u.test((read(r)||'').trim()))return [];
    const hMax=Math.max(l.h,r.h);
    if(Math.abs(my(l)-my(r))>Math.max(3,Math.min(l.h,r.h)*.3)||
       Math.min(l.h,r.h)<hMax*.72||r.x-right(l)<Math.max(24,hMax*2))return [];
    if(Math.abs((l.x-host.x)-(right(host)-right(r)))>Math.max(10,host.w*.08))return [];
    const hits=scan(center(host));
    const mark=hits.find(m=>m.unit==='symbol'&&m.kind==='group'&&m.signal==='ink'&&
      !m.ring&&!m.manual&&!m.id&&m.x-right(l)>=6&&r.x-right(m)>=6&&
      m.y>host.y+3&&bottom(m)<bottom(host)-3&&Math.abs(my(m)-my(host))<=host.h*.18&&
      Math.abs(mx(m)-mx(host))<=Math.max(8,host.w*.06)&&
      m.h>=hMax*1.35&&m.h<=host.h*.84&&m.w>=12&&m.w<=host.w*.35);
    if(!mark)return [];
    return [l,mark,r];
  }
  function floatingClick(prior,p,resolve){
    const parts=resolve(prior);
    if(parts.length!==3)return;
    return parts.find(a=>contains(a,p));
  }
  function floatingMarquee(r,host,resolve,fits){
    const parts=resolve(host);
    if(parts.length!==3)return;
    const chosen=parts.filter(a=>contains(r,center(a))&&fits(r,a));
    if(chosen.length>=2)return chosen;
  }
  // Bare mirrored chevrons over photography need local stroke contrast
  // (no fixed color lookup), linear V-arm support, open interior, and a
  // symmetric opposite partner of the same polarity and size.
  function prepCrop(crop){
    if(!crop)return;
    const {x,y,w,h,data}=crop;
    if(w<20||h<20||w>96||h>96||data.length!==w*h*4)return;
    const lum=new Float32Array(w*h);
    for(let i=0;i<w*h;i++){
      const j=i*4;
      if(data[j+3]!==255)return;
      lum[i]=(data[j]+2*data[j+1]+data[j+2])*.25;
    }
    const at=(u,v)=>lum[v*w+u];
    const contrast=(u,v,sign)=>{
      if(u<6||u>=w-6||v<1||v>=h-1)return 0;
      const c=at(u,v);
      const l=Math.max(sign*(c-at(u-5,v)),sign*(c-at(u-6,v)));
      const r=Math.max(sign*(c-at(u+5,v)),sign*(c-at(u+6,v)));
      return Math.min(l,r);
    };
    return {x,y,w,h,contrast};
  }
  function fitChevron(prep,dir,sign,ch,cw,cyMin,cyMax){
    const {x,y,w,h,contrast}=prep,half=ch>>1,halfW=cw/2;
    const y0=Math.max(half+2,cyMin),y1=Math.min(h-half-3,cyMax);
    const x0=Math.ceil(halfW)+4,x1=w-Math.ceil(halfW)-5;
    let best;
    for(let cy=y0;cy<=y1;cy+=2){
      for(let cx=x0;cx<=x1;cx+=2){
        const tipX=Math.round(cx+dir*halfW);
        if(contrast(tipX,cy,sign)<26&&contrast(tipX-dir,cy,sign)<26)continue;
        let hits=0,rows=0,sum=0,upHits=0,dnHits=0;
        for(let dy=-half;dy<=half;dy++){
          const ex=cx+dir*(halfW-(cw*Math.abs(dy))/half);
          const ix=Math.round(ex);
          const peak=Math.max(contrast(ix,cy+dy,sign),contrast(ix-1,cy+dy,sign),contrast(ix+1,cy+dy,sign));
          rows++;
          if(peak>=24){
            hits++;sum+=Math.min(120,peak);
            if(dy<0)upHits++;else if(dy>0)dnHits++;
          }
        }
        if(hits<rows*.85||upHits<half*.8||dnHits<half*.8)continue;
        // Reject closed triangles, vertical bars, brackets and crosses.
        let interior=0,interiorHits=0,mouth=0,mouthHits=0;
        for(let dy=-Math.floor(half*.55);dy<=Math.floor(half*.55);dy+=2){
          const ex=cx+dir*(halfW-(cw*Math.abs(dy))/half);
          const inX=Math.round(cx-dir*(halfW*.2));
          if(Math.abs(inX-ex)>=4){
            interior++;
            if(contrast(inX,cy+dy,sign)>=22)interiorHits++;
          }
          const mX=Math.round(cx-dir*halfW);
          if(Math.abs(mX-ex)>=4){
            mouth++;
            if(Math.max(contrast(mX,cy+dy,sign),contrast(mX-dir,cy+dy,sign),contrast(mX-2*dir,cy+dy,sign))>=22)mouthHits++;
          }
        }
        if(interior>0&&interiorHits>interior*.22||mouth>0&&mouthHits>mouth*.45)continue;
        // Require the arms to terminate rather than matching a sub-segment of a larger shape.
        const beyondX=Math.round(cx-dir*(halfW+2*cw/half));
        if(cy-half-2>=1&&cy+half+2<h-1&&
           Math.max(contrast(beyondX,cy-half-2,sign),contrast(beyondX-1,cy-half-2,sign),contrast(beyondX+1,cy-half-2,sign))>=24&&
           Math.max(contrast(beyondX,cy+half+2,sign),contrast(beyondX-1,cy+half+2,sign),contrast(beyondX+1,cy+half+2,sign))>=24)continue;
        if(contrast(Math.round(cx+dir*(halfW+4)),cy,sign)>=24&&
           contrast(Math.round(cx+dir*(halfW+7)),cy,sign)>=24)continue;
        const score=(sum/rows)*(hits/rows)**4*Math.sqrt(ch);
        if(!best||score>best.score){
          best={x:x+Math.round(cx-halfW)-1,y:y+cy-half-1,w:cw+2,h:ch+2,cy,score};
        }
      }
    }
    return best;
  }
  function opposingChevrons(r,cap,sample){
    if(!r||!cap||r.h<22||r.h>88||r.w<Math.max(230,r.h*5,cap.width*.55))return;
    const endW=Math.min(76,Math.floor(r.w*.24));
    if(endW<24)return;
    const ry=Math.max(0,Math.floor(r.y)),rh=Math.min(cap.height-ry,Math.ceil(r.h));
    const lp=prepCrop(sample({x:Math.max(0,Math.floor(r.x)),y:ry,w:endW,h:rh}));
    const rx=Math.max(0,Math.min(cap.width-endW,Math.ceil(r.x+r.w)-endW));
    const rp=prepCrop(sample({x:rx,y:ry,w:endW,h:rh}));
    if(!lp||!rp)return;
    let best;
    const maxH=Math.min(46,rh-6);
    for(const sign of [1,-1]){
      for(let ch=16;ch<=maxH;ch+=2){
        for(const ratio of [.48,.54,.6]){
          const cw=Math.max(9,Math.round(ch*ratio));
          const l=fitChevron(lp,-1,sign,ch,cw,0,rh);
          if(!l)continue;
          const z=fitChevron(rp,1,sign,ch,cw,l.cy-3,l.cy+3);
          if(!z)continue;
          if(z.x-right(l)<Math.max(150,l.h*4)||
             Math.abs(l.x-(cap.width-right(z)))>Math.max(10,cap.width*.05))continue;
          const score=l.score+z.score;
          if(!best||score>best.score)best={l,z,score};
        }
      }
    }
    if(best)return [best.l,best.z].map(({x,y,w,h})=>({x,y,w,h,kind:'group',unit:'symbol',signal:'chevron',name:'Chevron'}));
  }
  function chevronClick(prior,p,cap,sample){
    if(!cap||!p||prior&&(prior.unit||prior.manual||prior.id||prior.kind!=='image'))return;
    const edge=Math.min(76,cap.width*.24);
    if(p.x>=edge&&p.x<=cap.width-edge)return;
    const y=Math.max(0,Math.round(p.y-30)),h=Math.min(60,cap.height-y);
    const pair=opposingChevrons({x:0,y,w:cap.width,h},cap,sample);
    if(pair)return pair.find(a=>contains(a,p));
  }
  return {solve,click,marquee,floatingBar,floatingClick,floatingMarquee,opposingChevrons,chevronClick};
})();
if(typeof module!=='undefined')module.exports=AnteSymbols;
