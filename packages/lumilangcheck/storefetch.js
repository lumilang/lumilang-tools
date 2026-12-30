/* Store references (FMT-13): a `use` entry naming `store:<item>@<seq>#<sha256>` is fetched here, before resolve(),
 * from an allow-listed store over https, checked end to end against the pinned sha256 (the version's file list, then
 * the document's bytes), and written into a cache as a library artefact lumilanglib.js resolves offline. This is the
 * one place the toolchain touches a network; lumilangcheck and resolve() stay pure, and a panel never fetches a
 * reference (DEV-6). @req FMT-13 @req SEC-21 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseStoreRef, storeLib } from "./lumilanglib.js";
import { sha256 as libSha } from "./libload.js";

/** The stores allowed when the caller names none: `LUMILANG_STORE_HOSTS`, comma-separated host names. No store is
 * built in; the integration that deploys names its own. */
export const envHosts = (env = process.env) => (env.LUMILANG_STORE_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
/** The store's own limits (CLD-58, store/DESIGN.md 3.7), so a hostile host cannot make a fetch larger. */
export const LIMITS = { jsonBytes: 1024 * 1024, fileBytes: 256 * 1024, files: 200, refs: 32 };

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const err = (rule, path, what, fix) => ({ severity: "error", rule, where: path, path, message: `${what}: the document cannot be checked or sent`, fix });

/** The store's canonical JSON (store/src/manifest.ts canonical()): keys sorted, no space. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** A version's address as the store computes it (CLD-69): the sha256 of its canonical file list; an older version
 * read as a bundle of its one document is addressed by that document's bytes. */
export function contentSha(files) {
  const list = [...files].sort((a, b) => (a.path < b.path ? -1 : 1))
    .map(({ path, role, sha256, size, media_type }) => ({ path, role, sha256, size, media_type }));
  return sha(canonical({ bundle: 1, files: list }));
}

/** `https://<host>` for an allowed host, or null: https only, no credentials, no path, the host named exactly. */
export function storeBase(host, allowed = envHosts()) {
  if (typeof host !== "string" || !allowed.includes(host)) return null;
  let u;
  try { u = new URL(`https://${host}`); } catch { return null; }
  return u.host === host && !u.username && !u.password ? `https://${host}` : null;
}

/** A pasted store link as the reference a document keeps:
 * `https://<host>/v1/items/<item>/versions/<seq>#<sha256>` becomes `{host, ref: "store:<item>@<seq>#<sha256>"}`. */
export function fromLink(link) {
  const m = /^https:\/\/([^/?#]+)\/v1\/items\/([0-9a-f-]{36})\/versions\/(\d+)#([0-9a-f]{64})$/.exec(String(link));
  return m && parseStoreRef(`store:${m[2]}@${m[3]}#${m[4]}`) ? { host: m[1], ref: `store:${m[2]}@${m[3]}#${m[4]}` } : null;
}

/* GET `path` from the store as bytes, at most `cap`, read in pieces so a body that lies about its length is cut off
 * at the cap rather than held; no redirect is followed (a store never sends one); 15 s at most. */
async function get(fetcher, base, path, cap) {
  const res = await fetcher(`${base}${path}`, { redirect: "manual", headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (res.status !== 200) throw new Error(`${path} answered ${res.status}`);
  const length = Number(res.headers?.get?.("content-length") ?? 0);
  if (length > cap) throw new Error(`${path} is ${length} bytes, over ${cap}`);
  const over = () => new Error(`${path} is over ${cap} bytes`);
  if (!res.body?.getReader) {
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > cap) throw over();
    return bytes;
  }
  const reader = res.body.getReader(), parts = [];
  for (let n = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    n += value.length;
    if (n > cap) { await reader.cancel(); throw over(); }
    parts.push(value);
  }
}

const json = (bytes, what) => {
  try { return JSON.parse(bytes.toString("utf8")); } catch { throw new Error(`${what} is not JSON`); }
};

/* One reference fetched and checked: the library artefact, or an Error naming what failed. */
async function fetchRef(ref, { base, fetcher, limits }) {
  const item = json(await get(fetcher, base, `/v1/items/${ref.item}`, limits.jsonBytes), "the item");
  const brief = (Array.isArray(item.versions) ? item.versions : []).find((v) => v?.seq === ref.seq);
  if (!brief || typeof brief.id !== "string" || !/^[0-9a-f-]{36}$/.test(brief.id)) throw new Error(`version ${ref.seq} is not listed`);
  if (brief.content_sha256 !== ref.sha) throw new Error(`version ${ref.seq} is ${brief.content_sha256}, not the pinned sha256`);
  const version = json(await get(fetcher, base, `/v1/versions/${brief.id}`, limits.jsonBytes), "the version");
  const files = Array.isArray(version.files) ? version.files : [];
  if (files.length > limits.files) throw new Error(`${files.length} files, over ${limits.files}`);
  const single = files.length === 1 && files[0]?.sha256 === ref.sha;
  if (!single && contentSha(files) !== ref.sha) throw new Error("its file list does not hash to the pinned sha256");
  const doc = files.find((f) => f?.role === "document");
  if (!doc || !/^[0-9a-f]{64}$/.test(doc.sha256)) throw new Error("it has no document");
  const bytes = await get(fetcher, base, `/v1/blobs/${doc.sha256}`, limits.fileBytes);
  if (sha(bytes) !== doc.sha256) throw new Error("its document is not the bytes its file list names");
  const lib = storeLib(json(bytes, "its document"), ref, { license: version.license, attribution: version.attribution, kind: version.item?.kind });
  if (!lib) throw new Error("its document has no components to use");
  return lib;
}

/* Every store reference a `use` map names, the entry's path beside it. */
function* refsIn(use, at) {
  for (const [alias, entry] of Object.entries(isObj(use) ? use : {})) {
    const spec = typeof entry === "string" ? entry : entry?.lib;
    if (typeof spec === "string" && spec.startsWith("store:")) yield { spec, at: `${at}/${alias}` };
  }
}

/** Every `store:` reference `doc` reaches, its libraries' own included, fetched into `cache` (a directory) unless
 * held there already: `{libs, problems}`. `offline` reads the cache alone. `fetch` is injectable for tests.
 * @param {any} doc
 * @param {{cache?: string, hosts?: any, host?: any, offline?: boolean, fetch?: typeof fetch, limits?: typeof LIMITS}} [options]
 */
export async function fetchStore(doc, { cache, hosts = envHosts(), host = hosts[0], offline = false, fetch: fetcher = globalThis.fetch, limits = LIMITS } = {}) {
  const problems = [], libs = [], seen = new Set();
  const base = storeBase(host, hosts);
  const queue = [...refsIn(doc?.use, "use")];
  while (queue.length) {
    const { spec, at } = queue.shift();
    if (seen.has(spec)) continue;
    seen.add(spec);
    if (seen.size > limits.refs) { problems.push(err("lib-store", at, `more than ${limits.refs} store references`, "Use fewer store items, or pack them into one library")); break; }
    const ref = parseStoreRef(spec);
    if (!ref) { problems.push(err("lib-version", at, `'${spec}' is not a store reference`, "Write it as store:<item id>@<version number>#<sha256>")); continue; }
    const file = cache && join(cache, `${ref.sha}.lib.json`);
    let lib = null;
    if (file && existsSync(file)) {
      let held = null;
      try { held = JSON.parse(readFileSync(file, "utf8")); } catch { /* a torn cache entry is fetched again */ }
      if (held?.store?.sha256 === ref.sha && held.store.item === ref.item && held.store.seq === ref.seq) lib = held;
    }
    if (!lib && offline) { problems.push(err("lib-missing", at, `the store item ${ref.item} version ${ref.seq} is not in the cache`, "Fetch it once with `lumilanglib fetch`, online")); continue; }
    if (!lib && !base) {
      problems.push(err("lib-store", at, host ? `'${host}' is not an allowed store` : "no store is named", hosts.length ? `Name one of ${hosts.join(", ")}` : "Name the store with --store, or in LUMILANG_STORE_HOSTS"));
      continue;
    }
    if (!lib) {
      try {
        lib = await fetchRef(ref, { base, fetcher, limits });
      } catch (e) {
        problems.push(err("lib-store", at, `store item ${ref.item} version ${ref.seq} from ${host}: ${e.message}`, "Check the reference, or pin the version the store has"));
        continue;
      }
      if (file) {
        mkdirSync(cache, { recursive: true });
        writeFileSync(`${file}.tmp`, `${JSON.stringify(lib, null, 2)}\n`);
        renameSync(`${file}.tmp`, file);
      }
    }
    libs.push(Object.assign(lib, { sha256: libSha(lib) }));
    queue.push(...refsIn(lib.use, `${at} -> ${spec}`));
  }
  return { libs, problems };
}
