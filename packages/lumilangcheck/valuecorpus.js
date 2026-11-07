/* The engine's corpus of value strings (display-fleet's lumilang/value_corpus.json, copied to fixtures/value_corpus.json)
 * run through fvalue.js: every case must give what the engine's own test gives (panel/test/test_lumilang_value_corpus.c). Its verdict is "-"
 * (a plain string, no program), "!" (refused), "?" (a key absent, nothing else read), "=text" (a text, a number shown as a label shows
 * it) or "#number" (C's %g of the float, to 1e-3); its keys are the state keys the program reads, sorted, each once (`/key` and `.key` as written; `i`, `total`
 * and `g.uptime` none); its refusal is false or "syntax". */
import { compileValue, evalValue } from "./fvalue.js";

/** A number as C's `%g` writes it: 6 significant digits, trailing zeros dropped, an exponent (e+06) below 1e-4 and from 1e6 on. */
export function gFormat(x) {
  if (x === 0) return Object.is(x, -0) ? "-0" : "0";
  const [mantissa, exp] = x.toExponential(5).split("e"), e = Number(exp);
  if (e < -4 || e >= 6) return `${mantissa.replace(/\.?0+$/, "")}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`;
  const fixed = x.toFixed(5 - e);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

/** The verdict for one case, in the corpus's own spelling. */
export function verdictOf(c, corpus) {
  const compiled = compileValue(c.src);
  if (compiled.kind === "plain") return "-";
  if (compiled.kind === "refused") return "!";
  const state = corpus.state ?? {};
  const r = evalValue(compiled, { i: c.i ?? 0, total: corpus.total ?? 5, tick: corpus.tick ?? 5000, lookup: (k) => state[k], pxPerMm: corpus.px_per_mm ?? 4 });
  if (c.want?.[0] === "=" && !r.text && !r.missing) return `=${r.show()}`;
  if ((r.missing || r.nil) && !r.text && r.num === 0) return "?";
  if (r.text) return `=${r.s}`;
  return `#${gFormat(r.num)}`;
}

/** Whether `got` is `want`: numbers to 1e-3, everything else exact. */
export const verdictMatches = (got, want) => got === want || (want?.[0] === "#" && got[0] === "#" && Math.abs(Number(got.slice(1)) - Number(want.slice(1))) < 1e-3);

/** The keys one case's string reads, as the engine lists them: sorted, each once; nothing for a plain or a refused string. */
export function keysOf(c) {
  const compiled = compileValue(c.src);
  return compiled.kind === "ok" ? [...new Set(compiled.names)].sort() : [];
}

/** Why the engine refuses a case, in the corpus's spelling: false, or "syntax" (the engine names no other reason for a refused string). */
export const refusedOf = (c) => (compileValue(c.src).kind === "refused" ? "syntax" : false);

/** `{ran, failed: [{src, what, got, want}]}`: each case's verdict, its keys and its refusal against the corpus's own. */
export function runCorpus(corpus) {
  const failed = [];
  for (const c of corpus.cases) {
    const got = verdictOf(c, corpus);
    if (!verdictMatches(got, c.want)) failed.push({ src: c.src, what: "verdict", got, want: c.want });
    const keys = keysOf(c).join(" "), wantKeys = (c.keys ?? []).join(" ");
    if (keys !== wantKeys) failed.push({ src: c.src, what: "keys", got: keys, want: wantKeys });
    if (refusedOf(c) !== c.refused) failed.push({ src: c.src, what: "refused", got: refusedOf(c), want: c.refused });
  }
  return { ran: corpus.cases.length, failed };
}
