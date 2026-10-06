/* lumilangcheck: refuses a LumiLang document the panel would refuse or draw wrong,
 * before it is sent. `check()` returns structured findings; cli.js prints them
 * and @lumilang/lsp places them. test_lumilangcheck.mjs holds each rule. */
import { EXPR_BUILTINS, EXPR_CONTEXTS, isExprFunc, isRuleName, lexExpr, scanExpr } from "./lumiexpr.js";
import { ARC_KEYS, DEVICE_CLASSES, LAYOUT_KEYS, LINE_KEYS } from "./lumilangnames.js";
import { hitBytes, hitFaults } from "./hitshape.js";
import { classConditions, componentTrees, docExprs, dropNotes, indexNames, ownClasses, positionCoords, roots, swipeSetExprs, walk, walkDoc } from "./lumilangwalk.js";
import { MAX_DEPTH, PLACEMENT, componentOf, expand, isParamRef } from "./lumilangexpand.js";
import { init, schemaErrors } from "./schemacheck.js";
import { resolve } from "./lumilanglib.js";
import { iconIndex, iconVerdicts, isLink } from "./icons.js";
import { ACTION_KEYS, LOOK_PROPS, TIMING_KEYS, collapsesInto, lookProps, looksOf, repeats, whileCondition } from "./looks.js";
import { lumilangSchema, globalsData, motionData, routeData, themeContract } from "#data";
import { explainTokens, schemaFor } from "./themecontract.js";

export { lumilangSchema, globalsData, motionData, themeContract };

init(lumilangSchema);

// panel/main/luminode.h's, restated; test_lumilang.py holds the two equal.
export const LUMINODE_MAX_DEPTH = 32;
/** lumilang.h's LUMILANG_MAX_DEPTH: widget levels a build may nest, an instance one and its definition's root
 * another, as lumilang_budget.inc's cost_walk() counts them; the panel refuses deeper with F108 (DEV-21). */
export const LUMILANG_MAX_DEPTH = 14;
export const MAX_ROUTES = routeData.max_routes;
// panel/main/lumilang_shapes.inc's LUMILANG_SHAPES_MAX, restated; test_lumilang.py holds the two equal.
export const SHAPES_MAX = 1024;

// --- findings ---------------------------------------------------------------

/* A finding: `severity` error, warning or info; `rule` the check; `message`;
 * `where` what the CLI prints before it, or null. For an editor: `path` (a
 * node path or a JSON pointer), `property` (JSON segments below it) and
 * `token` ({at, end} inside that property's `expr`), or the `style` or
 * `state` key it names; `related` a second place, `data` what a fix needs. */
function finding(severity, rule, loc, message, extra = {}) {
  const f = { severity, rule, where: loc.where ?? null, message };
  for (const k of ["path", "property", "token", "style", "state"]) if (loc[k] !== undefined) f[k] = loc[k];
  return Object.assign(f, extra);
}
const err = (rule, loc, message, extra) => finding("error", rule, loc, message, extra);
const warn = (rule, loc, message, extra) => finding("warning", rule, loc, message, extra);
const info = (rule, loc, message, extra) => finding("info", rule, loc, message, extra);

/** A node path (or pointer), printed as the CLI's location. */
const here = (path, more = {}) => ({ path, where: path, ...more });

/* A class by name; an inline `style` is the class `<node path>/style` (UI-52),
 * named in a finding by its node, the way every other finding names a place. */
function styleLoc(name, rest) {
  if (name.endsWith("/style")) {
    const node = name.slice(0, -"/style".length);
    return [{ path: node, property: ["style"], where: `${node}.style` }, rest.replace(/^:? */, "")];
  }
  return [{ style: name }, `style '${name}'${rest}`];
}
function styleFinding(make, rule, name, rest) {
  const [loc, message] = styleLoc(name, rest);
  return make(rule, loc, message);
}

/** The CLI's word for a finding: its rule when it refuses, else warn or info. */
export const label = (f) => (f.severity === "error" ? f.rule : f.severity === "warning" ? "warn" : "info");
/** The CLI's line for a finding. */
export const line = (f) => (f.where ? `${f.where}: ${f.message}` : f.message);

// --- motion (lumilang/motion.py) --------------------------------------------

const CAP_MS = motionData.transition_cap_ms;
function animates(display) { return !!motionData.classes[display].animate; }
function ambientKinds(display) {
  return animates(display) ? Object.keys(motionData.ambient).filter((k) => k !== "_") : [];
}

const MOTION_CURVES = motionData.curves;
const MOTION_ROLES = Object.keys(motionData.roles).filter((k) => k !== "_");
const MOTION_CLASSES = Object.keys(motionData.classes).filter((k) => k !== "_");
const FOLLOW = motionData.roles.follow;
const REVEAL = motionData.reveal;
const FLOW_LOOP = motionData.ambient.flow.loop_ms;
const MOTION_STILL = [0, "step_end"];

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
  if (motionData.roles.history.ms !== 0 || motionData.roles.history.curve !== "step_end") {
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

/** motion.json's own invariants - mirrors `python3 motion.py check`; not a document check. */
export function checkMotionModel() {
  return [...checkMotionRoles(), ...checkMotionStillClasses(), ...checkWhileSchema()];
}

/* The schema's `while` states motion.json's numbers, which are the ones the renderer is held to. @req UI-66 */
function checkWhileSchema() {
  const D = lumilangSchema.$defs, bad = [];
  if (!D.look_duration.anyOf.every((b) => (b.items ?? b).maximum === motionData.ease_cap_ms)) bad.push(`look duration max is not ease_cap_ms (${motionData.ease_cap_ms})`);
  const looks = Object.keys(D).filter((k) => k.startsWith("look_") && k !== "look_duration").map((k) => k.slice(5));
  if (JSON.stringify(looks) !== JSON.stringify(motionData.while.props)) bad.push("the schema's look properties are not while.props");
  for (const e of D.while_entry.oneOf) {
    const keys = Object.keys(e.properties).filter((k) => motionData.while.props.includes(k));
    if (JSON.stringify(keys) !== JSON.stringify(motionData.while.props)) bad.push("a while entry does not take every while.props");
  }
  return bad;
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

// A `repeat` node's literal count (UI-51), or null for any other node.
function nodeRepeatCount(node) {
  if (node.type !== "repeat") return null;
  const c = node.count;
  return (Number.isInteger(c) && c >= 0) ? c : null;
}

// How many times a node's subtree is built: a repeat's count (0 is none), an
// `each` its limit (the schema's default 16), else once. @req UI-49 @req UI-66
function nodeCopies(node) {
  const c = nodeRepeatCount(node);
  if (c !== null) return c;
  return node.each ? (node.each.limit ?? 16) : 1;
}

/* Every object under `v` with the copies it is built in; `visit` true stops the descent. */
function walkCopies(v, keys, parent, mult, visit) {
  if (Array.isArray(v)) {
    v.forEach((x, i) => walkCopies(x, [...keys, i], parent, mult, visit));
    return;
  }
  if (typeof v !== "object" || v === null) return;
  if ("type" in v) mult *= nodeCopies(v);
  if (visit(v, keys, parent, mult)) return;
  for (const [k, x] of Object.entries(v)) walkCopies(x, [...keys, k], v, mult, visit);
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

// --- bindings ------------------------------------------------------------

/** Each name an expression reads, not calls, with its first token {at, end}, those `keep` passes. */
function readNames(src, keep) {
  const out = new Map();
  for (const t of lexExpr(src)) {
    const name = src.slice(t.at, t.end);
    if (t.type === "name" && !out.has(name) && keep(name)) out.set(name, { at: t.at, end: t.end });
  }
  return out;
}

/** The state names an expression reads: rule names the compiler binds and functions are not state. */
const exprNameTokens = (src) => readNames(src, (n) => !EXPR_BUILTINS.includes(n) && !isExprFunc(n));
const exprNames = (src) => new Set(exprNameTokens(src).keys());

function keysRead(v, out) {
  if (Array.isArray(v)) { v.forEach((x) => keysRead(x, out)); return; }
  if (v && typeof v === "object") {
    const k = v.$;
    if (typeof k === "string" && k && !k.startsWith(".")) out.add(k);
    if (typeof v.expr === "string") exprNames(v.expr).forEach((n) => out.add(n));
    for (const x of Object.values(v)) keysRead(x, out);
  }
}

/* A binding: `prop` how a message names the property, `key` the state key or
 * name it reads, `property` the JSON segments to the object holding its `$`
 * or `expr`, `token` the name inside that `expr`. */
function* whenBindings(node) {
  for (const [cls, patch] of Object.entries(node.when || {})) {
    if (patch && typeof patch === "object") {
      const rest = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== "when"));
      for (const b of bindingsOf(rest)) yield { ...b, prop: `when.${cls}.${b.prop}`, property: ["when", cls, ...b.property] };
    }
  }
}

/* An `at`'s coordinates that read state. @req UI-55 */
function* atBindings(at) {
  for (const [name, c] of Object.entries(positionCoords(at))) {
    const seg = Array.isArray(at) ? ["x", "y"].indexOf(name) : name;
    for (const b of propBindings(name, c)) yield { ...b, prop: `at.${name}`, property: ["at", seg] };
  }
}

function* propBindings(k, v) {
  if (!v || typeof v !== "object") return;
  if (k === "at") { yield* atBindings(v); return; }
  if ("$" in v) { yield { prop: k, key: v.$, property: [k] }; return; }
  if (typeof v.expr === "string") {
    for (const [key, token] of exprNameTokens(v.expr)) yield { prop: k, key, property: [k], token };
  }
}

/* A `while` entry's condition and a watched `on.change`. @req UI-66 */
function* whileBindings(node) {
  const sites = (Array.isArray(node.while) ? node.while : []).map((en, i) => [en, `while.${i}`, ["while", i]]);
  const ch = node.on?.change;
  if (ch && typeof ch === "object") sites.push([ch, "on.change", ["on", "change"]]);
  for (const [en, prop, property] of sites) {
    if (!en || typeof en !== "object") continue;
    if ("$" in en) yield { prop, key: en.$, property };
    else if (typeof en.expr === "string") {
      for (const [key, token] of exprNameTokens(en.expr)) yield { prop, key, property, token };
    }
  }
}

/* A conditional class reads its `$`, or every name its `expr` reads (UI-59). */
function* classBindings(node) {
  for (const [cond, segs] of styleConditions(node)) {
    const property = ["class", ...segs];
    if (typeof cond.expr !== "string") yield { prop: "class", key: cond.$, property };
    else for (const [key, token] of exprNameTokens(cond.expr)) yield { prop: "class", key, property, token };
  }
}

/* A group's named values read state like any binding. @req UI-59 */
function* shapesBindings(node) {
  const b = node.type === "shapes" && node.binding && typeof node.binding === "object" ? node.binding : {};
  for (const [name, entry] of Object.entries(b)) {
    for (const x of propBindings(name, entry)) yield { ...x, prop: `binding.${name}`, property: ["binding", name] };
  }
}

function* bindingsOf(node) {
  yield* classBindings(node);
  yield* shapesBindings(node);
  const own = ([k]) => k !== "class" && k !== "while" && !(k === "binding" && node.type === "shapes");
  yield* whileBindings(node);
  for (const [k, v] of Object.entries(node).filter(own)) {
    yield* propBindings(k, v);
    if (k === "on" && v && typeof v === "object") {
      for (const [trig, act] of Object.entries(v)) {
        if (act && typeof act === "object" && act.emit && typeof act.emit === "object") {
          yield { prop: `on.${trig}`, key: act.emit.$, property: ["on", trig, "emit"] };
        }
      }
    }
  }
  yield* whenBindings(node);
  const trend = node.poc_trend;
  if (trend && typeof trend === "object" && trend.value && typeof trend.value === "object") {
    yield { prop: "poc_trend.value", key: trend.value.$, property: ["poc_trend", "value"] };
  }
}

function styleRefs(node) {
  const out = [];
  const flat = (s) => {
    if (typeof s === "string") out.push(s);
    else if (Array.isArray(s)) s.forEach(flat);
    else if (s && typeof s === "object") for (const k of ["then", "else"]) if (k in s) flat(s[k]);
  };
  flat(node.class);
  return out;
}

// UI-52: every rule reads a node's `style` as the class it is, named by its path.
function inlineAsClasses(doc) {
  const out = structuredClone(doc);
  out.classes = { ...(out.classes || {}) };
  for (const [path, n] of walkDoc(out)) {
    if (!n.style) continue;
    const name = `${path}/style`;
    out.classes[name] = n.style;
    const add = (s) => (s == null ? name : [...(Array.isArray(s) ? s : [s]), name]);
    n.class = add(n.class);
    for (const p of Object.values(n.when || {})) if (p && typeof p === "object" && "class" in p) p.class = add(p.class);
    delete n.style;
  }
  return out;
}

const styleConditions = (node) => classConditions(node.class);

export const FEATURES = {
  wrap: (n) => "wrap" in n,
  snap: (n) => "scroll_snap" in n,
  overflow: (n) => ["text_overflow", "max_lines", "text_align"].some((k) => k in n),
  each: (n) => "each" in n,
  style_if: (n) => styleConditions(n).length > 0,
  hold: (n) => "hold" in (n.on || {}),
  mm: (n) => Object.values(n).some((v) => typeof v === "string" && v.endsWith("mm")),
  transition: (n) => "transition_property" in n || "transition_duration" in n,
  grid: (n) => "columns" in n || "span" in n,
  checked: (n) => "checked" in n,
  drag: (n) => "drag" in n,
};

// --- schema ------------------------------------------------------------

/** check() refuses on any finding here before running anything downstream. */
const BARE_EXPR = "takes no bare `expr` here, so it cannot be computed: a `$` binding reads a state key as it is, "
  + "and a pick gives `$` or `expr` a `then` and an `else`";

export function checkSchema(doc, problems) {
  for (const { pointer, message, data } of schemaErrors(doc)) {
    const p = pointer.startsWith("#") ? pointer.slice(1) : pointer;
    const where = (p.startsWith("/") ? p.slice(1) : p) || "root";
    // The schema says `$` is missing where an `expr` was written: say what was written (#1142).
    const v = p.split("/").slice(1).reduce((o, k) => (isObj(o) || Array.isArray(o) ? o[k.replace(/~1/g, "/").replace(/~0/g, "~")] : undefined), doc);
    if (message === 'missing required property "$"' && isObj(v) && "expr" in v) {
      problems.push(err("schema", here(where), BARE_EXPR, { data: { code: "bare-expr" } }));
    } else problems.push(err("schema", here(where), message, data ? { data } : {}));
  }
}

export function jsonDepth(value) {
  if (Array.isArray(value)) return 1 + value.reduce((m, v) => Math.max(m, jsonDepth(v)), 0);
  if (value && typeof value === "object") {
    return 1 + Object.values(value).reduce((m, v) => Math.max(m, jsonDepth(v)), 0);
  }
  return 1;
}

// The keys down to one value at the deepest level.
function deepestPath(value) {
  if (!value || typeof value !== "object") return [];
  let best = null;
  for (const [k, v] of Object.entries(value)) if (best === null || jsonDepth(v) > jsonDepth(value[best])) best = k;
  return best === null ? [] : [best, ...deepestPath(value[best])];
}

/** The widget depth cost_walk() counts: a node is a level, an instance a level and its definition's root
 * another; a repeat's and an `each`'s first child are walked, a `shapes` group's children are not. */
export function widgetDepth(doc) {
  const comps = isObj(doc?.components) ? doc.components : {};
  const level = (node, seen) => {
    if (!isObj(node) || seen > 2 * LUMINODE_MAX_DEPTH) return 0;
    if (typeof node.type === "string" && isObj(comps[node.type]) && !NODE_TYPES.has(node.type)) return 1 + level(comps[node.type].root, seen + 1);
    if (node.type === "shapes") return 1;
    const kids = Array.isArray(node.children) ? (isObj(node.each) ? node.children.slice(0, 1) : node.children) : [];
    return 1 + kids.reduce((m, k) => Math.max(m, level(k, seen + 1)), 0);
  };
  return Math.max(0, ...[...roots(doc)].map(([, r]) => level(r, 0)));
}

function checkWidgetDepth(doc, problems) {
  const depth = widgetDepth(doc);
  if (depth > LUMILANG_MAX_DEPTH) {
    problems.push(err("depth", here("root"), `the document's widgets nest ${depth} deep, an instance counting a level, over the `
      + `device's LUMILANG_MAX_DEPTH of ${LUMILANG_MAX_DEPTH}: the panel refuses it (F108) and keeps the screen it has`));
  }
}

export function checkDepth(doc, problems) {
  const depth = jsonDepth(doc);
  if (depth > LUMINODE_MAX_DEPTH) {
    problems.push(err("depth", here(deepestPath(doc).join("/")), `the document nests ${depth} JSON levels deep here, over the `
      + `device's LUMINODE_MAX_DEPTH of ${LUMINODE_MAX_DEPTH} — the panel `
      + `refuses this outright with 'nested deeper than LUMINODE_MAX_DEPTH'`));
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

function swipeCapability(doc, features, actions, problems) {
  const swipes = Object.values(doc.on?.swipe || {});
  const at = here("on", { where: "on.swipe", property: ["swipe"] });
  if (swipes.length && features && !features.has("swipe")) {
    problems.push(err("capability", at, "device has no swipe; the document's on.swipe would be ignored"));
  }
  for (const verb of new Set(swipes.flatMap((act) => Object.keys(act)))) {
    if (!actions.has(verb)) problems.push(err("capability", at, `device has no action '${verb}'`));
  }
  /* UI-53: a panel without the cap drops the set and sends the emit alone. */
  if (swipes.some((act) => "set" in act) && features && !features.has("swipe_set")) {
    problems.push(err("capability", at, "device has no swipe_set; a swipe's set would be ignored and only its emit sent"));
  }
}

/* A string trigger is the emit shorthand; an object's motion and watched-change keys are no actions. */
const actionNames = (act) => (typeof act === "string" ? ["emit"] : Object.keys(act).filter((k) => ACTION_KEYS.includes(k)));

function capabilityStyles(doc, man, problems) {
  const fonts = new Set(man.fonts || []);
  const tokens = new Set(man.tokens || []);
  const styleKeys = new Set(man.style_keys || []);
  const classes = new Set(man.classes || []);
  const states = new Set(man.states || []);
  function whileEntries(name, list) {
    for (const en of Array.isArray(list) ? list : []) {
      if (!isObj(en)) continue;
      if (typeof en.state === "string" && !states.has(en.state)) {
        problems.push(styleFinding(err, "capability", name, `: device has no state '${en.state}'`));
      }
      for (const [k, t] of lookProps(en)) {
        for (const v of [t.to, t.from]) if (v !== undefined) lookToken(name, k, v);
      }
    }
  }
  function lookToken(name, k, v) {
    if (COLOUR_PROPS.has(k) && typeof v === "string" && !v.startsWith("#") && !tokens.has(v)) {
      problems.push(styleFinding(err, "capability", name, `: unknown colour token '${v}'`));
    }
  }
  function styleValue(name, k, v) {
    if (!styleKeys.has(k)) problems.push(styleFinding(err, "capability", name, `: device has no style key '${k}'`));
    if (k === "font" && !fonts.has(v)) problems.push(styleFinding(err, "capability", name, `: device has no font role '${v}'`));
    if (["background_color", "color", "border_color", "tint"].includes(k) && typeof v === "string" && !v.startsWith("#") && !tokens.has(v)) {
      problems.push(styleFinding(err, "capability", name, `: unknown colour token '${v}'`));
    }
  }
  function styleBody(name, body) {
    for (const [k, v] of Object.entries(body)) {
      if (k === "while") {
        if (!styleKeys.has(k)) problems.push(styleFinding(err, "capability", name, `: device has no style key '${k}'`));
        whileEntries(name, v);
      } else if (k === "when") {
        for (const [cls, patch] of Object.entries(v)) {
          if (!classes.has(cls)) problems.push(styleFinding(info, "capability", name, `: class '${cls}' does not apply to this device`));
          if (patch && typeof patch === "object") styleBody(name, patch);
        }
      } else {
        styleValue(name, k, v);
      }
    }
  }
  for (const [name, style] of Object.entries(doc.classes || {})) styleBody(name, style);
}

function capabilityRefs(doc, man, path, n, problems) {
  const actions = new Set(man.actions || []);
  const styles = doc.classes || {};
  if (!new Set(man.types || []).has(n.type)) problems.push(err("capability", here(path), `device cannot render type '${n.type}'`));
  for (const ref of styleRefs(n).filter((r) => !(r in styles))) {
    problems.push(err("capability", here(path), `style '${ref}' is not defined`));
  }
  for (const verb of Object.values(n.on || {}).flatMap(actionNames).filter((v) => !actions.has(v))) {
    problems.push(err("capability", here(path), `device has no action '${verb}'`));
  }
}

// LVGL's colour-format byte by name, for a finding a person reads. @req UI-60
const IMAGE_CF = { 0x07: "I1", 0x08: "I2", 0x09: "I4", 0x0e: "A8", 0x0f: "RGB888", 0x10: "ARGB8888", 0x11: "XRGB8888",
  0x12: "RGB565", 0x14: "RGB565A8" };

/** An image's format as the device will see it, or null until a binding or a delivery says. */
function imageFormat(man, at, src, problems, icons) {
  if (typeof src === "string" && src.startsWith("sha256:")) {
    if (!/^sha256:[0-9a-f]{64}$/.test(src)) problems.push(err("image", at, "a `sha256:` source is 64 lower-case hex digits"));
    return null;
  }
  if (typeof src === "string") {
    if (isLink(src)) return null;   // a picture the panel fetches (PLG-95); its format arrives with it
    const b = Object.hasOwn(man.images || {}, src) ? man.images[src] : null;
    if (b) return b.cf;
    // A name the `icons` block supplies is an A8 icon; only a device with an icon_store reads the block.
    if (man.icon_store && (Object.hasOwn(icons?.pushed ?? {}, src) || icons?.provider)) return "A8";
    problems.push(err("capability", at, man.icon_store
      ? `icon '${src}' has no source: not pushed, not built in, and the document names no provider`
      : `device has no built-in image '${src}'`));
    return null;
  }
  if (typeof src?.data !== "string") return null;
  let head = "";
  try { head = atob(src.data.slice(0, 16)); } catch { /* reported below */ }
  if (head.charCodeAt(0) !== 0x19) {
    problems.push(err("image", at, "`data` is not an LVGL binary image in base64"));
    return null;
  }
  const cf = head.charCodeAt(1);
  return IMAGE_CF[cf] || `0x${cf.toString(16)}`;
}

function capabilityImage(doc, man, path, n, problems) {
  const at = here(path);
  const picked = n.src && typeof n.src === "object" && ("then" in n.src || "else" in n.src);   // UI-66
  const cfs = (picked ? [n.src.then, n.src.else].filter((s) => s !== undefined) : [n.src])
    .map((s) => imageFormat(man, at, s, problems, doc.icons));
  const cf = cfs.find(Boolean) ?? null;
  if (cf && !(man.image_formats || []).includes(cf)) problems.push(err("capability", at, `device does not take ${cf} images`));
  if ("tint" in n && cf && cf !== "A8") problems.push(err("image", at, `\`tint\` colours an A8 image; this one is ${cf}`));
  // A bound tint is checked when the state is; a condition names its tokens here. @req UI-60
  const tints = typeof n.tint === "string" ? [n.tint] : [n.tint?.then, n.tint?.else].filter((t) => typeof t === "string");
  for (const t of tints.filter((x) => !x.startsWith("#") && !new Set(man.tokens || []).has(x))) {
    problems.push(err("capability", at, `unknown colour token '${t}'`));
  }
}

function capabilityNode(doc, man, path, n, features, problems) {
  capabilityRefs(doc, man, path, n, problems);
  if (n.type === "image") capabilityImage(doc, man, path, n, problems);
  const classes = new Set(man.classes || []);
  for (const cls of Object.keys(n.when || {}).filter((c) => !classes.has(c))) {
    problems.push(info("capability", here(path), `class '${cls}' does not apply to this device`));
  }
  const eff = features && patched(doc, n, null);
  for (const [name, uses] of features ? Object.entries(FEATURES) : []) {
    if (uses(eff) && !features.has(name)) problems.push(err("capability", here(path), `device has no '${name}'`));
  }
  if ("each" in n && (n.each.limit ?? 16) > (man.each_max ?? 64)) {
    problems.push(err("capability", here(path), `each.limit ${n.each.limit} exceeds the device's ${man.each_max ?? 64}`));
  }
}

export function checkCapability(doc, man, problems) {
  capabilityStyles(doc, man, problems);
  const features = man.features == null ? null : new Set(man.features);
  if (doc.layers && doc.layers.length && features && !features.has("layers")) {
    problems.push(err("capability", here("layers"), "device has no layers; the document's overlays would not render"));
  }
  swipeCapability(doc, features, new Set(man.actions || []), problems);
  const maxLayers = man.max_layers;
  if (maxLayers && (doc.layers || []).length > maxLayers) {
    problems.push(err("capability", here("layers"), `${doc.layers.length} layers exceeds the device's ${maxLayers}`));
  }
  for (const [path, n] of walkDoc(doc)) capabilityNode(doc, man, path, n, features, problems);
}

/** The `icons` block against the device's icon_store (icons.js); `index` a provider's icon list, or null. @req UI-85 */
export function checkIcons(doc, man, index, problems) {
  for (const { severity, rule, message, ...loc } of iconVerdicts(doc, man, index && !(index instanceof Map) ? iconIndex(index) : index)) {
    const place = loc.path ? here(loc.path, loc.property ? { property: loc.property, where: `${loc.path}.${loc.property.join(".")}` } : {}) : {};
    problems.push(finding(severity, rule, place, message));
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
  if (n.type !== "line") {
    problems.push(err("route", here(path), `\`route\` is a line's, not a ${n.type}'s`));
    return true;
  }
  if ("points" in n) {
    problems.push(info("route", here(path), "`points` beside `route` wins; the route is not drawn"));
    return true;
  }
  if (!("id" in n)) {
    problems.push(err("route", here(path), "a routed line needs an id - routes are ordered by it"));
  }
  return false;
}

function checkRouteEnd(path, parent, k, target, ids, virtualSet, problems) {
  const at = ids.get(target);
  const end = here(path, { property: ["route", k] });
  if (at == null) {
    problems.push(err("route", end, `route ${k} '${target}' names no id in this document`));
  } else if (!at.startsWith(parent + "/")) {
    problems.push(err("route", end, `route ${k} '${target}' (${at}) is outside the `
      + `connector's parent ${parent} - a connector is a child of `
      + `the two elements' common ancestor`));
  } else if ([...virtualSet].some((v) => at === v || at.startsWith(v + "/"))) {
    problems.push(err("route", end, `route ${k} '${target}' is inside an \`each\` - a `
      + `virtualised item has no stable element to anchor`));
  } else if (routeIndex(at, parent) < routeIndex(path, parent)) {
    problems.push(err("route", here(path), `'${target}' is listed before its connector, so the `
      + `line paints over it; list the connector first`));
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
    if (ends[0] === ends[1]) problems.push(err("route", here(path), `a route from '${ends[0]}' to itself`));
    ["from", "to"].forEach((k, i) => checkRouteEnd(path, parent, k, ends[i], ids, virtualSet, problems));
    if ([...virtualSet].some((v) => path === v || path.startsWith(v + "/"))) {
      problems.push(err("route", here(path), "a connector inside an `each` is built per item"));
    }
  }
  if (routes.length > MAX_ROUTES) {
    problems.push(err("route", here(routes[MAX_ROUTES]), `route ${MAX_ROUTES + 1} of ${routes.length} on one screen; the renderer routes `
      + `${MAX_ROUTES} (route.json)`));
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
      problems.push(info("motion", here(path), `motion '${kind}' is not drawn on this device's ${display} class (it renders still)`));
    }
    if (ambient) {
      const keys = new Set();
      keysRead(n.motion, keys);
      moving.push([path, kind, keys]);
    } else {
      for (const [k, v] of Object.entries(n)) if (!["motion", "children", "on"].includes(k)) keysRead(v, stillKeys);
    }
    const ms = n.transition_duration;
    if (Number.isInteger(ms) && ms > CAP_MS) {
      problems.push(err("capability", here(path), `transition_duration ${ms} is past the model's ${CAP_MS} ms cap (UI-35)`));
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
    const msg = `motion '${kind}' is the only thing on screen that reads `
      + `${lost.map((k) => `$${k}`).join(", ")} - with nothing moving, that value is lost`;
    if (strict) problems.push(err("motion", here(path), msg));
    else problems.push(info("motion", here(path), `${msg} (informational; set "still": true or pass --still to hold the document to it)`));
  }
}

// --- budget -----------------------------------------------------------------

const VIRT_VIEW_LINES = 14;

/* An `each`'s charged items, as each_charge() counts them: a `limit` or `overscan` that is not a number falls
 * back as each_params() does, and a `wrap` anywhere keeps the whole limit. */
function eachWindow(node, classes = {}) {
  const each = node.each;
  const maxItems = Number.isInteger(each.limit) ? each.limit : 16;
  if (nodeOrClassStates(node, classes, (o) => states(o, "wrap", (v) => v === true))) return maxItems;
  const margin = Number.isInteger(each.overscan) ? each.overscan : (each.overflow === "page" ? 0 : 1);
  return Math.min(maxItems, VIRT_VIEW_LINES + 1 + 2 * Math.max(margin, 0));
}

/* Bytes of LVGL pool per widget kind, and the fixed charges: panel/main/lumilang_budget.inc's
 * node_bytes() and lumilang.h's LUMILANG_*_BYTES, which lumilang/test_lumilangcheck.mjs holds these to. @req CAP-1 */
export const NODE_BYTES = { spacer: 384, row: 416, col: 416, box: 416, shapes: 416, label: 512, button: 640,
  bar: 704, arc: 736, toggle: 800, slider: 896, scale: 896 };
export const BUDGET_BYTES = { node_max: 896, screen: 512, reserve: 2048, grid_cell: 64, binding_text: 64 };

const states = (o, key, want) => !!o && (want(o[key]) || Object.values(o.when || {}).some((p) => p && want(p[key])));
const hasCols = (o) => states(o, "columns", (v) => typeof v === "number");

/* Every class a `class` names, every branch of a conditional one: a ceiling must not depend on the state. */
function namedClasses(ref, out = []) {
  if (typeof ref === "string") out.push(ref);
  else if (Array.isArray(ref)) ref.forEach((r) => namedClasses(r, out));
  else if (ref && typeof ref === "object") { namedClasses(ref.then, out); namedClasses(ref.else, out); }
  return out;
}

/* The node, its style, or any class it or a `when` patch names: node_or_class_states(). */
function nodeOrClassStates(node, classes, pred) {
  if (pred(node) || pred(node.style)) return true;
  const refs = [node.class, ...Object.values(node.when || {}).map((p) => p && p.class)];
  return namedClasses(refs).some((n) => pred(classes[n]));
}

/* A page: `hidden: {expr: "KEY != N"}` and no `when`, shown only while KEY is N, so siblings on one KEY with a
 * different N each show one at a time; lumilang_budget.inc's page_of(). @req CAP-1 */
const PAGE_EXPR = /^ *([A-Za-z_.][A-Za-z0-9_.]*) *!= *(-?\d{1,6}) *$/;
export function pageOf(node) {
  if (!isObj(node) || "when" in node || node.type === "repeat") return null;
  const m = typeof node.hidden?.expr === "string" ? PAGE_EXPR.exec(node.hidden.expr) : null;
  return m ? { key: m[1], n: Number(m[2]) } : null;
}

/* Children as cost_node() charges them: a run of pages on one KEY costs its dearest page, in widgets and in bytes,
 * or every page when two share an N; any other child its own. */
function costKids(kids, classes, cell) {
  const one = (k) => { const c = cost(k, classes); return { nodes: c.nodes, bytes: c.bytes + cell * gridCells(k) }; };
  let nodes = 0, bytes = 0;
  kids.forEach((k, i) => {
    const pg = pageOf(k);
    if (pg && kids.slice(0, i).some((j) => pageOf(j)?.key === pg.key)) return;
    const run = pg ? kids.filter((j) => pageOf(j)?.key === pg.key) : [k];
    const ns = run.map((j) => pageOf(j)?.n), each = run.map(one);
    const pick = new Set(ns).size === ns.length ? Math.max : (...v) => v.reduce((a, b) => a + b, 0);
    nodes += pick(...each.map((c) => c.nodes));
    bytes += pick(...each.map((c) => c.bytes));
  });
  return { nodes, bytes };
}

/* A node's widgets and pool bytes in one walk, as the device's cost_walk() charges them (an instance as
 * its definition in its own scope, which is what the expanded document holds). */
function cost(node, classes) {
  const kids = widgetChildren(node);
  const sum = (list, cell = 0) => list.reduce((a, k) => {
    const c = cost(k, classes);
    return { nodes: a.nodes + c.nodes, bytes: a.bytes + c.bytes + cell * gridCells(k) };
  }, { nodes: 0, bytes: 0 });
  const c = nodeRepeatCount(node);
  if (c !== null) {
    const one = sum(kids);
    return { nodes: c * one.nodes, bytes: c * one.bytes };
  }
  // The panel charges the text as sent, escapes included: counted here as JSON writes it, any non-ASCII as \\uXXXX.
  const textBytes = (t) => typeof t === "string" ? JSON.stringify(t).replace(/[^\x00-\x7f]/g, "\\uXXXX").length - 1
    : t === undefined ? 0 : BUDGET_BYTES.binding_text;
  let nodes = 1, bytes = NODE_BYTES[node.type] ?? BUDGET_BYTES.node_max;
  if (node.type === "label") bytes += textBytes(node.text);
  bytes += hitBytes(node.hit);
  if (["button", "arc"].includes(node.type) && "text" in node) { nodes += 1; bytes += NODE_BYTES.label + textBytes(node.text); }
  const cell = nodeOrClassStates(node, classes, hasCols) ? BUDGET_BYTES.grid_cell : 0;
  if ("each" in node && kids.length) {
    const w = eachWindow(node, classes), one = sum(kids.slice(0, 1), cell);
    return { nodes: nodes + w * one.nodes, bytes: bytes + w * one.bytes };
  }
  const all = costKids(kids, classes, cell);
  return { nodes: nodes + all.nodes, bytes: bytes + all.bytes };
}

/* The grid cells a child takes: one, or a repeat's every copy of each child (grid_cells()). */
function gridCells(node) {
  const c = nodeRepeatCount(node);
  return c === null ? 1 : c * widgetChildren(node).reduce((a, k) => a + gridCells(k), 0);
}

export function countNodes(node) {
  return cost(node, {}).nodes;
}

export function checkBudget(doc, man, problems) {
  const classes = doc.classes || {};
  let nodes = 0, bytes = BUDGET_BYTES.screen;
  for (const [, r] of roots(doc)) {
    const c = cost(r, classes);
    nodes += c.nodes;
    bytes += c.bytes;
  }
  const layers = (doc.layers || []).length;
  nodes += 3 * layers;
  bytes += 3 * layers * NODE_BYTES.box;
  const limit = man.max_nodes;
  if (limit && nodes > limit) {
    problems.push(err("budget", here("root"), `${nodes} nodes exceeds the device's limit of ${limit} — `
      + `the device refuses it (CAP-1)`));
  }
  const pool = man.pool_bytes;
  if (pool && bytes + BUDGET_BYTES.reserve > pool) {
    problems.push(err("budget", here("root"), `its widgets cost about ${bytes} bytes of LVGL pool, and the device has `
      + `${pool} for a document with ${BUDGET_BYTES.reserve} kept for the draw — the device refuses it (CAP-1)`));
  }
}

// --- expr (UI-42/UI-43) -------------------------------------------------

const tokenOf = (x) => ({ at: x.at, end: x.end });

/* Whether `src` compiles, and within the node budget; `loc` names its place,
 * the finding's token the offending characters as typed. */
function exprFindings(src, loc, problems, points = false) {
  const e = scanExpr(src, points).error;
  if (!e) return;
  const at = { ...loc, token: tokenOf(e) };
  if (e.code === "budget" || e.code === "depth") problems.push(err("budget", at, e.message));
  else problems.push(err("schema", at, e.message, { data: { code: e.code, name: e.name, detail: e.detail } }));
}

export function checkExpr(src, where, problems) {
  exprFindings(src, here(where), problems);
}

// vw/vh/mm/pct/progress: resolved before the state, so a state key by that name is never read.
const SHADOWING = EXPR_CONTEXTS.point_repeat.names.filter((n) => !EXPR_BUILTINS.includes(n));

/** The rule names an expression reads that its context does not bind, each with its first token. */
const unboundRuleNames = (src, names) => readNames(src, (n) => isRuleName(n) && !names.has(n));
const byName = (m) => [...m].sort(([a], [b]) => a.localeCompare(b));

// --- bindings ---------------------------------------------------------------

function boundKeys(doc) {
  const keys = new Set();
  keysRead(doc, keys);
  return keys;
}

/* A key globals.json lists is the host's, never the state's (UI-89). */
const isGlobal = (k) => Object.hasOwn(globalsData.keys, k);
class StateKeys extends Set { has(k) { return isGlobal(k) || super.has(k); } }

function checkReservedNameCollisions(state, problems) {
  const declared = new StateKeys(Object.keys(state || {}).filter((k) => !isGlobal(k)));
  for (const k of Object.keys(state || {}).filter(isGlobal).sort()) {
    problems.push(warn("global", { state: k }, `state '${k}' is a global key: the panel reads it from the host only, never from the state`));
  }
  for (const name of [...declared].filter((n) => SHADOWING.includes(n)).sort()) {
    problems.push(warn("binding", { state: name }, `state '${name}' collides with a reserved points-expr identifier `
      + `(${[...SHADOWING].sort().join(", ")}) - a points-expr can never read it by that name`));
  }
  return declared;
}

/** A repeat's `binding` names are in scope for its subtree, not state keys:
 * name -> its state array, or null (UI-51). */
function repeatBindingNames(path, node, declared, state, problems) {
  const b = node.type === "repeat" ? node.binding : null;
  const arrays = new Map(indexNames(node).map((n) => [n, null]));
  if (typeof b !== "object" || b === null || Array.isArray(b)) return arrays;
  for (const [name, entry] of Object.entries(b)) {
    const key = entry && typeof entry === "object" ? entry.$ : null;
    const arr = state != null && typeof key === "string" ? state[key] : null;
    arrays.set(name, Array.isArray(arr) ? arr : null);
    if (state != null && typeof key === "string") {
      checkBindingArray(here(path, { property: ["binding", name] }), `repeat.binding.${name}`, key, node.count, declared, state, problems);
    }
  }
  return arrays;
}

/** One entry's `$` target: declared, an array, one element per instance. */
function checkBindingArray(loc, what, key, count, declared, state, problems) {
  const arr = state[key];
  if (!declared.has(key)) {
    problems.push(err("binding", loc, `${what} binds undeclared state '${key}'`));
  } else if (!Array.isArray(arr)) {
    problems.push(err("binding", loc, `${what} over '${key}', which is not an array in the state`));
  } else if (Number.isInteger(count) && arr.length < count) {
    problems.push(err("binding", loc, `${what} over '${key}' has ${arr.length} element(s) `
      + `for count ${count} - instance ${arr.length} reads nothing`));
  }
}

function* walkNames(node, path, repeatNames, declared, state, problems) {
  const active = new Map([...repeatNames, ...repeatBindingNames(path, node, declared, state, problems)]);
  yield [path, node, active];
  if (node.type === "shapes") for (const name of Object.keys(node.binding || {})) active.set(name, null);
  const children = node.children || [];
  for (let i = 0; i < children.length; i++) {
    yield* walkNames(children[i], `${path}/${i}`, active, declared, state, problems);
  }
}

function checkEach(path, n, declared, state, problems) {
  if ((n.children || []).length !== 1) {
    problems.push(err("schema", here(path), "an each container has exactly one child, the template"));
  }
  const key = n.each.$;
  const at = here(path, { property: ["each"] });
  if (state != null) {
    if (!declared.has(key)) problems.push(err("binding", at, `each binds undeclared state '${key}'`));
    else if (!Array.isArray(state[key])) problems.push(err("binding", at, `each over '${key}', which is not an array in the state`));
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
      problems.push(err("binding", here(path), `an expression reads repeat.binding.${name}, whose array holds non-numbers`));
    }
  }
}

function checkNodeBindings(path, n, inside, repeatNames, declared, state, problems) {
  checkExprNumbers(path, n, repeatNames, problems);
  for (const { prop, key, property, token } of bindingsOf(n)) {
    const at = here(path, token ? { property, token } : { property });
    if (typeof key === "string" && key.startsWith(".")) {
      if (!inside) problems.push(err("binding", at, `'${prop}' reads item field '${key}' outside an each`));
      continue;
    }
    if (repeatNames.has(key)) continue;
    if (state != null && !declared.has(key)) problems.push(err("binding", at, `'${prop}' binds undeclared state '${key}'`));
  }
}

export function checkBindings(doc, state, problems) {
  const declared = checkReservedNameCollisions(state, problems);
  /* A class's `while` conditions read state as a node's do. @req UI-66 */
  for (const [name, st] of Object.entries(isObj(doc.classes) ? doc.classes : {})) {
    (Array.isArray(st?.while) ? st.while : []).forEach((en, i) => {
      const keys = !isObj(en) ? [] : typeof en.$ === "string" ? [[en.$, null]] : typeof en.expr === "string" ? [...exprNameTokens(en.expr)] : [];
      for (const [key, token] of keys) {
        if (state != null && !key.startsWith(".") && !declared.has(key)) {
          problems.push(err("binding", { style: name, property: ["while", i], ...(token ? { token } : {}) },
            `style '${name}': 'while.${i}' binds undeclared state '${key}'`));
        }
      }
    });
  }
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
    for (const { prop, key, property, token } of bindingsOf(rest)) {
      if (state != null && !declared.has(key)) {
        problems.push(err("binding", here(`layers/${i}`, token ? { property, token } : { property }), `'${prop}' binds undeclared state '${key}'`));
      }
    }
  });
  if (state != null) {
    for (const unused of [...declared].filter((k) => !boundKeys(doc).has(k)).sort()) {
      problems.push(info("binding", { state: unused }, `state '${unused}' is declared but never bound`));
    }
  }
}

// --- globals ------------------------------------------------------------

/* The fewest single-character edits from `a` to `b`. */
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const GLOBAL_KEYS = Object.keys(globalsData.keys);
const didYouMean = (k) => {
  const near = GLOBAL_KEYS.map((g) => [editDistance(k, g), g]).sort((a, b) => a[0] - b[0])[0];
  return near && near[0] <= 3 ? ` - did you mean '${near[1]}'?` : "";
};

/* Every key a `set` action or a drag part writes, with where. */
function* writtenKeys(doc) {
  for (const [path, n] of walkDoc(doc)) {
    for (const [part, d] of Object.entries(isObj(n.drag) ? n.drag : {})) {
      if (isObj(d) && typeof d.set === "string") yield [here(path, { property: ["drag", part, "set"] }), d.set];
    }
    for (const flag of ["pressed", "past"]) {
      if (isObj(n.drag) && typeof n.drag[flag] === "string") yield [here(path, { property: ["drag", flag] }), n.drag[flag]];
    }
    for (const [trig, act] of Object.entries(isObj(n.on) ? n.on : {})) {
      for (const key of Object.keys(isObj(act?.set) ? act.set : {})) yield [here(path, { property: ["on", trig, "set", key] }), key];
    }
  }
}

/** The host's globals (UI-89): a `g.` key read is declared in `globals`, each declared key is one globals.json
 * lists, its default in the key's type and range, and none is written. `man.globals`: the keys a panel provides. */
export function checkGlobals(doc, man, problems) {
  const declared = isObj(doc.globals) ? doc.globals : {};
  const read = new Set([...boundKeys(doc)].filter((k) => isGlobal(k) || k in declared));
  for (const k of [...read].sort()) {
    if (!(k in declared)) {
      problems.push(err("global", { path: "globals", where: "globals", property: [k] },
        `reads global '${k}' without declaring it in \`globals\`: the panel feeds only what a document declares`));
    }
  }
  const provides = man && Array.isArray(man.globals) ? new Set(man.globals) : null;
  for (const [k, dflt] of Object.entries(declared)) {
    const at = { path: "globals", where: `globals/${k}`, property: [k] };
    const spec = globalsData.keys[k];
    if (!spec) {
      const why = /^g\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(k) ? "a panel provides" : "- a global key is `g.` and a dotted lower-case name";
      problems.push(err("global", at, `'${k}' is no global ${why} (globals.json v${globalsData.version})${didYouMean(k)}`));
      continue;
    }
    const num = typeof dflt === "number";
    if (spec.type === "integer" && !(num && Number.isInteger(dflt))) {
      problems.push(err("global", at, `'${k}' is an integer; its default ${JSON.stringify(dflt)} is not`));
    } else if (num && (dflt < spec.min || dflt > spec.max)) {
      problems.push(err("global", at, `'${k}' runs ${spec.min}..${spec.max}; its default ${dflt} is outside`));
    }
    if (!read.has(k)) problems.push(info("global", at, `'${k}' is declared but never read`));
    if (provides && !provides.has(k)) problems.push(warn("global", at, `this panel does not provide '${k}': it shows the default ${JSON.stringify(dflt)}`));
  }
  for (const [at, key] of writtenKeys(doc)) {
    if (isGlobal(key) || key in declared) problems.push(err("global", at, `'${key}' is a global: the host writes it, a document only reads it`));
  }
}

/** Shared state (PRO-7): each `shared` key is a state key the document uses, never a global, and one a panel can hold
 * (at most 4, 31 bytes: the schema). A key nothing reads or writes is noted. */
export function checkShared(doc, problems) {
  if (!Array.isArray(doc.shared)) return;
  const used = new Set([...boundKeys(doc), ...[...writtenKeys(doc)].map(([, k]) => k)]);
  for (const [i, k] of doc.shared.entries()) {
    const at = { path: "shared", where: `shared/${k}`, property: [k] };
    if (typeof k !== "string") continue;
    if (doc.shared.indexOf(k) !== i) problems.push(err("shared", at, `'${k}' is listed twice`));
    if (isGlobal(k) || /^g\./.test(k)) problems.push(err("shared", at, `'${k}' is a global: the host writes it, it is never shared`));
    else if (!used.has(k)) problems.push(info("shared", at, `'${k}' is declared shared but nothing reads or writes it`));
  }
}

// --- ids ----------------------------------------------------------------

export function checkIds(doc, problems) {
  const seen = new Map();
  (doc.layers || []).forEach((layer, i) => seen.set(layer.id, `layers/${i}`));
  for (const [path, n] of walkDoc(doc)) {
    if (!("id" in n)) {
      if (n.on) problems.push(err("schema", here(path), "interactive node has no id — its events cannot be attributed"));
      continue;
    }
    if (seen.has(n.id)) {
      problems.push(err("schema", here(path, { property: ["id"] }), `id '${n.id}' already used at ${seen.get(n.id)}`,
        { related: { path: seen.get(n.id), property: ["id"] }, data: { code: "duplicate-id", id: n.id } }));
    }
    seen.set(n.id, path);
  }
}

// --- layout -----------------------------------------------------------------

function pct(v) { return (typeof v === "string" && v.endsWith("%")) ? parseInt(v, 10) : null; }

export function checkPercent(doc, problems) {
  for (const [path, raw] of walkDoc(doc)) {
    const kids = laidOut(raw.children);
    const n = patched(doc, raw, null);
    if (!["row", "col"].includes(n.type) || kids.length < 2 || n.scroll) continue;
    if ("columns" in n) continue;
    const axis = n.type === "row" ? "width" : "height";
    const shares = kids.map((k) => pct(patched(doc, k, null)[axis]));
    if (shares.some((s) => s === null)) continue;
    const total = shares.reduce((a, b) => a + b, 0);
    const gap = n.gap ?? 0;
    if (total > 100 || (total === 100 && gap)) {
      problems.push(warn("percent", here(path), `children ask for ${total}% of the ${axis} `
        + `plus gap ${JSON.stringify(gap)} between them - the last one `
        + `overflows; use \`fill\` for shares`));
    }
  }
}

/* A new document keeps a list's place by its id; without one only by its place in the tree. @req HA-2 */
export function checkScrollIds(doc, problems) {
  for (const [path, raw] of walkDoc(doc)) {
    const n = patched(doc, raw, null);
    if ("id" in n || !((typeof n.scroll === "string" && n.scroll !== "none") || n.each)) continue;
    problems.push(warn("scroll-id", here(path), `this ${n.each ? "`each`" : "scrolling container"} has no \`id\`: `
      + "a new document finds it only by its place in the tree, so a node added before it loses its scroll - give it an id"));
  }
}

/* A cached surface is blitted only while nothing inside it moves: a list scrolling in it never lets it. @req UI-94 */
export function checkCache(doc, problems) {
  const cached = [];
  for (const [path, raw] of walkDoc(doc)) {
    const n = patched(doc, raw, null);
    if (n.cache === true) cached.push(path);
    const scrolls = (typeof n.scroll === "string" && n.scroll !== "none") || n.each;
    const holder = scrolls && cached.find((p) => path === p || path.startsWith(`${p}/`));
    if (holder) {
      problems.push(warn("cache", here(holder), "this cached surface holds a scrolling container, which changes it "
        + "at every step: it draws directly while it scrolls and its copy only takes PSRAM - cache the still backdrop "
        + "under the list instead"));
    }
  }
}

export function checkGrowAxis(doc, problems) {
  for (const [path, raw] of walkDoc(doc)) {
    const kids = laidOut(raw.children);
    for (const [i, kid] of kids.entries()) {
      const k = patched(doc, kid, null);
      const kt = k.type;
      if (!["row", "col"].includes(kt) || "columns" in k) continue;
      const grandkids = laidOut(kid.children);
      if (!grandkids.some((gk) => patched(doc, gk, null).grow != null)) continue;
      const axis = kt === "row" ? "width" : "height";
      const size = k[axis];
      if (size !== undefined && size !== null && size !== "hug") continue;
      const pt = patched(doc, raw, null).type;
      if (pt === kt && k.grow != null) continue;
      if (pt === "box" || (["row", "col"].includes(pt) && pt !== kt)) continue;
      problems.push(warn("grow", here(`${path}/${i}`), `a child states \`grow\` but this ${kt} `
        + `states no ${axis} of its own and nothing sizes it - `
        + `\`grow\` divides space this ${kt} does not have; `
        + `give it \`${axis}: "fill"\` (or a length/percent)`));
    }
  }
}

// A bound number that changes length moves what is laid out beside it (UI-7).
const definite = (w) => w != null && w !== "hug";

export function checkStableText(doc, problems) {
  const dragged = new Set(), numeric = new Set();
  for (const [, n] of walkDoc(doc)) {
    for (const part of Object.values(isObj(n.drag) ? n.drag : {})) if (isObj(part) && typeof part.set === "string") dragged.add(part.set);
    for (const act of Object.values(isObj(n.on) ? n.on : {})) {
      for (const [key, v] of Object.entries(isObj(act?.set) ? act.set : {})) if (typeof v === "number" || isObj(v)) numeric.add(key);
    }
  }
  for (const act of Object.values(isObj(doc.on?.swipe) ? doc.on.swipe : {})) {
    for (const [key, v] of Object.entries(isObj(act?.set) ? act.set : {})) if (typeof v === "number" || isObj(v)) numeric.add(key);
  }
  for (const [path, raw] of walkDoc(doc)) {
    const pn = patched(doc, raw, null);
    if (!["row", "col"].includes(pn.type)) continue;
    const kids = laidOut(raw.children);
    for (const [i, kid] of kids.entries()) {
      const k = { ...patched(doc, kid, null), ...(isObj(kid.style) ? kid.style : {}) };
      const t = kid.text;
      if (k.type !== "label" || !isObj(t) || typeof t.$ !== "string") continue;
      const drag = dragged.has(t.$);
      if (!drag && !numeric.has(t.$) && !["min", "max", "step"].some((p) => p in t)) continue;
      const at = here(`${path}/${i}`, { property: ["text"] });
      if (drag && !("step" in t)) {
        problems.push(warn("stable-text", at, `a drag part writes '${t.$}' but this text states no \`step\` - `
          + "its decimals follow the value, so 20 and 20.5 differ in length; give the binding the part's `step`"));
      }
      const held = "reserve" in k || ("min" in t && "max" in t) || definite(k.width)
        || (kids.length === 1 && definite(pn[pn.type === "row" ? "width" : "height"]));
      if (!held) {
        problems.push(warn("stable-text", at, `this bound number's width follows its value, so the ${pn.type} `
          + "moves or re-centres what is beside it; give the binding `min` and `max`, or the label a `reserve` or a `width`"));
      }
    }
  }
}

// --- grid -------------------------------------------------------------------

const GRID_MAX_ROWS = 16;
const CLASS_LAYOUT_KEYS = new Set(LAYOUT_KEYS);

function classBodies(doc, node, cls = null) {
  const styles = doc.classes || {};
  const patch = cls ? (node.when || {})[cls] : null;
  const src = (patch && typeof patch === "object" && "class" in patch) ? patch : node;
  return styleRefs(src).filter((r) => styles[r] && typeof styles[r] === "object").map((r) => styles[r]);
}

function allClassBodies(doc, node) {
  const out = [...classBodies(doc, node)];
  for (const cls of DEVICE_CLASSES) {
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

function gridShape(e, path, out) {
  if (e.type !== "row") {
    out.push(err("grid", here(path), `\`columns\` on a \`${e.type}\`. It is honoured `
      + `on a \`row\` and nowhere else — on a \`col\` it would `
      + `have to mean a second fill order (SPEC.md section 3)`));
    return false;
  }
  if (e.wrap) {
    out.push(err("grid", here(path), "`wrap` beside `columns`. `columns` IS the wrap point; delete the `wrap`"));
  }
  if (e.justify === "space_between") {
    out.push(err("grid", here(path), "`justify: space_between` on a grid — its columns "
      + "are already even, so there is nothing to distribute"));
  }
  return true;
}

function gridFindings(doc, n, cls, path) {
  const out = [];
  const kids = laidOut(n.children);
  const e = patched(doc, n, cls);
  const cols = e.columns;

  if (cols == null) {
    if (kids.some((k) => "span" in patched(doc, k, cls))) {
      out.push(err("grid", here(path), "a child says `span` and this container "
        + "has no `columns` — only a grid has cells to span"));
    }
    return out;
  }
  if (!gridShape(e, path, out)) return out;

  kids.forEach((k, i) => {
    const span = patched(doc, k, cls).span;
    if (span != null && span > cols) {
      out.push(err("grid", here(`${path}/${i}`), `\`span\` ${span} in a grid ${cols} columns wide`));
    }
  });

  const rows = gridRows(doc, e, cls, cols);
  if (rows > GRID_MAX_ROWS) {
    out.push(err("grid", here(path), `${kids.length} children in ${cols} columns is `
      + `${rows} rows and ${GRID_MAX_ROWS} is the bound — `
      + `sixteen rows on the shortest panel in TOUCH.md section 13 are 11 px each `
      + `against a 46 px target. The renderer falls back to a flow, which is not `
      + `what this document asked for`));
  }

  let col = 0;
  kids.forEach((k, i) => {
    const span = Math.min(Math.max(parseInt(patched(doc, k, cls).span ?? 1, 10), 1), cols);
    if (col + span > cols) {
      out.push(warn("grid", here(`${path}/${i}`), `a \`span\` of ${span} does not fit `
        + `the ${cols - col} column(s) left on its line, so it starts the next one `
        + `and leaves them empty`));
      col = 0;
    }
    col = (col + span) % cols;
  });

  kids.forEach((k, i) => {
    for (const axis of ["width", "height"]) {
      if (pct(patched(doc, k, cls)[axis]) !== null) {
        out.push(warn("grid", here(`${path}/${i}`), `\`${axis}\` in percent inside a `
          + "grid is a share of the whole grid, not of the cell — `fill` is the cell"));
      }
    }
  });
  return out;
}

function patchedClasses(doc, n) {
  const whens = [n.when || {}, ...laidOut(n.children).map((k) => k.when || {})];
  for (const node of [n, ...laidOut(n.children)]) {
    whens.push(...allClassBodies(doc, node).map((b) => b.when || {}));
    whens.push(Object.fromEntries(Object.entries(node.when || {})
      .filter(([, patch]) => patch && typeof patch === "object" && "class" in patch)));
  }
  return DEVICE_CLASSES.filter((c) => whens.some((w) => c in w));
}

export function checkGrid(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    const base = gridFindings(doc, n, null, path);
    problems.push(...base);
    const seen = new Set(base.map(line));
    for (const cls of patchedClasses(doc, n)) {
      for (const f of gridFindings(doc, n, cls, path)) {
        if (seen.has(line(f))) continue;
        seen.add(line(f));
        problems.push({ ...f, message: `on \`${cls}\`, ${f.message}` });
      }
    }
  }
}

// --- style dup ----------------------------------------------------------

function plainRefs(node) {
  const s = node.class;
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
export const STYLE_KEYS = new Set(Object.keys(lumilangSchema.$defs.style.properties));

export function checkStyleDup(doc, problems) {
  const styles = doc.classes || {};
  for (const [path, n] of walkDoc(doc)) {
    const refs = plainRefs(n);
    for (const k of refs ? [...STYLE_KEYS].sort() : []) {
      if (!(k in n) || effective(styles, refs, k) !== n[k]) continue;
      problems.push(warn("style-dup", here(path), `\`${k}: ${JSON.stringify(n[k])}\` is already what `
        + `'${refs.join(" ")}' applies, so this copy decides nothing`));
    }
  }
}

// --- font roles ---------------------------------------------------------

const DIGIT_ONLY_ROLES = { display: "hearth_display_62", numeral: "hearth_numeral_44" };
const DIGIT_GLYPHS = new Set("0123456789:.,-–°%+ ".split(""));

export function checkFontRoles(doc, problems) {
  const styles = doc.classes || {};
  const roles = {};
  for (const [name, st] of Object.entries(styles)) {
    if (st && typeof st === "object" && typeof st.font === "string") roles[name] = st.font;
  }
  for (const [path, n] of walkDoc(doc)) {
    const refs = styleRefs(n).filter((r) => r in roles);
    if (!refs.length) continue;
    const role = roles[refs[refs.length - 1]];
    if (role in DIGIT_ONLY_ROLES && typeof n.text === "string") {
      const bad = [...new Set(n.text.split(""))].filter((c) => !DIGIT_GLYPHS.has(c)).sort();
      if (bad.length) {
        const face = DIGIT_ONLY_ROLES[role];
        problems.push(warn("font", here(path),
          `\`${bad.join("")}\` in text drawn at role '${role}'. `
          + `${face} carries 20 glyphs — digits and punctuation — and `
          + `nothing else, so every one of those characters falls back `
          + `to montserrat_14 and renders at 14 px inside the role's `
          + `own line [esp32s3, from the face's cmap]`));
      }
    }
  }
}

// --- arcs -----------------------------------------------------------------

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
  const names = new Set(styleNames(n.class));
  for (const patch of Object.values(n.when || {})) {
    if (patch && typeof patch === "object") styleNames(patch.class).forEach((x) => names.add(x));
  }
  return names;
}

function classesOf(doc, ...kinds) {
  const names = new Set();
  for (const [, n] of walkDoc(doc)) {
    if (!kinds.includes(n.type)) continue;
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
    const hasFrom = "from" in block;
    const hasTo = "to" in block;
    if (hasFrom === hasTo) continue;
    const one = hasFrom ? "from" : "to";
    const other = hasFrom ? "to" : "from";
    problems.push(styleFinding(warn, "arc", name, `${where}: \`${one}\` `
      + `without \`${other}\` leaves the other end of `
      + "the sweep at the device default, which is "
      + "LVGL's 135-to-45 gauge. Write both; equal "
      + "values are the full circle"));
  }
}

export function checkArc(doc, problems) {
  const arcClasses = classesOf(doc, "arc");
  for (const [name, body] of Object.entries(doc.classes || {})) {
    checkArcSweep(name, body, problems);
    if (ARC_KEYS.some((k) => k in body) && !arcClasses.has(name)) {
      problems.push(styleFinding(info, "arc", name, " carries arc keys and no arc references it"));
    }
  }
}

// --- repeat (UI-51), nested one level in a shapes group (UI-59) ----------------------

const hasKey = (v, key) => (Array.isArray(v) ? v.some((x) => hasKey(x, key))
  : isObj(v) && (Object.hasOwn(v, key) || Object.values(v).some((x) => hasKey(x, key))));

// render.wasm and callgrind on 32x32 cells (display-fleet ~/research/nested-repeat-measured-2026-10-05.md).
const NEST_NOTE = "a nested repeat evaluates both indexes' expressions again per instance at every state change that re-reads "
  + "its shapes: on a 32x32 grid a patch cost +14.8% Ir nested and +4.2% as flat repeats (each against the grid written out), "
  + "while nested held 4.4 KB less heap - flat repeats are cheaper per state change";

/* A repeat in group `group`, `depth` repeats deep: its `as`, and what holding a repeat asks of it. */
function checkGroupRepeat(node, path, depth, group, problems) {
  const at = here(path, { property: ["as"] });
  if (typeof node.as === "string" && depth) problems.push(err("schema", at, "`as` names an outer repeat's index; an inner repeat's is `i`"));
  const binds = (n) => isObj(n.binding) && Object.hasOwn(n.binding, node.as);
  if (typeof node.as === "string" && (isRuleName(node.as) || binds(group) || [...walk(node)].some(([, n]) => n.type === "repeat" && binds(n)))) {
    problems.push(err("schema", at, `\`as\` '${node.as}' is a name the grammar or a \`binding\` already gives a value`));
  }
  if (depth || !(node.children || []).some((k) => isObj(k) && k.type === "repeat")) return;
  if (typeof node.as !== "string") problems.push(err("schema", here(path), "a repeat holding a repeat names its index with `as`: inside, `i` is the inner repeat's"));
  if ("binding" in node) problems.push(err("schema", here(path, { property: ["binding"] }), "a repeat holding a repeat takes no `binding`: the inner repeat's hides it"));
  if (hasKey(node.children, "ease")) problems.push(err("schema", here(path), "nothing under a nested repeat eases: an ease slot is keyed by the inner index alone"));
  problems.push(info("repeat", here(path), NEST_NOTE));
}

export function checkRepeat(doc, problems) {
  function walkR(node, path, depth, inEach, group) {
    const isRepeat = node.type === "repeat";
    // schemacheck.js checks types, not ranges: $defs/node_repeat's count, restated.
    if (isRepeat && !(nodeRepeatCount(node) !== null && node.count <= 16)) {
      problems.push(err("schema", here(path), "a repeat's count is a literal 0..16"));
    }
    if (isRepeat && (inEach || (depth && !group))) {
      const where = inEach ? "an each container's row template" : "another repeat outside a shapes group";
      problems.push(err("schema", here(path), `a repeat nested inside ${where} is refused`));
    } else if (isRepeat && depth > 1) {
      problems.push(err("schema", here(path), "a repeat nests one level deep in a shapes group: the panel does not draw this one (F112)"));
    }
    if (isRepeat && group) checkGroupRepeat(node, path, depth, group, problems);
    const childInEach = inEach || isObj(node.each);
    const kids = Array.isArray(node.children) ? node.children : [];
    kids.forEach((child, i) => isObj(child) && walkR(child, `${path}/${i}`, node.type === "shapes" ? 0 : depth + isRepeat,
      childInEach, node.type === "shapes" ? node : group));
  }
  for (const [path, root] of roots(doc)) {
    if (root.type === "repeat") problems.push(err("schema", here(path), "a repeat has no parent to expand into"));
    walkR(root, path, 0, false, null);
  }
}

// --- unrolled runs that could be a repeat (UI-51) ---------------------------------

/* Keys whose numbers may step from one sibling to the next. Never `points`: there `i` is the point's own index (UI-43, #952). */
const RUN_STEP_KEYS = new Set(["at", "width", "height", "rotate"]);
const RUN_MIN = 3, RUN_NOTE_BYTES = 256;

const jsonValues = (v) => (Array.isArray(v) ? 1 + v.reduce((s, x) => s + jsonValues(x), 0)
  : v !== null && typeof v === "object" ? 1 + Object.values(v).reduce((s, x) => s + jsonValues(x), 0) : 1);
const runShape = (v) => (Array.isArray(v) ? `[${v.map(runShape)}]`
  : v !== null && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${runShape(v[k])}`)}}`
    : typeof v === "number" ? "#" : JSON.stringify(v));
const runBlocked = (n) => n === null || typeof n !== "object" || "each" in n || n.type === "repeat" || n.type === "shapes"
  || (Array.isArray(n.children) && n.children.some(runBlocked));

function* numberLeaves(v, path = []) {
  if (typeof v === "number") yield [path, v];
  else if (Array.isArray(v)) for (const [k, x] of v.entries()) yield* numberLeaves(x, [...path, k]);
  else if (v !== null && typeof v === "object") for (const k of Object.keys(v).sort()) yield* numberLeaves(v[k], [...path, k]);   // runShape's order
}

/* Inside a repeat `i` and `total` are the instance's: a sibling that reads a state key by either name would change meaning. */
const readsIndex = (n) => /"(\$|expr)":"[^"]*\b(i|total)\b/.test(JSON.stringify(n));

/* The run from kids[i], stepping as kids[i] to kids[i + 1] does: its end and the steps as [path, first, step], or null. */
function runFrom(kids, i) {
  const ok = (n) => n !== null && typeof n === "object" && !runBlocked(n) && !("id" in n) && !readsIndex(n);
  if (i + 2 >= kids.length || !ok(kids[i])) return null;
  const shape = runShape(kids[i]), a = [...numberLeaves(kids[i])];
  if (!ok(kids[i + 1]) || runShape(kids[i + 1]) !== shape) return null;
  const steps = [...numberLeaves(kids[i + 1])].map(([p, v], k) => [p, a[k][1], v - a[k][1]]);
  if (steps.some(([p, , d]) => d !== 0 && !RUN_STEP_KEYS.has(p[0]))) return null;
  let j = i + 2;
  for (; j < kids.length && ok(kids[j]) && runShape(kids[j]) === shape; j++) {
    const leaves = [...numberLeaves(kids[j])];
    if (!steps.every(([, a0, d], k) => Math.abs(leaves[k][1] - (a0 + (j - i) * d)) <= 1e-9)) break;
  }
  const moving = steps.filter(([, , d]) => d !== 0);
  return j - i >= RUN_MIN && moving.length ? { end: j, steps: moving } : null;
}

const exprNum = (x) => String(Number(x.toFixed(6)));
const aboutBytes = (b) => (b >= 1024 ? `${(b / 1024).toFixed(1)} KB` : `${Math.floor(b / 100) * 100} B`);

/** A note on each run of 3 or more siblings that differ only by a constant step in `at`, `width`, `height` or `rotate`. */
export function checkRepeatRuns(doc, problems) {
  let small = 0, smallBytes = 0;
  for (const [path, node, scope] of walkDoc(doc)) {
    const kids = node.children;
    if (scope.inRepeat || scope.inEach || node.type === "repeat" || "each" in node || !Array.isArray(kids)) continue;
    for (let i = 0; i < kids.length;) {
      const run = runFrom(kids, i);
      if (!run) { i++; continue; }
      const { end: j, steps } = run;
      const len = j - i, reps = Math.ceil(len / 16);
      const saved = kids.slice(i, j).reduce((s, k) => s + jsonValues(k), 0) - reps * (4 + jsonValues(kids[i]) + steps.length);
      const bytes = 4 * saved - 48 * reps;   // fitted to wasm32 heap_live on lumilang/examples, 2026-10-05
      if (bytes > 0 && bytes < RUN_NOTE_BYTES) { small++; smallBytes += bytes; }
      if (bytes >= RUN_NOTE_BYTES) {
        const [p, a, d] = steps[0];
        problems.push(info("repeat", here(`${path}/${i}`), `children ${i} to ${j - 1} differ only by a constant step in `
          + `\`${p[0]}\`: as ${reps === 1 ? "a repeat" : `${reps} repeats of up to 16`} they hold about ${aboutBytes(bytes)} less heap `
          + `on the panel (${p.join(".")}: {"expr": "${exprNum(a)} ${d < 0 ? "-" : "+"} i * ${exprNum(Math.abs(d))}"})`));
      }
      i = j;
    }
  }
  if (smallBytes >= 1024) {
    problems.push(info("repeat", here("root"), `${small} shorter runs of siblings differ only by a constant step too: `
      + `as repeats they hold about ${aboutBytes(smallBytes)} less heap on the panel in all`));
  }
}

// --- shapes (UI-59) -----------------------------------------------------------

// A shape is drawn by its group: it takes no touch and joins no layout, so a class it names says neither.
const SHAPE_REFUSED_KEYS = [...LAYOUT_KEYS.filter((k) => k !== "width" && k !== "height"), "padding", "while"];

function checkShapeClasses(doc, path, n, problems) {
  const styles = doc.classes || {};
  for (const name of nodeStyleNames(n)) {
    const body = styles[name];
    const bodies = body && typeof body === "object" ? [body, ...Object.values(body.when || {})] : [];
    const refused = [...new Set(bodies.flatMap((b) => Object.keys(b || {}).filter((k) => SHAPE_REFUSED_KEYS.includes(k))))];
    if (refused.length) {
      problems.push(err("shapes", here(path, { property: ["class"] }), `class '${name}' states ${refused.join(", ")}, `
        + "which a shape in a group never reads: it takes no touch and joins no layout"));
    }
  }
}

/** A node's children that are widgets: a group draws its own. @req UI-59 */
function widgetChildren(node) {
  return node.type === "shapes" ? [] : node.children || [];
}

/** A group's shapes once every repeat is expanded, and the points they hold: lumilang_shapes.inc's shapes_count(). */
function shapesIn(kids) {
  let shapes = 0, points = 0;
  for (const k of kids) {
    const c = nodeRepeatCount(k);
    const part = c === null ? { shapes: 1, points: Array.isArray(k.points) ? k.points.length : 0 } : shapesIn(k.children || []);
    shapes += (c ?? 1) * part.shapes;
    points += (c ?? 1) * part.points;
  }
  return { shapes, points };
}

// lumilang_shapes.inc's SHAPES_REPS_MAX: a shape past it would lose its outer repeat's index.
const REPS_MAX = 255;

/** The repeat entries a group's shapes take at most, shapes_count()'s `reps`: one per repeat, or with `as` one per
 * instance of each repeat or run of shapes inside it. */
const repeatEntries = (kids) => kids.filter((k) => nodeRepeatCount(k) !== null).reduce((sum, k) => {
  const inside = (k.children || []).filter(isObj), parts = inside.filter((s) => s.type === "repeat").length;
  return sum + (typeof k.as === "string" ? k.count : 1) * (parts + (inside.length > parts ? 1 : 0));
}, 0);

// @req UI-59
export function checkShapes(doc, problems) {
  for (const [path, n, scope] of walkDoc(doc)) {
    if (n.type === "shapes") {
      if (scope.inRepeat || scope.inEach) {
        problems.push(err("shapes", here(path), `a shapes group inside ${scope.inRepeat ? "a repeat" : "an each"} is refused - `
          + "it updates alone, outside the instance that built it"));
      }
      const { shapes, points } = shapesIn(n.children || []);
      if (shapes > SHAPES_MAX) {
        problems.push(err("shapes", here(path, { property: ["children"] }), `a shapes group of ${shapes} shapes (${points} points, `
          + `repeats expanded) is past the device's limit of ${SHAPES_MAX} - the panel draws none of it (CAP-1)`));
      }
      const reps = repeatEntries(n.children || []);
      if (reps > REPS_MAX) {
        problems.push(err("shapes", here(path, { property: ["children"] }), `a shapes group of ${reps} repeat instances is past `
          + `the device's limit of ${REPS_MAX} - the panel draws none of it (F113)`));
      }
      for (const name of Object.keys(n.binding || {}).filter((k) => isRuleName(k))) {
        problems.push(err("shapes", here(path, { property: ["binding", name] }), `binding '${name}' is a name the `
          + "expression grammar binds by rule; an expression would never read it"));
      }
    }
    if (scope.inShapes) checkShapeClasses(doc, path, n, problems);
  }
}

// --- at (UI-51) ----------------------------------------------------------------

// Stated `hug`, or unstated where the default is content.
function hugs(node, parent, axis) {
  if (axis in node) return node[axis] === "hug";
  const kind = parent ? parent.type : null;
  return kind === "row" ? axis === "width" : kind === "col" ? axis === "height" : kind === "box" || kind === "shapes";
}

// @req UI-51
export function checkAt(doc, problems) {
  const seen = new Map(), kids = new Map();
  function walkA(node, path, parent, inRepeat) {
    seen.set(node, [path, parent]);
    if ("at" in node && (!parent || !["box", "shapes"].includes(parent.type))) {
      problems.push(err("schema", here(path), `\`at\` places a widget inside a box, and this one sits in ${parent ? parent.type : "no parent"}`));
    }
    const isRepeat = nodeRepeatCount(node) !== null;
    if (parent && !isRepeat) kids.set(parent, [...(kids.get(parent) || []), "at" in node]);
    (node.children || []).forEach((child, i) => walkA(child, `${path}/${i}`, isRepeat ? parent : node, inRepeat || isRepeat));
  }
  for (const [path, root] of roots(doc)) walkA(root, path, null, false);
  for (const [box, flags] of kids) {
    const [path, parent] = seen.get(box);
    const sized = patched(doc, box, null);   // a size its class states is its own (#1008)
    const hugging = hugs(sized, parent, "width") || hugs(sized, parent, "height");
    if (box.type === "box" && flags.every(Boolean) && hugging) {
      problems.push(warn("at", here(path), "this box hugs and holds only `at` children, which take "
        + "no space - it is as small as its padding and they all sit at its centre"));
    } else if (box.type === "shapes" && hugging) {
      problems.push(warn("at", here(path), "this shapes group hugs, and nothing it draws has a size of its own - "
        + "give it a width and a height"));
    }
  }
}

// --- expressions, each where it sits (UI-41/UI-43/UI-44/UI-50/UI-51) --------

/* A bound `height`/`rotate`/`hidden`/`disabled`/`checked`: no per-frame or resize trigger. */
export function checkHExprOne(path, h, problems, inRepeat = false, prop = "height", property = [prop], where = undefined, names = null) {
  exprFindings(h.expr, here(path, where ? { where, property } : { property }), problems);
  const refused = unboundRuleNames(h.expr, names ?? new Set(inRepeat ? EXPR_CONTEXTS.bound.repeat : []));
  for (const [name, token] of byName(refused)) {
    problems.push(err("schema", here(path, { property, token }), `bound '${prop}' expression references `
      + `'${name}', which has no per-frame or `
      + "resize trigger there - it would render "
      + "frozen between state changes"));
  }
}

/* A `%` in a bound size is of the parent's content box, read as its own part:
 * inside a function it would not scale with that box. @req UI-55 */
function checkSizePct(path, prop, src, problems) {
  const calls = [];
  let call = false;
  for (const t of lexExpr(src)) {
    const text = src.slice(t.at, t.end);
    if (t.type === "call") call = true;
    else if (text === "(") { calls.push(call); call = false; }
    else if (text === ")") calls.pop();
    else if (t.type === "number" && text.endsWith("%") && calls.includes(true)) {
      problems.push(err("schema", here(path, { property: [prop], token: { at: t.at, end: t.end } }),
        `\`${text}\` inside a function - a \`${prop}\` expression reads \`%\` of the parent's `
        + "content box as a part of its own, which a function would not scale; keep it outside"));
    }
  }
}

/* A points coordinate: desugared units; `progress` only in a `repeat` block, bound by its `period`. */
function checkPointsExpr(site, problems) {
  const loc = here(site.path, { where: site.path + site.suffix, property: site.property });
  exprFindings(site.src, loc, problems, true);
  if (scanExpr(site.src, true).error) return;
  for (const [name, token] of unboundRuleNames(site.src, site.names)) {
    problems.push(err("schema", { ...loc, token }, `references '${name}', which only a \`repeat\` block's `
      + "`period` binds - here it is always 0"));
  }
  const progress = readNames(site.src, (n) => n === "progress").get("progress");
  if (progress && site.names.has("progress") && !site.node.points[site.property[1]].repeat.period) {
    problems.push(err("schema", { ...loc, token: progress }, "references 'progress' but this "
      + "'repeat' block states no 'period' - renders frozen at progress=0"));
  }
}

/* A `set` value, read once at the tap: nothing but state is bound there. */
function checkSetExpr(site, problems) {
  const loc = here(site.path, { where: site.path + site.suffix, property: site.property });
  exprFindings(site.src, loc, problems);
  for (const [name, token] of byName(unboundRuleNames(site.src, site.names))) {
    problems.push(err("schema", { ...loc, token }, `a \`set\` expression is read once, at the ${site.path === "on" ? "swipe" : "tap"}: '${name}' is not bound there`));
  }
}

export function checkExprs(doc, problems) {
  for (const site of swipeSetExprs(doc)) checkSetExpr(site, problems);
  for (const site of docExprs(doc)) {
    if (site.kind === "set") {
      checkSetExpr(site, problems);
      continue;
    }
    const prop = site.property[0];
    if (site.kind === "bound") {
      checkHExprOne(site.path, { expr: site.src }, problems, site.scope.inRepeat, prop, site.property, undefined, site.names);
    } else if (site.kind === "at") {
      checkHExprOne(site.path, { expr: site.src }, problems, site.scope.inRepeat, site.suffix.slice(1), site.property,
        site.path + site.suffix, site.names);
    }
    if (site.kind === "bound" && (prop === "width" || prop === "height")) checkSizePct(site.path, prop, site.src, problems);
    else if (site.points) checkPointsExpr(site, problems);
  }
  /* A class's `while` conditions read state as a node's do. @req UI-66 */
  for (const [name, st] of Object.entries(isObj(doc.classes) ? doc.classes : {})) {
    (Array.isArray(st?.while) ? st.while : []).forEach((en, i) => {
      if (isObj(en) && typeof en.expr === "string") {
        checkHExprOne(`classes/${name}`, { expr: en.expr }, problems, false, "while", ["while", i], `style '${name}'.while[${i}]`);
      }
    });
  }
}

// --- lines --------------------------------------------------------------

const SHAPES = ["line", "polygon"];
const LINE_SHAPES = ["points", "needle", "ticks"];

function checkLineShapes(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    if (n.type !== "line") continue;
    const stated = LINE_SHAPES.filter((k) => k in n);
    if (stated.length > 1) {
      const [winner, ...losers] = stated;
      const named = stated.length === 2
        ? `both \`${stated[0]}\` and \`${stated[1]}\``
        : `${stated.slice(0, -1).map((k) => `\`${k}\``).join(", ")} and \`${stated[stated.length - 1]}\``;
      const verb = losers.length === 1 ? "is" : "are";
      const losersNamed = losers.map((k) => `\`${k}\``).join(" and ");
      problems.push(warn("line", here(path), `a line carries ${named} - `
        + `\`${winner}\` wins, ${losersNamed} ${verb} silently unused`));
    }
  }
}

function checkLineStyleRefs(doc, problems) {
  const lineClasses = new Set();
  for (const [, n] of walkDoc(doc)) {
    if (!SHAPES.includes(n.type)) continue;
    styleNames(n.class).forEach((x) => lineClasses.add(x));
    for (const patch of Object.values(n.when || {})) {
      if (patch && typeof patch === "object") styleNames(patch.class).forEach((x) => lineClasses.add(x));
    }
  }
  for (const [name, body] of Object.entries(doc.classes || {})) {
    if (LINE_KEYS.some((k) => k in body) && !lineClasses.has(name)) {
      problems.push(styleFinding(info, "line", name, " carries line keys and no line references it"));
    }
  }
}

const LUMILANG_POINTS_MAX_EXPANDED = 16;

function linePtItemCount(item) {
  if (Object.keys(positionCoords(item)).length) return 1;
  if (item && typeof item === "object" && item.repeat && typeof item.repeat === "object") {
    const count = item.repeat.count ?? 1;
    return (Number.isInteger(count) && count >= 1) ? count : 1;
  }
  return 0;
}

function lineStyleHas(doc, n, key) {
  const styles = doc.classes || {};
  const names = nodeStyleNames(n);
  return [...names].some((nm) => styles[nm] && typeof styles[nm] === "object" && key in styles[nm]);
}

// schemacheck.js checks a node's own properties only; $defs/position, restated. @req UI-50
function checkPositionShape(path, i, item, problems) {
  const c = positionCoords(item);
  const cart = "x" in c && "y" in c, polar = "radius" in c && "angle" in c;
  if (!Array.isArray(item) && cart === polar) {
    problems.push(err("schema", here(path, { where: `${path}.points[${i}]`, property: ["points", i] }),
      "a position is {x, y} or {radius, angle}, exactly one"));
  } else if (typeof c.radius === "number" && !(c.radius >= 0 && c.radius <= 50)) {
    problems.push(err("schema", here(path, { where: `${path}.points[${i}].radius`, property: ["points", i, "radius"] }),
      `${c.radius} is outside 0..50`));
  }
}

function checkLinePoints(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    if (!SHAPES.includes(n.type)) continue;
    const pts = n.points;
    if (!Array.isArray(pts)) continue;
    let total = 0;
    pts.forEach((item, i) => {
      total += linePtItemCount(item);
      if (Object.keys(positionCoords(item)).length) checkPositionShape(path, i, item, problems);
    });
    const least = n.type === "polygon" ? 3 : 2;
    if (total < least) {
      problems.push(err("schema", here(path), `points expands to ${total} vertex(es) - a ${n.type} needs at least ${least}`));
    }
    if (total > LUMILANG_POINTS_MAX_EXPANDED) {
      problems.push(err("budget", here(path), `points expands to ${total} vertices, exceeds the cap of ${LUMILANG_POINTS_MAX_EXPANDED}`));
    }
    if (n.type === "line" && lineStyleHas(doc, n, "fill_color")) {
      problems.push(warn("line", here(path), "`fill_color` resolves on this "
        + "line, which is an open stroke and never "
        + "fills - a closed, filled shape is a "
        + "`polygon` (UI-50)"));
    }
  }
}

// @req UI-50
function checkShapeSize(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    if (!SHAPES.includes(n.type)) continue;
    for (const axis of ["width", "height"]) {
      if (n[axis] === "hug") {
        problems.push(err("schema", here(path), `a ${n.type} has no content to hug - `
          + `\`${axis}\` is pixels, millimetres, \`fill\` or a percentage`));
      }
    }
  }
}

/* Decimals in a position: two at most, and a plain number says what `{"expr": "13.5"}` would. @req UI-50 @req UI-51 */
const PLAIN_NUMBER = /^\s*(\d+(?:\.\d+)?)\s*$/;
const decimals = (v) => { const m = /\.(\d+)(?:e|$)/i.exec(String(v)); return m ? m[1].length : 0; };

function checkCoordNumbers(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    const items = [];
    if ("at" in n) items.push(["at", n.at]);
    if (Array.isArray(n.points) && SHAPES.includes(n.type)) n.points.forEach((p, i) => items.push([`points[${i}]`, p]));
    for (const [where, item] of items) {
      const head = where === "at" ? ["at"] : ["points", Number(/\d+/.exec(where)[0])];
      for (const [name, c] of Object.entries(positionCoords(item))) {
        const seg = Array.isArray(item) ? ["x", "y"].indexOf(name) : name;
        const loc = here(path, { where: `${path}.${where}.${seg}`, property: [...head, seg] });
        if (typeof c === "number" && !Number.isFinite(c)) {
          problems.push(err("schema", loc, `${c} is not a finite number`));
        } else if (typeof c === "number" && name !== "angle" && decimals(c) > 2) {
          problems.push(err("schema", loc, `${c} has more than two decimals - the panel keeps 1/640 of a percent and draws whole pixels`));
        } else if (c && typeof c === "object" && typeof c.expr === "string" && Object.keys(c).length === 1) {
          const m = PLAIN_NUMBER.exec(c.expr), v = m && Number(m[1]);
          const top = name === "radius" ? 50 : name === "angle" ? Infinity : 100;
          if (m && v <= top && decimals(m[1]) <= 2) {
            problems.push(info("expr", loc, `constant expression {"expr": "${m[1]}"} can be written ${m[1]}`));
          }
        }
      }
    }
  }
}

export function checkLine(doc, problems) {
  checkShapeSize(doc, problems);
  checkLineShapes(doc, problems);
  checkLineStyleRefs(doc, problems);
  checkLinePoints(doc, problems);
  checkCoordNumbers(doc, problems);
}

// --- gradients --------------------------------------------------------------

export function checkGrad(doc, problems) {
  const fillClasses = classesOf(doc, "bar", "slider");
  for (const [name, body] of Object.entries(doc.classes || {})) {
    if ("gradient_direction" in body && !("gradient_to" in body)) {
      problems.push(styleFinding(warn, "gradient", name, " sets `gradient_direction` and no "
        + "`gradient_to`: a direction with no far stop is "
        + "not a gradient and nothing is drawn"));
    }
    if ("gradient_to" in body && !("background_color" in body) && !fillClasses.has(name)) {
      problems.push(styleFinding(warn, "gradient", name, " sets `gradient_to` and no "
        + "`background_color`: outside a `bar` or `slider` the "
        + "near stop is `background_color`, so this ramp has "
        + "only one end"));
    }
  }
}

// --- ease (UI-49) ------------------------------------------------------------

// panel/main/lumilang_prop.inc's LUMILANG_EASE_SLOTS; test_lumilang.py holds the two equal.
export const EASE_SLOTS = 16;
const EASE_PROPS = lumilangSchema.$defs.ease.oneOf[1].properties;

/* schemacheck.js validates a node's own properties, not inside a binding. */
function easeShapeOk(e) {
  if (e === "follow") return true;
  if (typeof e !== "object" || e === null || Array.isArray(e)) return false;
  const tf = EASE_PROPS.timing_function, d = EASE_PROPS.duration;
  return Object.entries(e).every(([k, v]) => (k === "timing_function" ? tf.enum.includes(v)
    : k === "duration" && Number.isInteger(v) && v >= d.minimum && v <= d.maximum));
}

function eased(v, keys, parent, mult, out) {
  walkCopies(v, keys, parent, mult, (x, k, p, m) => {
    const is = "ease" in x && ("$" in x || "expr" in x) && !("type" in x);
    if (is) out.push([k, p, m, x]);
    return is;
  });
}

function easeSlots(keys, parent, mult) {
  const key = keys[keys.length - 1];
  if (["binding", "at"].includes(keys[keys.length - 2]) || ["width", "height", "rotate"].includes(key)) return mult;
  if (key === "value" && ("type" in parent || keys[keys.length - 2] === "needle")) return 1;
  return null;
}

// @req UI-49
export function checkEase(doc, problems) {
  const found = [];
  let slots = 0;
  for (const [path, root] of roots(doc)) eased(root, [path], {}, 1, found);
  for (const [keys, parent, mult, binding] of found) {
    const at = here(keys.join("/"));
    const key = keys[keys.length - 1];
    const n = easeSlots(keys, parent, mult);
    if (!easeShapeOk(binding.ease)) {
      problems.push(err("schema", at, `\`ease\` is "follow" or {timing_function, duration}, the timing_function one of `
        + `${EASE_PROPS.timing_function.enum.join(", ")} and duration 0..${EASE_PROPS.duration.maximum}`));
      continue;
    }
    if (n === null) {
      problems.push(err("ease", at, `\`ease\` on \`${key}\` - only a \`value\`, `
        + "a `width`, a `height`, an `at` coordinate, a `rotate` or a repeat's `binding` entry sweeps (UI-49)"));
      continue;
    }
    if (slots <= EASE_SLOTS && slots + n > EASE_SLOTS) {
      problems.push(err("ease", at, `this binding takes eased slots ${slots + 1}..${slots + n}, and the renderer eases `
        + `${EASE_SLOTS} - past that it snaps (UI-49)`));
    }
    slots += n;
    if (key === "height" || key === "width") {
      problems.push(warn("ease", at, `an eased \`${key}\` relayouts its parent on every `
        + "frame of the sweep; ease a `value` or a line's points "
        + "where the design allows (UI-49)"));
    }
  }
}

// --- drag (UI-57) -------------------------------------------------------------

const DRAG_EVENTS = ["drag", "drag_end", "drag_cancel"];
const DRAG_PARTS = ["x", "y", "angle", "radius"];
// panel/main/lumilang_expr.h's LUMIEXPR_NAME_LEN - 1: the longest key local state keeps.
const DRAG_KEY_MAX = 15;

/* One drag's parts: a range that runs forwards, a step inside it, one key each. */
function checkDragParts(path, drag, problems) {
  if (("x" in drag || "y" in drag) && ("angle" in drag || "radius" in drag)) {
    problems.push(err("drag", here(path, { property: ["drag"] }), "drag: x/y or angle/radius, not both - one finger is read one way"));
  }
  const keys = new Set();
  for (const part of DRAG_PARTS.filter((p) => p in drag)) {
    const p = drag[part];
    const at = here(path, { property: ["drag", part] });
    if (!(p.min < p.max)) problems.push(err("drag", at, `drag.${part}: min ${p.min} must be below max ${p.max}`));
    if (p.step > p.max - p.min) problems.push(err("drag", at, `drag.${part}: step ${p.step} is larger than the range`));
    if (p.set.length > DRAG_KEY_MAX) {
      problems.push(err("drag", at, `drag.${part}.set '${p.set}' is over ${DRAG_KEY_MAX} bytes, the longest key the device writes locally`));
    }
    if (keys.has(p.set)) problems.push(err("drag", at, `drag.${part} writes '${p.set}', which another part of this drag writes`));
    keys.add(p.set);
  }
  for (const flag of ["pressed", "past"].filter((f) => typeof drag[f] === "string")) {
    if (keys.has(drag[flag])) problems.push(err("drag", here(path, { property: ["drag", flag] }), `drag.${flag} '${drag[flag]}' is a part's key too: the flag and the value need a key each`));
  }
  if (drag.pressed !== undefined && drag.pressed === drag.past) problems.push(err("drag", here(path, { property: ["drag", "past"] }), "drag.past and drag.pressed name one key"));
  checkDragRelease(path, drag, problems);
  checkDragZone(path, drag, problems);
}

/* `rest` and `threshold` inside the part's range, `rest` only where a spring reads it, one threshold a drag. @req UI-91 */
function checkDragRelease(path, drag, problems) {
  const parts = DRAG_PARTS.filter((p) => isObj(drag[p]));
  for (const part of parts) {
    const p = drag[part];
    const at = here(path, { property: ["drag", part] });
    if (p.rest !== undefined && drag.release !== "spring") problems.push(err("drag", at, `drag.${part}.rest is read by release: spring only`));
    if (p.rest !== undefined && !(p.rest >= p.min && p.rest <= p.max)) problems.push(err("drag", at, `drag.${part}.rest ${p.rest} is outside ${p.min}..${p.max}`));
    if (p.threshold !== undefined && !(p.threshold > p.min && p.threshold < p.max)) {
      problems.push(err("drag", at, `drag.${part}.threshold ${p.threshold} must lie inside ${p.min}..${p.max}, or no finger passes it`));
    }
  }
  if (parts.filter((p) => drag[p].threshold !== undefined).length > 1) problems.push(err("drag", here(path, { property: ["drag"] }), "one threshold a drag: on.threshold fires once per gesture"));
  if (drag.past !== undefined && !parts.some((p) => drag[p].threshold !== undefined)) problems.push(err("drag", here(path, { property: ["drag", "past"] }), "drag.past is set while a part is past its threshold, and no part has one"));
}

/* A length's millimetres, or null for device pixels: two lengths compare only in one unit. */
const mmOf = (v) => (typeof v === "string" ? parseFloat(v) : null);

/* The ring and `travel`: one spelling of the ring, on a polar drag, running outwards; travel only where it is read. */
function checkDragZone(path, drag, problems) {
  const at = here(path, { property: ["drag"] });
  const ring = drag.zone?.ring;
  const polar = "angle" in drag || "radius" in drag;
  if ("min_radius" in drag && drag.min_radius >= (drag.max_radius ?? 50)) {
    problems.push(err("drag", at, "drag: min_radius must be below max_radius"));
  }
  if (ring && ("min_radius" in drag || "max_radius" in drag)) {
    problems.push(err("drag", at, "drag: zone.ring and min_radius/max_radius say the same thing twice - keep the ring, in millimetres"));
  }
  if (ring && !polar) problems.push(err("drag", at, "drag: zone.ring is read by an angle or radius part, and this drag has neither"));
  const [inner, outer] = [ring?.inner, ring?.outer];
  if (inner !== undefined && outer !== undefined && (mmOf(inner) === null) === (mmOf(outer) === null)
      && (mmOf(inner) ?? inner) >= (mmOf(outer) ?? outer)) {
    problems.push(err("drag", at, `drag: zone.ring.inner ${inner} must be below its outer ${outer}`));
  }
  for (const part of ["x", "y"].filter((p) => drag[p]?.travel !== undefined && drag.mode !== "relative")) {
    problems.push(err("drag", here(path, { property: ["drag", part] }), `drag.${part}.travel is read in mode: relative; an absolute drag maps the node itself`));
  }
}

/* A drag's own events are emits; a tap or a change beside it is refused in v1, and so is a hold beside a drag
 * that takes the press as it lands, and any report from one whose value is put back on release. @req UI-91 */
function checkDragEvents(path, n, problems) {
  const on = n.on || {};
  for (const e of ["tap", "change"].filter((k) => k in on)) {
    problems.push(err("drag", here(path, { property: ["on", e] }), `on.${e} beside a drag: the press is the drag's`));
  }
  if (n.drag.start === "press" && "hold" in on) {
    problems.push(err("drag", here(path, { property: ["on", "hold"] }), "on.hold beside drag.start: press - the drag takes the press as the finger lands, so a hold never fires"));
  }
  const local = ["restore", "clear", "spring"].includes(n.drag.release);
  for (const e of DRAG_EVENTS.filter((k) => local && k in on)) {
    problems.push(err("drag", here(path, { property: ["on", e] }), `on.${e} beside drag.release: ${n.drag.release} - the value is put back on release, so it is the panel's alone`));
  }
  const crossing = DRAG_PARTS.some((p) => n.drag[p]?.threshold !== undefined);
  if (crossing !== ("threshold" in on)) {
    problems.push(err("drag", here(path, { property: crossing ? ["drag"] : ["on", "threshold"] }), crossing
      ? "a part's threshold fires on.threshold, and this node has none" : "on.threshold fires when a part passes its threshold, and no part has one"));
  }
  const act = on.threshold;
  if (isObj(act) && Object.keys(act).some((k) => k !== "emit" && k !== "set")) {
    problems.push(err("drag", here(path, { property: ["on", "threshold"] }), "on.threshold takes an emit, a set, or both"));
  }
  for (const e of DRAG_EVENTS.filter((k) => k in on)) {
    const act = on[e];
    if (typeof act === "object" && !("emit" in act)) {
      problems.push(err("drag", here(path, { property: ["on", e] }), `on.${e} reports a value: it takes an emit, not ${Object.keys(act)[0]}`));
    }
  }
}

/* The device's fast-patch table cap (LUMILANG_FAST_ENTRIES); a main-side test holds the two equal.
 * The table is heap, one 12-byte entry per bound property, while the screen is up. */
export const FAST_PATCH_ENTRIES = 256;
const FAST_PATCH_ENTRY_BYTES = 12;
const FAST_PATCH_NOTE = 48;
const SIZE_KEYS = new Set(["width", "height"]);
const NOT_PATCHED = new Set(["type", "id", "children", "class", "when", "drag", "each", "on", "binding", "style", "at", "points"]);
const NESTED_VALUES = ["needle", "motion", "poc_trend"];

/* Whether a value reads state: a `$` key, or an `expr` naming more than i and total. */
function readsState(v) {
  if (!isObj(v)) return false;
  if (typeof v.$ === "string") return !v.$.startsWith(".");
  return typeof v.expr === "string" && [...exprNames(v.expr)].some((n) => n !== "i" && n !== "total");
}

/* A conditional class: one entry, plus the deeper of the branches the device may take. */
function classEntries(ref) {
  if (Array.isArray(ref)) return ref.reduce((sum, r) => sum + classEntries(r), 0);
  if (!isObj(ref) || !("then" in ref || "else" in ref)) return 0;
  return (readsState(ref) ? 1 : 0) + Math.max(classEntries(ref.then), classEntries(ref.else));
}

/* A line's points take one entry when an expression in them reads state and none animates them. */
function pointsEntries(points) {
  const names = new Set();
  keysRead(points, names);
  return names.has("tick") || names.has("progress") || ![...names].some((k) => !isRuleName(k)) ? 0 : 1;
}

/* One node's entries, as the device's build records them. */
function ownPatchEntries(n) {
  const bound = ([k, v]) => !NOT_PATCHED.has(k) && (SIZE_KEYS.has(k) ? isObj(v) && ("$" in v || "expr" in v) : readsState(v));
  let own = Object.entries(n).filter(bound).length;
  if (isObj(n.at) && Object.values(positionCoords(n.at)).some(readsState)) own++;
  if (Array.isArray(n.points)) own += pointsEntries(n.points);
  own += NESTED_VALUES.filter((k) => readsState(n[k]?.value)).length;
  // A button's or an arc's text label is styled by the same classes, and records them again.
  own += classEntries(n.class) * (["button", "arc"].includes(n.type) && "text" in n ? 2 : 1);
  own += Object.values(n.on || {}).filter((a) => isObj(a) && isObj(a.emit) && readsState(a.emit)).length;
  return own;
}

/* A node as a device in `classes` builds it: its `when` patches applied in order. */
function patchedFor(node, classes) {
  let out = node;
  for (const cls of DEVICE_CLASSES.filter((c) => classes.includes(c) && isObj(node.when?.[c]))) out = { ...out, ...node.when[cls] };
  return out;
}

/* The entries a build on a device in `classes` records; a node hidden outright records none. */
export function countPatchEntries(node, classes) {
  if (!isObj(node)) return 0;
  const n = patchedFor(node, classes);
  if (n.hidden === true) return 0;
  const kids = Array.isArray(n.children) ? n.children : [];
  const inner = kids.reduce((sum, k) => sum + countPatchEntries(k, classes), 0);
  const c = nodeRepeatCount(n);
  if (c !== null) return c * inner;
  if (n.type === "shapes") {
    const names = new Set();
    keysRead(n, names);
    return names.size ? 1 : 0;
  }
  return ownPatchEntries(n) + inner;
}

/* Every device a document may meet, as its additive classes: shape, size, orientation. */
const CLASS_SETS = [[], ["round"]].flatMap((shape) => [["compact"], ["regular"], ["regular", "wide"], ["compact", "wide"]]
  .flatMap((size) => [["portrait"], ["landscape"]].map((o) => [...shape, ...size, ...o])));

/* A screen built again on every state change: a look on a state key rides each build instead of a patch. @req UI-66 */
function checkRebuiltLooks(doc, problems, why) {
  const watched = (n) => isObj(n.on?.change) && ("$" in n.on.change || "expr" in n.on.change);
  const used = new Set([...walkDoc(doc)].flatMap(([, n]) => styleNames(n.class)));
  const read = ([at]) => !at.startsWith("classes/") || used.has(at.split("/")[1]);   /* a class no node uses is never built */
  const data = [...whileLists(doc)].some((wl) => read(wl) && wl[1].some((en) => isObj(en) && ("$" in en || "expr" in en)))
    || [...walkDoc(doc)].some(([, n]) => watched(n));
  if (!data) return;
  problems.push(info("while", here("root"), `screen '${doc.id}' has ${why}, so every state change builds it again: `
    + "a look on a state key is carried across each build - no restart, no jump - but each change costs a build, not a patch"));
}

/* The most a build records, every state-hidden node counted as shown. @req UI-57 */
export function checkFastPatch(doc, problems) {
  const why = [[...walkDoc(doc)].some(([, n]) => "each" in n) && "an `each` list", (doc.layers || []).length && "`layers`"];
  if (why.some(Boolean)) {
    checkRebuiltLooks(doc, problems, why.filter(Boolean).join(" and "));
    return;
  }
  const [classes, n] = CLASS_SETS.map((c) => [c, countPatchEntries(doc.root, c)]).reduce((a, b) => (b[1] > a[1] ? b : a));
  const where = `screen '${doc.id}' can bind up to ${n} properties on a ${classes.join(" ")} panel`;
  if (n > FAST_PATCH_ENTRIES) {
    problems.push(warn("budget", here("root"), `${where}, over the device's ${FAST_PATCH_ENTRIES}: every state change `
      + "rebuilds it and a drag updates only on release"));
  } else if (n > FAST_PATCH_NOTE) {
    problems.push(info("budget", here("root"), `${where}: its patch table takes about ${n * FAST_PATCH_ENTRY_BYTES} B of heap while it is up`));
  }
}

/* A hit shape needs a press to shape, no grab pad beside it, and pieces the panel will build. @req UI-88 */
export function checkHit(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    if (!("hit" in n)) continue;
    const at = here(path, { property: ["hit"] });
    const on = n.on || {};
    if (!("tap" in on || "hold" in on || "drag" in n)) {
      problems.push(err("hit", at, "hit: this node takes no press (no on.tap, on.hold or drag), so there is nothing to shape"));
    }
    if ("zone" in n || n.drag?.zone) {
      problems.push(err("hit", at, "hit: zone.pad has no meaning on a shaped node - the shape is its whole area. Draw the shape larger instead"));
    }
    for (const why of hitFaults(n.hit)) problems.push(err("hit", at, `hit: ${why}`));
  }
}

// @req UI-57
export function checkDrag(doc, man, problems) {
  const drags = [];
  const unpatched = (doc.layers || []).length > 0 || [...walkDoc(doc)].some(([, n]) => "each" in n);
  for (const [path, n, scope] of walkDoc(doc)) {
    const on = n.on || {};
    if ("zone" in n && !("tap" in on || "hold" in on)) {
      const why = "drag" in n ? "a drag says it in drag.zone" : "this node takes no press (no on.tap or on.hold)";
      problems.push(err("zone", here(path, { property: ["zone"] }), `zone: ${why}`));
    }
    if (!("drag" in n)) {
      for (const e of [...DRAG_EVENTS, "threshold"].filter((k) => k in on)) {
        problems.push(err("drag", here(path, { property: ["on", e] }), `on.${e} without a drag: nothing sends it`));
      }
      continue;
    }
    const at = here(path, { property: ["drag"] });
    if (scope.parents.some((p) => drags.includes(p))) problems.push(err("drag", at, "a drag inside a drag: one finger, one drag"));
    if (scope.inEach || scope.inRepeat) problems.push(err("drag", at, "a drag inside an each or a repeat: every instance would write the same key"));
    if (path.startsWith("layers/")) problems.push(err("drag", at, "a drag in a layer: the device cannot redraw it as the finger moves (#715)"));
    drags.push(path);
    checkDragParts(path, n.drag, problems);
    checkDragEvents(path, n, problems);
    if (unpatched) problems.push(info("drag", at, "this document has an each or a layer, so the device writes the drag's value on release, not as the finger moves"));
    const display = (man && man.display) || "colour";
    if (!animates(display)) problems.push(info("drag", at, `live tracking is dropped on the ${display} class: the value is written on release`));
  }
  checkFingerHidden(doc, problems);
}

/* A `hidden`, or a class picked by state outside a `shapes` group, that reads a key a finger writes while it is
 * down changes by a rebuild, which the device does not do under a finger: the screen holds still until release.
 * A `while` look shows, hides and recolours in place. @req UI-91 */
function checkFingerHidden(doc, problems) {
  const live = new Set();
  for (const [, n] of walkDoc(doc)) {
    if (!isObj(n.drag)) continue;
    for (const part of DRAG_PARTS) if (typeof n.drag[part]?.set === "string") live.add(n.drag[part].set);
    for (const flag of ["pressed", "past"]) if (typeof n.drag[flag] === "string") live.add(n.drag[flag]);
  }
  if (!live.size) return;
  const reads = (c) => (!isObj(c) ? [] : typeof c.$ === "string" ? [c.$] : typeof c.expr === "string" ? c.expr.match(/[A-Za-z_][\w.]*/g) || [] : []);
  for (const [path, n, scope] of walkDoc(doc)) {
    const sites = [["hidden", n.hidden]];
    if (!scope.inShapes) for (const c of Array.isArray(n.class) ? n.class : [n.class]) sites.push(["class", c]);
    for (const [prop, c] of sites) {
      const key = reads(c).find((k) => live.has(k));
      if (!key) continue;
      problems.push(warn("drag", here(path, { property: [prop] }), `${prop} reads '${key}', which a finger writes while it is down: `
        + "a change rebuilds the screen, so it holds still until release - use a `while` look (opacity, colour) instead"));
    }
  }
}

// --- layers -----------------------------------------------------------------

export function checkLayers(doc, problems) {
  (doc.layers || []).forEach((layer, i) => {
    const at = here(`layers/${i}`);
    const dismiss = layer.dismiss ?? "tap_outside";
    const hasTap = [...walk(layer.root)].some(([, n]) => "tap" in (n.on || {}));
    if (dismiss === "button" && !hasTap) {
      problems.push(err("layer", at, "dismiss is 'button' and nothing inside emits on tap"));
    }
    if (dismiss === "tap_outside" && !("dismiss" in (layer.on || {}))) {
      problems.push(err("layer", at, "dismiss is 'tap_outside' and there is no on.dismiss to emit"));
    }
    if (!(layer.hidden && typeof layer.hidden === "object")) {
      problems.push(info("layer", at, `'hidden' is not bound, so this layer is always ${layer.hidden ? "hidden" : "shown"}`));
    }
  });
}

// --- swipe ------------------------------------------------------------------

const SWIPE_SHADOWS = { left: "back", right: "back", up: "home" };
const SYSTEM_VERBS = new Set(["home", "exit", "quit"]);

/** UI-53: a swipe verb is the app's, never the runtime's `sys.` nor an exit
 * (TOUCH.md 18); the schema already refuses `down` and a bound verb. A
 * `set`-only swipe has no verb to hold. */
export function checkSwipe(doc, problems) {
  for (const [dir, act] of Object.entries(doc.on?.swipe || {})) {
    const at = here("on", { where: `on.swipe.${dir}`, property: ["swipe", dir] });
    const verb = typeof act?.emit === "string" ? act.emit : "";
    if (verb.startsWith("sys.")) {
      problems.push(err("swipe", at, `'${verb}' - the sys. prefix is the runtime's`));
    } else if (verb.split(".").some((p) => SYSTEM_VERBS.has(p))) {
      problems.push(err("swipe", at, `'${verb}' - the way out is the system's (TOUCH.md 18)`));
    }
    problems.push(info("swipe", at, `takes system ${SWIPE_SHADOWS[dir]}; the settings sheet's Home is the way out`));
  }
}

// --- while (UI-66) -----------------------------------------------------------
//
// A `while` list - in a class, an inline `style` or a node - holds looks, each
// under one condition: an interaction state, a `$` or an `expr`. Every entry
// that holds applies, layered in list order (a class's first, in `class`
// order, then the node's own). A `tap` or `hold` action, and a watched
// `on.change`, may carry a one-shot motion. motion.json `while` says what may
// move and what motion costs; looks.js says what a condition is.

// Native kinds whose pressed or checked look the renderer already draws.
const OWN_PRESS_LOOK = new Set(["button", "toggle", "slider"]);
const LAYER_COST = "renders the whole node through an LVGL transform layer, an offscreen buffer allocated whole "
  + "whenever the node is drawn and redrawn every frame it changes";
const W = motionData.while;
const LAYER_PROPS = new Set(W.layer_props);
const GLYPH_PX = W.rotation_glyph_px;
const FONT_PX = W.font_px;
const COST = W.cost;
/** Per display class that animates: how much motion may run at once. */
export const MOTION_BUDGET = W.budget;
const COLOUR_PROPS = new Set(["background_color", "color", "tint", "border_color", "arc_color", "track_color"]);
const SHAPE_TYPES = new Set(["polygon", "line"]);
const BENCH = "benchmarks/icon-spin-rotation.yml";
const MOTION_TRIGGERS = ["tap", "hold", "change"];
const CONDITIONS = ["state", "$", "expr"];
export { whileCondition } from "./looks.js";

/* A `while` list's entries or an `on` map's actions, each with its place: the shapes the schema
 * says only as "missing required property", said here in the document's own words. */
function* whileLists(doc) {
  for (const [name, st] of Object.entries(isObj(doc.classes) ? doc.classes : {})) {
    if (Array.isArray(st?.while)) yield [`classes/${name}/while`, st.while];
  }
  for (const [path, n] of walkDoc(doc)) {
    if (Array.isArray(n.while)) yield [`${path}/while`, n.while];
    if (isObj(n.style) && Array.isArray(n.style.while)) yield [`${path}/style/while`, n.style.while];
  }
}

/** A `while` entry with no condition or two, or with no look; an `on` motion with no action. */
export function checkWhileShape(doc, problems) {
  const said = new Set();
  const say = (path, msg) => { said.add(path); problems.push(err("schema", { path, where: path }, msg)); };
  for (const [at, list] of whileLists(doc)) {
    list.forEach((en, i) => {
      if (!isObj(en)) return;
      const which = CONDITIONS.filter((k) => k in en);
      if (which.length !== 1) {
        say(`${at}/${i}`, `a while entry needs exactly one condition: \`state\`, \`$\` or \`expr\`${which.length ? `, not ${which.map((k) => `\`${k}\``).join(" and ")}` : ""}`);
      } else if (!looksOf(en).length) {
        say(`${at}/${i}`, `a while entry needs a look to hold: one of ${LOOK_PROPS.map((k) => `\`${k}\``).join(", ")}`);
      }
    });
  }
  for (const [path, n] of walkDoc(doc)) {
    for (const trig of MOTION_TRIGGERS) {
      const act = isObj(n.on) ? n.on[trig] : undefined;
      if (!isObj(act)) continue;
      const watches = trig === "change" && ("$" in act || "expr" in act);
      if (!watches && !ACTION_KEYS.some((k) => k in act)) {
        say(`${path}/on/${trig}`, `\`on.${trig}\` needs an action - \`emit\`, \`nav\` or \`set\` - beside its motion`
          + (trig === "change" ? "; a motion with none watches a key: name it with `$` or `expr`" : ""));
      }
      if ("nav" in act && ("emit" in act || "set" in act)) say(`${path}/on/${trig}`, "`nav` stands alone: not beside `emit` or `set` (SPEC.md section 7)");
    }
  }
  return said;
}

/* Units the schema checks; here: `from` where a pass reads it. */
function checkFrom(obj, at, problems, repeating) {
  for (const [prop, t] of lookProps(obj)) {
    if ("from" in t && !repeating) {
      problems.push(warn("while", at, `\`${prop}.from\` is read by a repeating entry's passes only; `
        + "a held look moves from wherever the property is"));
    }
  }
}

/* A list's own entries: a condition written twice, and what only a repeating entry reads. */
function checkWhileList(list, at, problems, owner = "") {
  list.forEach((en, i) => {
    if (!isObj(en)) return;
    const loc = at(i);
    const into = collapsesInto(list, i);
    if (into >= 0) {
      problems.push(warn("while", loc, `${owner}entries ${into} and ${i} hold on the same condition (${whileCondition(en)}): `
        + "lumilang-format writes them as one, later keys winning"));
    }
    checkFrom(en, loc, problems, repeats(en));
    if ("alternate" in en && !repeats(en)) {
      problems.push(warn("while", loc, "`alternate` steers a repeating entry's passes; this one holds, so nothing reads it"));
    }
  });
}

/* The node's classes' entries, in `class` order, then its own: what the renderer layers. */
function nodeWhile(n, classes) {
  const out = [];
  for (const name of styleRefs(n)) for (const en of Array.isArray(classes[name]?.while) ? classes[name].while : []) out.push(en);
  for (const en of Array.isArray(n.while) ? n.while : []) out.push(en);
  return out;
}

/* One side of a box in px: a number is px, `Nmm` at the device's dpi; null where layout decides. */
function sidePx(v, dpi) {
  if (Number.isFinite(v)) return v;
  const mm = typeof v === "string" && /^([0-9.]+)mm$/.exec(v);
  return mm ? (Number(mm[1]) * dpi) / 25.4 : null;
}

const dpiOf = (man) => man?.panel?.dpi ?? man?.dpi ?? 150;

/* A node's `width` or `height`: its own, else the last class naming one. */
function sideOf(node, key, classes) {
  let v = node[key];
  for (const r of styleRefs(node)) if (v === undefined && classes[r]?.[key] !== undefined) v = classes[r][key];
  return v;
}

/* The box a node draws a layer of, in px: a fixed size (its own or a class's), a label's glyph or an image's picture,
 * else what its children of known size add up to; null where layout decides (`fill`, a percentage, text). */
function fixedBox(node, ctx, depth = 0) {
  const dpi = dpiOf(ctx.man);
  const side = ["width", "height"].map((k) => sideOf(node, k, ctx.classes));
  const px = side.map((v) => sidePx(v, dpi));
  if (side.some((v, i) => px[i] === null && v !== undefined && v !== "hug")) return null;
  if (px[0] !== null && px[1] !== null) return px;
  const kids = Array.isArray(node.children) ? node.children : [];
  if (!kids.length) {
    const text = node.type === "label" && !fontRole(node, ctx.classes).startsWith("icon");   /* its text's width is layout's */
    const g = text ? null : glyphPx(node, ctx.classes, ctx.man);
    return g === null ? null : [px[0] ?? g, px[1] ?? g];
  }
  if (depth > 8) return null;
  const boxes = kids.map((k) => (isObj(k) ? fixedBox(k, ctx, depth + 1) : null));
  if (boxes.some((b) => b === null)) return null;
  const main = node.type === "row" ? 0 : node.type === "col" ? 1 : -1;   /* a row adds widths, a col heights */
  const along = (i) => (i === main ? boxes.reduce((s, b) => s + b[i], 0) : Math.max(...boxes.map((b) => b[i])));
  return [px[0] ?? along(0), px[1] ?? along(1)];
}

/* The box motion cost is reckoned on: fixedBox, else motion.json's unknown. */
function boxPx(node, ctx) {
  return fixedBox(node, ctx) ?? [COST.unknown_px, COST.unknown_px];
}

/* The glyph a turning node draws, in px: an image's picture (every branch of a pick), a
 * label's font role (the last class naming one, else body); null when not known. */
function glyphPx(node, classes, man) {
  if (node.type === "image") {
    const srcs = typeof node.src === "string" ? [node.src] : [node.src?.then, node.src?.else];
    const sizes = srcs.map((s) => man?.images?.[s]).filter(Boolean).map((b) => Math.max(b.w, b.h));
    return sizes.length ? Math.max(...sizes) : null;
  }
  return node.type === "label" ? FONT_PX[fontRole(node, classes)] ?? null : null;
}

/* A label's font role: the last class naming one, else body. */
function fontRole(node, classes) {
  const roles = styleRefs(node).map((r) => classes[r]?.font).filter((f) => typeof f === "string");
  return roles.length ? roles[roles.length - 1] : "body";
}

/* How a property moves on this node: through a layer, the image's own transform, the shape's points, or paint. */
function moveKind(node, prop) {
  if ((prop === "rotate" || prop === "scale") && node.type === "image") return "image";
  if (prop === "rotate" && SHAPE_TYPES.has(node.type)) return "shape";
  return LAYER_PROPS.has(prop) ? "layer" : "paint";
}

/* What one node's motion costs a frame (% of a 160 MHz core) and in LVGL pool (bytes): one layer
 * for the node however many layered properties move it, sized by its box. */
function nodeCost(node, props, ctx) {
  const [w, h] = boxPx(node, ctx);
  const area = (w * h) / (24 * 24);
  let cpu = 0, bytes = 0, layer = false;
  for (const prop of props) {
    const k = moveKind(node, prop);
    if (k === "layer") layer = true;
    else if (k === "image") cpu += COST.image_turn_pct_24px * area;
    else if (k === "shape") { cpu += COST.shape_turn_pct_48px; bytes += COST.shape_turn_bytes; }
    else cpu += COST.paint_pct;
  }
  if (layer) { cpu += COST.layer_pct_24px * area; bytes += layerBytes(w, h, ctx.man?.panel?.w); }
  return { cpu, bytes };
}

const LAYER = W.layer;
const kb = (bytes) => Math.round(bytes / 102.4) / 10;

/** The pool one transform layer over a `w` x `h` px box takes (motion.json while.layer), its scratch rows included. */
export function layerBytes(w, h, hres = LAYER.hres_px) {
  const pad = 2 * LAYER.pad_px;
  return (w + pad) * (h + pad) * LAYER.bytes_px + LAYER.scratch_bytes_per_hres_px * hres;
}

/* Whether a transform layer the looks draw `node` through fits the pool: held or moving, it is allocated whole
 * when the node is drawn, and the panel draws the node untransformed when it doesn't (display-fleet#1173). */
function checkLayerFits(node, box, at, ctx) {
  const limit = MOTION_BUDGET[ctx.display]?.layer_max_bytes;
  if (!limit) return;
  const over = `over the ${ctx.display} class's ${kb(limit)} KB for one layer (motion.json while.budget): it may not `
    + "fit beside the page's widgets, and the panel then draws the node untransformed";
  if (!box) {
    ctx.problems.push(warn("while", at, `a transform layer as big as layout makes this node (a tile's is 40-100 KB), likely ${over}`));
    return;
  }
  const bytes = layerBytes(box[0], box[1], ctx.man?.panel?.w);
  if (bytes > limit) ctx.problems.push(warn("while", at, `a ${kb(bytes)} KB transform layer, ${over}`));
}

/* A node's looks: the layers they draw through, and what its motion that can run at once costs -
 * its repeating entries, and its watched changes, which the server can fire together. */
function checkNodeLooks(node, at, mult, ctx) {
  const list = nodeWhile(node, ctx.classes);
  const layered = new Set(), moving = new Set();
  for (const en of list) {
    for (const [prop] of lookProps(en)) {
      if (moveKind(node, prop) === "layer") layered.add(prop);
      if (repeats(en)) moving.add(prop);
    }
  }
  const watched = isObj(node.on?.change) && ("$" in node.on.change || "expr" in node.on.change) ? node.on.change : null;
  for (const [prop] of lookProps(watched)) moving.add(prop);
  if (moving.size) {
    const c = nodeCost(node, moving, ctx);
    ctx.cpu += c.cpu * mult;
    ctx.bytes += c.bytes * mult;
    ctx.loops += mult;
    const px = glyphPx(node, ctx.classes, ctx.man);
    if (moving.has("rotate") && px !== null && px > GLYPH_PX) {
      ctx.problems.push(warn("while", at, `a ${px} px glyph turning: past ${GLYPH_PX} px it goes soft and its cost `
        + `rises with its area (${BENCH})`));
    }
  }
  for (const prop of layered) ctx.problems.push(warn("while", at, `\`${prop}\` in a look ${LAYER_COST}`));
  /* A transform layer, held or moving, a tap's or hold's one-shot included. */
  const oneShots = ["tap", "hold", "change"].map((t) => node.on?.[t]).filter(isObj);
  let transform = false;
  for (const en of [...list, ...oneShots]) for (const [p] of lookProps(en)) transform ||= moveKind(node, p) === "layer";
  if (transform) checkLayerFits(node, fixedBox(node, ctx), at, ctx);
}

/* An `on` trigger's one-shot motion: a round trip, so `from` is read. */
function checkOnMotion(node, at, problems) {
  for (const trig of MOTION_TRIGGERS) {
    const act = isObj(node.on) ? node.on[trig] : undefined;
    if (!isObj(act)) continue;
    const loc = here(at, { property: ["on", trig] });
    checkFrom(act, loc, problems, true);
    const watches = "$" in act || "expr" in act;
    if (watches && ACTION_KEYS.some((k) => k in act)) {
      problems.push(err("while", loc, "a watched change plays a motion only: an action here would fire on the server's own writes"));
    }
    if (!looksOf(act).length && TIMING_KEYS.some((k) => k in act)) {
      problems.push(warn("while", loc, "timing with no look property: nothing moves"));
    }
  }
}

/* What a look names that the device must have: its state, and its colour tokens. */
function checkLookDevice(list, at, man, problems) {
  const tokens = new Set(man.tokens || []), states = new Set(man.states || []);
  for (const en of list) {
    if (!isObj(en)) continue;
    if (typeof en.state === "string" && !states.has(en.state)) problems.push(err("capability", at, `device has no state '${en.state}'`));
    for (const [k, t] of lookProps(en)) {
      for (const v of [t.to, t.from]) {
        if (COLOUR_PROPS.has(k) && typeof v === "string" && !v.startsWith("#") && !tokens.has(v)) {
          problems.push(err("capability", at, `unknown colour token '${v}'`));
        }
      }
    }
  }
}

/* A tap target should acknowledge the press (TOUCH.md 6). */
function checkPressLook(node, at, classes, problems) {
  const change = isObj(node.on) ? node.on.change : undefined;
  if ("checked" in node && change !== undefined && !(isObj(change) && ("$" in change || "expr" in change))) {
    problems.push(warn("while", here(at, { property: ["checked"] }), "`checked` beside `on.change`: a tap reports "
      + "the requested `!checked` with `on.tap`; a change verb would report the same flip twice"));
  }
  const tappable = node.on && ("tap" in node.on || "hold" in node.on);
  if (!tappable || OWN_PRESS_LOOK.has(node.type)) return;
  if (nodeWhile(node, classes).some((en) => en?.state === "pressed")) return;
  problems.push(warn("while", here(at), "a tap target with no `{\"state\": \"pressed\"}` look: "
    + "nothing acknowledges the press, and on e-paper the pressed frame is the only feedback (TOUCH.md 6)"));
}

/** `states` and `animate` are gone: say where their looks went. */
export function checkRetiredMotion(doc, problems) {
  const said = (at, what) => problems.push(err("while", at, what));
  for (const [name, st] of Object.entries(isObj(doc.classes) ? doc.classes : {})) {
    if (isObj(st) && "states" in st) {
      said({ style: name, property: ["states"] }, `style '${name}': \`states\` is now \`while\`: `
        + "write each state's look as an entry, `{\"state\": \"pressed\", \"background_color\": …}` (UI-66)");
    }
  }
  const visit = (n, path) => {
    if (!isObj(n)) return;
    if ("animate" in n) {
      said(here(path, { property: ["animate"] }), "`animate` is now `while` (a look held or looping while a condition "
        + "holds) and a motion on `on` (a one-shot on tap, hold or change) (UI-66)");
    }
    if (isObj(n.style) && "states" in n.style) {
      said(here(path, { property: ["style", "states"] }), "`states` is now `while`: write each state's look as an entry (UI-66)");
    }
    (Array.isArray(n.children) ? n.children : []).forEach((c, i) => visit(c, `${path}/children/${i}`));
    if (isObj(n.root)) visit(n.root, `${path}/root`);
  };
  if (isObj(doc.root)) visit(doc.root, "root");
  (Array.isArray(doc.layers) ? doc.layers : []).forEach((l, i) => visit(l?.root, `layers/${i}/root`));
  for (const [name, def] of Object.entries(isObj(doc.components) ? doc.components : {})) visit(def?.root, `components/${name}/root`);
}

/* The motion a document can run at once, against the budget of the display class it runs on. */
function motionBudget(ctx, display) {
  const budget = MOTION_BUDGET[display];
  if (!animates(display) || !budget || !ctx.loops) return;
  const pct = Math.round(ctx.cpu * 10) / 10, kb = Math.round(ctx.bytes / 102.4) / 10;
  if (ctx.cpu > budget.cpu_pct) {
    ctx.problems.push(warn("while", {}, `${ctx.loops} moving looks could run at once, about ${pct}% of a 160 MHz core `
      + `a frame (motion.json while.cost, ${BENCH}); the ${display} class's budget is ${budget.cpu_pct}%`));
  }
  if (ctx.bytes > budget.layer_bytes) {
    ctx.problems.push(warn("while", {}, `moving looks could hold about ${kb} KB of LVGL pool in layers at once; `
      + `the ${display} class's budget is ${budget.layer_bytes / 1024} KB of the 96 KB pool`));
  }
}

// @req UI-66
export function checkWhile(doc, problems, man = null) {
  const classes = doc.classes || {};
  for (const [name, st] of Object.entries(classes)) {
    if (!Array.isArray(st?.while)) continue;
    checkWhileList(st.while, (i) => {
      const [loc] = styleLoc(name, "");
      return { ...loc, property: [...(loc.property || []), "while", i] };
    }, problems, name.endsWith("/style") ? "" : `style '${name}': `);
  }
  const ctx = { problems, man, classes, display: man?.display ?? "colour", cpu: 0, bytes: 0, loops: 0 };
  for (const [path, root] of roots(doc)) {
    walkCopies(root, [path], {}, 1, (node, keys, parent, mult) => {
      if (!("type" in node)) return false;
      const at = keys.join("/");
      if (Array.isArray(node.while)) checkWhileList(node.while, (i) => here(at, { property: ["while", i] }), problems);
      if (man) {
        checkLookDevice(Array.isArray(node.while) ? node.while : [], here(at, { property: ["while"] }), man, problems);
        for (const trig of MOTION_TRIGGERS) {
          if (isObj(node.on?.[trig])) checkLookDevice([node.on[trig]], here(at, { property: ["on", trig] }), man, problems);
        }
      }
      checkNodeLooks(node, here(at), mult, ctx);
      checkOnMotion(node, at, problems);
      checkPressLook(node, at, classes, problems);
      return false;
    });
  }
  motionBudget(ctx, man?.display ?? "colour");
}

/** The motion a document can run at once, for a report: moving nodes, CPU %, layer bytes. */
export function motionLoad(written, man = null) {
  const doc = inlineAsClasses(written);
  const ctx = { problems: [], man, classes: doc.classes || {}, display: man?.display ?? "colour", cpu: 0, bytes: 0, loops: 0 };
  for (const [path, root] of roots(doc)) {
    walkCopies(root, [path], {}, 1, (node, keys, parent, mult) => {
      if ("type" in node) checkNodeLooks(node, here(keys.join("/")), mult, ctx);
      return false;
    });
  }
  return { loops: ctx.loops, cpu_pct: ctx.cpu, layer_bytes: ctx.bytes };
}

// --- components (UI-58) ------------------------------------------------------

/** The core node types; any other `type` names a component or nothing. */
export const NODE_TYPES = new Set(lumilangSchema.$defs.node.properties.type.enum);
const COMPONENT_NAME = new RegExp(lumilangSchema.$defs.component_name.pattern);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const kindOf = (v) => (v === null ? "null" : Array.isArray(v) ? "list" : typeof v);
const bindingLike = (v) => isObj(v) && ("$" in v || "expr" in v || "param" in v);

/* Each `{"param": …}` below a node's own keys (not its children), with its JSON segments. */
function* paramRefs(v, segs) {
  if (isParamRef(v)) { yield [segs, v.param]; return; }
  if (!v || typeof v !== "object") return;
  for (const [k, x] of Object.entries(v)) if (!(segs.length === 0 && k === "children")) yield* paramRefs(x, [...segs, k]);
}

function componentUses(doc, root) {
  const out = new Set();
  for (const [, n] of walk(root)) if (componentOf(doc, n, NODE_TYPES)) out.add(n.type);
  return out;
}

/* A cycle through `name`, or how many components deep its use goes. */
function componentDepth(doc, name, trail = []) {
  if (trail.includes(name)) return { cycle: [...trail, name] };
  const root = doc.components[name]?.root;
  let depth = 1;
  for (const used of isObj(root) ? componentUses(doc, root) : []) {
    const r = componentDepth(doc, used, [...trail, name]);
    if (r.cycle) return r;
    depth = Math.max(depth, 1 + r.depth);
  }
  return { depth };
}

function checkParams(name, def, problems) {
  if ("params" in def && !isObj(def.params)) problems.push(err("component", here(`components/${name}`, { property: ["params"] }), "`params` names each parameter and its default"));
  for (const p of Object.keys(isObj(def.params) ? def.params : {})) {
    const pat = here(`components/${name}`, { property: ["params", p] });
    if (!COMPONENT_NAME.test(p)) problems.push(err("component", pat, `'${p}' is not a parameter name: snake_case, at most 24 characters`));
    if (p === "type" || p === "id" || PLACEMENT.has(p)) problems.push(err("component", pat, `\`${p}\` names or places an instance; a parameter cannot be called that`));
  }
}

/* A component's own styles: named like a parameter, qualified `<component>.<style>` in at most 32 bytes (the schema's `name`), clear of the document's. */
function checkOwnClasses(doc, name, def, problems) {
  if (!("classes" in def)) return;
  if (!isObj(def.classes)) { problems.push(err("component", here(`components/${name}`, { property: ["classes"] }), "`classes` names each style and its properties")); return; }
  for (const cls of Object.keys(def.classes)) {
    const at = here(`components/${name}/classes/${cls}`);
    if (!COMPONENT_NAME.test(cls)) problems.push(err("component", at, `'${cls}' is not a style name: snake_case, at most 24 characters`));
    else if (`${name}.${cls}`.length > 32) problems.push(err("component", at, `'${name}.${cls}' is over 32 bytes, the longest style name once qualified: shorten one`));
    else if (isObj(doc.classes) && `${name}.${cls}` in doc.classes) problems.push(err("component", at, `'${cls}' clashes with the document's style '${name}.${cls}'`));
  }
}

function checkDefRoot(doc, name, def, problems) {
  const at = here(`components/${name}/root`);
  if ("id" in def.root) problems.push(err("component", { ...at, property: ["id"] }, "a definition's root states no id: it takes the instance's"));
  if (componentOf(doc, def.root, NODE_TYPES)) problems.push(err("component", at, "a component's root is a core node, not another component"));
  const r = componentDepth(doc, name);
  if (r.cycle) problems.push(err("component", here(`components/${name}`), `'${name}' uses itself: ${r.cycle.join(" -> ")}`));
  else if (r.depth > MAX_DEPTH) problems.push(err("component", here(`components/${name}`), `'${name}' nests ${r.depth} components deep, over ${MAX_DEPTH}`));
}

function checkDefinition(doc, name, def, problems) {
  const at = here(`components/${name}`);
  if (!COMPONENT_NAME.test(name)) problems.push(err("component", at, `'${name}' is not a component name: snake_case, at most 24 characters`));
  if (NODE_TYPES.has(name)) problems.push(err("component", at, `'${name}' is a core node type; a component takes a name of its own`));
  if (!isObj(def)) { problems.push(err("component", at, "a component is {params, classes, root}")); return; }
  for (const k of Object.keys(def)) if (k !== "params" && k !== "classes" && k !== "root") problems.push(err("component", here(`components/${name}`, { property: [k] }), `\`${k}\` - a component is {params, classes, root}`));
  checkParams(name, def, problems);
  checkOwnClasses(doc, name, def, problems);
  if (!isObj(def.root) || typeof def.root.type !== "string") problems.push(err("component", at, "a component needs a `root` node"));
  else checkDefRoot(doc, name, def, problems);
}

function checkInstance(doc, path, n, scope, problems) {
  const def = componentOf(doc, n, NODE_TYPES);
  const declared = isObj(def.params) ? def.params : {};
  if (typeof n.id !== "string") problems.push(err("component", here(path), "an instance needs an `id`: it scopes every key, verb and id inside"));
  if (scope.inEach) problems.push(err("component", here(path), "an instance is never an `each` template: a copy per item would undo the virtualisation"));
  for (const [k, v] of Object.entries(n)) {
    if (k === "type" || k === "id" || PLACEMENT.has(k)) continue;
    const at = here(path, { property: [k] });
    if (!(k in declared)) {
      problems.push(err("component", at, `\`${k}\` is not a parameter of '${n.type}'`, { data: { code: "unknown-param", name: k, options: Object.keys(declared) } }));
    } else if (declared[k] !== null && !bindingLike(v) && kindOf(v) !== kindOf(declared[k])) {
      problems.push(warn("component", at, `\`${k}\` is a ${kindOf(v)} here and a ${kindOf(declared[k])} by default`));
    }
  }
  for (const [p, dflt] of Object.entries(declared)) {
    if (dflt === null && !(p in n)) problems.push(err("component", here(path), `'${n.type}' needs \`${p}\``, { data: { code: "missing-param", name: p } }));
  }
}

function checkTree(doc, tree, path, body, problems) {
  const declared = body && isObj(doc.components[body].params) ? doc.components[body].params : {};
  for (const [p, n, scope] of walk(tree, path)) {
    if (componentOf(doc, n, NODE_TYPES)) checkInstance(doc, p, n, scope, problems);
    if (n.type === "repeat" && scope.inRepeat && !scope.inShapes) problems.push(err("component", here(p), "a repeat inside a repeat: a repeat does not nest outside a shapes group"));
    if (n.type === "repeat" && "binding" in n && (n.children || []).some((c) => [...walk(c)].some(([, m]) => componentOf(doc, m, NODE_TYPES)))) {
      problems.push(err("component", here(p, { property: ["binding"] }), "a repeat of an instance takes no `binding`: pass each copy's values as parameters"));
    }
    for (const [segs, name] of paramRefs(n, [])) {
      const at = here(p, { property: segs });
      if (!body) problems.push(err("component", at, "`param` reads a component's parameter, and this is outside every component"));
      else if (!(name in declared)) problems.push(err("component", at, `'${body}' has no parameter \`${name}\``));
    }
  }
}

function strings(v) {
  if (typeof v === "string") return [v];
  return v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];
}

/* Where each style name is read: a component's name, or null for the document's own trees; as a class or as a string handed to an instance or declared as a default. */
function styleUsers(doc) {
  const users = new Map();
  const add = (name, place) => users.set(name, (users.get(name) ?? new Set()).add(place));
  const scan = (place, tree) => {
    for (const [, n] of walk(tree)) {
      nodeStyleNames(n).forEach((r) => add(r, place));
      if (componentOf(doc, n, NODE_TYPES)) for (const [k, v] of Object.entries(n)) if (k !== "type" && k !== "id") strings(v).forEach((r) => add(r, place));
    }
  };
  for (const [, tree] of roots(doc)) scan(null, tree);
  for (const [, tree, comp] of componentTrees(doc)) scan(comp, tree);
  for (const [comp, def] of Object.entries(doc.components)) {
    for (const v of Object.values(isObj(def?.params) ? def.params : {})) strings(v).forEach((r) => add(r, comp));
  }
  return users;
}

/* A component's style read outside it is an error naming the owner; a document style read only by one component, a warning to move it. @req UI-69 */
function checkStyleScope(doc, problems) {
  const owners = new Map();
  for (const [comp, def] of Object.entries(doc.components)) for (const cls of Object.keys(ownClasses(def))) owners.set(cls, [...(owners.get(cls) ?? []), comp]);
  const docStyles = isObj(doc.classes) ? doc.classes : {};
  const trees = [...[...roots(doc)].map(([path, tree]) => [path, tree, null]), ...componentTrees(doc)];
  for (const [path, tree, body] of trees) {
    const own = ownClasses(doc.components[body]);
    for (const [p, n] of walk(tree, path)) {
      for (const ref of nodeStyleNames(n)) {
        if (Object.hasOwn(own, ref) || Object.hasOwn(docStyles, ref) || !owners.has(ref)) continue;
        const who = owners.get(ref);
        problems.push(err("component", here(p), `style '${ref}' belongs to component ${who.join(" and ")}: define it in the document, or move this use into ${who.length > 1 ? "one of them" : "it"}`,
          { data: { code: "style-scope", name: ref, owner: who[0], owners: who } }));
      }
    }
  }
  const users = styleUsers(doc);
  for (const name of Object.keys(docStyles)) {
    const at = [...(users.get(name) ?? [])];
    if (at.length !== 1 || at[0] === null || Object.hasOwn(ownClasses(doc.components[at[0]]), name)) continue;
    problems.push(warn("component", { style: name }, `style '${name}' is used only in ${at[0]}; move it there`, { data: { code: "style-only-in", name, owner: at[0] } }));
  }
}

/** A document's components: each definition, each instance's id and parameters, and every `param`. */
export function checkComponents(doc, problems) {
  if (!isObj(doc.components)) {
    if ("components" in doc) problems.push(err("component", here("components"), "`components` maps each name to {params, root}"));
    return;
  }
  for (const [name, def] of Object.entries(doc.components)) checkDefinition(doc, name, def, problems);
  for (const [path, tree] of roots(doc)) checkTree(doc, tree, path, null, problems);
  for (const [path, tree, name] of componentTrees(doc)) checkTree(doc, tree, path, name, problems);
  checkStyleScope(doc, problems);
}

const NAMING = new Set(["$", "set", "emit"]);

/* `/key` outside a component: a `$`, a drag or `set` key, an emit. */
function* absoluteNames(v, segs, pk = null) {
  if (!v || typeof v !== "object") return;
  for (const [k, x] of Object.entries(v)) {
    if (segs.length === 0 && k === "children") continue;
    const at = [...segs, k];
    if (typeof x === "string") {
      if ((NAMING.has(k) || pk === "on") && x.startsWith("/")) yield [at, x];
    } else if (k === "set" && isObj(x)) {
      yield* Object.keys(x).filter((key) => key.startsWith("/")).map((key) => [[...at, key], key]);
    } else yield* absoluteNames(x, at, k);
  }
}

export function checkAbsolute(doc, problems) {
  for (const [path, n] of walkDoc(doc)) {
    for (const [segs, name] of absoluteNames(n, [])) {
      problems.push(err("component", here(path, { property: segs }), `'${name}' names a global key from inside a component; out here every key is global - write '${name.slice(1)}'`));
    }
  }
}

/* A path's node segments: a pointer's `children/N` reads as a node path's `N`. */
function nodePathSegs(path) {
  const segs = path.split("/");
  return segs.filter((s, i) => s !== "children" || !/^\d+$/.test(segs[i + 1] ?? ""));
}

/* A finding on the written-out document, placed where its source was written. */
function relocate(f, origin) {
  const segs = f.path ? nodePathSegs(f.path) : [];
  let n = segs.length;
  while (n > 0 && !origin.has(segs.slice(0, n).join("/"))) n--;
  if (n === 0) return f;
  const o = origin.get(segs.slice(0, n).join("/"));
  const path = [o.path, ...segs.slice(n)].join("/");
  const tail = String(f.where ?? "").startsWith(f.path) ? f.where.slice(f.path.length) : "";
  const out = { ...f, path, where: path + tail + (o.instance ? ` (in ${o.instance})` : "") };
  if (f.related?.path) out.related = relocate(f.related, origin);
  return out;
}

/* A finding on `<component>.<style>` is the component's own `classes/<style>`, worded as written. */
function relocateOwn(f, written, owned) {
  if (!owned.length) return f;
  const [, q] = /^classes\/([^/]+)/.exec(f.path ?? "") ?? [];
  const name = q ?? f.style ?? "";
  const hit = owned.find(([c, cls]) => name === `${c}.${cls}`);
  let out = f;
  if (hit) {
    const path = `components/${hit[0]}/classes/${hit[1]}${q ? f.path.slice(`classes/${q}`.length) : ""}`;
    const { style, ...rest } = f;
    out = { ...rest, path, where: path + (q && String(f.where).startsWith(f.path) ? f.where.slice(f.path.length) : "") };
  }
  for (const [c, cls] of owned) out = { ...out, message: out.message.split(`'${c}.${cls}'`).join(`'${cls}' (in ${c})`) };
  return out;
}

function checkWithComponents(written, opts) {
  const problems = [];
  checkComponents(written, problems);
  checkAbsolute(written, problems);
  checkWidgetDepth(written, problems);
  if (problems.some((f) => f.severity === "error")) return problems;
  const ex = expand(written, NODE_TYPES);
  if (ex.tooBig) return [...problems, err("component", here("components"), "an instance's scope prefix is over 96 bytes: shorten its ids")];
  const owned = Object.entries(written.components).flatMap(([c, def]) => Object.keys(ownClasses(def)).map((cls) => [c, cls]));
  const seen = new Set();
  for (const f of check(ex.doc, { ...opts, expanded: true })) {
    const g = relocateOwn(relocate(f, ex.origin), written, owned);
    const key = JSON.stringify([g.rule, g.path, g.property, g.style, g.message]);
    if (!seen.has(key)) problems.push(g);
    seen.add(key);
  }
  return problems;
}

/* A finding inside what a library inlined, placed on the `use` entry that brought it, named as the document names it. */
function relocateLib(f, origin) {
  const m = /^components\/([^/]+)/.exec(f.path ?? "");
  const o = m ? origin.components.get(m[1]) : f.style ? origin.classes.get(f.style) : null;
  if (!o) return f;
  const { style, property, token, ...rest } = f;
  const tail = m && typeof f.where === "string" ? f.where.slice(m[0].length) : "";
  return { ...rest, path: o.at, where: `${o.name}${tail} (${o.lib})` };
}

/* A document with `use`: its libraries inlined (FMT-5), then checked as the document written out. */
function checkWithLibraries(written, opts) {
  const r = resolve(written, opts.libs ?? []);
  if (r.problems.length) return r.problems;
  return check(r.doc, opts).map((f) => relocateLib(f, r.origin));
}

// --- entry point ------------------------------------------------------------

/** Every check, schema first, as findings (see finding()). `opts`: `manifest`, `state` (parsed), `still`,
 * `libs` (the libraries a `use` resolves against, each with its sha256; libload.js reads them),
 * `icons` (a provider's icon list, `[{name, w, h}]`, so the names an `icons.provider` serves are checked). */
export function check(notes, opts = {}) {
  const written = dropNotes(notes);
  if (opts.state) opts = { ...opts, state: dropNotes(opts.state) };
  if (isObj(written) && "use" in written) return checkWithLibraries(written, opts);
  if (isObj(written) && "components" in written) return checkWithComponents(written, opts);
  const problems = [];
  const shaped = new Set();
  if (isObj(written)) {
    checkRetiredMotion(written, problems);
    for (const p of checkWhileShape(written, problems)) shaped.add(p);
  }
  /* Token names are the theme contract's (#1440): another firmware's swaps the schema's enums. */
  const contract = opts.themeContract ?? themeContract, schema = schemaFor(lumilangSchema, contract);
  if (schema !== lumilangSchema) init(schema);
  try { checkSchema(written, problems); } finally { if (schema !== lumilangSchema) init(lumilangSchema); }
  explainTokens(schema, contract, written, problems);
  /* A specific word on a `while` entry or an `on` motion stands for the schema's generic ones under it. */
  for (let i = problems.length - 1; i >= 0; i--) {
    const f = problems[i];
    if (f.rule === "schema" && f.data && [...shaped].some((p) => f.path === p || f.path?.startsWith(`${p}/`))) problems.splice(i, 1);
  }
  if (problems.some((f) => f.rule === "schema")) return problems;
  const doc = inlineAsClasses(written);
  checkDepth(doc, problems);
  if (!opts.expanded) checkWidgetDepth(doc, problems);
  checkIds(doc, problems);
  checkAbsolute(doc, problems);
  checkArc(doc, problems);
  checkLine(doc, problems);
  checkExprs(doc, problems);
  checkEase(doc, problems);
  checkRepeat(doc, problems);
  checkRepeatRuns(written, problems);
  checkShapes(doc, problems);
  checkAt(doc, problems);
  checkGrad(doc, problems);
  checkRoute(doc, problems);
  checkLayers(doc, problems);
  checkSwipe(doc, problems);
  checkDrag(doc, opts.manifest ?? null, problems);
  checkHit(doc, problems);
  checkFastPatch(doc, problems);
  checkPercent(doc, problems);
  checkScrollIds(doc, problems);
  checkCache(doc, problems);
  checkGrowAxis(doc, problems);
  checkStableText(doc, problems);
  checkGrid(doc, problems);
  checkStyleDup(doc, problems);
  checkFontRoles(doc, problems);
  checkBindings(doc, opts.state ?? null, problems);
  const man = opts.manifest ?? null;
  checkGlobals(doc, man, problems);
  checkShared(doc, problems);
  checkMotion(doc, man, problems, opts.still ?? false);
  if (man) {
    checkCapability(doc, man, problems);
    checkBudget(doc, man, problems);
  }
  checkIcons(doc, man, opts.icons ?? null, problems);
  checkWhile(doc, problems, man);
  return problems;
}
