'use strict';
// A studio photograph can have several surfaces behind one silhouette.
// Infer a wall/floor join only from lines measured on BOTH sides. Keep the
// measurements in image pixels, independent of the viewport and object pose.
function makeAnteRoom(){
  const bound=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const mix=(a,b,t)=>a+(b-a)*t;
  function ease(t){t=bound(t,0,1);return t*t*(3-2*t)}
  function fit(list){
    const n=list.length;
    let x=0,y=0,xx=0,xy=0;
    for(const [u,v]of list){x+=u;y+=v;xx+=u*u;xy+=u*v}
    const m=(n*xy-x*y)/(n*xx-x*x||1);
    return [(y-m*x)/n,m];
  }
  function line(left,right,tolerance,maxSlope,min){
    let best,score=0;
    for(const [x,y]of left)for(const [u,v]of right){
      const m=(v-y)/(u-x);
      if(!Number.isFinite(m)||Math.abs(m)>maxSlope)continue;
      const near=([a,b])=>Math.abs(b-y-m*(a-x))<tolerance;
      const a=left.filter(near),b=right.filter(near);
      const strength=Math.min(a.length,b.length)*3+a.length+b.length;
      if(Math.min(a.length,b.length)>=min&&strength>score){
        const candidate=fit(a.concat(b));
        if(Math.abs(candidate[1])<=maxSlope){best=candidate;score=strength}
      }
    }
    return best;
  }
  function infer({data:d,width:W,height:H},[l,t,w,h]){
    const r=l+w,unit=Math.max(1,Math.round(W/1300));
    if(w<210||h<72||w<W*.27||w/h<1.27||w/h>6||t<30||l<22||r>W-22||
       t+h>H-20||w*h>4500000)return;
    const luminance=(x,y)=>{
      const k=4*(y*W+x);return (d[k]+d[k+1]*2+d[k+2])/4;
    };
    const spread=4*unit,span=7*unit;
    function side(start,end){
      const rows=[];
      for(let i=0;i<18;i++){
        const x=Math.round(mix(start,end,(i+.5)/18));
        if(x<spread||x+spread>=W)continue;
        let best=.31,peak;
        for(let y=Math.ceil(t+h*.32);y<Math.min(H-span,t+h*.84);y++){
          let mid=0,top=0,low=0;
          for(let j=x-spread;j<=x+spread;j+=unit){
            mid+=luminance(j,y);top+=luminance(j,y-span);low+=luminance(j,y+span);
          }
          const strength=(Math.min(top,low)-mid)/(45+mid*.1);
          if(strength>best){best=strength;peak=y}
        }
        if(peak)rows.push([x,peak]);
      }
      return rows;
    }
    const left=side(Math.max(spread,l-w*.27),l-2*spread),right=side(r+2*spread,Math.min(r+w*.27,W-spread-1));
    const floor=line(left,right,3*unit,.24,9);
    if(!floor||floor[0]+floor[1]*(l+w*.5)<t||floor[0]+floor[1]*(l+w*.5)>t+h)return;
    // Look above the subject for two adjacent wall panels. Disregard
    // isolated type and specular highlights that end after a few rows.
    const split=[[],[]],from=Math.max(4,t-Math.round(.5*h)),to=t-5;
    for(let i=0;i<26;i++){
      const y=Math.round(mix(from,to,i/25));
      let best=46,x0;
      for(let x=Math.round(l+.12*w);x<r-.12*w;x++){
        const k=4*(y*W+x),a=4*unit;
        let st=0;
        for(let c=0;c<3;c++)st+=Math.abs(d[k+c+a]-d[k+c-a])+.4*Math.abs(d[k+c+3*a]-d[k+c-3*a]);
        if(st>best){best=st;x0=x}
      }
      if(x0)split[+(i>=13)].push([y,x0]);
    }
    const joint=line(split[0],split[1],2.5*unit,.6,9);
    return {floor,...(joint?{joint}:{}),box:[l,t,w,h]};
  }
  // A nearby independent word can run through cast shadow or touch a
  // silhouette. Separate only a consistent ink color over a contrasting base.
  // The glyphs must remain in the same page coordinates after the object moves.
  function lettering({data:d,width:W,height:H},regions){
    const layer=new Uint8ClampedArray(d.length);
    for(const [l,t,w,h] of regions){
      const hist=new Map(),border=[0,0,0];
      if(l<0||t<0||l+w>W||t+h>H||w<4||h<5||w*h>600000)continue;
      let samples=0;
      for(let y=t;y<t+h;y++)for(let x=l;x<l+w;x++){
        const i=(y*W+x)*4;
        const onBorder=y===t||y===t+h-1||x===l||x===l+w-1;
        if(onBorder){
          for(let k=0;k<3;k++)border[k]+=d[i+k];
          samples++;
        }
        const color=(d[i]>>3)*1024+(d[i+1]>>3)*32+(d[i+2]>>3);
        let ent=hist.get(color);
        if(!ent){ent=[0,0,0,0,0];hist.set(color,ent)}
        if(onBorder)ent[4]++;
        for(let k=0;k<3;k++)ent[k]+=d[i+k];ent[3]++;
      }
      for(let k=0;k<3;k++)border[k]/=samples;
      let score=0,ink;
      for(const ent of hist.values()){
        if(ent[3]<w*h*.009||ent[3]>w*h*.58||ent[4]/samples>Math.max(.09,ent[3]/(w*h)*.66))continue;
        const col=ent.slice(0,3).map(v=>Math.round(v/ent[3]));
        const delta=Math.hypot(...col.map((v,i)=>v-border[i]));
        if(delta<66||ent[3]*delta<=score)continue;
        score=ent[3]*delta;ink=col;
      }
      if(!ink)continue;
      const radius=Math.max(2,Math.round(h*.1));
      const hi=ink.indexOf(Math.max(...ink)),lo=ink.indexOf(Math.min(...ink));
      const contrast=ink[hi]-ink[lo],base=border[hi]-border[lo];
      for(let y=t;y<t+h;y++)for(let x=l;x<l+w;x++){
        const i=4*(y*W+x);
        const diff=Math.max(Math.abs(d[i]-ink[0]),Math.abs(d[i+1]-ink[1]),Math.abs(d[i+2]-ink[2]));
        let alpha=1;
        if(diff>5){
          // Only solve the transition pixels immediately adjacent to ink.
          let near=false;
          for(let v=Math.max(t,y-2);!near&&v<Math.min(t+h,y+3);v++){
            for(let u=Math.max(l,x-2);u<Math.min(l+w,x+3);u++){
              const j=4*(v*W+u);
              if(Math.abs(d[j]-ink[0])+Math.abs(d[j+1]-ink[1])+Math.abs(d[j+2]-ink[2])<28){near=true;break}
            }
          }
          if(!near)continue;
          let low=1e9,a=0;
          for(const [u,v]of [[-radius,0],[radius,0],[0,-radius],[0,radius],[-2,-2],[2,2],[-2,2],[2,-2]]){
            const j=4*(bound(y+v,0,H-1)*W+bound(x+u,0,W-1));
            const dr=ink[0]-d[j],dg=ink[1]-d[j+1],db=ink[2]-d[j+2],norm=dr*dr+dg*dg+db*db;
            if(norm<2800)continue;
            const f=bound(((d[i]-d[j])*dr+(d[i+1]-d[j+1])*dg+(d[i+2]-d[j+2])*db)/norm,0,1);
            const err=(d[j]+f*dr-d[i])**2+(d[j+1]+f*dg-d[i+1])**2+(d[j+2]+f*db-d[i+2])**2;
            if(err<low){low=err;a=f}
          }
          // Chroma remains a stable signal over changes in floor light.
          // Reject weak fringe guesses on a nearly neutral background.
          if(contrast>120&&contrast-base>100){
            // Repeated subpixel edge colors can be mistaken for their own
            // backing. Recover coverage relative to nearby *non-ink* samples.
            const paper=[];
            for(let v=-radius;v<=radius;v+=radius)for(let u=-radius;u<=radius;u+=radius){
              if(!u&&!v)continue;
              const j=4*(bound(y+v,0,H-1)*W+bound(x+u,0,W-1));
              const shade=d[j+hi]-d[j+lo];
              if(shade<base+.20*(contrast-base))paper.push(shade);
            }
            paper.sort((a,b)=>a-b);
            const local=paper.length?paper[paper.length>>1]:base;
            const purity=bound((d[i+hi]-d[i+lo]-local)/(contrast-local),0,1);
            if(purity<.04||low>1000&&purity<.2)continue;
            a=purity;
          }else if(low>370||a<.025)continue;
          alpha=a;
        }
        for(let k=0;k<3;k++)layer[i+k]=alpha===1?d[i+k]:ink[k];
        layer[i+3]=255*alpha;
      }
    }
    return layer;
  }
  // Summed-area masks give constant-time feathering even on a Retina capture.
  function extent({x,y,w,h,mask}){
    const n=w+1,sums=new Uint32Array(n*(h+1));
    for(let v=0;v<h;v++){
      let row=0;
      for(let u=0;u<w;u++){
        row+=mask[v*w+u];sums[(v+1)*n+u+1]=sums[v*n+u+1]+row;
      }
    }
    return (u,v,r)=>{
      const a=bound(u-x-r,0,w),b=bound(u-x+r+1,0,w),c=bound(v-y-r,0,h)*n,e=bound(v-y+r+1,0,h)*n;
      return sums[b+e]-sums[b+c]-sums[a+e]+sums[a+c];
    };
  }
  // Fit a low-frequency field and borrow high frequencies independently.
  // Skip known lettering and the masked object when sampling the room.
  // Match texture through several scanlines. A reliable direction keeps
  // slats and fine grain continuous when the camera sees a wall at an angle.
  function flow({data:d,width:W},x0,x1,y,band,step){
    const l=Math.ceil(x0+6*step),r=Math.floor(x1-6*step);
    if(r-l<45||band<16)return;
    const gap=Math.max(3,Math.round(step*4));
    const tone=(x,y)=>{
      const k=(y*W+x)*4;
      return .25*(d[k]+2*d[k+1]+d[k+2]);
    };
    let xx=0,xy=0,yy=0,total=0;
    for(let v=y-band+gap;v<=y-gap;v+=gap)for(let u=l;u<r;u+=step){
      const dx=(tone(u+step,v)-tone(u-step,v))*.5;
      const dy=(tone(u,v+gap)-tone(u,v-gap))*.5;
      xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;total++;
    }
    if(xx<9*total||yy<.3*total||xy*xy<xx*yy*.36)return;
    // Search subpixel shifts within a single period. Use linear interpolation.
    const loss=[];
    for(let j=-16;j<=16;j++){
      const delta=j*step/16,u0=Math.floor(delta),f=delta-u0;
      let diff=0;
      for(let v=y-band;v<=y-gap;v+=gap)for(let u=l;u<r;u+=3*step){
        const z=mix(tone(u+u0,v+gap),tone(u+u0+1,v+gap),f);
        diff+=Math.abs(tone(u,v)-z);
      }
      loss.push([diff,delta/gap]);
    }
    const [first,second]=loss.sort((a,b)=>a[0]-b[0]);
    return first[1]*.75+second[1]*.25;
  }
  // Bleed a smooth correction inward from observed boundaries. Work on
  // separate panels. A bright wall should never contaminate the dark one.
  function settle(picture,out,labels,area,join,joint,scale){
    const {data:d,width:W}=picture,[left,top,right,bottom]=area;
    const stride=Math.max(4,Math.round(scale*7)),cols=Math.ceil((right-left)/stride)+2;
    const rows=Math.ceil((bottom-top)/stride)+2,plane=cols*rows;
    let work=new Float32Array(plane*4),next=new Float32Array(work.length);
    const panel=new Uint8Array(plane);
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      const u=left+Math.floor((x-.5)*stride),v=top+Math.floor((y-.5)*stride);
      panel[y*cols+x]=v>join(u)?2:+(u>joint(v));
    }
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
      const i=4*(W*y+x),alpha=out[i+3];
      if(alpha<12||alpha>228||labels[i+3]||Math.abs(y-join(x))<stride||Math.abs(x-joint(y))<stride)continue;
      const j=(1+Math.floor((y-top)/stride))*cols+1+Math.floor((x-left)/stride);
      if(panel[j]===2)continue;
      const k=j*4;
      for(let c=0;c<3;c++)work[k+c]+=bound(d[i+c]-out[i+c],-32,32);work[k+3]++;
    }
    for(let k=0;k<work.length;k+=4)if(work[k+3]){
      for(let c=0;c<3;c++)work[k+c]/=work[k+3];
    }
    const edge=work.slice();
    for(let round=0;round<29;round++){
      for(let y=1;y<rows-1;y++)for(let x=1;x<cols-1;x++){
        const j=y*cols+x,k=j*4;
        if(panel[j]===2)continue;
        const pin=Math.min(1,edge[k+3]/5);
        for(let c=0;c<3;c++){
          let sum=0,count=.024;
          for(let p of [j-1,j+1,j-cols,j+cols])if(panel[j]===panel[p]){sum+=work[4*p+c];count++}
          next[k+c]=mix(sum/count,edge[k+c],pin);
        }
      }
      const tmp=work;work=next;next=tmp;
    }
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
      const i=(W*y+x)*4;
      if(!out[i+3]||y>=join(x))continue;
      const u=.5+(x-left)/stride,v=.5+(y-top)/stride,j=Math.floor(u),k=Math.floor(v),p=(k*cols+j)*4;
      const w=ease((join(x)-y)/stride)*ease(Math.abs(x-joint(y))/stride);
      for(let c=0;c<3;c++){
        const a=p+c,b=a+4*cols;
        out[i+c]+=w*mix(mix(work[a],work[a+4],u-j),mix(work[b],work[b+4],u-j),v-k);
      }
    }
  }
  function restore(image,plan,cut,labels){
    const {data:d,width:W,height:H}=image,{floor:[y0,m],joint,box:[l,t,w,h]}=plan;
    const result=new Uint8ClampedArray(d.length),r=l+w,b=t+h;
    const floor=x=>y0+m*x;
    const sx=y=>joint?joint[0]+joint[1]*y:W;
    const count=extent(cut),radius=Math.max(5,Math.ceil(w*.022));
    const low=Math.max(0,Math.floor(l-w*.23)),high=Math.min(W,Math.ceil(r+w*.1));
    const top=Math.max(0,Math.floor(t-2*radius)),bottom=Math.min(H,Math.ceil(b+.24*h));
    const step=Math.max(1,Math.round(w/700)),scale=Math.max(1,w/870);
    const depths=new Float32Array(W),under=new Float32Array(W);
    for(let x=cut.x;x<cut.x+cut.w;x++){
      for(let j=cut.h-1;j>=0;j--)if(cut.mask[j*cut.w+x-cut.x]){
        depths[x]=Math.max(0,cut.y+j-floor(x));break;
      }
    }
    let deepest=0;
    for(let x=low;x<high;x++){
      let mx=0;
      for(let u=Math.max(0,x-Math.ceil(.07*w));u<Math.min(W,x+.07*w);u+=step)mx=Math.max(mx,depths[u]);
      under[x]=mx;deepest=Math.max(deepest,mx);
    }
    // A smooth support slightly larger than the visible lower profile
    // replaces the cast shadow, without making a rectangular patch.
    const support=new Float32Array(W);
    for(let x=low;x<high;x++){
      let n=0,value=0;
      for(let u=Math.max(low,x-Math.round(w*.07));u<Math.min(high,x+w*.07);u+=step){
        value+=under[u];n++;
      }
      support[x]=Math.max(value/n,Math.min(under[x],deepest*.54),deepest*.48);
    }
    const index=(x,y)=>4*(bound(Math.round(y),0,H-1)*W+bound(Math.round(x),0,W-1));
    const anchor=bound(Math.round(t-.04*h),5,H-2);
    const band=bound(Math.round(.21*h),3,anchor-1);
    const shift=Math.round(scale*2);
    const wallSide=(x0,y)=>{
      const a=[0,0,0];
      let num=0;
      for(let dx=-shift*2;dx<=shift*2;dx+=step){
        const i=index(x0+dx,y);
        if(labels[i+3])continue;
        for(let k=0;k<3;k++)a[k]+=d[i+k];
        num++;
      }
      return a.map(v=>v/Math.max(1,num));
    };
    // Floor shading along the two uncovered margins. Sampling parallel
    // to the join keeps converging lines intact across the hidden area.
    const maxZ=Math.ceil(Math.max(0,bottom-Math.min(floor(low),floor(high))))+20;
    function side(x){
      const out=new Float32Array(maxZ*3);
      for(let z=0;z<maxZ;z++){
        let weight=0;
        const space=Math.max(4,Math.min(Math.round(.032*w),x,W-1-x));
        for(let u=x-space;u<=x+space;u+=step*2){
          for(let v=-shift;v<=shift;v+=step){
            const i=index(u,floor(u)+z+v);
            if(labels[i+3])continue;
            for(let k=0;k<3;k++)out[z*3+k]+=d[i+k];weight++;
          }
        }
        for(let k=0;k<3;k++)out[z*3+k]/=Math.max(1,weight);
      }
      return out;
    }
    const aX=Math.round(l*.18),bX=Math.round(r+(W-r)*.77);
    const edgeL=side(aX),edgeR=side(bX);
    // Estimate reflected light from the nearby visible floor, rejecting
    // foreground labels. Keep the texture variation separate from the tone.
    const tone=new Float32Array(W*3),zFront=Math.max(8,deepest+.15*h);
    for(let x=low;x<high;x++){
      let weight=0;
      const forward=Math.min(H-1,floor(x)+zFront);
      for(let u=x-6*step;u<=x+6*step;u+=step){
        for(let v=-5*step;v<=5*step;v+=step){
          const i=index(u,forward+v);
          if(labels[i+3]||count(u,Math.round(forward+v),1))continue;
          for(let k=0;k<3;k++)tone[3*x+k]+=d[i+k];weight++;
        }
      }
      for(let k=0;k<3;k++)tone[3*x+k]/=Math.max(1,weight);
    }
    // Texture flows down the wall. Above the subject we have unobstructed
    // strips on either side of a measured panel boundary.
    function mean(x,v){
      const a=wallSide(x,v);
      for(let k=0;k<3;k++){
        for(let i=-5;i<=5;i++)if(i){
          const y=bound(Math.round(v+i*scale),0,H-1),j=index(x,y);
          a[k]+=d[j+k];
        }
        a[k]/=11;
      }
      return a;
    }
    const startY=anchor-Math.floor(band/2),sideA=mean(aX,startY),sideB=mean(bX,startY);
    const stripe=[flow(image,l,Math.min(sx(anchor),r),anchor,band,step),joint&&flow(image,sx(anchor),r,anchor,band,step)];
    for(let y=top;y<bottom;y++){
      const loop=Math.abs(y-anchor)%(band*2);
      const donorY=anchor-Math.min(loop,band*2-loop);
      const xEdge=sx(y),xDonor=sx(donorY);
      const sideLeft=mean(aX,Math.min(y,floor(aX)-9*scale));
      const sideRight=mean(bX,Math.min(y,floor(bX)-9*scale));
      for(let x=low;x<high;x++){
        const i=4*(y*W+x),z=y-floor(x);
        const width=Math.floor(radius*.27);
        const core=count(x,y,width)>0;
        let amount=core?1:Math.min(1,count(x,y,radius)/(radius*radius*.6));
        if(z>=-4*scale&&plan.shadow){
          const xFade=ease((x-l+w*.19)/(.068*w))*ease((r+.052*w-x)/(.042*w));
          const f=ease((support[x]+.17*h-z)/(.095*h))*xFade;
          amount=Math.max(amount,f);
        }
        if(!amount)continue;
        const left=x<xEdge;
        const drift=stripe[+!left];
        let mapped=drift!=null?x-(y-donorY)*drift:joint?x+xDonor-xEdge:x;
        // When a texture crosses the edge of the sample window, borrow
        // from further inside that same panel, never from its neighbor.
        if(mapped<xDonor+2&&!left)mapped+=Math.min(W-xDonor-4,Math.max(15,Math.ceil(h*.15)));
        mapped=bound(left?Math.min(xDonor-2,mapped):Math.max(xDonor+2,mapped),0,W-2);
        const idx=index(Math.floor(mapped),donorY),fine=mapped%1;
        const frac=bound((x-aX)/(bX-aX),0,1);
        const leftGain=bound((sideLeft[1]+12)/(sideA[1]+12),.63,1.17);
        const rightGain=bound((sideRight[1]+16)/(sideB[1]+16),.85,1.18);
        const rim=joint?ease((xEdge+2-x)/4):1-frac;
        const gain=mix(rightGain,leftGain,rim);
        const cx=bound(Math.round(z),0,maxZ-1)*3;
        const near=mix(ease((x-l+.12*w)/(.34*w)),ease((r+.005*w-x)/(.21*w)),ease((frac-.55)*3));
        const front=bound(z/zFront,0,1);
        const shade=ease(front*1.47);
        const strip=Math.max(3,Math.round(h*.088));
        const sampleY=bound(Math.round(floor(x)+zFront+strip-1-(Math.abs(Math.floor(z))%strip)),0,H-1);
        const donor=index(x,sampleY),neighbor=index(x+step*3,sampleY-step*3);
        const supportNear=labels[donor+3]||labels[neighbor+3];
        const join=1-ease((Math.abs(z)-scale*.8)/(2.75*scale));
        const transition=ease((z+scale)/(2*scale));
        const panel=joint?ease((x-xEdge+1.6*scale)/(3.2*scale)):frac;
        for(let k=0;k<3;k++){
          const wall=mix(d[idx+k],d[idx+4+k],fine)*gain;
          const light=tone[x*3+k];
          const flank=mix(edgeL[cx+k],edgeR[cx+k],ease((frac-.53)/.54));
          const reflected=light*(.18+.94*shade);
          const floorTone=mix(flank,reflected,near);
          const grain=supportNear?0:bound(d[donor+k]-d[neighbor+k],-12,12)*.42;
          const ground=floorTone+grain;
          const pigment=mix(wall,ground,transition);
          const value=mix(pigment,pigment*.074+mix(5,10,panel),join);
          result[i+k]=value;
        }
        result[i+3]=amount*255;
      }
    }
    settle(image,result,labels,[low,top,high,bottom],floor,sx,scale);
    return {pixels:result,depths,deepest,stripe};
  }
  // Pinholes in instance masks should not turn into long bands of color.
  // Resample soft alpha using local evidence on each side of the edge.
  function refine(pixels,w,h,mask,scale,protectedInk){
    const count=extent({x:0,y:0,w,h,mask});
    const r=bound(Math.round(Math.max(scale,w/495)),1,5);
    const area=(2*r+1)**2;
    const coverage=new Uint8ClampedArray(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const n=count(x,y,r),p=y*w+x,i=p*4;
      if(!n||protectedInk?.(x,y))continue;
      if(n===area){coverage[p]=255;continue}
      let fg=0,bg=0;
      for(let v=Math.max(y-r,0);v<=Math.min(h-1,y+r);v++)for(let u=Math.max(0,x-r);u<=Math.min(w-1,x+r);u++){
        const q=v*w+u,j=q*4;
        const d=(pixels[j]-pixels[i])**2+(pixels[j+1]-pixels[i+1])**2+(pixels[j+2]-pixels[i+2])**2;
        const prob=1/(1+d/570);
        if(mask[q])fg+=prob;else bg+=prob;
      }
      coverage[p]=255*ease((fg/(fg+bg)-.15)/.7);
    }
    return coverage;
  }
  return {infer,lettering,extent,restore,refine};
}
const AnteRoom=makeAnteRoom();
if(typeof module!=='undefined'&&module.exports)module.exports=AnteRoom;
