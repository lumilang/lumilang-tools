/* Inside a kept JSON `expr` string (a value string has none of this yet, #306): completion,
 * signature help and function words, from lumiexpr.js's grammar and context
 * table, so a name is offered only where it is bound. @req WEB-12 @req WEB-13 */
import { CompletionItemKind, MarkupKind } from "vscode-languageserver";
import { getLocation, parse } from "jsonc-parser";
import { EXPR_FUNC_DOCS, EXPR_RULE_NAMES, isExprFunc, lexExpr } from "@lumilang/check/lumiexpr";
import { exprSiteAt } from "@lumilang/check/lumilangwalk";
import { range, strOffset } from "./tree.js";

export const signature = (name) => `${name}(${EXPR_FUNC_DOCS[name].params.join(", ")})`;
export const funcDoc = (name) => `\`${signature(name)}\`: ${EXPR_FUNC_DOCS[name].doc}`;

const shown = (v) => { const s = JSON.stringify(v); return s.length > 60 ? `${s.slice(0, 57)}...` : s; };

/** Where the cursor is in a JSON document's `expr` string: `{src, k, site, edit(a)}`, `edit(a)` the range from character `a` to the cursor; else null. */
export function jsonExprAt(doc, position) {
  const text = doc.getText();
  const off = doc.offsetAt(position);
  const loc = getLocation(text, off);
  const str = loc.previousNode;
  if (loc.isAtPropertyKey || str?.type !== "string" || loc.path[loc.path.length - 1] !== "expr") return null;
  if (off <= str.offset || off >= str.offset + str.length) return null;
  let k = 0;
  while (k < str.value.length && strOffset(text, str, k + 1) <= off) k++;
  return {
    src: str.value, k, edit: (a) => range(doc, strOffset(text, str, a), off),
    get site() { return exprSiteAt(parse(text, [], { allowTrailingComma: true }) ?? {}, loc.path.slice(0, -1)); },
  };
}

/* A name in scope: a repeat's binding or a shapes group's value (UI-59), and the state key it reads. */
const bindingDetail = (scope, name, key) => {
  const what = scope.shapes?.has(name) ? "shapes group value" : "repeat binding";
  return key ? `${what} over ${key}` : what;
};

/** What may be typed at `k`: the state and the names in scope where the context reads them, its rule names, the functions. */
export function exprComplete(at, c = {}) {
  let a = at.k;
  while (a > 0 && /\w/.test(at.src[a - 1])) a--;
  if (a < at.k && /\d/.test(at.src[a])) return [];
  const item = (label, kind, detail, doc, insert = label) => ({
    label, kind, detail, documentation: doc && { kind: MarkupKind.Markdown, value: doc }, textEdit: { range: at.edit(a), newText: insert },
  });
  const out = [];
  const site = at.site;
  if (!site || site.state) {
    for (const [k, v] of Object.entries(c.state || {})) out.push(item(k, CompletionItemKind.Variable, `state = ${shown(v)}`));
    for (const [name, key] of site?.scope.bindings || []) out.push(item(name, CompletionItemKind.Variable, bindingDetail(site.scope, name, key)));
  }
  for (const n of site?.names || []) if (n !== "tick") out.push(item(n, CompletionItemKind.Constant, "bound by rule", EXPR_RULE_NAMES[n]));
  for (const f of Object.keys(EXPR_FUNC_DOCS)) out.push(item(f, CompletionItemKind.Function, signature(f), EXPR_FUNC_DOCS[f].doc, `${f}(`));
  return out;
}

/** The innermost call still open at `k`: `{name, arg}`, or null. */
function openCall(src, k) {
  const stack = [];
  let called = null;
  for (const t of lexExpr(src.slice(0, k))) {
    const tok = src.slice(t.at, t.end);
    if (t.type === "call") called = tok;
    else if (tok === "(") { stack.push({ name: called, arg: 0 }); called = null; }
    else if (tok === ")") stack.pop();
    else if (tok === "," && stack.length) stack[stack.length - 1].arg++;
  }
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i].name && isExprFunc(stack[i].name)) return stack[i];
  return null;
}

/** Signature help for the call the cursor is inside. */
export function exprSignature(at) {
  const call = openCall(at.src, at.k);
  if (!call) return null;
  const { params, doc } = EXPR_FUNC_DOCS[call.name];
  return {
    signatures: [{ label: signature(call.name), documentation: { kind: MarkupKind.Markdown, value: doc }, parameters: params.map((p) => ({ label: p })) }],
    activeSignature: 0, activeParameter: Math.min(call.arg, params.length - 1),
  };
}
