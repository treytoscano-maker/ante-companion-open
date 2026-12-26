'use strict';
// A replacement can need more descent than its source word. Keep the
// original lift untouched. A glyph may use only verified blank rows.
const TypeClearance=(()=>{
  function clear(s,o,bottom){
    const b=s.board,k=b.capture.scale,a=o.lift,scan=s.layout.scan;
    const y=a.y+a.h,l=Math.min(a.x,o.x),r=Math.max(a.x+a.w,o.x+o.w);
    if(![1,2].includes(k)||!Number.isInteger(scan.paper)||l<1||r+1>b.capture.width||
       bottom+1>b.capture.height||bottom<=y)return false;
    const x0=Math.floor(l*k)-1,x1=Math.ceil(r*k)+1;
    const y0=y*k-1,y1=Math.ceil((bottom+1)*k);
    const image=picture(b.items[0].src);
    if(!image.naturalWidth||x1>image.naturalWidth||y1>image.naturalHeight||
       (x1-x0)*(y1-y0)>48000)return false;
    const d=Backdrop.read(image,x0,y0,x1-x0,y1-y0).data;
    for(let i=0;i<d.length;i+=4)
      if(d[i+3]!==255||((d[i]<<16)|(d[i+1]<<8)|d[i+2])!==scan.paper)return false;
    const overlaps=q=>q.x<r&&q.x+q.w>l&&q.y<bottom+1&&q.y+q.h>y;
    if(b.items.some(v=>v!==s.raw&&v.id!==o.id&&v.role!=='source'&&!v.hidden&&
       overlaps(bounds([projected(v)]))))return false;
    // Reject an adjacent line's extended word hit area or a control whose
    // lower edge is just outside the capture, even on matching paper.
    return !Photo.candidates().some(p=>p.kind==='text'&&p.y>=o.y+o.h/2&&overlaps(p))&&
      !Picker.status().regions.some(p=>p.kind==='button'&&overlaps(p));
  }
  function intact(o,line,k){
    // Test an unbounded rendering too. A clipped word has no pixels outside
    // its box by construction and cannot by itself prove the glyph fits.
    const w=Math.ceil(o.w*k),h=Math.ceil(o.h*k),pad=4;
    if(w*h>160000||w>4096||h>720||line.spans.length!==1)return false;
    const c=document.createElement('canvas');c.width=w+2*pad;c.height=h+2*pad;
    const g=c.getContext('2d',{willReadFrequently:true});
    g.setTransform(k,0,0,k,pad,pad);
    g.translate(line.x,line.y);g.scale(line.factor,line.vertical||1);
    const r=line.spans[0];
    fontFor(g,o,r);g.textBaseline='alphabetic';
    if(!document.fonts.check(g.font,o.text))return false;
    g.fillText(o.text,r.x,r.dy);
    const d=g.getImageData(0,0,c.width,c.height).data;
    let painted=false;
    for(let i=3;i<d.length;i+=4)if(d[i]){
      const u=(i-3)/4,x=u%c.width,y=(u-x)/c.width;
      if(x<pad||x>=pad+w||y<pad||y>=pad+h)return false;
      painted=true;
    }
    return painted;
  }
  function extend(s,o,ctx){
    const t=s.layout,a=o.lift,k=s.board.capture.scale;
    if(!s.changed||!t.scan||t.scan.center||s.pieces||s.suffix||a.parentId||a.repair||
       a.unit==='line'||a.unit==='letter'||o.r||o.runs||o.link||o.wrap||o.offsetLocked||
       !o.typeLayout||o.typeLayout.mode!=='preserve'||!fonts.includes(o.font)||
       o.x!==a.x||o.y!==a.y||t.h!==a.h||o.text.length>100||!/^\p{L}[\p{L}\p{M}'’.-]*$/u.test(o.text)||
       s.board!==current()||s.revision!==doc.revision)return;
    const old=layoutType(ctx,o)[0],base=o.typeLayout.baseline*o.h;
    if(!old?.pinned||old.factor<.995||old.baseline>=base-.001)return;
    const limit=a.h+Math.min(5,o.size*.16);
    for(let h=o.h+1/k;h<=limit;h+=1/k){
      const typeLayout={...o.typeLayout,baseline:base/h};
      if(typeLayout.inset!=null)typeLayout.inset*=o.h/h;
      const next={...o,h,typeLayout},line=layoutType(ctx,next)[0];
      if(Math.abs(line.baseline-base)>.001||line.factor!==old.factor||Math.abs(line.x-old.x)>.001)continue;
      if(!clear(s,next,next.y+h))return;
      if(intact(next,line,k))return {h,typeLayout};
    }
  }
  return {extend};
})();
