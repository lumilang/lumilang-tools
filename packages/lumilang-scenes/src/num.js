/* Number and data helpers the ported generators share. Pure: no Date, no Math.random, no I/O, ES2020. */

/**
 * Python's round(): half to even, to an integer. Math.round is half-up and would move a position by one.
 * @param {number} x
 * @returns {number}
 */
export function pyRound(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

/**
 * Python's format(x, ".<precision>g"): `precision` significant digits, correctly rounded (a tie goes to the even digit, as Python
 * does and toPrecision does not), trailing zeros dropped, an exponent only below 1e-4 or from 10^precision. The documents carry
 * these inside expression strings, so a digit off is a byte off.
 * @param {number} x finite, with 1e-30 <= |x| < 1e21 (or 0)
 * @param {number} [precision] significant digits, 1..17; 6 as Python's `:g`
 * @returns {string}
 */
export function fmtG(x, precision = 6) {
  if (!Number.isFinite(x)) throw new RangeError(`fmtG: ${x} is not finite`);
  if (x === 0) return "0";
  const p = precision < 1 ? 1 : precision;
  if (p > 17) throw new RangeError(`fmtG: precision ${p} is above 17`);
  const neg = x < 0;
  const ax = Math.abs(x);
  if (ax < 1e-30 || ax >= 1e21) throw new RangeError(`fmtG: ${x} is outside 1e-30..1e21`);
  // The exact decimal expansion of the double: toFixed(100) is exact for these magnitudes.
  const [whole, frac] = ax.toFixed(100).split(".");
  const all = whole + frac;
  const first = all.search(/[1-9]/);
  let exp10 = whole.length - 1 - first; // decimal exponent of the first significant digit
  let digits = all.slice(first, first + p).padEnd(p, "0");
  const rest = all.slice(first + p);
  const half = rest.length && rest[0] >= "5" ? (rest[0] > "5" || /[1-9]/.test(rest.slice(1)) ? 1 : 0.5) : 0;
  const up = half === 1 || (half === 0.5 && Number(digits[p - 1]) % 2 === 1);
  if (up) {
    const n = (BigInt(digits) + 1n).toString();
    if (n.length > p) { digits = n.slice(0, p); exp10 += 1; } else digits = n;
  }
  const stripped = digits.replace(/0+$/, "") || "0";
  let out;
  if (exp10 < -4 || exp10 >= p) {
    const mant = stripped.length > 1 ? `${stripped[0]}.${stripped.slice(1)}` : stripped;
    const n = Math.abs(exp10);
    out = `${mant}e${exp10 < 0 ? "-" : "+"}${n < 10 ? "0" : ""}${n}`;
  } else if (exp10 >= 0) {
    const intLen = exp10 + 1;
    const intPart = digits.slice(0, intLen).padEnd(intLen, "0");
    const fracPart = digits.slice(intLen).replace(/0+$/, "");
    out = fracPart ? `${intPart}.${fracPart}` : intPart;
  } else {
    out = `0.${"0".repeat(-exp10 - 1)}${stripped}`;
  }
  return neg ? `-${out}` : out;
}

/**
 * copy.deepcopy(): plain data copied, shared sub-objects still shared in the copy.
 * @template T
 * @param {T} v
 * @param {Map<object, object>} [memo]
 * @returns {T}
 */
export function deepCopy(v, memo = new Map()) {
  if (v === null || typeof v !== "object") return v;
  if (memo.has(v)) return /** @type {any} */ (memo.get(v));
  const out = Array.isArray(v) ? [] : {};
  memo.set(v, out);
  if (Array.isArray(v)) for (const x of v) out.push(deepCopy(x, memo));
  else for (const [k, x] of Object.entries(v)) out[k] = deepCopy(x, memo);
  return /** @type {any} */ (out);
}

/**
 * Freezes `v` and everything under it, so a helper that edits a shared constant throws instead of changing the next run.
 * @template T
 * @param {T} v
 * @returns {T}
 */
export function deepFreeze(v) {
  if (v !== null && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
}

/** @param {unknown} v @returns {boolean} Whether `v` is a non-empty object or array, string, or non-zero number: Python's truth. */
export function truthy(v) {
  if (v === null || v === undefined || v === false || v === 0 || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

/**
 * A seeded generator for the generators that want noise (mulberry32). The same seed gives the same sequence.
 * @param {number} seed uint32
 * @returns {() => number} Floats in [0, 1).
 */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
