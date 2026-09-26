/* References nothing defines, definitions nothing references, faint text; state names only once the state is known. @req WEB-12 */
import { DiagnosticSeverity } from "vscode-languageserver";
import { RESERVED_EXPR_NAMES } from "../../lumilang/lumilangcheck.js";
import { contrast } from "./colour.js";
import { readExpr } from "./expr.js";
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

function unknownName(c, str, ref, bindings, message = `no state key or repeat binding named '${ref.name}'`) {
  const at = strRange(c.doc, str, ref.at, ref.end);
  const best = message.startsWith("no state") && closest(ref.name, [...Object.keys(c.state || {}), ...bindings]);
  return warn(at, message, best ? replace(at, best) : []);
}

/* `$` keys: a repeat's `binding` and an `each` read the state only. */
function bindingRefs(c, node, scope) {
  const out = [];
  for (const [obj, path] of ownObjects(node)) {
    const str = val(obj, "$");
    if (str?.type !== "string" || str.value.startsWith(".")) continue;
    const bindings = path[0] === "each" || path[0] === "binding" ? new Set() : scope.bindings;
    if (!known(c, str.value, bindings)) out.push(unknownName(c, str, { name: str.value, at: 0, end: str.value.length }, bindings));
  }
  return out;
}

function nameProblem(c, name, scope, points) {
  if (name === "tick" || (points && RESERVED_EXPR_NAMES.has(name))) return null;
  if (name === "i" || name === "total") return scope.inRepeat || points ? null : `\`${name}\` is bound only inside a repeat`;
  return known(c, name, scope.bindings) ? null : `no state key or repeat binding named '${name}'`;
}

function exprRefs(c, node, scope) {
  const out = [];
  for (const [obj, path] of ownObjects(node)) {
    const str = val(obj, "expr");
    if (str?.type !== "string") continue;
    const points = path.includes("points");
    for (const ref of readExpr(str.value, points).refs) {
      const problem = !ref.call && nameProblem(c, ref.name, scope, points);
      if (problem) out.push(unknownName(c, str, ref, scope.bindings, problem));
    }
  }
  return out;
}

export function references(c) {
  const out = [], used = new Set();
  for (const [node, scope] of nodes(c.tree)) {
    for (const str of nodeStyleRefs(node)) {
      used.add(str.value);
      if (!c.styles.includes(str.value)) out.push(unknownStyle(c, str));
    }
    out.push(...bindingRefs(c, node, scope), ...exprRefs(c, node, scope));
    const low = contrast(c, node, scope);
    if (low) out.push(low);
  }
  return [...out, ...unusedStyles(c, used)];
}
