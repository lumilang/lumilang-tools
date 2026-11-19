/* For the Python tests: `node check_pushed.mjs <max_icon px> <pinned_bytes>` reads {"<name>@<px>": base64} on stdin, puts each
 * into a document's `icons.pushed`, and prints what lumilangcheck's icon rules say, JSON: {headers: {key: problem|null},
 * errors: [..]}. So the Python path is held to lumilangcheck's iconHeader and icon_store rules, not to a copy of them. @req UI-85 */
import { readFileSync } from "node:fs";
import { iconHeader, iconIndex, iconVerdicts } from "../lumilangcheck/icons.js";

const [max, pinned] = process.argv.slice(2).map(Number);
const icons = JSON.parse(readFileSync(0, "utf8"));
const headers = Object.fromEntries(Object.entries(icons).map(([k, data]) => {
  const h = iconHeader(data);
  const px = Number(k.split("@")[1]);
  return [k, h.problem ?? (h.cf === 0x0e && h.w === px && h.h === px && h.stride === px && h.bytes === 12 + px * px ? null : `unexpected header ${JSON.stringify({ cf: h.cf, w: h.w, h: h.h, stride: h.stride, bytes: h.bytes })}`)];
}));
const doc = { lumilang: 1, id: "t", icons: { pushed: Object.fromEntries(Object.entries(icons).map(([k, data]) => [k, { data }])) }, root: { type: "box", id: "r" } };
const store = { bytes: 1e9, pinned_bytes: pinned, max_icon: { w: max, h: max }, format: "A8", persistent: false };
const errors = iconVerdicts(doc, { icon_store: store }, iconIndex([])).filter((v) => v.severity === "error").map((v) => `${v.rule}: ${v.what}`);
console.log(JSON.stringify({ headers, errors }));
