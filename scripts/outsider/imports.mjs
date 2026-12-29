/* Every export of the four installed packages resolves and loads, as a stranger's `import` or `require` would (Node 18.19 has no import attributes: JSON through require). */
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { check, done } from "./harness.mjs";

const require = createRequire(`${process.cwd()}/`);
const BROWSER_ONLY = new Set(["@lumilang/lsp/worker"]);   // needs a web worker's `self`: the Vite build in worker-build.sh loads it
let n = 0;
for (const name of readdirSync("node_modules/@lumilang")) {
  const pj = JSON.parse(readFileSync(`node_modules/@lumilang/${name}/package.json`, "utf8"));
  for (const sub of Object.keys(pj.exports ?? { ".": 1 })) {
    const spec = `${pj.name}${sub === "." ? "" : sub.slice(1)}`;
    if (BROWSER_ONLY.has(spec)) continue;
    n++;
    try {
      if (sub.endsWith(".json")) require(spec);
      else await import(spec);
      check(`import ${spec}`, true);
    } catch (e) { check(`import ${spec}`, false, e.message); }
  }
}
// And the functions the READMEs show do what they say.
const { check: lint, line } = await import("@lumilang/check");
const problems = lint({ lumilang: 1, id: "x", root: { type: "label", colour: 1 } });
check("@lumilang/check: check() finds the wrong key and line() words it", problems.some((f) => f.severity === "error" && /colour/.test(line(f))));
const { formatJson } = await import("@lumilang/format");
check("@lumilang/format: formatJson()", JSON.parse(formatJson('{"lumilang":1,"id":"x","root":{"type":"label"}}')).id === "x");
const { jsonToXml, xmlToJson } = await import("@lumilang/xml");
check("@lumilang/xml: jsonToXml() and xmlToJson() come back to the same document", xmlToJson(jsonToXml({ lumilang: 1, id: "x", root: { type: "label", text: "a" } })).json.root.text === "a");
const { diagnose } = await import("@lumilang/lsp");
check("@lumilang/lsp: diagnose is a function", typeof diagnose === "function");
const { UsageError, readText } = await import("@lumilang/check/cliutil");
check("@lumilang/check/cliutil: a missing file is a UsageError", (() => { try { readText("nope"); } catch (e) { return e instanceof UsageError; } })());
done(`${n} exports`);
