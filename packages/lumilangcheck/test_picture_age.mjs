/* An image's `age`, the key the panel writes its picture's age to, and `pause` (PLG-95).
 * `node packages/lumilangcheck/test_picture_age.mjs` */
import assert from "node:assert/strict";
import { lumilangSchema } from "./data.js";
import { check } from "./lumilangcheck.js";
import { expand } from "./lumilangexpand.js";

const doc = (children, extra = {}) => ({ lumilang: 1, id: "age", ...extra, root: { type: "col", children } });
const image = (more) => ({ type: "image", src: "{cam}", alt: "Door", width: "16mm", height: "16mm", ...more });
const said = (d, state = { cam: "" }) => check(d, { state }).filter((f) => /age|pause|cam|nothing reads/.test(f.message)).map((f) => `${f.severity}: ${f.message}`);
const has = (list, pattern, what) => assert.ok(list.some((m) => pattern.test(m)), `${what}: ${JSON.stringify(list)}`);

const hides = image({ age: "cam_age", hidden: "{cam_age > 30}" });
const label = { type: "label", text: "{cam_age > 30 ? 'No picture for {cam_age} s' : ''}", width: "fill" };
assert.deepEqual(said(doc([hides, label])), [], "`age` declares its key");
assert.deepEqual(said(doc([image({ age: "cam_age" })])), [], "a key nothing reads keeps a hidden image loading");
has(said(doc([image(), label])), /error: .*'cam_age'/, "without `age` the key is undeclared");
assert.deepEqual(said(doc([image({ pause: "{off == 1}" }), image({ pause: true })]), { cam: "", off: 0 }), [], "`pause` takes a flag or an expression, whose key counts as read");
has(said(doc([image({ pause: "{off == 1}" })])), /error: .*'off'/, "`pause` reads a declared key");
has(said(doc([{ ...hides, pause: true }])), /warning: this image hides by its age/, "an image that hides by its age and never loads");
assert.deepEqual(said(doc([{ ...hides, pause: "{cam_age > 300}" }])), [], "a pause by expression may end");
has(said(doc([image({ age: "cam_age" }), hides])), /warning: .*also writes/, "two images writing one key");
has(said(doc([image({ age: "a_key_of_sixteen" })])), /error: /, "a key too long to hold");
has(check(doc([image({ age: "g.time.hour" })]), { state: { cam: "" } }).map((f) => `${f.severity}: ${f.message}`), /error: this writes .*g\.time/, "a global");
const inside = doc([{ type: "camera", id: "c1" }], { components: { camera: { root: { type: "col", children: [image({ src: "{/cam}", age: "age", hidden: "{age > 30}" })] } } } });
assert.deepEqual(said(inside), [], "in a component");
assert.ok(JSON.stringify(expand(inside, new Set(lumilangSchema.$defs.node.properties.type.enum)).doc).includes('"age":"c1.age"'), "scoped by its instance as a drag's key is");
console.log("ok - an image's age and pause");
