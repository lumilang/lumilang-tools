/* Icons (SPEC 5, "An image"): a document's `icons` block and what its names cost the device's
 * `icon_store`. Pure: returns verdicts, lumilangcheck.js makes them findings. @req UI-85 */
import { roots, walk } from "./lumilangwalk.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The manifest's `icon_store` fields (SPEC 5); test_lumilang.py holds SPEC to this list. */
export const ICON_STORE_KEYS = ["bytes", "pinned_bytes", "max_icon", "format", "persistent"];
/** An A8 24x24 icon with its 12-byte header: what a provider name costs when no index says. */
export const ASSUMED_ICON_BYTES = 588;

export const isLink = (s) => /^https?:\/\//.test(s);
/** A `src` string that is neither a link nor a `sha256:` hash names an icon. */
export const isIconName = (s) => typeof s === "string" && !isLink(s) && !s.startsWith("sha256:");

const CF_A8 = 0x0e;
const NOT_LVGL = "`data` is not an LVGL binary image in base64";

/** An LVGL binary image's header, base64: `{cf, w, h, bytes, key}` (`key` its content), or `{problem}`. */
export function iconHeader(data) {
  let bin;
  try { bin = atob(data); } catch { return { problem: NOT_LVGL }; }
  if (bin.length < 12 || bin.charCodeAt(0) !== 0x19) return { problem: NOT_LVGL };
  const u16 = (i) => bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8);
  const h = { cf: bin.charCodeAt(1), w: u16(4), h: u16(6), stride: u16(8), bytes: bin.length, key: bin };
  if (h.cf === CF_A8 && bin.length !== 12 + h.stride * h.h) {
    return { problem: `header says ${h.w}x${h.h}, stride ${h.stride} (${12 + h.stride * h.h} B), but \`data\` is ${bin.length} B` };
  }
  return h;
}

/** A provider index, a list of `{name, w, h, bytes?, cf?}`, by name; throws on a malformed one. */
export function iconIndex(list) {
  if (!Array.isArray(list)) throw new Error("an icon index is a JSON list of {name, w, h}");
  const out = new Map();
  for (const e of list) {
    if (!isObj(e) || typeof e.name !== "string" || !Number.isInteger(e.w) || !Number.isInteger(e.h)) {
      throw new Error(`an icon index entry needs a name and an integer w and h: ${JSON.stringify(e)}`);
    }
    out.set(e.name, { w: e.w, h: e.h, cf: e.cf ?? "A8", bytes: e.bytes ?? 12 + e.w * e.h });
  }
  return out;
}

/** An `image` node's icon names (`src` a string, or a pick's branches), and 1 when `src` is a binding. */
function sources(n) {
  const s = n.src;
  if (typeof s === "string") return { names: [s], bound: 0 };
  if (isObj(s) && ("then" in s || "else" in s)) return { names: [s.then, s.else].filter((x) => typeof x === "string"), bound: 0 };
  return { names: [], bound: isObj(s) && ("$" in s || "expr" in s) ? 1 : 0 };
}

/** One tree's provider names, and what makes their figure inexact. */
function treeSet(path, root, provided) {
  const t = { names: new Set(), bound: 0, each: false, scrolled: false };
  const scrolling = [];
  for (const [p, n, scope] of walk(root, path)) {
    if (n.scroll && n.scroll !== "none") scrolling.push(p);
    if (n.type !== "image") continue;
    const { names, bound } = sources(n);
    t.bound += bound;
    for (const name of names.filter((s) => isIconName(s) && provided(s))) {
      t.names.add(name);
      t.each ||= scope.inEach;
      t.scrolled ||= scrolling.some((s) => p === s || p.startsWith(`${s}/`));
    }
  }
  return t;
}

const merge = (a, b) => ({ names: new Set([...a.names, ...b.names]), bound: a.bound + b.bound, each: a.each || b.each, scrolled: a.scrolled || b.scrolled });
const size = (t, index) => [...t.names].reduce((sum, n) => sum + (index?.get(n)?.bytes ?? ASSUMED_ICON_BYTES), 0);
/** How a figure is inexact: `each` rows and bound names only add to it, scrolled-out icons only take from it. */
const why = (t) => (t.scrolled ? " (upper bound: scrolled-out icons are counted)"
  : t.each || t.bound ? " (lower bound: `each` rows and bound names are not fully counted)" : "");

/** The verdicts on a document's `icons` block: `[{severity, rule, message, path?, property?}]`.
 * `man` may be null (figures, no verdict); `index` is `iconIndex()`'s Map or null. A name with no
 * `icons` block is the built-ins' (imageFormat in lumilangcheck.js), not this. */
export function iconVerdicts(doc, man, index) {
  const out = [];
  if (!isObj(doc.icons)) return out;
  const say = (severity, rule, message, extra = {}) => out.push({ severity, rule, message, ...extra });
  if (doc.icons.provider !== undefined && !/^https?:\/\/[^\s]+\/$/.test(doc.icons.provider)) {
    say("error", "image", "`provider` is an `http(s)://` URL prefix ending in `/`", { path: "icons", property: ["provider"] });
  }
  const pushed = new Map();
  const content = new Set();
  let pinned = 0;
  for (const [name, entry] of Object.entries(isObj(doc.icons.pushed) ? doc.icons.pushed : {})) {
    const at = { path: "icons", property: ["pushed", name] };
    const h = iconHeader(entry.data);
    if (h.problem) { say("error", "image", h.problem, at); continue; }
    pushed.set(name, h);
    if (h.cf !== CF_A8) { say("error", "image", `a pushed icon is A8; this one is format 0x${h.cf.toString(16)}`, at); continue; }
    if (!content.has(h.key)) pinned += h.bytes;
    content.add(h.key);
  }
  const store = man?.icon_store;
  const provided = (name) => Boolean(doc.icons.provider) && !pushed.has(name) && !Object.hasOwn(man?.images ?? {}, name);
  const trees = [...roots(doc)].map(([path, root]) => treeSet(path, root, provided));
  const pages = trees.slice(1).reduce((all, layer) => [...all, merge(trees[0], layer)], trees.slice(0, 1));
  const working = trees.reduce(merge, { names: new Set(), bound: 0, each: false, scrolled: false });
  const largest = pages.reduce((a, t) => (size(t, index) > size(a, index) ? t : a), pages[0] ?? working);
  const unbound = trees.reduce((s, t) => s + t.bound, 0);
  const figures = `${pinned} B pinned (${content.size} pushed), largest page set ${size(largest, index)} B (${largest.names.size} icons), `
    + `working set ${size(working, index)} B (${working.names.size} icons)`;
  if (!man) return [...out, { severity: "info", rule: "budget", message: `no manifest, no verdict: ${figures}`, path: "icons" }];
  if (!store) return [...out, { severity: "info", rule: "budget", message: "the device declares no icon_store: it does not use the `icons` block", path: "icons" }];
  const lacks = ["bytes", "pinned_bytes"].filter((k) => !Number.isInteger(store[k]) || store[k] < 0);
  if (!(Number.isInteger(store.max_icon?.w) && Number.isInteger(store.max_icon?.h))) lacks.push("max_icon");
  if (lacks.length) return [...out, { severity: "error", rule: "capability", message: `the manifest's icon_store lacks a valid ${lacks.join(", ")}` }];
  const { bytes, pinned_bytes: cap, max_icon: max } = store;
  const tooBig = (w, h) => w > max.w || h > max.h;
  const oversize = (name, w, h, at) => say("error", "capability", `icon '${name}' is ${w}x${h}, over the device's max_icon ${max.w}x${max.h}`, at);
  for (const [name, h] of pushed) if (h.cf === CF_A8 && tooBig(h.w, h.h)) oversize(name, h.w, h.h, { path: "icons", property: ["pushed", name] });
  for (const name of working.names) {
    const e = index?.get(name);
    if (index && !e) say("error", "capability", `the provider's index lists no icon '${name}'`);
    else if (e && e.cf !== "A8") say("error", "capability", `icon '${name}' is ${e.cf}; an icon is A8`);
    else if (e && tooBig(e.w, e.h)) oversize(name, e.w, e.h);
  }
  const at = { path: "icons" };
  if (pinned > cap) say("error", "budget", `pushed icons take ${pinned} B (${content.size}, deduplicated by content); the device pins at most ${cap} B`, at);
  if (size(largest, index) + pinned > bytes) {
    say(largest.scrolled ? "warning" : "error", "budget",
      `the largest page set takes ${size(largest, index)} B of icons + ${pinned} B pinned; the device's icon store holds ${bytes} B${why(largest)}`, at);
  } else if (size(working, index) + pinned > bytes) {
    say("warning", "budget", `will refetch on navigation: the working set takes ${size(working, index)} B + ${pinned} B pinned; the icon store holds ${bytes} B${why(working)}`, at);
  } else say("info", "budget", `${figures}; the icon store holds ${bytes} B${why(working)}`, at);
  if (unbound) say("info", "budget", `${unbound} icon source(s) bound to state: unknown, not counted`, at);
  return out;
}
