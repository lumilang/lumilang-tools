/* A LumiLang document's interface: every state key of the instance-expanded document with who writes it, what it
 * reads as and what the document states about it; and a draft Home Assistant sidecar for it. Nothing is guessed:
 * a fact the document does not state is "unknown". @req WEB-71 @req WEB-72 */
import { expand } from "./lumilangexpand.js";
import { NODE_TYPES } from "./lumilangcheck.js";
import { walkDoc, dropNotes } from "./lumilangwalk.js";
import { EXPR_BUILTINS, isExprFunc, isRuleName, lexExpr } from "./lumiexpr.js";
import { lowerValues } from "./valuesyntax.js";

const UNKNOWN = "unknown";
const NONE = "none";
const CONTROLS = new Set(["slider", "arc", "bar", "toggle", "input"]);
const isObj = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const numberOr = (value) => (typeof value === "number" ? value : UNKNOWN);
const rangeOf = (part) => ({ lo: numberOr(part.min), hi: numberOr(part.max), step: numberOr(part.step) });

/** The state names `src` reads: no functions, builtins, `g.` globals, or rule names the state does not declare. */
function exprKeys(src, state) {
  const keys = [];
  for (const token of lexExpr(src)) {
    const name = src.slice(token.at, token.end);
    if (token.type !== "name" || EXPR_BUILTINS.includes(name) || isExprFunc(name) || name.startsWith("g.")) continue;
    if (isRuleName(name) && !Object.hasOwn(state, name)) continue;
    keys.push(name);
  }
  return keys;
}

/** Every name a value reads through `$` or `expr`: a state key unless the caller finds it bound in scope. */
function* reads(value, state) {
  if (Array.isArray(value)) for (const item of value) yield* reads(item, state);
  else if (isObj(value)) {
    if (typeof value.$ === "string") yield value.$;
    if (typeof value.expr === "string") yield* exprKeys(value.expr, state);
    for (const [name, member] of Object.entries(value)) if (name !== "children") yield* reads(member, state);
  }
}

const literalText = (node) => ((node.type === "label" || node.type === "button") && typeof node.text === "string" ? node.text : null);
const classNames = (ref) => (typeof ref === "string" ? [ref] : Array.isArray(ref) ? ref.filter((name) => typeof name === "string") : []);
const isUnitLabel = (node) => literalText(node) !== null && classNames(node.class).includes("unit");
const actionOf = (trigger) => (typeof trigger === "string" ? { emit: trigger } : isObj(trigger) ? trigger : {});
const verbOf = (action) => (typeof action.emit === "string" ? action.emit : isObj(action.emit) ? UNKNOWN : NONE);

/** What a node writes: `[key, writer]` for a drag part, a pressed/past flag, an image's age, a side set, a trigger's set and a control's value. */
function* writes(node, place) {
  const drag = isObj(node.drag) ? node.drag : {};
  const dragVerb = verbOf(actionOf(node.on?.["drag-end"]));
  for (const axis of ["x", "y", "angle", "radius"]) {
    if (isObj(drag[axis]) && typeof drag[axis].set === "string") {
      yield [drag[axis].set, { ...place, by: "drag", emit: dragVerb, range: rangeOf(drag[axis]) }];
    }
  }
  if (typeof node.bind?.$ === "string") yield [node.bind.$, { ...place, by: node.type, emit: dragVerb, range: rangeOf(node.bind) }];
  for (const flag of ["pressed", "past"]) if (typeof drag[flag] === "string") yield [drag[flag], { ...place, by: "drag", emit: NONE, type: "bool" }];
  if (node.type === "image" && typeof node.age === "string") yield [node.age, { ...place, by: "image", emit: NONE, type: "number" }];
  if (typeof node.side?.set === "string") yield [node.side.set, { ...place, by: "side", emit: NONE }];
  for (const trigger of ["tap", "hold", "repeat", "change"]) {
    const action = actionOf(node.on?.[trigger]);
    for (const key of isObj(action.set) ? Object.keys(action.set) : []) yield [key, { ...place, by: `${trigger} set`, emit: action.emit ? verbOf(action) : NONE }];
  }
  const bound = node.type === "toggle" ? node.checked : node.value;
  const action = ["change", "tap"].map((trigger) => actionOf(node.on?.[trigger])).find((found) => found.emit);
  if (CONTROLS.has(node.type) && typeof bound?.$ === "string" && action) {
    yield [bound.$, { ...place, by: node.type, emit: verbOf(action), ...(node.type === "toggle" ? {} : { range: rangeOf(bound) }) }];
  }
}

/** A tap or hold that only reports a verb: it writes no key. */
function* reportedVerbs(node, place) {
  for (const trigger of ["tap", "hold", "repeat"]) {
    const action = actionOf(node.on?.[trigger]);
    if (!isObj(action.set) && typeof action.emit === "string") yield { verb: action.emit, ...place };
  }
}

/** Walk the expanded document once: the key table, the derived names, the verbs and the node tree. */
function collect(doc, state, origin) {
  const table = new Map(), nodes = new Map(), parents = new Map();
  const derived = [], verbs = [];
  const entry = (key) => table.get(key) ?? table.set(key, { key, writers: [], readers: [] }).get(key);
  for (const [path, node, scope] of walkDoc(doc)) {
    nodes.set(path, node);
    parents.set(path, path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : null);
    const local = (name) => name.startsWith(".") || scope.bindings.has(name) || scope.shapes.has(name);
    const place = { node: node.id ?? path, path };
    const { children: _children, ...own } = node;
    for (const key of reads(own, state)) if (!local(key)) entry(key).readers.push({ ...place, text: isObj(node.text) });
    for (const [name, bound] of Object.entries(node.type === "shapes" && isObj(node.binding) ? node.binding : {})) {
      if (typeof bound?.expr !== "string") continue;
      const prefix = origin.get(path)?.instance;
      derived.push({ name: prefix ? `${prefix}.${name}` : name, role: "read", depends_on: [...new Set([...reads(bound, state)].filter((key) => !local(key)))] });
    }
    for (const [key, writer] of writes(node, place)) entry(key).writers.push(writer);
    verbs.push(...reportedVerbs(node, place));
  }
  for (const [direction, action] of Object.entries(isObj(doc.on?.swipe) ? doc.on.swipe : {})) {
    for (const key of Object.keys(isObj(action?.set) ? action.set : {})) {
      entry(key).writers.push({ node: `swipe ${direction}`, path: "on", by: "swipe set", emit: typeof action.emit === "string" ? action.emit : NONE });
    }
  }
  for (const [name, style] of Object.entries(isObj(doc.classes) ? doc.classes : {})) {
    for (const key of reads(style, state)) entry(key).readers.push({ node: `class ${name}`, path: "classes", text: false });
  }
  for (const key of Object.keys(state)) entry(key);
  return { table, nodes, parents, derived, verbs };
}

/** The labels a node names: its own text when a label, and its literal child labels (a unit is not a name). */
function namesAt(nodes, path) {
  const node = nodes.get(path);
  const kids = (node.children ?? []).filter((kid) => literalText(kid) !== null && !isUnitLabel(kid));
  return [isUnitLabel(node) ? null : literalText(node), ...kids.map(literalText)].filter((text) => text !== null);
}

/** The nearest level up the tree that names the place, with the enclosing instance's label before it. */
function labelOf(tree, place, chain) {
  const outer = chain.length ? [...tree.nodes.keys()].find((path) => tree.origin.get(path)?.instance === chain[0] && tree.origin.get(path)?.use) : null;
  const found = [];
  for (let path = place.path; path !== null && tree.nodes.has(path); path = tree.parents.get(path)) {
    const names = namesAt(tree.nodes, path);
    if (names.length) found.unshift(names.join(" / "));
    if (found.length && (!outer || path.length <= outer.length)) break;
  }
  return found.length ? found.join(" / ") : UNKNOWN;
}

/** The unit label beside a text-bound reader, from its row. */
function unitOf(tree, readers) {
  for (const reader of readers.filter((found) => found.text)) {
    const row = tree.nodes.get(tree.parents.get(reader.path))?.children ?? [];
    const unit = row.find(isUnitLabel);
    if (unit) return unit.text;
  }
  return UNKNOWN;
}

const TYPE_NAMES = { string: "text", boolean: "bool", number: "number" };

function typeOf(item, state, fallback) {
  if (!Object.hasOwn(state, item.key)) return fallback ?? (item.writers.some((writer) => writer.by === "drag" && writer.range) ? "number" : UNKNOWN);
  const given = state[item.key];
  return Array.isArray(given) ? "list" : isObj(given) ? "object" : TYPE_NAMES[typeof given] ?? UNKNOWN;
}

/** Derive the interface of `document` (a parsed LumiLang document) with `state` (its default state, optional).
 * Throws an Error naming why a document cannot be read. */
export function deriveInterface(written, state = {}) {
  if (!isObj(written) || written.lumilang !== 1 || !isObj(written.root)) throw new Error("not a LumiLang document (needs lumilang: 1 and a root)");
  const document = lowerValues(dropNotes(written), state).doc;   /* a value in braces is read for the keys it names */
  const grown = isObj(document.components) ? expand(document, NODE_TYPES) : { doc: document, origin: new Map() };
  if (grown.tooBig) throw new Error("the components expand past the panel's limit");
  const doc = dropNotes(grown.doc);
  const found = collect(doc, state, grown.origin);
  const tree = { nodes: found.nodes, parents: found.parents, origin: grown.origin };
  const instanceNames = [...new Set([...grown.origin.values()].map((origin) => origin.instance).filter(Boolean))];
  const chainOf = (place) => {
    const instance = place ? grown.origin.get(place.path)?.instance : null;
    return instance ? instanceNames.filter((name) => instance === name || instance.startsWith(`${name}.`)) : [];
  };
  const keys = [...found.table.values()].map((item) => {
    const first = item.writers[0], ranged = item.writers.find((writer) => writer.range);
    const anchors = [first, ...item.readers.filter((reader) => reader.text), ...item.readers].filter((place) => place && place.path !== "classes" && place.path !== "on");
    const label = anchors.map((place) => labelOf(tree, place, chainOf(place))).find((text) => text !== UNKNOWN) ?? UNKNOWN;
    const instances = chainOf(first ?? item.readers.find((reader) => reader.text) ?? item.readers[0]);
    const out = {
      key: item.key,
      role: item.writers.length ? "write" : item.readers.length ? "read" : "unused",
      type: typeOf(item, state, first?.type),
      range: ranged ? ranged.range : UNKNOWN,
      unit: unitOf(tree, item.readers),
      default: Object.hasOwn(state, item.key) ? state[item.key] : UNKNOWN,
      label,
      emit: item.writers.find((writer) => writer.emit !== NONE)?.emit ?? NONE,
    };
    if (instances.length) out.instances = instances;
    out.writers = item.writers.map(({ node, by, emit }) => ({ node, by, emit }));
    return out;
  });
  const order = Object.keys(state);
  const rank = (item) => (order.includes(item.key) ? order.indexOf(item.key) : order.length);
  keys.sort((left, right) => rank(left) - rank(right));
  const derived = found.derived.filter((item, index) => found.derived.findIndex((other) => other.name === item.name) === index);
  return { document: doc.id ?? UNKNOWN, keys, derived, verbs: found.verbs };
}

const slug = (text) => text.replace(/[^A-Za-z0-9]+/g, "_");
const yamlKey = (text) => (/^[A-Za-z_][\w.]*$/.test(text) ? text : JSON.stringify(text));
const rangeText = (range) => (range === UNKNOWN ? UNKNOWN : `${range.lo}..${range.hi} step ${range.step}`);

/** A draft `*.lumi.yaml` sidecar (bindings, actions, state) for a derived interface: placeholders only. */
export function sidecarOf(derivedInterface) {
  const { keys, verbs } = derivedInterface;
  const lines = [`# DRAFT for ${derivedInterface.document}: replace each {{placeholder}} with an exposed entity or service, then delete this line.`, "bindings:"];
  for (const item of keys.filter((found) => found.role !== "unused")) {
    lines.push(`  # ${item.label}; range ${rangeText(item.range)}; unit ${item.unit}; ${item.role}`, `  ${yamlKey(item.key)}: "{{entity_${slug(item.key)}}}"`);
  }
  const actions = [];
  for (const item of keys.filter((found) => found.emit !== NONE && found.emit !== UNKNOWN)) {
    if (!actions.some((action) => action.verb === item.emit)) actions.push({ verb: item.emit, name: item.key, comment: `${item.label}; reports ${item.key} (value)` });
  }
  for (const { verb, node } of verbs) if (!actions.some((action) => action.verb === verb)) actions.push({ verb, name: verb, comment: `node ${node}; no state key` });
  lines.push("actions:");
  for (const action of actions) {
    lines.push(`  # ${action.comment}`, `  ${yamlKey(action.verb)}:`, `    - action: "{{service_${slug(action.name)}}}"`, `      target: {entity_id: "{{entity_${slug(action.name)}}}"}`);
  }
  lines.push("state:");
  for (const item of keys.filter((found) => found.default !== UNKNOWN)) lines.push(`  ${yamlKey(item.key)}: ${JSON.stringify(item.default)}`);
  return `${lines.join("\n")}\n`;
}
