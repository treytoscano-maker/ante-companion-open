'use strict';
// A cooperating preview. Only its scrubbed, visible framebuffer crosses into
// the editor. Neither layer geometry nor a DOM tree is used for picking.
const Orbit = (() => {
  const colours = {tour:['#d6ff53','#375309','#111419','#f3f4ee'],poster:['#ff95b0','#65052b','#190e1b','#fff3f6']};
  const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
  function type(c,text,x,y,sz,weight=600,spacing=0,font='Hanken',align='left'){
    c.font=weight+' '+sz+'px "'+font+'", Helvetica, sans-serif';
    c.textAlign=align;c.textBaseline='alphabetic';
    if('letterSpacing' in c)c.letterSpacing=spacing+'px';
    c.fillText(text,x,y);
  }
  function stamp(c,x,y,r,col){
    c.save();c.translate(x,y);c.strokeStyle=col;c.lineWidth=r*.17;
    for(let i=0;i<4;i++){c.rotate(Math.PI/4);c.beginPath();c.ellipse(0,0,r*.36,r,0,0,2*Math.PI);c.stroke()}
    c.restore();
  }
  // Layered tilted rings drawn back to front along a bent path.
  function orbit(c,x,y,scale,palette,poster){
    const [lime,deep,bg]=palette;
    c.save();c.translate(x,y);c.scale(scale,scale);c.rotate(poster?.45:-.42);
    const shape=[];
    for(let i=0;i<74;i++){
      const t=i/73*Math.PI*2;
      shape.push({x:127*Math.cos(t),y:152*Math.sin(t),z:Math.sin(t+.68),t});
    }
    for(const p of shape.sort((a,b)=>a.z-b.z)){
      c.save();c.translate(p.x,p.y);
      c.rotate(p.t+Math.sin(p.t*2)*.38+.22);
      const radius=90+22*Math.sin(p.t*3+1);
      const g=c.createLinearGradient(-radius,-50,radius,65);
      g.addColorStop(0,lime);g.addColorStop(.15,deep);g.addColorStop(.34,lime);
      g.addColorStop(.54,poster?'#ffd0e2':'#edffac');g.addColorStop(.81,deep);g.addColorStop(1,lime);
      c.globalAlpha=.78+.22*p.z;
      c.beginPath();c.ellipse(0,0,radius,35+14*Math.cos(p.t+.3),0,0,2*Math.PI);
      c.fillStyle=bg;c.fill();c.strokeStyle=g;c.lineWidth=4;c.stroke();
      c.lineWidth=1;c.strokeStyle=lime;c.stroke();c.restore();
    }
    c.restore();
  }
  function paintPage(c,state){
    const {sample,width,height,scale,scroll,menu,version}=state,poster=sample==='poster',phone=width<560;
    const palette=colours[sample],[lime,deep,bg,fg]=palette;
    const base=phone?390:1160,k=width/base,margin=phone?24:62;
    const mono=(str,x,y,sz=phone?11:16,align='left')=>type(c,str,x,y,sz,600,-.2,'Spline Mono',align);
    const rule=y=>{c.fillStyle=fg+'44';c.fillRect(margin,y,base-margin*2,1.2)};
    const pill=(x,y,w,h,text)=>{
      c.fillStyle=lime;c.beginPath();c.roundRect(x,y,w,h,h/2);c.fill();
      c.fillStyle=bg;type(c,text,x+h*.44,y+h*.63,h*.37,780,-.65);
      c.strokeStyle=bg;c.lineWidth=h*.037;
      const a=x+w-h*.6,b=y+h*.5,d=h*.12;
      c.beginPath();c.moveTo(a-d,b+d);c.lineTo(a+d,b-d);c.lineTo(a+d,b+d);
      c.moveTo(a+d,b-d);c.lineTo(a-d,b-d);c.stroke();
    };
    c.save();c.scale(scale*k,scale*k);c.translate(0,-scroll/k);
    c.fillStyle=bg;c.fillRect(0,0,base,2100);
    const headline=poster?'MIAMI':'ORBIT', city=poster?'MIAMI, FL':'BROOKLYN, NY';
    const header=phone?62:88;
    stamp(c,margin+(phone?11:17),header/2,phone?12:18,lime);
    c.fillStyle=fg;type(c,'PHASE',margin+(phone?29:46),header/2+(phone?6:9),phone?18:29,880,-1.3);
    mono(phone?'TOUR    +':'TOUR      MUSIC      TICKETS    +',base-margin,header/2+(phone?4:6),phone?12:16,'right');
    rule(header);
    c.fillStyle=lime;mono(poster?'02   /   SOUTH COAST':'01   /   NORTH AMERICA',margin,phone?104:184);
    c.fillStyle=fg;
    const line=poster?'NIGHTS':'LIVE';
    type(c,headline,margin-(phone?4:8),phone?191:333,phone?94:171,930,phone?-6:-11);
    type(c,line,margin-(phone?4:8),phone?266:463,phone?94:171,930,phone?-6:-11);
    orbit(c,phone?198:840,phone?429:365,phone?.59:1.02,palette,poster);
    const h=phone?48:62;
    pill(margin,phone?608:534,phone?164:214,h,version===1?'Get tickets':'Reserve');
    const foot=phone?687:668;
    rule(foot);c.fillStyle=fg;
    mono(city,margin,foot+(phone?32:51),phone?13:19);
    mono(poster?'AUG 14':'JUL 30',base-margin-(phone?0:190),foot+(phone?32:51),phone?13:19,'right');
    if(!phone)mono('8:00 PM',base-margin,foot+51,19,'right');
    const y=foot+(phone?100:142);
    c.fillStyle=lime;mono('NEXT STOPS   /   2027',margin,y);
    const stops=[['BROOKLYN','JUL 30'],['BOSTON','AUG 04'],['MIAMI','AUG 14'],['AUSTIN','AUG 18'],['DENVER','AUG 22'],['PORTLAND','SEP 12']];
    stops.forEach(([place,date],i)=>{
      const top=y+(phone?22:38)+i*(phone?76:112);rule(top);
      c.fillStyle=fg;type(c,place,margin,top+(phone?46:72),phone?28:48,800,-1.2);
      mono(date,base-margin,top+(phone?42:64),phone?13:20,'right');
    });
    if(menu){
      const w=phone?230:340,x=base-w-margin,y=scroll/k+header-4;
      c.fillStyle=fg;c.beginPath();c.roundRect(x,y,w,phone?184:260,18);c.fill();
      c.fillStyle=bg;type(c,'Tickets',x+24,y+(phone?40:54),phone?26:34,820,-1);
      mono(poster?'Miami   /   AUG 14':'Brooklyn   /   JUL 30',x+24,y+(phone?81:119));
      pill(x+21,y+(phone?113:161),w-42,phone?48:65,'Continue');
    }
    c.restore();
  }
  function render(state){
    const {sample,width,height,scale,scroll,menu,version,redact}=state;
    if(!Object.hasOwn(colours,sample)||![390,768,1160].includes(width)||![1,2].includes(scale)||
      !Number.isInteger(scroll)||scroll<0||scroll>480||height!==sizes[width]||!Number.isSafeInteger(version)||version<1||typeof menu!=='boolean')
      throw Error('Choose a supported test viewport.');
    const surface=canvas(width*scale,height*scale),c=surface.getContext('2d',{alpha:false});
    paintPage(c,state);
    // Sensitive UI is owned by the preview and never drawn to export pixels.
    if(redact){
      c.save();c.scale(scale,scale);c.fillStyle='#454850';c.fillRect(0,height-74,width,74);
      c.fillStyle='#ffffff';type(c,'Private field and frame excluded',16,height-29,15);c.restore();
    }
    const metadata={source:'preview',route:sample==='tour'?'/tour':'/miami',version,
      width,height,scale,scrollX:0,scrollY:scroll,menu,redacted:!!redact};
    return {surface,metadata};
  }
  const sizes={1160:760,768:680,390:748};
  const initial=(sample='tour')=>({sample,width:1160,height:760,scale:1,scroll:0,menu:false,version:1,redact:false});
  return {render,initial,sizes};
})();
