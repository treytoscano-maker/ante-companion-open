'use strict';
// Interior texture is sampled only from measured, unoccluded image patches.
// Fit a coarse color field before transferring detail so changes in lighting
// do not become seams at the edge of each donor.
function makeTextureFill(){
  const clip=(v,a,b)=>Math.max(a,Math.min(b,v));
  // A product across two solid panels exposes the same straight seam
  // on both sides. Verify all visible gaps and three opaque samples past
  // each edge. A single disagreement leaves the texture path in charge.
  function splitField({data,width:W,height:H},{x,y,w,h},support){
    if(w*h!==support.length||w*h>6000000||data.byteOffset%4)return;
    const source=new Uint32Array(data.buffer,data.byteOffset,W*H);
    function fit(vertical){
      const count=vertical?w:h,span=vertical?h:w,step=vertical?w:1,delta=vertical?W:1;
      const tones=new Uint32Array(count);
      let start=-1,seam=-1,end=-1;
      for(let v=0;v<count;v++){
        const offset=vertical?v:v*w,index=(y*W+x)+(vertical?v:v*W);
        let l=0,r=span-1;
        while(l<span&&!support[offset+l*step])l++;
        if(l===span)continue;
        while(!support[offset+r*step])r--;
        if(end!==-1&&end+1!==v)return;
        const pos=vertical?y:x;
        if(pos+l<3||pos+r+3>=(vertical?H:W))return;
        const tone=tones[v]=source[index+(l-1)*delta];
        for(let u=l-3;u<=r+3;u++){
          const k=index+u*delta;
          if(data[4*k+3]!==255)return;
          if((u<l||u>r||!support[offset+u*step])&&source[k]!==tone)return;
        }
        if(start<0)start=v;
        else if(tone!==tones[v-1]){
          if(seam>=0||v-start<8||r-l<16)return;
          seam=v;
        }
        end=v;
      }
      if(seam<0||end-seam<7)return;
      const pixels=new Uint32Array(support.length);
      for(let v=start;v<=end;v++)for(let u=0,i=vertical?v:v*w;u<span;u++,i+=step)
        if(support[i])pixels[i]=tones[v];
      return new Uint8ClampedArray(pixels.buffer);
    }
    return fit(false)||fit(true);
  }
  function material(image,cut,support,words,extend){
    const {data:d,width:W,height:H}=image,{x,y,w,h}=cut;
    const pitch=clip(Math.round(Math.sqrt(w*h/1400)),7,26);
    const margin=Math.min(330,pitch*14);
    const left=Math.max(0,x-margin),top=Math.max(0,y-margin);
    const cols=Math.floor((Math.min(W,x+w+margin)-left)/pitch),rows=Math.floor((Math.min(H,y+h+margin)-top)/pitch);
    if(Math.min(cols,rows)<7||cols*rows>10000)return;
    const n=cols*rows,known=new Uint8ClampedArray(n*4),unknown=new Uint8Array(n),reserved=new Uint8Array(n);
    const u0=Math.floor(pitch/2);
    for(const [u,v,ww,hh]of words){
      for(let b=Math.max(0,Math.floor((v-top)/pitch));b<Math.min(rows,Math.ceil((v+hh-top)/pitch));b++){
        const start=b*cols+clip(Math.floor((u-left)/pitch),0,cols);
        reserved.fill(1,start,b*cols+clip(Math.ceil((u+ww-left)/pitch),0,cols));
      }
    }
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const k=j*cols+i,l=left+i*pitch,t=top+j*pitch;
      let r=0,g=0,b=0,count=0;
      for(let v=t;v<t+pitch;v++)for(let u=l;u<l+pitch;u++){
        const p=4*(W*v+u);
        if(d[p+3]<255||u>=x&&u<x+w&&v>=y&&v<y+h&&support[(v-y)*w+u-x]){unknown[k]=1;continue}
        r+=d[p];g+=d[p+1];b+=d[p+2];count++;
      }
      if(!count||reserved[k])unknown[k]=1;
      else{known[k*4]=r/count;known[k*4+1]=g/count;known[k*4+2]=b/count;known[k*4+3]=255}
    }
    const safe=new Uint8Array(n),covered=new Uint8Array(n);
    let count=0;
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const k=j*cols+i;
      let any=0;
      for(let b=Math.max(0,j-1);b<=Math.min(rows-1,j+1);b++)
        for(let a=Math.max(0,i-1);a<=Math.min(cols-1,i+1);a++)any+=unknown[b*cols+a];
      if(!any&&i&&j&&i<cols-1&&j<rows-1){safe[k]=1;count++}
      if(any)covered[k]=1;
    }
    if(count<12)return;
    const field=extend(known,cols,rows,covered);
    if(!field)return;
    // Horizontal changes in pavement or a wall can often be observed at
    // both sides of the missing shape. Preserve those transitions. Require
    // enough tonal agreement to avoid stretching unrelated edge colors.
    for(let j=1;j<rows-1;j++){
      let last=-1;
      for(let i=0;i<cols;i++){
        const p=j*cols+i;
        if(covered[p])continue;
        if(last>=0&&p-last>=4){
          let distance=0;
          for(let c=0;c<3;c++)distance+=Math.abs(known[last*4+c]-known[p*4+c]);
          const confidence=clip((238-distance)/174,0,1);
          for(let q=last+1;q<p;q++){
            const f=(q-last)/(p-last);
            for(let c=0;c<3;c++){
              const value=known[last*4+c]*(1-f)+known[p*4+c]*f,k=q*4+c;
              field[k]+=(value-field[k])*confidence*.68;
            }
          }
        }
        last=p;
      }
    }
    const source=new Int32Array(n).fill(-1);
    const rowDonors=Array.from({length:rows},()=>[]),colDonors=Array.from({length:cols},()=>[]),all=[];
    for(let p=0;p<n;p++)if(safe[p]){
      rowDonors[Math.floor(p/cols)].push(p);colDonors[p%cols].push(p);all.push(p);
    }
    function cost(p,q){
      const a=4*p,b=4*q;
      return (field[a]-known[b])**2+2*(field[a+1]-known[b+1])**2+(field[a+2]-known[b+2])**2;
    }
    const dx=[-1,1,-cols,cols];
    for(let pass=0;pass<4;pass++){
      for(let t=0;t<n;t++){
        const p=pass%2?n-1-t:t;
        if(!covered[p])continue;
        const i=p%cols,j=Math.floor(p/cols);
        let best=Infinity,choice=-1;
        const test=q=>{
          if(!safe[q])return;
          const u=q%cols,v=Math.floor(q/cols);
          const ax=Math.abs(u-i),ay=Math.abs(v-j);
          let price=cost(p,q)+ax*10+ay*18+Math.min(ax,ay)*23;
          for(const d of dx){
            const other=p+d;
            if(other<0||other>=n||Math.abs(other%cols-i)>1)continue;
            price+=cost(other,q+d)*.19;
            if(source[other]>=0){
              if(source[other]===q+d)price-=730;
              else if(source[other]===q)price+=230;
            }
          }
          if(price<best){best=price;choice=q}
        };
        test(source[p]);
        for(const v of dx)if(source[p+v]>=0&&Math.abs((p+v)%cols-i)<=1)test(source[p+v]-v);
        if(pass===0){
          for(const q of rowDonors[j])test(q);
          for(const q of colDonors[i])test(q);
        }
        const first=(p*113+pass*53)%all.length;
        for(let r=0;r<26;r++)test(all[(first+r*127)%all.length]);
        source[p]=choice;
      }
    }
    const mx=Math.min(x,12),my=Math.min(y,12),rw=Math.min(W-x,w+12)+mx,rh=Math.min(H-y,h+12)+my;
    const background=new Uint8ClampedArray(4*rw*rh),hole=new Uint8Array(rw*rh);
    for(let j=0;j<rh;j++){
      const pos=((y-my+j)*W+x-mx)*4;
      background.set(d.subarray(pos,pos+rw*4),j*rw*4);
      if(j>=my&&j<my+h)hole.set(support.subarray((j-my)*w,(j-my+1)*w),j*rw+mx);
    }
    for(const [u,v,ww,hh]of words){
      const a=clip(u-x+mx,0,rw),b=clip(u+ww-x+mx,0,rw);
      for(let j=Math.max(0,v-y+my);j<Math.min(rh,v+hh-y+my);j++)hole.fill(1,j*rw+a,j*rw+b);
    }
    const smooth=extend(background,rw,rh,hole);
    if(!smooth)return;
    const border=new Uint16Array(w*h);
    for(let p=0;p<support.length;p++)if(support[p]){
      const j=p%w;
      border[p]=Math.min(j?border[p-1]:0,p>=w?border[p-w]:0)+1;
    }
    for(let p=support.length-1;p>=0;p--)if(support[p]){
      const j=p%w;
      border[p]=Math.min(border[p],1+Math.min(j<w-1?border[p+1]:0,p<support.length-w?border[p+w]:0));
    }
    function lerp(a,b,f){return a+(b-a)*f}
    const output=new Uint8ClampedArray(w*h*4);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const p=v*w+u;
      if(!support[p])continue;
      const fx=(x+u-left-u0)/pitch,fy=(y+v-top-u0)/pitch;
      const i=Math.floor(fx),j=Math.floor(fy);
      let r=0,g=0,b=0,total=0;
      for(let a=Math.max(0,i);a<=Math.min(cols-1,i+1);a++)for(let c=Math.max(0,j);c<=Math.min(rows-1,j+1);c++){
        const index=c*cols+a,q=source[index];
        if(q<0)continue;
        const sx=x+u+(q%cols-a)*pitch,sy=y+v+(Math.floor(q/cols)-c)*pitch;
        if(sx<0||sx>=W||sy<0||sy>=H||
           sx>=x&&sy>=y&&sx<x+w&&sy<y+h&&support[(sy-y)*w+sx-x])continue;
        const k=4*(W*sy+sx),z=4*q,fieldKey=4*index;
        const weight=((1-Math.abs(fx-a))*(1-Math.abs(fy-c)))**2;
        r+=weight*(d[k]+.78*(field[fieldKey]-known[z]));
        g+=weight*(d[k+1]+.78*(field[fieldKey+1]-known[z+1]));
        b+=weight*(d[k+2]+.78*(field[fieldKey+2]-known[z+2]));
        total+=weight;
      }
      if(total>0){
        output[4*p]=r/total;output[4*p+1]=g/total;output[4*p+2]=b/total;
      }else{
        const k=4*(clip(Math.round(fy),0,rows-1)*cols+clip(Math.round(fx),0,cols-1));
        output[4*p]=field[k];output[4*p+1]=field[k+1];output[4*p+2]=field[k+2];
      }
      const o=4*((v+my)*rw+u+mx);
      const fade=Math.min(1,border[p]/(pitch*1.5));
      for(let channel=0;channel<3;channel++){
        const c0=smooth[o+channel];
        const p0=4*(clip(j,0,rows-1)*cols+clip(i,0,cols-1))+channel;
        const p1=p0+(i>=0&&i<cols-1?4:0),k=j>=0&&j<rows-1?4*cols:0;
        const u0=lerp(field[p0],field[p1],fx-i),u1=lerp(field[p0+k],field[p1+k],fx-i);
        const mean=lerp(u0,u1,fy-j),grain=output[p*4+channel]-mean;
        const low=mean-c0;
        output[p*4+channel]=c0+fade*(grain*.74+low*.87);
      }
      output[4*p+3]=255;
    }
    return output;
  }
  function under(image,cut){
    const {x,y,w,h,mask}=cut,{width:W,height:H,data:d}=image;
    if(w<h*1.23||w<210||h<82||w<.33*W||w>5.2*h)return;
    const bottom=new Int32Array(w);
    for(let i=0;i<w;i++){
      for(let v=h-1;v>=0;v--)if(mask[v*w+i]){bottom[i]=y+v;break}
    }
    const order=bottom.slice().sort(),base=order[Math.floor(.94*w)];
    const depth=Math.min(Math.round(h*.115),H-1-base);
    if(depth<8||base<y+.69*h||base-order[Math.floor(.23*w)]>.32*h)return;
    const sample=(i,v)=>{
      let sum=0;
      for(let z=i-1;z<=i+1;z++){
        const k=4*((v*W)+x+z);sum+=d[k]+2*d[k+1]+d[k+2];
      }
      return sum/12;
    };
    let n=0,darker=0,flat=0,gain=0;
    for(let i=2;i<w-2;i+=3){
      const end=bottom[i];
      if(end<base-.30*h||end+2>=base+depth)continue;
      const front=sample(i,base+depth);
      let dark=255;
      for(let v=end+2;v<=base+3&&v<H;v+=3)dark=Math.min(dark,sample(i,v));
      const delta=front-dark;
      if(delta>13&&delta>front*.25)darker++;
      if(delta<5)flat++;
      gain+=clip(delta,-10,60);n++;
    }
    if(n*3<w*.63||darker<n*.72||flat>n*.19||gain<n*21)return;
    return {base,depth,bottom};
  }
  // A shadow may bridge the space between tires. Include that strip only
  // if there is broad evidence below this mask. Stop above persistent
  // page dividers. Keep the transition inside the sampled footprint.
  function footprint(image,cut,words,count,cast){
    const {width:W,height:H}=image;
    const {x,y,w,h}=cut,r=clip(Math.round(w/80),3,14);
    const left=Math.max(0,x-r),top=Math.max(0,y-r);
    const right=Math.min(W,x+w+r);
    const end=cast?cast.base+cast.depth:y+h;
    const bottom=Math.min(H,Math.max(y+h+r,end));
    const box={x:left,y:top,w:right-left,h:bottom-top};
    const support=new Uint8Array(box.w*box.h);
    let limit=end;
    if(cast){
      // Text and subsequent page sections are not part of the shadow.
      for(const [l,t,u]of words)if(t>cast.base&&t<limit&&l<right&&l+u>left)limit=t;
      for(let v=cast.base+2;v<limit;v++){
        let edge=0,n=0;
        for(let i=x;i<x+w;i+=5){
          const j=4*(v*W+i);
          if(Math.abs(image.data[j+1]-image.data[j+1-4*W])>42)edge++;
          n++;
        }
        if(edge>n*.63){limit=v;break}
      }
    }
    for(let i=left;i<right;i++){
      let anchor=0;
      if(cast){
        for(let k=Math.max(0,i-x-r*2);k<=Math.min(w-1,i-x+r*2);k++)anchor=Math.max(anchor,cast.bottom[k]);
        if(anchor<cast.base-h*.3)anchor=0;
      }
      for(let v=top;v<bottom;v++){
        if(v>=limit&&cast&&!count(i,v,0))continue;
        if(count(i,v,r)||anchor&&v>=anchor-r&&v<limit)support[(v-top)*box.w+i-left]=1;
      }
    }
    return {box,support};
  }
  return {material,under,footprint,splitField};
}
const TextureFill=makeTextureFill();
if(typeof module!=='undefined'&&module.exports)module.exports=TextureFill;
