import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { randomUUID } from "node:crypto";

declare const PANEL_HTML: string;
const uri = "ui://kodo/quick-edit-v1.html";
const mimeType = "text/html;profile=mcp-app";
const metadata = {
  ui: {
    csp: { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] },
    prefersBorder: false
  },
  "openai/ui": { preferredDisplayMode: "fullscreen", availableDisplayModes: ["fullscreen", "inline"] }
};
const samples = ["tour", "poster"] as const;
const server = new McpServer({ name: "kodo-quick-edit", version: "0.2.2" });
server.registerResource("quick-edit", uri, {
  title: "Ante Companion · Quick Edit Test", mimeType, _meta: metadata
}, () => ({
  contents: [{ uri, mimeType, text: PANEL_HTML, _meta: metadata }]
}));
server.registerTool("open_quick_edit", {
  title: "Open Ante Companion Quick Edit",
  description: "Open a visual editor for a fictional tour page or poster when the user requests a visual mockup, rearrangement, or annotation. Accept no URLs or paths. Does not inspect the conversation, edit a build, send a message or answer event questions.",
  inputSchema: z.strictObject({ sample: z.enum(samples).optional() }),
  outputSchema: z.strictObject({ sample: z.enum(samples), source: z.literal("fictional") }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  _meta: { ui: { resourceUri: uri }, "openai/ui": { entrypoints: [{ type: "thread" }] } }
}, ({ sample = "tour" }) => ({
  structuredContent: { sample, source: "fictional" as const },
  content: [{ type: "text", text: "Ante Companion Quick Edit · fictional " + (sample === "tour" ? "tour page" : "poster") + ". Open the panel to move or mark a region, then review the image and prompt. No conversation or source files have been read." }],
  _meta: { "kodo/instance": randomUUID() }
}));
server.connect(new StdioServerTransport()).catch(() => {
  process.stderr.write("Ante Companion could not start the local MCP transport.\n");
  process.exitCode = 1;
});
