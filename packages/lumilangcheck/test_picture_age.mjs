/* `<key>.secondsSinceUpdate`, the panel's age of a live picture (PLG-95), is read like a declared key when `<key>` is.
 * `node packages/lumilangcheck/test_picture_age.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (children) => ({ lumilang: 1, id: "age", root: { type: "col", children } });
const image = { type: "image", src: "{door}", alt: "door", width: "16mm", height: "16mm" };
const label = (text) => ({ type: "label", text, width: "fill" });
const errors = (d, state) => check(d, { state }).filter((f) => f.severity === "error").map((f) => f.message);

const read = doc([image, label("{door.secondsSinceUpdate}"),
  label("{door.secondsSinceUpdate > 30 ? 'No picture for {door.secondsSinceUpdate} s' : ''}")]);
assert.deepEqual(errors(read, { door: "" }), [], "the age of a declared link needs no declaration");
assert.deepEqual(errors(doc([label("{door.secondsSinceUpdate}")]), { door: "" })
  .concat(check(doc([label("{door.secondsSinceUpdate}")]), { state: { door: "" } }).filter((f) => /nothing reads/.test(f.message))), [],
  "reading the age reads the link's key");
assert.ok(errors(doc([label("{yard.secondsSinceUpdate}")]), { door: "" }).some((m) => /yard/.test(m)), "the age of an undeclared key is refused");
assert.ok(errors(doc([label("{doorName}")]), { door: "" }).length > 0, "no other capital is taken in a name");
console.log("ok - a live picture's age is read as a key of the panel's");
