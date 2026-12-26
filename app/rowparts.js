'use strict';
// Recover parent controls only where several neighbors agree. All coordinates
// here are image-space points. OCR hints stay in memory, outside the document.
const AnteRows=(()=>{
  const center=a=>a.y+a.h/2;
  const aligned=(a,b)=>Math.abs(center(a)-center(b))<=Math.min(a.h,b.h)*.35;
  const right=a=>a.x+a.w;
  const bottom=a=>a.y+a.h;
  function union(a,b){
    const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
    return {x,y,w:Math.max(right(a),right(b))-x,h:Math.max(bottom(a),bottom(b))-y};
  }
  // Look for two thin diagonal strokes or a crisp downward triangle meeting
  // below the center. A suffix resembling a V, on its own, is never enough.
  function chevron({x,y,w,h,data},joined,threshold=134){
    const profile=new Int16Array(w),top=new Int16Array(w),base=new Int16Array(w);
    const bg=[data[0],data[1],data[2]];
    const modes=joined?[1,0]:[1,0,2];
    for(const mode of modes){
      top.fill(h);base.fill(-1);profile.fill(0);
      const cut=mode===2?Math.min(threshold,42):threshold;
      for(let i=0;i<w*h;i++){
        const j=i*4;
        if(data[j+3]<248)return;
        const v=mode===2?Math.max(Math.abs(data[j]-bg[0]),Math.abs(data[j+1]-bg[1]),Math.abs(data[j+2]-bg[2])):
          mode===1?Math.min(data[j],data[j+1],data[j+2]):255-Math.max(data[j],data[j+1],data[j+2]);
        if(v<cut)continue;
        const u=i%w,t=Math.floor(i/w);
        top[u]=Math.min(top[u],t);base[u]=t;profile[u]++;
      }
      let first,last;
      if(joined){
        last=profile.findLastIndex(n=>n>0);
        if(last<w*.54||last<w-h*.55)continue;
        first=last;
        while(first&&profile[first-1])first--;
      }else{
        // A standalone OCR chevron box can carry empty trailing padding.
        first=profile.findIndex(n=>n>0);
        if(first<0)continue;
        last=first;
        while(last+1<w&&profile[last+1])last++;
        if(last<w*.54&&profile.slice(last+1).some(n=>n>0)){
          last=profile.findLastIndex(n=>n>0);
          first=last;
          while(first&&profile[first-1])first--;
        }
      }
      const width=last-first+1;
      if(width<Math.max(6,h*.42)||width>h*1.6)continue;
      let gap=0;
      while(first-gap>0&&!profile[first-gap-1])gap++;
      if(joined&&gap<Math.max(3,h*.26))continue;
      let t=h,b=-1;
      for(let u=first;u<=last;u++){t=Math.min(t,top[u]);b=Math.max(b,base[u])}
      const height=b-t+1;
      if(height<3||height>h*.8||width<1.3*height||width>2.55*height)continue;
      let hits=0;
      for(let u=first;u<=last;u++){
        const progress=1-Math.abs(2*(u-first)/(width-1)-1);
        const expected=t+(b-t)*progress;
        if(profile[u]<=Math.max(3,height*.47)&&Math.abs((top[u]+base[u])/2-expected)<=Math.max(1.4,height*.25))hits++;
      }
      if(hits>=width*.86)return {x:x+first,y:y+t,w:width,h:height};
      // Also recognize a crisp filled downward triangle (▾) in a standalone token.
      if(!joined&&height>=3&&height<=7&&width>=1.5*height&&width<=2.6*height&&first>0&&last<w-1){
        const mid=(first+last)/2;
        let prevW=width+2,ok=true;
        for(let r=t;r<=b;r++){
          let rl=w,rr=-1,rn=0;
          for(let u=first;u<=last;u++){
            const j=4*(r*w+u);
            const v=mode===2?Math.max(Math.abs(data[j]-bg[0]),Math.abs(data[j+1]-bg[1]),Math.abs(data[j+2]-bg[2])):
              mode===1?Math.min(data[j],data[j+1],data[j+2]):255-Math.max(data[j],data[j+1],data[j+2]);
            if(v>=cut){rl=Math.min(rl,u);rr=u;rn++}
          }
          const rw=rr-rl+1;
          if(rn<1||rn!==rw||rw>=prevW||Math.abs((rl+rr)/2-mid)>1.1){ok=false;break}
          prevW=rw;
        }
        if(ok&&prevW<=3&&width-prevW>=height)return {x:x+first,y:y+t,w:width,h:height};
      }
    }
  }
  function navigation(words,guesses,sample,width=Infinity,height=Infinity){
    if(words.length<2||words.length>1200)return [];
    const sorted=words.slice().sort((a,b)=>a.x-b.x),hints=[];
    let budget=52;
    for(let i=0;i<sorted.length&&budget;i++){
      const a=sorted[i],text=guesses.get(a)||'';
      if(a.h<8||a.h>48||a.w>340)continue;
      const joined=text.length>1;
      if(text==='<'||(!joined&&/^[~♥\-ˇ^]$/u.test(text))||
         /^(?:[\p{L}\p{M}\p{N}]{2,36})?[vV⌄˅▾]$/u.test(text)||/^(?:[A-Za-z0-9]{2,36})?く$/u.test(text)){
        const lead=joined?a:sorted.slice(0,i).reverse().find(b=>aligned(a,b)&&a.x-right(b)>=-a.h*.45&&
          a.x-right(b)<=a.h*.9&&b.w>=b.h*1.15&&/[\p{L}\p{N}]{2}/u.test(guesses.get(b)||''));
        if(!lead||text==='く'&&!/^[A-Za-z0-9]{2,36}$/.test(guesses.get(lead)))continue;
        budget--;
        const w=Math.min(a.w,Math.ceil(a.h*2.4));
        const data=sample({x:right(a)-w,y:a.y,w,h:a.h});
        const arrow=data&&(chevron(data,joined)||!joined&&chevron(data,false,42));
        if(!arrow||arrow.x-lead.x<lead.h||!aligned(a,arrow))continue;
        const bounds=union(lead,arrow);
        // Include the antialiased outer edge of the arrow and any ascenders.
        bounds.w=right(arrow)-bounds.x+2;
        bounds.x--;bounds.y--;bounds.h+=2;
        hints.push({a,lead,arrow,bounds,joined,type:'arrow'});
      }else if(/^[*★☆✩✧◆□▢○◯]$/u.test(text)&&a.w>=a.h*.6&&a.w<=a.h*1.65){
        const next=sorted.slice(i+1).find(b=>aligned(a,b)&&b.x-right(a)>=-2&&b.x-right(a)<a.h&&
          /[\p{L}\p{N}]{2}/u.test(guesses.get(b)||''));
        if(!next)continue;
        const line=next.line||next;
        if(line.x<a.x-a.h*.5||line.w>16*a.h||!aligned(line,a))continue;
        const bounds=union(a,line);
        // The symbol detector can center an OCR box off the icon by a few pixels.
        bounds.x-=Math.ceil(a.h*.3);bounds.w+=Math.ceil(a.h*.3);
        hints.push({a,lead:next,bounds,type:'symbol'});
      }
    }
    const controls=[],omit=new Set();
    const complete=hints.filter(({bounds:b})=>b.x>=0&&b.y>=0&&right(b)<=width&&bottom(b)<=height);
    for(const item of complete){
      const {a,lead,arrow,bounds,joined,type}=item;
      const peer=complete.some(v=>v!==item&&v.type===type&&aligned(v.bounds,bounds)&&
        Math.abs(v.a.h-a.h)<=a.h*.4&&Math.abs(v.bounds.x-bounds.x)<Math.max(bounds.w,v.bounds.w)+a.h*6&&
        (right(v.bounds)<=bounds.x||right(bounds)<=v.bounds.x)&&
        (!arrow||Math.abs(v.arrow.w-arrow.w)<=Math.max(2,arrow.w*.25)));
      if(!peer)continue;
      if(arrow){
        const limit=arrow.x-2;
        lead.w=Math.min(lead.w,limit-lead.x);
        lead.rightLimit=limit;
        if(joined)guesses.set(a,guesses.get(a).slice(0,-1));
        else omit.add(a);
        // Keep a single-item line edit from including its trailing arrow,
        // without truncating a shared multi-item horizontal nav line.
        if(lead.line&&right(lead.line)<=right(arrow)+6){
          lead.line.w=Math.min(lead.line.w,limit-lead.line.x);
          lead.line.rightLimit=limit;
          const whole=guesses.get(lead.line);
          if(whole)guesses.set(lead.line,whole.replace(/\s*[vV⌄˅▾く~♥\-ˇ^]$/u,''));
        }
      }else omit.add(a);
      controls.push({...bounds,kind:'group',unit:'navigation',rowLabel:arrow?lead:null,name:arrow?'Label and arrow':'Icon and label'});
    }
    for(let i=words.length-1;i>=0;i--)if(omit.has(words[i]))words.splice(i,1);
    return controls;
  }
  // A thin translucent circular outline may be much fainter than its
  // central glyph. Require support from inside AND outside the rim around
  // the whole circle. A pair of ordinary '<' and '>' characters fails.
  const spokes=Array.from({length:24},(_,i)=>[Math.cos(i*Math.PI/12),Math.sin(i*Math.PI/12)]);
  function ring(a,w,h,data){
    const midX=a.x+a.w/2,midY=center(a);
    let fit,high=16;
    for(let x=Math.round(midX)-2;x<=midX+2;x++)for(let y=Math.round(midY)-1;y<=midY+1;y++){
      const end=Math.min(36,x-2,w-x-2,y-2,h-y-2,Math.floor(a.h*3));
      for(let r=Math.max(9,Math.ceil(a.h*1.25));r<=end;r++){
        let bright=0,dark=0;
        for(const [dx,dy] of spokes){
          const at=t=>data[4*(Math.floor(y+dy*t)*w+Math.floor(x+dx*t))+1];
          const inner=at(r-2),outer=at(r+2),u=at(r-.25),v=at(r-.75);
          if(Math.max(u,v)-Math.max(inner,outer)>=16)bright++;
          if(Math.min(inner,outer)-Math.min(u,v)>=16)dark++;
        }
        const score=Math.max(bright,dark);
        if(score>high){high=score;fit={x:x-r,y:y-r,w:r*2,h:r*2,ring:true}}
      }
    }
    return fit;
  }
  // The marquee supplies a small search window. Don't create a global
  // layer for every isolated letter, reflection or speck in a photograph.
  function symbols({x,y,w,h,data}){
    if(h<14||w<36||w*h>72000||data.length!==4*w*h)return [];
    const n=w*h;
    let light=0,dark=0;
    for(let i=0;i<n;i+=3){
      const j=i*4;
      if(data[j+3]!==255)return [];
      if(Math.min(data[j],data[j+1],data[j+2])>152)light++;
      if(Math.max(data[j],data[j+1],data[j+2])<104)dark++;
    }
    if(Math.max(light,dark)<n*.19)return [];
    const isWhite=dark>light;
    const pixels=new Uint8Array(n),rows=new Uint16Array(h);
    for(let i=0;i<n;i++){
      const j=i*4;
      if(data[j+3]!==255)return [];
      const contrast=isWhite?Math.min(data[j],data[j+1],data[j+2]):255-Math.max(data[j],data[j+1],data[j+2]);
      if(contrast<116)continue;
      pixels[i]=1;rows[Math.floor(i/w)]++;
    }
    // Ignore a separate clipped row that enters the margin from above
    // or below. Do not bridge the space between two lines of artwork.
    let first=0,end=h;
    for(let v=0;v<h;){
      if(rows[v]){v++;continue}
      const start=v;
      while(v<h&&!rows[v])v++;
      if(v-start<4)continue;
      if(start<10&&v<=h*.46)first=v;
      if(v>h-10&&start>=h*.54)end=Math.min(end,start);
    }
    const parts=[];
    let last;
    for(let u=0;u<w;u++)for(let v=first;v<end;v++){
      if(rows[v]>w*.5||!pixels[v*w+u])continue;
      if(!last||u>right(last)+2)parts.push(last={x:u,y:v,w:1,h:1,count:0});
      const b=bottom(last);
      last.y=Math.min(last.y,v);last.h=Math.max(b,v+1)-last.y;
      last.w=u-last.x+1;last.count++;
    }
    const pieces=parts.filter(a=>a.count>=6);
    if(pieces.length<2||pieces.length>9)return [];
    const units=[];
    for(const a of pieces){
      if(a.w>54||a.h>54||a.h<6||a.x<1||a.y<1||right(a)>=w||bottom(a)>=h)continue;
      const fill=a.count/(a.w*a.h);
      if(fill<.06||fill>.59)continue;
      if(a.h<=18&&a.w<=a.h&&pieces.length<=4){
        const disk=ring(a,w,h,data);
        if(disk){units.push(disk);continue}
      }
      if(a.h>=12&&a.w>=10&&a.w>=a.h*.62&&a.w<=a.h*1.48){
        const pad=Math.max(3,Math.ceil(a.h*.21));
        units.push({x:a.x-pad,y:a.y-pad,w:a.w+pad*2,h:a.h+pad*2});
      }
    }
    const eligible=units.filter(a=>a.x>=0&&a.y>=0&&right(a)<=w&&bottom(a)<=h);
    const result=[];
    for(const a of eligible){
      const peers=eligible.filter(b=>a.ring===b.ring&&aligned(a,b)&&Math.abs(a.h-b.h)<=Math.max(2,a.h*.26)&&
        Math.abs(a.w-b.w)<=Math.max(2,a.w*.32));
      if(a.ring?peers.length<2:peers.length<3)continue;
      const gaps=peers.slice(1).map((v,i)=>v.x-right(peers[i]));
      if(Math.min(...gaps)<1||Math.max(...gaps)>a.h*2.6||Math.max(...gaps)-Math.min(...gaps)>a.h*.55)continue;
      result.push({...a,x:x+a.x,y:y+a.y,kind:'group',unit:'symbol',name:a.ring?'Round control':'Icon'});
    }
    return result;
  }
  // Estimate column contrast against a local vertical gradient. Require
  // clear space between components, with opaque support above and below.
  function strokes(crop,threshold=46,openRight=false){
    if(!crop)return [];
    const {x,y,w,h,data}=crop;
    if(w*h>72000||h<6||data.length!==4*w*h)return [];
    const list=[];
    let last;
    for(let u=0;u<w;u++){
      const t=u*4,b=t+(h-1)*w*4;
      if(data[t+3]!==255||data[b+3]!==255)return [];
      for(let v=1;v<h-1;v++){
        const j=4*(v*w+u);
        if(data[j+3]!==255)return [];
        const f=v/(h-1);let delta=0;
        for(let c=0;c<3;c++)delta=Math.max(delta,Math.abs(data[j+c]-data[t+c]*(1-f)-data[b+c]*f));
        if(delta<threshold)continue;
        if(!last||x+u>=right(last)+2)list.push(last={x:x+u,y:y+v,w:1,h:1,count:0});
        const bottomEdge=bottom(last);
        last.y=Math.min(last.y,y+v);
        last.h=Math.max(bottomEdge,y+v+1)-last.y;
        last.w=x+u+1-last.x;last.count++;
      }
    }
    return list.filter(a=>a.count>=5&&a.y>y+1&&bottom(a)<y+h-1&&a.x>x&&(openRight||right(a)<x+w));
  }
  const pad=(a,n)=>({x:a.x-n,y:a.y-n,w:a.w+2*n,h:a.h+2*n});
  function prefix(a,marker,sample){
    const y=Math.max(0,a.y-Math.ceil(a.h*.85)),x=Math.max(0,a.x-Math.ceil(a.h*3.35));
    const crop=sample({x,y,w:a.x-x+Math.ceil(a.h*1.85),h:bottom(a)+Math.ceil(a.h*.85)-y});
    return strokes(crop).findLast(k=>k.w>=a.h*.61&&k.w<=a.h*2.1&&k.h>=a.h*.73&&k.h<=a.h*2.25&&
      k.w>=k.h*.55&&k.w<k.h*1.65&&aligned(k,a)&&k.count>=k.w*k.h*.12&&
      (marker?k.x<=a.x+2&&right(k)>=a.x+a.w*.33&&right(k)<=right(a)+3:
        right(k)<=a.x-3&&right(k)>=a.x-a.h*1.15));
  }
  // Use the visible stroke for hit testing and a slightly larger frame
  // for the cut. On a mobile header two ordinary glyphs need more evidence
  // than proximity. A menu or repeated page dots anchor the row.
  function controls(crop){
    const {x,y,w,h,data}=crop;
    if(h>90||w>420)return [];
    const pieces=strokes(crop);
    if(pieces.length<2||pieces.length>14)return [];
    function menu(a){
      if(a.w<12||a.h<8||a.w<a.h*.85||a.w>a.h*2.3)return false;
      const bars=[];
      for(let v=a.y;v<bottom(a);v++){
        let n=0;
        for(let u=a.x;u<right(a);u++){
          const k=u-x;
          const l=data[k*4+1],r=data[((h-1)*w+k)*4+1];
          if(Math.abs(data[((v-y)*w+k)*4+1]-(l+r)*.5)>42)n++;
        }
        if(n<a.w*.1)continue;
        if(n<a.w*.78)return false;
        if(!bars.length||v>bars.at(-1).end+1)bars.push({t:v,end:v});
        else bars.at(-1).end=v;
      }
      return [3,4].includes(bars.length)&&bars.every((b,i)=>b.end-b.t+1<=a.h*.3&&
        (i<2||Math.abs(2*bars[i-1].t-bars[i-2].t-b.t)<3));
    }
    const pack=(a,label,n)=>({...pad(a,n),kind:'group',unit:'symbol',rowLabel:a,name:label});
    if(pieces.length===2){
      const [a,b]=pieces,gap=b.x-right(a);
      if(aligned(a,b)&&gap>=6&&gap<=Math.max(a.w,b.w)*1.65&&
         pieces.every(k=>k.w>=10&&k.h>=10&&k.w<=38&&k.h<=38&&k.count<k.w*k.h*.7&&
            k.count>k.w*k.h*.09&&k.w>=k.h*.61&&k.w<k.h*1.65)&&
         pieces.filter(menu).length===1)return pieces.map(k=>pack(k,menu(k)?'Menu':'Icon',2));
      return [];
    }
    // Against a dimmer, neither foreground nor ground need be black
    // or white. Use local contrast and a regular cadence of outline marks.
    if(pieces.length>=3&&pieces.length<=8&&pieces.every(a=>a.w>=11&&a.h>=12&&a.w<=38&&a.h<=38&&
        a.w>=a.h*.68&&a.w<=a.h*1.43&&a.count>=a.w*a.h*.11&&a.count<a.w*a.h*.49&&
        Math.abs(center(a)-center(pieces[0]))<=3&&Math.abs(a.h-pieces[0].h)<=5)){
      const gaps=pieces.slice(1).map((a,i)=>a.x+a.w/2-pieces[i].x-pieces[i].w/2);
      if(Math.max(...gaps)-Math.min(...gaps)<=4&&pieces.slice(1).every((a,i)=>
          a.x-right(pieces[i])>=Math.max(8,a.h*.56)&&a.x-right(pieces[i])<=a.h*2.5)){
        const clear=symbols(crop);
        return clear.length===pieces.length?clear:pieces.map(a=>pack(a,'Outline icon',2));
      }
    }
    // A pause symbol has two same-height vertical strokes.
    const items=[];
    for(let i=0;i<pieces.length;i++){
      const a=pieces[i],b=pieces[i+1];
      if(b&&a.h>=8&&a.w<=a.h*.3&&b.w===a.w&&Math.abs(a.h-b.h)<=1&&aligned(a,b)&&
        b.x-right(a)<a.h*.65&&a.count>=a.w*a.h*.75&&b.count>=b.w*b.h*.75){
        items.push({...union(a,b),pause:true});i++;
      }else items.push(a);
    }
    if(items.length<4||items.some(a=>a.w>20||a.h>20||a.h<5||a.w<4||!aligned(items[0],a)))return [];
    const dots=a=>a.w>=a.h*.8&&a.w<=a.h*1.25&&a.count>=a.h*a.w*.29&&!a.pause;
    const ticks=items.filter(dots);
    if(ticks.length<3||ticks.filter(a=>a.count>=a.w*a.h*.68).length<2||
      !ticks.some(a=>a.count<a.w*a.h*.65)||!items.some(a=>a.pause||a.w<a.h*.74))return [];
    const gap=items.slice(1).map((a,i)=>a.x+a.w/2-items[i].x-items[i].w/2);
    if(Math.min(...gap)<14||Math.max(...gap)>42||Math.max(...gap)-Math.min(...gap)>6||
       items.some((a,i)=>i&&a.x-right(items[i-1])<7))return [];
    return items.map(a=>pack(a,a.pause?'Pause':dots(a)?'Page indicator':'Arrow',3));
  }
  // Measure narrow bars against both their upper and lower neighbors.
  // A photograph can vary substantially between the ends of one stroke.
  function menuBars({x,y,w,h,data},header=false,withLabel=false){
    if(w<15||w>144||h<12||h>110||data.length!==4*w*h)return [];
    const bars=[];
    const tone=i=>(data[i]+2*data[i+1]+data[i+2])*.25;
    for(let v=3;v<h-3;v++){
      let start=0,sign=0;
      for(let u=0;u<=w;u++){
        let direction=0;
        if(u<w){
          const j=4*(v*w+u),t=j-12*w,b=j+12*w;
          if(data[j+3]!==255||data[t+3]!==255||data[b+3]!==255)return [];
          const a=tone(j)-tone(t),d=tone(j)-tone(b);
          direction=a>40&&d>40?1:a< -40&&d< -40?-1:0;
        }
        if(direction===sign)continue;
        const length=u-start;
        if(sign&&start>=2&&u<=w-2&&length>=6&&length<=(header?56:42)){
          const prior=bars.findLast(a=>bottom(a)===v&&a.sign===sign&&
            Math.abs(a.x-start)<=1&&Math.abs(a.w-length)<=2);
          if(prior)prior.h++;
          else bars.push({x:start,y:v,w:length,h:1,sign});
          if(bars.length>40)return [];
        }
        start=u;sign=direction;
      }
    }
    const hits=[];
    for(const [i,a] of bars.entries()){
      if(a.w<12||a.w>42||a.h>3)continue;
      let similar=bars.filter(b=>b.y>=a.y&&b.y-a.y<=32&&b.sign===a.sign&&
        b.h<=3&&b.w<=a.w+2&&b.w>=a.w*.36&&
        (Math.abs(a.x-b.x)<=1||Math.abs(right(a)-right(b))<=1));
      // A staggered menu has two equal short strokes anchored to
      // opposite ends of one wider stroke. Verify the whole triplet.
      if(header&&similar.length===1&&a.w>=14&&a.h<=2){
        const m=bars[i+1],z=bars[i+2];
        if(z&&m.w>=a.w*1.2&&m.w<=a.w*1.9&&Math.abs(z.w-a.w)<=2&&
           m.sign===a.sign&&z.sign===a.sign&&m.h===a.h&&z.h===a.h&&m.y-a.y>=6&&
           (Math.abs(m.x-a.x)<=1&&Math.abs(right(m)-right(z))<=2||
            Math.abs(right(m)-right(a))<=1&&Math.abs(m.x-z.x)<=2))similar=[a,m,z];
      }
      if(similar.length<2||similar.length>4)continue;
      const b=similar[1],gap=b.y-a.y;
      if(gap<4||gap>13||similar.some((o,i)=>Math.abs(o.y-a.y-gap*i)>1||o.h>gap*(header?.5:.48)))continue;
      if(similar.length===2&&(a.w<(header?13:18)||gap<6||Math.abs(b.w-a.w)>(withLabel?2:1)))continue;
      const box=similar.reduce(union);
      if(box.w<box.h*.84||box.w>box.h*(header?3.9:3.15)||hits.some(o=>Math.abs(o.x-x-box.x)<4))continue;
      // Reject side strokes or other ink between and beside the bars.
      let stray=0;
      for(let u=box.x-2;u<right(box)+2;u++)for(let v=box.y-2;v<bottom(box)+2;v++){
        if(similar.some(o=>v>=o.y&&v<bottom(o)&&u>=o.x-1&&u<=right(o)))continue;
        const mid=4*(v*w+u),t=4*((box.y-3)*w+u),b=4*((bottom(box)+2)*w+u);
        if((tone(mid)-tone(t))*a.sign>44&&(tone(mid)-tone(b))*a.sign>44)stray++;
      }
      if(stray>2)continue;
      hits.push({...box,x:x+box.x,y:y+box.y,bars:similar.length});
    }
    return hits;
  }
  // Two thin menu strokes beside a round search glyph are often drawn
  // directly on photography. Validate the ring, its handle, and both bar
  // ends independently. A lone bright line or circle is never sufficient.
  function glassIcons({x,y,w,h,data}){
    if(w<46||w>216||h<20||h>104||data.length!==4*w*h)return [];
    const light=new Float32Array(w*h);
    for(let i=0;i<light.length;i++){
      const j=i*4;
      if(data[j+3]!==255)return [];
      light[i]=(data[j]+2*data[j+1]+data[j+2])*.25;
    }
    const l=(u,v)=>light[v*w+u];
    const dirs=Array.from({length:24},(_,i)=>[Math.cos(i*Math.PI/12),Math.sin(i*Math.PI/12)]);
    let best;
    const rings=[];
    for(let r=5;r<=Math.min(13,(h-7)/2);r++){
      for(let cy=r+3;cy<h-r-3;cy++)for(let cx=21+r;cx<w-r-3;cx++){
        const sign=l(cx+r,cy)>l(cx,cy)?1:-1;
        const at=(dx,dy)=>(l(cx+dx,cy+dy)-l(cx,cy))*sign;
        if(at(r,0)<17||at(-r,0)<17||at(0,-r)<17||at(0,r)<17||rings.length>12)continue;
        let strong=0,total=0;
        for(const [u,v] of dirs){
          const p=t=>l(cx+Math.round(t*u),cy+Math.round(t*v))*sign;
          const middle=Math.max(p(r-.45),p(r),p(r+.45));
          const strength=middle-Math.max(p(r-2.5),p(r+2.5));
          if(strength>13)strong++;
          total+=Math.max(0,Math.min(90,strength));
        }
        if(strong<20||total<550)continue;
        // A diagonal handle must continue beyond the rim.
        const start=Math.round(r/Math.SQRT2)+1,stop=Math.min(w-cx-2,h-cy-2,r+2);
        let handle=0,last;
        for(let d=start;d<=stop;d++){
          const u=cx+d,v=cy+d;
          const q=sign*l(u,v)-Math.max(sign*l(u-2,v+1),sign*l(u+1,v-2));
          if(q>17){handle++;last=d}
        }
        if(handle<2||last<=r||last>=r+3)continue;
        rings.push({cx,cy,r,sign,last,total});
      }
    }
    if(!rings.length||rings.length>12)return [];
    for(const {cx,cy,r,sign,last,total} of rings){
      for(let gap=Math.max(4,r-2);gap<=Math.min(12,r+3);gap++){
        for(let t=cy-Math.floor(gap/2)-3;t<=cy-Math.floor(gap/2)+2;t++){
          if(t<2||t+gap+3>=h)continue;
          const score=(u,v)=>(sign*(l(u,v)+l(u,v+1)-l(u,v-2)-l(u,v+3)))*.5;
          const stop=cx-r-7,begin=Math.max(2,cx-r-90);
          const strengths=new Float32Array(stop+1);
          for(let u=begin;u<stop;u++)strengths[u]=Math.min(score(u,t),score(u,t+gap));
          for(let a=begin;a<stop;){
            if(strengths[a]<5){a++;continue}
            let b=a+1;
            while(b<stop&&strengths[b]>=5)b++;
            const len=b-a;
            if(len>=Math.max(10,r*1.55)&&len<=Math.min(r*3.9,36)&&b<=w-2&&
               Math.abs(cy-t-(gap+1)/2)<3){
              let delta=0,edge=0;
              for(const v of [t,t+gap]){
                let mean=0;
                for(let u=a;u<b;u++)mean+=score(u,v);
                delta+=mean/len;
                const pair=(u,i)=>(l(u,i)+l(u,i+1))*.5;
                for(const u of [a,b-1])if((pair(u,v)-pair(u===a?a-1:b,v))*sign>4)edge++;
              }
              if(delta>16&&edge>=3&&(!best||best.score<total+delta*len)){
                best={score:total+delta*len,menu:{x:x+a,y:y+t,w:len,h:gap+2},
                  lens:{x:x+cx-r,y:y+cy-r,w:r+last+1,h:r+last+1}};
              }
            }
            a=b;
          }
        }
      }
    }
    if(!best)return [];
    return [best.menu,best.lens].map((a,i)=>({...pad(a,2),kind:'group',unit:'symbol',
      rowLabel:a,name:i?'Search icon':'Menu',etched:i?'lens':'bars',menu:!i}));
  }
  // Narrow-screen navigation. A measured three-bar control anchors the row.
  // Only promote an emblem over a centered word when the field around both
  // is flat. A second sparse outline may differ from the paper by just a
  // few levels. Do not turn noise or letters into toolbar icons.
  // A word, its emblem, and a menu can be separated by nearly the
  // entire viewport. Require matching margins, baselines and a clear
  // gap. Do this once per capture so the menu is also a direct target.
  // A sparse header may put an emblem between a labeled menu and
  // a second icon with a short label. Use the actual foreground spans.
  // A stray OCR stroke next to the emblem isn't an additional control.
  // A small logo in a quiet header can contain pale details that
  // disappear from an instance mask. Require an opposite menu, a clear
  // border, and a consistent solid fill before measuring the complete art.
  function iconHeader(sample,width,height){
    if(width<230||width>780||height<134)return [];
    const h=Math.min(110,Math.floor(height*.36)),edge=Math.min(130,Math.floor(width*.31));
    if(h<36)return [];
    for(const left of [false,true]){
      const side=sample({x:left?0:width-edge,y:0,w:edge,h});
      if(!side)continue;
      const menus=menuBars(side,true).filter(o=>o.bars===3&&o.h>=10&&o.x>=5&&
        right(o)<=width-5&&Math.min(o.x,width-right(o))<width*.18);
      if(menus.length!==1)continue;
      const m=menus[0],cy=Math.round(center(m));
      const inset=left?m.x:width-right(m);
      if(cy<14||cy>78)continue;
      const extent=Math.min(edge,Math.max(74,Math.ceil(inset+62)));
      const half=Math.min(cy-3,Math.floor(m.h*1.85),34);
      const x=left?width-extent:0,y=cy-half;
      const crop=sample({x,y,w:extent,h:half*2});
      if(!crop)continue;
      const data=crop.data;
      let l=extent,t=crop.h,r=0,b=0,count=0,core=0;
      let interrupted=false;
      for(let v=0;v<crop.h;v++)for(let u=0;u<extent;u++){
        const i=4*(v*extent+u);
        if(data[i+3]!==255)return [];
        const d=Math.max(Math.abs(data[i]-data[0]),Math.abs(data[i+1]-data[1]),Math.abs(data[i+2]-data[2]));
        if(!d)continue;
        if(u<3||u>=extent-3||v<3||v>=crop.h-3)interrupted=true;
        l=Math.min(l,u);t=Math.min(t,v);r=Math.max(r,u+1);b=Math.max(b,v+1);
        count++;if(d>=52)core++;
      }
      const shape={x:x+l,y:y+t,w:r-l,h:b-t};
      if(interrupted||!count||shape.w<14||shape.h<14||Math.max(shape.w,shape.h)>58||
         shape.w<shape.h*.66||shape.w>shape.h*1.55||Math.abs(center(shape)-center(m))>4||
         Math.abs((left?width-right(shape):shape.x)-inset)>Math.max(8,width*.04)||
         core<shape.w*shape.h*.18||count>shape.w*shape.h*.92)continue;
      const middle=sample({x:edge,y:cy-7,w:width-edge*2,h:14});
      if(!middle)continue;
      let flat=true;
      for(let j=0;j<middle.data.length;j++)if(middle.data[j]!==data[j%4]){flat=false;break}
      if(!flat)continue;
      const unit=(o,name)=>({...pad(o,2),kind:'group',unit:'symbol',rowLabel:o,name,menu:name==='Menu'});
      return [unit(m,'Menu'),unit(shape,'Logo')];
    }
    return [];
  }
  // OCR sometimes folds a menu into the first word as an equal sign.
  // Resolve it only in a balanced, three-part header. The individual
  // word remains editable while the button keeps its icon on a move.
  function pairedEdges(words,guesses,sample,width,height){
    if(width<290||width>2800||height<150||words.length>450)return [];
    const labels=words.filter(a=>a.photo==='word'&&!a.line&&a.y>=5&&a.y<Math.min(136,height*.23)&&
      a.h>=8&&a.h<=50&&a.w>=20&&a.w<=220);
    const marks=labels.filter(a=>a.h<=34&&a.x<=width*.16&&a.x>=8&&/^[=＝]\p{L}{3,16}$/u.test(guesses.get(a)));
    if(marks.length!==1)return [];
    const l=marks[0],far=labels.filter(a=>a.x>=width*.64&&aligned(l,a)&&
      /^\p{L}{3,18}$/u.test(guesses.get(a)));
    if(far.length!==1)return [];
    const r=far[0];
    if(right(l)>width*.35||r.x-right(l)<width*.26||Math.abs(l.h-r.h)>6)return [];
    const menu=sample({x:l.x-8,y:l.y-5,w:Math.min(78,l.w+14),h:l.h+10});
    const m=menu&&menuBars(menu,true,true).find(a=>Math.abs(a.x-l.x)<=5&&a.w>=14&&
      Math.abs(center(a)-center(l))<=3&&right(l)-right(a)>=l.h*1.35);
    if(!m)return [];
    const text=strokes(sample(pad(l,5)),34).filter(a=>a.x>right(m)+2);
    if(!text.length)return [];
    const first=text.reduce(union);
    if(first.x-right(m)<4||first.x-right(m)>l.h*1.45||Math.abs(right(first)-right(l))>4||
       first.h<l.h*.53||first.h>l.h+3||!aligned(first,l))return [];
    const edge=width-m.x;
    if(edge-right(r)<12||edge-right(r)>58)return [];
    const x=right(r)+2,t=Math.max(0,Math.floor(center(r)-r.h*1.45));
    const strokesRight=strokes(sample({x,y:t,w:Math.min(width-x,edge-x+8),h:Math.ceil(r.h*2.9)}),31);
    if(!strokesRight.length||strokesRight.length>3)return [];
    const symbol=strokesRight.reduce(union);
    if(symbol.w<9||symbol.w>38||symbol.h<9||symbol.h>38||symbol.w<symbol.h*.5||
       symbol.w>symbol.h*1.4||Math.abs(center(symbol)-center(r))>4||
       Math.abs(right(symbol)-edge)>6||symbol.x-right(r)<3||symbol.x-right(r)>r.h*1.6)return [];
    const half=Math.min(133,Math.floor(width*.21),Math.floor(width/2-right(l))-6,Math.floor(r.x-width/2)-6);
    if(half<21)return [];
    const mid=Math.floor(width/2),top=Math.max(0,Math.round(center(l))-Math.max(24,l.h*2));
    const title=labels.find(a=>a!==l&&a!==r&&Math.abs(a.x+a.w/2-mid)<=6&&
      Math.abs(center(a)-center(l))<=4&&a.h>=l.h*1.3&&a.w<=2*half);
    const centerInk=strokes(sample({x:mid-half,y:top,w:2*half,h:2*(Math.round(center(l))-top)}),46)
      .filter(t=>!title||t.x>=title.x-3&&right(t)<=right(title)+3);
    if(!centerInk.length||centerInk.length>24)return [];
    const logo=centerInk.reduce(union);
    if(title&&(Math.abs(logo.x-title.x)>7||Math.abs(right(logo)-right(title))>7))return [];
    if(logo.w<18||logo.w<logo.h*.65||logo.w>logo.h*9||logo.h<l.h*1.3||
       Math.abs(center(logo)-center(l))>5||Math.abs(logo.x+logo.w/2-mid)>6||
       labels.some(a=>a!==l&&a!==r&&aligned(l,a)&&(a.x<logo.x-8||right(a)>right(logo)+8)))return [];
    const left=union(m,first),rightEdge=union(symbol,r);
    if(Math.min(left.y,rightEdge.y,logo.y)<2)return [];
    const label=guesses.get(l).slice(1);
    if(first.w<label.length*first.h*.25||first.w>label.length*first.h*1.85)return [];
    guesses.set(l,label);
    Object.assign(l,pad(first,1));
    return [left,logo,rightEdge].map((rect,i)=>({...pad(rect,2),rowLabel:rect,unit:'symbol',kind:'group',
      name:['Menu and label','Wordmark','Icon and label'][i]}));
  }
  function balancedHeader(words,read,sample,width,height){
    if(width<300||width>2800||height<135)return [];
    const labels=words.filter(a=>a.photo==='word'&&a.y<Math.min(135,height*.3)&&
      a.h>=8&&a.h<=29&&a.w>=a.h*1.15&&a.w<=196&&/[\p{L}\p{N}]{2}/u.test(read(a)||''));
    const near=labels.filter(a=>a.x>=23&&a.x<Math.min(144,width*.23));
    const far=labels.filter(a=>right(a)>width-Math.min(110,width*.17)).sort((a,b)=>right(b)-right(a));
    if(!near.length||near.length>12||!far.length)return [];
    const unit=(a,name)=>({...pad(a,2),rowLabel:a,kind:'group',unit:'symbol',name});
    for(const l of near){
      const r=far.find(o=>Math.abs(center(o)-center(l))<Math.max(l.h,o.h)*.4);
      if(!r)continue;
      const half=Math.round(Math.min(42,Math.max(29,l.h*2.38)));
      const y=Math.max(0,Math.floor(center(l))-half);
      const h=Math.min(height-y,2*half);
      const edge=Math.min(Math.floor(width*.42),260);
      if(right(l)>edge-3||r.x<width-edge)continue;
      const first=sample({x:0,y,w:edge,h});
      const leading=strokes(first,22);
      if(leading.length<2)continue;
      const [bar,...rest]=leading;
      if(bar.w<12||bar.h<8||bar.w>38||bar.h>28||bar.x<4||
         Math.abs(center(bar)-center(l))>4||rest[0].x-right(bar)<4||
         rest[0].x-right(bar)>bar.h*1.46||Math.abs(rest[0].x-l.x)>l.h*.7||
         Math.abs(right(rest.at(-1))-right(l))>l.h*.55)continue;
      const menu=sample({x:bar.x-4,y,w:bar.w+8,h});
      if(!menu||!menuBars(menu,true).some(a=>Math.abs(a.x-bar.x)<2&&Math.abs(a.w-bar.w)<2&&
         a.y>=bar.y&&bottom(a)<=bottom(bar)&&a.h>=bar.h*.5))continue;
      const trailing=strokes(sample({x:width-edge,y,w:edge,h}),22);
      if(trailing.length<2)continue;
      const [icon,...caption]=trailing;
      if(icon.h<10||icon.h>32||icon.w<icon.h*.65||icon.w>icon.h*1.44||
         Math.abs(center(bar)-center(icon))>4||caption[0].x-right(icon)<3||
         caption[0].x-right(icon)>icon.h*1.45||Math.abs(right(caption.at(-1))-right(r))>6||
         Math.abs(width-right(caption.at(-1))-bar.x)>Math.max(6,bar.x*.44))continue;
      const left=leading.reduce(union),rightBox=trailing.reduce(union);
      const aim=Math.floor(width/2),radius=Math.min(64,aim-right(left)-6,icon.x-aim-6);
      if(radius<22)continue;
      const middle=strokes(sample({x:aim-radius,y,w:2*radius,h}),22);
      if(!middle.length||middle.length>5)continue;
      const emblem=middle.reduce(union);
      if(Math.abs(emblem.x+emblem.w/2-aim)>4||Math.abs(center(emblem)-center(l))>6||
         emblem.h<Math.max(left.h,rightBox.h)*1.35||emblem.h>62||
         emblem.w<emblem.h*.42||emblem.w>emblem.h*2.1||
         [left,rightBox].some(a=>a.w<2*a.h||a.h>l.h*1.7||Math.abs(center(a)-center(l))>5)||
         labels.some(a=>aligned(a,l)&&a.x>right(left)+3&&right(a)<icon.x-3&&
           (a.x<emblem.x-5||right(a)>right(emblem)+5)))continue;
      return [unit(left,'Menu and label'),unit(emblem,'Emblem'),unit(rightBox,'Icon and label')];
    }
    return [];
  }
  function masthead(words,read,sample,width,height){
    if(width<230||width>2800||height<140)return [];
    const span=Math.min(136,Math.floor(width*.26));
    const top=Math.min(150,Math.floor(height*.34));
    const parts=(left)=>{
      const menus=[];
      for(let y=0;y<top;y+=76){
        const crop=sample({x:left?0:width-span,y,w:span,h:Math.min(108,top-y)});
        if(!crop)continue;
        for(const a of menuBars(crop,true)){
          if(a.x<5||right(a)+5>width||a.y<5||menus.some(b=>Math.abs(a.y-b.y)<5))continue;
          if(left?a.x>width*.15:width-right(a)>width*.15)continue;
          menus.push(a);
        }
      }
      return menus;
    };
    const mark=(ink,name,margin=2)=>({...pad(ink,margin),unit:'symbol',kind:'group',
      rowLabel:ink,name,menu:name==='Menu'});
    const labels=words.filter(a=>a.photo==='word'&&a.y<top&&a.h>=9&&a.h<=38&&
      a.w<=width*.49&&/^[\p{L}\p{N}]{2,25}$/u.test(read(a)||''));
    for(const m of parts(false)){
      const indent=width-right(m);
      const lead=labels.filter(a=>a.x>indent+10&&a.x<indent+Math.min(78,a.h*2.6)&&
        a.w>3*a.h&&a.w<14*a.h&&Math.abs(center(a)-center(m))<=a.h*.4&&
        m.x-right(a)>Math.max(70,width*.31));
      if(lead.length!==1)continue;
      const a=lead[0],x=Math.max(0,indent-8),y=Math.max(0,Math.floor(center(m)-a.h*1.6));
      const r=Math.min(width,right(a)+12),b=Math.min(height,Math.ceil(center(m)+a.h*1.6));
      let ink=strokes(sample({x,y,w:r-x,h:b-y}),16);
      // A rounded, inset header may put its enclosing border in the
      // margin. Require the full crest to survive a tighter second scan.
      if(ink.length<2||ink[0].x<indent-4||Math.abs(center(ink[0])-center(m))>5){
        const half=Math.ceil(a.h*.91),top=Math.floor(center(m))-half;
        if(top>=0&&top+2*half<=height)ink=strokes(sample({x,y:top,w:r-x,h:half*2}),16);
      }
      let box;
      if(ink.length>=2){
        const [crest,...rest]=ink,label=rest.reduce(union);
        if(Math.abs(crest.x-indent)<=4&&crest.h>=a.h*1.06&&crest.h<=a.h*2.8&&
           crest.w>=crest.h*.38&&crest.w<=crest.h*1.25&&
           Math.abs(center(crest)-center(m))<=5&&Math.abs(center(label)-center(m))<=7&&
           label.x-right(crest)>=3&&label.x-right(crest)<=a.h&&
           Math.abs(label.x-a.x)<=8&&Math.abs(right(label)-right(a))<=6&&
           crest.h>=label.h*1.4&&label.w>=a.w*.78)box=union(crest,label);
      }
      // A flush-left emblem on a compact header can reach within a pixel of
      // the top edge or header seam. Measure it against the flat header paper.
      if(!box&&m.bars>=3&&a.x>=18){
        const cropH=Math.min(height,bottom(a)+22),cropW=Math.min(width,right(a)+12);
        const crop=sample({x:0,y:0,w:cropW,h:cropH});
        if(crop){
          const d=crop.data,px=(u,v)=>4*(v*cropW+u);
          const refU=cropW-4,refV=Math.max(1,Math.min(cropH-2,Math.round(center(a))));
          const ref=px(refU,refV),ref2=px(refU,Math.max(0,a.y-4));
          const diff=(i,j)=>Math.max(Math.abs(d[i]-d[j]),Math.abs(d[i+1]-d[j+1]),Math.abs(d[i+2]-d[j+2]));
          if(d[ref+3]===255&&d[ref2+3]===255&&diff(ref,ref2)<=4){
            let seam=cropH;
            for(let v=bottom(a)+1;v<cropH;v++){
              let changed=0;
              for(let u=0;u<cropW;u++)if(diff(px(u,v),ref)>10)changed++;
              if(changed>=cropW*.72){seam=v;break}
            }
            let cl=a.x,ct=seam,cr=0,cb=0,cc=0;
            let ll=cropW,lt=seam,lr=0,lb=0,lc=0,rightQuiet=true;
            for(let v=0;v<seam;v++){
              for(let u=right(a)+4;u<cropW-1;u++)if(diff(px(u,v),ref)>16){rightQuiet=false;break}
              if(!rightQuiet)break;
              for(let u=0;u<right(a)+4;u++){
                if(diff(px(u,v),ref)<=20)continue;
                if(u<a.x){cl=Math.min(cl,u);ct=Math.min(ct,v);cr=Math.max(cr,u+1);cb=Math.max(cb,v+1);cc++}
                else{ll=Math.min(ll,u);lt=Math.min(lt,v);lr=Math.max(lr,u+1);lb=Math.max(lb,v+1);lc++}
              }
            }
            if(rightQuiet&&cc>=30&&lc>=30){
              const crest={x:cl,y:ct,w:cr-cl,h:cb-ct},label={x:ll,y:lt,w:lr-ll,h:lb-lt};
              if(crest.x>=1&&crest.h>=a.h*1.25&&crest.h<=a.h*2.8&&
                 crest.w>=crest.h*.45&&crest.w<=crest.h*1.35&&
                 Math.abs(center(crest)-center(m))<=6&&Math.abs(center(label)-center(m))<=7&&
                 label.x-right(crest)<=a.h&&Math.abs(right(label)-right(a))<=6&&
                 label.w>=a.w*.78)box=union(crest,label);
            }
          }
        }
      }
      if(!box)continue;
      if(words.some(t=>t!==a&&t.x<right(box)&&right(t)>box.x&&t.y<bottom(box)&&bottom(t)>box.y))continue;
      const menu=mark(m,'Menu');
      if(m.bars===2)menu.etched='bars';
      if(m.bars===3)menu.pairedInk=box;
      return [mark(box,'Wordmark'),menu];
    }
    // A menu may be the final control in a pair of labeled glyphs.
    // Require both a distinct leading icon and measured menu bars.
    for(const m of parts(false)){
      if(m.h<9||m.x<width*.55)continue;
      const label=labels.find(a=>aligned(a,m)&&m.x-right(a)>=3&&m.x-right(a)<=m.h*1.15);
      if(!label)continue;
      const prior=labels.map(a=>a.line||a).filter(a=>aligned(a,m)&&a.w>3*a.h&&a.w<=236&&
        label.x-right(a)>m.h&&label.x-right(a)<=m.h*6).sort((a,b)=>right(b)-right(a))[0];
      if(!prior||prior.x<prior.h*3)continue;
      const y=Math.floor(center(m)-Math.max(15,prior.h)),h=2*Math.max(15,prior.h);
      const x=prior.x-Math.ceil(prior.h*3);
      if(y<0||y+h>height)continue;
      const ink=strokes(sample({x,y,w:right(prior)+8-x,h}),23);
      const emblem=ink[0];
      if(ink.length<2||Math.abs(center(emblem)-center(m))>4||
         emblem.h<prior.h||emblem.h>prior.h*1.9||emblem.w<emblem.h*.7||emblem.w>emblem.h*1.48||
         ink[1].x-right(emblem)<4||ink[1].x-right(emblem)>prior.h*1.3||
         Math.abs(ink[1].x-prior.x)>6||Math.abs(right(ink.at(-1))-right(prior))>6)continue;
      return [mark(ink.reduce(union),'Icon and label'),mark(union(label,m),'Menu and label')];
    }
    // A centered crest between a menu and an opposite action can
    // have no text at all. Require measured symmetry, a distinct central
    // mark and exactly one opening on each edge of the header.
    for(const m of parts(true)){
      if(m.x<7||m.h<7||m.w<14||m.x>width*.14)continue;
      const mid=Math.floor(center(m)),half=Math.min(34,mid),aim=Math.floor(width/2);
      if(half<19||width<300)continue;
      const radius=Math.min(83,Math.round(width*.17));
      const marks=strokes(sample({x:aim-radius,y:mid-half,w:radius*2,h:half*2}),29)
        .filter(a=>a.h>=9&&Math.abs(center(a)-mid)<7);
      if(marks.length!==1)continue;
      const seal=marks[0];
      if(Math.abs(seal.x+seal.w/2-aim)>4||seal.w<15||seal.h<m.h*1.58||
         seal.h<19||seal.w<seal.h*.46||seal.w>seal.h*1.55||seal.count>seal.w*seal.h*.89)continue;
      const edgeWidth=Math.min(220,m.x+126,aim-radius+10);
      const band=(x,w)=>strokes(sample({x,y:mid-15,w,h:30}),29)
        .filter(a=>a.h>=7&&Math.abs(center(a)-mid)<=5);
      const left=band(m.x-6,Math.min(119,seal.x-m.x));
      if(!left.length||Math.abs(left[0].x-m.x)>2||Math.abs(left[0].w-m.w)>2)continue;
      const start=left.reduce(union);
      if(left.length>1&&(!labels.some(a=>a.x>=right(m)-4&&aligned(a,m)&&Math.abs(right(a)-right(start))<=6)||
         left[1].x-right(m)>m.h*1.25||start.w>m.w*4.9))continue;
      const opposite=band(width-edgeWidth,edgeWidth);
      if(!opposite.length||opposite.length>8||
        Math.abs(width-right(opposite.at(-1))-m.x)>Math.max(m.w*.4,5))continue;
      const rightLabel=opposite.reduce(union);
      const caption=rightLabel.w>=rightLabel.h*1.8&&labels.some(a=>aligned(a,m)&&
        Math.abs(right(a)-right(rightLabel))<=6)&&
        opposite.every((v,i)=>!i||v.x-right(opposite[i-1])<rightLabel.h*.77);
      const icons=opposite.length<=3&&opposite.every((v,i)=>v.w>=11&&v.h>=10&&
        v.w>=v.h*.61&&v.w<=v.h*1.6&&(!i||v.x-right(opposite[i-1])>8));
      if(!caption&&!icons||right(start)+10>seal.x||right(seal)+10>rightLabel.x||
         labels.some(a=>aligned(a,m)&&a.x>=right(start)+6&&right(a)<=rightLabel.x-6&&
          (a.x<seal.x-6||right(a)>right(seal)+6)))continue;
      return [mark(start,left.length===1?'Menu':'Menu and label'),mark(seal,'Emblem'),
        ...(caption?[mark(rightLabel,'Label')]:opposite.map(v=>mark(v,'Outline icon')))];
    }
    if(width>740)return [];
    for(const m of parts(true)){
      if(m.bars<3||m.h<9)continue;
      const mid=labels.filter(a=>a.x>=width*.25&&right(a)<=width*.75&&
        Math.abs(center(a)-center(m))<4&&/^\p{Lu}{2,12}$/u.test(read(a))).sort((a,b)=>a.x-b.x);
      if(mid.length!==2||Math.abs(mid[0].h-mid[1].h)>3||mid[1].x-right(mid[0])>mid[0].h)continue;
      const phrase=mid.reduce(union);
      if(Math.abs(phrase.x+phrase.w/2-width/2)>width*.035)continue;
      const y=Math.max(0,Math.floor(center(m)-m.h*1.42)),h=Math.ceil(m.h*2.84);
      const x=Math.max(right(phrase)+14,width-span);
      if(x>=width-34)continue;
      const icons=strokes(sample({x,y,w:width-x,h}));
      if(icons.length!==2||icons[1].x-right(icons[0])<9||Math.abs(width-right(icons[1])-m.x)>5||
         icons.some(v=>Math.abs(center(v)-center(m))>4||v.w<11||v.h<11||v.h>36||
           v.w<v.h*.62||v.w>v.h*1.55||v.count<v.w*v.h*.08||v.count>v.w*v.h*.62))continue;
      const letters=strokes(sample({x:phrase.x-8,y,w:phrase.w+16,h}));
      if(letters.length<4||letters.some(a=>Math.abs(center(a)-center(m))>4))continue;
      const label=letters.reduce(union);
      if(Math.abs(label.x-phrase.x)>6||Math.abs(right(label)-right(phrase))>6)continue;
      return [mark(m,'Menu'),mark(label,'Wordmark'),...icons.map(a=>mark(a,'Outline icon'))];
    }
    return [];
  }
  function headerParts(words,read,sample,width,height){
    if(width<210||width>920||height<95)return [];
    const titles=words.filter(a=>a.photo==='word'&&!a.line&&a.y<height*.35&&a.y<170&&
      a.w>=44&&a.w<=width*.55&&a.h>=8&&a.h<=32&&
      Math.abs(a.x+a.w/2-width/2)<=width*.045&&/\p{L}{3}/u.test(read(a)||''));
    if(!titles.length||titles.length>5)return [];
    for(const word of titles){
      const x=0,y=Math.max(0,word.y-58),w=Math.min(105,Math.floor(width*.25)),h=Math.min(height,bottom(word)+15)-y;
      const near=sample({x,y,w,h});
      if(!near)continue;
      const m=menuBars(near).find(o=>o.bars>=3&&o.x>=5&&o.x<=width*.15&&
        center(o)<=center(word)+4&&center(o)>=center(word)-word.h*2.2&&right(o)+10<word.x);
      if(!m)continue;
      const top=Math.max(0,Math.min(m.y-10,word.y-36));
      const end=Math.min(height,bottom(word)+Math.min(22,Math.ceil(word.h*1.4)));
      if(end-top<28||end-top>96)continue;
      const area=sample({x:0,y:top,w:width,h:end-top});
      if(!area)continue;
      const data=area.data,idx=(u,v)=>4*((v-top)*width+u),paper=idx(m.x-4,m.y);
      const delta=(u,v)=>{
        const j=idx(u,v);
        if(data[j+3]!==255)return 256;
        return Math.max(Math.abs(data[j]-data[paper]),Math.abs(data[j+1]-data[paper+1]),Math.abs(data[j+2]-data[paper+2]));
      };
      const scan=(l,t,r,b,threshold)=>{
        if(l<0||t<top||r>width||b>end)return;
        let x=r,y=b,right=l,base=t,count=0,max=0;
        for(let v=t;v<b;v++)for(let u=l;u<r;u++){
          const d=delta(u,v);
          if(d>255)return;
          if(d<threshold)continue;
          count++;max=Math.max(max,d);
          x=Math.min(x,u);right=Math.max(right,u+1);y=Math.min(y,v);base=Math.max(base,v+1);
        }
        if(count&&x>=l+2&&right<=r-2&&y>=t+2&&base<=b-2)return {x,y,w:right-x,h:base-y,count,max};
      };
      const emblem=scan(word.x-6,top,right(word)+6,word.y-1,10);
      const labelTop=emblem?Math.max(word.y-4,bottom(emblem)+1):word.y-4;
      const label=scan(word.x-6,labelTop,right(word)+6,Math.min(end,bottom(word)+2),10);
      if(!label||!emblem||emblem.w<6||emblem.h<6||emblem.w>label.w*.6||emblem.h>label.h*2.8||
          Math.abs(emblem.x+emblem.w/2-label.x-label.w/2)>Math.max(3,emblem.w*.2)||
          label.y-bottom(emblem)>label.h*1.4||
          emblem.count<emblem.w*emblem.h*.14||emblem.count>emblem.w*emblem.h*.84)continue;
      const sub=bottom(label)+5<end?scan(word.x-6,bottom(label)+1,right(word)+6,end,10):null;
      const hasSub=sub&&sub.h>=3&&sub.h<=label.h*.85&&sub.w<=label.w*1.05&&
        sub.y-bottom(label)<=label.h*.85&&
        Math.abs(sub.x+sub.w/2-label.x-label.w/2)<=Math.max(4,label.w*.14);
      const logo=hasSub?union(union(emblem,label),sub):union(emblem,label);
      const alignedCenter=Math.abs(center(logo)-center(m))<=5;
      const stackedHeader=hasSub&&m.y<=emblem.y+4&&bottom(m)>=emblem.y-4&&
        center(logo)>=center(m)&&center(logo)-center(m)<=logo.h*.72;
      if(!alignedCenter&&!stackedHeader)continue;
      const make=(r,name,menu=false)=>({...pad(r,2),unit:'symbol',kind:'group',rowLabel:r,name,menu});
      const row=[make(m,'Menu',true),make(logo,'Wordmark')];
      const cx=width-m.x-m.w/2,cy=center(m);
      const edge=scan(Math.max(right(word)+10,Math.floor(cx-m.w*.75)),Math.max(top,Math.floor(cy-m.h)),
        Math.min(width,Math.ceil(cx+m.w*.75)),Math.min(end,Math.ceil(cy+m.h)),2);
      if(edge&&edge.w>=9&&edge.w<=38&&edge.h>=9&&edge.h<=38&&edge.w>=edge.h*.55&&edge.w<=edge.h*1.65&&
         edge.count>=edge.w*edge.h*.085&&edge.count<=edge.w*edge.h*.56&&edge.max>=5&&
         Math.abs(center(edge)-cy)<=4&&Math.abs(edge.x+edge.w/2-cx)<=5){
        let strong=0,sides=0;
        for(let v=edge.y;v<bottom(edge);v++){
          let left=false,rightSide=false;
          for(let u=edge.x;u<right(edge);u++){
            const d=delta(u,v);
            if(d>=4)strong++;
            if(d>=2&&u<edge.x+edge.w*.27)left=true;
            if(d>=2&&u>edge.x+edge.w*.73)rightSide=true;
          }
          if(left&&rightSide)sides++;
        }
        if(strong>=edge.w+edge.h&&sides>=edge.h*.45)row.push(make(edge,'Outline icon'));
      }
      return row;
    }
    return [];
  }
  // A banner can cover the bottom of two controls. Infer only their
  // visible rectangles. Require matching hard edges, a flat outside
  // fill and one continuous occluding stripe across the entire pair.
  function clippedControls(words,read,sample,width,height){
    if(width<160||height<64||width>5000||words.length>320)return [];
    const labels=words.filter(a=>a.photo==='word'&&!a.line&&a.h>=8&&a.h<=32&&a.w>=18&&a.w<190&&
      /[\p{L}\p{N}]{3}/u.test(read(a)||'')).sort((a,b)=>a.x-b.x);
    if(labels.length<2)return [];
    let budget=12;
    const result=[];
    for(const l of labels){
      if(!budget)break;
      const mid=a=>a.x+a.w/2;
      const r=labels.find(a=>a.x>=right(l)+18&&aligned(l,a)&&Math.abs(l.h-a.h)<=3);
      if(!r)continue;
      const span=mid(r)-mid(l);
      if(span<76||span>350||Math.max(l.w,r.w)>span*.82)continue;
      const x=Math.max(0,Math.floor(mid(l)-span/2-5)),y=Math.max(0,Math.floor(l.y-l.h*2.2));
      const w=Math.min(width,Math.ceil(mid(r)+span/2+5))-x,h=Math.min(height,Math.ceil(bottom(l)+l.h*2.2))-y;
      if(w*h>110000)continue;
      const patch=sample({x,y,w,h});budget--;
      if(!patch)continue;
      const data=patch.data,id=(u,v)=>4*(u+v*w);
      const match=(i,j,t=2)=>data[i+3]===255&&data[j+3]===255&&
        Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]))<=t;
      const v=Math.floor(Math.min(l.y,r.y)-y-Math.min(l.h,r.h)*.28);
      if(v<4||v>=h-4)continue;
      function frame(a){
        let p=Math.floor(mid(a)-x),q=p;
        const face=id(p,v);
        while(p>0&&match(id(p-1,v),face))p--;
        while(q<w&&match(id(q,v),face))q++;
        if(p<2||q>w-2||q-p<Math.max(a.w+10,span*.65)||q-p>span-3||
           Math.abs((p+q)/2+x-mid(a))>3)return;
        const bg=id(p-1,v);
        if(match(bg,face,65)||!match(bg,id(q,v)))return;
        let t=v,b=v;
        const sides=k=>match(id(p-1,k),bg)&&match(id(q,k),bg)&&
          match(id(p,k),id(q-1,k))&&match(id(p,k),face,32);
        while(t>0&&sides(t-1))t--;
        while(b<h&&sides(b))b++;
        if(t<2||b+1>=h||b-t<20||b-t>82||b-t>=q-p||y+b<bottom(a)+3||
           y+t>a.y-3||center(a)-y-t<(b-t)*.48||center(a)-y-t>(b-t)*.78)return;
        for(let u=p;u<q;u++)if(!match(id(u,t-1),bg)||!match(id(u,t),face)||!match(id(u,b-1),id(p,b-1)))return;
        return {x:p+x,y:t+y,w:q-p,h:b-t,kind:'button',unit:'control',name:'Button · visible part',clipped:true};
      }
      const first=frame(l),last=frame(r);
      if(!first||!last||first.y!==last.y||first.h!==last.h||Math.abs(first.w-last.w)>2||
         last.x-right(first)<4||last.x-right(first)>first.w*.4)continue;
      const start=first.x-x-1,end=right(last)-x,edge=bottom(first)-y;
      let valid=!match(id(start,edge),id(start,v),45);
      for(let u=start;valid&&u<=end;u++){
        if(!match(id(u,edge),id(start,edge))||!match(id(u,edge+1),id(start,edge+1)))valid=false;
      }
      if(valid&&!result.some(a=>a.x===first.x&&a.y===first.y))result.push(first,last);
    }
    return result;
  }
  // Prefer the measured ink rectangle when it and a complete OCR line
  // independently agree on one short label in a row of controls.
  function rowLabels(targets,read,pool=targets){
    if(targets.length>70||targets.length<2)return [];
    const labels=targets.filter(a=>a.kind==='text'&&!a.photo&&!a.unit&&
      a.w<=240&&a.h>=7&&a.h<=28&&a.w>=a.h*1.6);
    if(!labels.length)return [];
    const words=pool.filter(o=>o.photo==='word'&&o.line);
    const clean=o=>(read(o)||'').trim().replace(/\s+/gu,' ');
    return labels.filter(a=>{
      const label=clean(a);
      if(!/^\p{L}[\p{L}\p{N}’'&.-]*(?: [\p{L}\p{N}’'&.-]+){1,3}$/u.test(label))return false;
      const peers=targets.filter(o=>aligned(o,a)&&Math.max(o.x-right(a),a.x-right(o))>=a.h*.65);
      if(!peers.some(o=>o.kind==='button'||o.menu)&&peers.filter(o=>o.photo==='word').length<2)return false;
      const match=words.find(o=>aligned(a,o.line)&&Math.abs(o.line.x-a.x)<=4&&
        Math.abs(right(o.line)-right(a))<=4&&Math.abs(o.line.h-a.h)<=5);
      if(!match||clean(match.line)!==label)return false;
      const parts=words.filter(o=>o.line===match.line).sort((a,b)=>a.x-b.x);
      return parts.length>=2&&parts.map(clean).join(' ')===label&&parts.every((o,i)=>
        aligned(a,o)&&(!i||o.x-right(parts[i-1])<=a.h*.5));
    });
  }
  // A notification dot and the envelope underneath it may appear as a
  // single square plus a text region spanning two adjacent icons. Read
  // the quiet columns beside a complete caption before splitting either.
  function captionIcons(targets,pool,read,sample,cap){
    if(targets.length<2||targets.length>16||pool.length>560||
       targets.some(o=>o.kind==='button'||o.unit||o.background||o.manual))return [];
    const words=targets.filter(o=>o.photo==='word'&&o.line);
    const lines=new Set(words.map(o=>o.line));
    if(!lines.size||lines.size>3)return [];
    const matches=(a,b)=>a.x<right(b)&&b.x<right(a)&&a.y<bottom(b)&&b.y<bottom(a);
    for(const line of lines){
      const members=words.filter(o=>o.line===line).sort((a,b)=>a.x-b.x);
      if(line.h<9||line.h>26||line.w<line.h*2||line.w>235||members.length<2||members.length>5||
         members.some((o,i)=>i&&o.x-right(members[i-1])>line.h*.6)||
         members.map(read).join(' ')!==read(line)||!/^[\p{L}\p{M}&.’' -]+$/u.test(read(line)))continue;
      for(const sign of [-1,1]){
        const pieces=pool.filter(o=>!o.photo&&!o.surface&&!o.unit&&!o.manual&&!o.background&&
          (o.kind==='image'||o.kind==='text'||o.kind==='shape')&&o.w>=14&&o.w<=94&&o.h>=10&&o.h<=40&&
          Math.abs(center(o)-center(line))<line.h&&
          (sign>0?o.x>=right(line)+4&&o.x<=right(line)+90:right(o)<=line.x-4&&right(o)>=line.x-90));
        // A single coarse text box may join the icons to their caption.
        // In that case only its outer edge is evidence for their extents.
        const bridge=!pieces.length&&pool.find(o=>o.kind==='text'&&!o.unit&&!o.photo&&!o.background&&!o.manual&&
          Math.abs(center(o)-center(line))<line.h&&o.h<=40&&
          (sign>0?Math.abs(o.x-line.x)<=4&&right(o)-right(line)>=40:
            Math.abs(right(o)-right(line))<=4&&line.x-o.x>=40));
        if(!pieces.length&&!bridge)continue;
        const rough=bridge?{x:sign>0?right(line)+10:bridge.x,y:bridge.y,h:bridge.h,
          w:(sign>0?right(bridge)-right(line):line.x-bridge.x)-10}:pieces.reduce(union);
        if(rough.w<32||rough.w>94||rough.h>40||rough.x<4||rough.y<4)continue;
        const x=Math.max(0,rough.x-7),y=Math.max(0,rough.y-10);
        const w=Math.min(right(rough)+7,cap.width)-x,h=Math.min(bottom(rough)+10,cap.height)-y;
        const area=sample({x,y,w,h});
        const pair=strokes(area,2);
        if(pair.length!==2)continue;
        const [l,r]=pair,span=union(l,r),gap=r.x-right(l);
        const space=sign>0?span.x-right(line):line.x-right(span);
        if(gap<2||gap>22||space<6||space>line.h*3.5||Math.abs(center(l)-center(r))>6||
           ((!bridge||sign<0)&&Math.abs(span.x-rough.x)>4)||((!bridge||sign>0)&&Math.abs(right(span)-right(rough))>4)||
           pair.some(o=>o.h<13||o.h>37||o.w<14||o.w>43||o.w<o.h*.68||o.w>o.h*1.7||
            o.count<o.w*o.h*.13||o.count>o.w*o.h*.8||Math.abs(center(o)-center(line))>line.h*.75)||
           pool.some(o=>matches(span,o)&&(o.photo==='word'||o.unit||o.manual||o.background)))continue;
        // Native extraction rechecks each border. Here require quiet
        // gutters and air inside both marks, excluding solid swatches.
        const d=area.data;
        let quiet=true;
        for(let i=0;i<w*h&&quiet;i++){
          const u=x+i%w,v=y+Math.floor(i/w);
          if(d[i*4+3]!==255)quiet=false;
          if(u>=l.x&&u<right(l)&&v>=l.y&&v<bottom(l)||u>=r.x&&u<right(r)&&v>=r.y&&v<bottom(r))continue;
          for(let k=0;k<3;k++)if(Math.abs(d[i*4+k]-d[k])>1)quiet=false;
        }
        if(!quiet)continue;
        const ink=strokes(sample(pad(line,3)),8);
        if(ink.length<2||ink.length>42)continue;
        const label=ink.reduce(union);
        if(Math.abs(label.x-line.x)>5||Math.abs(right(label)-right(line))>5||
           Math.abs(center(label)-center(line))>3||label.h<line.h*.54)continue;
        return [{...pad(label,2),unit:'navigation',kind:'group',rowLabel:label,name:'Label'},
          ...pair.map(a=>({...pad(a,1),kind:'group',unit:'symbol',rowLabel:a,stripIcon:true,name:'Icon'}))];
      }
    }
    return [];
  }
  // Corroborate a joined text region with an independently recognized
  // lens, or a two-part wordmark with a separate round menu. These are
  // visual groups only. The OCR text is never used to redraw the label.
  function pairedActions(r,targets,pool,read,sample,action){
    if(targets.length<2||targets.length>18||pool.length>560||
       r.h<14||r.h>80||r.w<54||r.w>920||r.w<r.h*2)return [];
    const parts=targets.filter(a=>a.photo==='word'&&a.line&&a.h>=8&&a.h<=44);
    if(parts.length>10)return [];
    for(const a of parts){
      const b=parts.find(o=>o!==a&&o.line===a.line&&o.x>a.x);
      if(!b||!aligned(a,b)||parts.filter(o=>o.line===a.line).length!==2||
         read(a)+' '+read(b)!==read(a.line))continue;
      const box=union(a,b);
      if(box.w>210||box.h>46)continue;
      if(/^[\p{L}\p{M}]{2,20}$/u.test(read(a))&&/^[(（](?:\p{N}{1,4}|[Oo])[)）]$/u.test(read(b))){
        const joined=targets.find(o=>o.kind==='text'&&!o.photo&&!o.unit&&!o.manual&&!o.background&&
          Math.abs(right(o)-right(box))<=4&&aligned(o,box)&&o.h>=12&&o.h<=34&&
          a.x-o.x>=16&&a.x-o.x<=o.h*2.4);
        if(!joined)continue;
        const icon=action('search',{x:joined.x,y:joined.y,w:a.x-joined.x,h:joined.h});
        if(!icon||a.x-right(icon)<4||a.x-right(icon)>icon.h*1.5)continue;
        const ink=strokes(sample(pad(box,3)),36);
        if(ink.length<2||ink.length>24)continue;
        const label=ink.reduce(union);
        if(Math.abs(label.x-box.x)>box.h*.5||Math.abs(right(label)-right(box))>5||
           Math.abs(center(label)-center(box))>3||label.h<box.h*.52||label.x-right(icon)<4)continue;
        return [icon,{...pad(label,1),rowLabel:label,kind:'group',unit:'navigation',name:'Label and count'}];
      }
      if(!/^[•◆★☆✦◯→]$/u.test(read(a))||!/^[\p{L}\p{M}]{3,20}$/u.test(read(b))||
         a.h<14||a.w<a.h*.5||a.w>a.h*1.65||b.w<b.h*1.6||b.x-right(a)>a.h*.5||
         box.x-r.x>box.h*1.8||right(r)-right(box)<Math.max(66,box.h*2.4))continue;
      const menu=action('menu',{x:right(r)-76,y:r.y,w:76,h:r.h});
      if(!menu||menu.x-right(box)<box.h*1.5||Math.abs(center(menu)-center(box))>box.h*.28)continue;
      const ink=strokes(sample(pad(box,5)),46);
      if(ink.length<2||ink.length>30)continue;
      const span=ink.reduce(union);
      const gap=ink.some((o,i)=>i>0&&Math.abs(o.x-b.x)<=8&&o.x-right(ink[i-1])>=4);
      if(!gap||Math.abs(span.x-box.x)>6||Math.abs(right(span)-right(box))>7||
         Math.abs(center(span)-center(box))>5||Math.abs(span.h-box.h)>7)continue;
      return [{...pad(span,2),rowLabel:span,unit:'navigation',kind:'group',name:'Mark and lettering'},
        {...menu,menuFace:true,name:'Menu'}];
    }
    return [];
  }
  // Two small strokes can be the head and shoulders of a single
  // account icon. Require a real square neighbor and a clear gap from
  // letters. Do not merge unrelated rows, punctuation or tall text.
  function pairedMarks(targets,read){
    if(targets.length>45)return [];
    const result=[];
    const plain=targets.filter(a=>!a.unit&&!a.photo&&!a.surface&&!a.background);
    const shapes=plain.filter(a=>a.kind==='shape'&&a.w>=6&&a.h>=6&&a.w<40&&a.h<40);
    const symbol=(a,name)=>({...pad(a,2),unit:'symbol',kind:'group',rowLabel:a,name});
    for(const a of shapes){
      if(a.w>20||a.h>20||Math.abs(a.w-a.h)>2)continue;
      const base=plain.find(t=>t.kind==='text'&&t.w>=a.w*1.25&&t.w<=a.w*2.15&&
        t.h>=a.h*.65&&t.h<=a.h*1.52&&Math.abs(t.x+t.w/2-a.x-a.w/2)<=1.5&&
        t.y>=bottom(a)&&t.y-bottom(a)<=4&&!read(t));
      if(!base)continue;
      const box=union(a,base);
      if(!shapes.some(t=>t!==a&&aligned(t,box)&&Math.abs(t.h-box.h)<=4&&t.w>t.h*.71&&
          t.w<t.h*1.4&&Math.max(t.x-right(box),box.x-right(t))>=8&&
          Math.max(t.x-right(box),box.x-right(t))<=box.h*3.2))continue;
      if(targets.some(o=>o.photo==='word'&&o.x<right(box)&&right(o)>box.x&&aligned(o,box)))continue;
      result.push(symbol(box,'Outline icon'));
    }
    // A registered wordmark can combine a colored mark and an OCR word.
    // Accept only when the full ink bounds independently contain both,
    // with a distant menu on the opposite side.
    for(const a of plain){
      if(a.kind!=='text'||a.h<13||a.h>46||a.y>137||a.w<3*a.h||a.w>11*a.h)continue;
      const emblem=targets.find(o=>o.photo==='subject'&&Math.abs(o.x-a.x)<=3&&
        Math.abs(o.h-a.h)<=4&&o.w>=o.h*.58&&o.w<=o.h*1.4&&aligned(a,o));
      if(!emblem)continue;
      const name=targets.find(o=>o.photo==='word'&&o.x>=right(emblem)+2&&
        o.x<=right(emblem)+a.h*.7&&Math.abs(right(o)-right(a))<=5&&aligned(a,o)&&
        /^\p{L}[\p{L}\p{N}]{2,24}$/u.test(read(o)||''));
      const menu=shapes.find(o=>o.x-right(a)>a.h*2.6&&o.w>=20&&Math.abs(o.h-o.w)<4&&
        o.h<a.h*2&&aligned(o,a));
      if(!name||!menu)continue;
      result.push(symbol(a,'Wordmark'));
      if(targets.some(o=>o.photo==='word'&&/^[=＝]$/u.test(read(o))&&o.x>=menu.x&&right(o)<=right(menu)&&aligned(o,menu)))
        result.push({...symbol(menu,'Menu'),menu:true});
    }
    return result;
  }
  // A long, translucent strip with several independent stops should
  // not turn four links into one button. Require real gaps between OCR
  // lines. A single action label, even a long one, remains one control.
  function stops(a,words){
    if(a.kind!=='button'||a.w<154||a.h<19||a.h>80||a.w<a.h*4.2||a.surface||a.pill)return [];
    const inside=words.filter(o=>o.photo==='word'&&o.h>=7&&o.h<=a.h*.72&&
      o.x>=a.x&&right(o)<=right(a)&&Math.abs(center(o)-center(a))<=a.h*.22);
    if(inside.length<3||inside.length>24)return [];
    let parts=[...new Set(inside.map(o=>o.line||o))].sort((l,r)=>l.x-r.x);
    // An icon at either end of a header can register as a narrow OCR glyph.
    while(parts.length>3&&!parts[0].line&&parts[0].w<parts[0].h*1.1&&parts[0].w<=36&&
      parts[1].x-right(parts[0])>=parts[0].h)parts=parts.slice(1);
    while(parts.length>3&&!parts.at(-1).line&&parts.at(-1).w<parts.at(-1).h*1.1&&parts.at(-1).w<=36&&
      parts.at(-1).x-right(parts.at(-2))>=parts.at(-1).h)parts=parts.slice(0,-1);
    const wideLabel=a.label&&a.label.w>a.w*.65;
    const leftEdge=wideLabel?Math.min(parts[0].x,a.label.x):parts[0].x;
    const rightEdge=wideLabel?Math.max(right(parts.at(-1)),right(a.label)):right(parts.at(-1));
    if(parts.length<3||parts.length>12||leftEdge-a.x>a.w*.22||right(a)-rightEdge>a.w*.22)return [];
    if(!parts.every((o,i)=>o.w>=o.h*1.1&&o.h<=a.h*.72&&aligned(o,parts[0])&&
        (!i||o.x-right(parts[i-1])>=Math.max(7,Math.min(o.h,parts[i-1].h)*.86))))return [];
    return parts;
  }
  // Large uniform panels can hide the independent labels of a navigation
  // strip. Keep a one-action field intact, even when OCR reports an icon.
  function barParts(a,words,read,sample,scan){
    if(a.h>96)return stackedBar(a,words,read,sample,scan);
    const parts=stops(a,words);
    if(parts.length)return parts.filter(o=>o.x>=a.x+4&&right(o)<=right(a)-4&&
      o.y>=a.y+2&&bottom(o)<=bottom(a)-2);
    if(a.y>100||a.h<38||a.h>96||a.w<a.h*4.5||a.unit!=='control')return [];
    const row=words.filter(o=>o.photo==='word'&&o.x>a.x&&right(o)<right(a)&&
      o.y>a.y&&bottom(o)<bottom(a)&&Math.abs(center(a)-center(o))<=a.h*.19).sort((l,r)=>l.x-r.x);
    if(row.length<2||row.length>6)return [];
    const word=row[0],mark=row[1];
    if(word.line||word.w<word.h*2.4||word.w>a.w*.4||word.h<9||word.h>a.h*.39||
       word.x-a.x>a.h||!/^[\p{L}\p{N}]{3,24}$/u.test(read(word)||'')||
       mark.w>44||mark.h>40||mark.x-right(word)<Math.max(2*a.h,a.w*.28)||
       !/^[=≡☰]+$/u.test(read(mark)))return [];
    const p={x:mark.x+mark.w/2,y:center(mark)};
    if(!scan(p).some(o=>o.menu&&o.x<=p.x&&right(o)>=p.x&&o.y<=p.y&&bottom(o)>=p.y))return [];
    const pieces=strokes(sample(pad(word,4)),18);
    if(!pieces.length)return [];
    const ink=pieces.reduce(union);
    if(!aligned(ink,word)||ink.h<word.h*.52||Math.abs(ink.x-word.x)>4||
       Math.abs(right(ink)-right(word))>4)return [];
    return [{...pad(ink,2),kind:'group',unit:'navigation',rowLabel:ink,name:'Wordmark',wholeInk:true}];
  }
  // A broad two-row background needs independent evidence for each
  // component. Confirm a centered symbol and lettering, a separate framed
  // menu and a lower title. Never infer children from the fill alone.
  function stackedBar(a,words,read,sample,scan){
    if(a.y>12||!a.label||a.unit||a.w<250||a.w>780||a.h>200)return [];
    const row=words.filter(o=>o.photo==='word'&&o.x>=a.x&&right(o)<=right(a)&&o.y>=a.y&&bottom(o)<=bottom(a));
    if(row.length<3||row.length>9)return [];
    const lines=[...new Set(row.map(o=>o.line||o))].sort((l,r)=>l.y-r.y);
    if(lines.length!==2)return [];
    const [word,title]=lines,cx=o=>o.x+o.w/2;
    if(word.photo!=='word'||word.h<10||word.h>28||word.w<word.h*2.4||
       word.w>a.w*.5||word.y>60||word.y<7||!/^[\p{L}\p{N}]{3,24}$/u.test(read(word)||'')||
       title.h<1.15*word.h||title.h>52||title.w<a.w*.56||title.y-bottom(word)<word.h||
       Math.abs(cx(title)-cx(a))>a.w*.1||Math.abs(cx(word)-cx(a))>word.h*2.4)return [];
    const x=Math.floor(word.x-word.h*4),y=Math.max(0,Math.floor(center(word)-word.h*1.7));
    const band=strokes(sample({x,y,w:right(word)+6-x,h:Math.ceil(center(word)+word.h*1.7)-y}),20);
    if(band.length<2)return [];
    const [icon,...letters]=band,label=letters.reduce(union),brand=union(icon,label);
    if(icon.w<word.h||icon.w>word.h*2.8||Math.abs(icon.w-icon.h)>word.h*.5||
       !aligned(icon,label)||Math.abs(label.x-word.x)>4||Math.abs(right(label)-right(word))>4||
       word.x-right(icon)<2||word.x-right(icon)>word.h||Math.abs(cx(brand)-cx(a))>6)return [];
    const p={x:right(a)-Math.min(48,Math.round(a.w*.12)),y:center(word)};
    const glyph=scan(p).find(o=>o.menu&&o.x-right(brand)>=word.h&&aligned(o,word)&&
      o.w>=14&&o.w<=40&&Math.abs(cx(o)-p.x)<26);
    if(!glyph)return [];
    const l=Math.min(right(a)-88,Math.floor(cx(glyph))-44),t=Math.max(0,Math.floor(center(glyph))-39);
    const edge=strokes(sample({x:l,y:t,w:88,h:78}),9).find(o=>o.x<glyph.x-3&&
      right(o)>right(glyph)+3&&o.y<glyph.y-3&&bottom(o)>bottom(glyph)+3&&
      Math.abs(cx(o)-cx(glyph))<=3&&Math.abs(center(o)-center(glyph))<=3&&
      o.w>=o.h*.8&&o.w<=o.h*1.65&&o.w<=78&&o.h<=68&&o.count>o.w*o.h*.38);
    if(!edge||bottom(edge)+5>title.y||edge.x-right(brand)<10)return [];
    const run=strokes(sample(pad(title,4)),24);
    if(!run.length)return [];
    const heading=run.reduce(union);
    if(!aligned(heading,title)||heading.h<title.h*.54||Math.abs(heading.x-title.x)>6||
       Math.abs(right(heading)-right(title))>6)return [];
    return [{...pad(brand,1),kind:'group',unit:'navigation',rowLabel:brand,name:'Wordmark',wholeInk:true},
      {...edge,kind:'button',unit:'control',name:'Menu',overlap:true},title];
  }
  // Repeated, underlined actions can be vertically arranged, even if
  // OCR marks an external-link glyph as a separate slash or character.
  // OCR often spans two lines. Read upward from a solid underline, then
  // stop at the first completely clear row above its letters. A single
  // confirmed pixel of space matters here, even on very dark paper.
  function linkInk({x,y,w,h,data},s=1,render=false){
    if(!Number.isInteger(s)||s<1||s>4||w<44||w>388||h<15||h>38)return;
    const W=w*s,H=h*s;
    if(data.length!==4*W*H)return;
    const base=Array.from(data.subarray(-4,-1)),rows=[];
    let end=-1;
    for(let v=H-1;v>=0;v--){
      let l=W,r=-1,n=0;
      for(let u=0,i=v*W*4;u<W;u++,i+=4){
        if(data[i+3]!==255)return;
        if(data[i]===base[0]&&data[i+1]===base[1]&&data[i+2]===base[2])continue;
        l=Math.min(l,u);r=u;n++;
      }
      rows[v]={l,r,n};
      if(n&&end<0)end=v;
    }
    if(end<H*.55||end>=H-s||end<H-11*s)return;
    const rule=rows[end];
    if(rule.n<(w-8)*s*.84||rule.r-rule.l+1!==rule.n||rule.l<2*s||rule.r>=W-2*s)return;
    const start=4*(end*W+Math.floor((rule.l+rule.r)/2)),ink=Array.from(data.subarray(start,start+3));
    const delta=ink.map((c,k)=>c-base[k]),energy=delta.reduce((t,c)=>t+c*c,0);
    if(energy<48*48)return;
    let v=end;
    while(v>0&&rows[v].l===rule.l&&rows[v].n===rule.n&&rows[v].r===rule.r){
      // Fractional endpoints still have to pass the same color test
      // as the lettering. The entire interior must be solid.
      for(let u=rule.l+1,i=(v*W+u)*4;u<rule.r;u++,i+=4)
        if(data[i]!==ink[0]||data[i+1]!==ink[1]||data[i+2]!==ink[2])return;
      v--;
    }
    if(end-v>2*s)return;
    const edge=v;
    while(v>=0&&!rows[v].n)v--;
    if(edge-v>3*s)return;
    let l=W,r=-1,count=0;
    const last=v;
    for(;v>=0&&rows[v].n;v--){
      const row=rows[v];
      l=Math.min(l,row.l);r=Math.max(r,row.r);count+=row.n;
    }
    if(last-v<5*s||end-v<(h-8)*s*.45||v+1<2*s||v+1>11*s||
       Math.abs(l-rule.l)>4*s||Math.abs(r-rule.r)>4*s||
       count<rule.n*s||count>rule.n*(last-v)*.88)return;
    const left=Math.floor(Math.min(l,rule.l)/s),right=Math.ceil((Math.max(r,rule.r)+1)/s);
    const top=Math.floor((v+1)/s),bottom=Math.ceil((end+1)/s);
    if(left<2||right>w-2||bottom>h-1)return;
    for(let t=(top-1)*s;t<=v;t++)if(rows[t].n)return;
    const frame={x:x+left,y:y+top,w:right-left,h:bottom-top};
    const stride=(frame.w+2)*s,pixels=render?new Uint8ClampedArray(stride*(frame.h+2)*s*4):null;
    // Reject mixed ink and texture. Store only the foreground coverage
    // so the destination remains visible through each letter's edges.
    for(let t=v+1;t<=end;t++)for(let u=rows[t].l;u<=rows[t].r;u++){
      const i=(t*W+u)*4;
      const amount=((data[i]-base[0])*delta[0]+(data[i+1]-base[1])*delta[1]+(data[i+2]-base[2])*delta[2])/energy;
      if(amount<-.01||amount>1.01)return;
      const alpha=Math.round(Math.min(1,Math.max(0,amount))*255);
      for(let k=0;k<3;k++)if(Math.abs(data[i+k]-base[k]-delta[k]*alpha/255)>2.5)return;
      if(pixels&&alpha){
        const p=((t-(top-1)*s)*stride+u-(left-1)*s)*4;
        pixels.set(ink,p);pixels[p+3]=alpha;
      }
    }
    return {frame,base,ink,pixels};
  }
  function linkStack(words,sample,buttons){
    const lines=new Map(),result=[];
    for(const a of words)if(a.line){
      if(!lines.has(a.line))lines.set(a.line,[]);
      lines.get(a.line).push(a);
    }
    if(!lines.size||lines.size===1&&!buttons.length||lines.size>6)return [];
    const labels=[];
    function include(ink,continuous,line,count){
      // A continuous underline beside an independent control also
      // supports a single link, even if OCR split it into many words.
      const adjacent=continuous&&buttons.some(o=>{
        const dx=Math.max(o.x-right(ink),ink.x-right(o)),dy=Math.max(o.y-bottom(ink),ink.y-bottom(o));
        return o.h>=ink.h*1.45&&o.h<=ink.h*5&&
          (aligned(o,ink)&&dx>=5&&dx<=ink.h*4||
           Math.abs(o.x+o.w/2-ink.x-ink.w/2)<=ink.h*.6&&dy>=4&&dy<ink.h*3.2);
      });
      if(adjacent||count<=7&&line.w<=310)labels.push({...ink,adjacent});
    }
    for(const [line,parts] of lines){
      if(parts.length<2||parts.length>14||line.w<36||line.w>380||line.h>30)continue;
      const box=parts.reduce(union);
      if(Math.abs(line.x-box.x)>4||Math.abs(right(line)-right(box))>4||
         box.x<4||box.y<4||!parts.every(a=>aligned(a,box)))continue;
      const crop=sample(pad(box,4));
      if(!crop)continue;
      const {data,w,h}=crop;
      const direct=linkInk(crop);
      if(direct){
        include({...direct.frame,nearLine:{x:crop.x,y:crop.y,w,h}},true,line,parts.length);
        continue;
      }
      // Measure a low horizontal stroke against a quiet lower margin.
      let left=w,edge=0,top=h,base=0,strong=0;
      const linesOfInk=[];
      for(let v=2;v<h-1;v++){
        let hits=0,l=w,e=0;
        for(let u=1;u<w-1;u++){
          const i=(v*w+u)*4,q=((h-1)*w+u)*4;
          if(data[i+3]!==255||data[q+3]!==255)return [];
          if(Math.max(Math.abs(data[i]-data[q]),Math.abs(data[i+1]-data[q+1]),
             Math.abs(data[i+2]-data[q+2]))<32)continue;
          l=Math.min(l,u);e=Math.max(e,u);hits++;
        }
        linesOfInk[v]={l,e,hits};
        if(v>=h*.56&&v<=h-3&&hits>strong){strong=hits;base=v}
      }
      if(!strong)continue;
      // OCR may include a few pixels from the previous line. Stop at
      // a clear separation instead of lifting the unrelated ascenders.
      let blank=0;
      for(let v=base;v>=2;v--){
        const {l,e,hits}=linesOfInk[v];
        if(!hits){if(++blank>=3||base-v>=box.h*.36)break;continue}
        blank=0;top=v;left=Math.min(left,l);edge=Math.max(edge,e);
      }
      while(base+1<h-1&&linesOfInk[base+1].hits){
        const next=linesOfInk[++base];
        left=Math.min(left,next.l);edge=Math.max(edge,next.e);
      }
      if(strong<box.w*.71||base-top<box.h*.4||base>=h-2||left<=1||edge>=w-2)continue;
      const ink={x:crop.x+left,y:crop.y+top,w:edge-left+1,h:base-top+1};
      include(ink,strong>=ink.w*.94,line,parts.length);
    }
    for(const a of labels)if(a.adjacent||labels.some(t=>a!==t&&Math.abs(a.x-t.x)<=4&&
        Math.abs(a.h-t.h)<=5&&Math.max(a.y-bottom(t),t.y-bottom(a))>=5&&
        Math.max(a.y-bottom(t),t.y-bottom(a))<=a.h*2.1))
      result.push({...pad(a,a.nearLine?1:2),...(a.nearLine?{nearLine:a.nearLine}:{checkLink:true}),
        unit:'navigation',kind:'group',rowLabel:a,name:'Link'});
    return result;
  }
  // Infer hit padding for an unframed end action only when two measured
  // faces and their inner labels agree. Its padding must be empty paper.
  function unframed(ink,buttons,words,sample){
    if(buttons.length!==2||buttons.some(b=>!b.measuredFrame))return;
    const [a,b]=buttons.slice().sort((p,q)=>p.x-q.x);
    const gap=b.x-right(a),first=right(ink)<a.x;
    if(!first&&ink.x<right(b)||gap<4||gap>a.h*.7||a.h>72||
       Math.abs(a.h-b.h)>2||Math.abs(center(a)-center(b))>2||
       Math.abs(center(ink)-center(a))>3)return;
    const inset=first?a.x-right(ink)-gap:ink.x-right(b)-gap;
    if(inset<6||inset>a.h*.7||ink.w+inset*2>360)return;
    for(const frame of [a,b]){
      const inside=words.filter(o=>o.x>=frame.x&&right(o)<=right(frame)&&aligned(o,frame));
      if(!inside.length)return;
      const label=inside.reduce(union);
      if(Math.abs(label.x-frame.x-inset)>5||Math.abs(right(frame)-right(label)-inset)>5||
         Math.abs(center(label)-center(ink))>3)return;
    }
    const box={x:ink.x-inset,y:a.y,w:ink.w+2*inset,h:a.h};
    const crop=sample(pad(box,2));
    if(!crop)return;
    const {x,y,w,h,data}=crop;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      if(i+x>=ink.x-1&&i+x<=right(ink)&&j+y>=ink.y-1&&j+y<=bottom(ink))continue;
      const p=4*(j*w+i);
      if(data[p+3]!==255||data[p]!==data[0]||data[p+1]!==data[1]||data[p+2]!==data[2])return;
    }
    return {...box,kind:'group',unit:'symbol',name:'Borderless button',rowLabel:ink};
  }
  // A link can end in an arrow on the same OCR line. Confirm a distinct,
  // centered mark with a narrow shaft. Never absorb a nearby small button.
  function linkArrow(pieces,word,pool,sample){
    const a=pieces.at(-1),prior=pieces.at(-2);
    if(!prior||a.w<7||a.h<5||a.w<a.h||a.w>a.h*2.4||a.h>word.h*1.1||
       a.x-right(prior)<2||a.x-right(prior)>word.h*.6||!aligned(a,word)||
       Math.abs(a.x-word.x)>4||Math.abs(right(a)-right(word))>4||
       pool.some(b=>b.kind==='button'&&a.x<right(b)&&right(a)>b.x&&a.y<bottom(b)&&bottom(a)>b.y))return false;
    const width=Math.floor(a.w*.5);
    const shaft=strokes(sample({x:a.x-2,y:a.y-3,w:width+2,h:a.h+6}),20,true);
    return shaft.length===1&&shaft[0].w===width&&shaft[0].h<=a.h*.5&&aligned(shaft[0],a);
  }
  // Mark spaces for a second, native-resolution check at lift time.
  // Keep a detached status dot between words out of both ink and repair.
  function captionGaps(target,members){
    if(members.length>6)return target;
    const gaps=[];
    for(let j=1;j<members.length;j++){
      const l=right(members[j-1])-target.x,r=members[j].x-target.x;
      if(Number.isInteger(l)&&Number.isInteger(r)&&l>(gaps.at(-1)?.[1]??1)&&
         r-l>=3&&r<=target.w-2)gaps.push([l,r]);
    }
    if(gaps.length)target.wordGaps=gaps;
    return target;
  }
  // Measure a short action as a single stop when its lettering and an
  // independent button agree. Never use a partial OCR line or infer the
  // action from its words. Within the selection, clicks still own the text.
  function actionLabels(targets,read,sample,pool=targets){
    if(targets.length<3||targets.length>64)return [];
    const buttons=targets.filter(a=>a.kind==='button'&&a.w>40&&a.w<=480&&a.h>=20&&a.h<=82&&a.w>=a.h);
    const words=targets.filter(a=>a.photo==='word'&&a.h>=7&&a.h<=29&&a.w>=3&&a.w<270);
    if(words.length<2||words.length>28)return [];
    const owners=new Set(words.map(w=>w.line).filter(Boolean));
    const linked=owners.size&&pool.length<=680?
      pool.filter(a=>a.photo==='word'&&owners.has(a.line)):words;
    const result=linkStack(linked,sample,buttons),lines=new Map();
    const pack=(a,caption)=>({...pad(a,2),kind:'group',unit:'navigation',rowLabel:a,name:'Label',caption});
    const spread=(a,b)=>Math.max(a.x-right(b),b.x-right(a));
    const peers=(a,b)=>aligned(a,b)&&spread(a,b)>=Math.min(a.h,b.h)*.7;
    const clean=a=>(read(a)||'').trim();
    if(buttons.length){
      for(const a of words)if(a.line){
        if(!lines.has(a.line))lines.set(a.line,[]);
        lines.get(a.line).push(a);
      }
      for(const [line,parts] of lines){
        if(parts.length<2||parts.length>5||line.w>270||line.h>29)continue;
        parts.sort((a,b)=>a.x-b.x);
        const caption=parts.map(clean).join(' ');
        const arrow=clean(parts.at(-1))==='→';
        if(!/^[\p{L}\p{N}][\p{L}\p{M}\p{N}’'. &-]+$/u.test(arrow?caption.slice(0,-2):caption)||
           caption!==clean(line).replace(/\s+/gu,' ')||
           !parts.every((a,i)=>aligned(a,line)&&(!i||a.x-right(parts[i-1])<=line.h*.5)))continue;
        const box=parts.reduce(union);
        if(Math.abs(box.x-line.x)>4||Math.abs(right(box)-right(line))>4||box.x<4||box.y<4)continue;
        const next=buttons.some(b=>b.h>=box.h*1.35&&b.h<=box.h*5&&(
          peers(b,box)&&spread(b,box)<box.h*5||
          Math.abs(b.x+b.w/2-box.x-box.w/2)<=Math.max(4,box.h*.44)&&
          Math.abs(center(box)-center(b))-(b.h+box.h)/2>=4&&
          Math.abs(center(box)-center(b))-(b.h+box.h)/2<box.h*2.6));
        // A tightly packed row can leave less than one text height
        // of space. In that case require two separate framed neighbors
        // and a separately detected text run covering the complete label.
        const framed=buttons.filter(b=>aligned(b,box)&&spread(b,box)>=4&&spread(b,box)<box.w*1.8&&
          b.h>=box.h*1.35&&b.h<=box.h*5);
        const edgeAction=framed.length>=2&&framed.some((a,i)=>framed.some((b,j)=>i!==j&&
          spread(a,b)>=3&&Math.abs(a.h-b.h)<=3&&Math.abs(a.w-b.w)<=6))&&
          targets.some(t=>!t.photo&&t.kind==='text'&&Math.abs(t.x-box.x)<=4&&
           Math.abs(right(t)-right(box))<=4&&aligned(t,box));
        if(!next&&!edgeAction)continue;
        const pieces=strokes(sample(pad(box,4)),20);
        if(!pieces.length||pieces.some((a,i)=>i&&a.x-right(pieces[i-1])>=box.h*.69))continue;
        if(arrow&&!linkArrow(pieces,parts.at(-1),pool,sample))continue;
        const ink=pieces.reduce(union);
        if(Math.abs(ink.x-box.x)>5||Math.abs(right(ink)-right(box))>5||
           ink.h<box.h*.55||ink.h>box.h+4||!aligned(box,ink))continue;
        const label=captionGaps(pack(ink,caption),parts);
        const frame=unframed(ink,buttons,words,sample);
        if(frame)label.actionFrame=captionGaps(frame,parts);
        result.push(label);
      }
    }
    // A short, independently read badge can share the outline of one
    // nav item. Require the measured component plus real stops on either
    // side. Two adjacent words by themselves never prove a badge.
    if(words.length>=4)for(const a of targets){
      if(a.kind!=='text'||a.photo||a.unit||a.h<11||a.h>28||a.w<42||a.w>200)continue;
      const pair=words.filter(o=>aligned(a,o)&&right(o)>a.x&&o.x<right(a)).sort((s,t)=>s.x-t.x);
      if(pair.length!==2)continue;
      const [l,r]=pair;
      if(l.line&&l.line===r.line||r.h>l.h*.8||r.w>l.w*.79||r.w<8||
         Math.abs(l.x-a.x)>4||Math.abs(right(r)-right(a))>4||
         r.x-right(l)<1||r.x-right(l)>a.h*.55||
         !/^[\p{L}\p{N}]{1,7}$/u.test(clean(r))||!/^\p{L}[\p{L}\p{N}.-]+$/u.test(clean(l)))continue;
      if(!words.some(o=>peers(a,o)&&o.x<a.x&&spread(a,o)<5*a.h)||
         !words.some(o=>peers(a,o)&&o.x>a.x&&spread(a,o)<5*a.h))continue;
      const marks=strokes(sample(pad(a,3)),22);
      const badge=marks.at(-1);
      if(marks.length<2||Math.abs(badge.x-r.x)>3||Math.abs(right(badge)-right(a))>2||
         badge.h<r.h+2||badge.h>a.h+1||badge.w<r.w+2||badge.count<badge.w*badge.h*.38||
         badge.x-right(marks.at(-2))<3||badge.x-right(marks.at(-2))>a.h*.67)continue;
      result.push(pack(marks.reduce(union),clean(l)+' '+clean(r)));
    }
    // A measured face is stronger evidence than the lettering it
    // contains. Never replace a button by its own multiword label.
    return result.filter(a=>!buttons.some(b=>a.x<right(b)&&right(a)>b.x&&
      a.y<bottom(b)&&bottom(a)>b.y));
  }
  // A marquee over a compact row should move "About us" or "Cart (2)"
  // as one label. Single clicks and Inside still operate on individual words.
  function phrases(targets,read,sample,neighbors=[]){
    if(targets.length>70||targets.some(a=>a.kind==='button'||a.unit==='card'))return [];
    const words=targets.filter(a=>a.photo==='word'&&a.h>=7&&a.h<=28&&a.w<=250);
    if(words.length<2||words.length>32)return [];
    const groups=new Map(),rows=[];
    for(const a of words){
      const line=a.line||a;
      if(!groups.has(line))groups.set(line,[]);
      groups.get(line).push(a);
    }
    // A shallow inset of the box can miss a leading symbol even though
    // the remainder of the label is covered. Keep strict enclosure strict.
    if(neighbors.length)for(const a of neighbors){
      const members=groups.get(a.line);
      if(members&&!members.includes(a)&&a.w<2*a.h&&/^[•◆★☆]$/u.test(read(a)))members.push(a);
    }
    for(const [line,members] of groups){
      members.sort((a,b)=>a.x-b.x);
      if(members.length>5||!members.every(v=>aligned(v,line))||
         members.some((v,i)=>i&&v.x-right(members[i-1])>line.h*.48)||
         members[0].x>line.x+line.h*.5||right(members.at(-1))<right(line)-line.h*.5)continue;
      const text=members.map(read);
      if(text.some(t=>!t||t.length>32)||line.w>line.h*17)continue;
      // A separate leading symbol followed by a counter frequently lands
      // in one OCR line. A wide measured gap leaves the symbol independent.
      const counter=/^[(（]\p{N}{1,4}[)）]$/u.test(text.at(-1));
      let separate;
      if(counter&&members.length>=3&&text[0].length===1){
        const a=members[0],ink=prefix(a,true,sample);
        if(ink&&members[1].x-right(ink)>a.h*.55){
          separate={...pad(ink,2),rowLabel:ink};
          members.shift();text.shift();
        }
      }
      const badge=/^[•◆★☆]$/u.test(text[0]);
      const icon=!counter&&members.length>1&&prefix(members[0],badge,sample);
      rows.push({members,text,counter,badge,icon,separate,box:members.reduce(union)});
    }
    const result=[];
    for(const {members,text,counter,box,badge,icon,separate} of rows){
      if(members.length<2)continue;
      const peers=rows.filter(s=>s.members!==members&&aligned(box,s.box)&&
        Math.min(box.h,s.box.h)>.54*Math.max(box.h,s.box.h)&&
        Math.max(box.x-right(s.box),s.box.x-right(box))>=3&&
        Math.max(box.x-right(s.box),s.box.x-right(box))<box.h*6);
      const sibling=peers.some(s=>s.badge);
      const label=text.join(' ');
      if(targets.some(a=>a.unit==='symbol'&&a.x<=box.x+4&&right(a)>=right(box)-4&&aligned(a,box)))continue;
      // Adjacent navigation items can share one OCR line. Preserve the
      // individual stops when their ink has a full word-height gap.
      if(!badge&&!counter&&box.y>=3&&box.x>=3){
        const pieces=strokes(sample(pad(box,3)));
        const stops=peers.filter(o=>Math.max(o.box.x-right(box),box.x-right(o.box))>box.h).length;
        if(pieces.some((v,i)=>i&&v.x-right(pieces[i-1])>=box.h*(stops>=2||stops&&/^\p{Lu}[\p{Lu} ]+$/u.test(label)?.89:.72)))continue;
      }
      const menu=targets.some(k=>k.menu&&aligned(box,k.rowLabel));
      const lower=peers.filter(k=>k.members.length===1&&/^\p{Ll}{2,18}$/u.test(k.text[0])&&
        Math.max(box.x-right(k.box),k.box.x-right(box))>=box.h).length>=2;
      if(!counter&&!badge&&!sibling&&(!peers.length&&!menu||
        !lower&&!/^[\p{Lu}\p{N}€$£¥]/u.test(label)||!/^[\p{L}\p{N}.$€£¥&’' -]+$/u.test(label)))continue;
      const marked=icon&&(badge||peers.some(s=>s.icon&&Math.abs(s.icon.h-icon.h)<=icon.h*.6));
      const name=counter?'Label and count':marked?'Icon and label':'Label';
      if(separate)result.push({...separate,kind:'group',unit:'symbol',name:'Icon'});
      const frame=marked?union(box,icon):box;
      const target={...pad(frame,2),kind:'group',unit:'navigation',rowLabel:box,name,caption:label};
      result.push(badge||counter||marked?target:captionGaps(target,members));
    }
    return result;
  }
  // A terminal chevron can be recognized as a letter, or punctuation
  // belonging to the next word. Require repeated glyph geometry and
  // a quiet gap before promoting a row of labels for a group gesture.
  function dropdowns(targets,sample){
    const frames=targets.filter(a=>!a.photo&&!a.unit&&a.kind==='text'&&a.h>=9&&a.h<=30&&
      a.w>=a.h*2&&a.w<300&&a.y>=3&&a.x>=3);
    if(frames.length<3||frames.length>16)return [];
    const suffix=[];
    for(const a of frames){
      const crop=sample(pad(a,2));
      if(!crop)continue;
      const mark=chevron(crop,true,46);
      if(!mark||!targets.some(o=>o.photo==='word'&&aligned(a,o)&&
         Math.abs(o.x-a.x)<=5&&right(o)>mark.x-a.h&&right(o)<right(mark)+3))continue;
      suffix.push({a,mark});
    }
    const result=[];
    for(const {a,mark} of suffix){
      const peers=suffix.filter(t=>t.a!==a&&aligned(t.a,a)&&Math.abs(t.mark.w-mark.w)<=2&&
        Math.abs(center(t.mark)-center(mark))<=2&&Math.max(a.x-right(t.a),t.a.x-right(a))>=6);
      if(peers.length<2)continue;
      result.push({...pad(a,2),kind:'group',unit:'navigation',name:'Label and arrow',rowLabel:a,joinedArrow:true});
    }
    return result;
  }
  // A focus halo expands one image box. Match the inner baseline to
  // the repeated frames above and below, but retain the whole halo.
  function focusFrame(targets,sample){
    const controls=targets.filter(t=>t.kind==='button'&&t.h>=20&&t.h<=80&&t.w>=t.h*2&&t.w<=500);
    if(controls.length<2||controls.length>8)return [];
    const result=[];
    for(const a of targets){
      if(a.kind!=='image'||a.photo||a.manual||a.w>520||a.h>96)continue;
      const peers=controls.filter(t=>Math.abs(t.x+t.w/2-a.x-a.w/2)<=2&&
        a.w-t.w>=4&&a.w-t.w<=16&&Math.abs(a.w-t.w-a.h+t.h)<=2&&
        Math.abs(center(t)-center(a))>t.h&&Math.abs(center(t)-center(a))<t.h*1.85);
      if(!peers.some(t=>t.y<a.y&&peers.some(o=>o.y>a.y&&Math.abs(center(t)+center(o)-2*center(a))<3&&
        Math.abs(t.w-o.w)<=2&&Math.abs(t.h-o.h)<=2)))continue;
      if(!targets.some(t=>t.photo==='word'&&t.x>a.x&&right(t)<right(a)&&aligned(a,t)&&t.h<=a.h*.65))continue;
      const crop=sample(pad(a,2));if(!crop)continue;
      const {w,h,data}=crop;
      // Look for an uninterrupted outer line with neutral space outside.
      let seen=0,total=0;
      for(let i=Math.ceil(h*.6);i<w-h*.6;i++)for(const v of [2,h-3]){
        const p=(v*w+i)*4,k=(v===2?i:(h-1)*w+i)*4;
        total++;
        if(Math.max(...[0,1,2].map(j=>Math.abs(data[p+j]-data[k+j])))>=20)seen++;
      }
      if(total&&seen>total*.95)result.push({x:a.x,y:a.y,w:a.w,h:a.h,kind:'button',unit:'control',name:'Focused button'});
    }
    return result;
  }
  // Several tight subject masks can be parts of a single small mark.
  // Verify actual continuous pigment, a quiet gap and a separate action.
  // OCR can include the foot of a graphic yet stop below its crown.
  // Require a second detection and a compact, isolated header row. A
  // text-only pick and Inside must remain independent of this parent.
  function raisedMarks(parts,read,sample){
    if(parts.length<3||parts.length>60)return [];
    const words=parts.filter(a=>a.photo==='word'&&a.y<132&&a.h>=18&&a.h<=56&&
      a.w>=a.h*1.55&&a.w<225&&/^[\p{L}\p{M}]{3,24}$/u.test(read(a)));
    if(!words.length||words.length>6)return [];
    const plain=parts.filter(o=>!o.photo&&!o.unit&&!o.manual&&!o.surface&&!o.background&&
      (o.kind==='shape'||o.kind==='text'));
    const overlaps=(a,b)=>Math.min(right(a),right(b))>Math.max(a.x,b.x)&&
      Math.min(bottom(a),bottom(b))>Math.max(a.y,b.y);
    const result=[];
    for(const word of words){
      const peers=plain.filter(t=>t.y>=4&&word.y-t.y>=Math.max(4,word.h*.14)&&word.y-t.y<=word.h*.95&&
        t.x>=word.x-3&&right(t)<=right(word)+3&&
        (t.kind==='text'&&t.w>word.w*.78&&Math.abs(bottom(t)-bottom(word))<=4||
         t.kind==='shape'&&t.w>=word.w*.16&&t.w<=word.w*.48&&t.h<=word.h&&t.w>=t.h*.58&&
         t.w<t.h*1.52&&bottom(t)>=word.y+word.h*.28&&bottom(t)<center(word)+2));
      if(peers.length!==1)continue;
      const box=union(word,peers[0]);
      if(box.x<4||box.h>66||box.w<box.h*1.35||!parts.some(o=>
        (o.kind==='shape'||o.kind==='button')&&!o.photo&&
        o.w>=12&&o.w<=60&&o.h>=12&&o.h<=60&&Math.abs(center(o)-center(box))<box.h*.33&&
        Math.max(o.x-right(box),box.x-right(o))>=15))continue;
      const frame=pad(box,2);
      if(parts.some(o=>o!==word&&(o.photo==='word'||o.kind==='button'||o.unit||o.surface)&&overlaps(o,frame)))continue;
      const crop=sample(pad(box,4));if(!crop)continue;
      const {w,h,data}=crop,counts=new Int16Array(h);
      let left=w,end=0,ink=0,quiet=true;
      // Ink above the OCR line must actually extend down to the word.
      // A small gap is possible, but a separate control, rule or a
      // superscript is insufficient evidence for a common layer.
      const cut=word.y-crop.y;
      for(let y=0;y<h&&quiet;y++)for(let x=0;x<w;x++){
        const j=(y*w+x)*4;
        const d=Math.max(Math.abs(data[j]-data[0]),Math.abs(data[j+1]-data[1]),Math.abs(data[j+2]-data[2]));
        if(data[j+3]!==255||d>1&&(x<3||x>=w-3||y<3||y>=h-3)){quiet=false;break}
        if(d<18)continue;
        counts[y]++;
        if(y<cut+3){left=Math.min(left,x);end=Math.max(end,x+1);ink++}
      }
      if(!quiet||ink<24||end-left<Math.max(10,word.w*.14)||end-left>word.w*.51)continue;
      const first=counts.findIndex(n=>n>=2);
      if(first<0||cut-first<4)continue;
      let space=0,run=0,body=0;
      for(let i=first;i<counts.length-3;i++){
        if(counts[i]){
          space=Math.max(space,run);run=0;
          if(i>cut&&counts[i]>word.w*.34)body++;
        }else run++;
      }
      if(space<=2&&body>=4)result.push({...frame,unit:'symbol',kind:'group',name:'Wordmark',rowLabel:box});
    }
    return result;
  }
  function marksByAction(targets,pool,read,sample){
    const result=[],buttons=targets.filter(o=>o.kind==='button'&&o.y<110&&o.h>=18&&o.h<=78);
    if(!buttons.length||buttons.length>6)return result;
    const marks=pool.filter(a=>a.photo==='subject'&&a.x<=92&&a.y<120&&
      Math.min(a.w,a.h)>=6&&Math.max(a.w,a.h)<=42);
    if(marks.length>=3&&marks.length<=8){
      const box=marks.reduce(union);
      if(box.w>=box.h*.48&&box.w<box.h*1.8&&box.h<84&&box.x>4&&box.y>4&&
         marks.every(a=>marks.some(t=>t!==a&&Math.max(a.x-right(t),t.x-right(a),a.y-bottom(t),t.y-bottom(a))<=1))&&
         buttons.some(b=>b.x>right(box)+12&&aligned(b,box)&&Math.abs(b.h-box.h)<=6&&b.w>b.h*2)&&
         !pool.some(a=>a.photo==='word'&&a.x<right(box)&&right(a)>box.x&&aligned(a,box))){
        const parts=strokes(sample(pad(box,4)),18);
        if(parts.length===1&&Math.abs(parts[0].w-box.w)<=3&&Math.abs(parts[0].h-box.h)<=3)
          result.push({...pad(parts[0],2),unit:'symbol',kind:'group',rowLabel:parts[0],name:'Emblem'});
      }
    }
    // A leading sign in a wordmark may be split from its lettering.
    // Require an independently measured wide caption between the sign
    // and a compact button. Never consume the button or its label.
    const words=pool.filter(a=>a.photo==='word'&&a.x<=270&&a.y<110);
    for(const a of words){
      if(a.x>64||a.h<12||a.h>42||a.w<a.h*.66||a.w>a.h*2||!/^([•◆★☆✦◯→])$/u.test(read(a)))continue;
      const b=words.find(o=>o.x>a.x&&o.x-right(a)>=-2&&o.x-right(a)<a.h*.65&&aligned(a,o)&&
        o.w>o.h*2.65&&o.w<o.h*12&&o.line===a.line&&/^[\p{L}\p{M}]{3,}$/u.test(read(o)));
      if(!b)continue;
      const button=buttons.find(o=>aligned(b,o)&&o.x>=right(b)-3&&o.x<right(b)+b.h*1.7&&
        Math.abs(o.h-b.h)<b.h*.5&&o.w<o.h*5);
      if(!button)continue;
      const x=Math.max(0,Math.floor(a.x-a.h*.75)),y=Math.max(0,Math.min(a.y,b.y)-6);
      const pieces=strokes(sample({x,y,w:button.x-x-1,h:Math.max(bottom(a),bottom(b))+6-y}),20);
      const sign=pieces[0];
      if(!sign||pieces.length<2||pieces.length>28||Math.abs(sign.h-a.h)>a.h*.34||
         Math.abs(right(sign)-right(a))>a.h*.5||pieces[1].x-right(sign)<4)continue;
      const text=pieces.slice(1).reduce(union);
      if(!aligned(text,sign)||Math.abs(text.x-b.x)>a.h*.4||Math.abs(right(text)-right(b))>b.h||
         text.w<text.h*2.4||button.x-right(text)<4)continue;
      const box=union(text,sign);
      result.push({...pad(box,2),kind:'group',unit:'navigation',name:'Mark and lettering',rowLabel:box});
    }
    return result;
  }
  // Measure a three-bar or three-dot menu independently of OCR.
  // Each run must have its own blank separation and matching bounds.
  function menuTriplet(sample,a){
    const crop=sample(pad(a,2));
    if(!crop||a.h<10||a.h>52||a.w>36||a.w<4)return false;
    const {w,h,data:d}=crop,runs=[];
    for(let v=1;v<h-1;v++){
      let l=w,r=0;
      for(let u=1;u<w-1;u++){
        const i=4*(v*w+u),p=4*v*w;
        if(d[i+3]!==255||d[p+3]!==255)return false;
        if(Math.max(Math.abs(d[i]-d[p]),Math.abs(d[i+1]-d[p+1]),Math.abs(d[i+2]-d[p+2]))<36)continue;
        l=Math.min(l,u);r=u+1;
      }
      if(r<=l)continue;
      let run=runs.at(-1);
      if(!run||bottom(run)!==v)runs.push(run={x:l,y:v,w:r-l,h:1});
      else{const end=Math.max(right(run),r);run.x=Math.min(run.x,l);run.w=end-run.x;run.h++}
    }
    if(runs.length!==3||Math.abs(runs[0].y+runs[2].y-2*runs[1].y)>1)return false;
    return runs.every(t=>Math.abs(t.w-a.w)<=2&&Math.abs(t.h-runs[0].h)<=1&&
      (t.w>=13&&t.w>=3*t.h||t.w>=4&&t.w<=11&&Math.abs(t.h-t.w)<=2));
  }
  // A centered emblem can span the header and the photograph below it.
  // OCR sees disconnected pieces of its lettering. Require a broad, joined
  // band through both words and a cap above them, with clear side margins.
  // Below a seam the lower edge is uncertain, so always preview the move.
  function headerEmblem(parts,sample,width,height){
    const words=parts.filter(o=>o.photo==='word'&&o.y>4&&o.y<70&&o.h>=7&&o.h<=30&&
      o.w>o.h*1.6&&Math.abs(o.x+o.w/2-width/2)<Math.min(100,width*.27));
    if(words.length!==2||!aligned(...words))return;
    const box=union(...words),mid=Math.round(width/2),radius=Math.ceil(box.w*.85);
    if(box.w<55||box.w>220||box.w>width*.53||Math.abs(box.x+box.w/2-mid)>box.h||
       box.w-words[0].w-words[1].w<3||box.y<box.h||height<128)return;
    const crop=sample({x:mid-radius,y:0,w:radius*2,h:Math.min(116,bottom(box)+box.h*4)});
    if(!crop)return;
    const {w,h,data}=crop;
    let top=h,left=w,end=0,joined=0,seam;
    for(let y=0;y<h;y++){
      let l=w,r=0,n=0;
      for(let x=0;x<w;x++){
        const i=4*(y*w+x);
        if(data[i+3]!==255)return;
        if(Math.max(Math.abs(data[i]-data[0]),Math.abs(data[i+1]-data[1]),Math.abs(data[i+2]-data[2]))<=9)continue;
        l=Math.min(x,l);r=x+1;n++;
      }
      if(!n){if(y>=box.y)return;continue}
      if(l<3||r>w-3){
        if(l||r!==w||n<w*.85||y<bottom(box)+3)return;
        seam=y;break;
      }
      top=Math.min(y,top);left=Math.min(l,left);end=Math.max(r,end);
      if(y>=box.y&&y<bottom(box)&&n>=box.w&&r-l>box.w*1.12)joined++;
    }
    if(!seam||top<2||box.y-top<box.h*.65||joined<box.h*.45||
       Math.abs(left+end-w)>5||seam-top<box.h*2||seam-top>box.h*6)return;
    const b=Math.ceil(Math.max(seam+2,2*center(box)-top+box.h*.5));
    if(b-seam>box.h*1.8||b>=h||end-left<(b-top)*1.5)return;
    const rowLabel={x:crop.x+left,y:top,w:end-left,h:b-top};
    if(parts.some(o=>(o.kind==='button'||o.unit||o.surface)&&o.x<right(rowLabel)&&
       right(o)>rowLabel.x&&o.y<b&&bottom(o)>top))return;
    return {...pad(rowLabel,1),kind:'group',unit:'symbol',name:'Emblem',rowLabel,roughStrip:true};
  }
  // A sparse mobile header can contain just two silhouettes on
  // opposite edges, or a centered wordmark flanked by small icons.
  function sparseRow(pool,read,sample,width,height){
    if(width<230||width>790||height<120||pool.length>520)return [];
    const text=pool.filter(a=>a.photo==='word'&&a.y>=3&&a.y<90&&a.w>=40&&a.h<=36);
    const bands=new Set(text.slice(0,8).map(a=>Math.round(center(a))));
    // A fully pictorial row has no baseline to start from.
    if(!text.length)bands.add(Math.min(40,Math.round(width*.1)));
    const unit=(a,name)=>({...pad(a,2),unit:'symbol',kind:'group',rowLabel:a,name,menu:name==='Menu'});
    let budget=115000;
    for(const cy of bands){
      for(const radius of [17,29]){
        const y=Math.max(0,cy-radius),h=cy+radius-y;
        budget-=width*h;
        if(budget<0)return [];
        const crop=sample({x:0,y,w:width,h});if(!crop)continue;
        const parts=strokes(crop,22);
        if(parts.length<2||parts.length>24)continue;
        const a=parts[0],z=parts.at(-1),margin=width-right(z);
        if(a.x<4||a.x>width*.15||Math.abs(a.x-margin)>Math.max(5,width*.024)||
          Math.abs(center(a)-center(z))>6||Math.abs(center(z)-cy)>9||
          pool.some(o=>o.kind==='button'&&aligned(o,z)))continue;
        if(parts.length===2&&z.w<=12&&z.h>=z.w*2.6&&Math.abs(a.h-z.h)<=4&&
           a.w>a.h*.55&&a.w<a.h*1.65&&a.w<=62&&menuTriplet(sample,z))
          return [unit(a,'Symbol'),unit(z,'Menu')];
        if(parts.length<3)continue;
        const leading=parts.slice(0,-1).reduce(union),lastGap=z.x-right(leading);
        if(lastGap>width*.46&&leading.w<=width*.34&&leading.h>=8&&leading.w>leading.h*2.8&&
           text.some(t=>aligned(leading,t)&&Math.abs(t.x-leading.x)<=5&&Math.abs(right(t)-right(leading))<=6&&
             /\p{L}/u.test(read(t)))&&menuTriplet(sample,z))return [unit(leading,'Wordmark'),unit(z,'Menu')];
        const mid=parts.slice(1,-1).reduce(union);
        if(mid.x-right(a)>width*.15&&z.x-right(mid)>width*.15&&Math.abs(mid.x+mid.w/2-width/2)<=5&&
          Math.abs(center(mid)-cy)<=6&&mid.w>mid.h*2.8&&mid.h>=10&&z.w<=32&&z.h<=32&&
          text.some(o=>o.line&&Math.abs(o.line.x-mid.x)<=6&&Math.abs(right(o.line)-right(mid))<=7)&&
          menuTriplet(sample,a))return [unit(a,'Menu'),unit(mid,'Wordmark'),unit(z,'Symbol')];
      }
    }
    return [];
  }
  // A repeated strip of small pictograms and captions. The icons
  // are independent of the OCR runs, which can merge with adjacent type.
  function actions(r,targets,sample,width,height){
    const words=targets.filter(a=>a.photo==='word'&&a.h>=7&&a.h<=30&&a.w<=300);
    if(words.length<3||words.length>26||targets.some(o=>o.kind==='button'||o.unit==='card'))return [];
    const box=words.reduce(union),line=Math.max(...words.map(a=>a.h));
    if(box.h>line*1.45||!words.every(a=>aligned(a,box)))return [];
    const x=Math.max(0,Math.floor(r.x-2*line)),y=Math.max(0,Math.floor(center(box)-line));
    const w=Math.min(width,Math.ceil(right(r)+2*line))-x,h=Math.min(height,Math.ceil(center(box)+line))-y;
    if(y<0||w<110||h<16||w*h>48000)return [];
    const spans=strokes(sample({x,y,w,h}),32);
    if(spans.length<5||spans.length>80)return [];
    const clusters=[];
    for(const s of spans){
      const row=clusters.at(-1);
      if(!row||s.x-right(row.at(-1))>=line*1.08)clusters.push([s]);
      else row.push(s);
    }
    if(clusters.length<3||clusters.length>10)return [];
    const unit=(a,name)=>({...pad(a,2),kind:'group',unit:'navigation',rowLabel:a,name,actionCluster:true});
    const recognized=[],single=[];
    for(const pieces of clusters){
      const [a,...rest]=pieces;
      if(a.h<line*.68||a.h>line*1.55||a.w<a.h*.54||a.w>a.h*1.48||
         Math.abs(center(a)-center(box))>line*.38||a.count<a.h*a.w*.12)continue;
      if(!rest.length){single.push(a);continue}
      const caption=rest.reduce(union),gap=caption.x-right(a);
      if(gap<Math.max(4,line*.25)||gap>line||caption.h>a.h*1.03||caption.w<a.h*1.7||caption.w>a.h*15||
         Math.abs(center(a)-center(caption))>line*.38||!words.some(o=>o.x<right(caption)&&right(o)>caption.x))continue;
      recognized.push(unit(union(a,caption),'Icon and label'));
    }
    if(recognized.length<2||recognized.length+single.length<3)return [];
    if(single.length===1&&recognized.length===2&&single[0]===spans[0]&&
       recognized.every(o=>Math.abs(single[0].h-o.rowLabel.h)<=4))
      recognized.push({...unit(single[0],'Icon'),unit:'symbol'});
    return recognized;
  }
  // Two equally sized image tiles can each have a short centered
  // caption. A drag that includes both captions can address the tiles.
  function captioned(targets,sample,pool=targets){
    // Vision can supply one of the graphics while the other comes
    // from the shape scan. Both still have to pass the gutter test.
    const figures=targets.filter(a=>(!a.photo||a.photo==='subject')&&!a.unit&&
      !a.manual&&!a.correction&&!a.clipped&&!a.background&&!a.surface&&['image','shape'].includes(a.kind)&&
      a.w>=50&&a.w<=220&&a.h>=48&&Math.abs(a.w-a.h)<=5);
    if(figures.length<2||figures.length>8)return [];
    const pairs=[];
    for(const a of figures){
      const captions=pool.filter(t=>t.kind==='text'&&!t.photo&&!t.unit&&!t.manual&&!t.correction&&t.w>=12&&t.w<=a.w*.85&&
        t.h<=a.h*.36&&t.h>=8&&t.y-bottom(a)>=4&&t.y-bottom(a)<=t.h*1.5&&
        Math.abs(t.x+t.w/2-a.x-a.w/2)<=Math.max(3,t.h*.3));
      // A second nearby text row makes attachment ambiguous. Keep
      // the user's separate picks instead of preferring detector order.
      if(captions.length!==1)continue;
      const [caption]=captions;
      const box=union(a,caption);
      const crop=sample(pad(box,3));
      if(!crop)continue;
      const parts=strokes(crop,20);
      if(!parts.length||parts.length>3)continue;
      const shape=parts.reduce(union);
      if(Math.abs(shape.w-box.w)>3||Math.abs(shape.h-box.h)>4)continue;
      // Blank gutters on all sides prevent incorporating a neighboring
      // paragraph or cutting through a textured background.
      const {w,h,data}=crop;
      let quiet=true;
      for(let i=0;i<w*h&&quiet;i++){
        const u=i%w,v=Math.floor(i/w);
        if(v>0&&v<h-1&&u>0&&u<w-1)continue;
        for(let k=0;k<4;k++)if(Math.abs(data[i*4+k]-data[k])>2)quiet=false;
      }
      if(quiet)pairs.push({a,box,caption});
    }
    return pairs.filter(({a,box})=>pairs.some(p=>p.a!==a&&Math.abs(a.w-p.a.w)<=3&&
      Math.abs(a.y-p.a.y)<=3&&Math.abs(bottom(box)-bottom(p.box))<=3&&
      Math.max(a.x-right(p.a),p.a.x-right(a))>=7&&Math.abs(a.x-p.a.x)<a.w*1.75))
      .map(({a,box,caption})=>{
        // A caption below the selection can confirm its graphic, but
        // the graphic must move on its own if the label was excluded.
        const labeled=targets.includes(caption),part=labeled?box:a;
        return {...pad(part,2),unit:'navigation',kind:'group',captioned:true,rowLabel:part,
          name:labeled?'Graphic and caption':'Graphic'};
      });
  }
  // A rasterized dot or curve can leave one faint row just outside a
  // component box. Recover only connected edge coverage on flat stock.
  function inkEdge(a,crop){
    if(!crop)return;
    const {w,h,data:d}=crop;
    if(w!==a.w+4||h!==a.h+4||d.length!==4*w*h||w<9||h<9)return;
    const diff=(x,y)=>{
      const j=4*(y*w+x);
      return d[j+3]!==255?256:Math.max(Math.abs(d[j]-d[0]),Math.abs(d[j+1]-d[1]),Math.abs(d[j+2]-d[2]));
    };
    let l=0,t=0,r=0,b=0,count=0;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const edge=Math.min(u,v,w-u-1,h-v-1);
      if(edge>=2)continue;
      const delta=diff(u,v);
      if(delta<=3)continue;
      if(!edge||delta>48||++count>Math.min(24,(w+h)*.18))return;
      const x=Math.min(w-3,Math.max(2,u)),y=Math.min(h-3,Math.max(2,v));
      if(diff(x,y)<Math.max(56,delta*1.8))return;
      if(u===1)l=1;if(v===1)t=1;if(u===w-2)r=1;if(v===h-2)b=1;
    }
    if(count)return {...a,x:a.x-l,y:a.y-t,w:a.w+l+r,h:a.h+t+b};
  }
  // Ignore excess OCR side bearings only on an unbroken flat ground.
  // Keep the original rectangle and word identity for text editing.
  function visibleWord({x,y,w,h,data}){
    if(w<8||h<6||data.length!==4*w*h)return;
    let l=w,r=-1,t=h,b=-1,n=0;
    for(let v=0,i=0;v<h;v++)for(let u=0;u<w;u++,i+=4){
      if(data[i+3]!==255)return;
      const d=Math.max(Math.abs(data[i]-data[0]),Math.abs(data[i+1]-data[1]),Math.abs(data[i+2]-data[2]));
      if(d<6)continue;
      if(!u||!v||u===w-1||v===h-1)return;
      if(d<24)continue;
      n++;l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
    }
    if(n<w*h*.045||r-l+1<w*.42||b-t+1<h*.45||r-l+1>w*.91)return;
    return {x:x+l,y:y+t,w:r-l+1,h:b-t+1};
  }
  // Group can see only parts of multicolor artwork when subject detection
  // follows one color at a time. Look for whole marks bounded by the paper.
  // A narrow, aligned row gives much stronger evidence than a lone patch.
  function artworkStrip(r,parts,sample){
    if(parts.length<2||parts.length>12||r.w<46||r.w>460||r.h<19||r.h>90||r.w<r.h*1.7||
       parts.some(a=>a.id||a.unit||a.surface&&!(a.surface.shape==='circle'&&a.kind==='shape')||
        a.manual||a.background||a.kind==='button'||a.labelIds))return;
    const text=a=>a.kind==='text'||a.photo==='word';
    const marks=parts.filter(a=>!text(a));
    if(!marks.length||marks.some(a=>a.h<10||a.h>68||a.w<8||a.w>74||a.w>2*a.h))return;
    // The view transform introduces small fractional errors at both
    // ends of a drag. Sample the nearest board boundary on each side.
    const x=Math.round(r.x),y=Math.round(r.y),w=Math.round(right(r))-x,h=Math.round(bottom(r))-y;
    const q=sample({x,y,w,h});if(!q||q.data.length!==w*h*4)return;
    const d=q.data,delta=i=>Math.max(Math.abs(d[i]-d[0]),Math.abs(d[i+1]-d[1]),Math.abs(d[i+2]-d[2]));
    let rough=0,busy=0,ring=0;
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      if(u>=2&&u<w-2&&v>=2&&v<h-2)continue;
      const i=4*(v*w+u);
      if(d[i+3]!==255)return;
      if(delta(i)>1)busy++;
      if(u&&Math.max(Math.abs(d[i]-d[i-4]),Math.abs(d[i+1]-d[i-3]),Math.abs(d[i+2]-d[i-2]))>16)rough++;
      ring++;
    }
    if(busy){
      // Multiple clipped subjects on a high-frequency ground require
      // the existing preview instead of silent rectangular hole filling.
      // A thin stationary line entering and leaving at the same
      // column can pass behind the artwork. Never silently lift it.
      const column=u=>[0,1,h-2,h-1].every(v=>delta(4*(v*w+u))>24);
      if(busy<ring*.35)for(let u=2;u<w-2;u++){
        if(column(u)&&marks.some(a=>x+u>=a.x&&x+u<right(a))&&
           [0,1,2].every(k=>Math.abs(d[u*4+k]-d[((h-1)*w+u)*4+k])<4)){
          return parts.map(a=>!text(a)?{...a,roughStrip:a}:a);
        }
      }
      if(rough>ring*.32&&marks.length>=2&&parts.length===marks.length&&
         marks.every(a=>a.photo==='subject'&&aligned(a,marks[0])&&a.h>h*.4&&a.w>h*.26))
        return parts.map(a=>({...a,roughStrip:a}));
      return;
    }
    const columns=[];
    let last;
    for(let u=0;u<w;u++){
      let t=h,b=0,count=0;
      for(let v=0;v<h;v++){
        const i=4*(v*w+u);
        if(d[i+3]!==255)return;
        if(delta(i)<=1)continue;
        t=Math.min(t,v);b=v+1;count++;
      }
      if(!count)continue;
      const a={x:x+u,y:y+t,w:1,h:b-t,count};
      if(last&&a.x-right(last)<=2){
        Object.assign(last,union(last,a),{count:last.count+count});
      }else{
        last=a;columns.push(a);if(columns.length>9)return;
      }
    }
    if(columns.length<2)return;
    const emblem=a=>{
      if(a.w<14||a.h<14||a.w>64||a.h>64||a.w<a.h*.52||a.w>a.h*1.85||a.count<a.w*a.h*.32)return false;
      // At least two independently repeated chromatic interiors. Thin
      // outlines or a monochrome letter may remain single-part controls.
      const inks=new Map();
      for(let v=a.y-y;v<bottom(a)-y;v++)for(let u=a.x-x;u<right(a)-x;u++){
        const i=(v*w+u)*4;
        if(delta(i)<36||Math.max(d[i],d[i+1],d[i+2])-Math.min(d[i],d[i+1],d[i+2])<25)continue;
        const c=d[i]<<16|d[i+1]<<8|d[i+2];inks.set(c,(inks.get(c)||0)+1);
      }
      const solid=Array.from(inks).filter(([,n])=>n>=Math.max(4,a.count*.04));
      return solid.some(([v])=>solid.some(([u])=>[0,8,16].some(k=>Math.abs(((u>>k)&255)-((v>>k)&255))>=34)));
    };
    const centerInside=(a,b)=>a.x+a.w/2>=b.x&&a.x+a.w/2<right(b)&&center(a)>=b.y&&center(a)<bottom(b);
    const lead=columns[0],words=parts.filter(text);
    const asSymbol=(a,margin=2)=>({...pad(a,margin),kind:'group',name:'Symbol',unit:'symbol',rowLabel:a,fullSymbol:true});
    if(!emblem(lead)||lead.h<h*.45||!marks.some(a=>centerInside(a,lead)))return;
    if(words.length===1&&marks.every(a=>centerInside(a,lead))){
      const label=columns.slice(1).reduce(union),word=words[0];
      if(label.w<14||label.w>220||label.h<6||label.h>lead.h*1.15||
         Math.abs(center(label)-center(lead))>lead.h*.25||
         Math.abs(word.x-label.x)>3||Math.abs(right(word)-right(label))>3||
         Math.abs(word.y-label.y)>3||Math.abs(bottom(word)-bottom(label))>3||
         label.x-right(lead)<3||label.x-right(lead)>lead.h*1.5)return;
      // Leave two clear sample columns beyond each crop. A human-readable
      // spacing of four points can contain a half-point antialiased edge.
      const margin=label.x-right(lead)<5?1:2;
      return [asSymbol(lead,margin),{...pad(label,margin),unit:'navigation',kind:'group',name:'Label',rowLabel:label}];
    }
    if(words.length||marks.length<2||!columns.every((a,i)=>emblem(a)&&
       Math.abs(center(a)-center(lead))<=lead.h*.16&&Math.abs(a.h-lead.h)<=lead.h*.16&&
       (!i||a.x-right(columns[i-1])>=5&&a.x-right(columns[i-1])<=lead.h*1.55))||
       !marks.every(a=>columns.some(o=>centerInside(a,o))))return;
    return columns.map(a=>asSymbol(a));
  }
  // Trim a padded text crop strictly above (or below) a continuous 1-2 px
  // horizontal hairline divider that runs past both outer margins of the word.
  // Word-width underlines stop inside the padding and stay intact.
  function trimHairline(d,w,h,s,pad,wordTop,wordBot){
    if(w<8||h<8||![1,2].includes(s)||d.length!==4*w*h)return;
    const mid1=Math.floor(h*.35),mid2=Math.floor(h*.55);
    const probes=[[0,mid1],[w-1,mid1],[0,mid2],[w-1,mid2]];
    const bg0=4*(mid1*w);
    if(d[bg0+3]!==255)return;
    const bg=[d[bg0],d[bg0+1],d[bg0+2]];
    const diffAt=(u,v)=>{
      const i=4*(v*w+u);
      return Math.max(Math.abs(d[i]-bg[0]),Math.abs(d[i+1]-bg[1]),Math.abs(d[i+2]-bg[2]));
    };
    for(const [u,v] of probes)if(d[4*(v*w+u)+3]!==255||diffAt(u,v)>4)return;
    const isRuleRow=v=>{
      const l0=diffAt(0,v),l1=diffAt(1,v),r0=diffAt(w-1,v),r1=diffAt(w-2,v);
      const edgeMax=Math.max(l0,l1,r0,r1);
      if(Math.max(l0,l1)<1||Math.max(r0,r1)<1)return false;
      const refIdx=4*(v*w+(l0>=l1?0:1));
      const rr=d[refIdx],rg=d[refIdx+1],rb=d[refIdx+2];
      const thresh=edgeMax>=4?4:1;
      let hit=0,match=0;
      for(let u=0;u<w;u++){
        const i=4*(v*w+u);
        if(d[i+3]!==255)return false;
        const delta=Math.max(Math.abs(d[i]-bg[0]),Math.abs(d[i+1]-bg[1]),Math.abs(d[i+2]-bg[2]));
        if(delta<thresh)continue;
        hit++;
        if(Math.max(Math.abs(d[i]-rr),Math.abs(d[i+1]-rg),Math.abs(d[i+2]-rb))<=16)match++;
      }
      const need=thresh>=4?w*.92:w*.98;
      return hit>=need&&match>=hit*.85;
    };
    const marginPaper=v=>v>=0&&v<h&&diffAt(0,v)<=4&&diffAt(w-1,v)<=4;
    let cutTop=0,cutBot=h;
    const botStart=Math.max(2*s,Math.min(h-1,Math.floor(wordTop+(wordBot-wordTop)*.58)));
    for(let v=botStart;v<h;v++){
      if(!isRuleRow(v))continue;
      if(v<1||!marginPaper(v-1))continue;
      let end=v;
      while(end+1<h&&isRuleRow(end+1))end++;
      const thick=end-v+1;
      if(thick<=Math.max(3,3*s)&&(end===h-1||marginPaper(end+1))){
        cutBot=Math.floor(v/s)*s;
        break;
      }
      v=end;
    }
    const topEnd=Math.min(cutBot-1,Math.max(pad*s+s,Math.floor(wordTop+(wordBot-wordTop)*.25)));
    for(let v=0;v<=topEnd;v++){
      if(!isRuleRow(v))continue;
      let end=v;
      while(end+1<=topEnd&&isRuleRow(end+1))end++;
      const thick=end-v+1;
      if(thick<=Math.max(3,3*s)&&(v===0||marginPaper(v-1))&&marginPaper(end+1)){
        cutTop=Math.ceil((end+1)/s)*s;
        break;
      }
      v=end;
    }
    if(cutTop===0&&cutBot===h)return;
    const minH=Math.max(6*s,Math.round((wordBot-wordTop)*.55));
    if(cutBot-cutTop<minH)return;
    return {top:cutTop/s,height:(cutBot-cutTop)/s,topPx:cutTop,hPx:cutBot-cutTop};
  }
  return Object.freeze({headerEmblem,artworkStrip,navigation,chevron,symbols,captionIcons,pairedActions,pairedMarks,stops,barParts,actionLabels,linkInk,dropdowns,focusFrame,sparseRow,raisedMarks,marksByAction,actions,captioned,iconHeader,pairedEdges,balancedHeader,visibleWord,inkEdge,phrases,rowLabels,controls,menuBars,clippedControls,headerParts,masthead,glassIcons,trimHairline});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteRows;
