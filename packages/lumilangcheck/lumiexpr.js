/* Does an `{"expr": "..."}` string compile? A counting-only mirror of
 * lumilang_expr.inc's recursive-descent compiler: same grammar, precedence and
 * unit-suffix adjacency; it evaluates nothing. A departure from the C is a
 * bug here. The caps are lumilang_expr.h's, restated; test_lumiexpr.mjs holds both
 * to the C. @req WEB-8 */
export const EXPR_MAX_NODES = 64;
export const EXPR_MAX_NAMES = 8;
export const EXPR_NAME_LEN = 16;

// lumilang_expr.inc's LUMIEXPR_FUNCS table, arity included.
export const EXPR_FUNCS = {
  cos: 1, sin: 1, min: 2, max: 2, clamp: 3,
  floor: 1, ceil: 1, round: 1, abs: 1, pow: 2, rand: 1,
};

/** `at`..`end`: the offending characters of the source, for an editor's range. */
export class ExprError extends Error {
  constructor(message, at = 0, end = at + 1) {
    super(message);
    this.at = at;
    this.end = end;
  }
}

function isDigit(c) { return c >= "0" && c <= "9"; }
function isAlpha(c) { return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_"; }
function isAlnum(c) { return isDigit(c) || isAlpha(c); }

class ExprParser {
  constructor(src) {
    this.s = src;
    this.n = src.length;
    this.i = 0;
    this.count = 0;
    this.names = new Set();
    this.refs = [];
  }

  tokenEnd(at) {
    let j = at;
    while (j < this.n && isAlnum(this.s[j])) j++;
    if (j > at) return j;
    return j + (/^(&&|\|\||\*\*|<<|>>|=>|!=|==)/.test(this.s.slice(at, at + 2)) ? 2 : 1);
  }
  fail(message, at = this.i, end = this.tokenEnd(at)) { throw new ExprError(message, at, Math.min(end, Math.max(this.n, at))); }

  skipWs() { while (this.i < this.n && " \t\r\n".includes(this.s[this.i])) this.i++; }
  peek() { this.skipWs(); return this.i < this.n ? this.s[this.i] : ""; }
  node() { this.count++; }

  number() {
    const start = this.i;
    while (this.i < this.n && isDigit(this.s[this.i])) this.i++;
    if (this.i < this.n && this.s[this.i] === ".") {
      this.i++;
      if (!(this.i < this.n && isDigit(this.s[this.i]))) this.fail("a '.' with no digit after it", start, this.i);
      while (this.i < this.n && isDigit(this.s[this.i])) this.i++;
    }
    // Adjacency, not peek(): no whitespace skip between the digits and a unit
    // suffix, so "50 % 3" is mod and "50%" is one percent literal.
    if (this.s.slice(this.i, this.i + 2) === "mm") this.i += 2;
    else if (this.i < this.n && this.s[this.i] === "%") this.i += 1;
    else if (this.i < this.n && isAlpha(this.s[this.i])) {
      this.fail(`unknown unit suffix at position ${start} - this schema only has "mm" and "%", no "px"`);
    }
    this.node();
  }

  ident() {
    const start = this.i;
    while (this.i < this.n && isAlnum(this.s[this.i])) this.i++;
    const name = this.s.slice(start, this.i);
    const end = this.i;
    if (this.peek() === "(") {
      this.refs.push({ name, at: start, end, call: true });
      if (!(name in EXPR_FUNCS)) this.fail(`unknown function '${name}'`, start, end);
      const open = this.i++;
      let nargs = 0;
      if (this.peek() !== ")") {
        for (;;) {
          this.ternary();
          nargs++;
          if (this.peek() === ",") { this.i++; continue; }
          break;
        }
      }
      if (this.peek() !== ")") this.fail(`unbalanced '(' in a call to '${name}'`, open, open + 1);
      this.i++;
      if (nargs !== EXPR_FUNCS[name]) {
        this.fail(`'${name}' takes ${EXPR_FUNCS[name]} argument(s), got ${nargs}`, start, this.i);
      }
      this.node();
      return;
    }
    this.refs.push({ name, at: start, end, call: false });
    // `i`/`total`/`tick` bind by rule, never a distinct named binding.
    if (!["i", "total", "tick"].includes(name)) {
      if (name.length > EXPR_NAME_LEN - 1) {
        this.fail(`named binding '${name}' is longer than ${EXPR_NAME_LEN - 1} characters`, start, end);
      }
      this.names.add(name);
      if (this.names.size > EXPR_MAX_NAMES) {
        this.fail(`expression references more than ${EXPR_MAX_NAMES} distinct named bindings`, start, end);
      }
    }
    this.node();
  }

  primary() {
    const c = this.peek();
    if (c === "(") {
      const open = this.i++;
      this.ternary();
      if (this.peek() !== ")") this.fail("unbalanced '('", open, open + 1);
      this.i++;
      return;
    }
    if (isDigit(c)) return this.number();
    if (isAlpha(c)) return this.ident();
    if (c) this.fail(`unexpected character ${JSON.stringify(c)}`, this.i, this.i + 1);
    this.fail("unexpected end of expression", this.n, this.n);
  }

  unary() {
    const c = this.peek();
    if (c === "-") { this.i++; this.unary(); this.node(); return; }
    if (c === "+") { this.i++; this.unary(); return; }
    this.primary();
  }

  mul() {
    this.unary();
    while (["*", "/", "%"].includes(this.peek())) { this.i++; this.unary(); this.node(); }
  }

  add() {
    this.mul();
    while (["+", "-"].includes(this.peek())) { this.i++; this.mul(); this.node(); }
  }

  rel() {
    this.add();
    for (;;) {
      this.skipWs();
      const two = this.s.slice(this.i, this.i + 2);
      if (two === "<=" || two === ">=") this.i += 2;
      else if (["<", ">"].includes(this.peek())) this.i += 1;
      else break;
      this.add();
      this.node();
    }
  }

  eq() {
    this.rel();
    for (;;) {
      this.skipWs();
      const two = this.s.slice(this.i, this.i + 2);
      if (two === "==" || two === "!=") this.i += 2; else break;
      this.rel();
      this.node();
    }
  }

  ternary() {
    this.eq();
    if (this.peek() === "?") {
      this.i++;
      this.ternary();
      if (this.peek() !== ":") this.fail("ternary is missing its ':'");
      this.i++;
      this.ternary();
      this.node();
    }
  }

  parse() {
    if (this.peek() === "") this.fail("expression is empty", 0, this.n);
    this.ternary();
    if (this.peek() !== "") this.fail("trailing input after a complete expression");
    return this.count;
  }
}

/** The compiled instruction count `lumiexpr_compile()` would produce, or throws
 * `ExprError` on anything it would refuse to compile. */
export function exprNodeCount(src) {
  return new ExprParser(src).parse();
}

/** `{count, refs, error}`: names and calls `{name, at, end, call}` read up to the first error `{message, at, end}`. */
export function scanExpr(src) {
  const p = new ExprParser(src);
  try {
    const count = p.parse();
    const error = count > EXPR_MAX_NODES
      ? { message: `expression is ${count} nodes, over the ${EXPR_MAX_NODES}-node budget`, at: 0, end: src.length }
      : null;
    return { count, refs: p.refs, error };
  } catch (e) {
    if (!(e instanceof ExprError)) throw e;
    return { count: p.count, refs: p.refs, error: { message: e.message, at: e.at, end: e.end } };
  }
}
