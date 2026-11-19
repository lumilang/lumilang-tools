/* The JavaScript tool: path parsing, the rasteriser's coverage and winding, the A8 image against lumilangcheck's
 * header and icon_store rules, every icon drawable. Needs the bundle: npm run build -w packages/lumilang-icons.
 * `node packages/lumilang-icons/test_icons.mjs` @req UI-63 @req UI-85 */
import assert from "node:assert/strict";
import { absolute, canonical, tokenise } from "./pathcanon.js";
import { GRID, pathData, rasterise } from "./runtime.js";
import { iconA8, iconShape, has, names, nearest, outline, version, UnknownIconError } from "./index.js";
import { iconHeader, iconIndex, iconVerdicts } from "../lumilangcheck/icons.js";

const px = (d, size) => rasterise(canonical(d), size).subarray(12);
const sum = (a) => a.reduce((s, v) => s + v, 0);

// Path data: every command, relative and absolute, implicit repeats, compact numbers and arc flags.
assert.deepEqual(tokenise("M1 2h3v4z"), [["M", 1, 2], ["h", 3], ["v", 4], ["z"]]);
assert.deepEqual(tokenise("M.5-.25L1,2 3,4"), [["M", 0.5, -0.25], ["L", 1, 2], ["L", 3, 4]]);
assert.deepEqual(tokenise("a1 1 0 011 1"), [["a", 1, 1, 0, 0, 1, 1, 1]]);
assert.deepEqual(tokenise("m1 1 2 2"), [["m", 1, 1], ["l", 2, 2]], "pairs after a moveto are linetos");
assert.throws(() => tokenise("M1 2 X"), /command 'X'/);
assert.throws(() => tokenise("M1"), /expected a number/);
assert.deepEqual(absolute("M2 2h4v4h-4z"), [["M", 2, 2], ["L", 6, 2], ["L", 6, 6], ["L", 2, 6], ["Z"]]);
assert.deepEqual(absolute("M0 0Q6 0 6 6").at(-1).slice(1).map((v) => Math.round(v * 1000) / 1000), [4, 0, 6, 2, 6, 6], "a quadratic is the cubic with the same curve");
assert.equal(canonical("M0 0L1 0L1 1Z"), "M0 0L1000 0 0 1000Z", "steps from the segment start, a letter written once");
assert.equal(canonical("M1.5 2.25h-1"), "M1500 2250L-1000 0");
assert.equal(canonical("M0 0H1Z M2 2H3Z").includes("M2000 2000"), true, "a moveto after Z steps from the start of the closed subpath, which is where the point is");
assert.equal(GRID, 1000);

// Coverage: exact area per pixel, 255 = covered.
const full = px("M0 0H24V24H0Z", 24);
assert.ok(full.every((v) => v === 255), "the whole grid covers every pixel");
assert.equal(px("M0 0H24V12H0Z", 24).filter((v) => v === 255).length, 24 * 12, "the top half");
const half = px("M0.5 0H24V24H0.5Z", 24);
assert.equal(half[0], 128, "half a pixel is 128 of 255");
assert.equal(half[1], 255);
const tri = px("M0 0L24 24L0 24Z", 24);
assert.ok(tri[0] === 128 && tri[23 * 24 + 23] === 128 && tri[23 * 24] === 255 && tri[23] === 0, "a diagonal edge covers half of each pixel it crosses");
assert.equal(px("M0 0H12V12H0Z", 48).filter((v) => v === 255).length, 24 * 24, "scaling is by area, not by stretching a smaller image");
assert.ok(Math.abs(sum(px("M12 2A10 10 0 1 0 12 22A10 10 0 1 0 12 2Z", 96)) / 255 - Math.PI * 100 * 16) < 40, "a circle's coverage is its area (pi r^2, 16 px per unit squared)");
// Winding: a hole drawn the other way is empty, one drawn the same way is filled (nonzero), overlaps do not double.
const ring = px("M0 0H24V24H0ZM6 6V18H18V6Z", 24);
assert.equal(ring[12 * 24 + 12], 0);
assert.equal(ring[0], 255);
assert.equal(px("M0 0H24V24H0ZM6 6H18V18H6Z", 24)[12 * 24 + 12], 255, "same direction: nonzero fills the middle");
assert.equal(px("M0 0H16V16H0ZM8 8H24V24H8Z", 24)[10 * 24 + 10], 255, "two overlapping squares do not add up past full");
// Outside the grid draws nothing and does not throw; a path with no area is empty.
assert.equal(sum(px("M-50 -50H-10V-10H-50Z", 24)), 0);
assert.equal(sum(px("M0 0H48V48H0Z", 24)), 255 * 24 * 24, "what is past the edge is clipped");
assert.equal(sum(px("M3 3L20 20", 24)), 0);
// Determinism: the same call, the same bytes.
assert.deepEqual(rasterise(outline("lock"), 40), rasterise(outline("lock"), 40));

// The A8 image: the header the panel's images and lumilangcheck's iconHeader know, and nothing more.
assert.match(version, /^7\.4\.47\+\d+$/);
for (const size of [1, 24, 30, 40, 48, 96, 256]) {
  const icon = iconA8("lock", size);
  assert.equal(icon.w, size);
  assert.equal(icon.h, size);
  assert.equal(icon.bytes, 12 + size * size);
  assert.equal(icon.raw.length, icon.bytes);
  const h = iconHeader(icon.data);
  assert.equal(h.problem, undefined, h.problem);
  assert.deepEqual([h.cf, h.w, h.h, h.stride, h.bytes], [0x0e, size, size, size, 12 + size * size]);
  assert.deepEqual([...icon.raw.subarray(0, 12)], [0x19, 0x0e, 0, 0, size & 255, size >> 8, size & 255, size >> 8, size & 255, size >> 8, 0, 0]);
  assert.equal(Buffer.from(icon.data, "base64").compare(Buffer.from(icon.raw)), 0, "data is the base64 of raw");
  assert.equal("alt" in icon, false, "an icon carries no alt text");
}
assert.throws(() => iconA8("lock", 0), RangeError);
assert.throws(() => iconA8("lock", 257), RangeError);
assert.throws(() => iconA8("lock", 24.5), RangeError);
assert.equal(iconA8("mdi:lock", 24).data, iconA8("lock", 24).data, "the Home Assistant prefix is dropped");

// An unknown name: the three nearest names, closest first.
try { iconA8("lok", 24); assert.fail("no throw"); } catch (e) {
  assert.ok(e instanceof UnknownIconError);
  assert.deepEqual(e.nearest, ["lock", "book", "box"]);
  assert.match(e.message, /no icon 'lok'; nearest: lock, book, box/);
}
assert.equal(nearest("lock-outlined")[0], "lock-outline");
assert.equal(nearest("lock-outlined").length, 3);
assert.equal(nearest("heart-pulse")[0], "heart-pulse");
assert.equal(has("mdi:lock"), true);
assert.equal(has("lok"), false);

// The data: the whole font is there, and every icon draws something at the panel's size.
const all = names();
assert.ok(all.length >= 7447 && all.includes("lock") && all.includes("heart-pulse"), `names: ${all.length}`);
assert.deepEqual(all, [...all].sort());
const empty = all.filter((n) => sum(rasterise(outline(n), 24).subarray(12)) === 0);
assert.deepEqual(empty, [], `icons that draw nothing at 24 px: ${empty.slice(0, 5)}`);

// What the checker holds a pushed icon to (SPEC 5 icon_store): size, pinned bytes, the header.
const doc = (pushed) => ({ lumilang: 1, id: "t", icons: { pushed }, root: { type: "box", id: "r", children: [{ type: "image", id: "i", src: "lock@40" }] } });
const man = (store) => ({ icon_store: store });
const pushed = (name, size) => ({ [name]: { data: iconA8("lock", size).data } });
const errors = (d, m) => iconVerdicts(d, m, iconIndex([])).filter((v) => v.severity === "error");
const store = { bytes: 40000, pinned_bytes: 20000, max_icon: { w: 48, h: 48 }, format: "A8", persistent: false };
assert.deepEqual(errors(doc(pushed("lock@40", 40)), man(store)), [], "a 40 px icon fits a 48 px max_icon");
assert.deepEqual(errors(doc(pushed("lock@48", 48)), man(store)), [], "and so does the maximum itself");
assert.ok(errors(doc(pushed("lock@96", 96)), man(store)).some((v) => v.rule === "capability" && /past the panel's 48x48/.test(v.what)), "96 px is refused over max_icon");
assert.ok(errors(doc(pushed("lock@96", 96)), man({ ...store, pinned_bytes: 1000 })).some((v) => v.rule === "budget"), "pinned bytes are counted");
assert.deepEqual(errors(doc(pushed("lock@40", 40)), man({ ...store, pinned_bytes: 12 + 40 * 40 })), [], "exactly the pinned bytes fit");

// The shape emitter: a LumiLang path's d read back is the icon's outline exactly, for every icon; the node draws in its box.
assert.equal(pathData("M0 0L1000 0 0 1000Z"), "M0 0L1 0 1 1Z", "absolute icon units, a letter written once");
assert.equal(pathData("M1500 2250C-500 0 -1000 250 -1500 -250"), "M1.5 2.25C1 2.25 0.5 2.5 0 2");
for (const n of names()) assert.equal(canonical(pathData(outline(n))), outline(n), `${n}: the path's d is its outline`);
const shape = iconShape("lock", { size: "6mm", class: "icon" });
assert.deepEqual(Object.keys(shape), ["type", "width", "height", "children"]);
assert.deepEqual([shape.type, shape.width, shape.children[0].type, shape.children[0].class, shape.children[0].view], ["shapes", "6mm", "path", "icon", [0, 0, 24, 24]]);
assert.equal(shape.children[0]["fill-rule"], undefined, "non-zero, the default, as the icon data winds its holes");
assert.throws(() => iconShape("lok"), UnknownIconError);
console.log("test_icons: ok");
