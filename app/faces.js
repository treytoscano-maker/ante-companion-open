'use strict';
// Look for complete button frames around independently measured text.
// Work in board coordinates and bounded local crops. A background can
// be photographic, and the face can be translucent or hollow.
const AnteFaces=(()=>{
  const r=a=>a.x+a.w,b=a=>a.y+a.h,cx=a=>a.x+a.w/2,cy=a=>a.y+a.h/2;
  const similar=(a,k)=>Math.abs(k.x-a.x)+Math.abs(k.y-a.y)+Math.abs(k.w-a.w)+Math.abs(k.h-a.h)<=9;
  function touches(a,o){
    const gap=Math.max(a.x-r(o),o.x-r(a));
    return gap>=0&&gap<=2&&Math.abs(a.y-o.y)<=1&&Math.abs(a.h-o.h)<=1;
  }
  function scan({x,y,w,h,data},outlines){
    if(w*h>120000||w<36||h<24||data.length!==4*w*h)return [];
    const stride=w*4,index=(i,j)=>4*(j*w+i);
    const delta=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
    const starts=[],ends=[];
    // A run is a long step with quiet ink on its inside. Ignore
    // horizontal highlights with a busy inside edge.
    for(let v=1;v<h;v++){
      let start=-1,end=-1;
      for(let u=0;u<=w;u++){
        const j=index(u,v);
        if(u<w&&(data[j+3]!==255||data[j-stride+3]!==255))return [];
        const edge=u<w&&delta(j,j-stride)>=7;
        const above=edge&&(!u||start<0||delta(j-4,j)<=7);
        const below=edge&&(!u||end<0||delta(j-stride-4,j-stride)<=7);
        if(!above&&start!==-1){
          if(u-start>=24&&u-start<=468)starts.push({l:start,q:u,v});
          start=-1;
        }
        if(!below&&end!==-1){
          if(u-end>=24&&u-end<=468)ends.push({l:end,q:u,v});
          end=-1;
        }
        if(above&&start<0)start=u;
        if(below&&end<0)end=u;
      }
      if(starts.length>96||ends.length>96)return [];
    }
    const found=[];
    function side(a,z,dir){
      const k=z.v-a.v,extent=Math.ceil(k*.54);
      const anchor=dir>0?Math.min(a.l,z.l):Math.max(a.q,z.q);
      const low=Math.max(1,anchor-(dir>0?extent:4));
      const high=Math.min(w-1,anchor+(dir>0?4:extent));
      const n=Math.max(5,Math.floor(k*.28)),mid=Math.floor((a.v+z.v-n)*.5);
      const face=index(Math.floor((a.l+a.q-1)/2),a.v);
      let best=0,line;
      for(let u=low;u<=high;u++){
        let span=0,value=0;
        const i=index(u+(dir>0?0:-1),mid);
        for(let m=0;m<n;m++){
          const j=i+m*stride,d=delta(j,j-4*dir);
          if(d>=7&&delta(j,i)<=18){span++;value+=Math.min(d,152)}
        }
        if(span<n*.68||delta(i,face)>46)continue;
        // Slightly favor the outside of a one or two pixel rim.
        const score=(value/n+19*span/n)-Math.abs(u-anchor)*1.6-dir*(u-anchor)*.4-Math.min(delta(i,face),30);
        if(score>best){best=score;line=u}
      }
      if(line==null)return;
      // A pair of horizontal dividers plus two short ticks can resemble
      // a face. Follow the middle of each side, allowing the contour to
      // curve inwards at the shoulders of a pill.
      const zone=Math.ceil(k*.56),top=Math.floor((a.v+z.v-zone)/2);
      let strokes=0;
      for(let v=top;v<top+zone;v++){
        const t=(v+.5-(a.v+z.v)*.5)/k;
        const reach=Math.ceil(k*t*t*1.35)+1;
        for(let offset=-1;offset<=reach;offset++){
          const u=line+offset*dir;
          if(u<1||u>=w)continue;
          const j=index(u+(dir>0?0:-1),v);
          if(delta(j,j-4*dir)>=7&&delta(j,face)<=52){strokes++;break}
        }
      }
      if(strokes>=Math.ceil(zone*.79))return line;
    }
    // Tangent pills have no separator at the midpoint. Measure the
    // curved shoulders above and below instead. Infer an edge from
    // partial coverage between distinct exterior and interior samples.
    function shoulder(a,z,dir){
      const k=z.v-a.v,radius=k/2;
      const anchor=dir>0?Math.max(a.l,z.l):Math.min(a.q,z.q);
      const face=index(Math.floor((a.l+a.q-1)*.5),a.v);
      const limits=[],step=Math.max(1,Math.floor(k/34));
      for(const top of [true,false]){
        const estimates=[];
        let rows=0;
        for(let d=Math.max(1,Math.ceil(k*.04));d<k*.26;d+=step){
          const v=top?a.v+d:z.v-1-d;
          const inset=radius-Math.sqrt(radius*radius-(radius-d-.5)**2);
          let peak=0,bound;
          rows++;
          for(let t=-4;t<=radius+2;t++){
            const u=anchor-dir*t;
            if(u<1||u+1>=w)continue;
            const idx=index(u,v),inAt=idx+dir*4,outAt=idx-dir*4;
            const noise=delta(inAt,face),contrast=delta(inAt,outAt);
            if(contrast<9||noise>Math.max(3,contrast*.095))continue;
            const score=contrast-noise*1.5;
            if(score<=peak)continue;
            let dot=0,norm=0;
            for(let c=0;c<3;c++){
              const span=data[inAt+c]-data[outAt+c];
              dot+=span*(data[idx+c]-data[outAt+c]);norm+=span*span;
            }
            const alpha=dot/norm;
            if(alpha<-.15||alpha>1.15)continue;
            peak=score;
            bound=u+.5+dir*(.5-alpha-inset);
          }
          if(peak)estimates.push(bound);
        }
        if(estimates.length<rows*.75)return;
        estimates.sort((u,v)=>u-v);
        const mid=estimates[Math.floor(estimates.length/2)];
        if(estimates.filter(n=>Math.abs(n-mid)<=1.05).length<rows*.75)return;
        limits.push(mid);
      }
      if(Math.abs(limits[0]-limits[1])>1.2)return;
      const edge=Math.round((limits[0]+limits[1])/2);
      if(edge<1||edge>=w||Math.abs((anchor-edge)*dir-radius)>Math.max(5,k*.17))return;
      // Both central halves must be solid. Do not infer a rounded
      // button from an open curve or decorative pair of brackets.
      const reach=Math.max(2,Math.floor(k*.09));
      for(let d=-reach;d<=reach;d++){
        const u=dir>0?edge+reach:edge-reach-1;
        if(delta(index(u,Math.floor(a.v+radius)+d),face)>9)return;
      }
      // A rounded apex may occupy one more column with only partial
      // coverage. Include that ink only on a flat backing of the same
      // color on both sides of the tip, never across a touching seam.
      const u=dir>0?edge-1:edge,v=Math.floor(a.v+radius);
      if(u>=2&&u<=w-3){
        const outer=index(u-dir,v),tip=index(u,v),span=delta(outer,face);
        if(span>=48&&delta(tip,outer)>2&&delta(tip,outer)<=span*.13&&
           [-2,-1,1,2].every(n=>delta(index(u,v+n),outer)<=2&&delta(index(u-dir,v+n),outer)<=2)){
          let axis=0;
          for(let c=1;c<3;c++)if(Math.abs(data[face+c]-data[outer+c])>
            Math.abs(data[face+axis]-data[outer+axis]))axis=c;
          const amount=(data[tip+axis]-data[outer+axis])/(data[face+axis]-data[outer+axis]);
          if(amount>0&&[0,1,2].every(c=>Math.abs(data[tip+c]-data[outer+c]-
            amount*(data[face+c]-data[outer+c]))<=2))return edge-dir;
        }
      }
      return edge;
    }
    // A thin hollow pill on a photograph has no constant interior tone.
    // Trace the two semicircles from the ends of the parallel straight
    // strokes. A pair of horizontal rules alone is never a closed button.
    function trace(a,z){
      const height=z.v-a.v,radius=height*.5,mid=(a.v+z.v)*.5;
      if(height>74||a.q-a.l<height*.68||a.q-a.l>height*9||
        a.v<3||z.v>h-3||Math.abs(a.l-z.l)+Math.abs(a.q-z.q)>12)return;
      const tone=i=>(data[i]+data[i+1]*2+data[i+2])*.25;
      const ref=index((a.l+a.q)>>1,a.v),light=tone(ref)>127?1:-1;
      const base=ref+stride*(height-1);
      const solid=delta(ref,ref+stride*3)<10&&delta(base,base-stride*3)<10;
      const ridge=(u,v,dx,dy)=>{
        const point=t=>index(Math.floor(u+t*dx),Math.floor(v+t*dy));
        // Compare immediately inside and outside. A gradient need
        // not have the same color at the two ends of a capsule.
        if(solid)return delta(point(-2),point(-3))<10&&delta(point(1),point(-2))>16&&
          delta(point(-.5),point(.5))>=9;
        const at=t=>tone(point(t))*light;
        return Math.max(at(-1),at(-.5),at(0))>Math.max(at(-2.5),at(1.5))+12;
      };
      for(const sign of [-1,1]){
        let count=0;
        for(let k=1;k<12;k++)if(ridge(a.l+(a.q-a.l)*k/12,mid+sign*radius,0,sign))count++;
        if(count<9)return;
      }
      const ends=[];
      for(const sign of [-1,1]){
        let best=0,limit;
        const end=sign<0?(a.l+z.l)/2:(a.q+z.q)/2;
        for(let offset=-6;offset<=6;offset++){
          const boundary=Math.round(end+sign*radius)+offset;
          if(boundary<3||boundary>w-3)continue;
          const center=boundary-sign*radius;
          let hits=0;
          for(let k=-7;k<=7;k++){
            const dx=sign*Math.cos(k*Math.PI/16),dy=Math.sin(k*Math.PI/16);
            if(ridge(center+dx*radius,mid+dy*radius,dx,dy))hits++;
          }
          const quality=hits-Math.abs(offset)*.05;
          if(quality>best){best=quality;limit=boundary}
        }
        if(best<11.5)return;
        ends.push(limit);
      }
      // The strongest straight edge of a filled pill can describe its
      // interior. Expand one pixel only when a separate outer stroke
      // agrees in color on both rails and at both rounded ends.
      if(solid){
        const edge=index((a.l+a.q)>>1,a.v-1);
        const rim=(u,v,dx,dy)=>{
          const i=index(Math.floor(u),Math.floor(v));
          return delta(edge,i)<=10&&delta(i,i+4*dx+stride*dy)>=10&&
            delta(i,i-4*dx-stride*dy)>=9;
        };
        let rails=0,caps=0;
        for(const sign of [-1,1]){
          for(let k=2;k<=10;k++)if(rim(a.l+(a.q-a.l)*k/12,mid+sign*(radius+.5),0,sign))rails++;
          for(let k=-2;k<=2;k++)if(rim(sign<0?ends[0]-.5:ends[1]+.5,mid+k,sign,0))caps++;
        }
        if(rails>=16&&caps>=7)return {x:x+ends[0]-1,y:y+a.v-1,w:ends[1]-ends[0]+2,h:height+2,arc:true};
      }
      return {x:x+ends[0],y:y+a.v,w:ends[1]-ends[0],h:height,arc:true,outlined:!solid};
    }
    const rounded=[];
    let roundBudget=24,rampBudget=12;
    let budget=120;
    for(const a of starts){
      for(const z of ends){
        const height=z.v-a.v;
        if(height<21)continue;
        if(height>88)break;
        if(Math.max(Math.abs(z.l-a.l),Math.abs(z.q-a.q))>Math.max(5,height*.16)||
           Math.min(a.q-a.l,z.q-z.l)<height*.65)continue;
        const change=delta(index(Math.floor((a.l+a.q)/2),a.v),index(Math.floor((z.l+z.q)/2),z.v-1));
        if(change>55){
          // Limit this extra check to the local pointer window. Preserve
          // the original scan budget and the full-board contour list.
          if(outlines&&change<=84&&rampBudget>0&&a.q-a.l>=height*1.6){
            rampBudget--;
            const l=side(a,z,1),q=l==null?null:side(a,z,-1);
            const box=q!=null&&shadedFace({x,y,w,h,data},{x:x+l,y:y+a.v,w:q-l,h:height});
            if(box)outlines.push(box);
          }
          continue;
        }
        if(--budget<0)return [];
        if(outlines&&outlines.length<24){
          const rim=trace(a,z);
          if(rim&&!outlines.some(v=>similar(v,rim)))outlines.push(rim);
        }
        const l=side(a,z,1),q=side(a,z,-1);
        if(roundBudget>0&&(l==null||q==null||
           Math.min(a.l-l,q-a.q)>=height*.24)){
          roundBudget--;
          const left=shoulder(a,z,1),right=left==null?null:shoulder(a,z,-1);
          if(right!=null&&right-left>=height*1.55&&right-left<=height*10){
            const arc={x:x+left,y:y+a.v,w:right-left,h:height,tangent:true};
            const swatch=index(Math.floor((a.l+a.q)/2),a.v+2);
            arc.tone=[data[swatch],data[swatch+1],data[swatch+2]];
            if(!rounded.some(k=>similar(arc,k)))rounded.push(arc);
          }
        }
        if(Math.min(a.q-a.l,z.q-z.l)<33||l==null||q==null||q-l<height*1.09||q-l>height*10||
           Math.abs(a.l-l-(q-a.q))>Math.max(5,height*.14))continue;
        const box={x:l+x,y:a.v+y,w:q-l,h:height};
        if(!found.some(k=>similar(box,k)))found.push(box);
      }
    }
    // The strongest horizontal step can land one pixel inside a
    // fractional edge. Recover the extra row only between a quiet
    // exterior and the known face, including the ends of both curves.
    function fringe(o,v,side){
      const l=o.x-x,end=l+o.w,pad=Math.ceil(o.h/2),core=o.w-2*pad;
      if(core<9||v+side*2<0||v+side*2>=h)return 0;
      const base=index(l,v+side),mid=index(l+pad+(core>>1),v);
      const span=o.tone.map((z,k)=>z-data[base+k]),power=span.reduce((p,q)=>p+q*q,0);
      if(power<144)return 0;
      const cover=i=>span.reduce((p,q,k)=>p+q*(data[i+k]-data[base+k]),0)/power;
      const top=cover(mid);
      if(top<=.012||top>=.99||delta(mid,base)<2)return 0;
      let first=end,last=l;
      for(let u=l;u<end;u++){
        const i=index(u,v),a=cover(i);
        if(delta(index(u,v+side),base)>2||delta(index(u,v+2*side),base)>2||
           a<-.02||a>top+.04||span.some((q,k)=>Math.abs(data[i+k]-data[base+k]-q*a)>2))return 0;
        if(u>=l+pad+2&&u<end-pad-2&&delta(i,mid)>2)return 0;
        if(delta(i,base)>2){first=Math.min(first,u);last=u}
      }
      const lo=Math.max(2,pad-Math.ceil(Math.sqrt(2*o.h)));
      return last>=first&&first-l>=lo&&end-1-last>=lo&&Math.abs(first-l-(end-1-last))<=2?1:0;
    }
    // Ordinary buttons keep their existing bounds. Prefer the measured
    // tangent only for a pair with two matching curves at the seam.
    for(const o of rounded){
      if(!rounded.some(a=>touches(a,o)))continue;
      const top=fringe(o,o.y-y-1,-1),bottom=fringe(o,b(o)-y,1);
      const fitted=top||bottom?{...o,y:o.y-top,h:o.h+top+bottom}:o;
      const i=found.findIndex(a=>similar(a,o));
      if(i===-1)found.push(fitted);
      else found[i]=fitted;
    }
    return found;
  }
  function closed(crop,box){
    // A single opaque face can stand alone when all four sides agree.
    const {data,w}=crop,x=box.x-crop.x,y=box.y-crop.y;
    if(x<2||y<2||x+box.w>crop.w-2||y+box.h>crop.h-2)return false;
    const ix=(u,v)=>4*((v+y)*w+u+x),base=ix(2,2);
    const delta=i=>Math.max(Math.abs(data[i]-data[base]),Math.abs(data[i+1]-data[base+1]),
      Math.abs(data[i+2]-data[base+2]));
    for(const flip of [false,true])for(const direction of [-1,1]){
      const size=flip?box.w:box.h,length=flip?box.h:box.w;
      const at=(n,t)=>flip?ix(t,n):ix(n,t);
      const side=direction<0?0:size-1;
      let hits=0;
      for(let n=2;n<length-2;n++)if(delta(at(n,side))<=6&&delta(at(n,side-direction*2))<=6&&
          delta(at(n,side+direction))>=9)hits++;
      if(hits<(length-4)*.89)return false;
    }
    return true;
  }
  // Match two independent edge profiles to one vertical gradient.
  // A flat rail or a shadow by itself must never close a missing side.
  function shadedFace({x,y,w,h,data},box){
    const u=box.x-x,v=box.y-y;
    if(box.w<1.7*box.h||box.h<26||u<1||v<1||u+box.w>=w||v+box.h>=h)return;
    const at=(i,j)=>4*((v+j)*w+u+i);
    const start=at(box.w>>1,0),end=at(box.w>>1,box.h-1);
    const diff=(i,j)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
    const range=diff(start,end);
    if(range<12||range>84)return;
    for(let i=4;i<box.w-4;i++){
      if(diff(at(i,0),start)>4||diff(at(i,box.h-1),end)>4||
         diff(at(i,-1),start)<32||diff(at(i,box.h),end)<32)return;
    }
    for(let j=4;j<box.h-4;j++){
      const t=j/(box.h-1),base=at(0,j);
      for(let c=0;c<3;c++)if(Math.abs(data[base+c]-data[start+c]*(1-t)-data[end+c]*t)>4)return;
      for(let i=0;i<7;i++)if(diff(at(i,j),base)>4||diff(at(box.w-1-i,j),base)>4)return;
      if(diff(at(-1,j),base)<32||diff(at(box.w,j),base)<32)return;
    }
    return {...box,shaded:true};
  }
  // A photograph can show through a rectangular stroke. Verify every
  // edge, including the four corners, without testing for a solid center.
  function squareRim({data,x,y,w,h},box){
    const u=box.x-x,v=box.y-y;
    if(box.w<2*box.h||u<1||v<1||u+box.w>=w||v+box.h>=h)return;
    const at=(a,b)=>4*((v+b)*w+u+a),ref=at(box.w>>1,0);
    const diff=i=>Math.max(Math.abs(data[i]-data[ref]),Math.abs(data[i+1]-data[ref+1]),
      Math.abs(data[i+2]-data[ref+2]));
    let rimWidth=1;
    while(rimWidth<=3&&diff(at(box.w>>1,rimWidth))<=6)rimWidth++;
    if(rimWidth>3)return;
    for(const vertical of [false,true])for(const far of [false,true]){
      const span=vertical?box.h:box.w,depth=vertical?box.w:box.h;
      const pixel=(n,k)=>{const p=far?depth-1-k:k;return vertical?at(p,n):at(n,p)};
      let contrast=0;
      for(let n=0;n<span;n++){
        for(let k=0;k<rimWidth;k++)if(diff(pixel(n,k))>6)return;
        if(n>=rimWidth&&n<span-rimWidth&&diff(pixel(n,-1))>=28&&diff(pixel(n,rimWidth))>=28)contrast++;
      }
      if(contrast<(span-2*rimWidth)*.88)return;
    }
    return {...box,outlined:true,rimWidth};
  }
  // A pair of concentric straight frames can be the edges of one
  // rounded stroke. Verify each quarter arc before joining those frames.
  function corners(crop,box,frames){
    const other=frames.find(b=>b!==box&&b.x>box.x&&b.x<=box.x+3&&
      Math.max(Math.abs(b.y-box.y-(b.x-box.x)),Math.abs(r(box)-r(b)-(b.x-box.x)),
        Math.abs(box.h-b.h-2*(b.x-box.x)))<=1);
    if(!other)return;
    const {data,w}=crop,l=box.x-crop.x,t=box.y-crop.y,stroke=other.x-box.x;
    if(l<2||t<2||l+box.w>crop.w-2||t+box.h>crop.h-2)return;
    const value=(x,y)=>4*(Math.floor(y)*w+Math.floor(x));
    const ref=value(l+box.w*.5,t),diff=j=>Math.max(Math.abs(data[ref]-data[j]),
      Math.abs(data[ref+1]-data[j+1]),Math.abs(data[ref+2]-data[j+2]));
    let score=0,best;
    for(let radius=5;radius<=Math.min(32,box.h/2);radius++){
      let hits=0;
      for(const top of [-1,1])for(const left of [-1,1]){
        const u=l+(left<0?radius:box.w-radius),v=t+(top<0?radius:box.h-radius);
        let count=0;
        for(let k=1;k<=7;k++){
          const ix=d=>value(u+left*(radius-d)*Math.cos(k*Math.PI/16),v+top*(radius-d)*Math.sin(k*Math.PI/16));
          if(diff(ix(stroke/2))<=34&&diff(ix(stroke+1.8))>=52&&diff(ix(-1.6))>=52)count++;
        }
        if(count>=5)hits+=count;
      }
      if(hits>=23&&hits>score){score=hits;best=radius}
    }
    if(best)return {...box,arc:true,outlined:true,corner:best,rimWidth:stroke};
  }
  // Use the word geometry only as independent evidence inside a measured
  // control. Never feed these single-click hints into the full-board scan.
  function local(crop,labels){
    if(!crop||!labels.length||labels.length>96)return [];
    const curves=[],straight=scan(crop,curves),hits=[];
    for(const box of curves.concat(straight)){
      if(box.tangent||box.w<box.h*1.42||hits.some(t=>similar(t,box)))continue;
      const body=labels.filter(o=>cx(o)>box.x&&cx(o)<r(box)&&cy(o)>box.y&&cy(o)<b(box));
      if(!body.length||body.length>10||body.some(o=>o.x<box.x-1||r(o)>r(box)+1||
         Math.abs(cy(o)-cy(box))>box.h*.2))continue;
      const top=Math.min(...body.map(o=>o.y)),bottom=Math.max(...body.map(b));
      const l=Math.min(...body.map(o=>o.x)),right=Math.max(...body.map(r));
      if(top<box.y||bottom>b(box)||bottom-top>box.h*.73||
         Math.abs((top+bottom)/2-cy(box))>Math.max(4,box.h*.145)||
         Math.abs((l+right)/2-cx(box))>Math.max(4,box.w*.08)||
         right-l<box.w*.12||right-l>box.w*.96)continue;
      const face=box.arc||box.shaded?box:corners(crop,box,straight)||squareRim(crop,box)||shadedFace(crop,box)||box;
      hits.push({...face,kind:'button',unit:'control',name:'Button',measuredFrame:true,
        rounded:!!face.arc,closed:face.arc||face.outlined||face.shaded||closed(crop,face),label:{x:l,y:top,w:right-l,h:bottom-top}});
    }
    return hits;
  }
  function frames(words,sample,width,height){
    if(width<62||height<32||!words.length||words.length>680)return [];
    const labels=words.filter(o=>o.photo==='word'&&o.w>=7&&o.w<350&&o.h>=7&&o.h<=38);
    if(labels.length<2||labels.length>260)return [];
    // Reuse overlapping bands. A dense screenshot never causes a
    // full-resolution sweep for every word.
    const panels=[],tiles=[],remaining=[];
    const cropW=Math.min(width,700),cropH=Math.min(height,154);
    let budget=860000;
    for(const a of labels.slice().sort((a,z)=>a.y-z.y||a.x-z.x)){
      if(tiles.some(t=>(!t.x||t.x+100<=a.x)&&(r(t)===width||r(t)-100>=r(a))&&
        (!t.y||t.y+36<=a.y)&&(b(t)===height||b(t)-36>=b(a))))continue;
      const x=Math.max(0,Math.min(width-cropW,Math.floor(cx(a)-cropW*.42)));
      const y=Math.max(0,Math.min(height-cropH,Math.floor(cy(a)-cropH*.46)));
      if(tiles.length>=12||budget<cropW*cropH){remaining.push(a);continue}
      budget-=cropW*cropH;
      const tile={x,y,w:cropW,h:cropH},crop=sample(tile);
      tiles.push(tile);
      if(!crop)continue;
      for(const box of scan(crop)){
        if(panels.length>=64)break;
        if(panels.some(v=>similar(v,box)))continue;
        const body=labels.filter(o=>cx(o)>box.x&&cx(o)<r(box)&&cy(o)>box.y&&cy(o)<b(box));
        if(!body.length||body.length>10||body.some(o=>o.x<box.x-1||r(o)>r(box)+1||
          o.y<box.y-1||b(o)>b(box)+1||o.h>box.h*.86))continue;
        const top=Math.min(...body.map(o=>o.y)),bottom=Math.max(...body.map(b));
        const l=Math.min(...body.map(o=>o.x)),right=Math.max(...body.map(r));
        if(Math.abs((top+bottom)/2-cy(box))>Math.max(4,box.h*.145)||
           Math.abs((l+right)/2-cx(box))>Math.max(7,box.w*.2)||
           right-l<box.w*.12||right-l>box.w*.96)continue;
        panels.push(box);
      }
    }
    // Some labels at the bottom of a dense capture never get a full
    // tile. Spend only the unspent pixels on short rows. The independent
    // worker can see the whole row as a single wide shape here.
    if(remaining.length>=2&&budget>0){
      const anchors=remaining.map(({x,y,w,h})=>({x,y,w,h,kind:'text'}));
      for(const face of refineRows(anchors,sample,width,height,budget)){
        if(face.tangent&&panels.length<64&&!panels.some(v=>similar(v,face)))panels.push(face);
      }
    }
    // An adjacent face or a separate, centered action must corroborate
    // the border. A panel enclosing multiple actions is not a peer.
    const candidates=panels.filter(o=>!panels.some(t=>t!==o&&t.w>=o.w&&t.h>=o.h&&
      t.x<=o.x&&t.y<=o.y&&r(t)>=r(o)&&b(t)>=b(o)&&t.w-o.w<=7&&t.h-o.h<=7));
    return candidates.filter(o=>{
      if(candidates.some(a=>{
        if(a===o)return false;
        const gapX=Math.max(a.x-r(o),o.x-r(a)),gapY=Math.max(a.y-b(o),o.y-b(a));
        if(o.tangent&&a.tangent&&touches(a,o))return true;
        if(o.tangent||a.tangent)return false;
        if(gapX>=3&&gapX<Math.max(a.h,o.h)*1.8&&Math.abs(cy(a)-cy(o))<=4&&
            Math.abs(a.h-o.h)<=Math.max(5,Math.min(a.h,o.h)*.24))return true;
        return gapY>=3&&gapY<=38&&Math.abs(cx(a)-cx(o))<=5&&
          Math.abs(a.w-o.w)<Math.max(6,Math.min(a.w,o.w)*.12)&&Math.max(a.h,o.h)<=Math.min(a.h,o.h)*1.7;
      }))return true;
      if(o.tangent||o.w>300||o.h>72||o.w<o.h*1.65)return false;
      const others=labels.filter(a=>Math.abs(cy(a)-cy(o))<=5&&a.h<o.h*.72&&
        Math.max(a.x-r(o),o.x-r(a))>=10&&Math.max(a.x-r(o),o.x-r(a))<=o.h*2.5);
      return others.some(a=>a.line&&a.line.w>a.w&&a.line.w<=190&&a.line.h<=o.h*.78);
    }).map(a=>control(a,candidates));
  }
  function control(a,candidates){
    const button={...a,kind:'button',name:'Button',unit:'control',measuredFrame:true};
    if(a.tangent){
      const seam={};
      for(const p of candidates){
        if(!p.tangent||!touches(a,p))continue;
        const right=p.x>a.x;
        seam[right?'right':'left']={gap:right?p.x-r(a):a.x-r(p),dy:p.y-a.y,height:p.h,tone:p.tone};
      }
      button.seam=seam;
    }
    return button;
  }
  // A text recognizer can miss the ink on a joined control. Locate a
  // compact line inside the independently measured face. Leave the
  // replacement blank when there is no transcription.
  function labelInk({data,w,x,y},a){
    const dx=a.x-x,dy=a.y-y,mx=Math.ceil(.24*a.h),my=Math.ceil(.15*a.h);
    let l=a.w,t=a.h,right=-1,end=-1,groups=0,previous=false,count=0;
    for(let u=mx;u<a.w-mx;u++){
      let ink=false;
      for(let v=my;v<a.h-my;v++){
        const i=4*((dy+v)*w+dx+u);
        if(Math.max(Math.abs(data[i]-a.tone[0]),Math.abs(data[i+1]-a.tone[1]),Math.abs(data[i+2]-a.tone[2]))<9)continue;
        t=Math.min(v,t);end=Math.max(v,end);ink=true;count++;
      }
      if(ink){
        if(!previous)groups++;
        l=Math.min(l,u);right=u;
      }
      previous=ink;
    }
    const width=right-l+1,height=end-t+1;
    if(groups<2||l<=mx||right>=a.w-mx-1||t<=my||end>=a.h-my-1||
      width<Math.max(.62*a.h,height*1.65)||height<a.h*.19||height>a.h*.6||
      Math.abs(l+right+1-a.w)>a.w*.2||Math.abs(t+end+1-a.h)>a.h*.24||
      count<width*height*.12||count>width*height*.72)return;
    return {x:a.x+l,y:a.y+t,w:width,h:height,photo:'word',kind:'text',name:'Label'};
  }
  // The broad OCR scan may run out of tiles before the bottom of a
  // dense capture. Use the independent region scan to locate small
  // strips worth checking once. Never split boxes at a guessed midpoint.
  function refineRows(regions,sample,width,height,pixels=120000){
    if(regions.length<2||regions.length>240)return regions;
    const buttons=regions.filter(a=>a.kind==='button');
    const rough=buttons.filter(a=>a.unit==='control'&&!a.measuredFrame&&!a.surface&&!a.track&&
      !a.segment&&!a.background&&!a.label&&!a.clipped&&a.h>=19&&a.h<=92&&a.w>=1.4*a.h);
    const text=regions.filter(a=>a.kind==='text'&&a.h>=7&&a.h<=36&&a.w>=9&&a.w<=224&&
      !buttons.some(p=>p.x<=cx(a)&&cx(a)<r(p)&&p.y<=cy(a)&&cy(a)<b(p)));
    const replace=new Map(),extra=[];
    let budget=Math.min(120000,pixels),crops=6;
    for(const anchors of [rough,text]){
      const ink=anchors===text;
      const rows=[];
      for(const a of anchors.sort((u,v)=>u.x-v.x)){
        const row=rows.find(items=>{
          const first=items[0],gap=a.x-r(items[items.length-1]);
          return Math.abs(cy(a)-cy(first))<=3&&Math.abs(a.h-first.h)<=3&&
            (ink?gap>=12&&gap<=110:gap>=-4&&gap<=2);
        });
        if(row)row.push(a);else rows.push([a]);
      }
      // Prefer small clusters of actions to long lines of body text.
      rows.sort((a,z)=>a.length-z.length||z[0].y-a[0].y);
      for(const row of rows){
        if(!crops)break;
        if(row.length<2||row.length>10)continue;
        const first=row[0],last=row[row.length-1];
        const pad=ink?Math.max(48,first.h*4):6,dy=ink?Math.max(26,first.h*2):6;
        const x=Math.max(0,first.x-pad),y=Math.max(0,Math.min(...row.map(o=>o.y))-dy);
        const w=Math.min(width,r(last)+pad)-x,h=Math.min(height,Math.max(...row.map(b))+dy)-y;
        if(w*h>budget)continue;
        crops--;budget-=w*h;
        const strip=sample({x,y,w,h});
        if(!strip)continue;
        const faces=scan(strip).filter(o=>o.tangent);
        const matched=row.map(a=>faces.find(o=>ink?
          a.x>=o.x&&r(a)<=r(o)&&a.h<=o.h*.76&&a.w>=o.w*.12&&
          Math.abs(cx(a)-cx(o))<=Math.max(5,o.w*.12)&&Math.abs(cy(a)-cy(o))<=Math.max(3,o.h*.14):
          Math.max(Math.abs(o.x-a.x),Math.abs(r(o)-r(a)),Math.abs(o.y-a.y),Math.abs(b(o)-b(a)))<=3));
        // Require evidence for the full sequence, including the two
        // curved ends around every seam. Keep the original labels for Inside.
        if(matched.some((o,i)=>!o||i&&!touches(o,matched[i-1])))continue;
        if(ink&&matched.some(o=>buttons.concat(extra).some(p=>
          p.x<r(o)&&o.x<r(p)&&p.y<b(o)&&o.y<b(p))))continue;
        matched.forEach((o,i)=>{
          const measured=control(o,matched),label=labelInk(strip,o);
          if(label)measured.label=label;
          if(ink)extra.push(measured);else replace.set(row[i],measured);
        });
      }
    }
    return replace.size||extra.length?regions.map(a=>replace.get(a)||a).concat(extra):regions;
  }
  // Preserve different fill colors across a pill / menu seam. Only
  // collect the inner colors here. The full-size ring check below is
  // still required for each control before replacing its background.
  function menuSeam(a,z,sample){
    if(!touches(a,z)||!a.arc||!a.closed||a.outlined||a.corner||
       z.signal!=='disk'||z.w!==z.h||z.ring||z.halo||z.kind!=='button')return;
    const fill=o=>{
      const tile=sample(o);
      if(!tile)return;
      const {w,h,data}=tile;
      const swatch=(u,v)=>4*(Math.floor(v)*w+Math.floor(u));
      const at=swatch(w/2,2),tone=[data[at],data[at+1],data[at+2]];
      const rad=h/2;
      for(let k=0;k<32;k++){
        const angle=k*Math.PI/16,dx=Math.cos(angle),dy=Math.sin(angle);
        const u=(dx<0?rad:w-rad)+(rad-2.5)*dx,v=rad+(rad-2.5)*dy;
        const j=swatch(u,v);
        if(data[j+3]!==255||tone.some((value,c)=>Math.abs(data[j+c]-value)>2))return;
      }
      return {...o,tone,tangent:true,measuredFrame:true};
    };
    const pill=fill(a),icon=fill(z);
    if(!pill||!icon)return;
    pill.seam=control(pill,[icon]).seam;
    icon.seam=control(icon,[pill]).seam;
    return [pill,icon];
  }
  // Moving a pill next to another pill can be safe on a perfectly flat
  // backdrop. Validate two full exterior rings. Only a measured neighboring
  // arc may interrupt them, and its pixels must agree with its own fill.
  function flatSeam(data,w,h,scale,seam){
    if(!seam||!(seam.left||seam.right)||w<h||h<20||data.length!==4*(w+4)*(h+4))return;
    const base=[data[0],data[1],data[2]];
    const at=(u,v)=>4*((v+2)*(w+4)+u+2);
    const same=(i,t)=>data[i+3]===255&&Math.abs(data[i]-t[0])<=2&&
      Math.abs(data[i+1]-t[1])<=2&&Math.abs(data[i+2]-t[2])<=2;
    for(let i=1;i<=2;i++){
      for(let u=-2;u<w+2;u++){
        if(!same(at(u,-i),base)||!same(at(u,h+i-1),base))return;
      }
      for(const right of [false,true]){
        const neighbor=right?seam.right:seam.left;
        const u=right?w+i-1:-i;
        for(let v=0;v<h;v++){
          const j=at(u,v);
          if(!neighbor){if(!same(j,base))return;continue}
          const {tone,gap,dy,height}=neighbor;
          const r=height*scale/2;
          const edge=Math.hypot(r+gap*scale-i+.5,v+.5-r-dy*scale)-r;
          if(edge>=1){if(!same(j,base))return;continue}
          if(edge<=-1){if(!same(j,tone))return;continue}
          if(same(j,base)||same(j,tone))continue;
          // Only antialiased mixtures of the two known colors belong here.
          if(data[j+3]!==255)return;
          let axis=0;
          for(let k=1;k<3;k++)if(Math.abs(tone[k]-base[k])>Math.abs(tone[axis]-base[axis]))axis=k;
          const d=tone[axis]-base[axis];
          if(Math.abs(d)<8)return;
          const alpha=(data[j+axis]-base[axis])/d;
          if(alpha<-.05||alpha>1.05)return;
          for(let k=0;k<3;k++)if(Math.abs(data[j+k]-base[k]-alpha*(tone[k]-base[k]))>4)return;
        }
      }
    }
    return base;
  }
  // A verified flat surround lets us undo the source compositing at
  // the curved boundary. Leave the interior alone, including letters
  // that happen to match the original background.
  function unblendRim(pixels,w,h,s,base,tone){
    if(!tone||tone.length!==3||w<h||h<20||pixels.length!==w*h*4||s<1||s>4)return;
    const span=tone.map((v,c)=>v-base[c]),power=span.reduce((sum,d)=>sum+d*d,0);
    if(power<81)return;
    const r=h/2,band=Math.max(1.5,s);
    // Collect first so an unexpected stroke cannot leave half a rim edited.
    const edge=[];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const z=Math.hypot(Math.max(0,r-x-.5,x+.5-w+r),y+.5-r)-r;
      if(z< -band)continue;
      const i=(y*w+x)*4;
      if(pixels[i+3]!==255)return;
      let dot=0;
      for(let c=0;c<3;c++)dot+=(pixels[i+c]-base[c])*span[c];
      const alpha=Math.max(0,Math.min(1,dot/power));
      for(let c=0;c<3;c++)if(Math.abs(pixels[i+c]-base[c]-span[c]*alpha)>3)return;
      if(z>band&&alpha>.1)return;
      if(alpha<1)edge.push(i,alpha);
    }
    for(let j=0;j<edge.length;j+=2){
      const i=edge[j];
      for(let c=0;c<3;c++)pixels[i+c]=tone[c];
      pixels[i+3]=Math.round(255*edge[j+1]);
    }
    return true;
  }
  // For detached copies, the source photo can be unknowable even
  // when both arcs of a rounded button are independently measured.
  function clipCopy(a,pixels,w,h){
    const seam=a.tangent&&a.measuredFrame&&(a.seam?.left||a.seam?.right);
    const round=a.rounded&&(a.measuredFrame&&a.arc||a.unit==='icon'&&a.signal==='disk');
    if(!(seam||round)||a.kind!=='button'||a.manual||a.correction||a.background||a.surface||
       !Number.isInteger(w)||!Number.isInteger(h)||w<h||h<20||h>512||
       w*h>1600000||pixels.length!==w*h*4)return;
    return capsule(pixels,w,h,a.corner&&a.corner*w/a.w);
  }
  function capsule(pixels,w,h,r=h/2){
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<h||h<20||h>512||
       w*h>1600000||pixels.length!==w*h*4)return;
    if(!Number.isFinite(r)||r<3||r>h/2)return;
    // Keep the lettering and central strip byte-for-byte. For partial
    // coverage use the nearby interior color instead of the old photo.
    for(const right of [false,true]){
      const cx=right?w-r:r;
      for(let v=0;v<h;v++)for(let i=0;i<Math.floor(r);i++){
        const cy=Math.max(r,Math.min(h-r,v+.5)),u=right?w-1-i:i,dx=u+.5-cx,dy=v+.5-cy;
        const d=Math.hypot(dx,dy),p=4*(v*w+u);
        if(d<=r-.75)break;
        if(d>=r+.75){pixels[p+3]=0;continue}
        let hits=0;
        for(let y=-.4375;y<.5;y+=.125)for(let x=-.4375;x<.5;x+=.125){
          if((dx+x)**2+(dy+y)**2<=r*r)hits++;
        }
        if(hits<64){
          if(hits){
            const k=(r-2)/d;
            const j=4*(Math.floor(cy+dy*k)*w+Math.floor(cx+dx*k));
            if(pixels[j+3]===255)for(let c=0;c<3;c++)pixels[p+c]=pixels[j+c];
          }
          pixels[p+3]=Math.round(pixels[p+3]*hits/64);
        }
      }
    }
    return true;
  }
  return Object.freeze({scan,frames,refineRows,local,menuSeam,flatSeam,unblendRim,clipCopy,capsule});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteFaces;
