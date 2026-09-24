/* Does an `{"expr": "..."}` string compile? A direct, line-for-line port of
 * `lumilangcheck.py`'s `_ExprParser`/`expr_node_count()`, which is itself
 * documented there as "a counting-only mirror of lumilang_expr.inc's
 * recursive-descent compiler" - same grammar, same precedence chain, same
 * adjacency rule for a unit suffix. This is a THIRD implementation of that
 * grammar (C compiler, Python mirror, this one), which is a real, deliberate
 * cost - not one this file should also be the first to get wrong. Every
 * departure from lumilangcheck.py's own parser is a bug in this port, not a
 * design choice; keep them in lockstep by hand, the same way theme.js keeps
 * pace with theme.py/theme.c.
 *
 * This does not evaluate anything. It only asks "would lumiexpr_compile()
 * accept this", the same question lumilangcheck.py's own checker answers
 * before a document ever reaches a device.
 *
 * Lives in lumilang/, not docs/: lumilangcheck.js (this directory) and
 * docs/src/lib/schema.js both need it, and lumilang/ is the format's own
 * home - the upstream side of that relationship, not the docs site's.
 *
 * @req WEB-8
 */

// Mirrors panel/main/lumilang_expr.h's LUMIEXPR_MAX_INSTR/LUMIEXPR_MAX_NAMES, restated
// here for the same reason lumilangcheck.py's EXPR_MAX_NODES/EXPR_MAX_NAMES
// restate them - this file cannot read that header. test_lumilangcheck_expr.py's
// test_caps_match_c_and_js() holds all three equal.
export const EXPR_MAX_NODES = 64;
export const EXPR_MAX_NAMES = 8;
export const EXPR_NAME_LEN = 16;

// lumilang_expr.inc's LUMIEXPR_FUNCS table, arity included.
const EXPR_FUNCS = {
  cos: 1, sin: 1, min: 2, max: 2, clamp: 3,
  floor: 1, ceil: 1, round: 1, abs: 1, pow: 2, rand: 1,
};

export class ExprError extends Error {}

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
  }

  skipWs() { while (this.i < this.n && " \t\r\n".includes(this.s[this.i])) this.i++; }
  peek() { this.skipWs(); return this.i < this.n ? this.s[this.i] : ""; }
  node() { this.count++; }

  number() {
    const start = this.i;
    while (this.i < this.n && isDigit(this.s[this.i])) this.i++;
    if (this.i < this.n && this.s[this.i] === ".") {
      this.i++;
      if (!(this.i < this.n && isDigit(this.s[this.i]))) throw new ExprError("a '.' with no digit after it");
      while (this.i < this.n && isDigit(this.s[this.i])) this.i++;
    }
    // Adjacency, not peek(): no whitespace skip between the digits and a unit
    // suffix, so "50 % 3" is mod and "50%" is one percent literal.
    if (this.s.slice(this.i, this.i + 2) === "mm") this.i += 2;
    else if (this.i < this.n && this.s[this.i] === "%") this.i += 1;
    else if (this.i < this.n && isAlpha(this.s[this.i])) {
      throw new ExprError(`unknown unit suffix at position ${start} - this schema only has "mm" and "%", no "px"`);
    }
    this.node();
  }

  ident() {
    const start = this.i;
    while (this.i < this.n && isAlnum(this.s[this.i])) this.i++;
    const name = this.s.slice(start, this.i);
    if (this.peek() === "(") {
      if (!(name in EXPR_FUNCS)) throw new ExprError(`unknown function '${name}'`);
      this.i++;
      let nargs = 0;
      if (this.peek() !== ")") {
        for (;;) {
          this.ternary();
          nargs++;
          if (this.peek() === ",") { this.i++; continue; }
          break;
        }
      }
      if (this.peek() !== ")") throw new ExprError(`unbalanced '(' in a call to '${name}'`);
      this.i++;
      if (nargs !== EXPR_FUNCS[name]) {
        throw new ExprError(`'${name}' takes ${EXPR_FUNCS[name]} argument(s), got ${nargs}`);
      }
      this.node();
      return;
    }
    // `i`/`total`/`tick` bind by rule, never a distinct named binding.
    if (!["i", "total", "tick"].includes(name)) {
      if (name.length > EXPR_NAME_LEN - 1) {
        throw new ExprError(`named binding '${name}' is longer than ${EXPR_NAME_LEN - 1} characters`);
      }
      this.names.add(name);
      if (this.names.size > EXPR_MAX_NAMES) {
        throw new ExprError(`expression references more than ${EXPR_MAX_NAMES} distinct named bindings`);
      }
    }
    this.node();
  }

  primary() {
    const c = this.peek();
    if (c === "(") {
      this.i++;
      this.ternary();
      if (this.peek() !== ")") throw new ExprError("unbalanced '('");
      this.i++;
      return;
    }
    if (isDigit(c)) return this.number();
    if (isAlpha(c)) return this.ident();
    throw new ExprError(c ? `unexpected character ${JSON.stringify(c)}` : "unexpected end of expression");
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
      if (this.peek() !== ":") throw new ExprError("ternary is missing its ':'");
      this.i++;
      this.ternary();
      this.node();
    }
  }

  parse() {
    if (this.peek() === "") throw new ExprError("expression is empty");
    this.ternary();
    if (this.peek() !== "") throw new ExprError("trailing input after a complete expression");
    return this.count;
  }
}

/** The compiled instruction count `lumiexpr_compile()` would produce, or throws
 * `ExprError` on anything it would refuse to compile. */
export function exprNodeCount(src) {
  return new ExprParser(src).parse();
}

/** `{message}` if `src` is not valid lumiexpr syntax or exceeds the node/name
 * budget, `null` if it is fine - the one call an editor's linter needs. */
export function checkExpr(src) {
  try {
    const n = exprNodeCount(src);
    if (n > EXPR_MAX_NODES) {
      return { message: `expression is ${n} nodes, over the ${EXPR_MAX_NODES}-node budget` };
    }
    return null;
  } catch (e) {
    if (e instanceof ExprError) return { message: e.message };
    throw e;
  }
}
