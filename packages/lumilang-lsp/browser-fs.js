/* node:fs for lumilangcheck.js (the worker bundle) and tools/lumilang-xml/format.js (the page too): their only reads are these three files. @req WEB-12 */
import motion from "../../lumilang/motion.json?raw";
import route from "../../lumilang/route.json?raw";
import schema from "../../lumilang/lumilang.schema.json?raw";

const FILES = { "motion.json": motion, "route.json": route, "lumilang.schema.json": schema };

export function readFileSync(url) {
  const text = FILES[String(url).split("/").pop()];
  if (text == null) throw new Error(`lumilang-lsp worker: no bundled file for ${url}`);
  return text;
}
