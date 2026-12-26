'use strict';
// Share the exact encoded bytes between Review, ZIP and single PNG exports.
function pngBytes(url){
  if(!/^data:image\/png;base64,iVBORw0KGgo/.test(url))throw Error('A PNG preview is missing.');
  const data=url.slice(22);
  if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(data);
  const raw=atob(data),bytes=new Uint8Array(raw.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}
// Store PNGs without recompressing. Only reviewed files are admitted.
// UTF-8 prompt + fixed ASCII names, no paths, project data or hidden metadata.
function replyBundle(text,images){
  if(typeof text!=='string'||!text.trim()||text.length>24000||images.length<1||images.length>2)
    throw Error('Review the text and images before saving.');
  const encode=s=>new TextEncoder().encode(s);
  const files=[['prompt.txt',encode(text)]];
  for(const [i,image] of images.entries()){
    files.push([i?'Kodo-direction.png':'Kodo-clean.png',pngBytes(image.url)]);
  }
  const table=new Uint32Array(256);
  for(let i=0;i<256;i++){
    let v=i;for(let j=0;j<8;j++)v=v&1?(v>>>1)^0xedb88320:v>>>1;
    table[i]=v;
  }
  const le=(fields)=>{
    const out=new Uint8Array(fields.reduce((a,f)=>a+f[0],0)),view=new DataView(out.buffer);
    let pos=0;
    for(const [len,n] of fields){
      if(len===2)view.setUint16(pos,n,true);else view.setUint32(pos,n,true);
      pos+=len;
    }
    return out;
  };
  let records=[],index=[],offset=0,dirSize=0;
  for(const [filename,data] of files){
    const name=encode(filename);
    let crc=0xffffffff;
    for(let i=0;i<data.byteLength;i++)crc=(crc>>>8)^table[(crc^data[i])&255];
    const head=[[2,20],[2,2048],[2,0],[2,0],[2,33],[4,crc^0xffffffff],[4,data.byteLength],[4,data.byteLength],[2,name.byteLength],[2,0]];
    const local=le([[4,0x04034b50],...head]);
    const entry=le([[4,0x02014b50],[2,20],...head,[2,0],[2,0],[2,0],[4,0],[4,offset]]);
    records.push(local,name,data);index.push(entry,name);
    offset+=local.byteLength+name.byteLength+data.byteLength;
    dirSize+=entry.byteLength+name.byteLength;
  }
  const end=le([[4,0x06054b50],[2,0],[2,0],[2,files.length],[2,files.length],[4,dirSize],[4,offset],[2,0]]);
  return new Blob([...records,...index,end],{type:'application/zip'});
}
if(typeof module!=='undefined')module.exports=replyBundle;
