const fs=require('node:fs');
const html=f=>fs.readFileSync(f,'utf8');
const base=file=>fs.readFileSync(file).toString('base64');
const scene=base('native/Landscape.png');
const frame=base('dist/Quick-Edit.html');
const strip=base('native/Tools.html');
const markup=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; frame-src 'self' about:; worker-src blob:; connect-src 'none';base-uri 'none'">
<title>Ante Companion · Demo</title>
<style>
*{box-sizing:border-box}html{color-scheme:light dark}
body{font:15px/1.5 system-ui,sans-serif;background:#18191b;color:#eef0f6;margin:0;letter-spacing:-.2px}
header,main{width:min(1024px,calc(100vw - 58px),calc((100dvh - 236px)*1.65));min-width:min(340px,92vw);margin:auto}
header{display:flex;justify-content:space-between;align-items:center;height:80px}
header strong{letter-spacing:-.7px;font-size:20px}
button{background:none;color:inherit;border:0;font:inherit;cursor:pointer;border-radius:8px;padding:7px 12px}
button:hover{background:#858da71d}#new{background:#e6ebff;color:#28386d;font-weight:580}
p{margin:16px 0 20px}#image{position:relative;aspect-ratio:1024/620;width:100%}
img,iframe{display:block;border:0;width:100%}iframe{position:absolute;inset:0;height:100%}
#tools{position:relative;max-width:636px;width:min(95vw,636px);margin:10px auto;height:50px;border-radius:15px;box-shadow:0 2px 7px #0002,0 9px 28px #0002}
#hint{font-size:13px;color:#adb0ba;text-align:center;margin:21px 14px}
[hidden]{display:none!important}
body.full #editor{position:fixed;height:calc(100dvh - 74px);z-index:1}
body.full #tools{position:fixed;inset:auto 0 2px;z-index:2}
@media(prefers-color-scheme:light){body{background:#f5f5f4;color:#27282b}#hint{color:#585b66}}
</style></head>
<body><header><strong>Ante Companion <span style="opacity:.46;font-weight:450">/ Demo</span></strong><button id="review">Review</button><button id="new" hidden>Resume edit</button></header>
<main><p>Click a layer or drag with <b>Group</b> to select several. Drag a corner to resize, then choose <b>Done</b>.</p>
<div id="image"><img id="original" alt="Landscape example" src="data:image/png;base64,${scene}"><iframe hidden title="Editing the example" id="editor"></iframe></div></main>
<iframe hidden id="tools" title="In-place controls"></iframe>
<p id="hint">Opening the local example…</p>
${html('work/receiver.html')}
<script>
${html('work/receiver.js')}
const el=id=>document.getElementById(id),editor=el('editor'),bar=el('tools'),resume=el('new');
function mount(f,data){
  return new Promise(resolve=>{
    f.onload=()=>resolve(f.contentWindow);
    f.srcdoc=new TextDecoder().decode(Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
  })
}
(async()=>{
  const [e,t]=await Promise.all([mount(editor,'${frame}'),mount(bar,'${strip}')]);
  const setVisible=v=>{
    editor.hidden=bar.hidden=!v;resume.hidden=v;
    document.body.classList.toggle('full',v&&expanded);
    el('hint').textContent=v?'Scroll to zoom   ·   Space + drag to pan   ·   0 to fit':'The original is visible. Your changes are kept until you close this page.';
    if(v)e.focus()
  };
  let expanded=false;
  const receive=sampleDrafts(setVisible);
  el('review').onclick=()=>{setVisible(true);e.InPlace.perform('review')};
  e.inPlaceDemo=(op,data={})=>{
    if(op==='packet')return receive(data);
    const {state}=data;
    if(op==='tuck')setVisible(false);
    if(op==='state'){
      t.applyState(state);
      expanded=state.expanded;document.body.classList.toggle('full',expanded&&!editor.hidden);
    }
  };
  t.demoAction=id=>{if(id==='hide')setVisible(false);else {e.focus();e.InPlace.perform(id)}};
  resume.onclick=()=>setVisible(true);
  setVisible(true);
  await e.document.fonts.ready;
  await e.InPlace.load(el('original').src);
})().catch(err=>{el('hint').textContent='Unable to load the example.';console.error(err)});
</script></body></html>`;
fs.writeFileSync("Try Precision.html",markup);
fs.writeFileSync("dist/Try Field notes.html",markup.replace(scene,()=>base('native/Field.png'))
  .replace("Landscape example","Field notes example").replace('1024/620','810/608')
  .replace('min(1024px','min(688px').replace('*1.65','*1.33')
  .replace('Click a layer or drag with <b>Group</b> to select several.', 'Click <b>Field notes</b> to select the pill or its label.'));
