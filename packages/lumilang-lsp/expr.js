/* An expr's names and first error at the typed characters; a points expr is desugared and mapped back. @req WEB-12 */
import { scanExpr } from "../../lumilang/lumiexpr.js";
import { pointsExprDesugarMap } from "../../lumilang/lumilangcheck.js";

export function readExpr(src, points) {
  if (!points) return scanExpr(src);
  const m = pointsExprDesugarMap(src);
  const r = scanExpr(m.text);
  const back = (x) => ({ ...x, at: m.from[x.at], end: x.end > x.at ? m.to[x.end - 1] : m.from[x.at] });
  return { ...r, refs: r.refs.map(back), error: r.error && back(r.error) };
}

const OPERATOR = /^[&|^!=~<>*]+$/;

export function plainExpr(src, error) {
  const tok = src.slice(error.at, error.end);
  if (error.message.startsWith("trailing input")) {
    return OPERATOR.test(tok) ? `unknown operator '${tok}'` : `unexpected '${tok}' after a complete expression`;
  }
  if (error.message.startsWith("unexpected character")) return `unexpected character '${tok}'`;
  return error.message.replace(/ at position \d+/, "");
}
