'use strict';
// Text frames include side bearings and room for editing. Measure the actual
// marks at capture resolution, without sampling a descender as a baseline.
const LetterSpace=(()=>{
  function bounds(o,s){
    if(![1,2].includes(s)||o.kind!=='text'||o.wrap||o.r||o.runs||o.hidden||
       !o.typeLayout||!o.fitType||o.opacity!==1||!fonts.includes(o.font)||o.text.length>120)return;
    const x=Math.floor(o.x*s),y=Math.floor(o.y*s),w=Math.ceil((o.x+o.w)*s)-x,h=Math.ceil((o.y+o.h)*s)-y;
    if(!Number.isFinite(w*h)||w<1||h<1||w>4096||h>1024||w*h>240000)return;
    const color=o.lift?.fill;
    if(!/^#[0-9a-f]{6}$/i.test(color)||o.lift.repair||o.lift.inkMask)return;
    const rgb=parseInt(color.slice(1),16),red=rgb>>16,green=rgb>>8&255,blue=rgb&255;
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const g=c.getContext('2d',{willReadFrequently:true});
    // Antialiasing over opaque paper can round differently from an
    // isolated alpha mask. Count the visible pixels as they are exported.
    g.fillStyle=color;g.fillRect(0,0,w,h);
    g.setTransform(s,0,0,s,-x,-y);
    const line=layoutType(g,o)[0];
    if(!line?.pinned||line.factor<.995||line.spans.length!==1)return;
    draw(g,o);
    const pixels=g.getImageData(0,0,w,h).data;
    let l=w,t=h,r=0,b=0;
    for(let i=0;i<w*h;i++){
      const j=i*4;
      if(Math.max(Math.abs(pixels[j]-red),Math.abs(pixels[j+1]-green),Math.abs(pixels[j+2]-blue))<5)continue;
      const u=i%w,v=(i-u)/w;
      l=Math.min(l,u);r=Math.max(r,u+1);t=Math.min(t,v);b=Math.max(b,v+1);
    }
    if(l>=r||t>=b)return;
    return {l:(x+l)/s,r:(x+r)/s,t:(y+t)/s,b:(y+b)/s,origin:o.x+line.x,advance:line.width};
  }
  function measure(one,two,s){
    const [a,b]=one.x<two.x?[one,two]:[two,one];
    const left=bounds(a,s),right=bounds(b,s);
    if(!left||!right||left.r>right.l||left.t>=right.b||left.b<=right.t)return;
    return {frame:round(b.x-a.x-a.w),visible:round(right.l-left.r),left,right};
  }
  // Test the newly occupied strip against actual source pixels and all
  // other visible layers, independently of the baseline decision.
  function clear(b,peer,o,x){
    const s=b.capture.scale,a=o.lift;
    const l=Math.floor(x*s),r=Math.ceil(o.x*s),t=Math.floor(o.y*s),bot=Math.ceil((o.y+o.h)*s);
    if(l<0||r<=l||t<0||bot>b.capture.height*s||(r-l)*(bot-t)>60000)return false;
    const color=a.fill;
    if(!/^#[0-9a-f]{6}$/i.test(color)||color!==peer.lift?.fill)return false;
    const img=picture(b.items[0].src);
    if(!img.naturalWidth)return false;
    const d=Backdrop.read(img,l,t,r-l,bot-t).data,rgb=parseInt(color.slice(1),16);
    for(let j=0;j<d.length;j+=4)
      if(d[j+3]!==255||((d[j]<<16)|(d[j+1]<<8)|d[j+2])!==rgb)return false;
    return !b.items.some(v=>{
      if(v.role==='source'||v.id===o.id||v.id===peer.id||v.hidden)return false;
      const q=KD.bounds([v]);
      return q.x<o.x+o.w&&q.x+q.w>x&&q.y<o.y+o.h&&q.y+q.h>o.y;
    });
  }
  function suggest(b,peer,o){
    if(!peer||peer.x>=o.x||peer.font!==o.font||peer.weight!==o.weight||
       Math.abs(peer.size-o.size)>.01||peer.tracking||o.tracking||
       o.lift.repair||peer.lift.repair||o.lift.inkMask||peer.lift.inkMask||
       peer.align!=='left'||o.align!=='left'||o.explicitTracking||peer.explicitTracking||
       [peer,o].some(t=>!/^\p{Script=Latin}[\p{Script=Latin}\p{M}'’]+$/u.test(t.text)))return;
    const s=b.capture.scale,now=measure(peer,o,s);
    if(!now||now.frame<0||now.visible<.45*o.size)return;
    const ctx=document.createElement('canvas').getContext('2d');
    fontFor(ctx,peer);
    if(!document.fonts.check(ctx.font,peer.text+' '+o.text))return;
    const space=ctx.measureText(' ').width;
    if(space<.12*o.size||space>.75*o.size)return;
    const pen=now.left.origin+now.left.advance+space;
    const x=o.x+Math.round((pen-now.right.origin)*s)/s;
    if(o.x-x<Math.max(2,o.size*.18)||o.x-x>o.size||!clear(b,peer,o,x))return;
    const after=measure(peer,{...o,x},s);
    if(!after||after.visible<Math.max(1/s,.1*o.size)||after.visible>o.size*.65)return;
    return {peer:peer.id,x,visible:after.visible,before:now.visible,frame:now.frame};
  }
  function approved(b,o,a,width){
    const m=o.wordSpacing;
    if(!m||a.x!==m.x||width!==b.capture?.width||!o.lift||o.lift.y!==a.y)return;
    const peer=b.items.find(v=>v.id===m.peer&&v.kind==='text'&&!v.hidden&&!v.direction);
    if(!peer||peer.x>=a.x||peer.font!==a.font||peer.weight!==a.weight)return;
    const gap=measure(peer,a,b.capture.scale);
    if(gap?.visible===m.visible)return {visible:gap.visible,peer};
  }
  return {measure,bounds,suggest,approved};
})();
