/* What a shapes group's own `binding` names are read by: its camera and sizes, never the map that declares them.
 * `node packages/lumilangcheck/test_walk_scope.mjs` */
import assert from "node:assert/strict";
import { bindingsIn, walkDoc } from "./lumilangwalk.js";

const group = {
  type: "shapes", id: "disc", width: "100%", height: "100%",
  binding: { across: "{min(w / 13, h / 10.4) * 100 / w}", down: "{100 / h}" },
  camera: { angle: "{yaw}", scale: ["{across}", "{down}"], at: [50, "{down}"] },
  children: [{ type: "polygon", class: "ground", points: [{ x: "{50 + across * 6.2}", y: 50 }] }],
};
const doc = { lumilang: 1, id: "t", root: { type: "box", id: "r", children: [group] } };
const nodes = new Map([...walkDoc(doc)].map(([path, node, scope]) => [path, { node, scope }]));

const stage = nodes.get("root/0");
assert.equal(stage.node.type, "shapes");
assert.ok(bindingsIn(stage.scope, stage.node, ["camera", "scale", 0]).has("across"),
  "a shapes group's camera reads the group's own binding names");
assert.ok(bindingsIn(stage.scope, stage.node, ["camera", "at", 1]).has("down"),
  "every entry of the camera does, at any depth");
assert.ok(!bindingsIn(stage.scope, stage.node, ["hidden"]).has("across"),
  "the group's own other properties do not: lumilangcheck refuses a name read there");
assert.ok(!bindingsIn(stage.scope, stage.node, ["binding", "across"]).has("across"),
  "the binding map that declares them does not: an entry may not read its siblings");
assert.ok(!bindingsIn(stage.scope, stage.node, ["camera"]).has("yaw"),
  "a state key is no binding: `known` reads the state for that");

const child = nodes.get("root/0/0");
assert.ok(child.scope.bindings.has("across") && bindingsIn(child.scope, child.node, ["points", 0, "x"]).has("across"),
  "a child of the group reads them as it already did");

const plain = { type: "box", binding: { across: "1" } };
assert.ok(!bindingsIn({ bindings: new Map() }, plain, ["width"]).has("across"),
  "only a shapes group binds names this way; a box's `binding` is its own value");
assert.equal(bindingsIn({ bindings: new Map([["i", null]]) }, undefined, ["width"]).size, 1,
  "a missing node leaves the scope it was given");
console.log("ok   a shapes group's own binding names, where they are read and where they are not");
