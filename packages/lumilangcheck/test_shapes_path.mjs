/* A vector `path` in a shapes group (display-fleet UI-59): absolute M, L, C and Z as the panel reads them, at most 255
 * commands, a view with a size, points within four views of it, a fill rule; each refusal says what to write.
 * `node packages/lumilangcheck/test_shapes_path.mjs` */
import assert from "node:assert/strict";
import { check, line, parsePathData, PATH_COMMANDS_MAX } from "./lumilangcheck.js";

const doc = (kids) => ({ lumilang: 1, id: "t", classes: { ink: { "fill-color": "accent" } }, root: { type: "box", width: "fill", height: "fill",
  children: [{ type: "shapes", width: 100, height: 100, children: kids }] } });
const refused = (path) => check(doc([{ type: "path", class: "ink", ...path }]), {}).filter((f) => f.severity === "error").map(line);

assert.deepEqual(refused({ d: "M12 2 L22 22 L2 22 Z", view: [0, 0, 24, 24] }), [], "a triangle in a 24 view");
assert.deepEqual(refused({ d: "M12 17C13.105 17 14 16.105 14 15 14 13.89 13.1 13 12 13M6 8L7 8 7 6Z", "fill-rule": "even-odd" }), [],
  "cubics, repeated groups, numbers a minus sign separates, two contours, even-odd");
assert.deepEqual(refused({ d: "M.5.5L1,1 2-3z".replace("z", "Z") }), [], "fractions without a leading zero and commas");
assert.deepEqual(parsePathData("M0 0 L1 1 2 2 C1 1 2 2 3 3 Z M4 4"), { commands: 6, contours: 2, points: [0, 0, 1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4] },
  "pairs after a command are its repeats, each one command");

for (const [d, what] of [["M12 2L22 22H2Z", "the command 'H'"], ["m1 1 l1 1", "the command 'm'"], ["L1 1", "'L' comes before any M"],
  ["M1 1 C2 2 3 3", "'C' needs 6 numbers"], ["1 1", "a number stands where a command letter belongs"], ["M1e2 0", "a number has an exponent"],
  ["M0.1234567890 0", "a number has more than nine decimals or ten digits"], ["M2147483648 0", "a number has more than nine decimals or ten digits"]]) {
  const found = refused({ d });
  assert.equal(found.length, 1, `${d}: one refusal`);
  assert.match(found[0], new RegExp(`${what.replace(/[()[\]]/g, "\\$&")}.*the panel draws nothing of it\\. Write absolute M, L, C and Z only`), d);
}
const long = "M0 0" + " L1 1".repeat(PATH_COMMANDS_MAX);
assert.deepEqual(refused({ d: long }), [`root/0/0: this path has ${PATH_COMMANDS_MAX + 1} commands, past the panel's 255: the document is refused. Split it into paths of 255 commands or fewer.`],
  "past the command budget");
assert.deepEqual(refused({ d: "M0 0" + " L1 1".repeat(PATH_COMMANDS_MAX - 1) }), [], "at the command budget");
assert.match(refused({ d: "M1 1 L2 2", view: [0, 0, 0, 24] })[0], /view is 0 by 24: it shows nothing\. Give view a positive width/);
assert.match(refused({ d: "M401 1 L2 2" })[0], /point 401 lies over four views from its view/);
assert.deepEqual(refused({ d: "M399 1 L2 2" }), [], "a point within four views");
assert.match(refused({ d: "M1 1 L2 2", "fill-rule": "evenodd" })[0], /Did you mean "even-odd"/);
assert.match(refused({ d: "M1 1 L2 2", points: [[0, 0]] })[0], /`points` is not a property of a path/);
assert.deepEqual(refused({ d: "M1 1 L2 2", rotate: 30 }), [], "a turned path");
assert.deepEqual(refused({ d: "M1 1 L2 2", rotate: { $: "spin", ease: { duration: 300 } } }), [], "a bound, eased turn");
assert.match(refused({ d: "M1 1 L2 2", rotate: "thirty" })[0], /rotate/, "a turn that is no number, binding or expr");
assert.ok(check(doc([{ type: "path", class: "ink", d: "M0 0 L1 1 L0 1 Z" }]), {}).every((f) => f.rule !== "line"), "a path's class counts as a shape class");
console.log("test_shapes_path: ok");
