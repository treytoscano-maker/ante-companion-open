'use strict';
// Local control evidence lives outside the document. Read a bounded window of
// the immutable board at 1:1 even when the overview or display is scaled down.
const SmallControls=(()=>{
  function tile(p,width,height){
    const w=Math.min(208,width),h=Math.min(112,height);
    return {x:Math.max(0,Math.min(width-w,Math.round(p.x/32)*32-(w>>1))),
      y:Math.max(0,Math.min(height-h,Math.round(p.y/24)*24-(h>>1))),w,h};
  }
  const right=a=>a.x+a.w,bottom=a=>a.y+a.h,mx=a=>a.x+a.w*.5,my=a=>a.y+a.h*.5;
  const has=(a,p)=>p.x>=a.x&&p.y>=a.y&&p.x<right(a)&&p.y<bottom(a);
  const rect=(x,y,w,h)=>({x,y,w,h});
  const pad=(a,n)=>rect(a.x-n,a.y-n,a.w+n*2,a.h+n*2);
  const join=(a,b)=>{
    const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
    return rect(x,y,Math.max(right(a),right(b))-x,Math.max(bottom(a),bottom(b))-y);
  };
  const dist=(a,b)=>Math.max(a.x-right(b),b.x-right(a),a.y-bottom(b),b.y-bottom(a));
  function strip(crop,left,top,w,h){
    const data=new Uint8ClampedArray(w*h*4);
    for(let v=0;v<h;v++){
      const i=4*((v+top)*crop.w+left);
      data.set(crop.data.subarray(i,i+4*w),v*w*4);
    }
    return {x:crop.x+left,y:crop.y+top,w,h,data};
  }
  // Look for compact silhouettes even on colored backgrounds. Measure color
  // changes in all three channels so that equal-luminance strokes survive.
  function contours({w,h,data}){
    const n=w*h,edges=new Uint8Array(n),ids=new Uint8Array(n),stack=new Int32Array(n);
    const diff=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
    let count=0;
    for(let i=0;i<n;i++){
      const j=4*i;
      if(data[j+3]!==255)return;
      if(i>=w&&i%w){
        const a=diff(j,j-4),b=diff(j,j-w*4);
        if(a>edges[i-1])edges[i-1]=a;
        if(b>edges[i-w])edges[i-w]=b;
        edges[i]=Math.max(a,b);
        if(edges[i]>=24)count++;
      }
    }
    const steps=[-w-1,-w,-w+1,-1,1,w-1,w,w+1];
    function parts(threshold){
      const list=[];
      ids.fill(0);
      for(let i=0;i<n;i++){
        if(ids[i]||edges[i]<threshold)continue;
        let x=w,y=h,r=0,b=0,head=0,tail=1,peak=0;
        stack[0]=i;ids[i]=1;
        while(head<tail){
          const k=stack[head++],u=k%w,v=(k/w)|0;
          x=Math.min(u,x);r=Math.max(r,u);y=Math.min(v,y);b=Math.max(b,v);peak=Math.max(peak,edges[k]);
          if(!u||u===w-1||!v||v===h-1)continue;
          for(const step of steps){
            const q=k+step;
            if(edges[q]>=threshold&&!ids[q]){ids[q]=1;stack[tail++]=q}
          }
        }
        if(x<1||y<1||r>=w-1||b>=h-1||r-x<2||b-y<2||tail<7||r-x>80||b-y>73)continue;
        list.push({...rect(x+1,y+1,r-x-1,b-y-1),peak,count:tail});
        if(list.length>140)return [];
      }
      return list;
    }
    function clear(a,gap,threshold){
      if(a.x<=gap||a.y<=gap||right(a)>=w-gap||bottom(a)>=h-gap)return false;
      for(let y=a.y-gap;y<bottom(a)+gap;y++)for(let x=a.x-gap;x<right(a)+gap;x++){
        if(y>=a.y-1&&y<=bottom(a)&&x>=a.x-1&&x<=right(a))continue;
        if(edges[y*w+x]>=threshold)return false;
      }
      return true;
    }
    return {diff,edges,count,parts,clear};
  }

  // Validate the track separately from its thumb. On a dimmed preference
  // sheet the whole track can be just a few color steps away from the sheet.
  function switchBox(crop,edge,a){
    if(a.w<9||a.w>32||Math.abs(a.w-a.h)>1||a.peak<36)return;
    const {data,w,h}=crop,{diff}=edge;
    const center=Math.floor(my(a)),at=(u,v)=>4*(v*w+u);
    // Infer which end the thumb occupies from the measured run on each side.
    for(const sign of [-1,1]){
      const start=sign===1?right(a):a.x-1;
      const ref=at(start+sign*3,center);
      if(start+sign*4<0||start+sign*4>=w)continue;
      let u=start+sign*3;
      while(u>0&&u<w-1&&Math.abs(u-start)<a.w*3&&diff(ref,at(u,center))<=2)u+=sign;
      if(Math.abs(u-start)<a.w*.75||u<2||u>=w-2)continue;
      const outer=at(u+sign,center),contrast=diff(ref,outer);
      if(contrast<5||diff(ref,at(Math.floor(mx(a)),center))<32)continue;
      const limit=Math.min(6,Math.ceil(contrast*.2));
      const pos=start+sign*Math.floor(Math.abs(u-start)*.36);
      let top=center,bt=center;
      while(top>0&&diff(at(pos,top-1),ref)<=limit)top--;
      while(bt<h-1&&diff(at(pos,bt+1),ref)<=limit)bt++;
      const hh=bt-top+1;
      if(hh<a.h+2||hh>a.h*1.8||Math.abs(my(a)-top-hh*.5)>1||top<2||bt>=h-2)continue;
      const left=sign===1?Math.round(mx(a)-hh*.5):u+1;
      const end=sign===1?u:Math.round(mx(a)+hh*.5);
      const span=end-left;
      if(span<hh*1.52||span>hh*2.65||left<2||end>w-2)continue;
      // Check the two arcs, quiet face and surrounding ring. A selected radio
      // circle, progress bar or unrelated nearby letter cannot supply a track.
      let good=0,inner=0,area=0;
      const radius=hh*.5;
      for(let y=top-2;y<=bt+2;y++)for(let x=left-2;x<end+2;x++){
        const dx=Math.max(0,left+radius-x-.5,x+.5-end+radius);
        const r=dx*dx+(y+.5-top-radius)**2;
        if(r>=(radius+1)**2){
          area++;good+=+(diff(at(x,y),outer)<=limit);
        }else if(r<=(radius-1)**2&&Math.hypot(x+.5-mx(a),y+.5-my(a))>a.h*.5+.8){
          area++;inner++;good+=+(diff(at(x,y),ref)<=limit);
        }
      }
      if(inner>hh*hh*.35&&good>=area*.94)return rect(left,top,span,hh);
    }
  }
  // High-contrast tracks and thumbs can collapse into one contour.
  // Verify both end caps, the two interior colors and the thumb outline.
  function wholeSwitch(crop,edge,a){
    if(a.h<15||a.h>36||a.w<a.h*1.48||a.w>a.h*2.5||a.peak<54)return false;
    const {w}=crop,{diff}=edge,r=a.h/2,ref=(x,y)=>4*(Math.floor(y)*w+Math.floor(x));
    const l=a.x+r,t=my(a),z=right(a)-r;
    for(const [u,v] of [[l,z],[z,l]]){
      const thumb=ref(u,t),track=ref(v,t);
      if(diff(thumb,track)<48)continue;
      const radius=r*.73;
      let hits=0,total=0;
      for(let y=a.y;y<bottom(a);y++)for(let x=a.x;x<right(a);x++){
        const inner=Math.hypot(x+.5-u,y+.5-t);
        const outer=Math.hypot(Math.max(0,l-x-.5,x+.5-z),y+.5-t);
        if(Math.abs(outer-r)<1.05||Math.abs(inner-radius)<1.25)continue;
        const p=ref(x,y);
        hits+=+(outer>r?diff(p,track)>27:diff(p,inner<radius?thumb:track)<=14);
        total++;
      }
      if(hits>total*.959)return true;
    }
    return false;
  }
  // Very tight menus and vertical ellipses can form one edge component.
  // Count actual ink runs against both quiet margins of that component.
  function repeats(crop,edge,a){
    const vertical=a.w<=7&&a.h>=10&&a.h<=28&&a.h>=a.w*2.8;
    if(!vertical&&(a.w<12||a.w>38||a.h>28||a.h<8||a.w<a.h*.8))return;
    const {w}=crop,{diff}=edge;
    if(!edge.clear(a,3,23))return;
    const short=vertical?a.w:a.h;
    const ref=4*((a.y-2)*w+a.x-2);
    const runs=[];
    for(let i=0;i<a.h;i++){
      let ink=0;
      for(let x=a.x;x<right(a);x++)ink+=+(diff(4*((a.y+i)*w+x),ref)>Math.max(24,a.peak*.38));
      if(ink<a.w*.19)continue;
      if(ink<a.w*(vertical ? .38 : .76))return;
      const last=runs.at(-1);
      if(last&&last.end===i)last.end++;
      else runs.push({start:i,end:i+1});
    }
    if(runs.length!==3&&(vertical||runs.length!==4))return;
    const step=runs[1].start-runs[0].start;
    if(step<3||runs.some((v,i)=>Math.abs(v.start-runs[0].start-i*step)>1.5||
      v.end-v.start>Math.min(step*.8,vertical?short+1:4)))return;
    return vertical?'dots':'menu';
  }
  // Validate both crossing diagonals and a quiet margin. Only a cross
  // near an end of a wide bar may override a larger recognized panel.
  function cross(crop,edge,a){
    if(a.w<8||a.w>22||Math.abs(a.w-a.h)>1||a.peak<42||!edge.clear(a,4,21))return false;
    const {w}=crop,ref=4*((a.y-2)*w+a.x-2);
    let good=0,bad=0;
    for(let j=0;j<a.h;j++){
      let left=false,right=false;
      for(let k=0;k<a.w;k++){
        if(edge.diff(4*((a.y+j)*w+a.x+k),ref)<Math.max(28,a.peak*.36))continue;
        const u=Math.abs(j-k),v=Math.abs(a.w-1-k-j);
        if(u<=1)left=true;
        if(v<=1)right=true;
        if(Math.min(u,v)>2)bad++;
      }
      if(left&&right)good++;
    }
    return good>=a.h*.78&&bad<3;
  }
  function overflow(crop,edge,a){
    if(a.w<9||a.w>28||a.h<2||a.h>6||a.w<a.h*3||!edge.clear(a,5,26))return false;
    const ref=4*((a.y-2)*crop.w+a.x-2),y=Math.floor(my(a));
    let last=-2;
    const starts=[];
    for(let x=a.x;x<right(a);x++){
      if(edge.diff(4*(y*crop.w+x),ref)<Math.max(28,a.peak*.35))continue;
      if(x>last+1)starts.push(x);
      last=x;
    }
    return starts.length===3&&Math.abs(starts[1]*2-starts[0]-starts[2])<=1;
  }
  // Horizontal menus, overflow dots and repeated carousel controls. Only
  // infer missing space between strokes when their alignment and rhythm agree.
  function patterns(pieces,edge,emit,header){
    const strokes=pieces.filter(a=>a.w>=7&&a.w<=48&&a.h<=4&&a.peak>=38);
    for(const a of strokes){
      const run=strokes.filter(b=>Math.abs(b.y-a.y)<=32&&b.w>=a.w*.4&&b.w<=a.w+2&&
        (Math.abs(a.x-b.x)<=2||Math.abs(right(a)-right(b))<=2)).sort((l,r)=>l.y-r.y);
      if(run.length<2||run.length>4||run[0]!==a||a.w<12)continue;
      const step=my(run[1])-my(a);
      if(step<4||step>13||run.some((o,i)=>Math.abs(my(o)-my(a)-i*step)>1.5||o.h>step*.57)||
        run.length===2&&(!header||step<6||Math.abs(a.w-run[1].w)>1))continue;
      const box=run.reduce(join);
      if(!edge.clear(box,4,25)||box.w<box.h*.78||box.w>box.h*(run.length===2?5.6:3.8))continue;
      emit(pad(box,1),'menu',85,'Menu',{menu:true});
    }
    const dots=pieces.filter(a=>a.h>=2&&a.w>=2&&a.w<=10&&a.h<=10&&Math.abs(a.w-a.h)<=1&&a.peak>=40);
    for(const a of dots){
      if(header&&a.w>=3&&a.w<=7){
        const mate=dots.find(o=>o.x-a.x>=a.w*2&&o.x-a.x<=a.w*4.5&&
          Math.abs(o.y-a.y)<=1&&Math.abs(o.h-a.h)+Math.abs(o.w-a.w)<=1);
        if(mate){
          const low=k=>dots.find(b=>Math.abs(b.x-k.x)<=1&&Math.abs(b.w-k.w)+Math.abs(b.h-k.h)<=1&&
            Math.abs(b.y-k.y-(mate.x-a.x))<=2);
          const b=low(a),d=low(mate);
          if(b&&d&&edge.clear(join(a,d),4,25))emit(join(a,d),'grid',85,'Grid menu',{menu:true});
        }
      }
      const line=dots.filter(b=>Math.abs(mx(a)-mx(b))<1.1&&Math.abs(my(a)-my(b))<=36&&
        Math.abs(a.w-b.w)<=1).sort((l,r)=>l.y-r.y);
      if(line.length!==3||line[0]!==a||Math.abs(my(a)+my(line[2])-2*my(line[1]))>1.5)continue;
      const box=line.reduce(join);
      if(box.h<box.w*3||box.h>box.w*6||!edge.clear(box,4,25))continue;
      emit(box,'dots',78,'More options');
    }
    const marks=pieces.filter(a=>a.w<=16&&a.h>=6&&a.h<=16&&a.peak>=50);
    const indicators=marks.filter(b=>Math.abs(b.w-b.h)<2&&b.w>=6&&
      b.w<=14&&edge.clear(b,4,25)).sort((l,r)=>l.x-r.x);
    if(indicators.length<2)return;
    for(const a of marks){
      const line=indicators.filter(b=>Math.abs(my(b)-my(a))<2);
      if(line.length<2||line.length>12||line.length===2&&a.w>a.h*.3)continue;
      const dx=mx(line[1])-mx(line[0]);
      if(dx<15||dx>38||line.some((b,i)=>Math.abs(mx(b)-mx(line[0])-dx*i)>3))continue;
      if(line.includes(a))emit(pad(a,Math.min(a.w>=11?1:4,Math.floor((dx-a.w)/2)-2)),'tick',71,'Page indicator');
      else if(a.w<=a.h*.78&&a.h>=8){
        if(a.w<=a.h*.3){
          const mate=marks.find(b=>b!==a&&b.w===a.w&&b.h===a.h&&Math.abs(b.y-a.y)<=1&&b.x>right(a)&&b.x-right(a)<a.h*.7);
          if(mate&&edge.clear(join(a,mate),4,25))emit(pad(join(a,mate),2),'pause',73,'Pause');
        }else if(edge.clear(a,4,25))emit(pad(a,2),'arrow',71,'Arrow');
      }
    }
  }
  // Look for a circular bowl with a stem extending beyond the lower
  // right quadrant. An isolated OCR letter alone is insufficient.
  function magnifier(crop,edge,a){
    if(a.w<13||a.w>31||Math.abs(a.w-a.h)>2)return false;
    const {w}=crop,ref=4*((a.y-2)*w+a.x-2);
    const marked=(x,y)=>edge.diff(4*(Math.floor(y)*w+Math.floor(x)),ref)>=Math.max(24,a.peak*.31);
    if(!marked(right(a)-1.5,bottom(a)-1.5)||marked(a.x+1.5,bottom(a)-1.5))return false;
    for(let d=Math.ceil(a.w*.66);d<=a.w-2;d++){
      const r=d*.5,x=a.x+r,y=a.y+r;
      if(marked(x,y)||marked(x-r*.44,y)||marked(x+r*.44,y))continue;
      let hits=0;
      for(const [u,v] of rays){
        if([r,r-1,r-2].some(j=>marked(x+u*j,y+v*j)))hits++;
      }
      if(hits>=29)return true;
    }
    return false;
  }
  // Fit the face around a small inner mark. Require a consistent edge in
  // each quadrant. A single color or size would accept photo texture.
  const rays=Array.from({length:32},(_,i)=>[Math.cos(i*Math.PI/16),Math.sin(i*Math.PI/16)]);
  // On photography the edges of a tiny page indicator and the photo
  // often touch. Start from a filled capsule and verify two separate
  // lined circles with the same diameter and regularly spaced margins.
  function pages(crop,edge,bar,emit){
    const {w,h}=crop,{diff}=edge,x=Math.round(mx(bar)),y=Math.round(my(bar)),r=bar.h/2;
    const pos=(u,v)=>4*(v*w+u),ref=pos(x,y);
    if(y<r+3||y>=h-r-3||!edge.clear(bar,3,45))return;
    for(let i=bar.x+2;i<right(bar)-2;i++){
      if(diff(pos(i,y),ref)>10)return;
      if(i>bar.x+r&&i<right(bar)-r&&
        (diff(pos(i,bar.y-2),ref)<40||diff(pos(i,bottom(bar)+1),ref)<40))return;
    }
    const fit=(u,v)=>{
      if(u<r+3||u>=w-r-3||diff(pos(u,v),ref)<45)return 0;
      let match=0;
      for(let k=0;k<32;k+=2){
        const [a,b]=rays[k],at=d=>diff(pos(Math.floor(u+a*d),Math.floor(v+b*d)),ref);
        const peak=Math.min(at(r),at(r-.9));
        if(peak+25<Math.min(at(r-2.25),at(r+1.65)))match++;
      }
      return match;
    };
    const extra=(bar.w-bar.h)/2;
    for(const sign of [-1,1]){
      for(let gap=Math.round(r*3);gap<=Math.min(42,6*r);gap++){
        const cx=Math.round(x+sign*(gap+extra));
        if(fit(cx,y)<13)continue;
        let next;
        for(let d=gap-2;d<=gap+2;d++)if(fit(cx+sign*d,y)>=13){next=cx+sign*d;break}
        if(!next)continue;
        const pageInk=Array.from(crop.data.subarray(ref,ref+3));
        emit(bar,'page',86,'Current page',{kind:'button',unit:'icon',rounded:true,pageInk});
        for(const center of [cx,next])emit(pad(rect(Math.floor(center-r),bar.y,bar.h,bar.h),1),
          'page',86,'Page indicator',{kind:'button',unit:'icon',rounded:true,ring:true,pageInk,ringInset:1});
        return;
      }
    }
  }
  function enclosingDisk(crop,edge,a){
    const {w,h,data}=crop,{diff,edges}=edge;
    const x=Math.round(mx(a)),y=Math.round(my(a));
    const start=Math.max(12,Math.ceil(Math.max(a.w,a.h)*.5)+4);
    const end=Math.min(37,x-3,w-x-3,y-3,h-y-3);
    // Some floating controls sit on a near-matching page with a faint
    // shadow. Only admit that weaker rim around a substantial, central mark.
    const dim=a.w>=16&&a.h>=16&&Math.abs(a.w-a.h)<=3&&a.peak>=80;
    // Permit a small occlusion, never two entire missing octants.
    const wraps=octants=>{
      const missing=255^octants;
      return (missing&(missing-1))===0;
    };
    let best,shadow;
    for(let r=start;r<=end;r++){
      let hits=0;
      for(let k=0;k<32;k+=2){
        const [u,v]=rays[k];
        const j=Math.floor(y+v*r)*w+Math.floor(x+u*r);
        if(edges[j]>=11||edges[j+1]>=11||edges[j-1]>=11||edges[j+w]>=11||edges[j-w]>=11)hits++;
      }
      const soft=dim&&r>=Math.max(a.w,a.h)*.93&&r<=Math.min(a.w,a.h)*1.45;
      if(hits<(soft?7:10))continue;
      for(let cy=y-1;cy<=y+1;cy++)for(let cx=x-1;cx<=x+1;cx++){
        let solid=0,light=0,dark=0,weight=0,octants=0,faint=0,arcs=0;
        const ref=4*((cy+r-3)*w+cx);
        for(let k=0;k<32;k++){
          const [u,v]=rays[k],point=d=>4*(Math.floor(cy+v*d)*w+Math.floor(cx+u*d));
          const p=point(r-2.5),q=point(r+1.5),s=point(r-.5),b=point(r+.5);
          const delta=diff(p,q),on=diff(s,b);
          const side=Math.max(diff(p,s),diff(q,b));
          if(delta>=12&&diff(p,ref)<=22&&on>=Math.max(6,side*.5)){
            solid++;weight+=Math.min(1,on/(delta+1));octants|=1<<(k>>2);
          }
          if(soft&&delta>=5&&diff(p,ref)<=27&&on>=Math.max(4,side*.6)){
            faint++;arcs|=1<<(k>>2);
          }
          const inner=point(r-1.35);
          if(Math.max(data[s+1],data[inner+1])-Math.max(data[p+1],data[q+1])>=12)light++;
          if(Math.min(data[p+1],data[q+1])-Math.min(data[s+1],data[inner+1])>=12)dark++;
        }
        if(faint>=22&&wraps(arcs)&&(!shadow||faint>shadow.score))
          shadow={box:rect(cx-r,cy-r,2*r,2*r),score:faint,closed:true};
        const rim=Math.max(light,dark),closed=solid>=(a.paired?20:21)&&wraps(octants);
        const score=closed?solid+weight:rim;
        if((closed||rim>=24)&&(!best||score>best.score))best={box:rect(cx-r,cy-r,2*r,2*r),score,closed};
      }
    }
    if(!best&&shadow){
      const q=shadow.box,margin=Math.min(6,Math.ceil(q.w*.10));
      // Enlarge the target only if a soft outer ring sits between
      // matching, flat samples. Pale faces alone do not imply a shadow.
      const b=pad(q,margin);
      if(b.x>=2&&right(b)+2<=w&&b.y>=0&&bottom(b)<=h){
        let quiet=true,falloff=0;
        for(let v=b.y;v<bottom(b);v++){
          const i=(v*w+b.x)*4,j=i+b.w*4;
          if(diff(i-4,j)>2||diff(i-8,i-4)>2||diff(j,j+4)>2){quiet=false;break}
          for(let u=b.x;u<right(b);u++){
            const d=Math.hypot(u+.5-mx(q),v+.5-my(q))-q.w/2;
            if(d<.8||d>margin)continue;
            const delta=diff(i-4,(v*w+u)*4);
            if(delta>=4&&delta<=34)falloff++;
            if(delta>42){quiet=false;break}
          }
          if(!quiet)break;
        }
        if(quiet&&falloff>q.w*1.7)return {...shadow,box:b,halo:margin};
      }
      return shadow;
    }
    if(!best)return;
    // The strongest contrast of a thick outline can be its inner
    // edge. Locate its outer extent using all four cardinal directions.
    if(best&&!best.closed){
      const b=best.box,centers=[mx(b),my(b)];
      function limit(axis,sign){
        for(let d=b.w/2+3;d>=b.w/2-2;d--){
          let coverage=0;
          for(let t=-2;t<=2;t++){
            const u=centers[axis]+(sign===1?d-1:-d),v=centers[1-axis]+t;
            const px=axis?v:u,py=axis?u:v;
            if(px<1||px>=w-1||py<1||py>=h-1)return;
            const p=4*(py*w+px);
            if(Math.min(data[p],data[p+1],data[p+2])>=172)coverage++;
          }
          if(coverage>=3)return centers[axis]+sign*d;
        }
      }
      const l=limit(0,-1),t=limit(1,-1),end=limit(0,1),bt=limit(1,1);
      if(Math.abs(end-l-bt+t)<=1&&Math.abs(end+l-2*mx(b))<=2&&Math.abs(bt+t-2*my(b))<=2){
        best.box=rect(l,t,end-l,bt-t);
        best.outlined=true;
      }
    }
    return best;
  }
  // An icon above a photograph may sit on an opaque square rather than
  // a circle. Test four matching interior bands and all four outer steps.
  function enclosingSquare(crop,edge,a,width){
    if(a.w<8||a.h<8||a.w>34||a.h>34)return;
    const {w,h}=crop,{diff}=edge,x=Math.floor(mx(a)),y=Math.floor(my(a));
    const pos=(u,v)=>4*(v*w+u),anchor=pos(a.x-2,a.y-2);
    function side(horizontal,sign){
      const at=(j,k)=>horizontal?pos(j,y+k):pos(x+k,j);
      const start=horizontal?(sign<0?a.x-2:right(a)+1):(sign<0?a.y-2:bottom(a)+1);
      const boundary=horizontal?w:h;
      for(let j=start;j>=1&&j<boundary-1&&Math.abs(j-(horizontal?x:y))<=39;j+=sign){
        if(diff(at(j,0),anchor)>6)return;
        if(diff(at(j+sign,0),anchor)<10)continue;
        let count=0;
        for(let k=-4;k<=4;k++)if(diff(at(j,k),anchor)<=6&&diff(at(j+sign,k),anchor)>=9)count++;
        if(count>=8)return sign<0?j:j+1;
        return;
      }
    }
    let left=side(true,-1),end=side(true,1);
    const t=side(false,-1),bt=side(false,1);
    // A floating toolbar can be flush with the actual display edge.
    // Do not extrapolate through a local crop or a gap in the photo.
    if(left==null&&!crop.x&&Math.abs(end-(bt-t))<=1)left=0;
    if(end==null&&crop.x+w===width&&Math.abs(w-left-(bt-t))<=1)end=w;
    if(!Number.isFinite(left+end+t+bt))return;
    const box=rect(left,t,end-left,bt-t);
    if(box.h<23||Math.abs(box.w-box.h)>3||Math.abs(mx(box)-mx(a))>box.w*.1||
       Math.abs(my(box)-my(a))>box.h*.1||Math.min(a.x-left,a.y-t,end-right(a),bt-bottom(a))<3)return;
    const inset=Math.max(3,Math.round(box.h*.13));
    for(const u of [left+inset,end-inset-1])for(const v of [t+inset,bt-inset-1]){
      if(diff(pos(u,v),anchor)>10)return;
    }
    for(let j=0;j<4;j++){
      const horizontal=j<2,low=horizontal?left:t,high=horizontal?end:bt;
      const s=[t,bt-1,left,end-1][j],offset=j%2?1:-1;
      const flush=!horizontal&&(!s||s===w-1);
      const pad=Math.ceil(box.h*.22);
      let count=0;
      for(let k=low+pad;k<high-pad;k++){
        const index=horizontal?pos(k,s):pos(s,k);
        if(diff(index,anchor)<8&&(flush||diff(index+offset*(horizontal?w:1)*4,anchor)>=8))count++;
      }
      if(count<(high-low-pad*2)*.89)return;
    }
    return box;
  }
  // A side chevron is narrower than most isolated marks. Its two strokes
  // make one continuous, symmetric turn. Do not treat a slash or a bracket
  // as an arrow just because the bounding rectangle is tall.
  function sideChevron(crop,edge,a){
    if(a.h<10||a.h>32||a.w<5||a.w<a.h*.36||a.w>a.h*.82||a.peak<46||
       !edge.clear(a,4,26))return false;
    const ref=4*((a.y-2)*crop.w+a.x-2),threshold=Math.max(21,a.peak*.30);
    const rows=[];
    for(let y=a.y;y<bottom(a);y++){
      let first=-1,last=-1;
      for(let x=a.x;x<right(a);x++){
        if(edge.diff(ref,4*(y*crop.w+x))<threshold)continue;
        if(last>=0&&last!==x-1)return false;
        if(first<0)first=x;
        last=x;
      }
      if(first<0){
        if(y===a.y||y===bottom(a)-1)continue;
        return false;
      }
      if(last-first+1>Math.max(4,a.w*.56))return false;
      rows.push((first+last)/2);
    }
    const n=rows.length,top=rows[0],base=rows[n-1];
    if(n<9||Math.abs(top-base)>Math.max(1.5,a.w*.15))return false;
    const tip=(rows[(n-1)>>1]+rows[n>>1])*.5;
    const span=tip-(top+base)/2;
    if(Math.abs(span)<Math.max(3,a.w*.51))return false;
    for(let i=0;i<n;i++){
      const position=1-Math.abs(2*i/(n-1)-1);
      const residual=rows[i]-(top+base)/2-span*position;
      if(Math.abs(residual)>Math.max(1.35,a.w*.17))return false;
    }
    return true;
  }
  function scan(crop,rows,width,height,p){
    if(!crop)return [];
    const {x,y,w,h,data}=crop;
    if(w<20||h<16||w>208||h>112||w*h*4!==data.length)return [];
    const edge=contours(crop);
    if(!edge||edge.count<4)return [];
    const out=[];
    function add(a,signal,score,name='Icon',flags={}){
      if(a.x<0||a.y<0||right(a)>width||bottom(a)>height||a.w<3||a.h<3)return;
      out.push({x:a.x,y:a.y,w:a.w,h:a.h,kind:'group',unit:'symbol',name,...flags,signal,score});
    }
    // Reuse the same evidence as a short Group marquee. Additional space
    // at either end gives neighboring arrows and indicators a vote.
    const midX=Math.round(p.x/32)*32-x,midY=Math.round(p.y/24)*24-y;
    const sh=Math.min(h,62),top=Math.min(h-sh,Math.max(0,midY-(sh>>1)));
    const band=strip(crop,0,top,w,sh);
    const controls=rows.controls(band);
    for(const o of controls.length?controls:rows.symbols(band)){
      add(o,'row',o.ring?91:61,o.name,o);
    }
    const mw=Math.min(w,96),central=strip(band,Math.min(w-mw,Math.max(0,midX-(mw>>1))),0,mw,sh);
    const header=y<=Math.min(height*.22,134);
    for(const a of rows.menuBars(central,header)){
      add(pad(a,1),'bars',84,'Menu',{menu:true});
    }
    const pieces=edge.parts(26);
    const emit=(a,signal,score,name,flags)=>add({...a,x:x+a.x,y:y+a.y},signal,score,name,flags);
    patterns(pieces,edge,emit,header);
    for(const a of pieces.filter(a=>a.h>=8&&a.h<=14&&a.w>=a.h*1.65&&a.w<=a.h*2.8&&a.peak>=65).slice(0,4))
      pages(crop,edge,a,emit);
    // A detached head or a badge is part of the mark when there is a
    // quiet perimeter around both pieces. Never join across an icon gap.
    for(const a of pieces){
      if(overflow(crop,edge,a))emit(pad(a,2),'dots',78,'More options');
      if(cross(crop,edge,a)){
        // Fit a small dismiss mark to its ink. Leave an extra pixel if the
        // low-contrast fringe still touches the outside of the tighter box.
        let n=a.w<=9?1:2;
        if(n===2&&Math.max(a.w,a.h)<=12){
          const ref=4*((a.y-2)*w+a.x-2);
          let fringe=false,weight=0,peak=0;
          for(let j=a.y-1;j<=bottom(a);j++)for(let i=a.x-1;i<=right(a);i++){
            const delta=edge.diff(ref,4*(j*w+i));
            if(i>=a.x&&i<right(a)&&j>=a.y&&j<bottom(a)){
              weight+=delta;peak=Math.max(peak,delta);
            }else if(delta)fringe=true;
          }
          // Keep a 14 px grip for fine strokes. Only contract below
          // that size when the mark has substantial visible ink.
          if(!fringe&&peak&&(Math.min(a.w,a.h)>=12||weight>=40*peak))n=1;
        }
        emit(pad(a,n),'close',88,'Close icon');
      }
      if(wholeSwitch(crop,edge,a))emit(a,'switch',98,'Switch',{kind:'button',unit:'control',rounded:true});
      if(a.w<3||a.h<4||a.w>42||a.h>48||a.peak<38)continue;
      if(sideChevron(crop,edge,a))emit(pad(a,2),'chevron',79,'Chevron');
      const repeated=repeats(crop,edge,a);
      if(repeated==='dots')emit(a,'dots',78,'More options');
      if(repeated==='menu')emit(pad(a,1),'tight',82,'Menu',{menu:true});
      const toggle=switchBox(crop,edge,a);
      if(toggle)emit(toggle,'switch',98,'Switch',{kind:'button',unit:'control',rounded:true});
      let box=a;
      for(const b of pieces){
        if(a===b||dist(box,b)>3||b.w>28||b.h>28)continue;
        if(Math.min(right(b),right(box))-Math.max(b.x,box.x)<2)continue;
        box=join(box,b);
      }
      if(box.w<9||box.h<9||box.w>42||box.h>46||box.w>box.h*1.58||box.h>box.w*1.75)continue;
      if(!edge.clear(box,4,26)&&!(box.w>=16&&box.h>=16&&edge.clear(box,3,26)&&
        pieces.some(b=>b!==a&&b.h>=14&&b.w>=16&&Math.abs(my(b)-my(a))<6&&dist(b,box)>=4)))continue;
      if(a.count<Math.min(44,(box.w+box.h)*1.45)&&a===box)continue;
      if(magnifier(crop,edge,box))emit(pad(box,1),'search',79,'Search icon');
      else emit(pad(box,1),'ink',65);
    }
    // One test per distinct glyph center. Cap work even on a noisy photo.
    const seeds=out.filter(a=>a.menu||a.signal==='ink').map(a=>{
      const local={...a,x:a.x-x,y:a.y-y};
      return a.signal==='ink'?pad(local,-1):local;
    });
    seeds.push(...pieces.filter(a=>a.w>=4&&a.h>=4&&a.w<=30&&a.h<=30&&a.peak>=38&&edge.clear(a,4,22)));
    // Adjacent strokes in a large glyph need not be isolated when a
    // second, centered contour already surrounds them.
    const outer=pieces.filter(o=>o.w>=28&&o.w<=74&&Math.abs(o.w-o.h)<=2);
    for(const a of pieces){
      if(a.w>=8&&a.h>=8&&a.peak>=40&&outer.some(o=>o.w>=a.w+8&&o.h>=a.h+8&&
          Math.abs(mx(o)-mx(a))<=2&&Math.abs(my(o)-my(a))<=2))seeds.push(a);
    }
    // A pause glyph is two narrow components. A list of ordinary I's
    // doesn't become a control unless a complete disc surrounds the pair.
    const stems=pieces.filter(a=>a.w<=4&&a.h>=8&&a.h<=22&&a.h>a.w*2&&a.peak>=60);
    for(const a of stems){
      const mate=stems.find(b=>b.x-right(a)>=2&&b.x-right(a)<=a.h*.65&&
        Math.abs(b.y-a.y)<=1&&b.h===a.h&&b.w===a.w);
      if(mate&&edge.clear(join(a,mate),3,24))seeds.push({...join(a,mate),paired:true});
    }
    // A photographic edge can meet the rim at one point. A stronger
    // contrast pass can still recover the chevron inside it.
    if(edge.count>340&&edge.count<w*h*.35&&seeds.length<6)
      seeds.push(...edge.parts(62).filter(a=>a.w>=4&&a.h>=6&&a.w<=24&&a.h<=24&&
        a.peak>=92&&edge.clear(a,4,55)));
    const toCenter=a=>Math.abs(mx(a)-midX)+Math.abs(my(a)-midY);
    // A ring and its enclosed glyph may have identical centers. Fit
    // outward from the smaller piece before discarding duplicate seeds.
    seeds.sort((a,b)=>toCenter(a)-toCenter(b)||a.w*a.h-b.w*b.h||(b.peak||0)-(a.peak||0));
    const checked=[];
    for(const a of seeds){
      if(checked.length===6)break;
      if(Math.abs(mx(a)-midX)>55||Math.abs(my(a)-midY)>51||
        checked.some(o=>Math.abs(mx(a)-mx(o))<3&&Math.abs(my(a)-my(o))<3))continue;
      checked.push(a);
      const disk=enclosingDisk(crop,edge,a);
      if(disk)emit(disk.box,'disk',93,'Round control',
        disk.outlined?{kind:'button',unit:'icon',rounded:true,outlined:true,ring:true}:
          disk.closed?{kind:'button',unit:'icon',rounded:true,...(disk.halo?{halo:disk.halo}:{})}:{ring:true});
      else{
        const box=enclosingSquare(crop,edge,a,width);
        if(box)emit(box,'square',92,'Icon button',{kind:'button',unit:'icon'});
      }
    }
    return out;
  }
  function choose(items,p,old,word,read){
    if(!items.length||old&&(old.manual||old.id||old.unit==='navigation'||old.unit==='symbol'&&old.w>=44))return;
    if((old?.photo==='subject'||old?.photo==='detail')&&old.w<=76&&old.h<=76)return;
    const text=word?read(word).trim():'';
    const peer=(a,b)=>a!==b&&dist(a,b)>=4&&dist(a,b)<68&&
      Math.abs(my(a)-my(b))<=Math.max(4,Math.min(a.h,b.h)*.26);
    let best;
    for(const a of items){
      if(!has(a,p))continue;
      // An OCR word can contain a mathematical comparison or literal angle.
      if(a.signal==='chevron'){
        if(word)continue;
        // A low-contrast carousel rim can register as a second ink
        // contour. In Select prefer the centered button, just as when
        // its rim was recognized as a disk. Inside can reach the arrow.
        if(items.some(o=>o.signal==='ink'&&Math.abs(o.w-o.h)<=3&&
          o.w>=a.w+8&&o.h>=a.h+6&&Math.abs(mx(o)-mx(a))<=2.5&&
          Math.abs(my(o)-my(a))<=2.5&&has(o,p)))continue;
      }
      if(a.signal==='ink'&&/[<>]/.test(text)&&items.some(o=>
        o.signal==='chevron'&&has(o,p)&&Math.abs(mx(o)-mx(a))<=2&&Math.abs(my(o)-my(a))<=2))continue;
      // If the existing layer already fits, keep its full-color mask or
      // outer frame. A glyph fit can lose a badge or trace the inner rim.
      if(((old?.kind==='image'&&a.unit==='symbol')||(old?.kind==='shape'&&!old.isolated&&a.signal==='square'))&&
        Math.max(Math.abs(old.x-a.x),Math.abs(old.y-a.y),
          Math.abs(right(old)-right(a)),Math.abs(bottom(old)-bottom(a)))<=2)continue;
      const dismiss=a.signal==='close'&&old&&old.w>=a.w*6&&old.h>a.h*1.6&&
        Math.min(right(old)-right(a),a.x-old.x)<=a.w*2&&
        Math.abs(my(a)-my(old))<=old.h*.25&&(!old.label||dist(a,old.label)>a.w*2)&&!old.surface&&!text;
      if(old?.kind==='button'&&!dismiss){
        // A header or carousel sometimes registers as one long button. Do
        // not split a label and icon. Require independent graphic neighbors.
        if(old.unit!=='control'||old.w<old.h*3.3||old.label||old.track||old.pill||
           old.surface||a.w>old.w*.29||a.h>old.h*.9)continue;
        const endCap=a.unit==='icon'&&a.rounded&&a.h>=old.h*.7&&
          Math.abs(my(a)-my(old))<=2&&Math.abs(Math.min(a.x-old.x,right(old)-right(a))-(old.h-a.h)/2)<=2;
        if(!endCap&&!items.some(b=>peer(a,b)&&has(old,{x:mx(b),y:my(b)})&&
          (a.menu||b.menu||a.ring||b.ring||a.unit==='icon'&&b.unit==='icon')))continue;
      }
      if(text){
        // An OCR row may consist entirely of icons. A normal short word in
        // a sentence has different evidence from one box bridging three icons.
        if(word.line&&a.signal==='ink'&&/[\p{L}\p{N}]/u.test(text)&&/[®©™]/.test(text))continue;
        if(word.line&&a.signal==='ink'&&text==='&')continue;
        const symbolRun=a.unit==='icon'&&a.h>=word.h*.58&&
          !/\p{L}/u.test(text)&&/[^\p{N}\s]/u.test(text);
        const blob=word.w>2.6*word.h&&word.w>2*a.w&&
          (symbolRun||word.w>Array.from(text).length*word.h*1.15&&
            items.some(b=>peer(a,b)&&has(word,{x:mx(b),y:my(b)})));
        if(!blob){
          if(word.line&&/^[\p{L}\p{N}+]+$/u.test(text)&&a.score<90&&
            !(text.length===1&&Math.abs(a.w-a.h)<=3&&
              (a.signal==='search'||items.some(b=>peer(a,b)&&b.menu))))continue;
          if(/^\+?\d+$/.test(text)&&a.score<90&&!items.some(b=>peer(a,b)&&b.menu))continue;
          if(/[\p{L}\p{N}]{2}/u.test(text)&&word.w>a.w*.9&&
            !(Array.from(text).length<=2&&word.w<=word.h*1.35&&items.some(b=>peer(a,b))))continue;
        }
      }
      if(old?.kind==='shape'&&!old.isolated&&!dismiss&&old.w>=11&&old.h>=11&&a.score<90&&
        (old.w>=a.w*.55||old.h>=a.h*.55))continue;
      if(old?.unit==='symbol'&&a.score<80)continue;
      if(a.signal==='ink'&&a.h>=24&&a.w<=a.h&&best?.signal==='row')continue;
      if(!best||a.score>best.score)best=a;
    }
    return best;
  }
  // A very wide hit can be chrome around several independent controls.
  // Resolve against the original geometry without adding layers to the board.
  function container(a,width){
    return a.kind==='button'&&(!a.unit||a.unit==='control')&&!a.id&&!a.manual&&
      !a.surface&&!a.background&&(!a.pill||a.backdrop?.surface?.radius===0)&&
      !a.track&&!a.segment&&!a.clipped&&
      a.w>=width*.6&&a.w>=a.h*5;
  }
  function enclosed(host,a){
    return a.w<host.w*.48&&a.h<=host.h*.8&&a.x>host.x&&a.y>host.y&&
      right(a)<right(host)&&bottom(a)<bottom(host)&&(!host.label||dist(a,host.label)>0);
  }
  // A repeated row is stronger evidence than an isolated piece of ink.
  // Keep an icon beside its label attached, including a field's magnifier.
  function rowChild(host,items,p,word,read,words){
    if(items.some(a=>has(a,p)&&(a.ring||a.unit==='icon'||a.unit==='control')))return;
    if(host.label){
      // A dismiss mark on the same line as a notice can be far from
      // the vertical center of the bar. Require a second, tight ink fit.
      const cross=items.find(a=>a.signal==='close'&&has(a,p)&&enclosed(host,a)&&
        Math.min(a.x-host.x,right(host)-right(a))<=a.w*2&&
        Math.abs(my(a)-my(host.label))<=a.h&&dist(a,host.label)>2*a.w);
      if(!cross||word)return;
      const ink=items.find(a=>a.signal==='ink'&&has(a,p)&&a.x>=cross.x&&a.y>=cross.y&&
        right(a)<=right(cross)&&bottom(a)<=bottom(cross)&&a.w>=cross.w*.8&&a.h>=cross.h*.8);
      if(ink)return {...cross,x:ink.x,y:ink.y,w:ink.w,h:ink.h};
      return;
    }
    if(host.unit!=='control')return;
    const glyphs=items.filter(a=>a.unit==='symbol'&&enclosed(host,a)&&
      (a.menu||a.signal==='search'||a.signal==='ink')&&a.h>=12&&a.w<=host.h&&
      Math.abs(my(a)-my(host))<=host.h*.2);
    const a=choose(glyphs,p,null,word,read);
    if(!a)return;
    if(!a.menu&&!glyphs.some(b=>dist(a,b)>=5&&dist(a,b)<=2*Math.max(a.w,b.w)&&
      Math.abs(my(a)-my(b))<=Math.min(a.h,b.h)*.25&&
      Math.min(a.h,b.h)>=Math.max(a.h,b.h)*.65))return;
    if(words().some(o=>o.photo==='word'&&has(host,{x:mx(o),y:my(o)})&&
      Math.abs(my(o)-my(a))<=(o.h+a.h)*.5&&dist(o,a)<=Math.max(a.w,a.h)*1.25&&
      /[\p{L}\p{N}]/u.test(read(o))))return;
    return a;
  }
  // Two ordinary glyphs could be letters in a word. Require an icon
  // signature, or the quiet end of a measured navigation strip beside
  // a visible label. Both fits must still pass the marquee coverage test.
  function endOfBar(a,b,cap,sample,words,read){
    if(my(a)>Math.min(140,cap.height*.25)||Math.abs(a.w-b.w)>3||
       Math.abs(a.h-b.h)>3||Math.abs(my(a)-my(b))>2||
       [a,b].some(o=>o.w<12||o.h<12||Math.abs(o.w-o.h)>3))return false;
    const label=words.some(o=>o.photo==='word'&&o.w>=2*o.h&&
      Math.abs(my(o)-my(a))<5&&/[\p{L}]{3}/u.test(read(o))&&
      (a.x-right(o)>=5&&a.x-right(o)<=a.w*2||o.x-right(b)>=5&&o.x-right(b)<=b.w*2));
    if(!label)return false;
    const x=Math.max(0,a.x-36),y=Math.min(a.y,b.y)-5;
    const w=Math.min(cap.width,right(b)+36)-x,h=Math.max(bottom(a),bottom(b))+5-y;
    const crop=sample({x,y,w,h});
    if(!crop)return false;
    const d=crop.data,origin=4*(a.x-x);
    const close=(u,v)=>{
      const j=4*((v-y)*w+u-x);
      return d[j+3]===255&&Math.max(Math.abs(d[j]-d[origin]),
        Math.abs(d[j+1]-d[origin+1]),Math.abs(d[j+2]-d[origin+2]))<10;
    };
    for(let u=a.x-3;u<right(b)+3;u++){
      if(!close(u,y)||!close(u,y+h-1))return false;
      if(u>=right(a)&&u<b.x)for(let v=y+1;v<y+h-1;v++)if(!close(u,v))return false;
    }
    for(const sign of [-1,1]){
      const start=sign<0?a.x-1:right(b);
      for(let k=4;k<35;k++){
        const u=start+sign*k;
        if(u<x||u>=x+w)break;
        if(close(u,y+1)||close(u,y+h-2))continue;
        let changed=0;
        for(let v=y;v<y+h;v++)if(!close(u,v))changed++;
        if(changed>=h*.92)return true;
      }
    }
    return false;
  }
  // A pair of opposing arrows over a photo rarely has two flat
  // surrounds. Look only around existing glyph or ring candidates.
  // The ring and chevron must have the same stroke polarity.
  function arrowRing(crop,seed,side){
    if(!crop||!seed||Math.abs(side)!==1)return;
    const {x,y,w,h,data}=crop;
    if(w>88||h>88||data?.length!==w*h*4)return;
    for(let i=3;i<data.length;i+=4)if(data[i]!==255)return;
    const at=(u,v)=>{
      const i=4*(Math.floor(v)*w+Math.floor(u));
      return (data[i]+2*data[i+1]+data[i+2])/4;
    };
    const ax=Math.round(mx(seed)-x),ay=Math.round(my(seed)-y);
    let best;
    const depths=[1,.45,1.55];
    for(let cy=ay-2;cy<=ay+2;cy++)for(let cx=ax-2;cx<=ax+2;cx++){
      const limit=Math.min(36,cx-3,w-cx-3,cy-3,h-cy-3);
      const glyph=seed.signal==='chevron';
      const start=glyph?Math.max(12,Math.floor(seed.h*.7)):Math.max(12,(seed.h>>1)-2);
      const end=glyph?Math.min(limit,Math.ceil(seed.h*1.45)):Math.min(limit,(seed.h>>1)+3);
      for(let r=start;r<=end;r++){
        let bright=0,dark=0,pale=0,dim=0,score=0;
        for(const [dx,dy] of rays){
          const a=at(cx+dx*(r-3.5),cy+dy*(r-3.5));
          const b=at(cx+dx*(r+1.5),cy+dy*(r+1.5));
          const high=Math.max(a,b),low=Math.min(a,b);
          // A one-pixel stroke between sample centers may have two
          // partial edges. Check both neighbors on this same spoke
          // before counting the angle as missing.
          let edge=0;
          for(const depth of depths){
            const on=at(cx+dx*(r-depth),cy+dy*(r-depth));
            const contrast=Math.max(on-high,low-on);
            if(contrast<65)continue;
            if(on<201&&on>54){
              if(contrast>=85)edge=on>high?1:-1;
              continue;
            }
            if(on>high)bright++;else dark++;
            score+=Math.min(175,contrast)*(depth===1?1:.68);
            edge=0;
            break;
          }
          if(edge>0)pale++;else if(edge<0)dim++;
        }
        if(Math.max(bright,dark)<24||Math.max(bright+pale,dark+dim)<30||best&&score<=best.score)continue;
        best={cx,cy,r,score,light:bright>dark};
      }
    }
    if(!best)return;
    const {cx,cy,r,light}=best;
    // Test an actual turn, rejecting a single slash, a center dot
    // and a pair of straight bars within otherwise valid circles.
    const points=[],limit=Math.round(r*.59);
    for(let v=-limit;v<limit;v++){
      let sum=0,n=0;
      for(let u=-limit;u<limit;u++){
        const ink=at(cx+u,cy+v);
        if(light?ink>=197:ink<=57){sum+=u+.5;n++}
      }
      if(n>Math.max(5,r*.32))return;
      if(n)points.push({x:sum/n,y:v});
    }
    const n=points.length;
    if(n<r*.58||n>r*1.15||points[n-1].y-points[0].y!==n-1||
       Math.abs(points[0].y+points[n-1].y+1)>3)return;
    const tail=(points[0].x+points[n-1].x)/2,turn=points[n>>1].x-tail;
    if(side*turn<r*.18||Math.abs(points[0].x-points[n-1].x)>2.5||
       points.some((p,i)=>Math.abs(p.x-tail-turn*(1-Math.abs(2*i/(n-1)-1)))>2))return;
    // Keep the partially covered pixels either side of the measured ring.
    // The extra sampling margin is not a new target for the marquee.
    const box=rect(x+cx-r,y+cy-r,r*2,r*2);
    return {...pad(box,1),rowLabel:box,ringInset:1,kind:'button',unit:'icon',signal:'disk',
      ring:true,outlined:true,rounded:true,light,name:side<0?'Previous':'Next'};
  }
  function menuGlyph(o,items){
    return o.signal==='disk'&&!o.halo&&Math.abs(o.w-o.h)<=1&&
      items.some(v=>['dots','menu','bars'].includes(v.signal)&&
        Math.abs(mx(v)-mx(o))<=2&&Math.abs(my(v)-my(o))<=2&&
        v.w<=o.w*.75&&v.h<=o.h*.65&&Math.max(v.w,v.h)>=o.h*.24);
  }
  // A round action may touch the end of a pill. A disk by itself could
  // just as easily be a swatch. Require its own centered menu strokes.
  function menuBeside(a,items){
    if(!a?.arc||!a.closed||!a.label||a.kind!=='button'||a.unit!=='control'||
       a.manual||a.surface||a.track||a.background||a.correction||a.clipped)return;
    return items.find(o=>menuGlyph(o,items)&&Math.abs(o.h-a.h)<=2&&
      Math.abs(my(o)-my(a))<=2&&dist(o,a)>=0&&dist(o,a)<=Math.min(24,a.h*.65));
  }
  // The leading round mark of a lens and the numeral of a counter can
  // resemble letters. A real word in the same place is a veto.
  function rowAction(kind,area,items,words,read){
    return items.find(o=>{
      if(!has(area,{x:mx(o),y:my(o)})||Math.abs(my(o)-my(area))>Math.max(5,area.h*.19))return false;
      if(kind==='search'){
        if(o.signal!=='search'||o.h<13||o.h>32||Math.abs(o.x-area.x)>3||right(o)>right(area)-4)return false;
      }else if(kind!=='menu'||o.unit!=='icon'||!menuGlyph(o,items)||o.w<23||o.w>70)return false;
      return !words.some(a=>a.photo==='word'&&dist(o,a)<0&&/[\p{L}\p{N}]/u.test(read(a)));
    });
  }
  // A lens can read as Q and two menu strokes as an equals sign.
  // Require the actual glyphs at their OCR positions, including the
  // diagonal lens handle. A numeral or lettering keeps the original row.
  function iconStrip(targets,read,scan){
    if(targets.length<3||targets.length>6||targets.some(o=>o.kind!=='text'||o.manual||o.correction||
       o.unit||o.parentButton||o.surface||o.id||o.photo&&o.photo!=='word'))return [];
    const words=targets.filter(o=>o.photo==='word').sort((a,b)=>a.x-b.x);
    if(words.length!==3||words.some(o=>o.w>52||o.w<9||o.h>36||o.h<9))return [];
    const marks=[];
    for(const word of words){
      const text=read(word).trim();
      if(/\p{N}|\p{L}.*\p{L}/u.test(text))return [];
      const p={x:mx(word),y:my(word)};
      const hit=scan(p).find(k=>k.unit==='symbol'&&['ink','search','menu','bars'].includes(k.signal)&&
        !k.ring&&k.w<=44&&k.h>=9&&k.h<=34&&Math.abs(mx(k)-p.x)<=word.w*.29&&
        Math.abs(my(k)-p.y)<=word.h*.26&&k.w>=word.w*.5&&k.w<=word.w+5);
      if(!hit||hit.signal!=='search'&&/\p{L}/u.test(text))return [];
      marks.push(hit);
    }
    const [a,b,c]=marks;
    if(b.signal!=='search'||!((a.menu&&c.signal==='ink')||(c.menu&&a.signal==='ink')))return [];
    const icon=a.menu?c:a;
    if(icon.w<icon.h*.64||icon.w>icon.h*1.45||Math.abs(icon.h-b.h)>4||
       marks.some(k=>Math.abs(my(k)-my(b))>3))return [];
    // The shape scanner may also return a single text region for
    // neighboring glyphs. Both ends must match the measured symbols.
    for(const o of targets)if(!o.photo){
      const covered=marks.filter(k=>has(o,{x:mx(k),y:my(k)}));
      if(!covered.length)return [];
      const span=covered.reduce(join);
      if(Math.max(Math.abs(span.x-o.x),Math.abs(right(span)-right(o)),
         Math.abs(o.y-span.y),Math.abs(bottom(o)-bottom(span)))>3)return [];
    }
    const left=b.x-right(a),gap=c.x-right(b);
    if(Math.min(left,gap)<5||Math.max(left,gap)>b.h*1.8||Math.abs(left-gap)>b.h*.6)return [];
    return marks;
  }
  function marqueePair(items,r,cap,sample,words,read){
    const marks=[];
    for(const k of items.slice().sort((a,b)=>b.score-a.score)){
      if(k.unit!=='symbol'||!has(r,{x:mx(k),y:my(k)})||k.ring||
         !['menu','bars','tight','search','ink','dots'].includes(k.signal))continue;
      if(marks.some(a=>Math.abs(mx(a)-mx(k))<=3&&Math.abs(my(a)-my(k))<=3))continue;
      marks.push(k);
    }
    if(marks.length!==2)return [];
    const [a,b]=marks.sort((a,b)=>a.x-b.x),gap=b.x-right(a),size=Math.max(a.h,b.h);
    if(gap<6||gap>size*2.55||Math.abs(my(a)-my(b))>Math.min(6,size*.22)||
       marks.some(k=>k.h<10||k.h>36||k.w>40||k.w<10&&k.signal!=='dots')||
       Math.min(a.h,b.h)<size*.5)return [];
    // OCR may name a search glyph as one character. Respect actual
    // words, numeric values and isolated letters with no icon evidence.
    for(const o of words){
      if(o.photo!=='word'||!marks.some(k=>has(o,{x:mx(k),y:my(k)})))continue;
      const text=read(o).trim();
      if(/[\p{N}]/u.test(text)||/[\p{L}]{2}/u.test(text))return [];
      if(/\p{L}/u.test(text)&&marks.some(k=>k.signal==='ink'&&has(o,{x:mx(k),y:my(k)})))return [];
    }
    if(marks.every(k=>k.signal==='ink')&&!endOfBar(a,b,cap,sample,words,read))return [];
    if(marks.every(k=>k.signal==='dots')||marks.every(k=>k.menu))return [];
    return marks;
  }
  // Only derived geometry is retained. The source crop can be freed after
  // one pass. Cache misses as well as hits, never across capture changes.
  // Two touching flat fills often share one connected component. Only a
  // complete front rectangle with two visible T junctions can be isolated.
  // The hidden continuation of the rear shape is still unknown.
  function frontBlock(a,p,sample){
    if(a?.kind!=='shape'||a.unit||a.surface||a.manual||a.background||a.correction||
       a.w<24||a.h<24||a.w>156||a.h>156||!has(a,p))return;
    const crop=sample(pad(a,1));
    if(!crop||crop.w!==a.w+2||crop.h!==a.h+2)return;
    const {w,h,data}=crop,at=(x,y)=>4*(y*w+x);
    const color=i=>data[i+3]===255?data[i]<<16|data[i+1]<<8|data[i+2]:-1;
    const ink=color(at(Math.floor(p.x-a.x)+1,Math.floor(p.y-a.y)+1)),paper=color(0);
    if(ink===paper||ink<0||paper<0)return;
    const corners=[[1,1],[w-2,1],[1,h-2],[w-2,h-2]].filter(([x,y])=>color(at(x,y))===ink);
    if(corners.length!==1)return;
    const [x,y]=corners[0],dx=x===1?1:-1,dy=y===1?1:-1;
    const read=(i,j)=>color(at(x+i*dx,y+j*dy));
    let width=1,height=1;
    while(width<a.w&&read(width,0)===ink)width++;
    while(height<a.h&&read(0,height)===ink)height++;
    if(width<12||height<12||width>a.w-6||height>a.h-6)return;
    const box=rect(a.x+(dx>0?0:a.w-width),a.y+(dy>0?0:a.h-height),width,height);
    if(!has(box,p))return;
    const rear=read(width,height);
    if(rear<0||rear===ink||rear===paper)return;
    const junction=(n,get)=>{
      let i=0;
      while(i<n&&get(i)===paper)i++;
      if(i<4||i>n-4)return false;
      while(i<n&&get(i)===rear)i++;
      return i===n;
    };
    if(!junction(width,i=>read(i,height))||!junction(height,j=>read(width,j)))return;
    for(let j=-1;j<height;j++)for(let i=-1;i<width;i++)
      if(read(i,j)!==(i<0||j<0?paper:ink))return;
    return {...box,kind:'shape',name:'Front shape',overlap:true};
  }
  function resolver(){
    const cells=new Map();
    let owner;
    return function find(cap,p,sample,rows){
      if(!cap||p.x<0||p.y<0||p.x>=cap.width||p.y>=cap.height)return [];
      if(owner!==cap.ref){cells.clear();owner=cap.ref}
      const key=Math.round(p.x/32)+','+Math.round(p.y/24);
      if(cells.has(key))return cells.get(key);
      const crop=sample(tile(p,cap.width,cap.height));
      if(!crop)return [];
      const hits=scan(crop,rows,cap.width,cap.height,p);
      if(cells.size>=40)cells.delete(cells.keys().next().value);
      cells.set(key,hits);
      return hits;
    };
  }
  return {tile,scan,choose,resolver,container,enclosed,rowChild,marqueePair,menuBeside,arrowRing,rowAction,iconStrip,frontBlock};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=SmallControls;
