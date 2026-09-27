#!/usr/bin/env node
/* The LumiLang language server over stdio, for desktop editors. @req WEB-12 */
import { createConnection, ProposedFeatures } from "vscode-languageserver/node";
import { serve } from "./lsp.js";

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("usage: node tools/lumilang-lsp/server.js --stdio\n"
    + "LumiLang language server: lumilangcheck.js and reference diagnostics with quick fixes, completion,\n"
    + "hover, colours, node-tree symbols, semantic tokens, formatting, and completion and signature help inside expressions, for .lumi.json and LumiLang XML (.lumi.xml, languageId xml);\n"
    + "state from <name>.state.json beside the document.\n"
    + "Needs `npm ci --prefix` of tools/lumilang-lsp, tools/lumilang-xml and lumilang.");
  process.exit(0);
}
serve(createConnection(ProposedFeatures.all));
