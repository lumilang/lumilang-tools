/* Documents lumilangcheck once gave no answer on, each now answered within LIMIT_MS in a worker stopped there:
 * two components that use each other (refused, the loop named) and an unterminated string.
 * `node packages/lumilangcheck/test_hangs.mjs` @req UI-58 */
import { readFileSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const LIMIT_MS = 2500;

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
  const cases = [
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
  for (const b of bad) console.log(`FAIL ${b}`);
  console.log(`test_hangs: ${bad.length ? "FAIL" : "ok"}`);
  process.exit(bad.length ? 1 : 0);
}
