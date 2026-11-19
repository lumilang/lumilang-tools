/* The icon rasteriser: a canonical outline (see pathcanon.js) to an LVGL A8 image at the exact pixel size.
 *
 * No imports and no globals beyond ECMAScript: build/bundle.mjs copies this file into the bundle as it is.
 * Every number is an integer: points sit on a grid of 1/1024 px, a curve is cut into straight pieces by
 * integer arithmetic, and a piece adds its exact signed area to the cells it crosses. A pixel's alpha is
 * the area of the outline inside it (anti-aliased by coverage, no hinting, no stretching), nonzero
 * winding in the way FreeType's smooth rasteriser has it: the summed signed area, folded to 0..1.
 * Equal input gives equal bytes on every engine, since only exact integer operations are used. @req UI-63 */

/** Bumped whenever output bytes change for the same outline; the bundle version is `<font>+<this>`. */
export const TOOL_VERSION = 1;
/** Integer steps per icon unit in a canonical outline; pathcanon.js writes with the same. */
export const GRID = 1000;
export const MAX_PX = 256;

const F = 10; // fractional bits of a position, in pixels
const P = 1 << F;
const UNITS = 24 * GRID; // the width of the 24 grid
const TOL = 4; // a cubic is cut until its chord is within 4/1024 px of it
const HEADER = 12;
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 of bytes, without `btoa` or `Buffer`, so the same module runs in a page, in Node and in a worker. */
export function base64(bytes) {
  let s = "";
  const n = bytes.length;
  for (let i = 0; i < n; i += 3) {
    const v = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    s += B64[v >> 18] + B64[(v >> 12) & 63] + (i + 1 < n ? B64[(v >> 6) & 63] : "=") + (i + 2 < n ? B64[v & 63] : "=");
  }
  return s;
}

/** The 12-byte LVGL image header of an A8 image: magic, format, flags, w, h, stride, reserved. */
function header(w, h) {
  return [0x19, 0x0e, 0, 0, w & 255, w >> 8, h & 255, h >> 8, w & 255, w >> 8, 0, 0];
}

/* A line from (x0,y0) to (x1,y1), in 1/1024 px, adds its signed area to `acc` (rows of `stride` cells).
 * Row by row it takes the part of the line inside the row, finds where that part enters and leaves it,
 * and shares the part's height among the cells between: cell k gets the height times the area of the
 * cell right of the line, so a running sum along the row is the covered area. */
function addLine(acc, stride, w, h, x0, y0, x1, y1) {
  if (y0 === y1) return;
  let dir = 1;
  if (y0 > y1) { dir = -1; let t = x0; x0 = x1; x1 = t; t = y0; y0 = y1; y1 = t; }
  if (y1 <= 0 || y0 >= h * P) return;
  const dy = y1 - y0, dx = x1 - x0, max = w * P;
  const at = (y) => Math.min(max, Math.max(0, x0 + Math.floor((2 * (y - y0) * dx + dy) / (2 * dy))));
  const last = Math.min(h - 1, (y1 - 1) >> F);
  for (let r = Math.max(0, y0 >> F); r <= last; r++) {
    const ya = Math.max(y0, r * P), yb = Math.min(y1, (r + 1) * P);
    let xl = at(ya), xr = at(yb);
    if (xl > xr) { const t = xl; xl = xr; xr = t; }
    const d = dir * (yb - ya), base = r * stride, i0 = xl >> F, run = xr - xl;
    if (run === 0) {
      const f = xl - i0 * P;
      acc[base + i0] += d * (P - f);
      acc[base + i0 + 1] += d * f;
      continue;
    }
    // Cell k: the share of the row's height that lies left of the cell's right edge, folded to 0..P.
    let prev = 0;
    for (let k = i0, end = ((xr - 1) >> F) + 1; k <= end; k++) {
      const v = (k + 1) * P, a = v - xl, b = v - xr;
      const num = (a <= 0 ? 0 : a <= P ? a * a : 2 * P * a - P * P) - (b <= 0 ? 0 : b <= P ? b * b : 2 * P * b - P * P);
      const c = Math.floor((num + run) / (2 * run));
      acc[base + k] += d * (c - prev);
      prev = c;
    }
  }
}

/* A cubic in 1/1024 px as straight pieces: n equal steps in t, n from the second differences (the curve is
 * within |B''| / (8 n^2) of its chord, |B''| <= 6 * max second difference), points rounded to the grid. */
function addCubic(emit, x0, y0, x1, y1, x2, y2, x3, y3) {
  const m = Math.max(Math.abs(x0 - 2 * x1 + x2) + Math.abs(y0 - 2 * y1 + y2), Math.abs(x1 - 2 * x2 + x3) + Math.abs(y1 - 2 * y2 + y3));
  const n = Math.min(128, Math.max(1, Math.ceil(Math.sqrt((3 * m) / (4 * TOL)))));
  const n3 = n * n * n;
  let px = x0, py = y0;
  for (let i = 1; i <= n; i++) {
    let x = x3, y = y3;
    if (i < n) {
      const j = n - i, a = j * j * j, b = 3 * j * j * i, c = 3 * j * i * i, e = i * i * i;
      x = Math.floor((2 * (a * x0 + b * x1 + c * x2 + e * x3) + n3) / (2 * n3));
      y = Math.floor((2 * (a * y0 + b * y1 + c * y2 + e * y3) + n3) / (2 * n3));
    }
    emit(px, py, x, y);
    px = x; py = y;
  }
}

/** The A8 image (header, then px*px alpha bytes) of a canonical outline drawn on a px by px square. */
export function rasterise(outline, px) {
  if (!Number.isInteger(px) || px < 1 || px > MAX_PX) throw new RangeError(`icon size ${px}: a whole number of pixels from 1 to ${MAX_PX}`);
  const stride = px + 2;
  const acc = new Int32Array(stride * px);
  const line = (a, b, c, e) => addLine(acc, stride, px, px, a, b, c, e);
  const s = (v) => Math.floor((2 * v * px * P + UNITS) / (2 * UNITS));
  let cx = 0, cy = 0, sx = 0, sy = 0, cmd = "";
  const num = [];
  const open = () => { if (cx !== sx || cy !== sy) line(cx, cy, sx, sy); cx = sx; cy = sy; };
  // Positions are kept in canonical units until a segment is drawn, then taken onto the pixel grid.
  let ux = 0, uy = 0, usx = 0, usy = 0;
  const take = () => {
    if (cmd === "M" && num.length === 2) {
      open(); ux += num[0]; uy += num[1]; usx = ux; usy = uy; cx = sx = s(ux); cy = sy = s(uy);
    } else if (cmd === "L" && num.length === 2) {
      ux += num[0]; uy += num[1]; const x = s(ux), y = s(uy); line(cx, cy, x, y); cx = x; cy = y;
    } else if (cmd === "C" && num.length === 6) {
      const x1 = s(ux + num[0]), y1 = s(uy + num[1]), x2 = s(ux + num[2]), y2 = s(uy + num[3]);
      ux += num[4]; uy += num[5];
      const x = s(ux), y = s(uy);
      addCubic(line, cx, cy, x1, y1, x2, y2, x, y);
      cx = x; cy = y;
    } else return;
    num.length = 0;
  };
  for (const t of outline.match(/[MLCZ]|-?\d+/g) || []) {
    if (t === "Z") { open(); ux = usx; uy = usy; cmd = "Z"; continue; }
    if (t === "M" || t === "L" || t === "C") { cmd = t; num.length = 0; continue; }
    num.push(Number(t));
    take();
  }
  open();
  const out = new Uint8Array(HEADER + px * px);
  out.set(header(px, px));
  const one = P * P;
  for (let y = 0; y < px; y++) {
    let sum = 0;
    for (let x = 0; x < px; x++) {
      sum += acc[y * stride + x];
      const c = sum < 0 ? -sum : sum;
      out[HEADER + y * px + x] = ((c > one ? one : c) * 255 + (one >> 1)) >> (2 * F);
    }
  }
  return out;
}

const lev = (a, b) => {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
};

/** An icon name the data does not have; `nearest` holds the three closest names. */
export class UnknownIconError extends Error {
  constructor(name, nearest) {
    super(`no icon '${name}'; nearest: ${nearest.join(", ")}`);
    this.name = "UnknownIconError";
    this.icon = name;
    this.nearest = nearest;
  }
}

/* A canonical number of icon units (GRID steps) as the shortest decimal: 12500 -> "12.5". */
function units(v) {
  const sign = v < 0 ? "-" : "", a = Math.abs(v), whole = Math.floor(a / GRID), part = a % GRID;
  return sign + whole + (part ? "." + String(part).padStart(3, "0").replace(/0+$/, "") : "");
}

/** A canonical outline as a LumiLang `path`'s `d`: absolute M, L, C and Z in icon units (the 24 grid), curves kept as
 * cubics, a letter written only where it changes and a space only where no minus sign separates two numbers. */
export function pathData(outline) {
  let d = "", last = "", x = 0, y = 0, sx = 0, sy = 0, cmd = "";
  const num = [];
  const put = (letter, values) => {
    if (letter !== last || letter === "M") d += letter;
    else if (values[0] >= 0) d += " ";
    last = letter;
    values.forEach((v, i) => { d += (i && v >= 0 ? " " : "") + units(v); });
  };
  for (const t of outline.match(/[MLCZ]|-?\d+/g) || []) {
    if (t === "Z") { d += "Z"; last = "Z"; x = sx; y = sy; continue; }
    if (t === "M" || t === "L" || t === "C") { cmd = t; num.length = 0; continue; }
    num.push(Number(t));
    if (cmd === "M" && num.length === 2) { x = sx = x + num[0]; y = sy = y + num[1]; put("M", [x, y]); }
    else if (cmd === "L" && num.length === 2) { x += num[0]; y += num[1]; put("L", [x, y]); }
    else if (cmd === "C" && num.length === 6) {
      const c = [x + num[0], y + num[1], x + num[2], y + num[3], x + num[4], y + num[5]];
      x = c[4]; y = c[5];
      put("C", c);
    } else continue;
    num.length = 0;
  }
  return d;
}

/** The tool over some icons: `names` sorted, `outlines[i]` the canonical outline of `names[i]`. */
export function makeIcons(fontVersion, names, outlines) {
  const index = new Map(names.map((n, i) => [n, i]));
  const bare = (n) => String(n).replace(/^mdi:/, "");
  /** The `count` names closest to `name` by edit distance, a name that contains it or is contained first on a tie. */
  const nearest = (name, count = 3) => {
    const q = bare(name);
    return names.map((n) => [lev(q, n) - (n.includes(q) || q.includes(n) ? 0.5 : 0), n]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).slice(0, count).map((e) => e[1]);
  };
  /** `{name, w, h, bytes, data, raw}`: the A8 image of an icon at px by px, `data` its base64 and `raw` its bytes. */
  const iconA8 = (name, px) => {
    const n = bare(name), i = index.get(n);
    if (i === undefined) throw new UnknownIconError(n, nearest(n));
    const raw = rasterise(outlines[i], px);
    return { name: n, w: px, h: px, bytes: raw.length, data: base64(raw), raw };
  };
  /** A LumiLang `shapes` node drawing the icon as one vector `path` at its box's size: `size` its side ("6mm", 40), `class`
   * the path's paint (its `fill-color`). Icon data winds holes against their outline, so the fill is non-zero. */
  const iconShape = (name, { size = "100%", class: paint } = {}) => {
    const n = bare(name), i = index.get(n);
    if (i === undefined) throw new UnknownIconError(n, nearest(n));
    const path = { type: "path", d: pathData(outlines[i]), view: [0, 0, 24, 24] };
    if (paint) path.class = paint;
    return { type: "shapes", width: size, height: size, children: [path] };
  };
  return {
    iconA8,
    iconShape,
    nearest,
    names: () => names.slice(),
    has: (name) => index.has(bare(name)),
    outline: (name) => outlines[index.get(bare(name))],
    version: `${fontVersion}+${TOOL_VERSION}`,
  };
}
