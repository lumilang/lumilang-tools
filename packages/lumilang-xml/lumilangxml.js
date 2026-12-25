/* LumiLang's XML form, as SPEC.md beside this file defines it. @req WEB-13 */
import { parse } from "@xml-tools/parser";

const NUMBER = new RegExp("^-?(0|[1-9][0-9]*)(\\.[0-9]+)?([eE][+-]?[0-9]+)?$");
const NAME = new RegExp("^[A-Za-z_][A-Za-z0-9_-]*$");
const TYPE = new RegExp("^[a-z][a-z0-9_-]*$");
const STOP = " \t\r\n{}[]'=;";
const SPACE = " \t\r\n";
const RESERVED = new Set(["lumilang", "classes", "class", "components", "component", "layer"]);
// The node elements whose text content is their `text`, as in HTML.
export const TEXT_CONTENT = new Set(["label", "button"]);
// Inside these, <point>, <points> and <repeat> are `points` entries: a shape holds no nodes.
export const SHAPES = new Set(["line", "polygon"]);
const POINT_TAGS = new Set(["point", "points", "repeat"]);
/* A value that opens with `{` is an object when its first member is `name=value` (or it is `{}`; a name may open with `/`, a global key); any other is a value string (FMT-29), a string as it is written. */
const OBJECT_START = new RegExp("^\\{\\s*(\\}|(?:'(?:[^']|'')*'|/?[A-Za-z_$][A-Za-z0-9_$.-]*)\\s*=(?!=))");
export const isObject = (s) => OBJECT_START.test(s);
const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const CHAR_REF = new RegExp("^#([0-9]+|x[0-9A-Fa-f]+)$");

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const esc = (k) => String(k).replaceAll("~", "~0").replaceAll("/", "~1");
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
// Assignment would treat a "__proto__" key as the prototype.
const define = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
// A plain lookup would find "constructor" or "toString" on the prototype.
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);

export class XmlError extends Error {
  constructor(reason, text, offset) {
    const before = text.slice(0, offset).split("\n");
    const line = before.length;
    const column = before[line - 1].length + 1;
    super(`line ${line}, column ${column}: ${reason}`);
    Object.assign(this, { reason, offset, line, column });
  }
}

/* ------------------------------------------------------------ parser --- */

const live = (list) => (list || []).filter((t) => Number.isFinite(t.startOffset));
const first = (node, key) => live(node.children[key])[0];
const WS_RUN = new RegExp("\\s+", "g");

// @xml-tools/parser's CST, down to one offset per decoded character; a recovered node may lack any token.
class Walker {
  constructor(text, errors) { Object.assign(this, { text, errors }); }
  error(reason, at) { this.errors.push(new XmlError(reason, this.text, at)); }

  decode(from, to, into = { value: "", chars: [] }) {
    for (let i = from; i < to;) {
      const { ch, next } = this.text[i] === "&" ? this.entity(i) : { ch: this.text[i], next: i + 1 };
      for (let u = 0; u < ch.length; u++) into.chars.push(i);
      into.value += ch;
      i = next;
    }
    return into;
  }

  entity(at) {
    const semi = this.text.indexOf(";", at);
    const ref = semi < 0 || semi - at > 12 ? "" : this.text.slice(at + 1, semi);
    const m = CHAR_REF.exec(ref);
    const hex = m && m[1][0] === "x";
    const code = m ? parseInt(hex ? m[1].slice(1) : m[1], hex ? 16 : 10) : -1;
    const ch = own(ENTITIES, ref) ?? (code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null);
    if (ch !== null) return { ch, next: semi + 1 };
    this.error(ref ? `unknown entity &${ref};` : SAY_AMPERSAND, at);
    return { ch: "&", next: at + 1 };
  }

  attribute(node, attrs) {
    const key = first(node, "Name"), str = first(node, "STRING");
    if (!key || !str) return;
    if (attrs.some((b) => b.name === key.image)) this.error(`attribute ${key.image} is given twice`, key.startOffset);
    const v = this.decode(str.startOffset + 1, str.endOffset);
    v.chars.push(str.endOffset);
    attrs.push({ name: key.image, nameSpan: [key.startOffset, key.endOffset + 1], ...v, span: [str.startOffset + 1, str.endOffset] });
  }

  content(node, el) {
    const c = node.children;
    const pieces = [
      ...(c.chardata || []).flatMap((d) => [...live(d.children.TEXT), ...live(d.children.SEA_WS)]),
      ...(c.reference || []).flatMap((r) => [...live(r.children.EntityRef), ...live(r.children.CharRef)]),
      ...live(c.CData),
    ].sort((a, b) => a.startOffset - b.startOffset);
    if (pieces.length) {
      const run = { value: "", chars: [], start: pieces[0].startOffset, end: pieces[pieces.length - 1].endOffset + 1 };
      for (const p of pieces) {
        if (p.image.startsWith("<![CDATA[")) this.decodeLiteral(p.startOffset + 9, p.endOffset - 2, run);
        else this.decode(p.startOffset, p.endOffset + 1, run);
      }
      el.texts.push(run);
    }
    el.kids = (c.element || []).map((e) => this.element(e)).filter(Boolean);
    el.comments = live(c.Comment).map((t) => ({ start: t.startOffset, end: t.endOffset + 1 }));
  }

  decodeLiteral(from, to, into) {
    into.value += this.text.slice(from, to);
    into.chars.push(...range(from, to - 1));
  }

  element(node) {
    const open = first(node, "OPEN"), name = first(node, "Name");
    if (!open || !name) return null;
    const el = { tag: name.image, nameSpan: [name.startOffset, name.endOffset + 1], attrs: [], kids: [], texts: [], comments: [], start: open.startOffset };
    (node.children.attribute || []).forEach((a) => this.attribute(a, el.attrs));
    const selfClose = first(node, "SLASH_CLOSE");
    if (selfClose) {
      el.end = selfClose.endOffset + 1;
      el.inner = [el.end, el.end];
      return el;
    }
    const startClose = first(node, "START_CLOSE"), slashOpen = first(node, "SLASH_OPEN");
    const endName = first(node, "END_NAME"), end = first(node, "END");
    if (node.children.content) this.content(node.children.content[0], el);
    if (endName && endName.image !== el.tag) {
      this.error(`</${endName.image}> does not close <${el.tag}>, opened on line ${new XmlError("", this.text, el.start).line}`, (slashOpen ?? endName).startOffset);
    }
    el.inner = [startClose ? startClose.endOffset + 1 : el.nameSpan[1], slashOpen ? slashOpen.startOffset : this.text.length];
    el.end = end ? end.endOffset + 1 : el.inner[1];
    if (endName) el.endNameSpan = [endName.startOffset, endName.endOffset + 1];
    return el;
  }
}

/* ------------------------------------------------ errors in words --- */

/* The parser's token names, as an author writes them. */
const TOKEN_WORDS = { OPEN: "`<`", CLOSE: "`>`", SLASH_CLOSE: "`/>`", SLASH_OPEN: "`</`", EQUALS: "`=`", STRING: "a quoted value", Name: "a name", EOF: "the end of the document" };
const TOKEN_EXPECTED = new RegExp("Expecting token of type --> (\\w+) <-- but found --> '([\\s\\S]*)' <--");
const TOKEN_ONE_OF = new RegExp("Expecting: one of these possible Token sequences:([\\s\\S]*)but found: '([\\s\\S]*)'");
const TOKEN_EXTRA = new RegExp("Redundant input, expecting EOF but found: ([\\s\\S]*)");
const LEX_CHAR = new RegExp("unexpected character: ->([\\s\\S])<-");
const SAY_AMPERSAND = "a bare &: XML writes it &amp; (an expression's && is &amp;&amp;)";
const SAY_LESS = "a < inside a value: XML writes it &lt; ({a &lt; b})";
const SAY_QUOTE = "a \" inside a quoted value ends it: write &quot;, or quote the text inside with ' (text=\"'say hi'\")";
const sayAfterEnd = (found) => `text after </lumilang>, '${shown(found)}': a document is one <lumilang> element; remove what follows it`;
const BARE_AMPERSAND = new RegExp("&(?![A-Za-z]+;|#)");
const QUOTE = new RegExp('"', "g");
const shown = (t) => (t.length > 24 ? `${t.slice(0, 23)}…` : t).replace(WS_RUN, " ").trim();

/* Whether `at` lies inside a quoted attribute value: an odd count of `"` on its line so far (a value spanning lines misleads it). */
function inQuotes(text, at) {
  const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
  return (line.match(QUOTE) || []).length % 2 === 1;
}

/** A parser error as a sentence an author can act on: what is wrong at `offset`, and the fix; the parser's own text
 * when no rule knows it. */
export function plainReason(raw, text, offset) {
  const lex = LEX_CHAR.exec(raw);
  if (lex) {
    const ch = lex[1];
    if (ch === "&") return SAY_AMPERSAND;
    if (ch === "<") return SAY_LESS;
    const value = ch === '"' ? text.slice(offset + 1, Math.max(offset + 1, text.indexOf('"', offset + 1))) : "";
    if (value.includes("<")) return SAY_LESS;
    if (BARE_AMPERSAND.test(value)) return SAY_AMPERSAND;
    if (ch === '"' && inQuotes(text, offset)) return SAY_QUOTE;
    return `${ch} cannot stand here: it belongs inside a quoted attribute value or an element's text`;
  }
  const extra = TOKEN_EXTRA.exec(raw);
  if (extra) return sayAfterEnd(extra[1]);
  const one = TOKEN_ONE_OF.exec(raw);
  if (one) {
    const found = one[2];
    if (one[1].includes("SLASH_CLOSE")) return `this start tag is not closed: end it with > (or /> for an element with nothing inside), before '${shown(found)}'`;
    return `unexpected '${shown(found)}' here`;
  }
  const m = TOKEN_EXPECTED.exec(raw);
  if (!m) return raw;
  const [, want, found] = m;
  if (want === "OPEN" && !text.slice(0, offset).replace("\uFEFF", "").trim()) {
    if (found.trimStart().startsWith("{")) return "this is LumiLang JSON, not XML: name the file .lumi.json, or write the document as <lumilang version=\"1\" id=\"…\">…</lumilang>";
    return `a LumiLang XML document starts with <lumilang version="1" id="…">, not '${shown(found)}'`;
  }
  if (want === "STRING") return `an attribute's value is quoted: write ="${shown(found)}", not =${shown(found)}`;
  if (want === "EQUALS" && found.startsWith('"')) return SAY_QUOTE;
  if (want === "EQUALS") return `an attribute is name="value": '${shown(found)}' follows a name with no =`;
  if (want === "SLASH_OPEN" && !found) return "the document ends before every element is closed: add the missing </…> end tags";
  if (want === "EOF") return sayAfterEnd(found);
  return `expected ${TOKEN_WORDS[want] ?? want} here, found '${shown(found)}'`;
}

/* A line that opens or closes a Markdown fence: three or more backticks or tildes, at most three spaces in; its tag. */
const NOT_SPACE = new RegExp("\\S");
const NOT_RETURN = new RegExp("[^\\r]", "g");
const FENCE_LINE = new RegExp("^ {0,3}(`{3,}|~{3,})\\s*([A-Za-z0-9_+-]*)\\s*$");

/** A Markdown fence wrapped around a document (```xml on the first line that holds anything, ``` on the last):
 * `{text, lines}` with the fence lines blanked to spaces, so every offset of the document stays where it was, and the
 * fence lines' `[start, end]` offsets, the line break after each included; null when the text has no such fence. */
export function fenced(text) {
  const lineAt = (at) => {
    const start = text.lastIndexOf("\n", at - 1) + 1, end = text.indexOf("\n", at);
    return { start, end: end < 0 ? text.length : end, next: end < 0 ? text.length : end + 1 };
  };
  const first = text.search(NOT_SPACE);
  if (first < 0) return null;
  let last = text.length - 1;
  while (!text[last].trim()) last--;
  const open = lineAt(first), close = lineAt(last);
  if (open.start === close.start) return null;
  const head = FENCE_LINE.exec(text.slice(open.start, open.end).replace("\r", ""));
  const foot = FENCE_LINE.exec(text.slice(close.start, close.end).replace("\r", ""));
  if (!head || !foot || foot[2] || foot[1][0] !== head[1][0] || foot[1].length < head[1].length || !["", "xml"].includes(head[2].toLowerCase())) return null;
  const blank = (t, l) => t.slice(0, l.start) + t.slice(l.start, l.end).replace(NOT_RETURN, " ") + t.slice(l.end);
  return { text: blank(blank(text, open), close), lines: [[open.start, open.next], [close.start, close.next]] };
}

/* The element tree (or what recovery kept of it) and every error, earliest first; each error's reason in words
 * (plainReason), the parser's own text in `raw`. */
export function parseXml(text) {
  const { cst, lexErrors, parseErrors } = parse(text);
  const worded = (message, offset) => Object.assign(new XmlError(plainReason(message, text, offset), text, offset), { raw: message });
  const errors = [
    ...lexErrors.map((e) => worded(e.message, e.offset)),
    ...parseErrors.map((e) => worded(e.message.replace(WS_RUN, " "), Number.isFinite(e.token.startOffset) ? e.token.startOffset : text.length)),
  ];
  const top = cst.children.element?.[0];
  const root = top ? new Walker(text, errors).element(top) : null;
  errors.sort((a, b) => a.offset - b.offset);
  return { root, errors };
}

/* ------------------------------------------- where a `{` group ends --- */

/* An XML-quoted text `'…'` (`''` is a quote in it) from the quote at `i`: the index past its closing quote. */
function quotedEnd(s, i) {
  for (i++; i < s.length; i++) if (s[i] === "'") { if (s[i + 1] === "'") i++; else return i + 1; }
  return s.length;
}
/* A value string's template from `i` (past its opening `'`, or the start) up to `term`: `\` makes the next character literal, a `{` is an expression. */
function templateEnd(s, i, term) {
  while (i < s.length && s[i] !== term) i = s[i] === "\\" ? i + 2 : s[i] === "{" ? exprEnd(s, i + 1) : i + 1;
  return i;
}
/* An expression of a value string from `i`, past its `{`: the index past the matching `}`; a quoted text in it is a template of its own. */
function exprEnd(s, i) {
  while (i < s.length && s[i] !== "}") i = s[i] === "'" ? templateEnd(s, i + 1, "'") + 1 : i + 1;
  return Math.min(i + 1, s.length);
}
/* An object from its `{` at `i`: the index past its `}`; its quotes are XML's, a group inside it an object or a value string. */
function objectEnd(s, i) {
  for (i++; i < s.length && s[i] !== "}";) i = s[i] === "'" ? quotedEnd(s, i) : s[i] === "{" ? groupEnd(s, i) : i + 1;
  return Math.min(i + 1, s.length);
}
/** The index past the `{…}` group at `i`, an object or a value string, whichever it is. */
export const groupEnd = (s, i) => (isObject(s.slice(i)) ? objectEnd(s, i) : exprEnd(s, i + 1));

/* ------------------------------------------------- attribute values --- */

class Values {
  constructor(ctx, src, ptr) {
    Object.assign(this, { ctx, s: src.value, c: src.chars, i: 0, ptr, recorded: [] });
  }

  fail(reason, at = this.i) { throw new XmlError(reason, this.ctx.xml, this.c[Math.min(at, this.s.length)]); }
  span(a, b) { return [this.c[a], this.c[b]]; }
  spaces() { while (this.i < this.s.length && SPACE.includes(this.s[this.i])) this.i++; }
  record(ptr, key, a, b, value, chars) {
    this.ctx.map.set(ptr, { key, value: this.span(a, b), ...(typeof value === "string" ? { chars } : {}) });
    this.recorded.push(ptr);
    return value;
  }

  item(ptr, key) {
    const ch = this.s[this.i];
    if (ch === "{") return isObject(this.s.slice(this.i)) ? this.object(ptr, key) : this.braced(ptr, key);
    if (ch === "[") return this.list(ptr, key);
    if (ch === "'") return this.quoted(ptr, key);
    if (this.i >= this.s.length || STOP.includes(ch)) this.fail(ch ? `unexpected ${ch}` : "expected a value");
    const a = this.i;
    while (this.i < this.s.length && !STOP.includes(this.s[this.i])) this.i++;
    const tok = this.s.slice(a, this.i);
    const comma = tok.indexOf(",");
    if (comma > 0 && NUMBER.test(tok.slice(0, comma)) && NUMBER.test(tok.slice(comma + 1))) {
      this.record(`${ptr}/0`, null, a, a + comma, Number(tok.slice(0, comma)));
      this.record(`${ptr}/1`, null, a + comma + 1, this.i, Number(tok.slice(comma + 1)));
      return this.record(ptr, key, a, this.i, [Number(tok.slice(0, comma)), Number(tok.slice(comma + 1))]);
    }
    return this.record(ptr, key, a, this.i, literal(tok), this.c.slice(a, this.i + 1));
  }

  // Leaves i on the closing quote.
  raw() {
    const a = this.i++;
    let value = "";
    const chars = [];
    for (;;) {
      if (this.i >= this.s.length) this.fail("unterminated '", a);
      if (this.s[this.i] === "'" && this.s[this.i + 1] !== "'") break;
      chars.push(this.c[this.i]);
      value += this.s[this.i];
      this.i += this.s[this.i] === "'" ? 2 : 1;
    }
    chars.push(this.c[this.i]);
    return { value, chars, a };
  }

  quoted(ptr, key) {
    const { value, chars, a } = this.raw();
    this.record(ptr, key, a + 1, this.i, value, chars);
    this.i++;
    return value;
  }

  word() {
    if (this.s[this.i] === "'") {
      const { value } = this.raw();
      this.i++;
      return value;
    }
    const a = this.i;
    while (this.i < this.s.length && !STOP.includes(this.s[this.i])) this.i++;
    if (a === this.i) this.fail("expected a name");
    return this.s.slice(a, this.i);
  }

  separated(close) {
    if (this.i < this.s.length && !SPACE.includes(this.s[this.i]) && this.s[this.i] !== close) this.fail("expected a space");
    this.spaces();
  }

  /* A `{…}` that is no object is a value string: the text from its `{` to its closing `}`, as written. */
  braced(ptr, key) {
    const open = this.i, end = groupEnd(this.s, open);
    if (this.s[end - 1] !== "}" || end - open < 2) this.fail("unterminated {", open);
    this.i = end;
    return this.record(ptr, key, open, end, this.s.slice(open, end), this.c.slice(open, end + 1));
  }

  object(ptr, key) {
    const open = this.i++;
    const out = {};
    for (this.spaces(); this.s[this.i] !== "}"; this.separated("}")) {
      if (this.i >= this.s.length) this.fail("unterminated {", open);
      const a = this.i;
      const name = this.word();
      const nameSpan = this.span(a, this.i);
      this.spaces();
      if (this.s[this.i] !== "=") this.fail(`expected = after ${name}`);
      this.i++;
      this.spaces();
      if (Object.hasOwn(out, name)) this.fail(`${name} is given twice`, a);
      define(out, name, this.item(`${ptr}/${esc(name)}`, nameSpan));
    }
    this.i++;
    return this.record(ptr, key, open, this.i, out);
  }

  list(ptr, key) {
    const open = this.i++;
    const out = [];
    for (this.spaces(); this.s[this.i] !== "]"; this.separated("]")) {
      if (this.i >= this.s.length) this.fail("unterminated [", open);
      out.push(this.item(`${ptr}/${out.length}`, null));
    }
    this.i++;
    return this.record(ptr, key, open, this.i, out);
  }

  top(key, tokens) {
    if (tokens) {
      this.spaces();
      const items = [];
      for (; this.i < this.s.length; this.separated()) items.push(this.item(`${this.ptr}/${items.length}`, null));
      if (items.length !== 1) return this.record(this.ptr, key, 0, this.s.length, items.length ? items : "", this.c);
      // Only what this value recorded: the whole map's keys made a document's parse quadratic.
      for (const p of this.recorded) if (p === `${this.ptr}/0` || p.startsWith(`${this.ptr}/0/`)) this.ctx.map.delete(p);
      this.i = 0;
      this.spaces();
    } else if (this.s[0] === "{" && !isObject(this.s)) {
      return this.record(this.ptr, key, 0, this.s.length, this.s, this.c);   // a value string: the whole attribute, as written
    } else if (!"{['".includes(this.s[0] || " ")) {
      return this.record(this.ptr, key, 0, this.s.length, literal(this.s), this.c);
    }
    const v = this.item(this.ptr, key);
    this.spaces();
    if (this.i < this.s.length) this.fail("text after the value");
    return v;
  }
}

function literal(tok) {
  if (NUMBER.test(tok)) return Number(tok);
  const words = { true: true, false: false, null: null };
  return Object.hasOwn(words, tok) ? words[tok] : tok;
}

/* -------------------------------------------------------- XML -> JSON --- */

function put(ctx, obj, key, value, ptr, keySpan, valueSpan, chars) {
  if (Object.hasOwn(obj, key)) throw new XmlError(`${key} is given twice`, ctx.xml, keySpan[0]);
  define(obj, key, value);
  if (valueSpan) ctx.map.set(ptr, { key: keySpan, value: valueSpan, ...(chars ? { chars } : {}) });
}

function readAttrs(ctx, el, obj, ptr, rename = {}, skip = "", style = null) {
  for (const a of el.attrs.filter((x) => x.name !== skip)) {
    if (a === style) { readStyle(ctx, a, obj, ptr); continue; }
    const segs = a.name.split(".");
    if (segs.includes("")) throw new XmlError(`${a.name} has an empty name part`, ctx.xml, a.nameSpan[0]);
    let target = obj, p = ptr, off = a.nameSpan[0];
    for (const seg of segs.slice(0, -1)) {
      p += `/${esc(seg)}`;
      if (!Object.hasOwn(target, seg)) {
        define(target, seg, {});
        ctx.dotted.add(target[seg]);
        ctx.map.set(p, { key: [off, off + seg.length], value: [a.nameSpan[0], a.span[1] + 1] });
      } else if (!ctx.dotted.has(target[seg])) {
        throw new XmlError(`${seg} is given twice`, ctx.xml, off);
      }
      ctx.map.get(p).value[1] = a.span[1] + 1;
      target = target[seg];
      off += seg.length + 1;
    }
    const renamed = segs.length === 1 ? own(rename, a.name) : undefined;
    const last = renamed ?? segs[segs.length - 1];
    const leaf = `${p}/${esc(last)}`;
    const keySpan = [off, a.nameSpan[1]];
    if (Object.hasOwn(target, last)) throw new XmlError(`${last} is given twice`, ctx.xml, off);
    define(target, last, new Values(ctx, a, leaf).top(keySpan, renamed === "class"));
  }
}

// Declarations unless it opens with a value-syntax character or holds no `:`, so `style="{bg=x}"` and a quoted string stay values.
export const cssForm = (v) => !v.trim() || (!"{['".includes(v.trimStart()[0]) && v.includes(":"));

const trimEnd = (s, from, to) => { while (to > from && SPACE.includes(s[to - 1])) to--; return to; };

// Where a declaration's value ends: the next `;` outside quotes, brackets and braces.
function valueEnd(s, i) {
  for (let list = 0; i < s.length && (list || s[i] !== ";");) {
    if (s[i] === "{") i = groupEnd(s, i);
    else if (s[i] === "'") i = quotedEnd(s, i);
    else { list += s[i] === "[" ? 1 : s[i] === "]" ? -1 : 0; i++; }
  }
  return i;
}

/* `style="background-color: surface-3; when.wide.height: 9mm"`: each declaration is an
 * attribute of the node's `style` object, a kebab-case name, as the key is written. @req UI-52 */
/** A style attribute's declarations as offsets into `s`, `{n0, n1, v0, v1}` each; `bad` is
 * the offset of a name with no `:` after it. */
export function declarations(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    while (i < s.length && (SPACE.includes(s[i]) || s[i] === ";")) i++;
    if (i >= s.length) break;
    const n0 = i;
    while (i < s.length && s[i] !== ":" && s[i] !== ";") i++;
    const n1 = trimEnd(s, n0, i);
    if (s[i] !== ":") return { out, bad: n0, name: s.slice(n0, n1) };
    for (i++; i < s.length && SPACE.includes(s[i]); i++);
    const v0 = i;
    i = valueEnd(s, i);
    out.push({ n0, n1, v0, v1: trimEnd(s, v0, i) });
  }
  return { out };
}

function readStyle(ctx, a, node, ptr) {
  const body = {}, s = a.value;
  put(ctx, node, "style", body, `${ptr}/style`, a.nameSpan, [...a.span]);
  const { out, bad, name } = declarations(s);
  if (bad !== undefined) throw new XmlError(`expected : after ${name}`, ctx.xml, a.chars[bad]);
  const decls = out.map(({ n0, n1, v0, v1 }) => ({ name: s.slice(n0, n1), nameSpan: [a.chars[n0], a.chars[n1]],
    value: s.slice(v0, v1), chars: a.chars.slice(v0, v1 + 1), span: [a.chars[v0], a.chars[v1]] }));
  readAttrs(ctx, { attrs: decls }, body, `${ptr}/style`);
}

function text(ctx, el, allowed) {
  const t = el.texts.filter((r) => r.value.trim());
  if (!t.length) return null;
  if (!allowed) throw new XmlError(`text belongs in a <label> or a <button>, not in <${el.tag}>`, ctx.xml, t[0].chars[0]);
  const run = { value: "", chars: [], start: el.texts[0].start };
  for (const r of el.texts) { run.value += r.value; run.chars.push(...r.chars); }
  run.chars.push(el.texts[el.texts.length - 1].end);
  return run;
}

function leaf(ctx, el, what) {
  text(ctx, el, false);
  if (el.kids.length) throw new XmlError(`${what} holds no elements`, ctx.xml, el.kids[0].start);
}

// `<point x=… y=…/>` or `<point radius=… angle=…/>`: its attributes are the position's keys. @req UI-50
function readPoint(ctx, p, into, ptr) {
  leaf(ctx, p, "a <point>");
  readAttrs(ctx, p, into, ptr);
  return into;
}

// `<repeat count=… period=…><point x=… y=…/></repeat>`: one `{"repeat": {…}}` item. @req UI-43
function readPointRepeat(ctx, r, ptr) {
  const item = {}, body = {};
  put(ctx, item, "repeat", body, `${ptr}/repeat`, r.nameSpan, [r.start, r.end]);
  text(ctx, r, false);
  readAttrs(ctx, r, body, `${ptr}/repeat`);
  const bad = r.kids.find((k, n) => k.tag !== "point" || n > 0);
  if (bad) throw new XmlError("a points <repeat> holds one <point>", ctx.xml, bad.start);
  if (r.kids.length) readPoint(ctx, r.kids[0], body, `${ptr}/repeat`);
  return item;
}

/** A `<points>` run's entries, `x,y` each, split by whitespace outside braces: `{index, text}` per entry. */
export function pairTokens(s) {
  const out = [];
  for (let i = 0; i < s.length;) {
    if (SPACE.includes(s[i])) { i++; continue; }
    const start = i;
    while (i < s.length && !SPACE.includes(s[i])) i = s[i] === "{" ? exprEnd(s, i + 1) : i + 1;
    out.push({ index: start, text: s.slice(start, i) });
  }
  return out;
}

/* One coordinate of a pair: a number, or a value string that is one `{…}` group; else undefined. */
const coordinate = (t) => (NUMBER.test(t) ? Number(t) : braceString(t) ? t : undefined);

/* Where a pair's comma is: the first one outside braces, or -1. */
function pairComma(t) {
  for (let i = 0; i < t.length;) {
    if (t[i] === ",") return i;
    i = t[i] === "{" ? exprEnd(t, i + 1) : i + 1;
  }
  return -1;
}

// `<points kind="polar">26,-9.5 40,-10.7</points>`: SVG's `x,y` pairs, each a number or a `{…}` value string (`0,{100 - lvl}`).
function readPointRun(ctx, el, pts, ptr) {
  if (el.kids.length) throw new XmlError("<points> holds no elements", ctx.xml, el.kids[0].start);
  const polar = el.attrs.find((a) => a.name === "kind");
  const other = el.attrs.find((a) => a !== polar);
  if (other) throw new XmlError(`<points> takes only kind, not ${other.name}`, ctx.xml, other.nameSpan[0]);
  if (polar && polar.value !== "polar") throw new XmlError("kind is \"polar\" (radius,angle pairs) or absent (x,y)", ctx.xml, polar.span[0]);
  const keys = polar ? ["radius", "angle"] : [0, 1];
  for (const run of el.texts) {
    for (const m of pairTokens(run.value)) {
      // One past the token's last character: a run holds no offset beyond its own text.
      const at = (k) => (k < m.text.length ? run.chars[m.index + k] : run.chars[m.index + k - 1] + 1);
      const comma = pairComma(m.text);
      const pair = comma < 0 ? [] : [coordinate(m.text.slice(0, comma)), coordinate(m.text.slice(comma + 1))];
      if (pair.length !== 2 || pair.includes(undefined)) {
        throw new XmlError(`${m.text} is not a pair: <points> holds x,y pairs, each a number or a {…} value string, such as 0,{100 - lvl}`, ctx.xml, at(0));
      }
      const p = `${ptr}/${pts.length}`;
      pts.push(polar ? { radius: pair[0], angle: pair[1] } : pair);
      ctx.map.set(p, { key: null, value: [at(0), at(m.text.length)] });
      const chars = (a, b) => run.chars.slice(m.index + a, m.index + b).concat(at(b));
      ctx.map.set(`${p}/${keys[0]}`, { key: null, value: [at(0), at(comma)], ...(typeof pair[0] === "string" ? { chars: chars(0, comma) } : {}) });
      ctx.map.set(`${p}/${keys[1]}`, { key: null, value: [at(comma + 1), at(m.text.length)], ...(typeof pair[1] === "string" ? { chars: chars(comma + 1, m.text.length) } : {}) });
    }
  }
}

// A shape's `<point>`, `<points>` and `<repeat>` children, in order, are its `points`.
function readPoints(ctx, els, node, ptr) {
  const pts = [], at = `${ptr}/points`;
  put(ctx, node, "points", pts, at, els[0].nameSpan, [els[0].start, els[els.length - 1].end]);
  for (const el of els) {
    const p = `${at}/${pts.length}`;
    if (el.tag === "points") { readPointRun(ctx, el, pts, at); continue; }
    ctx.map.set(p, { key: null, value: [el.start, el.end] });
    pts.push(el.tag === "point" ? readPoint(ctx, el, {}, p) : readPointRepeat(ctx, el, p));
  }
}

function readNode(ctx, el, ptr, keySpan) {
  if (RESERVED.has(el.tag) || !TYPE.test(el.tag)) {
    throw new XmlError(`<${el.tag}> is not a node element`, ctx.xml, el.nameSpan[0]);
  }
  const node = {};
  put(ctx, node, "type", el.tag, `${ptr}/type`, el.nameSpan, el.nameSpan, range(...el.nameSpan));
  const shape = SHAPES.has(el.tag);
  const packed = shape && el.attrs.find((a) => a.name === "points");
  if (packed) throw new XmlError("a shape's points are <point>, <points> and <repeat> elements, not an attribute", ctx.xml, packed.nameSpan[0]);
  const css = el.attrs.find((a) => a.name === "style" && cssForm(a.value));
  readAttrs(ctx, el, node, ptr, { class: "class" }, "", css);
  const body = text(ctx, el, TEXT_CONTENT.has(el.tag));
  if (body) put(ctx, node, "text", body.value, `${ptr}/text`, el.inner, [body.start, body.chars[body.chars.length - 1]], body.chars);
  const pointEls = shape ? el.kids.filter((k) => POINT_TAGS.has(k.tag)) : [];
  if (pointEls.length) readPoints(ctx, pointEls, node, ptr);
  const kids = el.kids.filter((k) => !pointEls.includes(k));
  if (kids.length) {
    put(ctx, node, "children", [], `${ptr}/children`, el.inner, el.inner);
    kids.forEach((k, n) => node.children.push(readNode(ctx, k, `${ptr}/children/${n}`, null)));
  }
  ctx.map.set(ptr, { key: keySpan, value: [el.start, el.end] });
  return node;
}

function readClasses(ctx, el, doc, base = "") {
  const classes = {};
  put(ctx, doc, "classes", classes, `${base}/classes`, el.nameSpan, [el.start, el.end]);
  if (el.attrs.length) throw new XmlError("<classes> takes no attributes", ctx.xml, el.attrs[0].nameSpan[0]);
  text(ctx, el, false);
  for (const s of el.kids) {
    const nameAttr = s.attrs.find((a) => a.name === "name");
    if (s.tag !== "class" || !nameAttr) throw new XmlError("<classes> holds <class name=\"…\"> elements", ctx.xml, s.start);
    text(ctx, s, false);
    const body = {};
    const ptr = `${base}/classes/${esc(nameAttr.value)}`;
    put(ctx, classes, nameAttr.value, body, ptr, nameAttr.span, [s.start, s.end]);
    readAttrs(ctx, s, body, ptr, {}, "name");
    if (s.kids.length) throw new XmlError("<class> holds no elements", ctx.xml, s.kids[0].start);
  }
}

/* `<components>`: one `<component name="…">` each, its attributes its keys (`params.*`), an optional `<classes>` its own styles, then its one element its root. @req UI-58 @req UI-69 */
function readComponents(ctx, el, doc) {
  const comps = {};
  put(ctx, doc, "components", comps, "/components", el.nameSpan, [el.start, el.end]);
  if (el.attrs.length) throw new XmlError("<components> takes no attributes", ctx.xml, el.attrs[0].nameSpan[0]);
  text(ctx, el, false);
  for (const c of el.kids) {
    const nameAttr = c.attrs.find((a) => a.name === "name");
    if (c.tag !== "component" || !nameAttr) throw new XmlError("<components> holds <component name=\"…\"> elements", ctx.xml, c.start);
    const [own, ...kids] = c.kids[0]?.tag === "classes" ? c.kids : [null, ...c.kids];
    if (kids.length !== 1) throw new XmlError("a <component> holds an optional <classes>, then one root element", ctx.xml, (kids[1] ?? c).start);
    text(ctx, c, false);
    const def = {};
    const ptr = `/components/${esc(nameAttr.value)}`;
    put(ctx, comps, nameAttr.value, def, ptr, nameAttr.span, [c.start, c.end]);
    readAttrs(ctx, c, def, ptr, {}, "name");
    if (own) readClasses(ctx, own, def, ptr);
    put(ctx, def, "root", readNode(ctx, kids[0], `${ptr}/root`, kids[0].nameSpan), `${ptr}/root`, kids[0].nameSpan);
  }
}

function readLayer(ctx, el, doc) {
  if (!ctx.layers) put(ctx, doc, "layers", ctx.layers = [], "/layers", el.nameSpan, [el.start, el.end]);
  ctx.map.get("/layers").value[1] = el.end;
  const ptr = `/layers/${doc.layers.length}`;
  const layer = {};
  doc.layers.push(layer);
  ctx.map.set(ptr, { key: null, value: [el.start, el.end] });
  readAttrs(ctx, el, layer, ptr);
  text(ctx, el, false);
  if (el.kids.length > 1) throw new XmlError("a <layer> holds one root element", ctx.xml, el.kids[1].start);
  if (el.kids.length) put(ctx, layer, "root", readNode(ctx, el.kids[0], `${ptr}/root`, el.kids[0].nameSpan), `${ptr}/root`, el.kids[0].nameSpan);
}

export function xmlToJson(xml) {
  const { root, errors } = parseXml(xml);
  if (errors.length) throw errors[0];
  if (!root) throw new XmlError("expected the <lumilang> element", xml, 0);
  const ctx = { xml, map: new Map(), dotted: new WeakSet() };
  if (root.tag !== "lumilang") throw new XmlError("the document element is <lumilang>", xml, root.nameSpan[0]);
  const doc = {};
  ctx.map.set("", { key: null, value: [root.start, root.end] });
  readAttrs(ctx, root, doc, "", { version: "lumilang" });
  text(ctx, root, false);
  for (const el of root.kids) {
    if (el.tag === "classes") readClasses(ctx, el, doc);
    else if (el.tag === "components") readComponents(ctx, el, doc);
    else if (el.tag === "layer") readLayer(ctx, el, doc);
    else put(ctx, doc, "root", readNode(ctx, el, "/root", el.nameSpan), "/root", el.nameSpan);
  }
  const printed = printJson(doc);
  return { json: doc, map: ctx.map, text: printed.text, jsonMap: printed.map };
}

/* -------------------------------------------------------- JSON -> XML --- */

const numPair = (v) => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number");
const quote = (s) => `'${s.replaceAll("'", "''")}'`;
const bare = (s) => s !== "" && ![...s].some((ch) => STOP.includes(ch));

/* A string that is one `{…}` group and no object reads back as itself unquoted. */
const braceString = (s) => s[0] === "{" && !isObject(s) && groupEnd(s, 0) === s.length && s.endsWith("}");

function item(v) {
  if (typeof v === "string") return braceString(v) || (bare(v) && literal(v) === v && !numPair(v.split(",").map(literal))) ? v : quote(v);
  if (Array.isArray(v)) return numPair(v) ? v.join(",") : `[${v.map(item).join(" ")}]`;
  if (!isObj(v)) return JSON.stringify(v);
  const pairs = Object.keys(v).map((k) => `${bare(k) ? k : quote(k)}=${item(v[k])}`).join(" ");
  return `{${pairs}}`;
}

function topValue(v) {
  if (typeof v === "string") return v[0] === "{" ? (isObject(v) ? quote(v) : v) : !"['".includes(v[0] || " ") && literal(v) === v ? v : quote(v);
  return Array.isArray(v) ? `[${v.map(item).join(" ")}]` : item(v);
}

/** A value in the attribute value syntax, as jsonToXml writes one. */
export const valueText = (v) => topValue(v);
const classValue = (v) => (Array.isArray(v) && v.length > 1 ? v.map(item).join(" ") : item(v));
export const escAttr = (s) => s.replace(new RegExp("[&<\"\\n\\r\\t]", "g"), (c) => ({ "&": "&amp;", "<": "&lt;", '"': "&quot;", "\n": "&#10;", "\r": "&#13;", "\t": "&#9;" })[c]);
export const escText = (s) => s.replace(new RegExp("[&<>\\r]", "g"), (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\r": "&#13;" })[c]);
// An object with a `$` or an `expr` (a key a control writes, a range or an ease), and a component's `{param=…}`, keep the value syntax; any other object is dotted.
const flat = (v) => isObj(v) && Object.keys(v).length > 0 && !("$" in v) && !("expr" in v)
  && !(Object.keys(v).length === 1 && "param" in v) && Object.keys(v).every((k) => NAME.test(k));

const styleValue = (v) => (typeof v === "string" ? item(v) : topValue(v));
/** A node's `style` object as its XML attribute's declarations. */
export const styleText = (v, prefix = "") => Object.entries(v)
  .map(([k, x]) => (flat(x) ? styleText(x, `${prefix}${k}.`) : `${prefix}${k}: ${styleValue(x)}`)).join("; ");

function attrs(obj, out, rename = {}, prefix = "") {
  for (const [k, v] of Object.entries(obj)) {
    const renamed = prefix ? undefined : own(rename, k);
    if (renamed === "class") out.push(`class="${escAttr(classValue(v))}"`);
    else if (!prefix && k === "style" && rename.class) {
      const css = isObj(v) && Object.keys(v).every((x) => NAME.test(x));
      out.push(`style="${escAttr(css ? styleText(v) : typeof v === "string" ? quote(v) : topValue(v))}"`);
    }
    else if (renamed) out.push(`${renamed}="${escAttr(topValue(v))}"`);
    else if (flat(v)) attrs(v, out, {}, `${prefix}${k}.`);
    else out.push(`${prefix}${k}="${escAttr(topValue(v))}"`);
  }
  return out;
}

const simpleKeys = (o, banned) => isObj(o) && Object.keys(o).every((k) => NAME.test(k) && k !== banned);
const isNode = (v) => simpleKeys(v) && typeof v.type === "string" && TYPE.test(v.type) && !RESERVED.has(v.type);
const nodeList = (v) => Array.isArray(v) && v.length > 0 && v.every(isNode);
const classesOk = (v) => isObj(v) && Object.values(v).every((b) => simpleKeys(b, "name"));
const layersOk = (v) => Array.isArray(v) && v.length > 0 && v.every((l) => simpleKeys(l));
const componentsOk = (v) => isObj(v) && Object.values(v).every((c) => simpleKeys(c, "name") && isNode(c.root)
  && Object.keys(c).every((k) => k === "root" || (k === "classes" && classesOk(c.classes)) || (k === "params" && isObj(c.params) && Object.keys(c.params).length)));

function element(tag, list, kids, depth, body) {
  const pad = "  ".repeat(depth);
  const open = `${pad}<${tag}${list.map((a) => ` ${a}`).join("")}`;
  if (body !== undefined) return `${open}>${escText(body)}</${tag}>`;
  if (!kids.length) return `${open}/>`;
  return `${open}>\n${kids.join("\n")}\n${pad}</${tag}>`;
}

const COORDS = ["x", "y", "radius", "angle"];
/* An `[x, y]` a <points> run spells: each a number, or one `{…}` value string a run's whitespace and comma cannot split. */
const coordPair = (p) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" || (typeof x === "string" && braceString(x)));
const polarPair = (p) => isObj(p) && Object.keys(p).length === 2 && ["radius", "angle"].every((k) => typeof p[k] === "number");
const pointObj = (p) => simpleKeys(p) && !("repeat" in p);
const repeatItem = (p) => isObj(p) && Object.keys(p).length === 1 && simpleKeys(p.repeat);

function repeatXml(body, depth) {
  const coords = Object.fromEntries(Object.entries(body).filter(([k]) => COORDS.includes(k)));
  const rest = Object.fromEntries(Object.entries(body).filter(([k]) => !COORDS.includes(k)));
  const kid = Object.keys(coords).length ? [element("point", attrs(coords, []), [], depth + 1)] : [];
  return element("repeat", attrs(rest, []), kid, depth);
}

/* A shape's `points` as elements: a run of `[x, y]` pairs (numbers or `{…}` value strings) and of number `{radius, angle}`
 * pairs is one <points>, any other point one <point>, a generated run a <repeat>. */
function pointsXml(pts, depth) {
  const out = [];
  let run = null;
  const flush = () => {
    if (run) out.push(element("points", run.polar ? ['kind="polar"'] : [], [], depth, run.pairs.join(" ")));
    run = null;
  };
  pts.forEach((p, k) => {
    const polar = polarPair(p);
    if (coordPair(p) || polar) {
      if (run && run.polar !== polar) flush();
      run ??= { polar, pairs: [] };
      run.pairs.push(polar ? `${p.radius},${p.angle}` : p.join(","));
      return;
    }
    flush();
    // A pair a run cannot spell (a coordinate no number and no one value string) reads back as `{x, y}`, the same position.
    if (Array.isArray(p) && p.length === 2) out.push(element("point", attrs({ x: p[0], y: p[1] }, []), [], depth));
    else if (pointObj(p)) out.push(element("point", attrs(p, []), [], depth));
    else if (repeatItem(p)) out.push(repeatXml(p.repeat, depth));
    else throw new TypeError(`points[${k}] has no XML form: a point is [x, y] (numbers or {…} value strings), {x, y}, {radius, angle} or {"repeat": {…}}`);
  });
  flush();
  return out;
}

function nodeXml(n, depth) {
  const shapePoints = SHAPES.has(n.type) && "points" in n;
  if (shapePoints && (!Array.isArray(n.points) || !n.points.length)) throw new TypeError("a shape's points have an XML form only as a non-empty list");
  const pts = shapePoints ? pointsXml(n.points, depth + 1) : [];
  const kids = [...pts, ...(nodeList(n.children) ? n.children.map((c) => nodeXml(c, depth + 1)) : [])];
  const inline = TEXT_CONTENT.has(n.type) && !kids.length && typeof n.text === "string" && n.text !== "" && n.text.trim() === n.text;
  const own = Object.fromEntries(Object.entries(n).filter(([k]) => k !== "type" && !(k === "points" && shapePoints)
    && !(k === "children" && kids.length > pts.length) && !(k === "text" && inline)));
  return element(n.type, attrs(own, [], { class: "class" }), kids, depth, inline ? n.text : undefined);
}

function layerXml(l) {
  const { root, ...rest } = l;
  const own = isNode(root) ? rest : l;
  return element("layer", attrs(own, []), isNode(root) ? [nodeXml(root, 2)] : [], 1);
}

function componentXml(name, def) {
  const { root, classes, ...rest } = def;
  const own = classes ? [element("classes", [], Object.entries(classes).map(([n, b]) => classElement(n, b, 4)), 3)] : [];
  return element("component", [`name="${escAttr(name)}"`, ...attrs(rest, [])], [...own, nodeXml(root, 3)], 2);
}

/** One class of `<classes>`, as jsonToXml writes it at `depth`. */
export const classElement = (name, body, depth = 2) => element("class", [`name="${escAttr(name)}"`, ...attrs(body, [])], [], depth);

export function jsonToXml(doc) {
  if (!isObj(doc)) throw new TypeError("a LumiLang document is a JSON object");
  const own = {}, kids = [];
  for (const [k, v] of Object.entries(doc)) {
    if (k === "version" || !NAME.test(k)) throw new TypeError(`the top-level key ${JSON.stringify(k)} has no XML form`);
    if (k === "classes" && classesOk(v)) {
      kids.push(element("classes", [], Object.entries(v).map(([name, b]) => classElement(name, b)), 1));
    } else if (k === "components" && componentsOk(v)) {
      kids.push(element("components", [], Object.entries(v).map(([name, def]) => componentXml(name, def)), 1));
    } else if (k === "root" && isNode(v)) kids.push(nodeXml(v, 1));
    else if (k === "layers" && layersOk(v)) kids.push(...v.map(layerXml));
    else own[k] = v;
  }
  return `${element("lumilang", attrs(own, [], { lumilang: "version" }), kids, 0)}\n`;
}

/* ------------------------------------------- a message in XML words --- */

const JSON_WORD = new RegExp("^(-?[0-9]+(\\.[0-9]+)?|true|false|null)");
const ELIDED_END = new RegExp(",\\s*(\\.\\.\\.|…)\\s*([}\\]])$");
const JSON_MEMBER = new RegExp('^"([A-Za-z_$][A-Za-z0-9_.$-]*)":\\s*');
const LAST_BRACE = new RegExp("}$");
const BARE_AND = new RegExp("(^|\\s)&&(?=\\s|$)", "g");

/* Where the JSON value that starts at `i` ends (a string, a number, a word, a list or an object); -1 when none starts there. */
function jsonValueEnd(s, i) {
  if (s[i] === '"') {
    for (let k = i + 1; k < s.length; k++) if (s[k] === "\\") k++; else if (s[k] === '"') return k + 1;
    return -1;
  }
  if (s[i] === "[" || s[i] === "{") {
    let depth = 0;
    for (let k = i; k < s.length; k++) {
      if (s[k] === '"') { k = jsonValueEnd(s, k) - 1; if (k < 0) return -1; continue; }
      if (s[k] === "[" || s[k] === "{") depth++;
      else if ((s[k] === "]" || s[k] === "}") && --depth === 0) return k + 1;
    }
    return -1;
  }
  const m = JSON_WORD.exec(s.slice(i));
  return m ? i + m[0].length : -1;
}

/* A JSON value as written in a message, `...` allowed as a list's or an object's last entry; undefined when it does not parse. */
function messageValue(text) {
  const elided = ELIDED_END.test(text);
  try {
    return { value: JSON.parse(elided ? text.replace(ELIDED_END, "$2") : text), elided };
  } catch {
    return undefined;
  }
}

/** A checker message with its JSON spellings in XML's (SPEC.md, Values): `"emit": "lamp.off"` reads `emit="lamp.off"`,
 * `{"state": "pressed", ...}` reads `{state=pressed …}`, a class list a class run, and `&&` the `&amp;&amp;` an attribute
 * holds it as. Text that is no JSON is left as it is. */
export function xmlSpelling(message) {
  let out = "";
  for (let i = 0; i < message.length;) {
    const member = JSON_MEMBER.exec(message.slice(i));
    const start = member ? i + member[0].length : message[i] === "{" && message[i + 1] === '"' ? i : -1;
    const end = start < 0 ? -1 : jsonValueEnd(message, start);
    const read = end < 0 ? undefined : messageValue(message.slice(start, end));
    if (read === undefined) { out += message[i++]; continue; }
    const more = read.elided ? " …" : "";
    if (member) {
      const key = member[1];
      const text = key === "class" ? classValue(read.value) : topValue(read.value);
      out += `${key}="${escAttr(text)}${more}"`;
    } else out += item(read.value).replace(LAST_BRACE, `${more}}`);
    i = end;
  }
  return out.replace(BARE_AND, "$1&amp;&amp;").replace("`lumilangcheck --fix`", "`lumilang-lsp --check --fix FILE`");
}

/* ------------------------------------------------- JSON text and map --- */

export function printJson(v) {
  let out = "";
  const map = new Map();
  const str = (s) => {
    const chars = [];
    out += '"';
    for (const ch of s) {
      for (let u = 0; u < ch.length; u++) chars.push(out.length);
      out += JSON.stringify(ch).slice(1, -1);
    }
    chars.push(out.length);
    out += '"';
    return chars;
  };
  const val = (x, ptr, key, pad) => {
    const start = out.length;
    let chars;
    const entries = Array.isArray(x) ? x.map((y, n) => [n, y]) : isObj(x) ? Object.entries(x) : null;
    if (typeof x === "string") chars = str(x);
    else if (!entries) out += JSON.stringify(x);
    else if (!entries.length) out += Array.isArray(x) ? "[]" : "{}";
    else {
      out += Array.isArray(x) ? "[\n" : "{\n";
      entries.forEach(([k, y], n) => {
        out += `${pad}  `;
        let keySpan = null;
        if (!Array.isArray(x)) {
          const ks = out.length;
          str(k);
          keySpan = [ks, out.length];
          out += ": ";
        }
        val(y, `${ptr}/${esc(k)}`, keySpan, `${pad}  `);
        out += n < entries.length - 1 ? ",\n" : "\n";
      });
      out += `${pad}${Array.isArray(x) ? "]" : "}"}`;
    }
    map.set(ptr, { key, value: [start, out.length], ...(chars ? { chars } : {}) });
  };
  val(v, "", null, "");
  return { text: out, map };
}

/* ------------------------------------------------------- diagnostics --- */

// An end offset belongs to the span it closes, a start offset to the one it opens.
function nearest(from, off, atEnd) {
  let best = null;
  for (const [ptr, e] of from) {
    for (const which of ["key", "value"]) {
      const sp = e[which];
      if (!sp || off < sp[0] || off > sp[1]) continue;
      if (sp[1] > sp[0] && off === (atEnd ? sp[0] : sp[1])) continue;
      if (!best || sp[1] - sp[0] < best.sp[1] - best.sp[0]) best = { ptr, which, sp, e };
    }
  }
  return best;
}

// A JSON key span includes its quotes, an XML one does not: `quotes` is [from, to].
function project(from, to, off, atEnd, quotes) {
  const best = nearest(from, off, atEnd);
  if (!best) return 0;
  const { ptr, which, sp, e } = best;
  const x = to.get(ptr);
  const xs = which === "key" ? x.key ?? x.value : x.value;
  if (off <= sp[0]) return xs[0];
  if (off >= sp[1]) return xs[1];
  if (which === "value" && e.chars && x.chars) {
    let n = 0;
    while (n + 1 < e.chars.length && e.chars[n + 1] <= off) n++;
    return x.chars[Math.min(n, x.chars.length - 1)];
  }
  return which === "key" ? Math.min(xs[0] + quotes[1] + off - sp[0] - quotes[0], xs[1]) : xs[atEnd ? 1 : 0];
}

export const toXmlOffset = (conv, off, atEnd = false) => project(conv.jsonMap, conv.map, off, atEnd, [1, 0]);
export const toJsonOffset = (conv, off, atEnd = false) => project(conv.map, conv.jsonMap, off, atEnd, [0, 1]);

export function mapDiagnostics(conv, diagnostics) {
  return diagnostics.map((d) => {
    const start = toXmlOffset(conv, d.range.start);
    return { ...d, range: { start, end: Math.max(start, toXmlOffset(conv, d.range.end, true)) } };
  });
}
