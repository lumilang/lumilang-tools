#!/usr/bin/env node
/* The LumiLang language server over stdio, for desktop editors. @req WEB-12 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { libsNear } from "@lumilang/check/libload";
import { createConnection, ProposedFeatures } from "vscode-languageserver/node";
import { serve } from "./lsp.js";

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("usage: lumilang-lsp --stdio\n"
    + "LumiLang language server: lumilangcheck and reference diagnostics with quick fixes, completion,\n"
    + "hover, colours, node-tree symbols, semantic tokens, formatting, and completion and signature help inside expressions, for .lumi.json and LumiLang XML (.lumi.xml, languageId xml);\n"
    + "state from <name>.state.json beside the document; the component libraries a `use` names from the nearest lib/ above it.");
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

serve(createConnection(ProposedFeatures.all), { readState, findLibs, readText });
