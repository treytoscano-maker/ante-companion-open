'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');
const root='dist/private/plugins/kodo-quick-edit', uri='ui://kodo/quick-edit-v1.html';
test('A01 · strict private plugin inventory',()=>{
 const manifest=JSON.parse(fs.readFileSync(root+'/plugin.json'));
 assert.equal(manifest.name,'kodo-quick-edit');
 assert.equal(manifest.$schema,'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
 const mcp=JSON.parse(fs.readFileSync(root+'/mcp.json'));
 assert.equal(mcp.$schema,'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
 const servers=Object.values(mcp.mcpServers);
 assert.deepEqual(servers,[{type:'stdio',command:process.execPath,args:['${PLUGIN_ROOT}/server.cjs'],cwd:'${PLUGIN_ROOT}'}]);
 assert.deepEqual(fs.readdirSync(root).sort(),['.codex-plugin','.mcp.json','assets','mcp.json','plugin.json','server.cjs']);
 assert.deepEqual(fs.readdirSync(root+'/assets'),['ante.svg']);
});
test('A01 · SDK client discovers only the fixture tool, thread entrypoint and self-contained panel',async t=>{
 const client=new Client({name:'private-pilot-test',version:'1.0.0'});
 const server=path.resolve(process.env.KODO_SERVER || root+'/server.cjs');
 const transport=new StdioClientTransport({command:process.execPath,args:[server],cwd:path.dirname(server),env:{}});
 await client.connect(transport);t.after(()=>client.close());
 const {tools}=await client.listTools();
 assert.deepEqual(tools.map(t=>t.name),['open_quick_edit']);
 const tool=tools[0];
 assert.equal(tool.annotations.readOnlyHint,true);
 assert.equal(tool.annotations.destructiveHint,false);
 assert.equal(tool.annotations.openWorldHint,false);
 assert.equal(tool._meta.ui.resourceUri,uri);
 assert.deepEqual(tool._meta['openai/ui'].entrypoints,[{type:'thread'}]);
 assert.deepEqual(Object.keys(tool.inputSchema.properties),['sample']);
 assert.equal(tool.inputSchema.additionalProperties,false);
 const resources=await client.listResources();
 assert.deepEqual(resources.resources.map(r=>r.uri),[uri]);
 const {contents}=await client.readResource({uri});
 assert.equal(contents.length,1);
 const [panel]=contents;
 assert.equal(panel.mimeType,'text/html;profile=mcp-app');
 assert.deepEqual(panel._meta.ui.csp.connectDomains,[]);
 assert.equal(panel.text,fs.readFileSync('dist/quick-edit-v1.html','utf8'));
 assert.equal(panel.text,fs.readFileSync('dist/Quick-Edit-Manual.html','utf8'));
 assert.doesNotMatch(panel.text,/<script [^>]*src=|<link rel="stylesheet"|<iframe[ >]/i);
 await assert.rejects(()=>client.readResource({uri:'file:///missing'}));
 for(const args of [undefined,{}, {sample:'tour'}, {sample:'poster'}]){
   const result=await client.callTool({name:tool.name,...(args?{arguments:args}:{})});
   assert.equal(result.isError,undefined);
   assert.deepEqual(result.structuredContent,{sample:args?.sample||'tour',source:'fictional'});
   assert.match(result._meta['kodo/instance'],/^[0-9a-f-]{36}$/);
 }
 for(const args of [{sample:'unknown'},{sample:'https://example.com'},{url:'https://example.com'},{path:'./'},{sample:'tour',file:'x'}, {sample:null}]){
   const result=await client.callTool({name:tool.name,arguments:args});
   assert.ok(result.isError,'reject '+JSON.stringify(args));
   assert.equal(result.structuredContent,undefined);
 }
});
