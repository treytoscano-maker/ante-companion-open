'use strict';
const fs = require('node:fs'), path = require('node:path'), esbuild = require('esbuild');
const root = path.resolve(__dirname, '../..');
const htmlScript = code => '<script>'+code.replace(/<\/script/gi, '<\\/script')+'</script>';
const load = file => fs.readFileSync(path.resolve(root, file), 'utf8');
function save(file, content) {
  const full = path.join(root, 'dist', file);
  fs.mkdirSync(path.dirname(full), {recursive:true});
  fs.writeFileSync(full, typeof content === 'object' ? JSON.stringify(content,null,2)+'\n' : content);
}
const bundle = (file, options={}) => esbuild.buildSync({
  nodePaths:module.paths.concat((process.env.NODE_PATH||'').split(':')),entryPoints:[path.join(__dirname,file)], write:false, bundle:true, minify:true, legalComments:'inline',
  target:'es2022', ...options
}).outputFiles[0].text;
const bridge = bundle('bridge.ts',{platform:'browser',format:'iife'});
const panel = require('./panel.cjs')(bridge);
const server = bundle('server.ts', {platform:'node',format:'cjs',target:'node22',define:{PANEL_HTML:JSON.stringify(panel)}});
const demo = load('adapters/chatgpt/rehearsal.html')
  .replace('<!--panel-->', () => htmlScript('const KODO_PANEL=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob("'+Buffer.from(JSON.stringify(panel)).toString('base64')+'"),c=>c.charCodeAt(0))));'))
  .replace('<!--host-->', () => htmlScript(load('app/frame.js'))+htmlScript(load('adapters/chatgpt/rehearsal.js')));
save('Quick-Edit.html', demo);
// Same offline panel bytes. Outside a host it opens on explicit image intake.
save('Quick-Edit-Manual.html', panel);
save('quick-edit-v1.html', panel);
save('kodo.cjs',server);
const plugin = 'private/plugins/kodo-quick-edit/';
save(plugin+'plugin.json', load('adapters/chatgpt/plugin.json'));
save(plugin+'assets/ante.svg', load('adapters/chatgpt/ante.svg'));
save(plugin+'server.cjs', server);
save(plugin+'mcp.json', {
  '$schema': 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
  mcpServers: {'kodo-quick-edit':{type:'stdio',command:process.execPath,args:['${PLUGIN_ROOT}/server.cjs'],cwd:'${PLUGIN_ROOT}'}}
});
// Desktop compatibility for clients that only read .mcp.json.
const manifest=JSON.parse(load('adapters/chatgpt/plugin.json'));
save(plugin+'.codex-plugin/plugin.json',{
  name:manifest.name,version:manifest.version,description:manifest.description,
  mcpServers:'./.mcp.json',interface:manifest.extensions['com.openai'].interface
});
save(plugin+'.mcp.json',{mcpServers:{'kodo-quick-edit':{
  command:process.execPath,args:['./server.cjs'],cwd:'.'
}}});
save('private/.agents/plugins/marketplace.json', {
  name:'kodo-design-private',interface:{displayName:'Ante Companion · Local'},
  plugins:[{name:'kodo-quick-edit',source:{source:'local',path:'./plugins/kodo-quick-edit'},
    policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Productivity'}]
});
// 0.177.4 selects a root plugin.json over its overlay, then drops
// portable stdio registrations. Keep a separate native catalog for this Mac.
for(const file of ['.agents/plugins/marketplace.json','plugins/kodo-quick-edit/.codex-plugin/plugin.json',
  'plugins/kodo-quick-edit/.mcp.json','plugins/kodo-quick-edit/server.cjs','plugins/kodo-quick-edit/assets/ante.svg']){
  save('desktop/'+file,load('dist/private/'+file));
}
console.log('Packaged the standalone rehearsal and private stdio panel ('+Math.ceil(panel.length/1024)+' KiB).');
