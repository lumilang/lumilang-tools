/* POC: a Node.js port of lumilangcheck.py's checks (a remark of the owner that is not kept). Not wired into CI or the docs
 * site - a standalone module to evaluate, but a genuinely standalone one:
 * every import below resolves from lumilang/ alone (its own package.json,
 * its own node_modules - `npm ci --prefix lumilang`), no docs/ dependency at
 * runtime (a remark of the owner that is not kept). `node lumilangcheck.js <doc>`
 * from a bare checkout is the real test of that, not just the import
 * graph - see the file's own `main()`/CLI entry point at the bottom.
 *
 * check_schema is now ported: schemacheck.js is the same incremental,
 * resolveAllOf-based walker WEB-8's own freeze fix proved fast
 * (951ms -> 127ms on heatpump.lumi.json, measured, not assumed) - embedded
 * here, not borrowed from the docs editor's separate instance of it, which
 * is what made leaving it out defensible in the first place. It is not a
 * second schema validator: it is the one already fixed, used a second time.
 *
 * Also ported: checkMotionModel()/checkRouteModel(), motion.py's and
 * route.py's own `check()` - motion.json's/route.json's data invariants,
 * not a document check (lumilangcheck.py's own main() does not call them
 * either; see test_model_checks.mjs, not check()/this file's own CLI).
 *
 * Every error message string below is copied verbatim from lumilangcheck.py -
 * those are load-bearing, user-facing text, not narration, and are not
 * "prose" in the sense this port was asked to drop.
 */
// readFileSync, not an import assertion: no single assertion keyword is
// valid on both node 18.19 (CI's pool, `assert` only) and node 24 (`with`
// only) - see schemacheck.js's own header. lumilang.schema.json goes through
// the same route, then init() - schemacheck.js takes it as a parameter for
// exactly that reason.
import { readFileSync } from "node:fs";
import { exprNodeCount, ExprError, EXPR_MAX_NODES } from "./lumiexpr.js";
import { init, schemaErrors } from "./schemacheck.js";

const motionData = JSON.parse(readFileSync(new URL("./motion.json", import.meta.url)));
const routeData = JSON.parse(readFileSync(new URL("./route.json", import.meta.url)));
const lumilangSchema = JSON.parse(readFileSync(new URL("./lumilang.schema.json", import.meta.url)));
init(lumilangSchema);

// lumilang_internal.h/panel/main/luminode.h - restated, cannot be read from here.
export const LUMINODE_MAX_DEPTH = 32;
export const MAX_ROUTES = routeData.max_routes;

// --- motion (lumilang/motion.py) --------------------------------------------

const CAP_MS = motionData.transition_cap_ms;
function animates(display) { return !!motionData.classes[display].animate; }
function ambientKinds(display) {
  return animates(display) ? Object.keys(motionData.ambient).filter((k) => k !== "_") : [];
}

// motion.py's own CURVES: reassigned past DATA["curves"] to this fixed
// tuple (its own header comment: "never LVGL... lumilang_prop.inc's
// LUMILANG_CURVES() is where a curve becomes an lv_anim_path_*"), so this is
// the real, later-wins value, not DATA["curves"] itself.
const MOTION_CURVES = motionData.curves;
const MOTION_ROLES = Object.keys(motionData.roles).filter((k) => k !== "_");
const MOTION_CLASSES = Object.keys(motionData.classes).filter((k) => k !== "_");
const FOLLOW = motionData.roles.follow;
const REVEAL = motionData.reveal;
const FLOW_LOOP = motionData.ambient.flow.loop_ms;
const MOTION_STILL = [0, "step"];

function motionFor(role, display, periodMs = 0) {
  if (!(role in motionData.roles)) throw new Error(role);
  if (!animates(display)) return MOTION_STILL;
  if (role === "follow") {
    return periodMs > 0 ? [Math.min(periodMs, FOLLOW.cap_ms), FOLLOW.curve] : motionFor("value", display);
  }
  const r = motionData.roles[role];
  return [r.ms, r.curve];
}

function revealDelayMs(index, display) {
  if (!animates(display)) return 0;
  const latest = Math.max(0, REVEAL.total_ms - motionData.roles.reveal.ms);
  return Math.min(Math.max(index, 0) * REVEAL.stagger_ms, latest);
}

function checkMotionRoles() {
  const bad = [];
  for (const role of MOTION_ROLES) {
    const r = motionData.roles[role];
    if (!MOTION_CURVES.includes(r.curve)) bad.push(`${role}: curve ${JSON.stringify(r.curve)} is not one of ${JSON.stringify(MOTION_CURVES)}`);
    if (role !== "follow" && r.ms > CAP_MS) bad.push(`${role}: ${r.ms} ms is past the cap`);
  }
  if (motionData.roles.press_down.ms >= motionData.press_floor_ms) {
    bad.push("press_down must acknowledge inside the press floor (TOUCH.md 6)");
  }
  if (motionData.roles.history.ms !== 0 || motionData.roles.history.curve !== "step") {
    bad.push("history steps, never eases");
  }
  if (!(FLOW_LOOP[0] > FLOW_LOOP[1] && FLOW_LOOP[1] > 0)) {
    bad.push("flow: loop_ms must run slow-at-min to fast-at-max");
  }
  if (REVEAL.total_ms < motionData.roles.reveal.ms || REVEAL.stagger_ms <= 0) {
    bad.push("reveal: total_ms must cover one reveal and the stagger must be positive");
  }
  return bad;
}

function checkMotionStillClasses() {
  const bad = [];
  for (const d of MOTION_CLASSES.filter((d) => !animates(d))) {
    for (const role of MOTION_ROLES) {
      const [ms, curve] = motionFor(role, d, 500);
      if (ms !== MOTION_STILL[0] || curve !== MOTION_STILL[1]) bad.push(`${d}: ${role} does not snap`);
    }
    if (ambientKinds(d).length || revealDelayMs(3, d)) bad.push(`${d}: advertises an ambient kind or delays a reveal`);
  }
  return bad;
}

/** motion.json's own invariants - mirrors `python3 motion.py check`. Not a
 * document check: `check()`/main() below does not call this, the same way
 * `python3 lumilangcheck.py <doc>` does not run `motion.py check` either. */
export function checkMotionModel() {
  return [...checkMotionRoles(), ...checkMotionStillClasses()];
}

// --- route (lumilang/route.py) -----------------------------------------------

/** route.json's own invariants - mirrors `python3 route.py check`. */
export function checkRouteModel() {
  const bad = [];
  if (!(routeData.curve_segments >= 2 && routeData.curve_segments <= 30)) {
    bad.push("curve_segments must leave room inside LUMILANG_LINE_MAX_POINTS");
  }
  if (routeData.gap_mm <= 0 || routeData.curve_reach_px <= 0) {
    bad.push("gap and reach must be positive");
  }
  return bad;
}

// --- walkers -----------------------------------------------------------------

function* walk(node, path = "root") {
  yield [path, node];
  for (const [i, child] of (node.children || []).entries()) yield* walk(child, `${path}/${i}`);
}

function* roots(doc) {
  yield ["root", doc.root];
  for (const [i, layer] of (doc.layers || []).entries()) yield [`layers/${i}/root`, layer.root];
}

function* walkDoc(doc) {
  for (const [path, root] of roots(doc)) yield* walk(root, path);
}

// A `repeat` node's literal count (UI-51), or null for any other node.
function nodeRepeatCount(node) {
  if (node.t !== "repeat") return null;
  const c = node.count;
  return (Number.isInteger(c) && c >= 0) ? c : null;
}

// The siblings a parent lays out: a repeat node is its children, count times.
function laidOut(kids) {
  const out = [];
  for (const k of kids || []) {
    const c = nodeRepeatCount(k);
    if (c === null) out.push(k);
    else for (let n = 0; n < c; n++) out.push(...laidOut(k.children));
  }
  return out;
}

function* walkRepeatAware(node, path = "root", inRepeat = false) {
  yield [path, node, inRepeat];
  const childInRepeat = inRepeat || nodeRepeatCount(node) !== null;
  for (const [i, child] of (node.children || []).entries()) {
    yield* walkRepeatAware(child, `${path}/${i}`, childInRepeat);
  }
}

function* walkDocRepeatAware(doc) {
  for (const [path, root] of roots(doc)) yield* walkRepeatAware(root, path, false);
}

function* walkRepeatMult(node, path = "root", mult = 1) {
  const c = nodeRepeatCount(node);
  const ownMult = c !== null ? mult * c : mult;
  yield [path, node, ownMult];
  for (const [i, child] of (node.children || []).entries()) {
    yield* walkRepeatMult(child, `${path}/${i}`, ownMult);
  }
}

function* walkDocRepeatMult(doc) {
  for (const [path, root] of roots(doc)) yield* walkRepeatMult(root, path, 1);
}

// --- bindings ------------------------------------------------------------

const _EXPR_IDENT_RE = /(?<![0-9.])[A-Za-z_][A-Za-z0-9_]*/g;
const _EXPR_NON_BINDING = new Set(["i", "total", "tick"]);
const _EXPR_FUNCS = new Set(["cos", "sin", "min", "max", "clamp", "floor", "ceil", "round", "abs", "pow", "rand"]);

function exprNames(src) {
  const out = new Set();
  for (const m of src.matchAll(_EXPR_IDENT_RE)) {
    if (!_EXPR_NON_BINDING.has(m[0]) && !_EXPR_FUNCS.has(m[0])) out.add(m[0]);
  }
  return out;
}

function keysRead(v, out) {
  if (Array.isArray(v)) { v.forEach((x) => keysRead(x, out)); return; }
  if (v && typeof v === "object") {
    const k = v.$;
    if (typeof k === "string" && k && !k.startsWith(".")) out.add(k);
    if (typeof v.expr === "string") exprNames(v.expr).forEach((n) => out.add(n));
    for (const x of Object.values(v)) keysRead(x, out);
  }
}

function* whenBindings(node) {
  for (const [cls, patch] of Object.entries(node.when || {})) {
    if (patch && typeof patch === "object") {
      const rest = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== "when"));
      for (const [prop, key] of bindingsOf(rest)) yield [`when.${cls}.${prop}`, key];
    }
  }
}

function* propBindings(k, v) {
  if (!v || typeof v !== "object") return;
  if ("$" in v) { yield [k, v.$]; return; }
  if (typeof v.expr === "string") for (const name of exprNames(v.expr)) yield [k, name];
}

function* bindingsOf(node) {
  for (const [k, v] of Object.entries(node)) {
    if (k === "s") {
      for (const cond of styleConditions(node)) yield ["s", cond.$];
      continue;
    }
    yield* propBindings(k, v);
    if (k === "on" && v && typeof v === "object") {
      for (const [trig, act] of Object.entries(v)) {
        if (act && typeof act === "object" && act.emit && typeof act.emit === "object") {
          yield [`on.${trig}`, act.emit.$];
        }
      }
    }
  }
  yield* whenBindings(node);
  const trend = node.trend;
  if (trend && typeof trend === "object" && trend.value && typeof trend.value === "object") {
    yield ["trend.value", trend.value.$];
  }
}

function styleRefs(node) {
  const out = [];
  const flat = (s) => {
    if (typeof s === "string") out.push(s);
    else if (Array.isArray(s)) s.forEach(flat);
    else if (s && typeof s === "object") for (const k of ["then", "else"]) if (k in s) flat(s[k]);
  };
  flat(node.s);
  return out;
}

function styleConditions(node) {
  const out = [];
  const find = (s) => {
    if (Array.isArray(s)) s.forEach(find);
    else if (s && typeof s === "object") { out.push(s); find(s.then); find(s.else); }
  };
  find(node.s);
  return out;
}

const FEATURES = {
  wrap: (n) => "wrap" in n,
  snap: (n) => "snap" in n,
  overflow: (n) => ["overflow", "lines", "text_align"].some((k) => k in n),
  each: (n) => "each" in n,
  style_if: (n) => styleConditions(n).length > 0,
  hold: (n) => "hold" in (n.on || {}),
  mm: (n) => Object.values(n).some((v) => typeof v === "string" && v.endsWith("mm")),
  transition: (n) => "transition" in n,
  grid: (n) => "cols" in n || "span" in n,
};

// --- depth -------------------------------------------------------------------

// --- schema ------------------------------------------------------------

/** schemacheck.js's own incremental walker (WEB-8: resolveAllOf, 951ms ->
 * 127ms on heatpump.lumi.json, measured) - not a second schema validator,
 * the one already fixed, embedded here so this file needs no docs/
 * dependency to run. main()/check() below refuses on any finding here
 * before running anything downstream, matching lumilangcheck.py's own
 * main(): a document that fails schema shape is not walked further. */
export function checkSchema(doc, problems) {
  for (const { pointer, message } of schemaErrors(doc)) {
    const p = pointer.startsWith("#") ? pointer.slice(1) : pointer;
    const where = (p.startsWith("/") ? p.slice(1) : p) || "root";
    problems.push(["schema", `${where}: ${message}`]);
  }
}

function jsonDepth(value) {
  if (Array.isArray(value)) return 1 + value.reduce((m, v) => Math.max(m, jsonDepth(v)), 0);
  if (value && typeof value === "object") {
    return 1 + Object.values(value).reduce((m, v) => Math.max(m, jsonDepth(v)), 0);
  }
  return 1;
}

export function checkDepth(doc, problems) {
  const depth = jsonDepth(doc);
  if (depth > LUMINODE_MAX_DEPTH) {
    problems.push(["depth", `document nests ${depth} JSON levels deep, over the `
      + `device's LUMINODE_MAX_DEPTH of ${LUMINODE_MAX_DEPTH} — the panel `
      + `refuses this outright with 'nested deeper than LUMINODE_MAX_DEPTH'`]);
  }
}

// --- capability -------------------------------------------------------------

function patched(doc, node, cls) {
  const out = {};
  for (const body of classBodies(doc, node, cls)) {
    for (const [k, v] of Object.entries(body)) if (CLASS_LAYOUT_KEYS.has(k)) out[k] = v;
    const p = cls ? (body.when || {})[cls] : null;
    if (p && typeof p === "object") for (const [k, v] of Object.entries(p)) if (CLASS_LAYOUT_KEYS.has(k)) out[k] = v;
  }
  Object.assign(out, node);
  const p2 = cls ? (node.when || {})[cls] : null;
  if (p2 && typeof p2 === "object") Object.assign(out, p2);
  return out;
}

export function checkCapability(doc, man, problems) {
  const types = new Set(man.types || []);
  const actions = new Set(man.actions || []);
  const fonts = new Set(man.fonts || []);
  const tokens = new Set(man.tokens || []);
  const styleKeys = new Set(man.style_keys || []);
  const classes = new Set(man.classes || []);
  const styles = doc.styles || {};

  function styleBody(name, body) {
    for (const [k, v] of Object.entries(body)) {
      if (k === "when") {
        for (const [cls, patch] of Object.entries(v)) {
          if (!classes.has(cls)) problems.push(["info", `style '${name}': class '${cls}' does not apply to this device`]);
          if (patch && typeof patch === "object") styleBody(name, patch);
        }
        continue;
      }
      if (!styleKeys.has(k)) problems.push(["capability", `style '${name}': device has no style key '${k}'`]);
      if (k === "font" && !fonts.has(v)) problems.push(["capability", `style '${name}': device has no font role '${v}'`]);
      if (["bg", "color", "border"].includes(k) && typeof v === "string" && !v.startsWith("#") && !tokens.has(v)) {
        problems.push(["capability", `style '${name}': unknown colour token '${v}'`]);
      }
    }
  }
  for (const [name, style] of Object.entries(styles)) styleBody(name, style, "");

  let features = man.features;
  if (features == null) {
    problems.push(["info", "manifest declares no features — assuming all"]);
    features = null;
  } else {
    features = new Set(features);
  }
  if (doc.layers && doc.layers.length && features && !features.has("layers")) {
    problems.push(["capability", "device has no layers; the document's overlays would not render"]);
  }
  const maxLayers = man.max_layers;
  if (maxLayers && (doc.layers || []).length > maxLayers) {
    problems.push(["capability", `${doc.layers.length} layers exceeds the device's ${maxLayers}`]);
  }

  for (const [path, n] of walkDoc(doc)) {
    if (!types.has(n.t)) problems.push(["capability", `${path}: device cannot render type '${n.t}'`]);
    for (const ref of styleRefs(n)) {
      if (!(ref in styles)) problems.push(["capability", `${path}: style '${ref}' is not defined`]);
    }
    for (const act of Object.values(n.on || {})) {
      for (const verb of Object.keys(act)) {
        if (!actions.has(verb)) problems.push(["capability", `${path}: device has no action '${verb}'`]);
      }
    }
    for (const cls of Object.keys(n.when || {})) {
      if (!classes.has(cls)) problems.push(["info", `${path}: class '${cls}' does not apply to this device`]);
    }
    if (features) {
      const eff = patched(doc, n, null);
      for (const [name, uses] of Object.entries(FEATURES)) {
        if (uses(eff) && !features.has(name)) problems.push(["capability", `${path}: device has no '${name}'`]);
      }
    }
    if ("each" in n && (n.each.max ?? 16) > (man.each_max ?? 64)) {
      problems.push(["capability", `${path}: each.max ${n.each.max} exceeds the device's ${man.each_max ?? 64}`]);
    }
  }
}

// --- route --------------------------------------------------------------

function routeEnd(spec) {
  if (spec.length > 2 && spec[spec.length - 2] === "." && "nesw".includes(spec[spec.length - 1])) {
    return [spec.slice(0, -2), spec[spec.length - 1]];
  }
  return [spec, null];
}

function routeIndex(path, parent) {
  return parseInt(path.slice(parent.length + 1).split("/")[0], 10);
}

function routeNodeRefused(path, n, problems) {
  if (n.t !== "line") {
    problems.push(["route", `${path}: \`route\` is a line's, not a ${n.t}'s`]);
    return true;
  }
  if ("points" in n) {
    problems.push(["info", `${path}: \`points\` beside \`route\` wins; the route is not drawn`]);
    return true;
  }
  if (!("id" in n)) {
    problems.push(["route", `${path}: a routed line needs an id - routes are ordered by it`]);
  }
  return false;
}

function checkRouteEnd(path, parent, k, target, ids, virtualSet, problems) {
  const at = ids.get(target);
  if (at == null) {
    problems.push(["route", `${path}: route ${k} '${target}' names no id in this document`]);
  } else if (!at.startsWith(parent + "/")) {
    problems.push(["route", `${path}: route ${k} '${target}' (${at}) is outside the `
      + `connector's parent ${parent} - a connector is a child of `
      + `the two elements' common ancestor`]);
  } else if ([...virtualSet].some((v) => at === v || at.startsWith(v + "/"))) {
    problems.push(["route", `${path}: route ${k} '${target}' is inside an \`each\` - a `
      + `virtualised item has no stable element to anchor`]);
  } else if (routeIndex(at, parent) < routeIndex(path, parent)) {
    problems.push(["route", `${path}: '${target}' is listed before its connector, so the `
      + `line paints over it; list the connector first`]);
  }
}

export function checkRoute(doc, problems) {
  const ids = new Map();
  const virtualSet = new Set();
  const routes = [];
  for (const [path, n] of walkDoc(doc)) {
    if ("id" in n) ids.set(n.id, path);
    if ("each" in n) virtualSet.add(path);
  }
  for (const [path, n] of walkDoc(doc)) {
    if (!("route" in n)) continue;
    routes.push(path);
    const parent = path.slice(0, path.lastIndexOf("/"));
    if (routeNodeRefused(path, n, problems)) continue;
    const ends = ["from", "to"].map((k) => routeEnd(n.route[k])[0]);
    if (ends[0] === ends[1]) problems.push(["route", `${path}: a route from '${ends[0]}' to itself`]);
    ["from", "to"].forEach((k, i) => checkRouteEnd(path, parent, k, ends[i], ids, virtualSet, problems));
    if ([...virtualSet].some((v) => path === v || path.startsWith(v + "/"))) {
      problems.push(["route", `${path}: a connector inside an \`each\` is built per item`]);
    }
  }
  if (routes.length > MAX_ROUTES) {
    problems.push(["route", `${routes.length} routes on one screen; the renderer routes `
      + `${MAX_ROUTES} (lumilang/route.json)`]);
  }
}

// --- motion ---------------------------------------------------------------

function motionWalk(doc, man, problems) {
  const stillKeys = new Set();
  const moving = [];
  const display = (man && man.display) || "colour";
  const drawn = (man && man.motion_kinds) || ambientKinds(display);
  for (const [path, n] of walk(doc.root)) {
    const kind = (n.motion && typeof n.motion === "object") ? (n.motion.kind || "none") : "none";
    const ambient = kind !== "none" && kind !== "reveal";
    if (ambient && (!animates(display) || !drawn.includes(kind))) {
      problems.push(["info", `${path}: motion '${kind}' is not drawn on this device's ${display} class (it renders still)`]);
    }
    if (ambient) {
      const keys = new Set();
      keysRead(n.motion, keys);
      moving.push([path, kind, keys]);
    } else {
      for (const [k, v] of Object.entries(n)) if (!["motion", "children", "on"].includes(k)) keysRead(v, stillKeys);
    }
    const ms = (n.transition && typeof n.transition === "object") ? n.transition.ms : null;
    if (Number.isInteger(ms) && ms > CAP_MS) {
      problems.push(["capability", `${path}: transition.ms ${ms} is past the model's ${CAP_MS} ms cap (UI-35)`]);
    }
  }
  return [stillKeys, moving];
}

export function checkMotion(doc, man, problems, strict = false) {
  strict = strict || !!doc.still;
  const [stillKeys, moving] = motionWalk(doc, man, problems);
  for (const [path, kind, keys] of moving) {
    const lost = [...keys].filter((k) => !stillKeys.has(k)).sort();
    if (!lost.length) continue;
    const msg = `${path}: motion '${kind}' is the only thing on screen that reads `
      + `${lost.map((k) => `$${k}`).join(", ")} - with nothing moving, that value is lost`;
    if (strict) problems.push(["motion", msg]);
    else problems.push(["info", `${msg} (informational; set "still": true or pass --still to hold the document to it)`]);
  }
}

// --- budget -----------------------------------------------------------------

const VIRT_VIEW_LINES = 14;

function eachWindow(node) {
  const each = node.each;
  const maxItems = each.max ?? 16;
  if (node.wrap === true || Object.values(node.when || {}).some((p) => p && p.wrap === true)) return maxItems;
  const margin = each.margin ?? (each.overflow === "page" ? 0 : 1);
  return Math.min(maxItems, VIRT_VIEW_LINES + 1 + 2 * Math.max(margin, 0));
}

function countNodes(node) {
  const kids = node.children || [];
  const c = nodeRepeatCount(node);
  if (c !== null) return c * kids.reduce((sum, k) => sum + countNodes(k), 0);
  let own = 1;
  if (["button", "arc"].includes(node.t) && "text" in node) own += 1;
  if ("each" in node && kids.length) return own + eachWindow(node) * countNodes(kids[0]);
  return own + kids.reduce((sum, k) => sum + countNodes(k), 0);
}

export function checkBudget(doc, man, problems) {
  let nodes = 0;
  for (const [, r] of roots(doc)) nodes += countNodes(r);
  nodes += 3 * (doc.layers || []).length;
  const limit = man.max_nodes;
  if (limit && nodes > limit) {
    problems.push(["budget", `${nodes} nodes exceeds the device's limit of ${limit} — `
      + `the pool would exhaust silently`]);
  }
  const per = man.pool_bytes_per_node;
  if (per) problems.push(["info", `${nodes} nodes ≈ ${(nodes * per).toLocaleString("en-US")} bytes of widget pool`]);
}

// --- expr (UI-42/UI-43) -------------------------------------------------

function checkCountedExpr(src, where, problems, counter) {
  try {
    const n = counter(src);
    if (n > EXPR_MAX_NODES) problems.push(["budget", `${where}: expression is ${n} nodes, over the ${EXPR_MAX_NODES}-node budget`]);
  } catch (e) {
    if (e instanceof ExprError) problems.push(["schema", `${where}: ${e.message}`]);
    else throw e;
  }
}

export function checkExpr(src, where, problems) {
  checkCountedExpr(src, where, problems, exprNodeCount);
}

const RESERVED_EXPR_NAMES = new Set(["vw", "vh", "mm", "pct", "progress"]);

function isDigit(c) { return c >= "0" && c <= "9"; }
function isAlpha(c) { return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_"; }
function isAlnum(c) { return isDigit(c) || isAlpha(c); }

function desugarNumber(src, i, n) {
  const nstart = i;
  while (i < n && isDigit(src[i])) i++;
  if (i < n && src[i] === ".") { i++; while (i < n && isDigit(src[i])) i++; }
  const nend = i;
  let ident = null;
  if (src.slice(i, i + 2) === "mm") { ident = "mm"; i += 2; }
  else if (src.slice(i, i + 2) === "vw") { ident = "vw"; i += 2; }
  else if (src.slice(i, i + 2) === "vh") { ident = "vh"; i += 2; }
  else if (i < n && src[i] === "%") { ident = "pct"; i += 1; }
  const text = ident ? `(${src.slice(nstart, nend)}*${ident})` : src.slice(nstart, nend);
  return [i, text];
}

function pointsExprDesugar(src) {
  const chunks = [];
  let pos = 0;
  const slen = src.length;
  while (pos < slen) {
    const ch = src[pos];
    if (isAlpha(ch)) {
      const start = pos;
      while (pos < slen && isAlnum(src[pos])) pos++;
      chunks.push(src.slice(start, pos));
    } else if (isDigit(ch)) {
      const [next, text] = desugarNumber(src, pos, slen);
      pos = next;
      chunks.push(text);
    } else {
      chunks.push(ch);
      pos++;
    }
  }
  return chunks.join("");
}

function pointsExprNodeCount(src) { return exprNodeCount(pointsExprDesugar(src)); }

export function checkPointsExpr(src, where, problems) {
  checkCountedExpr(src, where, problems, pointsExprNodeCount);
}

// --- bindings ---------------------------------------------------------------

function boundKeys(doc) {
  const keys = new Set();
  keysRead(doc, keys);
  return keys;
}

function checkReservedNameCollisions(state, problems) {
  const declared = new Set(Object.keys(state || {}));
  for (const name of [...declared].filter((n) => RESERVED_EXPR_NAMES.has(n)).sort()) {
    problems.push(["warn", `state '${name}' collides with a reserved points-expr identifier `
      + `(${[...RESERVED_EXPR_NAMES].sort().join(", ")}) - a points-expr can never read it by that name`]);
  }
  return declared;
}

/** A repeat's `binding` names are in scope for its subtree, not state keys:
 * name -> its state array, or null (UI-51). */
function repeatBindingNames(path, node, declared, state, problems) {
  const b = node.t === "repeat" ? node.binding : null;
  const arrays = new Map();
  if (typeof b !== "object" || b === null || Array.isArray(b)) return arrays;
  for (const [name, entry] of Object.entries(b)) {
    const key = entry && typeof entry === "object" ? entry.$ : null;
    const arr = state != null && typeof key === "string" ? state[key] : null;
    arrays.set(name, Array.isArray(arr) ? arr : null);
    if (state != null && typeof key === "string") {
      checkBindingArray(`${path}: repeat.binding.${name}`, key, node.count, declared, state, problems);
    }
  }
  return arrays;
}

/** One entry's `$` target: declared, an array, one element per instance. */
function checkBindingArray(where, key, count, declared, state, problems) {
  const arr = state[key];
  if (!declared.has(key)) {
    problems.push(["binding", `${where} binds undeclared state '${key}'`]);
  } else if (!Array.isArray(arr)) {
    problems.push(["binding", `${where} over '${key}', which is not an array in the state`]);
  } else if (Number.isInteger(count) && arr.length < count) {
    problems.push(["binding", `${where} over '${key}' has ${arr.length} element(s) `
      + `for count ${count} - instance ${arr.length} reads nothing`]);
  }
}

function* walkNames(node, path, repeatNames, declared, state, problems) {
  const active = new Map([...repeatNames, ...repeatBindingNames(path, node, declared, state, problems)]);
  yield [path, node, active];
  const children = node.children || [];
  for (let i = 0; i < children.length; i++) {
    yield* walkNames(children[i], `${path}/${i}`, active, declared, state, problems);
  }
}

function checkEach(path, n, declared, state, problems) {
  if ((n.children || []).length !== 1) {
    problems.push(["schema", `${path}: an each container has exactly one child, the template`]);
  }
  const key = n.each.$;
  if (state != null) {
    if (!declared.has(key)) problems.push(["binding", `${path}: each binds undeclared state '${key}'`]);
    else if (!Array.isArray(state[key])) problems.push(["binding", `${path}: each over '${key}', which is not an array in the state`]);
  }
}

/** Every name an `expr` anywhere in one node's own properties reads. */
function nodeExprNames(v, out = new Set()) {
  if (Array.isArray(v)) {
    v.forEach((x) => nodeExprNames(x, out));
  } else if (v && typeof v === "object") {
    if (typeof v.expr === "string") exprNames(v.expr).forEach((n) => out.add(n));
    Object.entries(v).filter(([k]) => k !== "children").forEach(([, x]) => nodeExprNames(x, out));
  }
  return out;
}

/** An expression reads a binding entry as a number; a non-number element
 * resolves to nothing on the device (UI-51). */
function checkExprNumbers(path, n, repeatNames, problems) {
  for (const name of [...nodeExprNames(n)].sort()) {
    const arr = repeatNames.get(name);
    if (arr && arr.some((x) => typeof x !== "number")) {
      problems.push(["binding", `${path}: an expression reads repeat.binding.${name}, whose array holds non-numbers`]);
    }
  }
}

function checkNodeBindings(path, n, inside, repeatNames, declared, state, problems) {
  checkExprNumbers(path, n, repeatNames, problems);
  for (const [prop, key] of bindingsOf(n)) {
    if (typeof key === "string" && key.startsWith(".")) {
      if (!inside) problems.push(["binding", `${path}: '${prop}' reads item field '${key}' outside an each`]);
      continue;
    }
    if (repeatNames.has(key)) continue;
    if (state != null && !declared.has(key)) problems.push(["binding", `${path}: '${prop}' binds undeclared state '${key}'`]);
  }
}

export function checkBindings(doc, state, problems) {
  const declared = checkReservedNameCollisions(state, problems);
  const scoped = new Set();
  for (const [rootPath, root] of roots(doc)) {
    for (const [path, n, repeatNames] of walkNames(root, rootPath, new Map(), declared, state, problems)) {
      const inside = [...scoped].some((s) => path.startsWith(s + "/"));
      if ("each" in n) {
        scoped.add(path);
        checkEach(path, n, declared, state, problems);
      }
      checkNodeBindings(path, n, inside, repeatNames, declared, state, problems);
    }
  }
  (doc.layers || []).forEach((layer, i) => {
    const rest = Object.fromEntries(Object.entries(layer).filter(([k]) => k !== "root"));
    for (const [prop, key] of bindingsOf(rest)) {
      if (state != null && !declared.has(key)) problems.push(["binding", `layers/${i}: '${prop}' binds undeclared state '${key}'`]);
    }
  });
  if (state != null) {
    for (const unused of [...declared].filter((k) => !boundKeys(doc).has(k)).sort()) {
      problems.push(["info", `state '${unused}' is declared but never bound`]);
    }
  }
}

// --- ids ----------------------------------------------------------------

export function checkIds(doc, problems) {
  const seen = new Map();
  (doc.layers || []).forEach((layer, i) => seen.set(layer.id, `layers/${i}`));
  for (const [path, n] of walkDoc(doc)) {
    if (!("id" in n)) {
      if (n.on) problems.push(["schema", `${path}: interactive node has no id — its events cannot be attributed`]);
      continue;
    }
    if (seen.has(n.id)) problems.push(["schema", `${path}: id '${n.id}' already used at ${seen.get(n.id)}`]);
    seen.set(n.id, path);
  }
}

// --- layout -----------------------------------------------------------------

function pct(v) { return (typeof v === "string" && v.endsWith("%")) ? parseInt(v, 10) : null; }

export function checkPercent(doc, problems) {
  for (const [path, raw] of walkDoc(doc)) {
    const kids = laidOut(raw.children);
    const n = patched(doc, raw, null);
    if (!["row", "col"].includes(n.t) || kids.length < 2 || n.scroll) continue;
    if ("cols" in n) continue;
    const axis = n.t === "row" ? "w" : "h";
    const shares = kids.map((k) => pct(patched(doc, k, null)[axis]));
    if (shares.some((s) => s === null)) continue;
    const total = shares.reduce((a, b) => a + b, 0);
    const gap = n.gap ?? 0;
    if (total > 100 || (total === 100 && gap)) {
      problems.push(["warn", `${path}: children ask for ${total}% of the ${axis} `
        + `plus gap ${JSON.stringify(gap)} between them - the last one `
        + `overflows; use \`fill\` for shares`]);
    }
  }
}

export function checkGrowAxis(doc, problems) {
  for (const [path, raw] of walkDoc(doc)) {
    const kids = laidOut(raw.children);
    for (const [i, kid] of kids.entries()) {
      const k = patched(doc, kid, null);
      const kt = k.t;
      if (!["row", "col"].includes(kt) || "cols" in k) continue;
      const grandkids = laidOut(kid.children);
      if (!grandkids.some((gk) => patched(doc, gk, null).grow != null)) continue;
      const axis = kt === "row" ? "w" : "h";
      const size = k[axis];
      if (size !== undefined && size !== null && size !== "hug") continue;
      const pt = patched(doc, raw, null).t;
      if (pt === kt && k.grow != null) continue;
      if (pt === "box" || (["row", "col"].includes(pt) && pt !== kt)) continue;
      problems.push(["warn", `${path}/${i}: a child states \`grow\` but this ${kt} `
        + `states no ${axis} of its own and nothing sizes it - `
        + `\`grow\` divides space this ${kt} does not have; `
        + `give it \`${axis}: "fill"\` (or a length/percent)`]);
    }
  }
}

// --- grid -------------------------------------------------------------------

const GRID_MAX_COLS = 12;
const GRID_MAX_ROWS = 16;
const CLASSES = ["round", "compact", "regular", "wide", "portrait", "landscape"];
const CLASS_LAYOUT_KEYS = new Set([
  "w", "h", "min_w", "min_h", "max_w", "max_h", "grow", "span",
  "gap", "align", "justify", "wrap", "cols",
  "lines", "text_align", "overflow", "scroll", "snap",
]);

function classBodies(doc, node, cls = null) {
  const styles = doc.styles || {};
  const patch = cls ? (node.when || {})[cls] : null;
  const src = (patch && typeof patch === "object" && "s" in patch) ? patch : node;
  return styleRefs(src).filter((r) => styles[r] && typeof styles[r] === "object").map((r) => styles[r]);
}

function allClassBodies(doc, node) {
  const out = [...classBodies(doc, node)];
  for (const cls of CLASSES) {
    for (const body of classBodies(doc, node, cls)) if (!out.includes(body)) out.push(body);
  }
  return out;
}

function gridRows(doc, node, cls, cols) {
  let row = 0;
  let col = 0;
  const kids = laidOut(node.children);
  const n = ("each" in node && kids.length) ? (node.each.max ?? 16) : null;
  const seq = n !== null ? Array(n).fill(kids[0]) : kids;
  for (const k of seq) {
    const span = Math.min(Math.max(parseInt(patched(doc, k, cls).span ?? 1, 10), 1), cols);
    if (col + span > cols) { row += 1; col = 0; }
    col += span;
    if (col >= cols) { col = 0; row += 1; }
  }
  return Math.max(row + (col ? 1 : 0), 1);
}

function gridFindings(doc, n, cls, path) {
  const out = [];
  const kids = laidOut(n.children);
  const e = patched(doc, n, cls);
  const cols = e.cols;

  if (cols == null) {
    if (kids.some((k) => "span" in patched(doc, k, cls))) {
      out.push(["grid", `${path}: a child says \`span\` and this container `
        + `has no \`cols\` — only a grid has cells to span`]);
    }
    return out;
  }

  if (e.t !== "row") {
    out.push(["grid", `${path}: \`cols\` on a \`${e.t}\`. It is honoured `
      + `on a \`row\` and nowhere else — on a \`col\` it would `
      + `have to mean a second fill order (SPEC.md section 3)`]);
    return out;
  }
  if (e.wrap) {
    out.push(["grid", `${path}: \`wrap\` beside \`cols\`. \`cols\` IS the wrap `
      + `point; delete the \`wrap\``]);
  }
  if (e.justify === "between") {
    out.push(["grid", `${path}: \`justify: between\` on a grid — its columns `
      + `are already even, so there is nothing to distribute`]);
  }

  kids.forEach((k, i) => {
    const span = patched(doc, k, cls).span;
    if (span != null && span > cols) {
      out.push(["grid", `${path}/${i}: \`span\` ${span} in a grid ${cols} columns wide`]);
    }
  });

  const rows = gridRows(doc, e, cls, cols);
  if (rows > GRID_MAX_ROWS) {
    out.push(["grid", `${path}: ${kids.length} children in ${cols} columns is `
      + `${rows} rows and ${GRID_MAX_ROWS} is the bound — `
      + `sixteen rows on the shortest panel in TOUCH.md section 13 are 11 px each `
      + `against a 46 px target. The renderer falls back to a flow, which is not `
      + `what this document asked for`]);
  }

  let col = 0;
  kids.forEach((k, i) => {
    const span = Math.min(Math.max(parseInt(patched(doc, k, cls).span ?? 1, 10), 1), cols);
    if (col + span > cols) {
      out.push(["warn", `${path}/${i}: a \`span\` of ${span} does not fit `
        + `the ${cols - col} column(s) left on its line, so it starts the next one `
        + `and leaves them empty`]);
      col = 0;
    }
    col = (col + span) % cols;
  });

  kids.forEach((k, i) => {
    for (const axis of ["w", "h"]) {
      if (pct(patched(doc, k, cls)[axis]) !== null) {
        out.push(["warn", `${path}/${i}: \`${axis}\` in percent inside a `
          + `grid is a share of the whole grid, not of the cell — \`fill\` is the cell`]);
      }
    }
  });
  return out;
}

export function checkGrid(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    const base = gridFindings(doc, n, null, path);
    problems.push(...base);
    const seen = new Set(base.map(([, text]) => text));
    let whens = [n.when || {}, ...laidOut(n.children).map((k) => k.when || {})];
    for (const node of [n, ...laidOut(n.children)]) {
      whens.push(...allClassBodies(doc, node).map((b) => b.when || {}));
      whens.push(Object.fromEntries(Object.entries(node.when || {})
        .filter(([, patch]) => patch && typeof patch === "object" && "s" in patch)));
    }
    const patchedClasses = new Set(CLASSES.filter((c) => whens.some((w) => c in w)));
    for (const cls of CLASSES) {
      if (!patchedClasses.has(cls)) continue;
      for (const [kind, text] of gridFindings(doc, n, cls, path)) {
        if (seen.has(text)) continue;
        seen.add(text);
        problems.push([kind, `on \`${cls}\`, ${text}`]);
      }
    }
  }
}

// --- style dup ----------------------------------------------------------

const PAINT_KEYS = new Set([
  "bg", "bg_to", "bg_axis", "border", "border_w", "color", "font", "opa", "pad", "radius",
  "arc_color", "arc_bg", "arc_w", "arc_from", "arc_to", "arc_knob", "arc_mode",
  "scale_color", "scale_w", "scale_tick_len", "line_color", "line_w", "fill_color",
]);
const LV_ENTRY = 12;
const LV_DESC = 12;
const LV_PROP = 5;
const LV_UNRECOVERED = 8;

function poolDelta(p, n) {
  if (p === 0) return 0;
  return n * (LV_PROP * p - LV_UNRECOVERED) - LV_DESC - LV_PROP * (p + 1);
}

function breakEven(p) {
  if (LV_PROP * p <= LV_UNRECOVERED) return "no number of";
  return Math.floor((LV_DESC + LV_PROP * (p + 1)) / (LV_PROP * p - LV_UNRECOVERED)) + 1;
}

/* A canonical JSON string with every level's keys sorted, not just the top
 * one - JSON.stringify(v, arrayReplacer) filters/reorders recursively, which
 * silently empties a nested object (`when`) whose own keys are not in that
 * array. Found comparing this port's output against lumilangcheck.py's own on
 * heatpump.lumi.json: a real {w, when} style-dup pair went unreported
 * because the corrupted grouping key changed the reconstructed bundle's
 * value count. */
function stableStringify(v) {
  if (Array.isArray(v)) return "[" + v.map(stableStringify).join(",") + "]";
  if (v && typeof v === "object") {
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stableStringify(v[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}

function nValues(x) {
  if (x && typeof x === "object" && !Array.isArray(x)) return Object.values(x).reduce((s, v) => s + 1 + nValues(v), 0);
  if (Array.isArray(x)) return x.reduce((s, v) => s + 1 + nValues(v), 0);
  return 0;
}

function plainRefs(node) {
  const s = node.s;
  if (s == null) return [];
  if (typeof s === "string") return [s];
  if (Array.isArray(s) && s.every((x) => typeof x === "string")) return [...s];
  return null;
}

const MISSING = Symbol("missing");
function effective(styles, refs, key) {
  let out = MISSING;
  for (const r of refs) {
    const st = styles[r];
    if (st && typeof st === "object" && key in st) out = st[key];
  }
  return out;
}

// lumilang.schema.json's own $defs/style property list.
const STYLE_KEYS = new Set(Object.keys(lumilangSchema.$defs.style.properties));

export function checkStyleDup(doc, problems) {
  const keys = STYLE_KEYS;
  const styles = doc.styles || {};
  const inline = [];
  const refcount = {};
  for (const [path, n] of walkDoc(doc)) {
    for (const r of styleRefs(n)) refcount[r] = (refcount[r] || 0) + 1;
    const bundle = {};
    for (const k of [...keys].sort()) if (k in n) bundle[k] = n[k];
    if (Object.keys(bundle).length) inline.push([path, bundle, plainRefs(n)]);
  }

  const live = [];
  const dead = {};
  for (const [path, bundle, refs] of inline) {
    const rest = { ...bundle };
    if (refs) {
      for (const [k, v] of Object.entries(bundle)) {
        if (effective(styles, refs, k) === v) {
          const key = `${refs.join(" ")} ${k} ${JSON.stringify(v)}`;
          (dead[key] ||= []).push(path);
          delete rest[k];
        }
      }
    }
    if (Object.keys(rest).length) live.push([path, rest, refs]);
  }
  for (const key of Object.keys(dead).sort()) {
    const [cls, k, v] = key.split(" ");
    const paths = dead[key];
    const where = paths.slice(0, 4).join(", ") + (paths.length > 4 ? `, … (${paths.length} nodes)` : "");
    problems.push(["warn", `\`${k}: ${v}\` is already what '${cls}' applies, so `
      + `the copy on ${paths.length} node(s) that reference it decides nothing: ${where}`]);
  }

  const groups = {};
  for (const [path, bundle, refs] of live) {
    const key = stableStringify(bundle);
    (groups[key] ||= []).push([path, refs]);
  }

  for (const frozen of Object.keys(groups).sort()) {
    const members = groups[frozen];
    if (members.length < 2) continue;
    const bundle = JSON.parse(frozen);
    const v = nValues(bundle);
    const n = members.length;
    const written = Object.entries(bundle).map(([k, val]) => `${k}: ${JSON.stringify(val)}`).join(", ");
    let where = members.slice(0, 4).map(([p]) => p).join(", ");
    if (n > 4) where += `, … (${n} nodes)`;

    const sole = new Set(members.filter(([, refs]) => refs != null && refs.length === 1).map(([, refs]) => refs[0]));
    if (sole.size === 1) {
      const cls = [...sole][0];
      if (members.every(([, refs]) => refs && refs.length === 1 && refs[0] === cls) && refcount[cls] === n) {
        const paint = Object.keys(bundle).filter((k) => PAINT_KEYS.has(k)).length;
        const pool = LV_PROP * paint * (n - 1);
        problems.push(["warn", `{${written}} is written on all ${n} nodes `
          + `that reference '${cls}' and on no others — moving it into '${cls}' costs `
          + `nothing and saves ${(n - 1) * v} value(s)`
          + `${pool ? `, and ${pool} B of LVGL pool where classes are shared` : ""}: ${where}`]);
        continue;
      }
    }

    if (n * v > (v + 1) + 2 * n) {
      const paint = Object.keys(bundle).filter((k) => PAINT_KEYS.has(k)).length;
      const pool = poolDelta(paint, n);
      const note = pool === 0 ? "" : pool > 0
        ? `, and ${pool} B of LVGL pool where classes are shared`
        : ` — though a ${paint}-property class on ${n} nodes is ${-pool} B `
        + `*worse* in the LVGL pool where classes are shared, which `
        + `breaks even at ${breakEven(paint)} use(s)`;
      problems.push(["warn", `{${written}} is written on ${n} nodes — one `
        + `named style would carry it and save about `
        + `${n * v - (v + 1) - 2 * n} value(s) of parsed document${note}: ${where}`]);
    }
  }
}

// --- doc cost -----------------------------------------------------------

const CJSON_NODE_BYTES = 40;
const DRAM_PER_DOC_BYTE = 8.0;
const BOARD_FREE_DRAM = [36 * 1024, 47 * 1024];

function tlsfBlock(n) { return Math.max((n + 3) & ~3, 12) + 4; }

function countValues(x) {
  if (Array.isArray(x)) return 1 + x.reduce((s, v) => s + countValues(v), 0);
  if (x && typeof x === "object") return 1 + Object.values(x).reduce((s, v) => s + countValues(v), 0);
  return 1;
}

function countStrings(x, out = []) {
  if (Array.isArray(x)) { x.forEach((v) => countStrings(v, out)); return out; }
  if (x && typeof x === "object") {
    for (const [k, v] of Object.entries(x)) { out.push(k.length); countStrings(v, out); }
    return out;
  }
  if (typeof x === "string") out.push(x.length);
  return out;
}

function docCost(docText, stateText = null) {
  function price(text) {
    const v = JSON.parse(text);
    const nodes = countValues(v);
    const strings = countStrings(v);
    let b = nodes * tlsfBlock(CJSON_NODE_BYTES);
    b += strings.reduce((s, n) => s + tlsfBlock(n + 2), 0);
    b += tlsfBlock(text.length + 1);
    return [b, nodes, strings.length];
  }
  let [b, nodes, strings] = price(docText);
  if (stateText != null) {
    const [sb, sn, ss] = price(stateText);
    b += sb; nodes += sn; strings += ss;
  }
  return [b, nodes, strings];
}

export function checkDocCost(doc, problems, docText, stateText = null, man = null) {
  const [b, nodes, strings] = docCost(docText, stateText);
  const [lo, hi] = BOARD_FREE_DRAM;
  const share = `${(100.0 * b / hi).toFixed(0)}-${(100.0 * b / lo).toFixed(0)}% of the 36-47 KB this board has free`;
  const ceiling = man && man.doc_dram_bytes;
  const textB = docText.length + (stateText || "").length;
  const ratio = b / textB;
  const verbatim = stateText == null
    ? `${textB.toLocaleString("en-US")} B of text kept verbatim for DEV-9`
    : `${textB.toLocaleString("en-US")} B of document and state text kept verbatim for DEV-9`;
  const detail = `${b.toLocaleString("en-US")} B of internal DRAM retained while this screen is up `
    + `(${nodes.toLocaleString("en-US")} JSON values at 44 B, ${strings.toLocaleString("en-US")} string copies, and `
    + `${verbatim}) - ${share}, `
    + `and ${ratio.toFixed(1)} B per byte sent against the `
    + `${DRAM_PER_DOC_BYTE.toFixed(1)} measured on documents of ordinary `
    + `density [qemu esp32c3]`;
  if (ceiling && b > ceiling) {
    problems.push(["budget", `${detail}. The device lends a document ${ceiling.toLocaleString("en-US")} B.`]);
  } else if (b > lo / 2) {
    problems.push(["warn", `${detail}. Half the free internal DRAM is a `
      + `lot for one screen, and the renderer holds it until the next render.`]);
  } else {
    problems.push(["info", detail]);
  }
}

// --- fastpath -------------------------------------------------------------

const FAST_ENTRIES = 32;
const PATCH_IR = 30218;
const REBUILD_IR = 7332335;

function bound(v) {
  if (v && typeof v === "object" && typeof v.$ === "string") return !v.$.startsWith(".");
  return !!(v && typeof v === "object" && typeof v.expr === "string");
}

// An `expr` naming no state: a `rotate` of this kind is computed at build and records nothing.
function constantExpr(v) { return typeof v.expr === "string" && exprNames(v.expr).size === 0; }

// Bound properties one node records.
function patchableOf(n) {
  return ["text", "value", "disabled", "h", "rotate"]
    .filter((k) => bound(n[k]) && !(k === "rotate" && constantExpr(n[k]))).length;
}

export function fastpathVerdict(doc) {
  const blockers = [];
  let patchable = 0;
  const conditions = [];
  let conditionWeight = 0;
  if (doc.layers && doc.layers.length) {
    blockers.push("it has `layers` — a layer's widgets live on "
      + "lv_layer_top() and are torn down by layers_clear(), "
      + "so the recorded table cannot promise they are still there");
  }
  for (const [path, n, mult] of walkDocRepeatMult(doc)) {
    if ("each" in n) {
      blockers.push(`${path} is an \`each\` — its items are realised and `
        + `recycled by virt_resync() long after the build `
        + `returned, so no recorded pointer into one stays valid`);
    }
    for (const [trig, act] of Object.entries(n.on || {})) {
      if (act && typeof act === "object" && bound(act.emit)) {
        blockers.push(`${path}: \`on.${trig}.emit\` is bound out of the `
          + `state — the tap callback holds a pointer INTO `
          + `the state, and a patch adopts a new one`);
      }
    }
    patchable += mult * patchableOf(n);
    if (bound(n.hidden)) { conditions.push(`${path}: a bound \`hidden\``); conditionWeight += mult; }
    for (const cond of styleConditions(n)) { conditions.push(`${path}: a conditional style on \`${cond.$}\``); conditionWeight += mult; }
  }
  patchable += conditionWeight;
  if (patchable > FAST_ENTRIES) {
    blockers.push(`${patchable} bound properties, and the renderer records `
      + `${FAST_ENTRIES} — past that it stops recording rather `
      + `than record a prefix and patch half a screen`);
  }
  return [blockers, patchable, conditions];
}

export function checkFastpath(doc, problems) {
  const [blockers, patchable, conditions] = fastpathVerdict(doc);
  if (blockers.length) {
    problems.push(["warn", `every state change on this document rebuilds `
      + `the whole tree (${REBUILD_IR.toLocaleString("en-US")} Ir on a `
      + `51-widget screen against ${PATCH_IR.toLocaleString("en-US")} for a `
      + `patched render [host, real LVGL, callgrind]): ${blockers.join("; ")}`]);
    return;
  }
  problems.push(["info", `a value-only state change patches: ${patchable} `
    + `bound propert(ies) recorded of ${FAST_ENTRIES} `
    + `(${PATCH_IR.toLocaleString("en-US")} Ir against ${REBUILD_IR.toLocaleString("en-US")} for a `
    + `rebuild, 51-widget screen [host])`]);
  if (conditions.length) {
    problems.push(["info", `${conditions.length} of those ${patchable} are `
      + `structural, so the render where one flips `
      + `pays the full rebuild: ${conditions.slice(0, 4).join("; ")}${conditions.length > 4 ? " …" : ""}`]);
  }
}

// --- each shape -----------------------------------------------------------

const EACH_POOL_CROSSOVER = 6;
const EACH_IR_CROSSOVER = 5;
const EACH_HEAP_CROSSOVER = 2;
const EACH_BELOW_POOL_B = 2424;
const EACH_BELOW_IR = 629694;

function shape(node) {
  const kids = node.children || [];
  return JSON.stringify([node.t, Object.keys(node).filter((k) => !["children", "id"].includes(k)).sort(), kids.map(shape)]);
}

function identicalRuns(kids) {
  const runs = [];
  let cur = [];
  let curShape = null;
  kids.forEach((k, i) => {
    const s = shape(k);
    if (cur.length && s === curShape) { cur.push(i); }
    else {
      if (cur.length >= EACH_POOL_CROSSOVER) runs.push(cur);
      cur = [i]; curShape = s;
    }
  });
  if (cur.length >= EACH_POOL_CROSSOVER) runs.push(cur);
  return runs;
}

function leaves(node, path = [], out = {}) {
  function walkV(v, p) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const k of Object.keys(v).sort()) walkV(v[k], [...p, k]);
    } else if (Array.isArray(v)) {
      v.forEach((x, i) => walkV(x, [...p, i]));
    } else {
      out[p.join("")] = v;
    }
  }
  walkV(node, path);
  return out;
}

function structureCost(rows) {
  let whole = countValues(rows[0]) * tlsfBlock(CJSON_NODE_BYTES)
    + countStrings(rows[0]).reduce((s, n) => s + tlsfBlock(n + 2), 0);
  const per = rows.map((r) => leaves(r));
  const differing = Object.keys(per[0]).filter((p) => per.slice(1).some((q) => q[p] !== per[0][p]));
  for (const p of differing) {
    const v = per[0][p];
    whole -= tlsfBlock(CJSON_NODE_BYTES);
    if (typeof v === "string") whole -= tlsfBlock(v.length + 2);
  }
  return Math.max(whole, 0);
}

export function checkEachShape(doc, problems, state = null) {
  for (const [path, n] of walkDoc(doc)) {
    if (!("each" in n)) continue;
    const each = n.each;
    let known = null;
    if (state != null) {
      const arr = state[each.$];
      if (Array.isArray(arr)) known = arr.length;
    }
    const cap = each.max ?? 16;
    const rows = known != null ? Math.min(known, cap) : cap;
    const how = known != null ? "the state has" : "`max` caps this list at";
    if (rows < EACH_POOL_CROSSOVER) {
      problems.push(["warn",
        `${path}: ${how} ${rows} row(s), below the pool crossover of `
        + `${EACH_POOL_CROSSOVER} and the instruction crossover of `
        + `${EACH_IR_CROSSOVER}. An \`each\` here costs `
        + `+${EACH_BELOW_POOL_B.toLocaleString("en-US")} B of LVGL pool at N=4 — one hidden `
        + `template row nobody sees, resident for the life of the screen `
        + `— and +${EACH_BELOW_IR.toLocaleString("en-US")} Ir a render [host, real LVGL]. It `
        + `buys back general heap, which is on its side above `
        + `N=${EACH_HEAP_CROSSOVER}: the two four-row fixtures in `
        + `lumilang/fixtures/ measure +1,920 B of pool against −5,441 B of `
        + `heap, on byte-identical framebuffers. So below six rows an `
        + `\`each\` mostly MOVES internal DRAM between arenas.`]);
      problems.push(["warn",
        `${path}: and what settles it is neither arena but the state `
        + `fast path — an \`each\` is fallback 4, so this whole document `
        + `rebuilds on every state change. That is what a short fixed `
        + `list gives up for two kilobytes of arena. If its `
        + `length varies, keep the \`each\`: a literal list cannot express `
        + `a changing length, and a changing length rebuilds either way.`]);
    }
  }

  for (const [path, n] of walkDoc(doc)) {
    const kids = n.children || [];
    if ("each" in n || kids.length < EACH_POOL_CROSSOVER) continue;
    for (const run of identicalRuns(kids)) {
      const first = run[0];
      const last = run[run.length - 1];
      const rows = run.map((i) => kids[i]);
      const perRow = structureCost(rows);
      const saved = perRow * (run.length - 1);
      const pool = (n.wrap || "cols" in n) ? "" :
        " The LVGL pool follows only where the container realises a "
        + "window rather than a wrapped page — there, the same sweep "
        + "puts virtualisation 912 B ahead at N=6 and 49,072 B at N=35 "
        + "[host, real LVGL].";
      problems.push(["warn",
        `${path}/${first}..${last}: ${run.length} siblings with identical `
        + `structure, written out. Written once as an \`each\` template `
        + `over a state array, the ${run.length - 1} repeats of the row's `
        + `*structure* stop being parsed: ${saved.toLocaleString("en-US")} B of internal DRAM `
        + `here, at this target's allocator. What the rows SAY is charged `
        + `either way — on \`list/50\` 102 of 137 retained cJSON nodes are `
        + `the state array, not the document [host] — so this figure is `
        + `the structure and not the content.${pool}`]);
    }
  }
}

// --- font roles ---------------------------------------------------------

const DIGIT_ONLY_ROLES = { display: ["hearth_display_62", 10091], numeral: ["hearth_numeral_44", 5407] };
const DIGIT_GLYPHS = new Set("0123456789:.,-–°%+ ".split(""));
const ICON_ROLES = { icon: "icons_regular_24", icon_fill: "icons_fill_24" };
const ICON_FLASH_B = 27565;

export function checkFontRoles(doc, problems) {
  const styles = doc.styles || {};
  const roles = {};
  for (const [name, st] of Object.entries(styles)) {
    if (st && typeof st === "object" && typeof st.font === "string") roles[name] = st.font;
  }
  const named = new Set();
  for (const [path, n] of walkDoc(doc)) {
    const refs = styleRefs(n).filter((r) => r in roles);
    if (!refs.length) continue;
    const role = roles[refs[refs.length - 1]];
    named.add(role);
    if (role in DIGIT_ONLY_ROLES && typeof n.text === "string") {
      const bad = [...new Set(n.text.split(""))].filter((c) => !DIGIT_GLYPHS.has(c)).sort();
      if (bad.length) {
        const [face] = DIGIT_ONLY_ROLES[role];
        problems.push(["warn",
          `${path}: \`${bad.join("")}\` in text drawn at role '${role}'. `
          + `${face} carries 20 glyphs — digits and punctuation — and `
          + `nothing else, so every one of those characters falls back `
          + `to montserrat_14 and renders at 14 px inside the role's `
          + `own line [esp32s3, from the face's cmap]`]);
      }
    }
  }
  for (const role of [...named].filter((r) => r in ICON_ROLES).sort()) {
    problems.push(["info",
      `role '${role}' is named, so ${ICON_ROLES[role]} is linked. The two `
      + `icon faces are ${ICON_FLASH_B.toLocaleString("en-US")} B of flash that nothing else in `
      + `the image reaches — they are absent from ROLE_LADDER, so a `
      + `document naming them is the only path in — and their 70 glyphs are `
      + `Phosphor PUA codepoints whose name table is not in this repository `
      + `[esp32s3 link]`]);
  }
}

// --- arcs -----------------------------------------------------------------

const ARC_KEYS = ["arc_color", "arc_bg", "arc_w", "arc_from", "arc_to", "arc_knob", "arc_mode"];

function styleNames(ref, depth = 0) {
  const out = [];
  if (depth > 8) return out;
  if (typeof ref === "string") out.push(ref);
  else if (Array.isArray(ref)) ref.forEach((r) => out.push(...styleNames(r, depth + 1)));
  else if (ref && typeof ref === "object") {
    for (const k of ["then", "else"]) out.push(...styleNames(ref[k], depth + 1));
  }
  return out;
}

function nodeStyleNames(n) {
  const names = new Set(styleNames(n.s));
  for (const patch of Object.values(n.when || {})) {
    if (patch && typeof patch === "object") styleNames(patch.s).forEach((x) => names.add(x));
  }
  return names;
}

function classesOf(doc, ...kinds) {
  const names = new Set();
  for (const [, n] of walkDoc(doc)) {
    if (!kinds.includes(n.t)) continue;
    nodeStyleNames(n).forEach((x) => names.add(x));
  }
  return names;
}

function checkArcSweep(name, body, problems) {
  const blocks = [["", body]];
  for (const [cond, patch] of Object.entries(body.when || {})) {
    if (patch && typeof patch === "object") blocks.push([` when ${cond}`, patch]);
  }
  for (const [where, block] of blocks) {
    const hasFrom = "arc_from" in block;
    const hasTo = "arc_to" in block;
    if (hasFrom === hasTo) continue;
    const one = hasFrom ? "arc_from" : "arc_to";
    const other = hasFrom ? "arc_to" : "arc_from";
    problems.push(["warn", `style '${name}'${where}: \`${one}\` `
      + `without \`${other}\` leaves the other end of `
      + `the sweep at the device default, which is `
      + `LVGL's 135-to-45 gauge. Write both; equal `
      + `values are the full circle`]);
  }
}

export function checkArc(doc, problems) {
  const arcClasses = classesOf(doc, "arc");
  for (const [name, body] of Object.entries(doc.styles || {})) {
    checkArcSweep(name, body, problems);
    if (ARC_KEYS.some((k) => k in body) && !arcClasses.has(name)) {
      problems.push(["info", `style '${name}' carries arc keys and no arc references it`]);
    }
  }
}

// --- repeat (UI-51) -----------------------------------------------------

export function checkRepeat(doc, problems) {
  function walkR(node, path, inRepeat, inEach) {
    const hasRepeat = nodeRepeatCount(node) !== null;
    // schemacheck.js checks types, not ranges: $defs/node_repeat's count, restated.
    if (node.t === "repeat" && !(hasRepeat && node.count <= 16)) {
      problems.push(["schema", `${path}: a repeat's count is a literal 0..16`]);
    }
    if (hasRepeat && (inRepeat || inEach)) {
      const where = inRepeat ? "another repeat" : "an each container's row template";
      problems.push(["schema", `${path}: a repeat nested inside ${where} is refused`]);
    }
    const childInEach = inEach || (node.each && typeof node.each === "object");
    (node.children || []).forEach((child, i) => walkR(child, `${path}/${i}`, inRepeat || hasRepeat, childInEach));
  }
  for (const [path, root] of roots(doc)) {
    if (root.t === "repeat") problems.push(["schema", `${path}: a repeat has no parent to expand into`]);
    walkR(root, path, false, false);
  }
}

// --- at (UI-51) ----------------------------------------------------------------

// lumilangcheck.py's _hugs(): stated `hug`, or unstated where the default is content.
function hugs(node, parent, axis) {
  if (axis in node) return node[axis] === "hug";
  const kind = parent ? parent.t : null;
  return kind === "row" ? axis === "w" : kind === "col" ? axis === "h" : kind === "box";
}

function checkAtOne(path, n, parent, inRepeat, problems) {
  if (!parent || parent.t !== "box") {
    problems.push(["schema", `${path}: \`at\` places a widget inside a box, and this one sits in ${parent ? parent.t : "no parent"}`]);
    return;
  }
  const allowed = new Set(inRepeat ? ["i", "total"] : []);
  for (const [axis, coord] of Object.entries(positionCoords(n.at))) {
    if (!(coord && typeof coord === "object" && typeof coord.expr === "string")) continue;
    checkExpr(coord.expr, `${path}.at.${axis}`, problems);
    const names = [...new Set([...coord.expr.matchAll(_EXPR_IDENT_RE)].map((m) => m[0]))]
      .filter((x) => !_EXPR_FUNCS.has(x) && !allowed.has(x)).sort();
    for (const name of names) {
      problems.push(["schema", `${path}: \`at.${axis}\` reads '${name}' - \`at\` is evaluated once, `
        + "at build, from `i`/`total` and arithmetic"]);
    }
  }
}

// lumilangcheck.py's check_at(), the same verdicts. @req UI-51
export function checkAt(doc, problems) {
  const seen = new Map(), kids = new Map();
  function walkA(node, path, parent, inRepeat) {
    seen.set(node, [path, parent]);
    if ("at" in node) checkAtOne(path, node, parent, inRepeat, problems);
    const isRepeat = nodeRepeatCount(node) !== null;
    if (parent && !isRepeat) kids.set(parent, [...(kids.get(parent) || []), "at" in node]);
    (node.children || []).forEach((child, i) => walkA(child, `${path}/${i}`, isRepeat ? parent : node, inRepeat || isRepeat));
  }
  for (const [path, root] of roots(doc)) walkA(root, path, null, false);
  for (const [box, flags] of kids) {
    const [path, parent] = seen.get(box);
    if (box.t === "box" && flags.every(Boolean) && (hugs(box, parent, "w") || hugs(box, parent, "h"))) {
      problems.push(["warn", `${path}: this box hugs and holds only \`at\` children, which take `
        + "no space - it is as small as its padding and they all sit at its centre"]);
    }
  }
}

// --- lines --------------------------------------------------------------

const LINE_KEYS = ["line_color", "line_w", "fill_color"];
const SHAPES = ["line", "polygon"];
const LINE_SHAPES = ["points", "needle", "ticks"];

function checkLineShapes(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    if (n.t !== "line") continue;
    const stated = LINE_SHAPES.filter((k) => k in n);
    if (stated.length > 1) {
      const [winner, ...losers] = stated;
      const named = stated.length === 2
        ? `both \`${stated[0]}\` and \`${stated[1]}\``
        : `${stated.slice(0, -1).map((k) => `\`${k}\``).join(", ")} and \`${stated[stated.length - 1]}\``;
      const verb = losers.length === 1 ? "is" : "are";
      const losersNamed = losers.map((k) => `\`${k}\``).join(" and ");
      problems.push(["warn", `${path}: a line carries ${named} - `
        + `\`${winner}\` wins, ${losersNamed} ${verb} silently unused`]);
    }
  }
}

function checkLineStyleRefs(doc, problems) {
  const lineClasses = new Set();
  for (const [, n] of walkDoc(doc)) {
    if (!SHAPES.includes(n.t)) continue;
    styleNames(n.s).forEach((x) => lineClasses.add(x));
    for (const patch of Object.values(n.when || {})) {
      if (patch && typeof patch === "object") styleNames(patch.s).forEach((x) => lineClasses.add(x));
    }
  }
  for (const [name, body] of Object.entries(doc.styles || {})) {
    if (LINE_KEYS.some((k) => k in body) && !lineClasses.has(name)) {
      problems.push(["info", `style '${name}' carries line keys and no line references it`]);
    }
  }
}

const LUMILANG_POINTS_MAX_EXPANDED = 16;

// A position's coordinates by name: [x, y], {x, y} or {radius, angle}. @req UI-50
function positionCoords(item) {
  if (Array.isArray(item)) return Object.fromEntries(item.slice(0, 2).map((c, j) => [["x", "y"][j], c]));
  if (item && typeof item === "object" && !("each" in item)) {
    return Object.fromEntries(["x", "y", "radius", "angle"].filter((k) => k in item).map((k) => [k, item[k]]));
  }
  return {};
}

function linePtItemCount(item) {
  if (Object.keys(positionCoords(item)).length) return 1;
  if (item && typeof item === "object" && item.each && typeof item.each === "object") {
    const count = item.each.count ?? 1;
    return (Number.isInteger(count) && count >= 1) ? count : 1;
  }
  return 0;
}

function lineStyleHas(doc, n, key) {
  const styles = doc.styles || {};
  const names = nodeStyleNames(n);
  return [...names].some((nm) => styles[nm] && typeof styles[nm] === "object" && key in styles[nm]);
}

// schemacheck.js checks a node's own properties only; $defs/position, restated. @req UI-50
function checkPositionShape(path, i, item, problems) {
  const c = positionCoords(item);
  const cart = "x" in c && "y" in c, polar = "radius" in c && "angle" in c;
  if (!Array.isArray(item) && cart === polar) {
    problems.push(["schema", `${path}.points[${i}]: a position is {x, y} or {radius, angle}, exactly one`]);
  } else if (typeof c.radius === "number" && !(c.radius >= 0 && c.radius <= 50)) {
    problems.push(["schema", `${path}.points[${i}].radius: ${c.radius} is outside 0..50`]);
  }
}

function checkPointsItemExpr(path, i, item, problems) {
  if (Object.keys(positionCoords(item)).length) checkPositionShape(path, i, item, problems);
  const coords = Object.entries(positionCoords(item));
  for (const [j, coord] of coords) {
    if (coord && typeof coord === "object" && "expr" in coord) {
      checkPointsExpr(coord.expr, `${path}.points[${i}].${j}`, problems);
    }
  }
  if (!coords.length && item && typeof item === "object" && item.each && typeof item.each === "object") {
    for (const axis of ["x", "y"]) {
      const coord = item.each[axis];
      if (coord && typeof coord === "object" && "expr" in coord) {
        checkPointsExpr(coord.expr, `${path}.points[${i}].each.${axis}`, problems);
      }
    }
  }
}

function checkEachProgressPeriod(path, i, each, problems) {
  const period = each.period;
  for (const axis of ["x", "y"]) {
    const coord = each[axis];
    if (!(coord && typeof coord === "object" && typeof coord.expr === "string")) continue;
    let names;
    try {
      const p = pointsExprDesugar(coord.expr);
      names = exprNames(p);
      exprNodeCount(p); // must parse cleanly, same as points_expr_names()'s own p.parse()
    } catch (e) {
      if (e instanceof ExprError) continue;
      throw e;
    }
    if (names.has("progress") && !period) {
      problems.push(["schema", `${path}.points[${i}].each.${axis}: `
        + `references 'progress' but this `
        + `'each' block states no 'period' - `
        + `renders frozen at progress=0`]);
    }
  }
}

function checkLinePointsExpr(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    if (!SHAPES.includes(n.t)) continue;
    const pts = n.points;
    if (!Array.isArray(pts)) continue;
    let total = 0;
    pts.forEach((item, i) => {
      total += linePtItemCount(item);
      checkPointsItemExpr(path, i, item, problems);
      if (item && typeof item === "object" && item.each && typeof item.each === "object") {
        checkEachProgressPeriod(path, i, item.each, problems);
      }
    });
    const least = n.t === "polygon" ? 3 : 2;
    if (total < least) {
      problems.push(["schema", `${path}: points expands to ${total} vertex(es) - a ${n.t} needs at least ${least}`]);
    }
    if (total > LUMILANG_POINTS_MAX_EXPANDED) {
      problems.push(["budget", `${path}: points expands to ${total} vertices, exceeds the cap of ${LUMILANG_POINTS_MAX_EXPANDED}`]);
    }
    if (n.t === "line" && lineStyleHas(doc, n, "fill_color")) {
      problems.push(["warn", `${path}: \`fill_color\` resolves on this `
        + `line, which is an open stroke and never `
        + `fills - a closed, filled shape is a `
        + `\`polygon\` (UI-50)`]);
    }
  }
}

// lumilangcheck.py's _check_shape_size(). @req UI-50
function checkShapeSize(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    if (!SHAPES.includes(n.t)) continue;
    for (const axis of ["w", "h"]) {
      if (n[axis] === "hug") {
        problems.push(["schema", `${path}: a ${n.t} has no content to hug - `
          + `\`${axis}\` is pixels, millimetres, \`fill\` or a percentage`]);
      }
    }
  }
}

export function checkLine(doc, problems) {
  checkShapeSize(doc, problems);
  checkLineShapes(doc, problems);
  checkLineStyleRefs(doc, problems);
  checkLinePointsExpr(doc, problems);
}

// --- gradients --------------------------------------------------------------

export function checkGrad(doc, problems) {
  const fillClasses = classesOf(doc, "bar", "slider");
  for (const [name, body] of Object.entries(doc.styles || {})) {
    if ("bg_axis" in body && !("bg_to" in body)) {
      problems.push(["warn", `style '${name}' sets \`bg_axis\` and no `
        + `\`bg_to\`: an axis with no far stop is `
        + `not a gradient and nothing is drawn`]);
    }
    if ("bg_to" in body && !("bg" in body) && !fillClasses.has(name)) {
      problems.push(["warn", `style '${name}' sets \`bg_to\` and no `
        + `\`bg\`: outside a \`bar\` or \`slider\` the `
        + `near stop is \`bg\`, so this ramp has `
        + `only one end`]);
    }
  }
}

// --- h and rotate expr (UI-41/UI-50/UI-51) ---------------------------------

const H_EXPR_REFUSED_NAMES = new Set([...RESERVED_EXPR_NAMES, "tick", "i", "total"]);

function checkHExprOne(path, h, problems, inRepeat = false, prop = "h") {
  checkExpr(h.expr, path, problems);
  const refused = inRepeat
    ? new Set([...H_EXPR_REFUSED_NAMES].filter((n) => n !== "i" && n !== "total"))
    : H_EXPR_REFUSED_NAMES;
  const found = new Set([...h.expr.matchAll(_EXPR_IDENT_RE)].map((m) => m[0]));
  for (const name of [...found].filter((n) => refused.has(n)).sort()) {
    problems.push(["schema", `${path}: bound '${prop}' expression references `
      + `'${name}', which has no per-frame or `
      + `resize trigger there - it would render `
      + `frozen between state changes`]);
  }
}

export function checkHExpr(doc, problems) {
  for (const [path, n, inRepeat] of walkDocRepeatAware(doc)) {
    for (const prop of ["h", "rotate"]) {
      const v = n[prop];
      if (v && typeof v === "object" && typeof v.expr === "string") {
        checkHExprOne(path, v, problems, inRepeat, prop);
      }
    }
  }
}

// --- ease (UI-49) ------------------------------------------------------------

const EASE_SLOTS = 16;
const EASE_PROPS = lumilangSchema.$defs.ease.oneOf[1].properties;

/* schemacheck.js validates a node's own properties, not inside a binding. */
function easeShapeOk(e) {
  if (e === "follow") return true;
  if (typeof e !== "object" || e === null || Array.isArray(e)) return false;
  return Object.entries(e).every(([k, v]) => (k === "curve" ? EASE_PROPS.curve.enum.includes(v)
    : k === "ms" && Number.isInteger(v) && v >= EASE_PROPS.ms.minimum && v <= EASE_PROPS.ms.maximum));
}

function eased(v, keys, parent, mult, out) {
  if (Array.isArray(v)) {
    v.forEach((x, i) => eased(x, [...keys, i], parent, mult, out));
    return;
  }
  if (typeof v !== "object" || v === null) return;
  if ("ease" in v && ("$" in v || "expr" in v)) {
    out.push([keys, parent, mult, v]);
    return;
  }
  if ("t" in v) mult *= nodeRepeatCount(v) || 1;
  for (const [k, x] of Object.entries(v)) eased(x, [...keys, k], v, mult, out);
}

function easeSlots(keys, parent, mult) {
  const key = keys[keys.length - 1];
  if (keys[keys.length - 2] === "binding" || key === "h" || key === "rotate") return mult;
  if (key === "value" && ("t" in parent || keys[keys.length - 2] === "needle")) return 1;
  return null;
}

// lumilangcheck.py's check_ease(), the same verdicts. @req UI-49
export function checkEase(doc, problems) {
  const found = [];
  let slots = 0;
  for (const [path, root] of roots(doc)) eased(root, [path], {}, 1, found);
  for (const [keys, parent, mult, binding] of found) {
    const where = keys.join("/");
    const key = keys[keys.length - 1];
    const n = easeSlots(keys, parent, mult);
    if (!easeShapeOk(binding.ease)) {
      problems.push(["schema", `${where}: \`ease\` is "follow" or {curve, ms}, the curve one of `
        + `${EASE_PROPS.curve.enum.join(", ")} and ms 0..${EASE_PROPS.ms.maximum}`]);
      continue;
    }
    if (n === null) {
      problems.push(["ease", `${where}: \`ease\` on \`${key}\` - only a \`value\`, `
        + "an `h`, a `rotate` or a repeat's `binding` entry sweeps (UI-49)"]);
      continue;
    }
    slots += n;
    if (key === "h") {
      problems.push(["warn", `${where}: an eased \`h\` relayouts its parent on every `
        + "frame of the sweep; ease a `value` or a line's points "
        + "where the design allows (UI-49)"]);
    }
  }
  if (slots > EASE_SLOTS) {
    problems.push(["warn", `${slots} eased binding slots, and the renderer eases `
      + `${EASE_SLOTS} - the rest snap (UI-49)`]);
  } else if (slots) {
    problems.push(["info", `${slots} eased binding slot(s) of ${EASE_SLOTS}`]);
  }
}

// --- layers -----------------------------------------------------------------

export function checkLayers(doc, problems) {
  (doc.layers || []).forEach((layer, i) => {
    const where = `layers/${i}`;
    const dismiss = layer.dismiss ?? "tap-outside";
    const hasTap = [...walk(layer.root)].some(([, n]) => "tap" in (n.on || {}));
    if (dismiss === "button" && !hasTap) {
      problems.push(["layer", `${where}: dismiss is 'button' and nothing inside emits on tap`]);
    }
    if (dismiss === "tap-outside" && !("dismiss" in (layer.on || {}))) {
      problems.push(["layer", `${where}: dismiss is 'tap-outside' and there is no on.dismiss to emit`]);
    }
    if (!(layer.hidden && typeof layer.hidden === "object")) {
      problems.push(["info", `${where}: 'hidden' is not bound, so this layer is always ${layer.hidden ? "hidden" : "shown"}`]);
    }
  });
}

// --- entry point ------------------------------------------------------------

/** Runs every ported check against `doc` (parsed) in lumilangcheck.py's own
 * main() order, except check_schema (see the file header). `opts`:
 * `manifest`, `state` (parsed), `docText`, `stateText`, `still`, `schema`
 * (lumilang.schema.json, parsed - needed by checkStyleDup's class_keys()). */
export function check(doc, opts = {}) {
  const problems = [];
  checkSchema(doc, problems);
  if (problems.some(([kind]) => kind === "schema")) return problems;
  checkDepth(doc, problems);
  checkIds(doc, problems);
  checkArc(doc, problems);
  checkLine(doc, problems);
  checkHExpr(doc, problems);
  checkEase(doc, problems);
  checkRepeat(doc, problems);
  checkAt(doc, problems);
  checkGrad(doc, problems);
  checkRoute(doc, problems);
  checkLayers(doc, problems);
  checkPercent(doc, problems);
  checkGrowAxis(doc, problems);
  checkGrid(doc, problems);
  checkStyleDup(doc, problems);
  const state = opts.state ?? null;
  checkEachShape(doc, problems, state);
  checkFontRoles(doc, problems);
  checkFastpath(doc, problems);
  checkBindings(doc, state, problems);
  const man = opts.manifest ?? null;
  checkMotion(doc, man, problems, opts.still ?? false);
  if (man) {
    checkCapability(doc, man, problems);
    checkBudget(doc, man, problems);
  } else {
    problems.push(["info", "no manifest given — capability and budget unchecked"]);
  }
  if (opts.docText) checkDocCost(doc, problems, opts.docText, opts.stateText ?? null, man);
  return problems;
}

// --- report / CLI ------------------------------------------------------

function report(problems) {
  const fatal = problems.filter(([kind]) => kind !== "info" && kind !== "warn");
  for (const [kind, msg] of problems) {
    const mark = kind === "info" ? "  ok  " : kind === "warn" ? " WARN " : " FAIL ";
    console.log(`[${mark}] ${kind.padEnd(11)} ${msg}`);
  }
  console.log();
  if (fatal.length) {
    console.log(`refused — ${fatal.length} problem(s); this document is not safe to send`);
    return 1;
  }
  console.log("accepted — safe to send to this device");
  return 0;
}

/** `node lumilang/lumilangcheck.js <document> [--manifest <path>] [--state
 * <path>] [--still]` - the real standalone entry point (a remark of the owner that is not kept). Mirrors
 * lumilangcheck.py's own main()/report(): schema failure refuses before
 * anything else runs. */
async function main(argv) {
  const args = { manifest: null, state: null, still: false, document: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--manifest") args.manifest = argv[++i];
    else if (a === "--state") args.state = argv[++i];
    else if (a === "--still") args.still = true;
    else if (!args.document) args.document = a;
    else { console.error(`lumilangcheck: unrecognized argument '${a}'`); return 2; }
  }
  if (!args.document) { console.error("lumilangcheck: a document path is required"); return 2; }

  const fs = await import("node:fs");
  const docText = fs.readFileSync(args.document, "utf8");
  const stateText = args.state ? fs.readFileSync(args.state, "utf8") : null;
  const doc = JSON.parse(docText);
  const manifest = args.manifest ? JSON.parse(fs.readFileSync(args.manifest, "utf8")) : null;
  const state = stateText != null ? JSON.parse(stateText) : null;

  const problems = check(doc, { manifest, state, docText, stateText, still: args.still });
  return report(problems);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
