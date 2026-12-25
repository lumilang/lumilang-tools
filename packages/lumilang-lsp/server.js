#!/usr/bin/env node
/* The LumiLang language server over stdio, for desktop editors. @req WEB-12 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { TextDocument } from "vscode-languageserver-textdocument";
import { libsNear } from "@lumilang/check/libload";
import { createConnection, ProposedFeatures } from "vscode-languageserver/node";
import { diagnose, fixesOf, serve, xmlDiagnose } from "./lsp.js";
import { isXml } from "./xml.js";

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("usage: lumilang-lsp --stdio | --check FILE... [--fix]\n"
    + "LumiLang language server: lumilangcheck and reference diagnostics with quick fixes, completion,\n"
    + "hover, colours, node-tree symbols, semantic tokens, formatting, and completion and signature help inside expressions, for .lumi.json and LumiLang XML (.lumi.xml, languageId xml);\n"
    + "state from <name>.state.json beside the document; the component libraries a `use` names from the nearest lib/ above it.\n"
    + "--check prints what an editor would show, as FILE:LINE:COL, for JSON and XML alike; --fix also applies each fix the checker marks safe.");
  process.exit(0);
}

// Read on every diagnosis, so an edit saved elsewhere is seen; null when absent or unreadable.
function readState(url) {
  try {
    return JSON.parse(readFileSync(url, "utf8"));
  } catch {
    return null;
  }
}

// The nearest lib/ above a file: document, read on every request so a library edited elsewhere is seen. @req FMT-5
const findLibs = (uri) => (uri.startsWith("file:") ? libsNear(fileURLToPath(uri)) : []);
const readText = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

const SEVERITY = { 1: "error", 2: "warning", 3: "info", 4: "hint" };

/* The editor's diagnostics without an editor; exits 1 when an error is left. */
function checkFiles(files, fix) {
  let errors = 0;
  for (const file of files) {
    const uri = pathToFileURL(resolve(file)).href;
    let doc = TextDocument.create(uri, file.endsWith(".xml") ? "xml" : "json", 1, readFileSync(file, "utf8"));
    const named = /\.lumi\.(json|xml)$/.test(uri);   /* only a LumiLang file has a state file beside it */
    const c = { state: named ? readState(new URL(uri.replace(/\.lumi\.(json|xml)$/, ".state.json"))) : null, libs: findLibs(uri), readText };
    const run = () => (isXml(doc) ? xmlDiagnose(doc, c, diagnose) : diagnose(doc, c));
    let found = run();
    if (fix) {
      /* one safe fix at a time, each on the text the last one left, so no two edits overlap; as lumilangcheck --fix, an unsafe one is only offered */
      for (let round = 0; round < 50; round++) {
        const next = found.flatMap((d) => fixesOf(doc, d)).find((f) => f.safe);
        if (!next) break;
        doc = TextDocument.create(uri, doc.languageId, doc.version + 1, TextDocument.applyEdits(doc, next.edits));
        console.log(`${file}: fixed: ${next.title}`);
        const again = run();
        if (JSON.stringify(again) === JSON.stringify(found)) break;
        found = again;
      }
      writeFileSync(file, doc.getText());
    }
    for (const d of found) {
      const at = d.range ? `${d.range.start.line + 1}:${d.range.start.character + 1}` : "-";
      const offers = fixesOf(doc, d).map((f) => f.title);
      console.log(`${file}:${at}: ${SEVERITY[d.severity] ?? "error"} ${d.code ?? d.source}: ${d.message}${offers.length ? `\n  quick fix: ${offers.join(" | ")}` : ""}`);
    }
    errors += found.filter((d) => d.severity === 1).length;
  }
  return errors ? 1 : 0;
}

const checkAt = process.argv.indexOf("--check");
if (checkAt >= 0) process.exit(checkFiles(process.argv.slice(checkAt + 1).filter((a) => a !== "--fix"), process.argv.includes("--fix")));
serve(createConnection(ProposedFeatures.all), { readState, findLibs, readText });
