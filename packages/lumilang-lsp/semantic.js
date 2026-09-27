/* textDocument/semanticTokens: what each word of a LumiLang document is, past
 * the lexical JSON/XML colouring - node types, keys by category, the
 * insides of expressions, bindings, class/id/verb references and values
 * with units. @req WEB-12 @req WEB-13 */
import { parse, parseTree } from "jsonc-parser";
import { STYLE_KEYS, lumilangSchema } from "../../lumilang/lumilangcheck.js";
import { isExprFunc, isRuleName, lexExpr } from "../../lumilang/lumiexpr.js";
import { EVENT_KEYS, LAYOUT_KEYS } from "../../lumilang/lumilangnames.js";
import { docExprs, nodeSegs } from "../../lumilang/lumilangwalk.js";
import { parseXml, toXmlOffset } from "../lumilang-xml/lumilangxml.js";
import { isStyleRef, nodes, strOffset } from "./tree.js";
import { convert, decode } from "./xml.js";

export const LEGEND = {
  tokenTypes: ["type", "property", "class", "parameter", "variable", "function", "number", "operator", "label", "event"],
  tokenModifiers: ["declaration", "defaultLibrary", "layout", "paint", "events", "unknown"],
};
const TYPE = Object.fromEntries(LEGEND.tokenTypes.map((t, i) => [t, i]));
const MOD = Object.fromEntries(LEGEND.tokenModifiers.map((m, i) => [m, 1 << i]));

const LAYOUT = new Set(LAYOUT_KEYS), EVENTS = new Set(EVENT_KEYS);
const keyMods = (k) => (LAYOUT.has(k) ? ["layout"] : EVENTS.has(k) ? ["events"] : STYLE_KEYS.has(k) ? ["paint"] : []);
const UNIT = /^-?\d+(\.\d+)?(mm|%)$/;
const NODE_TYPES = new Set(lumilangSchema.$defs.node.properties.type.enum);

/* A name inside an expression: a repeat variable, a rule name, a state key, or none of these. */
function exprName(name, site, c) {
  if (site?.scope.bindings.has(name) || (["i", "total"].includes(name) && site?.names.has(name))) return ["parameter"];
  if (isRuleName(name)) return ["variable", ...(site?.names.has(name) ? ["defaultLibrary"] : ["unknown"])];
  if (site && !site.state) return ["variable", "unknown"];
  return ["variable", ...(c.state && !Object.hasOwn(c.state, name) ? ["unknown"] : [])];
}

function exprTokens(text, str, site, c, out) {
  const at = (k) => strOffset(text, str, k);
  for (const t of lexExpr(str.value)) {
    const word = str.value.slice(t.at, t.end);
    const kind = t.type === "number" ? ["number"] : t.type === "operator" ? ["operator"]
      : t.type === "call" ? ["function", isExprFunc(word) ? "defaultLibrary" : "unknown"]
        : t.type === "name" ? exprName(word, site, c) : null;
    if (kind) out.push({ at: at(t.at), end: at(t.end), type: kind[0], mods: kind.slice(1) });
  }
}

/* A `$` binding: an item field, a repeat variable in scope, or a state key; `each` and a repeat's `binding` read the state only. */
function bindingKind(path, value, scope, c) {
  if (value.startsWith(".")) return ["property"];
  const stateOnly = path[path.length - 2] === "each" || path[path.length - 3] === "binding";
  if (scope?.bindings.has(value) && !stateOnly) return ["parameter"];
  return ["variable", ...(c.state && !Object.hasOwn(c.state, value) ? ["unknown"] : [])];
}

/* A string value's kind by the key and path it sits at, or null. */
function valueKind(path, key, value, scope, c) {
  if (key === "type" && path.length > 1) return ["type"];
  if (key === "$") return bindingKind(path, value, scope, c);
  if (isStyleRef(path)) return ["class"];
  if (key === "id") return ["label", "declaration"];
  if (path[path.length - 2] === "route" && (key === "from" || key === "to")) return ["label"];
  if (key === "emit" || path[path.length - 2] === "on") return ["event"];
  return UNIT.test(value) ? ["number"] : null;
}

function keyKind(path) {
  if (path.length === 2 && path[0] === "classes") return ["class", "declaration"];
  if (path[path.length - 2] === "binding") return ["parameter", "declaration"];
  return ["property", ...keyMods(path[path.length - 1])];
}

/** Every token of a JSON document's text, as offsets: `{at, end, type, mods}`, in text order. */
export function jsonTokens(text, c = {}) {
  const tree = parseTree(text, [], { allowTrailingComma: true });
  if (!tree) return [];
  const data = parse(text, [], { allowTrailingComma: true });
  const scopes = new Map([...nodes(tree, data)].map(([n, scope]) => [n.offset, scope]));
  const sites = new Map([...docExprs(data)].map((s) => [JSON.stringify([...nodeSegs(s.path), ...s.property]), s]));
  const out = [];
  const visit = (n, path, scope) => {
    const own = scopes.get(n.offset) ?? scope;
    for (const [i, kid] of (n.children || []).entries()) {
      if (n.type === "array") { visit(kid, [...path, i], own); continue; }
      if (n.type !== "object") continue;
      const [k, v] = kid.children;
      const at = [...path, k.value];
      const [type, ...mods] = keyKind(at);
      out.push({ at: k.offset + 1, end: k.offset + k.length - 1, type, mods });
      if (v?.type === "string" && k.value === "expr") exprTokens(text, v, sites.get(JSON.stringify(path)), c, out);
      else if (v?.type === "string") {
        const kind = valueKind(at, k.value, v.value, own, c);
        if (kind) out.push({ at: v.offset + 1, end: v.offset + v.length - 1, type: kind[0], mods: kind.slice(1) });
      } else if (v) visit(v, at, own);
    }
  };
  visit(tree, [], null);
  return out.sort((a, b) => a.at - b.at);
}

/** An XML document's tokens: the JSON tokens its conversion maps back onto the same text, and its node elements. */
export function xmlTokens(doc, c = {}) {
  const x = convert(doc);
  if (x.error) return [];
  const text = doc.getText();
  const out = [];
  for (const t of jsonTokens(x.conv.text, c)) {
    if (t.type === "type") continue;
    const at = toXmlOffset(x.conv, t.at), end = toXmlOffset(x.conv, t.end, true);
    const want = x.conv.text.slice(t.at, t.end);
    if (end > at && decode(text.slice(at, end)) === want) out.push({ ...t, at, end });
  }
  const comps = new Set(Object.keys(x.conv.json.components ?? {}));
  const tags = (el) => {
    if (!el) return;
    if (NODE_TYPES.has(el.tag) || comps.has(el.tag)) out.push({ at: el.start + 1, end: el.start + 1 + el.tag.length, type: "type", mods: [] });
    el.kids.forEach(tags);
  };
  tags(parseXml(text).root);
  return out.sort((a, b) => a.at - b.at);
}

/** LSP's relative encoding: one token per line span, overlaps dropped. */
export function encode(doc, tokens) {
  const data = [];
  let line = 0, char = 0, last = -1;
  for (const t of tokens) {
    if (t.at < last) continue;
    const a = doc.positionAt(t.at), b = doc.positionAt(t.end);
    if (a.line !== b.line || b.character <= a.character) continue;
    data.push(a.line - line, a.line === line ? a.character - char : a.character, b.character - a.character,
      TYPE[t.type], t.mods.reduce((m, x) => m | MOD[x], 0));
    [line, char, last] = [a.line, a.character, t.end];
  }
  return { data };
}
