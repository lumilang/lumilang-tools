#!/usr/bin/env node
/* The lumilangcheck command: check() on one document, printed; exit 0 accepted, 1 refused, 2 usage. */
import { readFileSync, writeFileSync } from "node:fs";
import { checkText, documentText, duplicateKeys, groupUnknownNames, label, line } from "./lumilangcheck.js";
import { fixDocument, writeLike } from "./lumilangfix.js";
import { iconIndex } from "./icons.js";
import { loadLibs } from "./libload.js";
import { liftPaint, styleToNode } from "./paintonnode.js";
import { contractProblems } from "./themecontract.js";

const USAGE = `usage: lumilangcheck <document> [--manifest <path>] [--state <path>] [--lib <path>]... [--icons <path>] [--theme-contract <path>] [--still] [--fix [--dry-run] | --emit]

Refuses a LumiLang document the panel would refuse or draw wrong; exit 0 accepted, 1 refused, 2 usage.
  --manifest  the target device's capability manifest (capability and budget checks)
  --state     JSON object of declared state keys and defaults
  --lib       a library directory, a built .lib.json, or a directory of them, for \`use\` (repeatable)
  --icons     the document's provider's icons, a JSON list of {name, w, h}, so the names it serves are checked
  --theme-contract  the target firmware's theme contract (default: the panel's theme-contract.json), whose token names a document may use
  --still     hold the document to the \`still\` goal without editing it
  --fix       apply every safe fix to the document in place, and write each \`style\` onto its nodes, saying what changed (--dry-run: say it, change nothing); then check it; a code fence round the document is removed from the file too
  --emit      print the document as the panel reads it, without a code fence round it: paint written on a node moved into its \`style\`, nothing else changed; nothing printed for a key that cannot be moved or a snake_case word (run --fix)
A document is bare JSON: one code fence round it (and one line of text beside the fence) is removed and said so; any other text beside the document is refused.`;

function report(problems) {
  const fatal = problems.filter((f) => f.severity === "error");
  for (const f of problems) {
    const mark = f.severity === "info" ? "  ok  " : f.severity === "warning" ? " WARN " : " FAIL ";
    console.log(`[${mark}] ${label(f).padEnd(11)} ${line(f)}`);
  }
  console.log();
  if (fatal.length) {
    console.log(`refused — ${fatal.length} problem(s); this document is not safe to send`);
    return 1;
  }
  console.log("accepted — safe to send to this device");
  return 0;
}

/** Applies the safe fixes to the document file (or only says what it would), printing each change; a `style` is written onto its nodes last. */
function fixFile(args, opts, raw) {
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
  if (places && !args.dryRun) writeFileSync(args.document, places > fences.length ? writeLike(source, moved.doc) : source);   // only a fence: the bare text as it was written
}

/* The document as the panel reads it; a paint key that cannot be moved (spelt wrongly, said twice) is named and nothing is printed. */
function emit(file, source) {
  let read, lift;
  try { read = documentText(source ?? readFileSync(file, "utf8")); } catch (e) { console.error(`lumilangcheck: ${e.message}`); return 2; }
  for (const f of read.findings) console.error(`lumilangcheck: ${line(f)}`);   // on stderr: standard output stays the bare document
  if (read.findings.some((f) => f.severity === "error")) return 1;
  try { lift = liftPaint(JSON.parse(read.text)); } catch (e) { console.error(`lumilangcheck: ${e.message}`); return 2; }
  for (const f of lift.problems) console.error(`${f.path}: ${f.what}: ${f.why}. ${f.fix}.`);
  if (lift.renames.length) console.error(`${lift.renames.length} word(s) in snake_case, such as \`${lift.renames[0].from}\`: run lumilangcheck --fix`);
  if (lift.problems.length || lift.renames.length) return 1;
  process.stdout.write(`${JSON.stringify(lift.doc, null, 2)}\n`);
  return 0;
}

const describe = (operation) => (operation.op === "move" ? `moved ${operation.from} to ${operation.path}` : `${operation.op} ${operation.path}${"value" in operation ? ` = ${JSON.stringify(operation.value)}` : ""}`);

function main(argv) {
  const args = { manifest: null, state: null, still: false, document: null, libs: [], icons: null, themeContract: null, fix: false, dryRun: false, emit: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--manifest") args.manifest = argv[++i];
    else if (a === "--state") args.state = argv[++i];
    else if (a === "--lib") args.libs.push(argv[++i]);
    else if (a === "--icons") args.icons = argv[++i];
    else if (a === "--theme-contract") args.themeContract = argv[++i];
    else if (a === "--still") args.still = true;
    else if (a === "--fix") args.fix = true;
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--emit") args.emit = true;
    else if (a === "-h" || a === "--help") { console.log(USAGE); return 0; }
    else if (!args.document) args.document = a;
    else { console.error(`lumilangcheck: unrecognized argument '${a}'`); return 2; }
  }
  if (!args.document) { console.error(USAGE); return 2; }
  const json = (p) => (p ? JSON.parse(readFileSync(p, "utf8")) : null);
  let icons = null;
  try { icons = args.icons ? iconIndex(json(args.icons)) : null; } catch (e) { console.error(`lumilangcheck: --icons: ${e.message}`); return 2; }
  const themeContract = json(args.themeContract);
  const bad = themeContract ? contractProblems(themeContract) : [];
  if (bad.length) { console.error(`lumilangcheck: --theme-contract: ${bad.join("; ")}`); return 2; }
  const text = (p) => (p ? readFileSync(p, "utf8") : undefined);
  const opts = { manifest: json(args.manifest), stateText: text(args.state), still: args.still, libs: loadLibs(args.libs), icons,
    ...(themeContract ? { themeContract } : {}) };
  let source;
  try { source = text(args.document); } catch { /* a missing file is reported where it is read */ }
  if (/\.xml$/.test(args.document) || source?.trimStart().startsWith("<")) {
    console.error(`lumilangcheck: ${args.document} is LumiLang XML: check it with \`lumilang-lsp --check ${args.document}\`, which reads both forms and gives XML lines`);
    return 2;
  }
  if (args.fix && args.emit) { console.error("lumilangcheck: --fix and --emit are two jobs"); return 2; }
  if (args.emit) return emit(args.document, source);   // a pipe reads once
  if (args.dryRun && !args.fix) { console.error("lumilangcheck: --dry-run goes with --fix"); return 2; }
  if (args.fix) fixFile(args, opts, source ?? text(args.document));
  return report(groupUnknownNames(checkText(args.fix || source === undefined ? text(args.document) : source, opts)));
}

process.exitCode = main(process.argv.slice(2));
