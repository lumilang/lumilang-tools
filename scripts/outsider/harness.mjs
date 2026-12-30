/* A few lines of test harness for the outsider proof: named checks, the failures counted, exit 1 if any failed. */
import { spawnSync } from "node:child_process";
import { join } from "node:path";

let failed = 0, passed = 0;
export const check = (name, ok, detail = "") => {
  if (ok) { passed++; console.log(`ok    ${name}`); }
  else { failed++; console.log(`FAIL  ${name}${detail ? `\n        ${String(detail).split("\n").slice(0, 6).join("\n        ")}` : ""}`); }
};
/** Runs an installed bin (node_modules/.bin) in `cwd`; returns {code, out, err}. */
export function run(cmd, args = [], { input, cwd = process.cwd() } = {}) {
  const r = spawnSync(join(cwd, "node_modules", ".bin", cmd), args, { input, cwd, encoding: "utf8", timeout: 30000 });
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}
/** A raw Node stack trace: the thing a person must never be shown. */
export const stack = (r) => /\n\s+at .*\(.*\)|node:internal|SyntaxError:|Error: ENOENT/.test(r.out + r.err);
export const done = (what) => {
  console.log(`\n${what}: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
};
