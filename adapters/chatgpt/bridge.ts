import { App, PostMessageTransport, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";

type Sample = "tour" | "poster";
type State = "idle" | "pending" | "added" | "rejected" | "uncertain";
type Image = { name: string; url: string };
type AttachmentSet = { text: string; images: Image[]; revision: string; destinationEpoch: number };
type Destination = { lease: string; active: boolean; label: string; instance: string; epoch: number };
const app = new App({ name: "kodo-quick-edit", version: "0.2.2" }, {}, { strict: true, autoResize: false });
let connected = false, ended = false, instance = "", slot = "", active = false;
let label = "", sample: Sample | undefined, state: State = "idle";
let lastRevision = "", error = "";
let lastPreview = "";
let destinationEpoch = 0, boundInstance = "";
const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
let pendingRequest: AbortController | undefined;
const maxBytes = 5 * 1024 * 1024, maxText = 12000;
const object = (v: unknown) => v && typeof v === "object" && !Array.isArray(v);
function update() { window.dispatchEvent(new Event("kodo-host")); }
function snapshot() {
  const capabilities = app.getHostCapabilities();
  const draft = !!object(capabilities?.experimental?.["openai/message"]);
  const images = !!object(capabilities?.message?.image);
  const text = !!object(capabilities?.message?.text);
  // The public extension offers active/new, with no expected conversation
  // parameter. Only the isolated test host implements this additional guard.
  const guard = capabilities?.experimental?.["kodo/draft-guard"] as {version?: number} | undefined;
  const rehearsal = app.getHostVersion()?.name === "kodo-rehearsal";
  const bound = !!(rehearsal && guard?.version === 1 && slot && active && instance && instance === boundInstance && !ended && !document.hidden);
  const reason = ended ? "Panel disconnected. Keep this review here."
    : !connected ? "Manual return · copy the prompt and save the image."
    : !draft || !images || !text ? "Draft with images unavailable. Copy the prompt and save the image."
    : !bound ? "Original chat unverified. Use the manual return."
    : state === "pending" ? "Waiting for the draft…"
    : state === "uncertain" ? "No confirmation. Check the original draft before adding anything manually."
    : state === "added" ? "Added once to " + label + " · unsent"
    : error || "Append to " + label + " · stays unsent";
  const localTab = connected && !ended && app.getHostContext()?.["kodo/local-tab"] === true && rehearsal;
  return { connected, ended, draft, images, text, bound, label, sample, state, reason, localTab, destinationEpoch, fileDownloads:!!capabilities?.downloadFile,
    ready: connected && draft && images && text && bound && (state === "idle" || state === "rejected") };
}
function end() {
  if (state === "pending") { state = "uncertain"; pendingRequest?.abort(); }
  active = false; ended = true; update();
}
function hostContext(context: McpUiHostContext) {
  if (ended) return;
  const inset = context.safeAreaInsets;
  if (inset) for (const edge of ["top", "left", "right", "bottom"] as const)
    document.documentElement.style.setProperty("--safe-" + edge, Math.min(160, Math.max(0, inset[edge])) + "px");
  const offer = context["kodo/sharedStill"];
  if (typeof offer === "string" && offer.length < 8000000 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(offer)) {
    try {
      const bytes = Uint8Array.from(atob(offer.slice(22)), c => c.charCodeAt(0));
      window.dispatchEvent(new CustomEvent("kodo-still", {detail:new Blob([bytes], {type:"image/png"})}));
    } catch { /* Malformed host file offers are ignored. */ }
  }
  if (context.theme) document.documentElement.dataset.hostTheme = context.theme;
  // A sample-only shortcut. It supplies no source and can only reveal the
  // existing picker. Taking a snapshot requires an action inside the panel.
  const preview = context["kodo/previewRequest"];
  if (connected && !ended && typeof preview==="string" && /^[0-9a-f-]{36}$/i.test(preview) && preview!==lastPreview) {
    lastPreview=preview;
    window.dispatchEvent(new Event("kodo-preview"));
  }
  // A host-specific, revocable conversation binding. The rehearsal host checks
  // it atomically with append. Never infer a destination from toolInfo.id,
  // the sample name, an active tab, a restored document or platform version.
  if ("kodo/destination" in context) {
    const target = context["kodo/destination"] as Destination | undefined;
    if (!target || !uuid(target.lease) || !uuid(target.instance) || typeof target.active !== "boolean" ||
        typeof target.label !== "string" || !/^Chat [AB]$/.test(target.label)) return end();
    if (slot && (target.lease !== slot || target.label !== label || target.instance !== boundInstance)) return end();
    if (!Number.isSafeInteger(target.epoch) || target.epoch < destinationEpoch ||
        (active && !target.active && target.epoch === destinationEpoch)) return end();
    destinationEpoch = target.epoch;
    boundInstance = target.instance;
    slot = target.lease; label = target.label; active = target.active === true;
    if (!active && state === "pending") { state = "uncertain"; pendingRequest?.abort(); }
  }
  update();
}
app.onhostcontextchanged = hostContext;
app.ontoolresult = result => {
  const id = result._meta?.["kodo/instance"], data = result.structuredContent as Record<string, unknown> | undefined;
  if (result.isError || !uuid(id) ||
      !data || data.source !== "fictional" || (data.sample !== "tour" && data.sample !== "poster")) return end();
  if (instance && (id !== instance || sample !== data.sample)) return end();
  instance = id; sample = data.sample; update();
};
app.ontoolcancelled = end;
app.onteardown = async () => { end(); return {}; };
window.addEventListener("pagehide", end);
document.addEventListener("visibilitychange", update);
function validate(payload: AttachmentSet) {
  if (!payload.text.trim() || payload.text.length > maxText) return "Use 1–12,000 characters.";
  if (payload.images.length < 1 || payload.images.length > 2) return "Choose one clean image and at most one marked copy.";
  if (!payload.images.every(i => /^data:image\/png;base64,iVBORw0KGgo/.test(i.url))) return "Only PNG previews can be returned.";
  if (payload.images.reduce((n,i) => n + Math.ceil(i.url.length * 0.75), 0) > maxBytes)
    return "Images exceed the 5 MB pilot limit. Save them locally or remove the marked copy.";
  return "";
}
async function append(payload: AttachmentSet, gesture: Event) {
  if (!gesture.isTrusted || !document.hasFocus() || !snapshot().ready || !payload.revision ||
      payload.destinationEpoch !== destinationEpoch || lastRevision === payload.revision) return false;
  const problem = validate(payload);
  if (problem) { error = problem; state = "rejected"; update(); return false; }
  state = "pending"; lastRevision = payload.revision; error = ""; update();
  // The extra metadata MUST survive the SDK transport. Without it the default
  // is a send. The host and the integration tests reject any other wire form.
  const requestId = crypto.randomUUID();
  const request = {
    role: "user" as const,
    content: [{ type: "text" as const, text: payload.text }, ...payload.images.map(i => ({
      type: "image" as const, data: i.url.slice(22), mimeType: "image/png", _meta: { "openai/title": i.name }
    }))],
    _meta: { "openai/message": { target: "active", send: false }, "kodo/destination": slot,
      "kodo/instance": instance, "kodo/request": requestId, "kodo/epoch": payload.destinationEpoch }
  };
  pendingRequest = new AbortController();
  try {
    const result = await app.sendMessage(request, { timeout: 5000, signal:pendingRequest.signal });
    if (state !== "pending" || !snapshot().bound) { state = "uncertain"; }
    else if (result.isError === true) {
      state = "rejected"; error = "Draft rejected. Nothing was added. Retry or use the manual return."; lastRevision = "";
    } else if (result["kodo/receipt"] === requestId && result["kodo/destination"] === slot) state = "added";
    else state = "uncertain";
  } catch { state = "uncertain"; }
  finally { pendingRequest = undefined; }
  update(); return snapshot().state === "added";
}
function prepare(revision: string) {
  if (revision && lastRevision !== revision && state === "added") { state = "idle"; error = ""; }
  return snapshot();
}
async function download(file: Image) {
  const zip = file.name === "Kodo-reply.zip";
  const mimeType = zip ? "application/zip" : "image/png";
  const prefix = "data:" + mimeType + ";base64,";
  if (!connected || ended || !app.getHostCapabilities()?.downloadFile ||
      (!zip && !/^Kodo-(clean|direction)\.png$/.test(file.name)) || !file.url.startsWith(prefix)) return false;
  try {
    const result = await app.downloadFile({contents:[{type:"resource",resource:{
      uri:"file:///" + file.name, mimeType, blob:file.url.slice(prefix.length)
    }}]}, {timeout:6000});
    return result.isError !== true;
  } catch { return false; }
}
Object.assign(window, { kodoHost: Object.freeze({ snapshot, append, prepare, validate, download }) });
if (window.parent !== window) {
  const transport = new PostMessageTransport(window.parent, window.parent);
  // Only the parent can initialize. Reject a navigated parent on a new origin.
  let origin: string | undefined;
  window.addEventListener("message", event => {
    if (event.source !== window.parent || event.data?.jsonrpc !== "2.0") return;
    if (origin === undefined) origin = event.origin;
    if (origin !== event.origin) { event.stopImmediatePropagation(); end(); }
  }, true);
  app.connect(transport, {timeout: 4000}).then(() => {
    if (ended) return;
    connected = true;
    hostContext(app.getHostContext() || {});
  }).catch(end);
}
