/* What lumilang.schema.json says a document may contain, asked two ways: what
 * may be written at a position (propertiesAt/describe - hover, autocomplete)
 * and what is wrong with a document (schemaErrors). The schema is the only
 * source: a property this file says nothing about is one the schema says
 * nothing about.
 *
 * Lives in lumilang/, not docs/: docs/src/lib/schema.js and lumilangcheck.js
 * both need it - lumilangcheck.js standalone, with no docs/ dependency at
 * all (a remark of the owner that is not kept) - and lumilang/ is the format's own
 * home, the upstream side of that relationship.
 *
 * @req WEB-8
 */
// A namespace import, not `{ Draft07 }`: json-schema-library has no
// "exports" map, so a bundler (Vite/Rollup, resolving its real ESM
// "module" build - named exports, no default) and plain Node (resolving
// its CJS "main" build via a synthetic default export, since Node's own
// static export-detection cannot see a named export through it) disagree
// on which of `Draft07`/`default.Draft07` exists. A namespace import
// captures whichever shape is real either way; the fallback below picks it.
import * as jsonSchemaLibrary from "json-schema-library";

const Draft07 = jsonSchemaLibrary.Draft07 || jsonSchemaLibrary.default.Draft07;

// No JSON import in this file: it runs both under plain node (via
// lumilangcheck.js) and bundled by Vite/Rollup for the docs editor, and no
// single import-assertion keyword spans both - node 18.19 (CI's pool) only
// ever had `assert`, node 24 removed `assert` in favor of `with` entirely,
// and neither is needed by Vite's own built-in JSON handling. Checked
// directly, not assumed (2026-09-24): `with` threw a SyntaxError on node
// 18.19 on the real CI runner; `assert` then threw a *different*
// SyntaxError on node 24, used to verify this fix. init() below takes the
// already-parsed schema instead, each caller loading it however suits its
// own environment (@req WEB-8).
let draft = null;

/** Must be called once, with lumilang.schema.json's parsed contents, before any
 * other export here is used. */
export function init(schema) {
  draft = new Draft07(schema);
}

/* Draft07 against a 2020-12 schema, deliberately: json-schema-library 9
 * ships no 2019/2020 draft, and the differences that reach this file -
 * `$defs`/`$ref` resolution, and `$defs/node`'s per-node-kind `if/then`
 * chain (2026-09-19) - it handles, but `getSchema({pointer, data})` alone
 * does NOT evaluate that chain: it returns the base `node` schema
 * (`properties: {t}` only, no `additionalProperties`), `allOf` still
 * attached and unresolved. Checked directly, not assumed:
 * `getSchema({pointer:"#/root", data:{root:{t:"box"}}})` came back with
 * `properties` = `{t}` alone, so `propertiesAt()` was silently offering
 * only `t` for every node kind, in hover, autocomplete AND (once this file
 * grew a schema-error lint) an `additionalProperties` check that could
 * never fire - found while restoring that lint and verified against the
 * shipped `at()`, not a hypothetical. `resolveAllOf(nodeValue, schema)`
 * is the library's own call for exactly this - matching `nodeValue.t`
 * against each `if/then` branch and merging in the one that fires - and
 * `at()` below now takes that second step. @req WEB-8
 *
 * The one thing it does not do is carry a `description` down onto a
 * resolved value schema, so nothing here asks it to: a property's
 * documentation is read off its PARENT's `properties` map, which is where
 * the schema actually writes it. `#/styles/pill/radius` resolves to a
 * string with no description; `#/styles/pill` resolves to the style class,
 * whose `properties.radius.description` is the sentence a reader wants. */

function valueAt(data, pointer) {
  const segs = (pointer.startsWith("#") ? pointer.slice(1) : pointer).split("/").filter(Boolean);
  let v = data;
  for (const seg of segs) {
    if (v == null) return undefined;
    v = v[seg];
  }
  return v;
}

function at(data, pointer) {
  try {
    let s = draft.getSchema({ pointer, data }) || null;
    if (s && s.allOf) s = draft.resolveAllOf(valueAt(data, pointer), s) || s;
    return s;
  } catch {
    // A pointer into a half-typed document does not resolve, which is the
    // normal state of a document being edited rather than an error.
    return null;
  }
}

/** The schema of every property that may appear at `pointer`, as
 * {name, description, type, enum} - what completion offers and what hover
 * reads. Empty when the schema does not constrain this position. */
export function propertiesAt(data, pointer) {
  const s = at(data, pointer);
  const props = s && s.properties;
  if (!props) return [];
  return Object.entries(props).map(([name, p]) => ({
    name,
    description: p.description || "",
    type: Array.isArray(p.type) ? p.type.join(" | ") : p.type || "",
    values: p.enum || [],
  }));
}

/** One property's documentation, or null. `pointer` is its parent. */
export function describe(data, pointer, key) {
  const found = propertiesAt(data, pointer).find((p) => p.name === key);
  if (!found) return null;
  if (!found.description && !found.type && !found.values.length) return null;
  return found;
}

/* WEB-8's own note: a single draft.validate(wholeDocument) call revalidates
 * every node through its $defs/node if/then chain, combinatorially, at every
 * depth - measured 0.5-2.8s on the smallest real examples and never
 * returning at all on five of the ten. getSchema({pointer, data}) (at(),
 * above) resolves one pointer in isolation, but it still walks EVERY
 * intervening ancestor's own if/then chain from the document root on each
 * call - cheap for the single one-off lookup a hover/autocomplete keystroke
 * makes, but summed over every node in a real tree it is still
 * combinatorial-with-depth, not linear: measured directly on `heatpump`
 * (108 nodes, 7 levels deep), per-node cost climbed from ~1ms near the root
 * to 13-14ms at its deepest nodes, 951ms total - a real regression this
 * file's own claim below did not yet hold for a document this deep.
 *
 * The fix is incremental resolution: walkNodes() below visits a node's
 * ancestors before the node itself, so by the time a child is reached its
 * PARENT's own schema is already resolved. Stepping from that parent schema
 * with a one-segment relative pointer (`#/children/0`, not the full
 * document-absolute path) asks getSchema to walk one level, not the whole
 * chain of ancestors again - the same `draft.step()` mechanism getSchema
 * itself uses internally, just started midway instead of from the top. This
 * turns the same oneOf cost from combinatorial-with-depth into genuinely
 * linear-in-node-count: heatpump dropped from 951ms to well under 100ms
 * (verified directly, not assumed - `docs/verify_validation.mjs`).
 * @req WEB-8 */

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v === "number" ? "number" : typeof v;
}

function typeOk(v, want) {
  const types = Array.isArray(want) ? want : [want];
  return types.some((t) => t === typeOf(v) || (t === "integer" && typeOf(v) === "number" && Number.isInteger(v)));
}

/** This node's schema, stepped from its already-resolved PARENT schema by
 * one relative segment rather than re-walked from the document root - then
 * resolved the same second step `at()` takes, against `childValue` (this
 * node's own value, needed to pick its `if/then` branch). `seg` is
 * `children/0` or `each`. */
function step(parentSchema, parentNode, seg, childValue) {
  if (!parentSchema) return null;
  try {
    let s = draft.getSchema({ schema: parentSchema, data: parentNode, pointer: `#/${seg}` }) || null;
    if (s && s.allOf) s = draft.resolveAllOf(childValue, s) || s;
    return s;
  } catch {
    return null;
  }
}

/** One node's own schema errors against its already-resolved schema `s`:
 * required keys missing, a present property's type/enum/pattern violated, or a
 * property the schema does not name at all where `additionalProperties` is
 * `false` - the single most common real mistake (a typo'd property name). */
function nodeErrors(pointer, node, s) {
  if (!s) return [];
  const out = [];
  for (const req of s.required || []) {
    if (!(req in node)) out.push({ pointer, message: `missing required property "${req}"` });
  }
  const props = s.properties || {};
  for (const [key, val] of Object.entries(node)) {
    const p = props[key] && props[key].$ref ? draft.resolveRef(props[key]) : props[key];
    const message = p ? valueError(val, p)
      : s.additionalProperties === false ? `"${key}" is not a property of this node` : null;
    if (message) out.push({ pointer: `${pointer}/${key}`, message });
  }
  return out;
}

/** What is wrong with one present value against its property schema, or null. */
function valueError(val, p) {
  if (p.enum && !p.enum.includes(val)) return `"${val}" is not one of ${JSON.stringify(p.enum)}`;
  if (p.type && !typeOk(val, p.type)) return `expected ${[].concat(p.type).join(" | ")}, got ${typeOf(val)}`;
  if (p.pattern && typeof val === "string" && !new RegExp(p.pattern, "u").test(val)) {
    return `"${val}" does not match ${p.pattern}`;
  }
  return null;
}

/* Every {pointer, node, schema} in the document's own node tree - root, each
 * layer, and every descendant reached through `children`/`each`'s
 * single template child - each carrying its OWN already-resolved schema
 * (see the comment above `step()`). Walked rather than recursed through the
 * schema, so a half-typed document (a node with no `t` yet) still gets
 * everything above it checked instead of aborting the whole pass. */
function walkNodes(data) {
  const out = [];
  const visit = (node, pointer, s) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    out.push({ pointer, node, schema: s });
    if (Array.isArray(node.children)) {
      node.children.forEach((c, i) => visit(c, `${pointer}/children/${i}`, step(s, node, `children/${i}`, c)));
    }
    if (node.each && typeof node.each === "object") visit(node.each, `${pointer}/each`, step(s, node, "each", node.each));
  };
  if (data && typeof data === "object") {
    out.push({ pointer: "#", node: data, schema: draft.rootSchema });
    if (data.root) visit(data.root, "#/root", at(data, "#/root"));
    if (Array.isArray(data.layers)) data.layers.forEach((l, i) => visit(l, `#/layers/${i}`, at(data, `#/layers/${i}`)));
  }
  return out;
}

/** Schema errors as [{pointer, message}] - required keys missing, a present
 * property's type/enum/pattern violated, an unknown property where the
 * schema closes it - for the document's own keys and every node. A document being typed is usually invalid, so this is what a
 * caller marks, not necessarily what it refuses on - lumilangcheck.js treats
 * it as a refusal (matching lumilangcheck.py's own check_schema), the docs
 * editor's lint does not. */
export function schemaErrors(data) {
  const out = [];
  try {
    for (const { pointer, node, schema: s } of walkNodes(data)) out.push(...nodeErrors(pointer, node, s));
  } catch (e) {
    out.push({ pointer: "#", message: String((e && e.message) || e) });
  }
  return out;
}
