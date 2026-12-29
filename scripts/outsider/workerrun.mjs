/* Runs the worker chunk Vite built from `@lumilang/lsp/worker?worker` in Node with a faked web-worker `self` (there is no browser in CI):
 * initialize, open a faulty document, read its diagnostics. Argument: the built chunk. */
import { check, done } from "./harness.mjs";
import { pathToFileURL } from "node:url";

const out = [], handlers = new Set();
globalThis.self = globalThis;
globalThis.postMessage = (m) => { out.push(m); };
globalThis.addEventListener = (type, h) => { if (type === "message") handlers.add(h); };
globalThis.removeEventListener = (type, h) => { handlers.delete(h); };
const post = (m) => { for (const h of handlers) h({ data: m }); if (typeof globalThis.onmessage === "function") globalThis.onmessage({ data: m }); };
await import(pathToFileURL(process.argv[2]).href);
const wait = async (pred) => { for (let i = 0; i < 200; i++) { const f = out.find(pred); if (f) return f; await new Promise((r) => setTimeout(r, 25)); } return null; };
post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: {} } });
const init = await wait((m) => m.id === 1);
check("the worker chunk answers initialize with capabilities", !!init?.result?.capabilities?.hoverProvider, JSON.stringify(init)?.slice(0, 200));
post({ jsonrpc: "2.0", method: "initialized", params: {} });
post({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri: "file:///t.lumi.json", languageId: "json", version: 1, text: '{"lumilang": 1, "id": "t", "root": {"type": "label", "colour": 1}}' } } });
const d = await wait((m) => m.method === "textDocument/publishDiagnostics");
check("the worker chunk publishes the diagnostic for the wrong key", d?.params.diagnostics.some((x) => /colour/.test(x.message)), JSON.stringify(d)?.slice(0, 200));
done("worker chunk");
setTimeout(() => process.exit(0), 10);
