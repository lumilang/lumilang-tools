/* The document's JSON tree, read the way LumiLang nests it. @req WEB-12 */
import { getNodeValue, modify } from "jsonc-parser";

export const prop = (obj, name) => (obj?.type === "object"
  ? obj.children.find((p) => p.children[0].value === name) : undefined);
export const val = (obj, name) => prop(obj, name)?.children[1];
export const plain = (node) => (node ? getNodeValue(node) : undefined);

export const range = (doc, from, to) => ({ start: doc.positionAt(from), end: doc.positionAt(to) });
export const span = (doc, node) => range(doc, node.offset, node.offset + node.length);

/** Document offset of character `i` of a JSON string node's value; escapes count as one. */
export function strOffset(text, str, i) {
  let raw = str.offset + 1;
  for (let k = 0; k < i && raw < str.offset + str.length - 1; k++) {
    raw += text[raw] !== "\\" ? 1 : text[raw + 1] === "u" ? 6 : 2;
  }
  return raw;
}

/** Characters `at`..`end` of a string node's value; an empty span takes the next character. */
export function strRange(doc, str, at, end) {
  const text = doc.getText();
  const a = strOffset(text, str, at);
  return range(doc, a, at === end ? a + 1 : strOffset(text, str, end));
}

export const inner = (doc, str) => strRange(doc, str, 0, str.value.length || 0);

export function* nodes(tree) {
  function* visit(n, scope) {
    if (n?.type !== "object") return;
    yield [n, scope];
    const t = val(n, "type")?.value;
    const binding = t === "repeat" ? val(n, "binding") : null;
    const names = binding?.type === "object" ? binding.children.map((p) => p.children[0].value) : [];
    const within = {
      bindings: new Set([...scope.bindings, ...names]),
      inRepeat: scope.inRepeat || t === "repeat",
      inEach: scope.inEach || !!prop(n, "each"),
      parents: [...scope.parents, n],
    };
    for (const k of val(n, "children")?.children || []) yield* visit(k, within);
  }
  const top = { bindings: new Set(), inRepeat: false, inEach: false, parents: [] };
  yield* visit(val(tree, "root"), top);
  for (const layer of val(tree, "layers")?.children || []) yield* visit(val(layer, "root"), top);
}

export function* ownObjects(node, path = []) {
  for (const [i, v] of (node.children || []).entries()) {
    const [key, value] = node.type === "object" ? [v.children[0].value, v.children[1]] : [i, v];
    if (!value || (path.length === 0 && key === "children")) continue;
    if (value.type === "object") yield [value, [...path, key]];
    if (value.type === "object" || value.type === "array") yield* ownObjects(value, [...path, key]);
  }
}

export function styleRefs(s, out = []) {
  if (s?.type === "string") out.push(s);
  else if (s?.type === "array") s.children.forEach((x) => styleRefs(x, out));
  else if (s?.type === "object") ["then", "else"].forEach((k) => styleRefs(val(s, k), out));
  return out;
}

export const nodeStyleRefs = (n) => [val(n, "class"), ...(val(n, "when")?.children || []).map((p) => val(p.children[1], "class"))]
  .flatMap((s) => styleRefs(s));

export const isStyleRef = (path) => {
  const s = path.lastIndexOf("class");
  return s >= 0 && path.slice(s + 1).every((p) => typeof p === "number" || p === "then" || p === "else");
};

const FORMAT = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: "\n" } };

export function setAt(doc, path, value) {
  return modify(doc.getText(), path, value, FORMAT)
    .map((e) => ({ range: range(doc, e.offset, e.offset + e.length), newText: e.content }));
}

export function closest(word, names) {
  let best = null, bestD = Math.max(1, Math.floor(word.length / 3)) + 1;
  for (const n of new Set(names)) {
    const d = n.toLowerCase() === word.toLowerCase() ? 0 : distance(word, n);
    if (n !== word && d < bestD) { best = n; bestD = d; }
  }
  return best;
}

/* Edits between two words, a swap of neighbours counting one: "txet" is one from "text". */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
