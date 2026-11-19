/* Fetches a pinned npm tarball (deps/*.json), checks its sha256, and returns the files the pin lists, each
 * checked against its own sha256. Dependency-free: Node's fetch, crypto and zlib and a small tar reader.
 * The glyph data is fetched at build and never committed. @req REG-7 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
export const PACKAGE_DIR = join(here, "..");
export const CACHE_DIR = process.env.LUMILANG_ICONS_CACHE || join(PACKAGE_DIR, ".cache");
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
export const readPin = (name) => JSON.parse(readFileSync(join(PACKAGE_DIR, "deps", `${name}.json`), "utf8"));

/** The regular files of a tar, `{path: Buffer}` (ustar and pax long names). */
export function untar(tar) {
  const files = {};
  let off = 0, longName = null;
  const text = (b) => b.toString("utf8").replace(/\0.*$/s, "");
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const size = parseInt(text(h.subarray(124, 136)).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = text(h.subarray(345, 500));
    let name = (prefix ? `${prefix}/` : "") + text(h.subarray(0, 100));
    const body = tar.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "x" || type === "g") {
      const m = /\d+ path=([^\n]*)\n/.exec(body.toString("utf8"));
      if (type === "x" && m) longName = m[1];
      continue;
    }
    if (longName) { name = longName; longName = null; }
    if (type === "0" || type === "\0") files[name] = Buffer.from(body);
  }
  return files;
}

/** The files of a pin, `{path: Buffer}`; the tarball is kept in the cache directory, named by its sha256. */
export async function fetchPin(name) {
  const pin = readPin(name);
  const cached = join(CACHE_DIR, `${pin.sha256}.tgz`);
  let tgz;
  if (existsSync(cached) && sha256(readFileSync(cached)) === pin.sha256) tgz = readFileSync(cached);
  else {
    const res = await fetch(pin.url);
    if (!res.ok) throw new Error(`${pin.url}: HTTP ${res.status}`);
    tgz = Buffer.from(await res.arrayBuffer());
    if (sha256(tgz) !== pin.sha256) throw new Error(`${pin.url}: sha256 ${sha256(tgz)} is not the pinned ${pin.sha256}`);
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(cached, tgz);
  }
  const all = untar(gunzipSync(tgz));
  const out = {};
  for (const [path, want] of Object.entries(pin.files)) {
    if (!all[path]) throw new Error(`${pin.url} holds no ${path}`);
    const got = sha256(all[path]);
    if (got !== want) throw new Error(`${path}: sha256 ${got} is not the pinned ${want}`);
    out[path] = all[path];
  }
  return { pin, files: out };
}

/** The icon names and codepoints of the font's CSS, `Map(name -> codepoint)`. */
export function codepoints(css) {
  const out = new Map();
  for (const m of css.matchAll(/\.mdi-([a-z0-9-]+)::before\s*\{\s*content:\s*"\\([0-9A-Fa-f]+)"/g)) out.set(m[1], parseInt(m[2], 16));
  return out;
}

/** The SVG path of every icon in @mdi/js's source, `Map(name -> path data)`, named as the font's CSS names it. */
export function outlines(js, names) {
  const raw = new Map([...js.matchAll(/export var (mdi\w+) = "([^"]*)";/g)].map((m) => [m[1], m[2]]));
  const camel = (n) => "mdi" + n.split("-").map((s) => s[0].toUpperCase() + s.slice(1)).join("");
  const out = new Map();
  for (const n of names) if (raw.has(camel(n))) out.set(n, raw.get(camel(n)));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const n of ["mdi-js", "mdi-font"]) {
    const { pin, files } = await fetchPin(n);
    console.log(`${n} ${pin.version}: ${Object.keys(files).length} files, sha256 ${pin.sha256}`);
  }
}
