#!/usr/bin/env node
// @req HW-40. board-import: another project's board config to a boards/*.yml board.
import { readFileSync } from "node:fs";
import { importBoard, toBoardYaml, FORMATS } from "../src/index.js";

const USAGE = `usage: board-import [--format F] [--chip C] [--uart-console] [--id ID] [--env E] [--display N] [--json] <file|->
Prints the board as YAML (exit 0), or with --json the whole result. Exit 1 when the board is incomplete or a pin
was refused, 2 on a usage error. Formats: ${Object.keys(FORMATS).join(", ")}.`;

const args = process.argv.slice(2);
const opts = {};
let file = null, json = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const val = () => { if (i + 1 >= args.length) { console.error(USAGE); process.exit(2); } return args[++i]; };
  if (a === "--help" || a === "-h") { console.log(USAGE); process.exit(0); }
  else if (a === "--format") opts.format = val();
  else if (a === "--chip") opts.chip = val();
  else if (a === "--uart-console") opts.uartConsole = true;
  else if (a === "--id") opts.id = val();
  else if (a === "--env") opts.env = val();
  else if (a === "--display") opts.display = Number(val());
  else if (a === "--json") json = true;
  else if (!file) file = a;
  else { console.error(USAGE); process.exit(2); }
}
if (!file) { console.error(USAGE); process.exit(2); }
const text = readFileSync(file === "-" ? 0 : file, "utf8");
const r = importBoard(text, opts);
if (json) console.log(JSON.stringify(r, null, 2));
else if (r.board) {
  const header = [
    `Imported from ${r.format} by ${r.provenance.importer}; input sha256 ${r.provenance.input_sha256.slice(0, 16)}.`,
    ...r.uncertain.map((u) => `uncertain ${u.path}: ${u.why}`),
    ...r.unmapped.map((u) => `unmapped ${u.path}${u.value ? ` = ${u.value}` : ""}: ${u.why}`),
  ];
  console.log(toBoardYaml(r.board, header));
}
for (const w of r.warnings) console.error(`warning ${w.code}: ${w.message} ${w.fix}`);
for (const e of r.errors) console.error(`error ${e.code}: ${e.message} ${e.fix}`);
process.exit(r.ok ? 0 : 1);
