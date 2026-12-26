'use strict';
// A placement has two independent parts. The removed footprint stays in
// capture coordinates. Only the subject and contact shadow follow transforms.
function makeScene(){
  const byImage=new WeakMap();
  const {read,put,make,rect}=Backdrop;
  const intersects=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
  const boxOf=([x,y,w,h])=>({x,y,w,h});
  function eligible(w,h,s,W,H){
    return w>=180*s&&h>=70*s&&w*h>=54000*s*s&&w*h<=4000000&&W*H<=6000000;
  }
  function study(a,img,s,cut,words,pixels,manual=false){
    const {x,y,w,h,mask}=cut,W=img.naturalWidth,H=img.naturalHeight;
    if(!eligible(w,h,s,W,H)||!mask.some(Boolean))return;
    const image=read(img,0,0,W,H),plan=AnteRoom.infer(image,[a.x*s,a.y*s,a.w*s,a.h*s]);
    // A row can begin on the page and continue across the product.
    // Establish page ownership from the other words on the same line.
    // A short inscription entirely on a product stays on that product.
    const measured=[];
    for(const word of words){
      if(word.photo!=='word'||word.hostId||word.w*word.h*s*s>W*H*.07)continue;
      const {x:l,y:t,w:u,h:v}=rect(word,s);
      if(![l,t,u,v].every(Number.isInteger)||l<0||t<0||l+u>W||t+v>H||
        t>y+1.25*h||t+v<y-h*.5||u<5||v<5)continue;
      let hit=0;
      for(let j=0;j<6;j++)for(let i=0;i<8;i++){
        const p=l-x+Math.floor((i+.5)*u/8),q=t-y+Math.floor((j+.5)*v/6);
        if(p>=0&&p<w&&q>=0&&q<h&&mask[q*w+p])hit++;
      }
      measured.push({l,t,u,v,independent:hit<=5||v>.035*H&&(l<x||l+u>x+w)});
      if(measured.length>=360)break;
    }
    // A large headline can run entirely across a full-bleed photograph.
    // Treat an aligned, page-spanning line as a unit, even if the subject
    // mask happens to cover every word.
    for(const a of measured)if(a.v>=.065*H){
      const line=measured.filter(b=>Math.abs(a.t-b.t)<a.v*.22&&Math.abs(a.v-b.v)<a.v*.28);
      if(line.length>=2&&line.reduce((sum,w)=>sum+w.u,0)>=W*.44)a.independent=true;
    }
    measured.sort((a,b)=>b.v-a.v);
    for(let pass=0;pass<4;pass++){
      for(const a of measured)if(!a.independent&&a.v>=.022*H)a.independent=measured.some(b=>b.independent&&
        Math.abs(a.t+a.v*.5-b.t-b.v*.5)<a.v*.25&&Math.abs(a.v-b.v)<a.v*.31&&
        Math.max(a.l-b.l-b.u,b.l-a.l-a.u)<a.v*1.65);
    }
    const page=measured.filter(a=>a.independent).slice(0,40);
    const boxes=page.map(a=>{
      const {l,t,u,v}=a;
      // OCR can put the side of a glyph exactly on a word boundary.
      // Add optical bearings without crossing into a neighboring word.
      let before=Math.min(l,Math.ceil(v*.07)),after=Math.min(W-l-u,Math.ceil(v*.07));
      for(const b of page)if(b!==a&&t<b.t+b.v&&b.t<t+v){
        if(b.l+b.u<=l)before=Math.min(before,Math.floor((l-b.l-b.u)/2));
        if(b.l>=l+u)after=Math.min(after,Math.floor((b.l-l-u)/2));
      }
      return (u+before+after)*v<=W*H*.07?[l-before,t,u+before+after,v]:[l,t,u,v];
    });
    const labels=boxes.length?AnteRoom.lettering(image,boxes):null;
    separate(pixels,cut,s,labels,W,manual);
    const cast=!plan&&TextureFill.under(image,cut);
    return {mode:plan?'studio':'texture',...(manual?{manual:true}:{}),...(plan?{plan,shadow:true}:cast?{cast:true,shadow:true}:{}),
      ...(boxes.length?{words:boxes}:{})};
  }
  function separate(pixels,cut,s,labels,W,manual){
    const {x,y,w,h,mask}=cut;
    // Explicit brush strokes define the alpha exactly, even along fine edges.
    const alpha=manual?mask.map(v=>v*255):AnteRoom.refine(pixels,w,h,mask,s);
    if(labels){
      const blocked=new Uint8Array(w*h);
      let hits=0;
      for(let v=0;v<h;v++)for(let u=0;u<w;u++){
        const p=v*w+u;
        if(!alpha[p]||!labels[4*((y+v)*W+x+u)+3])continue;
        blocked[p]=1;hits++;
      }
      if(hits){
        const repaired=Backdrop.extend(pixels,w,h,blocked);
        if(repaired)for(let i=0;i<blocked.length;i++)if(blocked[i])
          for(let k=0;k<3;k++)pixels[4*i+k]=repaired[4*i+k];
      }
    }
    for(let j=0;j<alpha.length;j++)pixels[4*j+3]=alpha[j];
  }
  // This is a bounded cache of derived pixels. A second drag, undo or
  // review must not run the surface analysis on every pointer event.
  function assets(img,a,s,ready){
    if(!img?.naturalWidth||!a.scene&&!a.repair)return;
    let entries=byImage.get(img);
    if(!entries)byImage.set(img,entries=[]);
    const {plate,veil,...spec}=a.scene||{};
    const key=[s,a.x,a.y,a.w,a.h,JSON.stringify(spec),plate?.slice(0,4),veil?.[0]].join(':');
    const old=entries.find(v=>v.key===key&&v.mask===a.photoMask&&v.plate===plate?.[4]&&v.veil===veil?.[1]);
    if(old)return old.value;
    const value=ready||build(img,a,s);
    entries.unshift({key,mask:a.photoMask,plate:plate?.[4],veil:veil?.[1],value});
    entries.length=Math.min(entries.length,img.naturalWidth*img.naturalHeight>1800000?2:5);
    return value;
  }
  function build(img,a,s){
    const {x,y,w,h}=rect(a,s);
    if(![x,y,w,h].every(Number.isInteger)||w*h>4000000)return;
    const scene=a.scene||{},W=img.naturalWidth,H=img.naturalHeight;
    let cut=a.photoMask?Backdrop.mask(a,s):null,labels,patch,shadow;
    const work={x,y,w,h},studio=scene.plan&&scene.mode!=='photo';
    const textured=cut&&!studio&&scene.mode!=='photo';
    if(studio||textured||scene.words){
      const image=read(img,0,0,W,H);
      labels=AnteRoom.lettering(image,scene.words||[]);
      if(studio){
        // Always remove the old cast shadow. The switch controls the new one.
        const model=AnteRoom.restore(image,{...scene.plan,shadow:true},cut,labels);
        patch=model.pixels;
        Object.assign(work,{x:0,y:0,w:W,h:H});
        if(scene.shadow)shadow=contact(scene.plan,cut,model.depths,image,patch,labels,work);
      }else if(textured){
        const cast=scene.cast&&TextureFill.under(image,cut);
        const {box,support}=TextureFill.footprint(image,cut,scene.words||[],AnteRoom.extent(cut),cast);
        if(!cast&&!scene.manual&&!scene.plate&&!scene.words?.some(w=>intersects(box,boxOf(w))))
          patch=TextureFill.splitField(image,box,support);
        if(!patch)patch=TextureFill.material(image,box,support,scene.words||[],Backdrop.extend);
        if(patch){
          Object.assign(work,box);
          if(cast&&scene.shadow){
            const floor=cast.base-h*.30,depths=new Float32Array(W);
            for(let i=0;i<w;i++)depths[x+i]=Math.max(0,cast.bottom[i]-floor);
            shadow=contact({box:[x,y,w,h],floor:[floor,0]},cut,depths,image,patch,labels,box);
          }
        }
      }
    }
    if(!patch&&scene.veil)patch=AnteVeil.restore(img,a,s);
    if(!patch){
      let support;
      if(cut){
        const count=AnteRoom.extent(cut),r=Math.max(s,Math.min(8,Math.round(w/260)));
        support=new Uint8Array(w*h);
        for(let v=0;v<h;v++)for(let u=0;u<w;u++)support[v*w+u]=+(count(x+u,y+v,r)>0);
      }else if(scene.stencil)support=Backdrop.mask({...a,photoMask:scene.stencil},s).mask;
      else support=Backdrop.footprint(w,h,scene.radius*s);
      patch=Backdrop.fill(img,a,s,support);
    }
    if(!patch)return;
    const box=work;
    if(scene.plate)usePlate(patch,box,scene.plate);
    if(labels&&!scene.followInk)for(let j=0;j<patch.length;j+=4)if(patch[j+3]){
      const i=4*((Math.floor(j/(box.w*4))+box.y)*W+(j/4)%box.w+box.x);
      if(labels[i+3])for(let k=0;k<3;k++)patch[j+k]+=(labels[i+k]-patch[j+k])*labels[i+3]/255;
    }
    return {canvas:put(patch,box.w,box.h),box,shadow,labels:labels&&scene.words&&!scene.followInk?put(labels,W,H):null};
  }
  function patch(c,img,a,s){
    const layer=assets(img,a,s);
    if(!layer)return false;
    const {canvas,box}=layer;
    c.drawImage(canvas,box.x/s,box.y/s,box.w/s,box.h/s);return true;
  }
  // A low-contrast pattern can pass the color check even one or two pixels
  // out of register. Compare only visible rim samples at identical locations
  // for both hypotheses. Never move or resample a supplied image silently.
  function displaced(original,ref,cols,rows,points,radius){
    if(points.length<16)return false;
    const distance=(p,q)=>Math.min(32,Math.max(
      Math.abs(original[p]-ref[q]),Math.abs(original[p+1]-ref[q+1]),Math.abs(original[p+2]-ref[q+2])));
    let total=0;
    for(const p of points)total+=distance(p,p);
    if(!total)return false;
    for(let y=-radius;y<=radius;y++)for(let x=-radius;x<=radius;x++){
      if(!x&&!y)continue;
      let before=0,after=0,n=0;
      const shift=4*(y*cols+x);
      for(const p of points){
        const q=p+shift,u=(p/4)%cols+x;
        if(u<0||u>=cols||q<0||q>=4*cols*rows||ref[q+3]!==255)continue;
        before+=distance(p,p);after+=distance(p,q);n++;
      }
      if(n>=Math.max(12,points.length*.65)&&after<before*.6&&before-after>n*.35)return true;
    }
    return false;
  }
  // Match a clean photograph on the local rim of the edited area. Keep
  // only covered RGB samples, never the selected file or its metadata.
  function reference(img,a,s,source){
    const W=img.naturalWidth,H=img.naturalHeight;
    if(source.width!==W||source.height!==H)throw Error('Use a background at '+W+' × '+H+' pixels with the same framing.');
    const layer=assets(img,a,s);
    if(!layer)throw Error('This layer has no usable background edge.');
    const {box,canvas}=layer;
    const mask=read(canvas,0,0,box.w,box.h).data;
    let left=W,top=H,right=0,bottom=0;
    for(let j=0;j<mask.length;j+=4)if(mask[j+3]){
      const u=box.x+(j/4)%box.w,v=box.y+Math.floor(j/(4*box.w));
      left=Math.min(left,u);top=Math.min(top,v);right=Math.max(right,u+1);bottom=Math.max(bottom,v+1);
    }
    const w=right-left,h=bottom-top;
    if(w<=0||h<=0||w*h>2400000)throw Error('Use a smaller area for a clean background.');
    const radius=Math.min(8,4*s),margin=4*s+radius;
    const l=Math.max(left-margin,0),t=Math.max(top-margin,0);
    const cols=Math.min(W,right+margin)-l,rows=Math.min(H,bottom+margin)-t;
    const original=read(img,l,t,cols,rows).data,ref=source.getContext('2d').getImageData(l,t,cols,rows).data;
    const payload=new Uint8Array(3*w*h);
    const inside=(x,y)=>x>=box.x&&x<box.x+box.w&&y>=box.y&&y<box.y+box.h&&mask[4*((y-box.y)*box.w+x-box.x)+3]>0;
    let changed=0,checked=0,match=0,samples=0,error=0,stride=1;
    const points=[];
    for(let y=t;y<t+rows;y++)for(let x=l;x<l+cols;x++){
      const p=4*((y-t)*cols+x-l);
      const delta=Math.max(Math.abs(ref[p]-original[p]),Math.abs(ref[p+1]-original[p+1]),Math.abs(ref[p+2]-original[p+2]));
      if(inside(x,y)){
        if(ref[p+3]!==255)throw Error('The background needs opaque pixels under the entire layer.');
        if(delta>5)changed++;
        samples++;
        const offset=((y-top)*w+x-left)*3;
        payload[offset]=ref[p];payload[offset+1]=ref[p+1];payload[offset+2]=ref[p+2];
      }else{
        if(!inside(x-4*s,y)&&!inside(x+4*s,y)&&!inside(x,y-4*s)&&!inside(x,y+4*s))continue;
        checked++;error+=delta;
        if(ref[p+3]===255&&delta<=20)match++;
        // Decimate evenly, including the far side of a large footprint.
        if((checked-1)%stride===0){
          points.push(p);
          if(points.length===1536){
            for(let i=0;i<768;i++)points[i]=points[i*2];
            points.length=768;stride*=2;
          }
        }
      }
    }
    if(checked<16||match<checked*.84||error>checked*17)throw Error('The surrounding pixels do not line up. Use the same crop and scale.');
    if(error&&displaced(original,ref,cols,rows,points,radius))throw Error('The background appears shifted. Use a clean image with the same alignment.');
    if(changed<Math.max(2,samples*.003))throw Error('The layer still looks present. Choose a copy without it.');
    let str='';
    for(let i=0;i<payload.length;i+=8192)str+=String.fromCharCode(...payload.subarray(i,i+8192));
    return [left,top,w,h,btoa(str)];
  }
  function usePlate(patch,box,[x,y,w,h,encoded]){
    const colors=atob(encoded);
    for(let v=0;v<h;v++)for(let u=0;u<w;u++){
      const l=x+u-box.x,t=y+v-box.y;
      if(l<0||l>=box.w||t<0||t>=box.h)continue;
      const j=4*(t*box.w+l);
      if(!patch[j+3])continue;
      // A measured sample replaces the entire pixel, including any feather
      // used only to blend the previous estimate into the capture.
      for(let k=0;k<3;k++)patch[j+k]=colors.charCodeAt((v*w+u)*3+k);
      patch[j+3]=255;
    }
  }
  // Separate the observed attenuation on the floor. The dark underside
  // and the softer reflected color travel together. Printed matter and
  // the page title are excluded from the shadow samples.
  function contact(plan,cut,depths,image,patch,labels,box){
    const {x,y,w,h}=cut,[l,t,u,v]=plan.box,[b,m]=plan.floor;
    const {data:d,width:W,height:H}=image;
    const pad=Math.ceil(.22*w),first=Math.max(x-pad,0),last=Math.min(W,x+w+pad);
    const top=Math.max(y,Math.floor(b+Math.min(m*first,m*last)));
    const bottom=Math.min(H,y+h+Math.ceil(.24*h)),width=last-first,height=bottom-top;
    if(height<=0||width*height>3600000)return;
    const holes=new Uint8Array(width*height),field=new Uint8ClampedArray(width*height*4);
    const count=AnteRoom.extent(cut),edge=Math.max(1,Math.round(w/560));
    const clamp=v=>Math.max(0,Math.min(1,v));
    let hidden=0;
    // The last channel of the field is opaque during interpolation.
    // Store opacity and the two warm/cool residuals in the first three.
    for(let j=top;j<bottom;j++)for(let i=first;i<last;i++){
      const k=4*(j*W+i),q=(j-top)*width+i-first,p=4*q;
      field[p+3]=255;
      if(i<box.x||i>=box.x+box.w||j<box.y||j>=box.y+box.h)continue;
      const src=4*((j-box.y)*box.w+i-box.x);
      if(!patch[src+3]||j<b+m*i+3)continue;
      const z=j-b-m*i,d0=depths[i];
      if(d0&&z<d0-edge)continue;
      if(labels[k+3]||labels[k+7]||labels[k-1]||labels[k+3+4*W]||labels[k+3-4*W]||
        count(i,j,edge)){holes[q]=1;hidden++;continue}
      const strength=patch[src+3]/255;
      const luma=(2*patch[src]+5*patch[src+1]+patch[src+2])/8;
      const observed=(2*d[k]+5*d[k+1]+d[k+2])/8;
      const shade=clamp((luma-observed-4)/(luma+1));
      field[p]=shade*strength*255;
      field[p+1]=Math.max(0,d[k]-patch[src]*(1-shade))*strength;
      field[p+2]=Math.max(0,d[k+2]-patch[src+2]*(1-shade))*strength;
    }
    const light=hidden?Backdrop.extend(field,width,height,holes)||field:field;
    for(let p=0;p<field.length;p+=4){
      const shade=light[p],warm=light[p+1],cool=light[p+2];
      const a=Math.min(255,shade+Math.max(warm,cool)*.32);
      field[p]=Math.min(112,warm*172/(a+1))+3;
      field[p+1]=5;field[p+2]=Math.min(124,cool*168/(a+1))+9;
      field[p+3]=a<17?0:a;
    }
    const out=put(field,width,height),c=out.getContext('2d');
    const contacts=[];
    for(let i=l;i<l+u;i++)if(depths[i]>0&&depths[i]>=depths[i-1]&&depths[i]>=depths[i+1]){
      const z=depths[i],radius=Math.round(u*.09);
      let max=z;
      for(let j=Math.max(l,i-radius);j<Math.min(l+u,i+radius);j++)max=Math.max(max,depths[j]);
      if(z<max-1||z<v*.125)continue;
      contacts.push([(i-x)/w,(b+m*i+z-y)/h]);
      c.save();c.translate(i-first,b+m*i+z-top);c.transform(1,m,0,1,0,0);c.scale(.078*u,.026*v);
      const grad=c.createRadialGradient(0,0,0,0,0,1);
      grad.addColorStop(0,'rgba(2,3,7,.74)');grad.addColorStop(1,'rgba(2,3,7,0)');
      c.fillStyle=grad;c.fillRect(-1,-1,2,2);c.restore();i+=radius;
    }
    return {out,dx:first-x,dy:top-y,contacts};
  }
  function measure(b,o){
    const a=o.lift,q=a?.scene;
    if(!q||a.cover||a.overlay)return;
    const info={mode:q.mode,outline:Backdrop.sparse(q.stencil),shadow:q.shadow};
    if(!q.plan||!q.shadow||q.mode==='photo')return info;
    const s=b.capture.scale,contacts=assets(picture(b.items[0].src),a,s)?.shadow?.contacts;
    if(!contacts?.length)return info;
    const [y,m]=q.plan.floor;
    let rise=0;
    for(const uv of contacts){
      const p=point(o,...uv);
      rise=Math.max(rise,y/s+p.x*m-p.y);
    }
    if(rise>.5)info.rise=Math.ceil(rise);
    return info;
  }
  function stationary(b,o){
    const a=o.lift;
    return !!a?.scene&&!o.design&&!a.cover&&!a.overlay&&o.kind==='image'&&o.opacity===1&&o.r===0&&
      o.x===a.x&&o.y===a.y&&o.w===a.w&&o.h===a.h&&
      !b.items.some(v=>v.lift?.parentId===o.id&&!v.hidden);
  }
  function under(c,b,o,f,width){
    const a=o.lift;
    if(!a?.scene?.shadow||a.cover||a.overlay)return;
    const shadow=assets(picture(b.items[0].src),a,b.capture.scale)?.shadow;
    if(!shadow)return;
    const p=pivot(f),s=b.capture.scale,{out,dx,dy}=shadow,origin=project(b,b.items[0],false,width);
    const [y0,m]=a.scene.plan?.floor||[0,0];
    const left=origin.y+y0*origin.h/(b.capture.height*s),right=left+origin.h*m*b.capture.width/b.capture.height;
    c.save();c.beginPath();c.moveTo(origin.x,left);c.lineTo(origin.x+origin.w,right);
    c.lineTo(origin.x+origin.w,origin.y+origin.h);c.lineTo(origin.x,origin.y+origin.h);c.closePath();c.clip();
    c.translate(p.x,p.y);c.rotate(f.r*Math.PI/180);c.translate(-f.px*f.w,-f.py*f.h);
    c.scale(f.w/(a.w*s),f.h/(a.h*s));c.globalAlpha*=o.opacity;
    c.drawImage(out,dx,dy);c.restore();
  }
  // Composite independent lettering on the *new ink only*. Blending it a
  // second time into the original screenshot would thicken every text edge.
  let buffer;
  function drawLayer(c,b,o,f,width,bitmap){
    const a=o.lift,src=b.items[0],p=project(b,src,false,width);
    const labels=a.scene.words&&!a.cover&&!a.overlay&&assets(picture(src.src),a,b.capture.scale)?.labels;
    if(!labels){under(c,b,o,f,width);draw(c,f,bitmap);return}
    if(!buffer||buffer.width!==labels.width||buffer.height!==labels.height)buffer=make(labels.width,labels.height);
    const ctx=buffer.getContext('2d'),sx=p.w/labels.width,sy=p.h/labels.height;
    ctx.clearRect(0,0,buffer.width,buffer.height);
    ctx.save();ctx.scale(1/sx,1/sy);ctx.translate(-p.x,-p.y);
    under(ctx,b,o,f,width);draw(ctx,f,bitmap);ctx.restore();
    ctx.save();ctx.globalCompositeOperation='source-atop';
    for(const box of a.scene.words){
      if(b.items.some(v=>v!==o&&!v.hidden&&v.lift&&!v.lift.parentId&&intersects(boxOf(box),rect(v.lift,b.capture.scale))))continue;
      ctx.drawImage(labels,...box,...box);
    }
    ctx.restore();c.drawImage(buffer,p.x,p.y,p.w,p.h);
  }
  function provisional(b,o,hit,canRound){
    const a=o.lift;
    const choice=Picker.fillChoice(hit);
    if(!a||a.scene?.outline||!a.repair&&!choice)return;
    // Flat faces can also come from the rounded-button extractor.
    // Only a confirmed, uniform surround can replace its patch.
    if(choice&&a.grid)delete a.grid;
    if(a.grid||a.overlay||a.track||a.surface||a.parentId||a.matte||a.cover||
       a.w*a.h*b.capture.scale**2>4000000||![a.x,a.y,a.w,a.h].every(Number.isInteger))
      throw Error('Use a smaller area or duplicate the selection.');
    a.scene={mode:'photo'};a.repair=false;a.estimated=true;
    if(choice?.fill){
      a.scene.fillOpacity=100;
      a.scene.stencil=Photo.encode(choice.fill.mask);
      o.src=choice.fill.render(100);picture(o.src);
    }else if(hit.signal==='square'){
      const edge=Backdrop.square(picture(b.items[0].src),hit,b.capture.scale);
      if(edge){
        a.scene.stencil=Photo.encode(edge.mask);
        o.src=put(edge.pixels,edge.w,edge.h).toDataURL();picture(o.src);
      }
    }else if(canRound&&a.kind==='button'&&(hit.tangent||hit.rounded))contour(b,o,true,hit.corner);
  }
  function lettering(b,o,fixed){
    const s=b.capture.scale,img=picture(b.items[0].src),a=o.lift,cut=Backdrop.mask(a,s);
    const {x,y,w,h}=cut,{data}=read(img,x,y,w,h);
    const labels=fixed?AnteRoom.lettering(read(img,0,0,img.naturalWidth,img.naturalHeight),a.scene.words):null;
    separate(data,cut,s,labels,img.naturalWidth,a.scene.manual);
    if(fixed)delete a.scene.followInk;else a.scene.followInk=true;
    o.src=put(data,w,h).toDataURL();picture(o.src);
  }
  function contour(b,o,round,corner){
    const a=o.lift,s=b.capture.scale,img=picture(b.items[0].src);
    const {x,y,w,h}=rect(a,s),data=read(img,x,y,w,h).data;
    if(round){
      a.scene.radius=corner||Math.min(a.w,a.h)/2;
      // Reuse the same measured cap coverage as Option-drag. Do not crop
      // a rectangle from the old photo into the four exposed corners.
      if(!AnteFaces.capsule(data,w,h,a.scene.radius*s))
        throw Error('Choose a smaller horizontal button to round the ends.');
    }else delete a.scene.radius;
    o.src=put(data,w,h).toDataURL();picture(o.src);
  }
  // Speculatively prepare one large foreground object without blocking
  // pointer events. The worker sees pixels and rectangles only. It has no
  // access to the document, the undo stack or any connected AI.
  async function prepare(e){
    const {frame,subject,box,s,words}=e.data;
    const img=Backdrop.put(frame.data,frame.width,frame.height);
    img.naturalWidth=frame.width;img.naturalHeight=frame.height;
    const cut=Backdrop.mask(box,s),{x,y,w,h}=cut;
    const pixels=Backdrop.read(img,x,y,w,h).data;
    const scene=Scene.study(subject,img,s,cut,words,pixels);
    if(!scene)return self.postMessage(null);
    const layer=Scene.assets(img,{...box,scene},s);
    if(!layer)return self.postMessage(null);
    // WKWebView can deny reads of a blob created inside a file-backed
    // worker. Transfer the bytes and bitmaps, with no temporary file URL.
    const transfer=[pixels.buffer];
    function move(obj,key){
      if(obj?.[key]){
        obj[key]=obj[key].transferToImageBitmap();
        transfer.push(obj[key]);
      }
    }
    move(layer,'canvas');move(layer,'labels');move(layer.shadow,'out');
    self.postMessage({scene,pixels,w,h,layer},transfer);
  }
  function prepareLayer(img,a,box,s,marks,done){
    const code="'use strict';"+[makeAnteRoom,makeTextureFill,makeBackdrop,makeScene,prepare].map(f=>f.toString()).join(';')+
      ';const AnteRoom=makeAnteRoom(),TextureFill=makeTextureFill(),Backdrop=makeBackdrop(),Scene=makeScene();'+
      'self.onmessage=e=>prepare(e).catch(()=>self.postMessage(null))';
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    let worker;
    try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
    const timer=setTimeout(cancel,5500);
    function cancel(){clearTimeout(timer);worker?.terminate();worker=null}
    worker.onerror=e=>{e.preventDefault();cancel()};
    worker.onmessage=({data})=>{
      if(!worker)return;
      if(!data)return cancel();
      const {scene,pixels,w,h,layer}=data;
      // Encode on the page's canvas asynchronously. A newer capture can
      // still cancel us while encoding or while reading back the local PNG.
      function finish(src){
        if(!worker)return;
        cancel();
        if(src)done({scene,src,layer});
      }
      try{
        const canvas=put(pixels,w,h);
        const fallback=()=>{
          if(!worker)return;
          try{finish(canvas.toDataURL())}catch{cancel()}
        };
        if(!canvas.toBlob)return fallback();
        canvas.toBlob(file=>{
          if(!worker)return;
          if(!file)return fallback();
          const reader=new FileReader();
          reader.onload=()=>finish(reader.result);
          reader.onerror=fallback;
          try{reader.readAsDataURL(file)}catch{fallback()}
        },'image/png');
      }catch{cancel()}
    };
    try{
      const frame=read(img,0,0,img.naturalWidth,img.naturalHeight);
      const words=marks.filter(o=>o.photo==='word'&&!o.hostId).map(({x,y,w,h})=>({x,y,w,h,photo:'word'}));
      const {x,y,w,h}=a;
      worker.postMessage({frame,subject:{x,y,w,h},box,s,words},[frame.data.buffer]);
    }catch{cancel()}
    return cancel;
  }
  return {study,eligible,assets,prepareLayer,patch,drawLayer,reference,provisional,contour,lettering,measure,stationary};
}
const Scene=makeScene();
