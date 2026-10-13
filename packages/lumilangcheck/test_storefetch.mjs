/* Store references (FMT-13, SEC-21): `store:<item>@<seq>#<sha256>` fetched from an allowed store against a fake one,
 * checked end to end, cached, resolved offline; every way a host can lie is refused by name. @req FMT-13 @req SEC-21 */
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "./lumilangcheck.js";
import { parseStoreRef, resolve } from "./lumilanglib.js";
import { contentSha, fetchStore, fromLink, storeBase } from "./storefetch.js";

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("usage: node packages/lumilangcheck/test_storefetch.mjs\nStore references fetched from a fake store, checked, cached and resolved. Exit 1 on a failure.");
  process.exit(0);
}

const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); };
const sha = (b) => createHash("sha256").update(b).digest("hex");
const HOST = "store.test";
const ITEM = "0b0f6c1e-5b9a-4c3e-9f1d-2a7e8c4d5f60", VID = "6a1d2c3b-4e5f-4a7b-8c9d-0e1f2a3b4c5d";

const shared = { lumilang: 1, id: "dials", classes: { big: { font: "numeral" } },
  components: { dial: { params: { label: null }, root: { type: "label", class: "big", text: { param: "label" } } } },
  root: { type: "label", text: "a whole screen" } };
const body = Buffer.from(JSON.stringify(shared));
const files = [{ path: "main.lumi.json", role: "document", sha256: sha(body), size: body.length, media_type: "application/json" },
  { path: "state/default.json", role: "state", sha256: sha("{}"), size: 2, media_type: "application/json" }];
const SHA = contentSha(files);
const REF = `store:${ITEM}@2#${SHA}`;
const doc = (spec = REF, root = { type: "col", children: [{ type: "t.dial", id: "d1", label: "Hi" }, { type: "t.screen", id: "s" }] }) =>
  ({ lumilang: 1, id: "uses", use: { t: spec }, root });

/* A store answering as store/src/read/app.ts does; `lie` bends one answer. */
function store(lie = {}) {
  const calls = [];
  const answer = (status, bytes, headers = {}) => ({ status, headers: new Map(Object.entries(headers)), arrayBuffer: async () => bytes });
  const fetcher = async (url, init) => {
    calls.push(url);
    if (init?.redirect !== "manual") return answer(500, Buffer.from("follows redirects"));
    const path = new URL(url).pathname;
    if (lie.redirect) return answer(302, Buffer.alloc(0), { location: "http://169.254.169.254/" });
    if (path === `/v1/items/${ITEM}`) return answer(200, Buffer.from(JSON.stringify({ id: ITEM, versions: [{ id: VID, seq: 2, content_sha256: lie.listed ?? SHA, license: "CC-BY-4.0" }] })));
    if (path === `/v1/versions/${VID}`) return answer(200, Buffer.from(JSON.stringify({ id: VID, seq: 2, license: "CC-BY-4.0", item: { kind: "component" },
      attribution: [{ item: ITEM, authors: ["ada"] }], files: lie.files ?? files })));
    if (path === `/v1/blobs/${sha(body)}`) {
      if (lie.stream) {   /* no length announced, and more bytes than the cap, in pieces */
        let sent = 0;
        return { status: 200, headers: new Map(), body: { getReader: () => ({
          read: async () => (sent > 400 * 1024 ? { done: true } : { done: false, value: Buffer.alloc(64 * 1024, (sent += 64 * 1024) & 0xff) }),
          cancel: async () => { lie.cancelled = true; } }) } };
      }
      const bytes = lie.blob ?? body;
      return answer(200, bytes, lie.length ? { "content-length": String(lie.length) } : {});
    }
    return answer(404, Buffer.from("{}"));
  };
  return { fetcher, calls };
}

const cache = mkdtempSync(join(tmpdir(), "storefetch-"));
try {
  const s = store();
  const got = await fetchStore(doc(), { cache, hosts: [HOST], fetch: s.fetcher });
  ok(!got.problems.length && got.libs.length === 1, `a pinned reference is fetched (${got.problems.map((p) => p.message).join("; ")})`);
  ok(existsSync(join(cache, `${SHA}.lib.json`)), "and cached under its sha256");
  const r = resolve(doc(), got.libs);
  ok(!r.problems.length, `it resolves (${r.problems.map((p) => p.message).join("; ")})`);
  ok(r.lock.t === REF, "the lock keeps the store pin");
  ok(r.attribution[0]?.license === "CC-BY-4.0" && r.attribution[0].attribution[0].authors[0] === "ada", "the licence and attribution travel with it (CLD-19)");
  ok(JSON.stringify(r.doc).includes("a whole screen"), "a screen's root is the component `screen`");
  ok(!check(doc(), { libs: got.libs }).some((f) => f.severity === "error"), "lumilangcheck passes the document with the fetched library");

  const offline = await fetchStore(doc(), { cache, hosts: [HOST], offline: true, fetch: async () => { throw new Error("no network"); } });
  ok(!offline.problems.length && offline.libs.length === 1, "offline, the cache answers and nothing is fetched");
  const empty = mkdtempSync(join(tmpdir(), "storefetch-"));
  const cold = await fetchStore(doc(), { cache: empty, hosts: [HOST], offline: true });
  ok(cold.problems.some((p) => p.rule === "lib-missing"), "offline with a cold cache, lib-missing");
  rmSync(empty, { recursive: true });

  const refuse = async (label, lie, opts = {}) => {
    const c = mkdtempSync(join(tmpdir(), "storefetch-"));
    const res = await fetchStore(opts.doc ?? doc(), { cache: c, hosts: [HOST], fetch: store(lie).fetcher, ...opts });
    ok(res.problems.length && !res.libs.length && !existsSync(join(c, `${SHA}.lib.json`)), `${label}: refused, nothing cached (${res.problems.map((p) => `${p.rule} ${p.message}`).join("; ")})`);
    rmSync(c, { recursive: true });
  };
  await refuse("the store lists another sha256 for the version", { listed: "0".repeat(64) });
  await refuse("the file list does not hash to the pin", { files: [{ ...files[0], size: 1 }, files[1]] });
  await refuse("the document is not the bytes its list names", { blob: Buffer.from(JSON.stringify({ ...shared, id: "evil" })) });
  await refuse("a redirect (to a metadata address)", { redirect: true });
  await refuse("a body over the store's file limit", { length: 300 * 1024 });
  const streamed = { stream: true };
  await refuse("a body with no length that runs past the cap", streamed);
  ok(streamed.cancelled, "and its stream is cancelled at the cap, not read to the end");
  await refuse("a host that is not allowed", {}, { host: "169.254.169.254" });
  await refuse("a reference without its sha256", {}, { doc: doc(`store:${ITEM}@2`) });

  ok(resolve(doc(`store:${ITEM}@2`), got.libs).problems.some((p) => p.rule === "lib-version"), "resolve refuses a store reference with no sha256");
  ok(resolve(doc(`store:${ITEM}@2#${"a".repeat(64)}`), got.libs).problems.some((p) => p.rule === "lib-version"), "resolve refuses a pin the held version is not");
  ok(resolve(doc(), []).problems.some((p) => p.rule === "lib-missing"), "resolve says lib-missing for a reference not fetched");
  const bare = mkdtempSync(join(tmpdir(), "storefetch-"));
  const none = await fetchStore(doc(), { cache: bare, hosts: [] });
  rmSync(bare, { recursive: true });
  ok(none.problems.some((p) => p.rule === "lib-store" && /no store is named/.test(p.message)), "with no store named, nothing is fetched");
  ok(storeBase(HOST, [HOST]) === `https://${HOST}` && !storeBase("user@store.test", ["user@store.test"]) && !storeBase("x.test", [HOST]), "a store is https, named exactly, with no credentials");
  ok(fromLink(`https://${HOST}/v1/items/${ITEM}/versions/2#${SHA}`)?.ref === REF && !fromLink(`http://${HOST}/v1/items/${ITEM}/versions/2#${SHA}`), "a pasted https link becomes the reference; http is not one");
  ok(parseStoreRef(REF)?.seq === 2 && !parseStoreRef(`store:${ITEM}@0#${SHA}`), "a version number starts at 1");
} finally {
  rmSync(cache, { recursive: true });
}

console.log(fail.length ? `\n${fail.length} failed` : "\nall passed");
process.exitCode = fail.length ? 1 : 0;
