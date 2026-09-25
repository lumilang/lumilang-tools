/* The LumiLang language server's protocol-neutral half: lumilangcheck.js's verdict
 * as diagnostics, lumilang.schema.json as completion and hover, the node tree
 * as symbols. server.js (stdio) and worker.js (browser) only pick the pipe.
 * @req WEB-12 */
import {
  CompletionItemKind, DiagnosticSeverity, MarkupKind, SymbolKind,
  TextDocuments, TextDocumentSyncKind,
} from "vscode-languageserver";
import { TextDocument } from "vscode-languageserver-textdocument";
import { getLocation, parse, parseTree, printParseErrorCode } from "jsonc-parser";
import { check } from "../../lumilang/lumilangcheck.js";
import { describe, propertiesAt } from "../../lumilang/schemacheck.js";

const STRICT = { disallowComments: true, allowTrailingComma: false };

const range = (doc, from, to) => ({ start: doc.positionAt(from), end: doc.positionAt(to) });
const span = (doc, node) => range(doc, node.offset, node.offset + node.length);
const pointer = (path) => "#" + path.map((s) => "/" + s).join("");

/* lumilangcheck's messages open with where they are: a schema pointer
 * (`root/children/0/bogus`) or a walker path that skips `children`
 * (`root/1`), both resolved here against the text's own tree. */
function locate(tree, segs) {
  let value = tree, at = null;
  for (const seg of segs) {
    let next = null;
    if (value.type === "object") {
      const prop = value.children.find((p) => p.children[0].value === seg);
      if (prop) { at = prop; next = prop.children[1]; }
      else if (/^\d+$/.test(seg)) {
        const kids = value.children.find((p) => p.children[0].value === "children");
        next = kids && kids.children[1] && kids.children[1].children?.[Number(seg)];
        if (next) at = next;
      }
    } else if (value.type === "array" && /^\d+$/.test(seg)) {
      next = value.children[Number(seg)];
      if (next) at = next;
    }
    if (!next) break;
    value = next;
  }
  return at;
}

export function diagnose(doc) {
  const text = doc.getText();
  const errors = [];
  const tree = parseTree(text, errors, STRICT);
  if (errors.length) {
    return errors.map((e) => ({
      range: range(doc, e.offset, e.offset + Math.max(e.length, 1)),
      severity: DiagnosticSeverity.Error, source: "json",
      message: `JSON: ${printParseErrorCode(e.error)}`,
    }));
  }
  let problems;
  try {
    problems = check(JSON.parse(text), { docText: text });
  } catch (e) {
    problems = [["lumilangcheck", `could not check this document: ${e.message}`]];
  }
  return problems.filter(([kind]) => kind !== "info").map(([kind, message]) => {
    const where = /^([A-Za-z_][\w-]*(?:\/[\w-]+)*)(?:\.\.\d+)?(?=[:\s])/.exec(message);
    const node = where && locate(tree, where[1].split("/"));
    return {
      range: node ? span(doc, node) : range(doc, 0, 1),
      severity: kind === "warn" ? DiagnosticSeverity.Warning : DiagnosticSeverity.Error,
      source: "lumilangcheck", code: kind, message,
    };
  });
}

/* What the cursor is on, answered off a tolerant parse: a document being
 * typed is rarely valid JSON. */
function context(doc, position) {
  const text = doc.getText();
  const loc = getLocation(text, doc.offsetAt(position));
  return { loc, data: parse(text, [], { allowTrailingComma: true }) ?? {} };
}

export function complete(doc, position) {
  const { loc, data } = context(doc, position);
  const at = doc.offsetAt(position);
  const typed = loc.previousNode;
  const edit = (newText) => ({ range: typed ? span(doc, typed) : range(doc, at, at), newText });
  const parent = pointer(loc.path.slice(0, -1));
  if (loc.isAtPropertyKey) {
    return propertiesAt(data, parent).map((p) => ({
      label: p.name, kind: CompletionItemKind.Property, detail: p.type || undefined,
      documentation: p.description || undefined, textEdit: edit(JSON.stringify(p.name)),
    }));
  }
  const key = loc.path[loc.path.length - 1];
  const found = typeof key === "string" ? describe(data, parent, key) : null;
  return (found ? found.values : []).map((v) => ({
    label: JSON.stringify(v), kind: CompletionItemKind.EnumMember, textEdit: edit(JSON.stringify(v)),
  }));
}

export function hover(doc, position) {
  const { loc, data } = context(doc, position);
  const key = loc.path[loc.path.length - 1];
  if (!loc.isAtPropertyKey || typeof key !== "string" || !loc.previousNode) return null;
  const found = describe(data, pointer(loc.path.slice(0, -1)), key);
  if (!found) return null;
  const lines = [`**${key}**${found.type ? ` · ${found.type}` : ""}`];
  if (found.description) lines.push(found.description);
  if (found.values.length) lines.push(`one of ${found.values.map((v) => JSON.stringify(v)).join(" | ")}`);
  return { contents: { kind: MarkupKind.Markdown, value: lines.join("\n\n") }, range: span(doc, loc.previousNode) };
}

function nodeSymbol(doc, node) {
  if (!node || node.type !== "object") return null;
  const prop = (name) => node.children.find((p) => p.children[0].value === name);
  const value = (name) => prop(name)?.children[1];
  const t = value("t")?.value;
  if (typeof t !== "string") return null;
  const id = value("id")?.value;
  const kids = [...(value("children")?.children || []), value("each")];
  return {
    name: typeof id === "string" && id ? id : t, detail: t, kind: SymbolKind.Object,
    range: span(doc, node), selectionRange: span(doc, prop("t")),
    children: kids.map((k) => nodeSymbol(doc, k)).filter(Boolean),
  };
}

export function symbols(doc) {
  const tree = parseTree(doc.getText(), [], { allowTrailingComma: true });
  if (!tree || tree.type !== "object") return [];
  const top = (name) => tree.children.find((p) => p.children[0].value === name)?.children[1];
  return [top("root"), ...(top("layers")?.children || [])]
    .map((n) => nodeSymbol(doc, n)).filter(Boolean);
}

export function serve(connection) {
  const docs = new TextDocuments(TextDocument);
  const on = (fn) => (p) => {
    const doc = docs.get(p.textDocument.uri);
    return doc ? fn(doc, p.position) : null;
  };
  connection.onInitialize(() => ({
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: { triggerCharacters: ['"'] },
      hoverProvider: true,
      documentSymbolProvider: true,
    },
  }));
  docs.onDidChangeContent(({ document }) => connection.sendDiagnostics({
    uri: document.uri, version: document.version, diagnostics: diagnose(document),
  }));
  docs.onDidClose(({ document }) => connection.sendDiagnostics({ uri: document.uri, diagnostics: [] }));
  connection.onCompletion(on(complete));
  connection.onHover(on(hover));
  connection.onDocumentSymbol(on(symbols));
  docs.listen(connection);
  connection.listen();
}
