'use strict';
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '../..');
const load = file => fs.readFileSync(path.resolve(root, file), 'utf8');
const htmlScript = code => '<script>'+code.replace(/<\/script/gi, '<\\/script')+'</script>';
module.exports=function panelHTML(bridge, extras={}) {
  const encoded=(asset,type)=>'data:'+type+';base64,'+fs.readFileSync(path.join(root,'app',asset)).toString('base64');
  const resources={'assets/ante-mark.svg':encoded('assets/ante-mark.svg','image/svg+xml'),
    'assets/sample.png':encoded('assets/sample.png','image/png')};
  const css=load('app/style.css').split('\n').filter(line=>!line.startsWith('@font-face') ||
    /hanken-grotesk|spline-sans-mono|Fraunces\.ttf|InstrumentSans\.ttf/.test(line)).join('\n')
    .replace(/url\((assets\/[^)]+)\)/g,(_,asset)=>'url('+encoded(asset,asset.endsWith('.ttf')?'font/ttf':'font/woff2')+')');
  const licenses=['Hanken-Grotesk-OFL.txt','Spline-Sans-Mono-OFL.txt','Fraunces-OFL.txt','Instrument-Sans-OFL.txt'].map(f=>load('app/assets/'+f)).join('\n');
  return load('app/index.html').replace('After Hours','Quick Edit')
    .replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+css+(extras.css||'')+'</style>\n<!--'+licenses.replaceAll('--','- -')+'-->')
    .replace(/<script src="(\w+\.js)"><\/script>/g,(_,name)=>{
      if(name==='assets.js')return htmlScript(bridge)+htmlScript('const RES='+JSON.stringify(resources)+';');
      let code=load('app/'+name);
      if(name==='engine.js')code=code.replace(/  function demo\(\)\{[\s\S]+?(?=  const photo=)/,'  function demo(){throw Error("Sample unavailable")}\n');
      if(name==='paint.js')code=code.replace(/const fonts=\[.*?\];/,"const fonts=['Hanken','Instrument Sans','Fraunces','Spline Mono','Arial','Georgia'];");
      if(name==='input.js'&&extras.script)return htmlScript(extras.script+'\n')+htmlScript(code);
      return htmlScript(code);
    });
}
