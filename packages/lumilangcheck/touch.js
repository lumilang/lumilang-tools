/* TOUCH.md rules 1 and 3 on what a document states without drawing it: a tap target whose own length is under
 * the floor, one under the clear square whose square a neighbour reaches into, and tap targets a stated gap puts too close. Percent, `fill`, hugging text and scrolling are laid out
 * by the renderer and left to it (its checks use touch.json's numbers too). @req UI-2 */
import { classConditions, walkDoc } from "./lumilangwalk.js";
import { touchData } from "#data";

export const TOUCH = touchData;

const UNKNOWN = { value: undefined };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const MILLIMETRES = /^([0-9]+(?:\.[0-9]+)?)mm$/;

/** Millimetres as device pixels, rounded up with the floor's tolerance. */
const pixelsOf = (millimetres, dpi) => Math.ceil((millimetres * dpi) / 25.4 - TOUCH.round_slack_px);
/* Rounded down to a tenth, so a length under the floor never reads as the floor. */
const millimetresOf = (pixels, dpi) => Math.floor(((pixels * 25.4) / dpi) * 10) / 10;

/** A length in millimetres: `Nmm` always, a bare number (device pixels) where the dpi is known or the number is 0; else null. */
function lengthMillimetres(value, dpi) {
  if (value === 0) return 0;
  if (typeof value === "string") return MILLIMETRES.test(value) ? Number(MILLIMETRES.exec(value)[1]) : null;
  return Number.isFinite(value) && dpi ? millimetresOf(value, dpi) : null;
}

/** Whether a stated length is under `floor` millimetres: in whole pixels where the dpi is known, as the panel rounds. */
function isUnder(value, floor, dpi) {
  if (!dpi) return lengthMillimetres(value, null) < floor;
  const pixels = typeof value === "string" ? pixelsOf(Number(MILLIMETRES.exec(value)[1]), dpi) : value;
  return pixels < pixelsOf(floor, dpi);
}

/* The key's one stated value and where it was written: the node itself, else the one plain class naming it; null where
 * it is stated nowhere. A size-class patch, a conditional class, or two classes with different values make it unknown (`undefined`). */
function stated(node, key, classes) {
  const patched = (body) => Object.values(isObj(body.when) ? body.when : {}).some((patch) => isObj(patch) && key in patch);
  if (patched(node)) return UNKNOWN;
  const own = key in node ? { value: node[key], from: null } : null;
  if (node.class === undefined) return own;
  const plain = [], conditional = [];
  const flat = (ref, into) => (typeof ref === "string" ? into.push(ref) : Array.isArray(ref) && ref.forEach((item) => flat(item, into)));
  flat(node.class, plain);
  for (const [condition] of classConditions(node.class)) flat([condition.then, condition.else], conditional);
  const bodies = [...plain, ...conditional].filter((name) => isObj(classes[name]));
  if (bodies.some((name) => patched(classes[name]) || (conditional.includes(name) && key in classes[name]))) return UNKNOWN;
  const setting = bodies.filter((name) => key in classes[name]);
  if (own || !setting.length) return own;
  const values = new Set(setting.map((name) => JSON.stringify(classes[name][key])));
  return values.size > 1 ? UNKNOWN : { value: classes[setting[0]][key], from: setting[0] };
}

const PRESSES = ["tap", "hold", "repeat", "change"];
const isTarget = (node) => isObj(node) && ((isObj(node.on) && PRESSES.some((press) => press in node.on)) || isObj(node.drag));
/* A target the document has not excused (a `note`, TOUCH.md 17) and nothing may take away: a bound `hidden` or `disabled` might. */
const counted = (node) => isTarget(node) && (node.hidden ?? false) === false && (node.disabled ?? false) === false && !("note" in node);
/* A track the finger drags: the panel grows its grab area to the floor (TOUCH.md 1), so its drawn length is no finding. */
const TRACKS = new Set(["slider", "arc"]);
const name = (node, fallback) => (typeof node.id === "string" ? `'${node.id}'` : fallback);

/* Where a finding sits: the node's own key, or the class that holds it. */
function placed(path, key, found) {
  if (!found.from) return { path, property: [key] };
  return found.from.endsWith("/style") ? { path: found.from.slice(0, -"/style".length), property: ["style", key] } : { style: found.from };
}

function sizeFaults(path, node, classes, dpi, out) {
  if (!counted(node) || isObj(node.drag) || TRACKS.has(node.type) || "hit" in node) return;
  const floor = TOUCH.min_target_mm;
  const under = [];
  for (const key of ["width", "height"]) {
    const found = stated(node, key, classes);
    const minimum = stated(node, `min-${key}`, classes);
    if (!found) continue;
    const own = lengthMillimetres(found.value, dpi);
    const lower = minimum ? lengthMillimetres(minimum.value, dpi) : 0;
    if (own === null || lower === null || !isUnder(found.value, floor, dpi) || lower >= floor) continue;
    under.push({ key, found, millimetres: Math.max(own, lower) });
  }
  if (!under.length) return;
  const sides = under.map(({ key, millimetres }) => `${millimetres} mm ${key === "width" ? "wide" : "high"}`).join(" and ");
  out.push({ rule: "touch-size", ...placed(path, under[0].key, under[0].found), data: { code: "touch-size", id: node.id ?? null, sides: under.map(({ key, millimetres }) => ({ side: key, millimetres })), required_millimetres: floor },
    what: `${name(node, `this ${node.type}`)} is ${sides}`, why: `a finger misses a target under ${floor} mm`,
    fix: `Write ${under.map(({ key }) => key).join(" and ")} as "${floor}mm" or more`, ref: "TOUCH.md 1" });
}

/* Millimetres to two decimals, rounded up, so a shortfall never reads as none. */
const hundredthsUp = (millimetres) => Math.ceil(millimetres * 100 - 1e-9) / 100;

/** A target between the floor and the clear square, from its stated length along `key`: that length (px where the dpi is known, else mm) or null. */
function squareLength(node, key, classes, dpi) {
  if (!counted(node) || isObj(node.drag) || TRACKS.has(node.type) || "hit" in node) return null;
  const found = stated(node, key, classes), minimum = stated(node, `min-${key}`, classes);
  if (!found || found === UNKNOWN || minimum === UNKNOWN) return null;
  const own = extent(found.value, dpi), lower = minimum ? extent(minimum.value, dpi) : 0;
  if (own === null || lower === null || own === 0) return null;
  const length = Math.max(own, lower), unit = (millimetres) => (dpi ? pixelsOf(millimetres, dpi) : millimetres);
  return length >= unit(TOUCH.min_target_mm) && length < unit(TOUCH.clear_square_mm) ? length : null;
}

/* A remainder of the arithmetic, not a reach into the square. */
const REMAINDER = 1e-6;
/* A stated `zone` or `hit` makes the hit area something else than the drawn box: the renderer's check measures it. */
const boxIsHitArea = (node, classes) => !["zone", "hit"].some((key) => stated(node, key, classes)) && !(isObj(node.drag) && "zone" in node.drag);

/** The finding for `small` (its length along the first of `axes`) whose clear square `other` reaches into by `short` (px with a dpi, else mm); `more` others in its row or col do the same. */
function spacingFault(at, small, length, other, short, dpi, axes, more = 0) {
  const square = TOUCH.clear_square_mm, mm = (value) => (dpi ? millimetresOf(value, dpi) : value);
  const by = dpi ? `${hundredthsUp((short * 25.4) / dpi)} mm (${short} px)` : `${hundredthsUp(short)} mm`;
  const words = axes.map((axis) => (axis === "width" ? "wide" : "high")), side = words[0], sides = words.join(" and ");
  return { rule: "touch-spacing", ...at, data: { code: "touch-spacing", id: small.id ?? null, neighbour: other.id ?? null, millimetres: mm(length), short_millimetres: hundredthsUp(dpi ? (short * 25.4) / dpi : short), ...(dpi ? { short_px: short } : {}), required_millimetres: square, more },
    what: `${name(other, "a neighbour")} reaches ${by} into the ${square} mm square around ${name(small, "a target")} (${mm(length)} mm ${side})${more ? `, the worst of ${more + 1} here` : ""}`,
    why: `a target under ${square} mm keeps that square clear`,
    fix: `Move ${name(other, "the neighbour")} ${by} further away, or make ${name(small, "the target")} ${square} mm ${sides}`, ref: "TOUCH.md 1" };
}

/* Whether `other` stands across the line inside `small`'s square, or may: centred on the line it does; at its start or end
 * both lengths across decide, and one stated alone leaves it to the renderer. */
function facesAcross(small, other, align, key, square, classes, dpi) {
  if (align === UNKNOWN) return false;
  if (!align || align.value === "center") return true;
  const found = [small, other].map((node) => stated(node, key, classes));
  if (!found[0] && !found[1]) return true;
  if (found.some((entry) => !entry || entry === UNKNOWN)) return false;
  const [own, theirs] = found.map((entry) => extent(entry.value, dpi));
  return own !== null && theirs !== null && theirs > (own - square) / 2 + REMAINDER;
}

/* A target under the clear square along a row or a col: the stated gap and facing margins must hold half its shortfall on each side. */
function spacingFaults(path, node, classes, dpi, out) {
  const kids = Array.isArray(node.children) ? node.children : [];
  if ((node.type !== "row" && node.type !== "col") || kids.length < 2) return;
  const found = stated(node, "gap", classes);
  const spread = ["justify", "columns", "wrap"].map((key) => stated(node, key, classes));
  if (!found || found === UNKNOWN || spread.some((entry) => entry && !KEEPS_GAP.has(entry.value))) return;
  const gap = extent(found.value, dpi);
  if (gap === null) return;
  const axis = node.type === "row" ? "width" : "height", [after, before] = FACING[node.type];
  const square = dpi ? pixelsOf(TOUCH.clear_square_mm, dpi) : TOUCH.clear_square_mm, align = stated(node, "align", classes);
  const reached = [];
  for (let index = 1; index < kids.length; index++) {
    const pair = [kids[index - 1], kids[index]];
    if (!pair.every((kid) => counted(kid) && !("at" in kid) && boxIsHitArea(kid, classes))) continue;
    const room = [marginBeside(pair[0], after, classes, dpi), marginBeside(pair[1], before, classes, dpi)];
    if (room.includes(null)) continue;
    const apart = gap + room[0] + room[1];
    for (const [small, other] of [pair, [pair[1], pair[0]]]) {
      const length = squareLength(small, axis, classes, dpi);
      if (length === null || !facesAcross(small, other, align, axis === "width" ? "height" : "width", square, classes, dpi)) continue;
      const short = (square - length) / 2 - apart;   // half the shortfall falls on each side of the target
      if (short > REMAINDER) reached.push({ small, length, other, short });
    }
  }
  if (!reached.length) return;
  const { small, length, other, short } = reached.reduce((worst, entry) => (entry.short > worst.short ? entry : worst));   // one finding a line, so a dense one hides no other
  out.push(spacingFault({ path: `${path}/${kids.indexOf(small)}`, property: [axis] }, small, length, other, dpi ? Math.ceil(short) : short, dpi, [axis], reached.length - 1));
}

/* The gap between two siblings is the stated `gap` unless free space is spread (`space-between`) or wrapped (`columns`, `wrap`). */
const KEEPS_GAP = new Set(["start", "center", "end"]);
/* The margins that face the next sibling and the previous one, along a row or a col. */
const FACING = { row: ["margin-right", "margin-left"], col: ["margin-bottom", "margin-top"] };

/** A length in whole pixels where the dpi is known, else millimetres; 0 unstated, null where it cannot be known here. */
function extent(value, dpi) {
  if (value === undefined || value === 0) return 0;
  if (typeof value === "string" && MILLIMETRES.test(value)) return dpi ? pixelsOf(Number(MILLIMETRES.exec(value)[1]), dpi) : Number(MILLIMETRES.exec(value)[1]);
  return Number.isInteger(value) && dpi ? value : null;
}

/** What `side`'s margin adds beside a node, its own side beating `margin`, in extent()'s unit; null where unknown. */
function marginBeside(node, side, classes, dpi) {
  const found = stated(node, side, classes) ?? stated(node, "margin", classes);
  if (!found) return 0;
  return found === UNKNOWN ? null : extent(found.value, dpi);
}

function gapFaults(path, node, classes, dpi, out) {
  const kids = Array.isArray(node.children) ? node.children : [];
  if ((node.type !== "row" && node.type !== "col") || kids.length < 2) return;
  const found = stated(node, "gap", classes);
  const spread = ["justify", "columns", "wrap"].map((key) => stated(node, key, classes));
  if (!found || spread.some((entry) => entry && !KEEPS_GAP.has(entry.value))) return;
  const millimetres = lengthMillimetres(found.value, dpi);
  if (millimetres === null || !isUnder(found.value, TOUCH.min_gap_mm, dpi)) return;
  const [after, before] = FACING[node.type], floor = dpi ? pixelsOf(TOUCH.min_gap_mm, dpi) : TOUCH.min_gap_mm;
  const gap = extent(found.value, dpi) ?? 0;
  const close = [];
  let nearest = Infinity;
  for (let index = 1; index < kids.length; index++) {
    const pair = [kids[index - 1], kids[index]];
    if (!pair.every((kid) => counted(kid) && !("at" in kid))) continue;
    // A margin between the two widens the gap a finger sees; one this check cannot size is left to the renderer's check.
    const room = [marginBeside(pair[0], after, classes, dpi), marginBeside(pair[1], before, classes, dpi)];
    if (room.includes(null) || gap + room[0] + room[1] >= floor) continue;
    close.push(pair);
    nearest = Math.min(nearest, gap + room[0] + room[1]);
  }
  if (!close.length) return;
  const apartMillimetres = nearest === gap ? millimetres : dpi ? millimetresOf(nearest, dpi) : nearest;
  const apart = apartMillimetres === 0 ? "touching" : `${apartMillimetres} mm apart`;
  const what = close.length === 1 ? `${name(close[0][0], "a target")} and ${name(close[0][1], "the next")} are ${apart}`
    : `${close.length} pairs of targets in ${name(node, `this ${node.type}`)} are ${apart}`;
  out.push({ rule: "touch-gap", ...placed(path, "gap", found), data: { code: "touch-gap", pairs: close.length, millimetres: apartMillimetres, required_millimetres: TOUCH.min_gap_mm },
    what, why: `under ${TOUCH.min_gap_mm} mm a finger presses the wrong one`, fix: `Write gap as "${TOUCH.min_gap_mm}mm" or more`, ref: "TOUCH.md 3" });
}

const literalPixels = (node, key, classes) => {
  const found = stated(node, key, classes);
  return Number.isFinite(found?.value) ? found.value : null;
};

/* Hotspots placed with `at` in a box whose size is stated in pixels: each is a literal rectangle, `at` its centre in percent. */
function hotspotFaults(path, node, classes, dpi, out) {
  const padding = stated(node, "padding", classes);
  if (node.type !== "box" || !dpi || !Array.isArray(node.children) || (padding && padding.value !== 0)) return;
  const box = ["width", "height"].map((key) => literalPixels(node, key, classes));
  if (box.includes(null)) return;
  const spots = [];
  for (const kid of node.children.filter((child) => counted(child) && !["hit", "rotate", "min-width", "min-height"].some((key) => key in child) && Array.isArray(child.at) && child.at.length === 2 && child.at.every(Number.isFinite))) {
    const [width, height] = ["width", "height"].map((key) => literalPixels(kid, key, classes));
    if (width !== null && height !== null) spots.push({ kid, left: (kid.at[0] / 100) * box[0] - width / 2, top: (kid.at[1] / 100) * box[1] - height / 2, width, height });
  }
  const need = pixelsOf(TOUCH.min_gap_mm, dpi), square = pixelsOf(TOUCH.clear_square_mm, dpi), floor = pixelsOf(TOUCH.min_target_mm, dpi);
  const contains = (a, b) => a.left <= b.left && a.top <= b.top && a.left + a.width >= b.left + b.width && a.top + a.height >= b.top + b.height;
  for (const [index, first] of spots.entries()) {
    for (const second of spots.slice(index + 1)) {
      if (contains(first, second) || contains(second, first)) continue;
      for (const [small, other] of [[first, second], [second, first]]) {
        const length = Math.min(small.width, small.height);
        if (length < floor || length >= square || !boxIsHitArea(small.kid, classes) || !boxIsHitArea(other.kid, classes)) continue;
        const left = small.left + small.width / 2 - square / 2, top = small.top + small.height / 2 - square / 2;
        const across = Math.min(left + square, other.left + other.width) - Math.max(left, other.left);
        const down = Math.min(top + square, other.top + other.height) - Math.max(top, other.top);
        const axes = (small.width <= small.height ? ["width", "height"] : ["height", "width"]).filter((key) => small[key] < square);
        if (across > REMAINDER && down > REMAINDER) out.push(spacingFault({ path, property: ["children"] }, small.kid, length, other.kid, Math.ceil(Math.min(across, down) - REMAINDER), dpi, axes));
      }
      const across = Math.max(0, first.left - (second.left + second.width), second.left - (first.left + first.width));
      const down = Math.max(0, first.top - (second.top + second.height), second.top - (first.top + first.height));
      const distance = across > 0 && down > 0 ? Math.hypot(across, down) : Math.max(across, down);
      if (distance >= need) continue;
      const millimetres = millimetresOf(distance, dpi);
      out.push({ rule: "touch-gap", path, property: ["children"], data: { code: "touch-gap", pairs: 1, millimetres, required_millimetres: TOUCH.min_gap_mm },
        what: `${name(first.kid, "a hotspot")} and ${name(second.kid, "a hotspot")} are ${millimetres === 0 ? "touching or overlapping" : `${millimetres} mm apart`}`,
        why: `under ${TOUCH.min_gap_mm} mm a finger presses the wrong one`, fix: `Move their \`at\` ${TOUCH.min_gap_mm} mm apart`, ref: "TOUCH.md 3" });
    }
  }
}

/** The touch findings a document's own numbers prove, as plain records for lumilangcheck to word. `dpi` null: only `Nmm` lengths count. */
export function touchFaults(doc, dpi) {
  const classes = isObj(doc.classes) ? doc.classes : {};
  const out = [];
  for (const [path, node, scope] of walkDoc(doc)) {
    if (scope.inShapes) continue;
    sizeFaults(path, node, classes, dpi, out);
    gapFaults(path, node, classes, dpi, out);
    spacingFaults(path, node, classes, dpi, out);
    hotspotFaults(path, node, classes, dpi, out);
  }
  return out;
}
