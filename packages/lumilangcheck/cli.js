#!/usr/bin/env node
/* The lumilangcheck command: check() on one document, printed; exit 0 accepted, 1 refused, 2 usage. */
import { readFileSync } from "node:fs";
import { checkText, label, line } from "./lumilangcheck.js";
import { iconIndex } from "./icons.js";
import { loadLibs } from "./libload.js";
import { contractProblems } from "./themecontract.js";

const USAGE = `usage: lumilangcheck <document> [--manifest <path>] [--state <path>] [--lib <path>]... [--icons <path>] [--theme-contract <path>] [--still]

Refuses a LumiLang document the panel would refuse or draw wrong; exit 0 accepted, 1 refused, 2 usage.
  --manifest  the target device's capability manifest (capability and budget checks)
  --state     JSON object of declared state keys and defaults
  --lib       a library directory, a built .lib.json, or a directory of them, for \`use\` (repeatable)
  --icons     the document's provider's icons, a JSON list of {name, w, h}, so the names it serves are checked
  --theme-contract  the target firmware's theme contract (default: the panel's theme-contract.json), whose token names a document may use
  --still     hold the document to the \`still\` goal without editing it`;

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

function main(argv) {
  const args = { manifest: null, state: null, still: false, document: null, libs: [], icons: null, themeContract: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--manifest") args.manifest = argv[++i];
    else if (a === "--state") args.state = argv[++i];
    else if (a === "--lib") args.libs.push(argv[++i]);
    else if (a === "--icons") args.icons = argv[++i];
    else if (a === "--theme-contract") args.themeContract = argv[++i];
    else if (a === "--still") args.still = true;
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
  return report(checkText(text(args.document), opts));
}

process.exitCode = main(process.argv.slice(2));
