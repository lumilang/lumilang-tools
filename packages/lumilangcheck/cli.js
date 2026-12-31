#!/usr/bin/env node
/* @req WEB-90 The lumilangcheck command: check() on each document named, printed; exit 0 accepted, 1 refused, 2 usage. */
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkText, documentText, duplicateKeys, groupUnknownNames, label, line } from "./lumilangcheck.js";
import { fixDocument, writeLike } from "./lumilangfix.js";
import { iconIndex } from "./icons.js";
import { loadLibs } from "./libload.js";
import { isOldName, liftPaint, styleToNode } from "./paintonnode.js";
import { contractProblems } from "./themecontract.js";
import { UsageError, packageVersion, readJson, readText, runCli, syntaxMessage } from "./cliutil.js";

const USAGE = `usage: lumilangcheck <document|folder|->... [--json] [--manifest <path>] [--state <path>] [--lib <path>]... [--icons <path>] [--theme-contract <path>] [--still] [--fix [--dry-run] | --emit]

Refuses a LumiLang document the panel would refuse or draw wrong; exit 0 every document accepted, 1 one or more refused, 2 usage (no such file, bad option).
  <document>  a .lumi.json file; a folder means every .lumi.json file under it; - means standard input. LumiLang XML (.lumi.xml): lumilang-lsp --check
  --json      one JSON object on standard output instead of the lines (see the README); the exit code is the same
  --manifest  the target device's capability manifest (capability and budget checks); without it the document is checked against the language only
  --state     JSON object of declared state keys and defaults
  --lib       a library directory, a built .lib.json, or a directory of them, for \`use\` (repeatable)
  --icons     the document's provider's icons, a JSON list of {name, w, h}, so the names it serves are checked
  --theme-contract  the target firmware's theme contract (default: the panel's theme-contract.json), whose token names a document may use
  --version   print the version
  --still     hold the document to the \`still\` goal without editing it
  --fix       apply every safe fix to the document in place, and write each \`style\` onto its nodes, saying what changed (--dry-run: say it, change nothing); then check it; a code fence round the document is removed from the file too
  --emit      print the document as the panel reads it, without a code fence round it: paint written on a node moved into its \`style\`, nothing else changed; nothing printed for a key that cannot be moved or a snake_case word (run --fix)
A document is bare JSON: one code fence round it (and one line of text beside the fence) is removed and said so; any other text beside the document is refused.`;

const mark = (f) => (f.severity === "info" ? "  ok  " : f.severity === "warning" ? " WARN " : " FAIL ");

/** One document's verdict, printed as lines; true when it is accepted. `device`: a manifest was given. */
function report(problems, device, last = true) {
  const fatal = problems.filter((f) => f.severity === "error");
  for (const f of problems) console.log(`[${mark(f)}] ${label(f).padEnd(11)} ${line(f)}`);
  if (!last) return !fatal.length;   // several documents: one summary at the end
  console.log();
  if (fatal.length) console.log(`refused — ${fatal.length} problem(s); this document is not safe to send`);
  else if (device) console.log("accepted — safe to send to this device");
  else console.log("accepted — valid LumiLang; not checked against a device, because no --manifest was given (capability and budget checks were left out)");
  return !fatal.length;
}

/** The problems of one document as JSON: severity, rule, where, message, fix. */
const asJson = (f) => ({ severity: f.severity, rule: f.rule, where: f.where ?? null, message: f.message, fix: f.fix ?? null });

/** Every `.lumi.json` under a folder, sorted, without node_modules. */
function documentsUnder(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : 1))) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;   // a link could lead anywhere on the disk, out of the folder named
    if (entry.isDirectory()) { if (entry.name !== "node_modules" && !entry.name.startsWith(".")) out.push(...documentsUnder(path)); }
    else if (entry.name.endsWith(".lumi.json")) out.push(path);
  }
  return out;
}

/** Applies the safe fixes to the document file (or only says what it would), printing each change; a `style` is written onto its nodes last. */
function fixFile(file, args, opts, raw) {
  const { stateText, ...rest } = opts;
  const { text: source, findings: fences } = documentText(raw);   // a code fence round the document goes too, and the file is written without it
  if (fences.some((f) => f.severity === "error")) return;   // checkText names it
  let doc, state = null;
  try { doc = JSON.parse(source); if (stateText) state = JSON.parse(stateText); } catch { return; }   // checkText names the parse fault
  if (duplicateKeys(source).length) return;   // a member said twice is refused first: the parsed copy no longer shows it
  const { doc: fixed, changes } = fixDocument(doc, state ? { ...rest, state } : rest);
  const moved = styleToNode(fixed);
  for (const f of fences) console.log(`[ FIX  ] ${f.rule.padEnd(11)} ${f.where}: ${f.message}. Removed from the file`);
  for (const change of changes) console.log(`[ FIX  ] ${change.rule.padEnd(11)} ${change.where ?? ""}: ${change.message}. ${change.fix_ops.map(describe).join("; ")}`);
  const styled = moved.moved + moved.dropped > 0;
  if (styled) console.log(`[ FIX  ] style-object: ${moved.moved} keys moved onto their nodes, ${moved.dropped} dead copies dropped, ${moved.kept.length} left in a style`);
  if (moved.spelled) console.log(`[ FIX  ] style-key-snake: ${moved.spelled} keys written in kebab-case`);
  for (const k of moved.kept) console.log(`  left: ${k.path} ${k.size ? `when.${k.size}.` : ""}${k.key}`);
  const places = fences.length + changes.length + (styled ? 1 : 0) + (moved.spelled ? 1 : 0);
  console.log(`${args.dryRun ? "would change" : "changed"} ${places} place(s)`);
  if (places && !args.dryRun) writeFileSync(file, places > fences.length ? writeLike(source, moved.doc) : source);   // only a fence: the bare text as it was written
}

/* The document as the panel reads it; a paint key that cannot be moved (spelt wrongly, said twice) is named and nothing is printed. */
function emit(file, source) {
  let read, lift;
  try { read = documentText(source); } catch (e) { console.error(`lumilangcheck: ${e.message}`); return 2; }
  for (const f of read.findings) console.error(`lumilangcheck: ${line(f)}`);   // on stderr: standard output stays the bare document
  if (read.findings.some((f) => f.severity === "error")) return 1;
  try { lift = liftPaint(JSON.parse(read.text)); } catch (e) { console.error(`lumilangcheck: ${e.message}`); return 2; }
  for (const f of lift.problems) console.error(`${f.path}: ${f.what}: ${f.why}. ${f.fix}.`);
  const misspelt = lift.renames.filter(({ from }) => !isOldName(from));   // a key under its old name is written under the new one
  if (misspelt.length) console.error(`${misspelt.length} word(s) in snake_case, such as \`${misspelt[0].from}\`: run lumilangcheck --fix`);
  if (lift.problems.length || misspelt.length) return 1;
  process.stdout.write(`${JSON.stringify(lift.doc, null, 2)}\n`);
  return 0;
}

const describe = (operation) => (operation.op === "move" ? `moved ${operation.from} to ${operation.path}` : `${operation.op} ${operation.path}${"value" in operation ? ` = ${JSON.stringify(operation.value)}` : ""}`);

function main(argv) {
  const args = { manifest: null, state: null, still: false, documents: [], libs: [], icons: null, themeContract: null, fix: false, dryRun: false, emit: false, json: false };
  const value = (flag, i) => { if (i >= argv.length || (argv[i].startsWith("--") && argv[i].length > 2)) throw new UsageError(`${flag} needs a value`); return argv[i]; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--manifest") args.manifest = value(a, ++i);
    else if (a === "--state") args.state = value(a, ++i);
    else if (a === "--lib") args.libs.push(value(a, ++i));
    else if (a === "--icons") args.icons = value(a, ++i);
    else if (a === "--theme-contract") args.themeContract = value(a, ++i);
    else if (a === "--still") args.still = true;
    else if (a === "--fix") args.fix = true;
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--emit") args.emit = true;
    else if (a === "--json") args.json = true;
    else if (a === "-h" || a === "--help") { console.log(USAGE); return 0; }
    else if (a.startsWith("--")) throw new UsageError(`unrecognized option '${a}' (lumilangcheck --help lists them)`);
    else args.documents.push(a);
  }
  if (!args.documents.length) { console.error(USAGE); return 2; }
  if (args.fix && args.emit) throw new UsageError("--fix and --emit are two jobs");
  if (args.dryRun && !args.fix) throw new UsageError("--dry-run goes with --fix");
  if (args.json && (args.fix || args.emit)) throw new UsageError("--json reports a check; it does not go with --fix or --emit");
  if ((args.fix || args.emit) && args.documents.includes("-")) throw new UsageError("--fix and --emit need a file: standard input cannot be rewritten");
  if (args.emit && args.documents.length > 1) throw new UsageError("--emit prints one document: name one file");
  const fromOption = (flag, make) => { try { return make(); } catch (e) { throw new UsageError(`${flag}: ${e.message}`); } };
  const manifest = args.manifest ? readJson(args.manifest, "--manifest") : null;
  if (manifest && !["types", "features", "panel", "fonts", "max_nodes", "pool_bytes"].some((k) => manifest !== null && typeof manifest === "object" && k in manifest)) {
    throw new UsageError(`--manifest ${args.manifest}: not a panel manifest (none of the keys \`types\`, \`features\`, \`panel\`, \`fonts\`, \`max_nodes\`, \`pool_bytes\` is in it)`);
  }
  const icons = args.icons ? fromOption("--icons", () => iconIndex(readJson(args.icons, "icons"))) : null;
  const themeContract = args.themeContract ? readJson(args.themeContract, "--theme-contract") : null;
  const bad = themeContract ? contractProblems(themeContract) : [];
  if (bad.length) throw new UsageError(`--theme-contract: ${bad.join("; ")}`);
  const stateText = args.state ? readText(args.state) : undefined;
  if (stateText !== undefined) readJson(args.state, "--state");
  const libs = fromOption("--lib", () => loadLibs(args.libs));
  const opts = { manifest, stateText, still: args.still, libs, icons, ...(themeContract ? { themeContract } : {}) };
  const files = args.documents.flatMap((d) => {
    if (d === "-") return [d];
    let isDir = false;
    try { isDir = statSync(d).isDirectory(); } catch { return [d]; }   // readText names a missing file
    if (!isDir) return [d];
    const found = documentsUnder(d);
    if (!found.length) throw new UsageError(`${d}: no .lumi.json file under this folder`);
    return found;
  });
  const results = [];
  for (const [n, file] of files.entries()) {
    const source = readText(file);
    if (/\.xml$/.test(file) || source.trimStart().startsWith("<")) throw new UsageError(`use lumilang-lsp --check ${file}: it is LumiLang XML, and this command reads LumiLang JSON`);
    if (args.emit) return emit(file, source);   // a pipe reads once
    if (args.fix) fixFile(file, args, opts, source);
    let problems;
    const text = args.fix ? readText(file) : source;
    try {
      problems = groupUnknownNames(checkText(text, opts));
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      problems = [{ severity: "error", rule: "json", message: `${file === "-" ? "standard input" : file} is not valid JSON: ${syntaxMessage(e, text)}`, fix: "Correct the syntax at that place and run the check again" }];
    }
    const multi = files.length > 1;
    if (!args.json) {
      if (multi) console.log(`${n ? "\n" : ""}== ${file}`);
      results.push({ file, accepted: report(problems, !!manifest, !multi) });
    } else {
      results.push({ file, accepted: !problems.some((f) => f.severity === "error"), problems: problems.map(asJson) });
    }
  }
  const refused = results.filter((r) => !r.accepted).length;
  if (args.json) console.log(JSON.stringify({ tool: "lumilangcheck", version: packageVersion(import.meta.url), device_checked: !!manifest, accepted: !refused, documents: results }, null, 2));
  else if (files.length > 1) console.log(`\n${results.length} documents: ${results.length - refused} accepted, ${refused} refused${manifest ? "" : "; not checked against a device (no --manifest)"}`);
  return refused ? 1 : 0;
}

await runCli("lumilangcheck", import.meta.url, main);
