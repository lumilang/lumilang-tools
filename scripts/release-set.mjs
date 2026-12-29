#!/usr/bin/env node
/* @req WEB-90 The four packages that go out together (check, xml, format, lsp), kept at one version and packed in the order they are published.
 *   node scripts/release-set.mjs check             the set is consistent: one version, exact pins, LICENSE, private:true
 *   node scripts/release-set.mjs pack [--out DIR]  check, then npm pack of the four in publishing order; DIR/SHA256SUMS lists them
 *   node scripts/release-set.mjs version X.Y.Z     one new version in the four, and every pin on them in any package of the workspace
 * Nothing here publishes. `"private": true` stays in each package until the owner decides: npm refuses to publish a private package,
 * and `check` fails when it is gone, so removing it is a change to be seen. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Publishing order: a package after the ones it depends on (check; xml; format needs both; lsp needs all three). */
export const SET = ["lumilangcheck", "lumilang-xml", "lumilang-format", "lumilang-lsp"];
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

const read = (dir) => JSON.parse(readFileSync(join(root, "packages", dir, "package.json"), "utf8"));
const all = () => readdirSync(join(root, "packages")).filter((d) => { try { read(d); return true; } catch { return false; } });

/** Every inconsistency of the set, as sentences; none means it can be packed. */
export function problems() {
  const out = [];
  const pkgs = Object.fromEntries(SET.map((d) => [d, read(d)]));
  const names = new Set(Object.values(pkgs).map((p) => p.name));
  const versions = new Set(Object.values(pkgs).map((p) => p.version));
  if (versions.size !== 1) out.push(`the four have different versions: ${SET.map((d) => `${pkgs[d].name} ${pkgs[d].version}`).join(", ")}`);
  const [version] = versions;
  const licence = readFileSync(join(root, "LICENSE"), "utf8");
  for (const d of SET) {
    const p = pkgs[d];
    if (p.private !== true) out.push(`${p.name}: "private": true is gone; only the owner removes it, and this check changes with it`);
    if (p.license !== "AGPL-3.0-only") out.push(`${p.name}: license is ${p.license}`);
    try { if (readFileSync(join(root, "packages", d, "LICENSE"), "utf8") !== licence) out.push(`${p.name}: packages/${d}/LICENSE differs from the LICENSE at the root`); }
    catch { out.push(`${p.name}: packages/${d}/LICENSE is missing (copy the root LICENSE)`); }
    for (const [dep, range] of Object.entries(p.dependencies ?? {})) {
      if (dep.startsWith("@lumilang/") && !names.has(dep)) out.push(`${p.name} depends on ${dep}, which is not one of the four: it would not install from npm`);
      if (names.has(dep) && range !== version) out.push(`${p.name}: ${dep} is pinned at ${range}, the set is at ${version}`);
      if (names.has(dep) && SET.findIndex((x) => pkgs[x].name === dep) > SET.indexOf(d)) out.push(`${p.name} depends on ${dep}, which comes later in the publishing order`);
    }
  }
  /* package-lock.json names each workspace package's version: one left behind makes `npm ci` refuse. */
  try {
    const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")).packages ?? {};
    for (const d of SET) if (lock[`packages/${d}`] && lock[`packages/${d}`].version !== pkgs[d].version) out.push(`${pkgs[d].name}: package-lock.json says ${lock[`packages/${d}`].version}, package.json ${pkgs[d].version} (run npm install --package-lock-only)`);
  } catch { /* no lock file: nothing to compare */ }
  return out;
}

function bump(version) {
  if (!SEMVER.test(version)) throw new Error(`'${version}' is not a version such as 0.2.0`);
  const names = new Set(SET.map((d) => read(d).name));
  for (const d of all()) {
    const file = join(root, "packages", d, "package.json");
    const p = JSON.parse(readFileSync(file, "utf8"));
    if (SET.includes(d)) p.version = version;   // the other packages keep their own versions
    for (const field of ["dependencies", "devDependencies", "peerDependencies"]) for (const dep of Object.keys(p[field] ?? {})) if (names.has(dep)) p[field][dep] = version;
    writeFileSync(file, `${JSON.stringify(p, null, 2)}\n`);
  }
  console.log(`the four are at ${version}, and every pin on them; run \`npm install --package-lock-only\` to bring package-lock.json along`);
}

function pack(out) {
  mkdirSync(out, { recursive: true });
  const sums = [];
  for (const d of SET) {
    const lines = execFileSync("npm", ["pack", "--workspace", `packages/${d}`, "--pack-destination", out, "--silent"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim().split("\n");
    const file = lines[lines.length - 1];
    const sum = createHash("sha256").update(readFileSync(join(out, file))).digest("hex");
    sums.push(`${sum}  ${file}`);
    console.log(`packed ${file}`);
  }
  writeFileSync(join(out, "SHA256SUMS"), `${sums.join("\n")}\n`);
  console.log(`${SET.length} tarballs in ${out}, in publishing order; nothing was published`);
}

const [verb, arg, extra] = process.argv.slice(2);
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (verb === "check" || verb === "pack") {
      const bad = problems();
      for (const b of bad) console.error(`release-set: ${b}`);
      if (bad.length) process.exit(1);
      if (verb === "check") console.log(`release-set: the four are at ${read(SET[0]).version}, pinned to each other, private, with their LICENSE`);
      else pack(resolve(arg === "--out" ? extra : "release"));
    } else if (verb === "version" && arg) bump(arg);
    else { console.error("usage: node scripts/release-set.mjs check | pack [--out DIR] | version X.Y.Z"); process.exit(2); }
  } catch (e) {
    console.error(`release-set: ${e.message}`);
    process.exit(2);
  }
}
