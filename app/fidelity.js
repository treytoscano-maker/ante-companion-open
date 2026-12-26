'use strict';
// Diagnostic pixels never enter imagesFor(), packet() or the copy actions.
const Fidelity=(()=>{
  function area(w,h){
    const c=document.createElement('canvas');c.width=w;c.height=h;return c;
  }
  function allowed(b,prior,width,w,h){
    const layer=area(w,h),c=layer.getContext('2d'),scale=w/width;
    c.scale(scale,h/size(b,width).height);c.fillStyle='#fff';
    const images=new Map();
    function rect(o,mask,pad=1){
      const q=KD.pivot(o);
      c.save();c.translate(q.x,q.y);c.rotate(o.r*Math.PI/180);c.translate(-o.w*o.px,-o.h*o.py);
      if(!mask)c.fillRect(-pad,-pad,o.w+2*pad,o.h+2*pad);
      else{
        const s=b.capture.scale,mw=mask.w*s,mh=mask.h*s;
        let tile=images.get(mask);
        if(!tile){
          const bytes=atob(mask.photoMask);tile=area(mw,mh);
          const g=tile.getContext('2d'),bits=g.createImageData(mw,mh);
          for(let i=0;i<mw*mh;i++)if(bytes.charCodeAt(i>>3)&(1<<(i&7)))bits.data[i*4+3]=255;
          g.putImageData(bits,0,0);
          if(images.size<8)images.set(mask,tile);
        }
        if(pad){
          // A separable maximum filter matches the square repair margin.
          const slope=area(mw,mh),d=slope.getContext('2d');
          for(let i=-pad;i<=pad;i++)d.drawImage(tile,i,0);
          for(let j=-pad;j<=pad;j++)c.drawImage(slope,0,j/s,o.w,o.h);
        }else c.drawImage(tile,0,0,o.w,o.h);
      }
      c.restore();
    }
    const old=new Map(prior.items.map(o=>[o.id,o]));
    for(const o of b.items){
      const base=old.get(o.id);old.delete(o.id);
      if(o.role==='source'||o.direction||o.privateNote||JSON.stringify(o)===JSON.stringify(base))continue;
      if(o.hidden){
        if(base&&!base.hidden)rect(project(prior,base,false,width));
        continue;
      }
      if(base)rect(project(prior,base,false,width));
      const k=o.lift,mask=k?.photoMask&&!k.cover?k:null;
      if(k&&!k.parentId){
        const radius=mask&&k.kind==='image'&&!k.detail?Math.min(10,Math.max(4,Math.ceil(k.w*b.capture.scale/80))):1;
        rect({...k,r:0,px:.5,py:.5},mask,radius);
      }
      rect(project(b,o,false,width),o.kind==='image'?mask:null,mask?1:1/scale);
    }
    for(const o of old.values())if(!o.direction&&!o.privateNote&&!o.hidden&&o.role!=='source')rect(project(prior,o,false,width));
    return layer;
  }
  function diff(before,after,allowed){
    const w=before.width,h=before.height;
    if(after.width!==w||after.height!==h||allowed.width!==w||allowed.height!==h)throw Error('Dimensions changed.');
    const result=area(w,h),ctx=result.getContext('2d');
    let count=0,spill=0,first=null;
    for(let y=0;y<h;y+=128){
      const read=v=>v.getContext('2d').getImageData(0,y,w,Math.min(h-y,128));
      const a=read(before).data,out=read(after),d=out.data,mask=read(allowed).data;
      for(let j=0;j<d.length;j+=4){
        const change=a[j]!==d[j]||a[j+1]!==d[j+1]||a[j+2]!==d[j+2]||a[j+3]!==d[j+3];
        if(change){
          count++;
          if(!mask[j+3]){spill++;first??=[j/4%w,y+Math.floor(j/4/w)];d[j]=255;d[j+1]=63;d[j+2]=49}
          else{d[j]=142;d[j+1]=117;d[j+2]=255}
        }else{
          const v=22+Math.round((d[j]+d[j+1]+d[j+2])*.048);
          d[j]=v;d[j+1]=v;d[j+2]=v+5;
        }
        d[j+3]=255;
      }
      ctx.putImageData(out,0,y);
    }
    return {url:result.toDataURL(),w,h,count,spill,first,name:'Difference'};
  }
  // Only equivalent phrasing by whitespace is permitted for automated drafts.
  // Human edits remain editable independently of automated output.
  const normalize=s=>s.trim().replace(/\s+/g,' ');
  const matches=(canonical,candidate)=>typeof candidate==='string'&&normalize(canonical)===normalize(candidate);
  return {allowed,diff,matches};
})();
