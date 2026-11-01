/* Meadow ingredients: a painted spring meadow, flower clusters, a seated cat, big outlined digits and a night layer. Pure.
 *
 * Every size is millimetres on a ladder of size classes: the base is the compact panel, `regular` and `wide` scale it up and
 * `round` (which a 1.28" disc also shares with `compact`) sets its own, so a part keeps its proportions on any panel while a
 * full-bleed layer (the meadow, the veil) stretches. A stroke's width rides the same ladder, since a stroke is not a percentage.
 *
 *   ladder(props, roundScale)       {width: "11mm", ..., when: {regular, wide, round}} from base millimetres
 *   meadow(p)                       ground, glow, grass bands and blades, scattered small flowers: one shapes widget
 *   flowerCluster(p)                blossoms of five petals and leaves in a millimetre box; one blossom may sway
 *   seatedCat(p)                    one widget: tail, body, head with ears, eyes that blink, nose, blush and whiskers
 *   outlinedDigits(p)               HH:MM in rounded strokes, an `fg` outline under a coloured fill, read from g.time.*
 *   veil(p), nightSky(p)            the time-of-day layers, hidden by day
 *   share(doc)                      a style two or more nodes repeat becomes one class
 */
import { note } from "./notes.js";
import { rng } from "./num.js";

/** @typedef {Record<string, any>} Node */

/** How much bigger than the base (compact) a part is drawn on each larger class. */
export const SCALE = { regular: 1.6, wide: 2.4 };

/** A number to the two decimals a coordinate may carry. @param {number} v */
export const r2 = (v) => Math.round(v * 100) / 100;
/** @param {number} v */
export const mm = (v) => `${r2(v)}mm`;

/**
 * Millimetre layout keys on the class ladder.
 * @param {Record<string, number>} props base (compact) millimetres, e.g. {width: 11, height: 11}
 * @param {number|null} [round] scale on a round panel; null keeps the base there
 * @param {Record<string, any>} [roundExtra] further keys only a round panel takes (`hidden: true`)
 */
export function ladder(props, round = null, roundExtra = {}) {
  const scaled = (k) => Object.fromEntries(Object.entries(props).map(([n, v]) => [n, mm(v * k)]));
  const when = { regular: scaled(SCALE.regular), wide: scaled(SCALE.wide) };
  if (round !== null || Object.keys(roundExtra).length) when.round = { ...(round !== null ? scaled(round) : {}), ...roundExtra };
  return { ...scaled(1), when };
}

/** `n` points round an ellipse, in a 0-100 box. @param {number} cx @param {number} cy @param {number} rx @param {number} ry */
export function ellipse(cx, cy, rx, ry, n = 16, from = -90) {
  return Array.from({ length: n }, (_, i) => {
    const a = ((from + (i * 360) / n) * Math.PI) / 180;
    return [r2(cx + rx * Math.cos(a)), r2(cy + ry * Math.sin(a))];
  });
}

const without = (o, k) => Object.fromEntries(Object.entries(o).filter(([n]) => n !== k));
const poly = (points, fill, extra = {}) => ({ type: "polygon", width: "100%", height: "100%", points, style: { "fill-color": fill }, ...extra });
/** A disc: `size` is {width, height[, when]}, percent or the ladder's millimetres, kept in the style so equal discs share a class. */
const disc = (at, size, color, extra = {}) => ({ type: "box", at, style: { ...size, "background-color": color, "border-radius": "50mm", "border-width": 0, ...(extra.style || {}) }, ...without(extra, "style") });
const pct = (w, h = w) => ({ width: `${Math.round(w)}%`, height: `${Math.round(h)}%` }); // a size percent is whole
const line = (points, style, extra = {}) => ({ type: "line", width: "100%", height: "100%", points, style, ...extra });
const rep = (count, child, comment) => note({ type: "repeat", count, children: [child] }, comment);

// ------------------------------------------------------------------ meadow ---

/** The day palette of the meadow; a caller may give its own. */
export const MEADOW = {
  ground: "#b8d63c", glow: ["#c4dc4f", "#d0e363", "#dbe976", "#e5ee88"], bush: "#7fb43a", mid: "#a5cc3a", front: "#8cc03a", deep: "#73aa2e", blade: "#6a9f2a",
  dots: ["#ffffff", "#9ccaf2", "#fff6b0"],
};

/**
 * The ground as one widget filling its box, back to front: a lighter glow in the middle, bushes along the top, two grass bands
 * with a sawtooth top edge, blades, and small flowers scattered by `seed`. It stretches with the panel; nothing in it has a
 * shape a stretch spoils.
 * @param {{palette?: typeof MEADOW, seed?: number, dots?: number}} [p]
 */
export function meadow({ palette = MEADOW, seed = 1, dots = 18 } = {}) {
  const r = rng(seed);
  const teeth = (y0, h, n, amp) => {
    const top = Array.from({ length: n }, (_, i) => [r2((i * 100) / (n - 1)), r2(y0 + (i % 2 ? amp * (0.6 + 0.4 * r()) : 0) - h)]);
    return [[0, 100], ...top, [100, 100]];
  };
  // Inside `points`, `i` is the point's own index: the lean reads the blade's by its `as` name.
  const blades = note({ type: "repeat", count: 14, as: "b", children: [line([[50, 100], [{ expr: "50 + (wrap(b * 7, 5) - 2) * 6" }, 0]],
    { "stroke-color": palette.blade, ...ladder({ "stroke-width": 0.5 }, 0.6) },
    { at: { x: { expr: "wrap(i * 37 + 5, 100)" }, y: { expr: "84 + wrap(i * 13, 14)" } }, width: "3%", height: "7%" })] },
  "Grass blades along the front band, spread and leaning by their index.");
  const scatter = palette.dots.map((c, k) => rep(Math.ceil(dots / palette.dots.length), disc({ x: { expr: `wrap(i * ${29 + k * 12} + ${r2(r() * 90)}, 96) + 2` }, y: { expr: `wrap(i * ${17 + k * 5} + ${r2(r() * 40)}, ${60 - k * 8}) + ${36 + k * 4}` } },
    ladder({ width: 0.9, height: 0.9 }, 0.7), c), `Small ${["white", "blue", "yellow"][k] || "light"} flowers scattered over the grass.`));
  return note({
    type: "shapes", width: "100%", height: "100%",
    children: [
      // the glow in four opaque steps from the ground's colour to its own, each turned a little so their faces do not line up;
      // a translucent layer per step cost half again on the first draw and doubled a blink's repaint
      ...palette.glow.map((c, k) => poly(ellipse(50, 48, 49 - k * 4.5, 34 - k * 3.5, 16, -90 + k * 5.6), c)),
      poly([[0, 0], [100, 0], [100, 16], [86, 22], [70, 17], [52, 23], [34, 18], [18, 24], [0, 19]], palette.bush),
      poly(teeth(70, 0, 14, 4), palette.mid),
      poly(teeth(84, 0, 14, 5), palette.front),
      poly(teeth(94, 0, 13, 3), palette.deep),
      blades, ...scatter,
    ],
  }, "The meadow: glow, bushes, three grass bands, blades and scattered small flowers, back to front.", "scenery");
}

/**
 * Grass in front of what sits in the meadow: a sawtooth band along the bottom of a column, its height on the ladder, so a short
 * panel hides a cat's paws in it rather than squashing the cat.
 * @param {{h: number, round?: number|null, palette?: typeof MEADOW, teeth?: number}} p base millimetres
 */
export function foreground({ h, round = null, palette = MEADOW, teeth = 12 }) {
  const top = Array.from({ length: teeth }, (_, i) => [r2((i * 100) / (teeth - 1)), i % 2 ? 0 : 45]);
  const band = note({ type: "shapes", width: "100%", ...ladder({ height: h }, round),
    children: [poly([[0, 100], ...top, [100, 100]], palette.front), poly([[0, 100], [0, 70], [25, 52], [50, 72], [75, 50], [100, 68], [100, 100]], palette.deep)] },
  "Two grass bands with a sawtooth top, in front of the cats.", "scenery");
  return note({ type: "col", width: "100%", height: "100%", justify: "end", children: [band] }, "Holds the front grass on the bottom edge.", "layout");
}

// ----------------------------------------------------------------- flowers ---

/** One blossom's petals and heart in the cluster's 0-100 box. @param {number} x @param {number} y @param {number} size base mm */
function blossom(x, y, size, side, petal, heart, sway = null) {
  const off = (size * 0.62 * 100) / side; // petal centres from the heart, percent of the cluster's side
  const size1 = ladder({ width: size, height: size });
  const petals = [0, 1, 2, 3, 4].map((i) => {
    const a = ((i * 72 - 90) * Math.PI) / 180, px = r2(x + off * Math.cos(a)), py = r2(y + off * Math.sin(a));
    return disc(sway ? { x: { expr: `${px} + ${sway}` }, y: py } : [px, py], size1, petal);
  });
  return [...petals, disc(sway ? { x: { expr: `${x} + ${sway}` }, y } : [x, y], ladder({ width: size * 0.6, height: size * 0.6 }), heart)];
}

/**
 * A cluster of blossoms and leaves in a square millimetre box placed by `at` in its parent. `sway`, a binding name the group
 * steps from `g.uptime` every `swayMs`, moves the first blossom and its stem side to side; null keeps the cluster still.
 * A sway step repaints the ground under the blossom too: at 600 ms it cost more than three cats blinking.
 * @param {{at: number[], side: number, blossoms: Array<[number, number, number, string]>, leaf?: string, heart?: string,
 *   swayMs?: number|null, round?: Record<string, any>}} p blossoms: [x, y, size mm, petal colour]
 */
export function flowerCluster({ at, side, blossoms, leaf = "#5f9e3a", heart = "#ffe27a", swayMs = null, round = { hidden: true } }) {
  const leaves = blossoms.map(([x, y], k) => poly(ellipse(50, 50, 48, 44, 8), leaf, { at: [x + (k % 2 ? 9 : -9), y + 9], width: "24%", height: "11%", rotate: k % 2 ? 30 : -30 }));
  const kids = [...leaves];
  blossoms.forEach(([x, y, size, petal], k) => {
    const sw = swayMs && k === 0 ? "sw" : null;
    if (sw) kids.push(line([[x, 100], [{ expr: `${x} + sw` }, y]], { "stroke-color": leaf, ...ladder({ "stroke-width": 0.5 }) }));
    kids.push(...blossom(x, y, size, side, petal, heart, sw));
  });
  const node = { type: "shapes", at, ...ladder({ width: side, height: side }, null, round), children: kids };
  if (swayMs) node.binding = { sw: { expr: `(abs(wrap(floor(g.uptime / ${swayMs}), 4) - 2) - 1) * 3` } };
  return note(node, `A cluster of ${blossoms.length} blossoms on leaves${swayMs ? ", the first swaying a step at a time" : ""}.`, "scenery");
}

// -------------------------------------------------------------------- cats ---

/**
 * @typedef {object} CatLook
 * @property {string} fur the coat
 * @property {string} [shade] ears' backs, stripes, patches; defaults to the coat
 * @property {string|null} [light] muzzle, chest and paws; null for a solid coat
 * @property {"solid"|"tabby"|"patched"} [pattern]
 * @property {string} eye iris colour
 * @property {string} [ear] inside of the ear
 * @property {string} [nose]
 * @property {boolean} [blush]
 * @property {string} [whisker]
 * @property {string} [line] mouth and eye rims
 */

/** The cats in the painting the meadow scene follows. */
export const CATS = {
  black: { fur: "#2a2523", shade: "#1b1716", light: null, pattern: "solid", eye: "#f5c21b", ear: "#b9787a", nose: "#e98b9a", blush: false, whisker: "#f4efe9", line: "#120f0e" },
  orange: { fur: "#f8cf94", shade: "#ec9440", light: "#fff1da", pattern: "tabby", eye: "#8cc63e", ear: "#f6a9ae", nose: "#f28c9e", blush: true, whisker: "#ffffff", line: "#5a3a2a" },
  grey: { fur: "#fbf7f2", shade: "#7d7876", light: "#ffffff", pattern: "patched", eye: "#29b3b0", ear: "#f6a9ae", nose: "#f28c9e", blush: true, whisker: "#b9b3ae", line: "#3d3836" },
};

/**
 * Proportions by age, in units of the head's width (100): the widget is `w` by `h` units, the face is centred at `faceY`, and
 * the eyes (`eye` across) sit at `eyeY`. A kitten's head is about half its sitting height and as wide as its body, its eyes large
 * and set low; an adult's head is a third of its height on a longer body.
 */
export const AGES = {
  kitten: { w: 118, h: 200, faceY: 58, faceRy: 38, ear: 30, eye: 27, eyeY: 64, chestRy: 42, haunch: [50, 40], leg: 56 },
  adult: { w: 112, h: 270, faceY: 54, faceRy: 34, ear: 38, eye: 19, eyeY: 58, chestRy: 80, haunch: [46, 62], leg: 110 },
};

/**
 * A seated cat facing the viewer, one widget whose head is `size` base millimetres wide; `age` picks its proportions (AGES).
 * Body, haunches, legs and paws are round shapes under the head, which overlaps them with no neck. A panel too short for the
 * whole cat clips it at the bottom, where the front grass hides the cut. Blinking: the flag `bl` is set on one `blinkMs` step in
 * `blinkEvery`, at `blinkPhase`. Tail: curled round the `tail` side onto the ground; with `flickMs` its tip lifts for two steps
 * in twenty.
 * @param {{look: CatLook, size: number, age?: "kitten"|"adult", round?: number|null, tail?: "left"|"right",
 *   blinkMs?: number|null, blinkEvery?: number, blinkPhase?: number, flickMs?: number|null, hideOnRound?: boolean}} p
 */
export function seatedCat({ look, size, age = "kitten", round = null, tail = "right", blinkMs = null, blinkEvery = 40, blinkPhase = 0, flickMs = null, hideOnRound = false }) {
  const L = { shade: look.fur, light: null, pattern: "solid", ear: "#f6a9ae", nose: "#f28c9e", blush: false, whisker: "#ffffff", line: "#2a2020", ...look };
  const A = AGES[age];
  const W = A.w, H = A.h, cx = W / 2, mmPer = size / 100;
  // units to the group's percent; a disc is sized in millimetres so it stays round on the ladder
  const P = ([x, y]) => [r2((x / W) * 100), r2((y / H) * 100)];
  const U = (pts) => pts.map(P);
  const shape = (pts, c, extra) => poly(U(pts), c, extra);
  const blob = (x, y, rx, ry, c, n = 16) => shape(ellipse(0, 0, rx, ry, n).map(([ex, ey]) => [x + ex, y + ey]), c);
  const dot = (x, y, dw, dh, c, extra) => disc(P([x, y]), ladder({ width: dw * mmPer, height: dh * mmPer }, round), c, extra);
  const ink = (c, units) => ({ "stroke-color": c, ...ladder({ "stroke-width": units * mmPer }, round) });
  const seg = (pts, st, extra) => line(U(pts), st, extra);
  const m = (x) => W - x; // mirror
  const side = tail === "left" ? m : (x) => x;
  const blinking = blinkMs ? { hidden: { expr: "bl == 0" } } : {};
  const pattern = L.pattern;
  const kids = [];

  // body: chest under the chin, round haunches on the ground, the tail curled round one side to the front
  const hy = H - A.haunch[1], legTop = H - A.leg;
  kids.push(blob(cx, (80 + hy) / 2 + 10, 34, A.chestRy, L.fur), blob(cx, hy, A.haunch[0], A.haunch[1], L.fur));
  if (pattern === "patched") kids.push(shape([[side(cx + 30), hy - 30], [side(cx + 50), hy - 6], [side(cx + 46), hy + 22], [side(cx + 28), hy + 4]], L.shade));
  if (pattern === "tabby") {
    const st = ink(L.shade, 7);
    for (const dy of [-22, -4, 14]) kids.push(seg([[cx - 47, hy + dy], [cx - 36, hy + dy + 5]], st), seg([[cx + 47, hy + dy], [cx + 36, hy + dy + 5]], st));
  }
  const tip = flickMs ? { expr: `${r2(((H - 6) / H) * 100)} - fl * ${r2((22 / H) * 100)}` } : r2(((H - 6) / H) * 100);
  const tailPts = U([[side(cx + 40), hy - 18], [side(cx + 56), hy + 10], [side(cx + 50), H - 8], [side(cx + 34), H - 6]]);
  kids.push(line([...tailPts, [P([side(cx + 18), 0])[0], tip]], ink(pattern === "solid" ? L.fur : L.shade, 13)));
  if (L.light) kids.push(blob(cx, (legTop + 90) / 2 + 12, 20, (legTop - 90) / 2 + 6, L.light, 12));
  for (const x of [cx - 13, cx + 13]) {
    kids.push(disc(P([x, (legTop + H) / 2 - 6]), ladder({ width: 19 * mmPer, height: (H - legTop) * mmPer }, round), L.fur, { style: { "border-radius": "50mm" } }));
  }
  for (const x of [cx - 14, cx + 14]) kids.push(dot(x, H - 8, 22, 13, L.light || L.fur));
  kids.push(seg([[cx, legTop + 4], [cx, H - 3]], ink(pattern === "solid" ? L.shade : L.line, 2)));

  // head: wide-set round-tipped ears, a broad face with cheek fluff, then markings and the face's features
  const fy = A.faceY, ear = A.ear;
  const earL = [[cx - 49, fy - 2], [cx - 47, fy - 16 - ear], [cx - 43, fy - 21 - ear], [cx - 37, fy - 20 - ear], [cx - 10, fy - 30]];
  const inner = [[cx - 42, fy - 8], [cx - 42, fy - 13 - ear], [cx - 37, fy - 15 - ear], [cx - 18, fy - 27]];
  kids.push(shape(earL, pattern === "patched" ? L.shade : L.fur), shape(earL.map(([x, y]) => [m(x), y]), L.fur),
    shape(inner, L.ear), shape(inner.map(([x, y]) => [m(x), y]), L.ear));
  kids.push(shape([[cx - 44, fy + 10], [cx - 53, fy + 22], [cx - 42, fy + 24], [cx - 50, fy + 32], [cx - 36, fy + 30]], L.fur),
    shape([[m(cx - 44), fy + 10], [m(cx - 53), fy + 22], [m(cx - 42), fy + 24], [m(cx - 50), fy + 32], [m(cx - 36), fy + 30]], L.fur),
    blob(cx, fy, 47, A.faceRy, L.fur));
  if (pattern === "patched") {
    // a dark cap over the crown and round the eyes, the blaze and muzzle left white
    const cap = [[cx - 46, fy + 4], [cx - 42, fy - 18], [cx - 26, fy - 32], [cx - 8, fy - 37], [cx - 4, fy - 20], [cx - 9, fy - 2], [cx - 22, fy + 12], [cx - 40, fy + 14]];
    kids.push(shape(cap, L.shade), shape(cap.map(([x, y]) => [m(x), y]), L.shade));
  }
  if (L.light) kids.push(blob(cx, A.eyeY + 18, 19, 11, L.light, 12));
  if (pattern !== "solid") {
    const st = ink(pattern === "patched" ? L.line : L.shade, pattern === "patched" ? 4 : 6);
    for (const dx of [-9, 0, 9]) kids.push(seg([[cx + dx, fy - 34], [cx + dx * 0.8, fy - 24]], st));
    if (pattern === "tabby") kids.push(seg([[cx - 45, fy + 6], [cx - 37, fy + 7]], st), seg([[cx + 45, fy + 6], [cx + 37, fy + 7]], st));
  }
  const e = A.eye, ey = A.eyeY, ex = 23;
  if (L.blush) for (const x of [cx - 36, cx + 36]) kids.push(dot(x, ey + e / 2 + 6, 15, 8, "#f59aae", { style: { "background-opacity": 60 } }));
  for (const x of [cx - ex, cx + ex]) {
    kids.push(dot(x, ey, e + 3, e + 3, L.line), dot(x, ey, e, e, L.eye), dot(x, ey + 1, e * 0.62, e * 0.7, "#141010"),
      dot(x - e * 0.2, ey - e * 0.2, e * 0.32, e * 0.32, "#ffffff"), dot(x + e * 0.18, ey + e * 0.18, e * 0.14, e * 0.14, "#ffffff"));
  }
  if (blinkMs) for (const x of [cx - ex, cx + ex]) kids.push(dot(x, ey, e + 5, e + 5, L.fur, blinking), seg([[x - e / 2, ey], [x, ey + 4], [x + e / 2, ey]], ink(L.line, 2.5), blinking));
  const ny = ey + e / 2 + 4;
  kids.push(shape([[cx - 3.5, ny], [cx + 3.5, ny], [cx, ny + 3.5]], L.nose), seg([[cx - 6, ny + 6], [cx - 3, ny + 8], [cx, ny + 5.5], [cx + 3, ny + 8], [cx + 6, ny + 6]], ink(L.line, 1.6)));
  // whiskers written out: an expression inside a widget that reads g.uptime is read again every frame
  for (const i of [0, 1, 2]) {
    const wy = ny + 2 + i * 4, d = (i - 1) * 3;
    kids.push(seg([[cx - 56, wy + d], [cx - 28, wy - d / 2]], ink(L.whisker, 1)), seg([[cx + 28, wy - d / 2], [cx + 56, wy + d]], ink(L.whisker, 1)));
  }

  const node = { type: "shapes", ...ladder({ width: W * mmPer, height: H * mmPer }, round, hideOnRound ? { hidden: true } : {}), children: kids };
  const binding = {};
  // a flag, so the group's children are read again only when it flips, not on every step
  if (blinkMs) binding.bl = { expr: `wrap(floor(g.uptime / ${blinkMs}) + ${blinkPhase}, ${blinkEvery}) == 0` };
  if (flickMs) binding.fl = { expr: `wrap(floor(g.uptime / ${flickMs}), 20) < 2` };
  if (blinkMs || flickMs) node.binding = binding;
  return note(node, `A seated ${age}: tail${flickMs ? " that flicks" : ""}, round body and paws, head${pattern !== "solid" ? ", markings" : ""}, eyes${blinkMs ? " that blink" : ""}, nose, mouth, whiskers.`, "scenery");
}

// ------------------------------------------------------------------ digits ---

// Each glyph as strokes through a 0-1 box, y down; rounded caps and the stroke weight make the face.
const GLYPHS = {
  0: [[[0.5, 0], [0.84, 0.07], [1, 0.3], [1, 0.7], [0.84, 0.93], [0.5, 1], [0.16, 0.93], [0, 0.7], [0, 0.3], [0.16, 0.07], [0.5, 0]]],
  1: [[[0.18, 0.2], [0.6, 0], [0.6, 1]]],
  2: [[[0.02, 0.22], [0.2, 0.04], [0.5, 0], [0.8, 0.04], [1, 0.25], [0.9, 0.46], [0, 1], [1, 1]]],
  3: [[[0.04, 0.1], [0.36, 0], [0.74, 0.02], [0.95, 0.18], [0.92, 0.36], [0.65, 0.48], [0.38, 0.48], [0.65, 0.48], [0.96, 0.6], [1, 0.8], [0.85, 0.95], [0.5, 1], [0.16, 0.97], [0, 0.86]]],
  4: [[[0.74, 1], [0.74, 0], [0, 0.68], [1, 0.68]]],
  5: [[[0.94, 0], [0.12, 0], [0.06, 0.46], [0.4, 0.38], [0.76, 0.42], [1, 0.63], [0.92, 0.88], [0.6, 1], [0.25, 0.98], [0, 0.86]]],
  6: [[[0.88, 0.06], [0.55, 0], [0.2, 0.1], [0.02, 0.4], [0.02, 0.7], [0.15, 0.92], [0.5, 1], [0.85, 0.92], [1, 0.7], [0.88, 0.48], [0.55, 0.4], [0.2, 0.46], [0.02, 0.62]]],
  7: [[[0, 0], [1, 0], [0.64, 0.45], [0.42, 1]]],
  8: [[[0.5, 0.46], [0.15, 0.38], [0.08, 0.2], [0.25, 0.03], [0.5, 0], [0.75, 0.03], [0.92, 0.2], [0.85, 0.38], [0.5, 0.46]],
    [[0.5, 0.46], [0.1, 0.57], [0, 0.77], [0.15, 0.95], [0.5, 1], [0.85, 0.95], [1, 0.77], [0.9, 0.57], [0.5, 0.46]]],
};
GLYPHS[9] = GLYPHS[6].map((s) => s.map(([x, y]) => [r2(1 - x), r2(1 - y)]));

/**
 * The time as HH:MM in rounded strokes: every glyph a position can show is drawn twice, a wide outline stroke under a narrower
 * fill stroke, and hidden unless the time names it, so a minute's change repaints only the glyphs that differ. All outlines
 * are drawn before any fill, so a glyph's own crossings show no seam. Hidden while the panel's clock is not set. The outline is
 * the theme's `fg`: near-white on a dark theme, ink on a light one and on e-paper, where a pale fill alone would vanish.
 * @param {{w: number, h: number, round?: number, fill?: string, outline?: string, weight?: number, edge?: number}} p
 *   w, h base millimetres; weight the fill stroke as a share of h; edge the outline beyond it each side, a share of h
 */
export function outlinedDigits({ w, h, round = 0.5, fill = "#f07070", outline = "fg", weight = 0.2, edge = 0.075 }) {
  const cw = 21; // a cell's width, percent of the group
  const sw = h * weight, so = sw + 2 * h * edge;
  const inset = (so / 2 / h) * 100; // the outline's reach, percent of the height
  const insetX = (so / 2 / ((w * cw) / 100)) * 100;
  const pts = (stroke1) => stroke1.map(([x, y]) => [r2(insetX + x * (100 - 2 * insetX)), r2(inset + y * (100 - 2 * inset))]);
  // one repeat per glyph stroke over the four positions: the points are written once, not once per position
  const glyphs = Object.keys(GLYPHS).map(Number);
  const layer = (style) => glyphs.flatMap((v) => GLYPHS[v].map((s) => note({
    type: "repeat", count: 4, children: [{
      type: "line", at: [{ expr: "12 + i * 21 + (i > 1) * 13" }, 50], width: `${cw}%`, height: "100%", points: pts(s), style,
      hidden: { expr: `(i == 0 ? d0 : (i == 1 ? d1 : (i == 2 ? d2 : d3))) != ${v}` },
    }],
  }, `The glyph ${v} at each of the four positions, shown where the time names it.`)));
  const outer = { "stroke-color": outline, ...ladder({ "stroke-width": so }, round) };
  const inner = { "stroke-color": fill, ...ladder({ "stroke-width": sw }, round) };
  const dot = (y, size, color) => disc([50, y], ladder({ width: size, height: size }, round), color);
  const colon = [dot(32, so, outline), dot(72, so, outline), dot(32, sw, fill), dot(72, sw, fill)];
  return note({
    type: "shapes", ...ladder({ width: w, height: h }, round),
    hidden: { expr: "g.time.valid == 0" },
    binding: { d0: { expr: "floor(g.time.hour / 10)" }, d1: { expr: "wrap(g.time.hour, 10)" }, d2: { expr: "floor(g.time.minute / 10)" }, d3: { expr: "wrap(g.time.minute, 10)" } },
    children: [...layer(outer), colon[0], colon[1], ...layer(inner), colon[2], colon[3]],
  }, "HH:MM from the panel's clock: each glyph a position can show, outline strokes first, then fills; one per position shows.", "reading");
}

// ------------------------------------------------------------- time of day ---

/** The hours a veil darkens, `from` evening to `to` morning, as an expression over g.time.hour. */
export const hours = (from, to) => `wrap(g.time.hour - ${from}, 24) < ${(to - from + 24) % 24}`;

/**
 * A full-bleed veil over the scenery, dusk-coloured in the evening and morning and night-coloured at night, hidden by day.
 * @param {{dusk: [number, number], night: [number, number], classes: [string, string]}} p hour ranges [from, to); class names
 */
export function veil({ dusk, night, classes }) {
  return note({ type: "box", width: "100%", height: "100%", class: { expr: hours(...night), then: classes[1], else: classes[0] }, hidden: { expr: `${hours(...dusk)} == 0` } },
    "A veil over the scenery: warm at dusk, deep blue at night, hidden by day.", "scenery");
}

/**
 * The night: a sky band with stars and a crescent moon along the top, and fireflies over the grass that light and fade a step at
 * a time. One widget, hidden outside `night`; its one `g.uptime` reader is the binding `ff`.
 * @param {{night: [number, number], sky?: string, moon?: string, star?: string, fly?: string, flyMs?: number|null, seed?: number}} p
 */
export function nightSky({ night, sky = "#1a2552", moon = "#fff3c4", star = "#fffbe6", fly = "#eaff7a", flyMs = 600, seed = 2 }) {
  const r = rng(seed);
  const band = poly([[0, 0], [100, 0], [100, 13], [84, 18], [68, 14], [50, 19], [32, 14], [16, 18], [0, 13]], sky);
  // positions written out: an expression inside a widget that reads g.uptime is read again every step
  const stars = Array.from({ length: 9 }, (_, i) => disc([r2(((i * 23 + r() * 20) % 96) + 2), r2(((i * 7 + r() * 5) % 11) + 1)], ladder({ width: 0.5, height: 0.5 }, 0.7), star));
  const moonAt = [84, 7];
  const moonParts = [disc(moonAt, ladder({ width: 3, height: 3 }, 0.6), moon), disc([moonAt[0] + 1.6, moonAt[1] - 1.4], ladder({ width: 2.6, height: 2.6 }, 0.6), sky)];
  const flies = Array.from({ length: 5 }, (_, i) => {
    const at = [((i * 41 + 9) % 90) + 5, ((i * 29 + 7) % 22) + 27]; // above the cats, below the time
    const lit = flyMs ? { hidden: { expr: `wrap(ff + ${i * 2}, 5) > 2` } } : {};
    return [disc(at, ladder({ width: 2.2, height: 2.2 }, 0.6), fly, { ...lit, style: { "background-opacity": 35 } }), disc(at, ladder({ width: 0.8, height: 0.8 }, 0.6), fly, lit)];
  }).flat();
  const node = { type: "shapes", width: "100%", height: "100%", hidden: { expr: `${hours(...night)} == 0` }, children: [band, ...stars, ...moonParts, ...flies] };
  if (flyMs) node.binding = { ff: { expr: `floor(g.uptime / ${flyMs})` } };
  return note(node, `Night: a sky band with stars and a crescent moon, fireflies over the grass${flyMs ? " lighting a step at a time" : ""}.`, "scenery");
}

// ------------------------------------------------------------------ classes ---

/**
 * Turns a `style` two or more nodes repeat into one class, named `prefix` and a number in first-use order. Edits and returns `doc`.
 * @param {{classes?: Record<string, any>, root: any}} doc
 * @param {string} [prefix]
 */
export function share(doc, prefix = "m") {
  const seen = new Map();
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v === null || typeof v !== "object") return;
    if (typeof v.type === "string" && v.style && !v.class) {
      const k = JSON.stringify(v.style);
      seen.set(k, [...(seen.get(k) || []), v]);
    }
    for (const [k, x] of Object.entries(v)) if (k !== "style" && k !== "when" && !k.startsWith("_")) walk(x);
  };
  walk(doc.root);
  const classes = { ...(doc.classes || {}) };
  let n = 0;
  for (const [k, nodes] of seen) {
    if (nodes.length < 2) continue;
    let name = `${prefix}${n++}`;
    while (name in classes) name = `${prefix}${n++}`; // never over a class the document already has
    classes[name] = JSON.parse(k);
    for (const node of nodes) {
      delete node.style;
      node.class = name;
    }
  }
  doc.classes = classes;
  return doc;
}
