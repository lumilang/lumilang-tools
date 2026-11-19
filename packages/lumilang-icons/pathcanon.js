/* SVG path data to the canonical outline, at build time only (the bundle carries the result, never a parser).
 *
 * Canonical form: absolute M, L, C and Z on an integer grid of GRID units per icon unit (the 24 grid is
 * 24 * GRID wide). H, V, Q, T, S and relative commands become L and C; an arc becomes cubics of at most a
 * quarter turn. Serialised as `M x y L dx dy C dx1 dy1 dx2 dy2 dx dy Z`: after the first point every
 * number is a step from the segment's start, a command letter is dropped when it repeats, and a space
 * is written only where a minus sign does not already separate two numbers. @req UI-63 */

/** Integer steps per icon unit: the data carries three decimals, so three decimals are kept exactly. */
export const GRID = 1000;

const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Path data to commands `[letter, number...]` as written (relative stays relative); throws on malformed data. */
export function tokenise(d) {
  const out = [];
  let i = 0;
  const skip = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  let letter = null;
  for (skip(); i < d.length; skip()) {
    if (/[A-Za-z]/.test(d[i])) {
      letter = d[i++];
      if (!(letter.toLowerCase() in ARGS)) throw new Error(`path command '${letter}' at ${i - 1}`);
      if (letter === "z" || letter === "Z") { out.push([letter]); letter = null; continue; }
    } else if (letter === null) throw new Error(`path data: number at ${i} with no command`);
    const n = ARGS[letter.toLowerCase()];
    const cmd = [letter];
    for (let k = 0; k < n; k++) {
      skip();
      // An arc's two flags are single characters and may touch the number after them (`a1 1 0 011 1`).
      const m = letter.toLowerCase() === "a" && (k === 3 || k === 4) ? /^[01]/.exec(d.slice(i)) : NUM.exec(d.slice(i));
      if (!m) throw new Error(`path data: expected a number at ${i} in '${d.slice(Math.max(0, i - 8), i + 8)}'`);
      cmd.push(Number(m[0]));
      i += m[0].length;
    }
    out.push(cmd);
    // After a moveto the repeated pairs are linetos (SVG 9.3.3).
    if (letter === "M") letter = "L"; else if (letter === "m") letter = "l";
  }
  return out;
}

/** One SVG elliptical arc (F.6.5) as cubic curves `[x1,y1,x2,y2,x,y]` of at most a quarter turn each. */
export function arcToCubics(x0, y0, rx, ry, rotDeg, large, sweep, x, y) {
  if (x0 === x && y0 === y) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (rx === 0 || ry === 0) return [[x0, y0, x, y, x, y]];
  const phi = (rotDeg * Math.PI) / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2;
  const x1 = cp * dx + sp * dy, y1 = -sp * dx + cp * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (co * rx * y1) / ry, cyp = (-co * ry * x1) / rx;
  const cx = cp * cxp - sp * cyp + (x0 + x) / 2, cy = sp * cxp + cp * cyp + (y0 + y) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t0 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n, k = (4 / 3) * Math.tan(step / 4);
  const pt = (t) => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
  const dv = (t) => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = t0 + i * step, b = a + step;
    const p = pt(a), q = pt(b), da = dv(a), db = dv(b);
    out.push([p[0] + k * da[0], p[1] + k * da[1], q[0] - k * db[0], q[1] - k * db[1], i === n - 1 ? x : q[0], i === n - 1 ? y : q[1]]);
  }
  return out;
}

/** Path data to absolute commands `[["M",x,y], ["L",x,y], ["C",x1,y1,x2,y2,x,y], ["Z"]]` in icon units (floats). */
export function absolute(d) {
  const out = [];
  let cx = 0, cy = 0, sx = 0, sy = 0, lc = null, lq = null, open = false;
  const lineTo = (x, y) => { out.push(["L", x, y]); cx = x; cy = y; };
  const cubic = (a, b, c, e, x, y) => { out.push(["C", a, b, c, e, x, y]); lc = [c, e]; cx = x; cy = y; };
  for (const [L, ...a] of tokenise(d)) {
    const rel = L === L.toLowerCase(), U = L.toUpperCase();
    const ox = rel ? cx : 0, oy = rel ? cy : 0;
    const prevC = lc, prevQ = lq;
    lc = null; lq = null;
    if (U !== "M" && U !== "Z" && !open) { out.push(["M", cx, cy]); open = true; sx = cx; sy = cy; }
    switch (U) {
      case "M": out.push(["M", a[0] + ox, a[1] + oy]); cx = sx = a[0] + ox; cy = sy = a[1] + oy; open = true; break;
      case "L": lineTo(a[0] + ox, a[1] + oy); break;
      case "H": lineTo(a[0] + ox, cy); break;
      case "V": lineTo(cx, a[0] + oy); break;
      case "C": cubic(a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy, a[4] + ox, a[5] + oy); break;
      case "S": cubic(prevC ? 2 * cx - prevC[0] : cx, prevC ? 2 * cy - prevC[1] : cy, a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy); break;
      case "Q": case "T": {
        const qx = U === "Q" ? a[0] + ox : prevQ ? 2 * cx - prevQ[0] : cx;
        const qy = U === "Q" ? a[1] + oy : prevQ ? 2 * cy - prevQ[1] : cy;
        const [x, y] = U === "Q" ? [a[2] + ox, a[3] + oy] : [a[0] + ox, a[1] + oy];
        const x0 = cx, y0 = cy;
        cubic(x0 + (2 / 3) * (qx - x0), y0 + (2 / 3) * (qy - y0), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
        lc = null; lq = [qx, qy];
        break;
      }
      case "A": {
        const [rx, ry, rot, large, sweep, x, y] = [a[0], a[1], a[2], a[3] !== 0, a[4] !== 0, a[5] + ox, a[6] + oy];
        const cs = arcToCubics(cx, cy, rx, ry, rot, large, sweep, x, y);
        if (!cs.length) break;
        for (const c of cs) cubic(...c);
        lc = null;
        break;
      }
      case "Z": if (open) out.push(["Z"]); cx = sx; cy = sy; open = false; break;
    }
  }
  return out;
}

/** Path data to the serialised canonical outline, or throws. */
export function canonical(d) {
  const q = (v) => Math.round(v * GRID);
  let s = "", last = "", px = 0, py = 0, sx = 0, sy = 0;
  const put = (letter, nums) => {
    if (letter !== last) { s += letter; last = letter; }
    for (const n of nums) s += (n >= 0 && /\d$/.test(s) ? " " : "") + n;
  };
  for (const [L, ...a] of absolute(d)) {
    if (L === "Z") { put("Z", []); px = sx; py = sy; last = "Z"; continue; }
    const g = a.map(q);
    if (L === "M") { put("M", [g[0] - px, g[1] - py]); px = sx = g[0]; py = sy = g[1]; continue; }
    if (L === "L") { put("L", [g[0] - px, g[1] - py]); px = g[0]; py = g[1]; continue; }
    put("C", [g[0] - px, g[1] - py, g[2] - px, g[3] - py, g[4] - px, g[5] - py]);
    px = g[4]; py = g[5];
  }
  return s;
}
