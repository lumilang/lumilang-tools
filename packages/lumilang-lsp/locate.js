/* lumilangcheck's findings placed on the text: a finding's path, property and
 * token name the place, so no message is read. Also the one entry point that
 * checks a JSON document, which lumilang-mcp's `verify` shares. @req WEB-12 */
import { DiagnosticSeverity } from "vscode-languageserver";
import { parseTree, printParseErrorCode } from "jsonc-parser";
import { check, line } from "@lumilang/check";
import { EXPR_FUNCS } from "@lumilang/check/lumiexpr";
import { VALUE_FUNCTIONS } from "@lumilang/check/fvalue";
import { propertiesAt } from "@lumilang/check/schemacheck";
import { before, closest, inner, plain, prop, range, removeStyle, setAt, span, strRange, val } from "./tree.js";

const STRICT = { disallowComments: true, allowTrailingComma: false };

function stepInto(value, seg) {
  const key = String(seg);
  if (value?.type === "object") {
    const p = prop(value, key);
    if (p) return { prop: p, value: p.children[1] };
    const kid = /^\d+$/.test(key) && val(value, "children")?.children?.[Number(key)];
    return kid ? { prop: null, value: kid } : null;
  }
  const item = value?.type === "array" && /^\d+$/.test(key) && value.children[Number(key)];
  return item ? { prop: null, value: item } : null;
}

/* As far down `segs` as the tree goes: a node path steps through `children`. */
function resolve(from, segs) {
  let at = null;
  for (const seg of segs) {
    const next = stepInto(at ? at.value : from, seg);
    if (!next) break;
    at = next;
  }
  return at;
}

function home(doc, at) {
  const t = at.value?.type === "object" && prop(at.value, "type");
  if (t) return span(doc, t);
  return span(doc, at.value || at.prop);
}

/* An editor's words for a finding, as lumilangcheck's MESSAGES.md has them: "<what>: <why>. <fix>." */
const said = (message, fix) => (fix ? `${message}. ${fix}${/[.?!]$/.test(fix) ? "" : "."}` : message);
const REFUSED = "the document is refused";
const rename = (c, node, best) => (best ? [{ title: `Change to "${best}"`, edits: [{ range: span(c.doc, node), newText: JSON.stringify(best) }] }] : []);

/* A finding a fix can name, by its `data.code`: range, editor words and fixes. */
const FIXABLE = {
  "unknown-property": (c, f, at) => {
    const key = at.prop.children[0];
    const parent = f.path.split("/").slice(0, -1).join("/");
    /* A fix the checker words itself (a table word, a move, a near word) stands; only the bare refusal is guessed at here. */
    const checkerSpoke = f.fix !== "Remove it, or correct its spelling";
    const [move] = f.fix_ops ?? [];
    const renamed = f.fix_ops?.length === 1 && move.op === "move" && move.from.slice(0, move.from.lastIndexOf("/")) === move.path.slice(0, move.path.lastIndexOf("/")) ? move.path.slice(move.path.lastIndexOf("/") + 1) : null;
    const best = renamed ?? (checkerSpoke ? null : closest(f.data.name, propertiesAt(c.data, `#/${parent}`).map((p) => p.name)));
    return { range: span(c.doc, key), message: said(`\`${f.data.name}\` is not a property of this node: ${REFUSED}`, checkerSpoke ? f.fix : best ? `Did you mean "${best}"?` : f.fix), fixes: rename(c, key, best) };
  },
  enum: (c, f, at) => {
    const options = f.data.options.map(String);
    const best = closest(String(f.data.value), options);
    return { range: home(c.doc, at), message: said(f.message, best ? `Did you mean "${best}"?` : f.fix), fixes: rename(c, at.value, best) };
  },
  "style-scope": (c, f, at) => ({
    range: home(c.doc, at), message: said(f.message, f.fix),
    fixes: f.data.owners.length === 1 ? [{ title: `Move style '${f.data.name}' from component '${f.data.owner}' to the document`,
      edits: moveStyle(c, f.data.name, ["components", f.data.owner, "classes"], ["classes"]) }] : [],
  }),
  "duplicate-id": (c, f, at) => {
    const first = resolve(c.tree, [...f.related.path.split("/"), ...f.related.property]);
    return {
      range: inner(c.doc, at.value), message: said(`the id '${f.data.id}' is already used: events and routes cannot tell the two apart`, "Give each node its own id"),
      related: first ? [{ location: { uri: c.doc.uri, range: inner(c.doc, first.value) }, message: "first used here" }] : undefined,
    };
  },
};

const OPERATOR = /^[&|^!=~<>*]+$/;

/* An expression fault in an editor's words: the token it stopped at, not a position. */
function exprMessage(tok, f, best) {
  const { code, detail } = f.data;
  if (code === "trailing" && OPERATOR.test(tok)) return said(`'${tok}' is not an operator: ${REFUSED}`, "Use one such as ==, !=, <, + or ?:");
  if (code === "trailing") return said(`'${tok}' follows a complete expression: ${REFUSED}`, f.fix);
  if (code === "char") return said(`'${tok}' cannot stand here: ${REFUSED}`, f.fix);
  return said(`${detail}: ${REFUSED}`, best ? `Did you mean '${best}'?` : f.fix);
}

/* A refusal of a value string (FMT-29, `value-...`), or any finding with no `detail` of the expression scanner: lumilangcheck's own words, and the nearest function when a name is not one. */
function valueToken(c, f, str, at) {
  const name = str.value.slice(f.token.at, f.token.end);
  const best = f.data.code === "value-function" && closest(name, Object.keys(VALUE_FUNCTIONS));
  return {
    range: at, message: said(f.message, best ? `Did you mean '${best}'?` : f.fix),
    fixes: best ? [{ title: `Change to '${best}'`, edits: [{ range: at, newText: best }] }] : [],
  };
}

function tokenAt(c, f, target) {
  const str = target.value?.type === "string" ? target.value : val(target.value, "expr");
  if (str?.type !== "string") return null;
  const at = strRange(c.doc, str, f.token.at, f.token.end);
  if (f.rule === "tick-deprecated") return { range: at, fixes: [{ title: "Change to 'g.uptime'", edits: [{ range: at, newText: "g.uptime" }] }] };
  if (!f.data?.code) return { range: at };
  if (f.data.detail === undefined) return valueToken(c, f, str, at);
  const best = f.data.code === "function" && closest(f.data.name, Object.keys(EXPR_FUNCS));
  return {
    range: at, message: exprMessage(str.value.slice(f.token.at, f.token.end), f, best),
    fixes: best ? [{ title: `Change to '${best}'`, edits: [{ range: at, newText: best }] }] : [],
  };
}

/* The property a finding names: a token in its `expr`, a string, a `$` binding, else its node or value. */
function inProperty(c, f, target) {
  const tok = f.token && tokenAt(c, f, target);
  if (tok) return tok;
  if (target.value?.type === "string") return { range: inner(c.doc, target.value) };
  const dollar = val(target.value, "$");
  if (dollar?.type === "string") return { range: inner(c.doc, dollar) };
  return { range: home(c.doc, target) };
}

/* A style moves between the document's `classes` and a component's: the old entry out, the new one in before `root` / `components`. @req UI-69 */
function moveStyle(c, name, from, to) {
  const def = from.reduce((n, seg) => val(n, seg), c.tree);
  const body = plain(prop(def, name)?.children[1]);
  return [...removeStyle(c.doc, c.tree, from, name), ...setAt(c.doc, [...to, name], body, before(to.length > 1 ? "root" : "components"))];
}

const STYLE_MOVES = {
  "style-only-in": (c, f) => ({ title: `Move style '${f.data.name}' into component '${f.data.owner}'`,
    edits: moveStyle(c, f.data.name, ["classes"], ["components", f.data.owner, "classes"]) }),
};

function located(c, f) {
  if (f.style) {
    const def = prop(val(c.tree, "classes"), f.style);
    if (!def) return {};
    const fix = STYLE_MOVES[f.data?.code]?.(c, f);
    return { range: span(c.doc, def.children[0]), fixes: fix ? [fix] : undefined };
  }
  const segs = f.path ? f.path.split("/") : [];
  const at = segs.length && prop(c.tree, segs[0]) ? resolve(c.tree, segs) : null;
  if (!at) return {};
  const target = f.property?.length ? resolve(at.value, f.property) || at : at;
  if (FIXABLE[f.data?.code]) return FIXABLE[f.data.code](c, f, target);
  return f.property?.length ? inProperty(c, f, target) : { range: home(c.doc, target) };
}

/** One finding as an LSP diagnostic; one that names nothing has no range, and lsp.js sends it as `lumilang/unlocated`. */
export function diagnostic(doc, tree, data, f) {
  const found = located({ doc, tree, data }, f);
  return {
    range: found.range, message: found.message ?? (found.range ? said(f.message, f.fix) : line(f)), relatedInformation: found.related,
    severity: f.severity === "warning" ? DiagnosticSeverity.Warning : DiagnosticSeverity.Error,
    source: "lumilangcheck", code: f.rule,
    data: found.fixes?.length || f.ref ? { ...(found.fixes?.length ? { fixes: found.fixes } : {}), ...(f.ref ? { ref: f.ref } : {}) } : undefined,
  };
}

/** A JSON document checked: `{tree, data, diagnostics}`, lumilangcheck's findings other than info
 * (`opts` is check()'s), or only its JSON syntax errors - lumilangcheck is not run on those. */
export function checkDiagnostics(doc, opts = {}) {
  const text = doc.getText();
  const errors = [];
  const tree = parseTree(text, errors, STRICT);
  if (errors.length || !tree) {
    return {
      diagnostics: errors.map((e) => ({
        range: range(doc, e.offset, e.offset + Math.max(e.length, 1)),
        severity: DiagnosticSeverity.Error, source: "json", message: `JSON: ${printParseErrorCode(e.error)}`,
      })),
    };
  }
  const data = JSON.parse(text);
  let findings;
  try {
    findings = check(data, opts);
  } catch (e) {
    findings = [{ severity: "error", rule: "lumilangcheck", where: null, message: `the checker stopped (${e.message}): nothing here was checked`, fix: "Report this document to the lumilang-tools maintainers" }];
  }
  return { tree, data, diagnostics: findings.filter((f) => f.severity !== "info").map((f) => diagnostic(doc, tree, data, f)) };
}
