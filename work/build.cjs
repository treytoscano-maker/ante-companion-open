const fs=require("node:fs"),path=require("node:path");
const {buildSync}=require("esbuild");
const read=f=>fs.readFileSync(f,"utf8");
const base=path.resolve("adapters/connect");
const bridge=buildSync({entryPoints:[base+"/bridge.ts"],nodePaths:module.paths.concat((process.env.NODE_PATH||"").split(":")),bundle:true,write:false,minify:true,legalComments:"inline",platform:"browser",target:"es2022",format:"iife"}).outputFiles[0].text;
const markup=require("../adapters/chatgpt/panel.cjs")(bridge,{script:read(base+"/overlay.js")+"\n"+read(base+"/transfer.js"),css:read(base+"/transfer.css")+"\n"+read(base+"/overlay.css")+"\n"+read("app/controls.css")+read("app/inplace.css")});
const local=markup.replace('<head>',"<head>\n"+'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data: blob:; font-src data:; worker-src blob:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">');
fs.writeFileSync('dist/Quick-Edit.html',local);
