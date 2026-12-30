#!/usr/bin/env node
/* lumilanginterface: the state keys of a LumiLang document, for binding them to Home Assistant. @req WEB-71 @req WEB-72 */
import fs from "node:fs";
import path from "node:path";
import { documentText, line as findingLine } from "./lumilangcheck.js";
import { deriveInterface, sidecarOf } from "./lumilanginterface.js";
import { packageVersion } from "./cliutil.js";

const USAGE = `usage: lumilanginterface <document.lumi.json> [state.json] [--sidecar]
       lumilanginterface --survey <document.lumi.json>...
Prints the document's state keys as JSON: key, role (write|read|unused), type, range, unit, default, label, emit, instances,
writers; names an expression derives are under "derived", verbs that report no key under "verbs". What the document does not state
is "unknown". --sidecar prints a draft *.lumi.yaml (placeholders only). --survey counts the documents it reads and those with a write key.`;

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
/* A document file's JSON: a code fence round it is taken off and said so on standard error; text the fence cannot be told from is refused. */
const readDocument = (file) => {
  const { text, findings } = documentText(fs.readFileSync(file, "utf8"));
  for (const f of findings.filter((x) => x.severity !== "error")) console.error(`lumilanginterface: ${file}: ${findingLine(f)}`);
  const refused = findings.find((x) => x.severity === "error");
  if (refused) throw new Error(findingLine(refused));
  return JSON.parse(text);
};
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log(`lumilanginterface ${packageVersion(import.meta.url)}`); process.exit(0); }
if (args.includes("--help") || args.includes("-h") || args.length === 0) {
  console.log(USAGE);
  process.exit(args.length === 0 ? 2 : 0);
}
const fail = (message) => { console.error(`lumilanginterface: ${message}`); process.exit(1); };
try {
  if (args[0] === "--survey") {
    const refused = [];
    let withWrite = 0, parsed = 0;
    for (const file of args.slice(1)) {
      try {
        const result = deriveInterface(readDocument(file));
        parsed++;
        if (result.keys.some((k) => k.role === "write")) withWrite++;
      } catch (error) {
        refused.push(`${path.basename(file)}: ${error.message}`);
      }
    }
    console.log(`${parsed} of ${args.length - 1} documents parse, ${withWrite} with at least one write key`);
    for (const line of refused) console.log(`refused ${line}`);
  } else {
    const files = args.filter((a) => !a.startsWith("--"));
    const result = deriveInterface(readDocument(files[0]), files[1] ? read(files[1]) : {});
    console.log(args.includes("--sidecar") ? sidecarOf(result).trimEnd() : JSON.stringify(result, null, 2));
  }
} catch (error) {
  fail(error.message);
}
