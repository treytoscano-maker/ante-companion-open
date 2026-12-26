module.exports=async({p,hello,page,state,check})=>{
 const fs=require('node:fs');
 const data=await p.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=1024;c.height=620;const g=c.getContext('2d');
    const h=g.createLinearGradient(0,0,550,610);h.addColorStop(0,'#b99c7f');h.addColorStop(.47,'#7a5256');h.addColorStop(1,'#1b2738');g.fillStyle=h;g.fillRect(0,0,1024,620);
    for(let i=0;i<11;i++){g.beginPath();g.moveTo(0,620);for(let x=0;x<=1024;x+=2)g.lineTo(x,96+i*50+32*Math.sin(x/(98+i*6)+i*1.1)+20*Math.sin(x/55+.08*i)+8*Math.cos(x/12+i*.9));g.lineTo(1024,620);g.closePath();g.fillStyle='rgba('+(25+i)+','+(34+i*2)+','+(63+i*2)+',.25)';g.fill()}
    g.fillStyle='#eea97d';g.beginPath();g.arc(734,176,81,0,Math.PI*2);g.fill();
    g.fillStyle='#f6cfaa';g.font='600 20px Hanken';g.fillText('RIDGELINE     /     FIELD NOTES    04',70,75);
    g.fillStyle='#fff';g.font='750 74px Hanken';g.fillText('The final ascent',68,284);
    g.font='600 26px Hanken';g.fillText('From the valley to the ridge',70,351);
    g.fillStyle='#f6cfaa';g.fillRect(70,521,168,3);
    return c.toDataURL()
 });
 fs.writeFileSync('evidence/Landscape.png',Buffer.from(data.split(',')[1],'base64'));
 const m=await page(1320),h=await hello(m,'evidence/Landscape.png');
 const key=k=>m.keyboard.press(k),summary=()=>state(m);
 const change=async()=>m.evaluate(()=>{
    const b=current(),c=document.createElement('canvas');c.width=1024;c.height=620;const t=c.getContext('2d');renderBoard(t,b,b.width);
    const pixels=t.getImageData(0,0,c.width,c.height).data;t.clearRect(0,0,1024,620);t.drawImage(picture(b.items[0].src),0,0);const ref=t.getImageData(0,0,1024,620).data;
    let outside=0,source=0,destination=0,other=0;
    for(let j=0;j<pixels.length;j+=4){const x=j/4%1024,y=Math.floor(j/4/1024);
      if(ref[j]===pixels[j]&&ref[j+1]===pixels[j+1]&&ref[j+2]===pixels[j+2])continue;
      if(x>=55&&x<435&&y>=315&&y<370)source++;
      else if(x>=53&&x<438&&y>=395&&y<454)destination++;
      else outside++;
    }
    return {outside,source,destination}
 });
 await key('Shift+m');await h.drag(55,315,435,370);
 await m.screenshot({path:'evidence/marked-text.png'});
 check(await m.locator('[data-do=pick-ink]').isVisible(),'offers lettering isolation over uneven scene');
 await h.drag(200,340,200,420);check((await summary()).items.length===0,'accidental move cannot cut striped rectangle');
 await h.click('pick-ink');await m.waitForFunction(()=>current().items.some(a=>a.lift?.inkMask&&picture(a.src).naturalWidth));
 await h.drag(210,340,210,420);console.log('Moved',await summary());
 await m.screenshot({path:'evidence/letter-moved.png'});
 const delta=await change();console.log('pixel delta',delta);
 check(delta.source>300&&delta.destination>300&&delta.source<6400&&delta.destination<6400&&delta.outside===0,'no adjacent marks or rectangular hole');
 await m.evaluate(()=>validate(doc));
 await key('Meta+z');await key('Meta+z');const clean=await change();check(clean.source+clean.destination+clean.outside===0,'undo restores every original pixel');
 await h.drag(55,315,435,370);check((await summary()).items.length===0,'plain V drag on mixed artwork never cuts');
 await key('Escape');
 await h.drag(170,345,170,425);
 const picked=await m.evaluate(()=>{
   const [source,item,...other]=current().items;
   if(!item||other.length||item.lift?.source!==source.id||item.lift.repair)return;
   const {x,y,w,h,lift,fill}=item;
   return {x,y,w,h,fill,dx:x-lift.x,dy:y-lift.y,isolation:lift.inkMask||lift.matte==='letters'};
 });
 check(picked?.isolation&&Math.abs(picked.y-412)<2&&Math.abs(picked.dx)<.01&&Math.abs(picked.dy-80)<.01&&
   picked.w>300&&picked.h<32,'V drag on a detected white line separates the whole line directly');
 await m.waitForFunction(()=>current().items.some(o=>o.lift&&picture(o.src).naturalWidth));
 const diff=await change();console.log('direct move',diff);
 check(diff.source>2200&&diff.source<3800&&diff.destination>2200&&diff.destination<3800&&!diff.outside,
   'direct gesture changes only source and destination lettering');
 await m.evaluate(()=>KD.validateCopy(snapshot()));
 await h.click('review');
 await m.waitForFunction(()=>$('replyText')?.value.includes('white lettering')&&$('attachment').naturalWidth===1024);
 check(/estimat.*(background|photo)/i.test(await m.locator('#replyText').inputValue()),'review flags estimated photo reconstruction');
 await m.close()
}
