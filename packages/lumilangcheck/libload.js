/* Libraries off a disk (FMT-5): a directory built to its artefact and hashed, a built
 * `.lib.json`, or a directory of either; lumilanglib.js stays free of node:fs. @req FMT-5 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve as absolute } from "node:path";
import { assemble, canonical } from "./lumilanglib.js";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const isDir = (p) => existsSync(p) && statSync(p).isDirectory();

/** The artefact's sha256, over canonical(). */
export const sha256 = (lib) => createHash("sha256").update(canonical(lib)).digest("hex");

/** A library directory (library.json, components/<name>.json) as a held library: the artefact, its
 * `sha256`, and `files` (component -> path, not hashed) so an editor can open a definition. */
export function loadLibrary(dir) {
  const parts = join(dir, "components");
  const names = isDir(parts) ? readdirSync(parts).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : [];
  const lib = assemble(json(join(dir, "library.json")), Object.fromEntries(names.map((n) => [n, json(join(parts, `${n}.json`))])));
  const files = Object.fromEntries(names.map((n) => [n, absolute(parts, `${n}.json`)]));
  return Object.assign(lib, { sha256: sha256(lib) }, { files });
}

/** Every library under `paths`: each a library directory, a built `.lib.json`, or a directory holding them. */
export function loadLibs(paths) {
  const out = [];
  for (const p of paths) {
    if (p.endsWith(".lib.json")) {
      const lib = json(p);
      out.push(Object.assign(lib, { sha256: sha256(lib) }));
    } else if (existsSync(join(p, "library.json"))) out.push(loadLibrary(p));
    else if (isDir(p)) out.push(...loadLibs(readdirSync(p).sort().map((f) => join(p, f)).filter((f) => f.endsWith(".lib.json") || existsSync(join(f, "library.json")))));
    else throw new Error(`${p}: not a library directory, a .lib.json or a directory of them`);
  }
  return out;
}

/** The libraries in the nearest `lib/` above `file` that holds one, or []: how an editor finds a document's. */
export function libsNear(file) {
  for (let d = dirname(absolute(file)); ; d = dirname(d)) {
    const lib = join(d, "lib");
    if (isDir(lib) && readdirSync(lib).some((f) => existsSync(join(lib, f, "library.json")))) return loadLibs([lib]);
    if (dirname(d) === d) return [];
  }
}
