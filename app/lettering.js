'use strict';
// Estimate straight text on a solid background from the frozen pixels alone.
// A gap must be visibly clear before we let it divide a word or a letter.
// Touching glyphs stay together. No document text or project data is read.
const Lettering=(()=>{
  function analyze(img,a,scale,cover){
    const w=a.w*scale,h=a.h*scale;
    if(w*h>2600000||w<2||h<3||a.surface)return;
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d',{willReadFrequently:true});
    c.drawImage(img,a.x*scale,a.y*scale,w,h,0,0,w,h);
    const data=c.getImageData(0,0,w,h).data,bg=cover.slice(1).match(/../g).map(x=>parseInt(x,16));
    const map=new Uint8Array(w*h),columns=new Uint8Array(a.w);
    let max=0;
    for(let p=0;p<map.length;p++){
      const i=p*4;
      map[p]=Math.max(Math.abs(data[i]-bg[0]),Math.abs(data[i+1]-bg[1]),Math.abs(data[i+2]-bg[2]));
      max=Math.max(max,map[p]);
      const x=Math.floor((p%w)/scale);
      columns[x]=Math.max(columns[x],map[p]);
    }
    if(max<(a.faint?5:18))return;
    const floor=Math.min(8,max*.045);
    let top=h,bottom=0;
    for(let p=0;p<map.length;p++)if(map[p]>floor){
      const y=Math.floor(p/w);top=Math.min(top,y);bottom=Math.max(bottom,y+1);
    }
    const height=(bottom-top)/scale;
    if(height<3)return;
    const pieces=[];let i=0;
    while(i<a.w){
      if(columns[i]<=floor){i++;continue}
      const x=i;while(i<a.w&&columns[i]>floor)i++;
      // Columns occupied at different heights still have a clean
      // boundary (e.g. the bowl of P above the foot of a). Require a
      // deep valley between solid strokes, not just one faint column.
      const seams=[];
      for(let j=x+1;j<i;j++){
        let cross=0;
        for(let y=0;y<h;y++){
          const pos=j*scale+y*w;
          cross+=Math.min(map[pos-1],map[pos])/max;
          if(cross>.48*scale)break;
        }
        if(cross>.48*scale)continue;
        const last=seams.at(-1);
        if(last&&j===last.end+1){
          if(cross<last.cross){last.x=j;last.cross=cross}
          last.end=j;
        }else seams.push({x:j,end:j,cross});
      }
      const dark=(l,r)=>columns.subarray(l,r).some(v=>v>max*.64);
      let start=x;
      for(const edge of seams){
        if(!dark(start,edge.x)||!dark(edge.x,i))continue;
        pieces.push({left:start,right:edge.x});start=edge.x;
      }
      pieces.push({left:start,right:i});
    }
    if(!pieces.length||pieces.length>240)return;
    const words=[];
    // A hairline antialias pixel may touch the next glyph. Keep it with
    // the closest run. Never trim real ink to fabricate a clean boundary.
    for(const part of pieces){
      const prev=words.at(-1);
      if(prev&&part.left-prev.right<Math.max(2,height*.205)){
        prev.right=part.right;prev.pieces.push(part);
      }else words.push({...part,pieces:[part]});
    }
    function nearest(list,x){
      const gap=r=>Math.max(0,r.left-x,x-r.right);
      return list.reduce((best,r)=>gap(r)<gap(best)?r:best);
    }
    function boundsOf(run){
      const all=run===null;
      const left=all?0:run.left,right=all?a.w:run.right;
      const r={...a,x:a.x+left,w:right-left};
      if(!all){
        // Include antialiased columns up to the midpoint of a clear gap.
        let l=left,rgt=right;
        while(l>0&&columns[l-1]<=floor)l--;
        while(rgt<a.w&&columns[rgt]<=floor)rgt++;
        const extra=Math.min(2,Math.ceil((left-l)/2));
        r.x-=extra;r.w+=extra+Math.min(2,Math.floor((rgt-right)/2));
      }
      return r;
    }
    function at(x){
      const word=nearest(words,x-a.x),piece=nearest(word.pieces,x-a.x);
      const letter=piece.right-piece.left<height*1.15&&piece.right-piece.left>=1;
      return {line:a,word:boundsOf(word),letter:letter?boundsOf(piece):null,
        wordParts:word.pieces,letterParts:letter?[piece]:null,lineParts:words.length===1?pieces:null};
    }
    return {at,inkHeight:height,words,guess:parts=>estimate(parts,map,w,scale,max,bottom-top)};
  }

  // Compare a small, isolated glyph against local type samples. This is
  // deliberately conservative. Low confidence leaves the field empty.
  const grid=18,library=new Map();
  function shape(alpha,width,x1,x2,height,peak){
    let left=x2,right=x1,top=height,bottom=0;
    for(let y=0;y<height;y++)for(let x=x1;x<x2;x++)if(alpha[y*width+x]>peak*.24){
      left=Math.min(x,left);right=Math.max(right,x+1);top=Math.min(top,y);bottom=Math.max(y+1,bottom);
    }
    if(left>=right||bottom<=top)return;
    const pixels=new Float32Array(grid*grid),w=right-left,h=bottom-top;
    for(let y=0;y<grid;y++)for(let x=0;x<grid;x++){
      let value=0;
      for(const v of [.25,.75])for(const u of [.25,.75])
        value+=alpha[(top+Math.floor((y+v)*h/grid))*width+left+Math.floor((x+u)*w/grid)];
      pixels[y*grid+x]=value/(4*peak);
    }
    return {pixels,ratio:w/h,h};
  }
  function templates(size){
    if(library.has(size))return library.get(size);
    const variants=new Map(),sheet=document.createElement('canvas'),side=size+20;
    const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&?!.';
    sheet.width=letters.length*side;sheet.height=side;
    const c=sheet.getContext('2d',{willReadFrequently:true});
    for(const font of ['Arial','Hanken','Spline Mono']){
      for(const weight of [400,700,900]){
        if(font==='Arial'&&weight===900)continue;
        c.clearRect(0,0,sheet.width,side);c.font=weight+' '+size+'px "'+font+'"';
        for(let i=0;i<letters.length;i++)c.fillText(letters[i],i*side+7,size-1);
        const bytes=c.getImageData(0,0,sheet.width,side).data,alpha=new Uint8Array(side*sheet.width);
        for(let i=0;i<alpha.length;i++)alpha[i]=bytes[4*i+3];
        const list=[];
        for(let i=0;i<letters.length;i++){
          const s=shape(alpha,sheet.width,i*side,(i+1)*side,side,255);
          if(s)list.push({...s,char:letters[i]});
        }
        variants.set({font,weight},list);
      }
    }
    if(library.size>=8)library.delete(library.keys().next().value);
    library.set(size,variants);
    return variants;
  }
  function estimate(parts,alpha,width,scale,max,h){
    if(!parts?.length||parts.length>24||h<8)return;
    const shapes=parts.map(r=>shape(alpha,width,r.left*scale,r.right*scale,alpha.length/width,max));
    if(shapes.some(s=>!s||s.ratio>1.85))return;
    let best;
    const n=Math.round(h/scale);
    const sizesToTry=new Set(n>=44?[62]:[n+1,Math.round(n*1.35),62]);
    for(const size of sizesToTry)for(const [font,lib] of templates(size)){
      let score=0,text='',error=0;
      const sizes=[];
      for(const a of shapes){
        let nearest=1,match;
        for(const b of lib){
          const ratio=Math.abs(Math.log(a.ratio/b.ratio));
          if(ratio>.46)continue;
          let d=0;
          for(let j=0;j<a.pixels.length;j++)d+=Math.abs(a.pixels[j]-b.pixels[j]);
          d=d/a.pixels.length+ratio*.19;
          if(d<nearest){nearest=d;match=b}
        }
        if(!match||nearest>.24){text='';break}
        text+=match.char;score+=nearest;error=Math.max(error,nearest);sizes.push(size*a.h/(match.h*scale));
      }
      if(text&&(!best||best.score>score))best={text,score,error,...font,size:round(sizes.sort((a,b)=>a-b)[Math.floor(sizes.length/2)])};
    }
    if(!best||best.score/shapes.length>.14||best.error>.19)return;
    // Tiny dotted stems and bare vertical strokes are ambiguous. A
    // missing dot should not silently change an l to an i.
    for(let i=0;i<best.text.length;i++)if(/[ij]/.test(best.text[i])){
      const a=shapes[i];let rows=0;
      for(let y=2;y<grid/2;y++)if(a.pixels.subarray(y*grid,(y+1)*grid).every(v=>v<.2))rows++;
      if(!rows)return;
    }
    if(best.text.length===1&&/^[Il1]$/.test(best.text)&&shapes[0].h<h*.86)return;
    return best;
  }
  return {analyze};
})();
