/* References nothing defines, definitions nothing references, faint text; state names only once the state is known. @req WEB-12 */
import { DiagnosticSeverity } from "vscode-languageserver";
import { findNodeAtLocation } from "jsonc-parser";
import { isRuleName, scanExpr } from "@lumilang/check/lumiexpr";
import { docExprs, nodeSegs } from "@lumilang/check/lumilangwalk";
import { contrast } from "./colour.js";
import { closest, inner, nodeStyleRefs, nodes, ownObjects, setAt, span, strRange, val } from "./tree.js";

const warn = (range, message, fixes = []) => ({
  range, message, severity: DiagnosticSeverity.Warning, source: "lumilang-lsp",
  data: fixes.length ? { fixes } : undefined,
});

const replace = (range, best) => [{ title: `Change to '${best}'`, edits: [{ range, newText: best }] }];

function unusedStyles(c, used) {
  return (val(c.tree, "classes")?.children || []).filter((p) => !used.has(p.children[0].value)).map((p) => {
    const name = p.children[0].value;
    return warn(span(c.doc, p.children[0]), `style '${name}' is never used`,
      [{ title: `Remove style '${name}'`, edits: setAt(c.doc, ["classes", name], undefined) }]);
  });
}

function unknownStyle(c, str) {
  const name = str.value, at = inner(c.doc, str), best = closest(name, c.styles);
  return warn(at, `no style named '${name}'`, [
    ...(best ? replace(at, best) : []),
    { title: `Create style '${name}'`, edits: setAt(c.doc, ["classes", name], {}) },
  ]);
}

const known = (c, name, bindings) => !c.state || bindings.has(name) || Object.hasOwn(c.state, name);

function unknownName(c, str, ref, bindings) {
  const at = strRange(c.doc, str, ref.at, ref.end);
  const best = closest(ref.name, [...Object.keys(c.state || {}), ...bindings.keys()]);
  return warn(at, `no state key or repeat binding named '${ref.name}'`, best ? replace(at, best) : []);
}

/* `$` keys: a repeat's `binding` and an `each` read the state only. */
function bindingRefs(c, node, scope) {
  const out = [];
  for (const [obj, path] of ownObjects(node)) {
    const str = val(obj, "$");
    if (str?.type !== "string" || str.value.startsWith(".")) continue;
    const bindings = path[0] === "each" || path[0] === "binding" ? new Map() : scope.bindings;
    if (!known(c, str.value, bindings)) out.push(unknownName(c, str, { name: str.value, at: 0, end: str.value.length }, bindings));
  }
  return out;
}

/* A state name no state key or binding in scope provides; a rule name is lumilangcheck's to judge, by the context table. */
function exprRefs(c) {
  const out = [];
  for (const site of c.state ? docExprs(c.data) : []) {
    const str = site.state && findNodeAtLocation(c.tree, [...nodeSegs(site.path), ...site.property, "expr"]);
    if (str?.type !== "string") continue;
    for (const ref of scanExpr(site.src, site.points).refs) {
      if (!ref.call && !isRuleName(ref.name) && !known(c, ref.name, site.scope.bindings)) out.push(unknownName(c, str, ref, site.scope.bindings));
    }
  }
  return out;
}

export function references(c) {
  const out = [], used = new Set();
  for (const [node, scope] of nodes(c.tree, c.data, true)) {
    for (const str of nodeStyleRefs(node)) {
      used.add(str.value);
      if (!c.styles.includes(str.value)) out.push(unknownStyle(c, str));
    }
    if (!scope.body) out.push(...bindingRefs(c, node, scope));   // a body's keys are its instance's
    const low = contrast(c, node, scope);
    if (low) out.push(low);
  }
  return [...out, ...exprRefs(c), ...unusedStyles(c, used)];
}
