#!/usr/bin/env node
/* The lumilang-format command: format.js, the formatter the LSP and the docs editor use, on files. @req WEB-14 */
import { writeFileSync } from "node:fs";
import { readText, runCli } from "@lumilang/check/cliutil";
import { formatJson, formatXml } from "./format.js";

const USAGE = `usage: lumilang-format [--check | --write] FILE...
       lumilang-format --stdin json|xml
       lumilang-format --version
Formats LumiLang documents: a .xml file as LumiLang XML, anything else as LumiLang JSON. Prints the
formatted text of one FILE; --write rewrites each FILE in place; --check writes nothing and exits 1
naming every FILE that is not formatted; --stdin formats standard input to standard output.
Layout and expression spacing only - a result that would parse to another document is refused.`;

const format = (text, xml) => (xml ? formatXml(text) : formatJson(text));

// One FILE: 0 formatted (or rewritten), 1 not formatted or refused.
function one(file, mode) {
  const text = readText(file);
  let out;
  try {
    out = format(text, file.endsWith(".xml"));
  } catch (e) {
    console.error(`${file}: ${e.message}`);
    return 1;
  }
  if (!mode) process.stdout.write(out);
  else if (out === text) return 0;
  else if (mode === "--write") writeFileSync(file, out);
  else {
    console.log(`${file}: not formatted - lumilang-format --write ${file}`);
    return 1;
  }
  return 0;
}

function main(args) {
  if (!args.length || args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return args.length ? 0 : 2;
  }
  if (args[0] === "--stdin") {
    if (!["json", "xml"].includes(args[1])) { console.error(USAGE); return 2; }
    process.stdout.write(format(readText("-"), args[1] === "xml"));
    return 0;
  }
  const mode = ["--check", "--write"].includes(args[0]) ? args.shift() : null;
  if (!args.length || (!mode && args.length > 1)) { console.error(USAGE); return 2; }
  const bad = args.reduce((n, f) => n + one(f, mode), 0);
  if (mode === "--check" && !bad) console.log(`lumilang-format: ${args.length} file(s) formatted`);
  return bad ? 1 : 0;
}

await runCli("lumilang-format", import.meta.url, main);
