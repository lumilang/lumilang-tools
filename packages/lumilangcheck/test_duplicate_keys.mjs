/* A member name said twice in one object is refused, document or state (display-fleet SEC-7). `node packages/lumilangcheck/test_duplicate_keys.mjs` */
import assert from "node:assert/strict";
import { checkText, duplicateKeys } from "./lumilangcheck.js";

const DOC = (child) => `{"lumilang":1,"id":"t","root":{"type":"col","children":[${child}]}}`;
const codes = (t, opts) => checkText(t, opts).filter((f) => f.severity === "error").map((f) => `${f.rule} ${f.path}`);

assert.deepEqual(codes(DOC('{"id":"n","type":"slider","type":"label","text":"hi"}')), ["duplicate-key /root/children/0/type"],
  "a widget's type twice: the panel built the first, JSON.parse kept the last");
assert.deepEqual(codes(DOC('{"type":"box","width":99999999,"width":10,"height":10}')), ["duplicate-key /root/children/0/width"]);
assert.deepEqual(codes(DOC('{"type":"label","ty\\u0070e":"label","text":"x"}')), ["duplicate-key /root/children/0/type"],
  "an escaped spelling is the same name");
assert.deepEqual(duplicateKeys('{"a":{"b":1},"c":{"b":2},"b":[{"b":1,"x":"\\"b\\""}]}'), [], "one name in several objects");
assert.deepEqual(duplicateKeys('[{"a":[1,{"k":1,"k":2}]}]'), [{ path: "/0/a/1/k", name: "k" }], "deep in arrays");
assert.deepEqual(duplicateKeys('{"a/b":1,"a/b":2}'), [{ path: "/a~1b", name: "a/b" }], "a pointer escapes its name");
assert.deepEqual(codes(DOC('{"type":"label","text":{"$":"t"}}'), { stateText: '{"t":"a","t":"b"}' }),
  ["duplicate-key /t"], "a state's key twice");
assert.deepEqual(codes(DOC('{"type":"label","text":"x"}')), [], "a plain document is checked as before");
console.log("test_duplicate_keys: ok");
