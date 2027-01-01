/* Documents lumilangcheck once gave no answer on, or accepted though the panel cannot build them, each now refused within
 * LIMIT_MS in a worker stopped there: components that use each other, params that read themselves or write a document
 * out without end, repeats whose counts multiply, and an unterminated string. `node packages/lumilangcheck/test_hangs.mjs`
 * @req UI-58 */
import { readFileSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const LIMIT_MS = 10000;

if (!isMainThread) {
  const { checkText } = await import("./lumilangcheck.js");
  let answer;
  try {
    answer = checkText(workerData).filter((f) => f.severity === "error").map((f) => f.message);
  } catch (error) {
    answer = [`${error.name}: ${error.message}`];
  }
  parentPort.postMessage(answer);
} else {
  const fixture = (name) => readFileSync(new URL(`./fixtures/cycle/${name}`, import.meta.url), "utf8");
  const component = (params, root) => JSON.stringify({ lumilang: 1, id: "probe", components: { c: { params, root } },
    root: { type: "col", id: "page", children: [{ type: "c", id: "x" }] } });
  const label = (text) => ({ type: "label", text });
  const numbered = (count, entry) => Object.fromEntries(Array.from({ length: count }, (_, at) => entry(at)));
  const ring = numbered(20000, (at) => [`p${at}`, { param: `p${(at + 1) % 20000}` }]);
  const copies = numbered(8, (at) => [`p${at}`, Array.from({ length: 16 }, () => ({ param: `p${at + 1}` }))]);
  const sum = (level) => `{${Array.from({ length: 8 }, (_, next) => `p${level}${next}`).join("+")}}`;
  const reads = numbered(64, (at) => [`p${Math.floor(at / 8)}${at % 8}`, at < 56 ? sum(Math.floor(at / 8) + 1) : "{g}"]);
  const repeated = (counts) => counts.reduceRight((children, count) => [{ type: "repeat", count, children }], [{ type: "box", width: 1, height: 1 }]);
  const shapes = JSON.stringify({ lumilang: 1, id: "probe", root: { type: "shapes", id: "s", width: 100, height: 100,
    children: [...repeated([32, 32]), ...repeated([240, 29, 43, 113, 127])] } });
  const cases = [
    ["a default that reads itself", component({ a: "{a}" }, label("{a}")), "the default of `a` reads itself: a > a"],
    ["two defaults that read each other", component({ a: { param: "b" }, b: "{a + 1}" }, label("{a}")), "the default of `a` reads itself: a > b > a"],
    ["20,000 defaults in a ring", component(ring, label("t")), "the default of `p0` reads itself"],
    ["params that write each other out", component({ ...copies, p8: "x" }, { type: "label", text: "t", class: { param: "p0" } }), "the components write out more than"],
    ["params that read each other eight ways", component(reads, label("{p00}")), "the components write out more than"],
    ["a shapes group of 4,294,968,304 shapes", shapes, "this group draws 4294968304 shapes"],
    ["two components that use each other", fixture("use_each_other.lumi.json"), "'fader' uses itself: fader > strip > fader"],
    ["a cycle whose components fan out", fixture("cycle_fan_out.lumi.json"), "'fader' uses itself: fader > strip > fader"],
    ["an unterminated string", '"', "SyntaxError"],
    ["an unterminated key", '{"lumilang', "SyntaxError"],
    ["a comma outside any object", ",", "SyntaxError"],
  ];
  const answer = (text) => new Promise((resolve) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: text });
    const timer = setTimeout(() => worker.terminate().then(() => resolve(null)), LIMIT_MS);
    worker.once("message", (messages) => { clearTimeout(timer); worker.terminate(); resolve(messages); });
  });
  const bad = [];
  for (const [what, text, expected] of cases) {
    const started = performance.now();
    const messages = await answer(text);
    const took = Math.round(performance.now() - started);
    if (!messages) bad.push(`${what}: no answer in ${LIMIT_MS} ms`);
    else if (!messages.some((m) => m.startsWith(expected))) bad.push(`${what}: want '${expected}', got ${JSON.stringify(messages.slice(0, 3))}`);
    else console.log(`ok   ${what} (${took} ms)`);
  }
  if (!(await import("./test_steady_work.mjs")).steady) bad.push("test_steady_work");   // the same subject, counted in place of timed
  for (const b of bad) console.log(`FAIL ${b}`);
  console.log(`test_hangs: ${bad.length ? "FAIL" : "ok"}`);
  process.exit(bad.length ? 1 : 0);
}
