#!/usr/bin/env node
/* LumiLang's formatter on files: tools/lumilang-xml/format.js, the one the LSP and the docs editor use. @req WEB-14 */
// CommonJS, as tools/package.json makes every .js here: the formatter itself is an ES module.
const { readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const USAGE = `usage: node tools/lumilang_format.js [--check | --write] FILE...
       node tools/lumilang_format.js --stdin json|xml
Formats LumiLang documents: a .xml file as LumiLang XML, anything else as LumiLang JSON. Prints the
formatted text of one FILE; --write rewrites each FILE in place; --check writes nothing and exits 1
naming every FILE that is not formatted; --stdin formats standard input to standard output.
Layout and expression spacing only - a result that would parse to another document is refused.
Needs npm ci --prefix of lumilang and tools/lumilang-xml.`;

// One FILE: 0 formatted (or rewritten), 1 not formatted or refused.
function one(format, file, mode) {
  const text = readFileSync(file, "utf8");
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
    console.log(`${file}: not formatted - node tools/lumilang_format.js --write ${file}`);
    return 1;
  }
  return 0;
}

async function main(args) {
  if (!args.length || args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return args.length ? 0 : 2;
  }
  const { formatJson, formatXml } = await import(pathToFileURL(path.join(__dirname, "lumilang-xml", "format.js")).href);
  const format = (text, xml) => (xml ? formatXml(text) : formatJson(text));
  if (args[0] === "--stdin") {
    if (!["json", "xml"].includes(args[1])) { console.error(USAGE); return 2; }
    process.stdout.write(format(readFileSync(0, "utf8"), args[1] === "xml"));
    return 0;
  }
  const mode = ["--check", "--write"].includes(args[0]) ? args.shift() : null;
  if (!args.length || (!mode && args.length > 1)) { console.error(USAGE); return 2; }
  const bad = args.reduce((n, f) => n + one(format, f, mode), 0);
  if (mode === "--check" && !bad) console.log(`lumilang_format: ${args.length} file(s) formatted`);
  return bad ? 1 : 0;
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
