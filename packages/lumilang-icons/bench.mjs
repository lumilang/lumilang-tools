/* Time per icon in the JavaScript tool: `node bench.mjs` (all icons at each size, after a warm-up; mean, median, p95, in ms). */
import { iconA8, names } from "./index.js";

const all = names();
const pct = (xs, p) => xs[Math.min(xs.length - 1, Math.floor(xs.length * p))];
for (const px of [24, 40, 96]) {
  for (const n of all.slice(0, 300)) iconA8(n, px);
  const t = [];
  for (const n of all) {
    const a = process.hrtime.bigint();
    iconA8(n, px);
    t.push(Number(process.hrtime.bigint() - a) / 1e6);
  }
  t.sort((a, b) => a - b);
  const mean = t.reduce((s, v) => s + v, 0) / t.length;
  console.log(`${px} px: ${all.length} icons, ${12 + px * px} B each; mean ${mean.toFixed(3)} ms, median ${pct(t, 0.5).toFixed(3)} ms, p95 ${pct(t, 0.95).toFixed(3)} ms, max ${t.at(-1).toFixed(3)} ms; node ${process.version}`);
}
