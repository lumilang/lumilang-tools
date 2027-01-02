/* The work of a check and of its safe fixes grows with the document: not with the depth of each finding, nor with findings times keys. Counted, not
 * timed: steps of the schema library, and elements read of the lists findings are mapped back by. `node packages/lumilangcheck/test_steady_work.mjs` */
import { Draft07 } from "./draft07.js";
import { applyInPlace, applyOperations, keepApplicable } from "./fixops.js";
import { check } from "./lumilangcheck.js";
import { fixDocument } from "./lumilangfix.js";
import { unlift, unrename } from "./paintonnode.js";
import { MAX_WORK, withWork } from "./work.js";

const label = (at, more) => ({ type: "label", text: `a${at}`, ...more });
const wide = (count, more) => ({ lumilang: 1, id: "probe", root: { type: "box", children: Array.from({ length: count }, (_, at) => label(at, more)) } });
const deep = (levels, more) => ({ lumilang: 1, id: "probe", root: Array.from({ length: levels }).reduce((inner) => ({ type: "box", ...more, children: [inner] }), label(0)) });

const library = Object.getPrototypeOf(Draft07.prototype);
function stepsIn(run) {
  const { step } = library;
  let steps = 0;
  library.step = function counted(...given) { steps++; return step.apply(this, given); };
  try { run(); } finally { library.step = step; }
  return steps;
}
let failed = 0;
const say = (good, what) => { if (!good) failed++; console.log(`${good ? "ok  " : "FAIL"} ${what}`); };

for (const more of [{ bogus: 1 }, { style: { bogus: 1 } }, { when: { small: { bogus: 1 } } }]) {
  stepsIn(() => check(deep(12, more)));   // what is kept between checks is kept now
  const [six, twelve] = [6, 12].map((levels) => stepsIn(() => check(deep(levels, more))));
  say(twelve <= 2.5 * six + 10, `twice the depth of ${JSON.stringify(more)}: ${six} steps, then ${twelve}`);
  const [some, twice] = [100, 200].map((count) => stepsIn(() => check(wide(count, more))));
  say(twice <= 2.2 * some + 10, `twice the nodes of ${JSON.stringify(more)}: ${some} steps, then ${twice}`);
}

/* How many elements of `list` are read while every one of `findings` is mapped back by it. */
function readsOf(list, findings, back) {
  let reads = 0;
  const counted = new Proxy(list, { get(of, key, self) { if (/^\d+$/.test(String(key))) reads++; return Reflect.get(of, key, self); } });
  findings.forEach((finding) => back(finding, counted));
  return reads;
}
const COUNT = 300, each = (make) => Array.from({ length: COUNT }, (_, at) => make(at));
const lifted = each((at) => ({ path: `root/${at}`, pointer: `root/children/${at}`, key: "color", size: null, fresh: true }));
const renames = each((at) => ({ from: "max_lines", to: "max-lines", ptr: `/root/children/${at}/max-lines` }));
const findings = each((at) => ({ severity: "error", path: `root/children/${at}/max-lines`, where: `root/${at}/max-lines`, message: "`max-lines` is wrong", fix_ops: [{ op: "remove", path: `/root/children/${at}/max-lines` }] }));
for (const [name, list, back] of [["unlift", lifted, unlift], ["unrename", renames, unrename]]) {
  const reads = readsOf(list, findings, back);
  say(reads <= 4 * COUNT, `${name}: ${COUNT} findings read a list of ${COUNT} ${reads} times`);
}
say(unrename(findings[7], renames).where === "root/7/max_lines" && unrename(findings[7], renames).message === "`max_lines` is wrong", "a finding is said in the words the author wrote");

/* Copies of a document: a fix copies what it touches, and a mended document shares nothing with the one sent. */
const sent = wide(50, { max_lines: 2 }), before = JSON.stringify(sent), mended = applyOperations(sent, [{ op: "move", from: "/root/children/3/max_lines", path: "/root/children/3/max-lines" }]);
say(mended.root.children[3]["max-lines"] === 2 && mended.root.children[4] === sent.root.children[4] && JSON.stringify(sent) === before, "a fix copies the way to its place only");
say(applyOperations(sent, [{ op: "remove", path: "/root/id" }]) === null, "a fix that does not apply is none");
const tried = JSON.parse(before), several = [{ op: "add", path: "/root/children/3/style", value: {} }, { op: "move", from: "/root/children/3/text", path: "/root/children/3/style/text" }, { op: "remove", path: "/root/children/2" }, { op: "replace", path: "/id", value: "other" }];
say(applyInPlace(tried, [...several, { op: "remove", path: "/none" }]) === null && JSON.stringify(tried) === before, "a fix of which one part does not apply leaves the document as it was, its keys in their order");
const takeBack = applyInPlace(tried, several), applied = JSON.stringify(tried);
takeBack();
say(applied === JSON.stringify(applyOperations(sent, several)) && JSON.stringify(tried) === before, "a fix made in place is the one made on a copy, and can be taken back");

/* How many children are read of a wide document while every node's fix is tried, and while it is made: each fix may cost its own place only. */
function childrenRead(count, run) {
  let reads = 0;
  const { slice } = Array.prototype;
  Array.prototype.slice = function counted(...given) { reads += this.length; return slice.apply(this, given); };
  try { run(wide(count, { max_lines: 2 }), Array.from({ length: count }, (_, at) => [{ op: "add", path: `/root/children/${at}/style`, value: {} }, { op: "move", from: `/root/children/${at}/max_lines`, path: `/root/children/${at}/style/max-lines` }])); }
  finally { Array.prototype.slice = slice; }
  return reads;
}
for (const [name, run] of [["tried", (document, fixes) => keepApplicable(document, fixes.map((fix_ops) => ({ fix_ops })))], ["made at once", (document, fixes) => applyOperations(document, fixes.flat())], ["made in place", (document, fixes) => fixes.forEach((fix) => applyInPlace(document, fix))]]) {
  const [some, twice] = [200, 400].map((count) => childrenRead(count, run));
  say(twice <= 2.2 * some + 10, `twice the fixes, ${name}: ${some} elements copied, then ${twice}`);
}
const { doc } = fixDocument(sent, { state: null, manifest: null, values: "v5" });
say(JSON.stringify(sent) === before && doc.root !== sent.root && doc.root.children.every((node, at) => node !== sent.root.children[at]), "a mended document shares nothing with the one sent");

/* The limit of a whole check. */
const workOf = (run) => withWork((work) => { run(); return work.steps; }, Infinity);
const keys = (count) => ({ lumilang: 1, id: "probe", root: { type: "label", text: "a", ...Object.fromEntries(Array.from({ length: count }, (_, at) => [`k${at}`, 1])) } });
for (const [what, make] of [["nodes", (count) => wide(count, { max_lines: 2, bogus: 1 })], ["keys of one node", keys]]) {
  workOf(() => check(make(10)));
  const [some, twice] = [200, 400].map((count) => workOf(() => fixDocument(make(count))));
  say(some > 0 && twice <= 2.2 * some + 10, `twice the ${what}: ${some} of work, then ${twice}`);
}
const sound = wide(1500, { "max-lines": 2 });
say(!check(sound).some((finding) => finding.severity === "error") && workOf(() => check(sound)) < MAX_WORK / 10, "a sound design of 1,500 nodes is far below the limit");
const faulty = wide(60, { bogus: 1 }), whole = check(faulty), full = workOf(() => check(faulty));
say(whole.length === 60 && !whole.some((finding) => finding.rule === "too-involved"), "within the limit every finding is there");
const cut = [0, 1].map(() => withWork(() => check(faulty), Math.floor(full / 2)));
say(JSON.stringify(cut[0]) === JSON.stringify(cut[1]), "the same document stops at the same place each time");
say(cut[0].at(-1).rule === "too-involved" && cut[0].at(-1).severity === "error" && cut[0].length > 5 && cut[0].length < 60, `past it, what was found so far and one finding that says so: ${cut[0].length}`);
say(cut[0].slice(0, -1).every((finding, at) => JSON.stringify(finding) === JSON.stringify(whole[at])), "each as the whole check says it");
for (const share of [0, 0.01, 0.2, 0.9, 0.99]) {
  const found = withWork(() => check(sound), Math.floor(workOf(() => check(sound)) * share));
  say(found.some((finding) => finding.rule === "too-involved"), `a sound design stopped at ${share} of its work is not called sound`);
}
const stopped = withWork(() => fixDocument(sent, { state: null, manifest: null, values: "v5" }), 200);
say(JSON.stringify(sent) === before && stopped.rest.some((finding) => finding.rule === "too-involved"), "a mend past the limit says so and leaves the document given as it was");
say(check(faulty).length === 60, "and the next check has its own limit");

console.log(`test_steady_work: ${failed ? "FAIL" : "ok"}`);
export const steady = !failed;
if (failed) process.exitCode = 1;
