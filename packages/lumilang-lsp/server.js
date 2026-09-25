#!/usr/bin/env node
/* The LumiLang language server over stdio, for desktop editors. @req WEB-12 */
import { createConnection, ProposedFeatures } from "vscode-languageserver/node";
import { serve } from "./lsp.js";

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("usage: node tools/lumilang-lsp/server.js --stdio\n"
    + "LumiLang language server: lumilangcheck.js and reference diagnostics with quick fixes, completion,\n"
    + "hover, colours and node-tree symbols; state from <name>.state.json beside the document.\n"
    + "Needs `npm ci --prefix tools/lumilang-lsp` and `npm ci --prefix lumilang`.");
  process.exit(0);
}
serve(createConnection(ProposedFeatures.all));
