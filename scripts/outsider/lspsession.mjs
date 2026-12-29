/* A real language-server session over stdio against the installed lumilang-lsp, framed by hand (no library of ours on the client side): initialize, a faulty
 * document, its diagnostics, a fixed document, completion, hover, formatting, colours, semantic tokens, shutdown. JSON and XML. */
import { spawn } from "node:child_process";
import { check, done } from "./harness.mjs";

const srv = spawn("node_modules/.bin/lumilang-lsp", ["--stdio"], { stdio: ["pipe", "pipe", "pipe"] });
let buf = Buffer.alloc(0), id = 0, err = "";
const pending = new Map(), notes = [];
srv.stderr.on("data", (d) => { err += d; });
srv.stdout.on("data", (d) => {
  buf = Buffer.concat([buf, d]);
  for (;;) {
    const i = buf.indexOf("\r\n\r\n");
    if (i < 0) return;
    const len = +/Content-Length: (\d+)/i.exec(buf.subarray(0, i).toString())[1];
    if (buf.length < i + 4 + len) return;
    const m = JSON.parse(buf.subarray(i + 4, i + 4 + len).toString());
    buf = buf.subarray(i + 4 + len);
    if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.id !== undefined && m.method) send({ jsonrpc: "2.0", id: m.id, result: null });   // a request from the server: answered empty
    else notes.push(m);
  }
});
const send = (m) => { const s = JSON.stringify(m); srv.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`); };
const req = (method, params) => new Promise((ok, no) => {
  const i = ++id;
  const t = setTimeout(() => no(new Error(`no answer to ${method}`)), 15000);
  pending.set(i, (m) => { clearTimeout(t); ok(m); });
  send({ jsonrpc: "2.0", id: i, method, params });
});
const note = (method, params) => send({ jsonrpc: "2.0", method, params });
const wait = async (pred, ms = 8000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const f = notes.filter(pred);
    if (f.length) return f.at(-1);
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
};

const init = await req("initialize", { processId: process.pid, rootUri: null, capabilities: { textDocument: { publishDiagnostics: {}, completion: {}, hover: { contentFormat: ["markdown", "plaintext"] }, formatting: {}, codeAction: {}, colorProvider: {}, semanticTokens: { requests: { full: true }, tokenTypes: [], tokenModifiers: [], formats: ["relative"] } } } });
const caps = Object.keys(init.result?.capabilities ?? {});
check("initialize answers with capabilities", ["completionProvider", "hoverProvider", "documentFormattingProvider", "colorProvider"].every((c) => caps.includes(c)), caps.join(","));
note("initialized", {});

async function session(label, uri, languageId, bad, good, at, hoverAt, fault) {
  note("textDocument/didOpen", { textDocument: { uri, languageId, version: 1, text: bad } });
  const d = await wait((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === uri && m.params.diagnostics.length);
  check(`${label}: the faulty document gets an error naming the key`, d?.params.diagnostics.some((x) => x.severity === 1 && fault.test(x.message)), JSON.stringify(d?.params.diagnostics));
  notes.length = 0;
  note("textDocument/didChange", { textDocument: { uri, version: 2 }, contentChanges: [{ text: good }] });
  const d2 = await wait((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === uri);
  check(`${label}: the fixed document has no error`, d2 && !d2.params.diagnostics.some((x) => x.severity === 1), JSON.stringify(d2?.params.diagnostics));
  const c = await req("textDocument/completion", { textDocument: { uri }, position: at(good) });
  const items = c.result?.items ?? c.result ?? [];
  check(`${label}: completion offers items`, items.length > 5, JSON.stringify(c.error ?? items.length));
  const h = await req("textDocument/hover", { textDocument: { uri }, position: hoverAt(good) });
  check(`${label}: hover answers`, !!h.result?.contents, JSON.stringify(h.error ?? h.result));
  const f = await req("textDocument/formatting", { textDocument: { uri }, options: { tabSize: 2, insertSpaces: true } });
  check(`${label}: formatting answers with an edit`, Array.isArray(f.result) && f.result.length >= 1, JSON.stringify(f.error ?? f.result));
  const col = await req("textDocument/documentColor", { textDocument: { uri } });
  check(`${label}: document colours answer`, Array.isArray(col.result), JSON.stringify(col.error ?? col.result));
  const st = await req("textDocument/semanticTokens/full", { textDocument: { uri } });
  check(`${label}: semantic tokens answer`, st.result?.data?.length > 0, JSON.stringify(st.error ?? st.result));
}
await session("JSON", "file:///tmp/t.lumi.json", "json",
  '{"lumilang": 1, "id": "t", "root": {"type": "label", "colour": 1, "text": "a"}}',
  '{"lumilang":1,"id":"t","root":{"type":"label","text":"a","color":"#ff0000"}}',
  (g) => ({ line: 0, character: g.indexOf('"color"') + 2 }), (g) => ({ line: 0, character: g.indexOf('"type"') + 2 }), /colour/);
await session("XML", "file:///tmp/t.lumi.xml", "xml",
  '<lumilang lumilang="1" id="t"><label colour="1" text="a"/></lumilang>',
  '<lumilang lumilang="1" id="t"><label text="a" color="#ff0000" /></lumilang>',
  (g) => ({ line: 0, character: g.indexOf(' color=') + 4 }), (g) => ({ line: 0, character: g.indexOf('<label') + 3 }), /colour/);
const sd = await req("shutdown", null);
check("shutdown answers", sd.error === undefined);
note("exit", null);
const code = await new Promise((r) => srv.on("exit", r));
check("the server exits 0 after exit", code === 0, `exit ${code}`);
check("nothing on standard error", err === "", err.slice(0, 300));
done("language server over stdio");
