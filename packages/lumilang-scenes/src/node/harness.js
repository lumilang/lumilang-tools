/* The command every lumilang/examples/<id>/generate.mjs shares: write the committed files, or regenerate in memory, diff, and put the
 * result through lumilangcheck. Node only (fs, child_process): the generators it drives are pure.
 *
 *   node generate.mjs            (re)writes <id>.lumi.json and the state files
 *   node generate.mjs --check    diff against the committed files, validate through lumilangcheck, write nothing
 *   node generate.mjs --print    the annotated document on stdout, notes included
 *
 * The committed document is the generator's output with its notes dropped (dropNotes), laid out by lumilang-format (WEB-14). */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { formatJson } from "@lumilang/format";
import { dropNotes } from "@lumilang/check/lumilangwalk";
import { stateText } from "../common.js";
import { ParamError } from "../params.js";
import { run } from "../registry.js";

/** @typedef {{path: string, text: string}} Planned */

/**
 * Every file the generator writes in `dir`, and the state files lumilangcheck should be asked to accept the document against.
 * @param {string} dir the example directory; its name is the generator id
 * @param {Record<string, any>} [params]
 * @param {import("../params.js").Ctx} [ctx]
 * @returns {{want: Planned[], doc: string, variants: string[], annotated: object}}
 */
export function plan(dir, params, ctx) {
  const id = dir.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  const out = run(id, params, ctx);
  const doc = join(dir, `${id}.lumi.json`);
  const want = [{ path: doc, text: formatJson(JSON.stringify(dropNotes(out.document))) }];
  const variants = [];
  if (out.state) {
    const p = join(dir, `${id}.state.json`);
    want.push({ path: p, text: stateText(out.state) });
    variants.push(p);
  }
  // A name ending .state.json also gets the refusal-gate check: a demonstrative reading nobody renders cannot silently rot.
  for (const [name, obj] of Object.entries(out.cases ?? {})) {
    const p = join(dir, `${id}-${name}.state.json`);
    want.push({ path: p, text: stateText(obj) });
    variants.push(p);
  }
  return { want, doc, variants, annotated: out.document };
}

/** The first committed file that would change, else null. @param {Planned[]} want @param {string} root */
export function drift(want, root) {
  for (const { path, text } of want) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== text) return `DRIFT: ${relative(root, path)} is not what generate.mjs writes - re-run it without --check and commit the diff`;
  }
  return null;
}

/** lumilangcheck, as CI runs it: the manifest, the libraries if the repo has them, and a state. @returns {string|null} why it refused */
function refused(root, doc, state) {
  const lib = join(root, "lumilang", "lib");
  const cmd = [join(root, "node_modules", ".bin", "lumilangcheck"), ...(existsSync(lib) ? ["--lib", lib] : []), doc, "--manifest", join(root, "lumilang", "manifest.example.json"), ...(state ? ["--state", state] : [])];
  const r = spawnSync(process.execPath, ["--no-warnings", ...cmd], { encoding: "utf8" });
  return r.status === 0 ? null : `${r.stdout}${r.stderr}`.trimEnd();
}

/**
 * @param {string} dir the example directory (its basename is the generator id)
 * @param {string[]} [argv] process.argv.slice(2)
 * @returns {number} the exit code
 */
export function main(dir, argv = process.argv.slice(2)) {
  const base = resolve(dir);
  const repo = resolve(base, "..", "..", ".."); // lumilang/examples/<id>/ is three levels under the repository root
  const known = new Set(["--check", "--print"]);
  const bad = argv.find((a) => !known.has(a));
  if (bad) {
    console.error(`usage: node generate.mjs [--check | --print]  (got ${bad})`);
    return 2;
  }
  let p;
  try {
    p = plan(base);
  } catch (e) {
    if (e instanceof ParamError) { console.error(e.message); return 1; }
    throw e;
  }
  if (argv.includes("--print")) {
    console.log(JSON.stringify(p.annotated, null, 2));
    return 0;
  }
  if (!argv.includes("--check")) {
    for (const { path, text } of p.want) {
      writeFileSync(path, text);
      console.log(`wrote ${relative(repo, path)}`);
    }
    return 0;
  }
  const d = drift(p.want, repo);
  if (d) { console.log(d); return 1; }
  // Matching the committed bytes is not enough: the document has to survive the refusal gate with every state, and with its notes.
  for (const state of p.variants.length ? p.variants : [null]) {
    const why = refused(repo, p.doc, state);
    if (why) { console.log(why); console.log(`DRIFT: lumilangcheck refuses ${relative(repo, p.doc)}${state ? ` with ${relative(dirname(p.doc), state)}` : ""}`); return 1; }
  }
  const tmp = mkdtempSync(join(tmpdir(), "scenes-"));
  try {
    const annotated = join(tmp, "annotated.lumi.json");
    writeFileSync(annotated, JSON.stringify(p.annotated));
    const why = refused(repo, annotated, null);
    if (why) { console.log(why); console.log("DRIFT: lumilangcheck refuses the annotated document (a note must be dropped before any check)"); return 1; }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`${relative(repo, p.doc)}: matches, and lumilangcheck accepts it`);
  return 0;
}
