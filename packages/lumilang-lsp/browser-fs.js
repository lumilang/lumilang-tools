/* node:fs for lumilangcheck.js in the worker bundle: its only reads are these three files. @req WEB-12 */
import motion from "../../lumilang/motion.json?raw";
import route from "../../lumilang/route.json?raw";
import schema from "../../lumilang/lumilang.schema.json?raw";

const FILES = { "motion.json": motion, "route.json": route, "lumilang.schema.json": schema };

export function readFileSync(url) {
  const text = FILES[String(url).split("/").pop()];
  if (text == null) throw new Error(`lumilang-lsp worker: no bundled file for ${url}`);
  return text;
}
