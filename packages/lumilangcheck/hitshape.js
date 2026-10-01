/* A node's `hit` shape (UI-88): the same integer rules as panel/main/lumilang_hit_math.h, so what lumilangcheck accepts the
 * panel builds and what it refuses the panel logs. Units are 1/100 % of the node's box; no dependencies. */

export const HIT_ONE = 10000;
export const HIT_MIN = -HIT_ONE;
export const HIT_MAX = 2 * HIT_ONE;
export const HIT_MAX_PIECES = 8;
export const HIT_MAX_VERTS = 8;
/** The pool a shaped node takes beyond its blob: its two event records. panel/main/lumilang_budget.inc's LUMILANG_HIT_BYTES_BASE. */
export const HIT_BYTES_BASE = 48;

/** Percent as box units, rounded the way the panel rounds (half up). */
export const hitUnits = (v) => Math.floor(v * 100 + 0.5);

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Sign changes round a closed ring of edge components, zeros skipped: 2 for a convex ring, more once it winds twice. */
function flips(p, axis) {
  let first = 0, last = 0, n = 0;
  for (let i = 0; i < p.length; i++) {
    const d = p[(i + 1) % p.length][axis] - p[i][axis];
    const s = Math.sign(d);
    if (!s) continue;
    if (!first) first = s;
    else if (s !== last) n++;
    last = s;
  }
  return first && last !== first ? n + 1 : n;
}

/**
 * Whether `ring` (integer box units) is one convex ring, collinear vertices allowed, wound either way.
 * @returns {"ok"|"degenerate"|"concave"|"twisted"}
 */
export function hitRingStatus(ring) {
  const n = ring.length;
  if (n < 3) return "degenerate";
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    if (a[0] === b[0] && a[1] === b[1]) return "degenerate";
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  if (area2 === 0) {
    for (let i = 2; i < n; i++) if (cross(ring[0], ring[1], ring[i])) return "twisted";
    return "degenerate";
  }
  const sign = Math.sign(area2);
  for (let i = 0; i < n; i++) if (cross(ring[i], ring[(i + 1) % n], ring[(i + 2) % n]) * sign < 0) return "concave";
  return flips(ring, 0) > 2 || flips(ring, 1) > 2 ? "twisted" : "ok";
}

const isPct = (v) => typeof v === "number" && Number.isFinite(v) && hitUnits(v) >= HIT_MIN && hitUnits(v) <= HIT_MAX;
const isPair = (v) => Array.isArray(v) && v.length === 2 && v.every(isPct);

/**
 * The faults of one hit piece, each a sentence naming what to change; empty when the panel will build it.
 * @param {unknown} piece
 * @param {number} i the piece's place in the node's `hit`
 */
export function hitPieceFaults(piece, i) {
  const at = `piece ${i}`;
  if (!piece || typeof piece !== "object" || Array.isArray(piece)) return [`${at} is not an object with a \`shape\``];
  const { shape, points, at: centre, radius } = piece;
  if (shape === "poly") {
    if (!Array.isArray(points) || points.length < 3 || points.length > HIT_MAX_VERTS) {
      return [`${at} has ${Array.isArray(points) ? points.length : 0} points: a poly takes 3 to ${HIT_MAX_VERTS}. A shape with more is a union of poly pieces (up to ${HIT_MAX_PIECES}), or a circle or an ellipse`];
    }
    if (!points.every(isPair)) return [`${at} has a point that is not [x, y], two plain numbers in -100 to 200 (percent of the node's box; no expression, unit or polar form)`];
    const why = hitRingStatus(points.map(([x, y]) => [hitUnits(x), hitUnits(y)]));
    if (why === "concave") return [`${at} is concave: a poly must be convex. Split the outline into convex pieces (a star into a pentagon and five tips, a U into three rectangles) and list them in \`hit\``];
    if (why === "twisted") return [`${at} crosses itself or winds twice: a poly must be one convex ring, in order round its outline. Split the outline into convex pieces`];
    if (why === "degenerate") return [`${at} has no area (repeated or collinear points)`];
    return [];
  }
  if (shape === "circle" || shape === "ellipse") {
    if (!isPair(centre)) return [`${at} needs \`at\`: [x, y], two plain numbers in -100 to 200`];
    const want = shape === "circle" ? typeof radius === "number" && isPct(radius) && hitUnits(radius) > 0 : isPair(radius) && hitUnits(radius[0]) > 0 && hitUnits(radius[1]) > 0;
    if (!want) {
      return [`${at}: ${shape === "circle" ? "a circle" : "an ellipse"} needs \`radius\`: ${shape === "circle" ? "a number above 0, percent of the box's shorter side" : "[rx, ry] above 0, percent of the box's width and height"}, up to 200`];
    }
    return [];
  }
  return [`${at} has shape ${JSON.stringify(shape)}: poly, circle or ellipse`];
}

/** The faults of a node's whole `hit` (one piece or an array), the cap on pieces first. */
export function hitFaults(hit) {
  const pieces = Array.isArray(hit) ? hit : [hit];
  if (pieces.length < 1 || pieces.length > HIT_MAX_PIECES) {
    return [`${pieces.length} pieces: a node takes 1 to ${HIT_MAX_PIECES}. Merge pieces, or give the node a circle or an ellipse for a round part`];
  }
  return pieces.flatMap((p, i) => hitPieceFaults(p, i));
}

/** The words of a hit's blob: a count, then per piece a header and its data. */
export function hitWords(hit) {
  const pieces = Array.isArray(hit) ? hit : [hit];
  return 1 + pieces.reduce((a, p) => a + 1 + (p?.shape === "poly" ? 2 * (Array.isArray(p.points) ? Math.min(p.points.length, 64) : 0) : p?.shape === "circle" ? 3 : 4), 0);
}

/** The LVGL pool bytes a shaped node costs (CAP-1): panel/main/lumilang_budget.inc's hit_bytes(). */
export const hitBytes = (hit) => (hit === undefined ? 0 : HIT_BYTES_BASE + Math.floor((hitWords(hit) * 2 + 7) / 8) * 8);

/**
 * Whether the pixel (px, py) of a w x h box is in `hit`: the panel's own test, for a generator or a test to ask.
 * A pixel counts by its centre; edges are inside; a circle's radius is of the shorter side.
 */
export function hitContains(hit, w, h, px, py) {
  const u = [Math.floor(((2 * px + 1) * (HIT_ONE / 2)) / w), Math.floor(((2 * py + 1) * (HIT_ONE / 2)) / h)];
  for (const p of Array.isArray(hit) ? hit : [hit]) {
    if (p.shape === "poly") {
      const ring = p.points.map(([x, y]) => [hitUnits(x), hitUnits(y)]);
      const sign = Math.sign(ring.reduce((a, q, i) => a + q[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * q[1], 0));
      if (ring.every((q, i) => cross(q, ring[(i + 1) % ring.length], u) * sign >= 0)) return true;
    } else {
      const cx = hitUnits(p.at[0]), cy = hitUnits(p.at[1]);
      let rx, ry;
      if (p.shape === "circle") {
        const side = Math.min(w, h), r = hitUnits(p.radius);
        rx = Math.trunc((r * side + Math.trunc(w / 2)) / w);
        ry = Math.trunc((r * side + Math.trunc(h / 2)) / h);
      } else {
        [rx, ry] = [hitUnits(p.radius[0]), hitUnits(p.radius[1])];
      }
      const dx = BigInt(u[0] - cx), dy = BigInt(u[1] - cy), bx = BigInt(rx), by = BigInt(ry);
      if (rx > 0 && ry > 0 && (dx * by) ** 2n + (dy * bx) ** 2n <= (bx * by) ** 2n) return true;
    }
  }
  return false;
}
