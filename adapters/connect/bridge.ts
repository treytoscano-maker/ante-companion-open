import {App, PostMessageTransport} from "@modelcontextprotocol/ext-apps";

type Reference={fileId:string, mimeType?:string};
type FileHost={
  requestModal?:(options:{template:string})=>Promise<unknown>;
  requestDisplayMode?:(options:{mode:"fullscreen"})=>Promise<unknown>;
  selectFiles?:()=>Promise<Reference[]>;
  getFileDownloadUrl?:(p:{fileId:string})=>Promise<{downloadUrl:string}>;
};
declare const NativeChannel:{available():boolean};
const embedded=window.parent!==window;
const mac=!embedded&&NativeChannel.available();
const api=()=>embedded?(window as any).openai as FileHost|undefined:undefined;
const app=new App({name:"kodo-images",version:"0.2.4"},{},{strict:true,autoResize:false});
let connected=false,ended=false,epoch=0,instance="",offered="",inputId="",inputUrl="",unsubscribed=false;
const notify=()=>window.dispatchEvent(new Event("kodo-host"));
const snapshot=()=>({ended,connected,destinationEpoch:epoch,bound:false,ready:false,state:"idle",
  fileDownloads:!!(connected&&!ended&&app.getHostCapabilities()?.downloadFile),
  reason:ended?"Panel disconnected. Save the reviewed files locally.":"Check the original ChatGPT or Freebuff draft before pasting. Nothing is sent."});
const downloads=async({name,url}:{name:string,url:string})=>{
  if(!snapshot().fileDownloads||!/^Kodo-(?:reply\.zip|(?:clean|direction)\.png)$/.test(name))return false;
  const mimeType=name.endsWith(".zip")?"application/zip":"image/png";
  const prefix="data:"+mimeType+";base64,";
  if(!url.startsWith(prefix))return false;
  try {
    const r=await app.downloadFile({contents:[{type:"resource",resource:{uri:"file:///"+name,mimeType,blob:url.slice(prefix.length)}}]},{timeout:6000});
    return r.isError!==true;
  }catch{return false}
};
const end=()=>{
  if(ended)return;
  ended=true;connected=false;epoch++;offered=inputId=inputUrl="";notify();
};
const idOK=(id:unknown):id is string=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,256}$/.test(id);
function sourceState(){
  const pick=api();
  return {epoch,ended,embedded,mac,
    expand:!document.documentElement.hasAttribute("data-comment-window")&&!!(connected&&!ended&&instance&&(pick?.requestModal||pick?.requestDisplayMode)),
    attachment:!!(connected&&!ended&&offered),
    library:!!(connected&&!ended&&instance&&pick?.selectFiles&&pick?.getFileDownloadUrl)};
}
// Only request presentation on a click. Let the host bind the current
// template and attachment. Never pass a link, message or draft in parameters.
async function expand(){
  if(!sourceState().expand)return false;
  const pick=api(),at=epoch;
  try {
    if(pick?.requestModal)await pick.requestModal({template:"ui://kodo/comment-window-v1.html"});
    else if(pick?.requestDisplayMode)await pick.requestDisplayMode({mode:"fullscreen"});
    else return false;
    return !ended&&epoch===at;
  }catch{return false}
}
async function loadFile(library:boolean,signal:AbortSignal){
  const at=epoch,ref=offered,current=()=>!ended&&!signal.aborted&&at===epoch&&instance&&connected;
  if(!current()||!(library?sourceState().library:sourceState().attachment))throw Error();
  let id=ref;
  const host=api();
  if(library){
    const files=await host!.selectFiles!();
    if(!current()||!Array.isArray(files)||files.length!==1||!idOK(files[0]?.fileId))throw Error();
    id=files[0].fileId;
  }
  // If a fresh link is available prefer it. A failed refresh never retries
  // with a stale URL. Raw tool input may only supply the exact bound file.
  const link=host?.getFileDownloadUrl?(await host.getFileDownloadUrl({fileId:id})).downloadUrl:
    !library&&id===inputId?inputUrl:"";
  if(!current()||typeof link!=="string"||link.length>12288)throw Error();
  const url=new URL(link);
  if(url.origin!=="https://files.oaiusercontent.com"||url.username||url.password||url.hash||
    url.protocol!=="https:"||url.pathname==="/")throw Error();
  const timeout=new AbortController(),timer=setTimeout(()=>timeout.abort(),18000);
  const cancel=()=>timeout.abort();
  signal.addEventListener("abort",cancel,{once:true});
  try{
    const res=await fetch(url,{signal:timeout.signal,credentials:"omit",referrerPolicy:"no-referrer",
      cache:"no-store",redirect:"error",mode:"cors"});
    const type=res.headers.get("content-type")?.split(";")[0].toLowerCase().trim();
    if(!current()||!res.ok||!res.body||!type||!["image/png","image/jpeg","image/webp"].includes(type)||
        Number(res.headers.get("content-length"))>24000000)throw Error();
    const reader=res.body.getReader(),chunks:BlobPart[]=[];
    let count=0;
    for(;;){
      const {done,value}=await reader.read();
      if(!current())throw Error();
      if(done)break;
      if((count+=value.length)>24000000)throw Error();
      chunks.push(new Uint8Array(value));
    }
    if(count===0)throw Error();
    return new Blob(chunks,{type});
  }finally{clearTimeout(timer);cancel();signal.removeEventListener("abort",cancel)}
}
function consumed(){
  if(!offered)return;
  offered=inputId=inputUrl="";unsubscribed=true;notify();
}
// Deliberately no message API. An active draft is not an authenticated destination.
Object.assign(window,{kodoHost:Object.freeze({
  manualOnly:true,inApp:embedded||mac,snapshot,prepare:snapshot,validate:()=>"",download:downloads,
  sourceState,loadFile,consumed,expand
})});
if(embedded){
  let parentOrigin:string|undefined;
  window.addEventListener("message",ev=>{
    if(ev.source!==window.parent||ev.data?.jsonrpc!=="2.0")return;
    if(parentOrigin===undefined)parentOrigin=ev.origin;
    if(parentOrigin!==ev.origin){ev.stopImmediatePropagation();end()}
  },true);
  app.ontoolinput=({arguments:args})=>{
    const file=args?.image as {file_id?:string;download_url?:string}|undefined;
    if(ended||!file)return;
    if(unsubscribed)return end();
    if(!idOK(file.file_id)||typeof file.download_url!=="string"||file.download_url.length>12288||
      (offered&&offered!==file.file_id)||(inputId&&inputId!==file.file_id))return end();
    inputId=file.file_id;inputUrl=file.download_url;
  };
  app.ontoolresult=result=>{
    if(ended)return;
    if(unsubscribed){
      if(result.isError||instance!==result._meta?.["kodo/instance"])end();
      return;
    }
    const id=result._meta?.["kodo/instance"],file=result._meta?.["kodo/fileId"];
    const source=(result.structuredContent as any)?.source;
    if(result.isError||typeof id!=="string"||!/^[a-f0-9-]{36}$/i.test(id)||
       !["attachment","picker"].includes(source)||
       (source==="attachment"?!idOK(file):file!==undefined)||
       (inputId&&inputId!==file)||(instance&&(instance!==id||offered!==(file||""))))return end();
    if(!instance)epoch++;
    instance=id;offered=typeof file==="string"?file:"";notify();
  };
  app.onhostcontextchanged=()=>notify();
  app.ontoolcancelled=end;
  app.onteardown=async()=>{end();return {}};
  window.addEventListener("pagehide",end);
  app.connect(new PostMessageTransport(window.parent,window.parent),{timeout:5500}).then(()=>{
    if(!ended){connected=true;notify()}
  }).catch(end);
}
