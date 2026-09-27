/* Components in the editor: an instance's parameters completed and hovered, and
 * go-to-definition from an instance, one of its parameters or a `{"param": …}` to
 * where the component declares it. On JSON paths; xml.js maps XML onto them. @req UI-58 */
import { CompletionItemKind, MarkupKind } from "vscode-languageserver";
import { NODE_TYPES } from "../../lumilang/lumilangcheck.js";
import { PLACEMENT, componentOf } from "../../lumilang/lumilangexpand.js";
import { prop, val } from "./tree.js";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const valueAt = (data, path) => path.reduce((v, s) => (v === null || v === undefined ? v : v[s]), data);
const paramsOf = (def) => (isObj(def?.params) ? def.params : {});
const shown = (d) => (d === null ? "required" : `default \`${JSON.stringify(d)}\``);

/** `[name, def, node]` when the object at `path` is an instance node, else null. */
export function instanceAt(data, path) {
  const node = valueAt(data, path);
  const def = componentOf(data, node, NODE_TYPES);
  return def ? [node.type, def, node] : null;
}

/** The component whose body `path` is inside, or null. */
export const bodyOf = (path) => (path[0] === "components" && typeof path[1] === "string" && path[2] === "root" ? path[1] : null);

/** The names a document's components take, for a node's `type`. */
export const componentNames = (data) => Object.keys(isObj(data?.components) ? data.components : {});

/** A component, as hover shows it: its parameters and what an instance takes. */
export function componentDoc(name, def) {
  const rows = Object.entries(paramsOf(def)).map(([p, d]) => `- \`${p}\`: ${shown(d)}`);
  return [`**${name}** · component`, rows.length ? rows.join("\n") : "no parameters",
    "`id` scopes every state key, verb and id inside; `width`, `height`, `min_*`, `max_*`, `grow`, `span`, `at`, `hidden` and `when` place it."].join("\n\n");
}

/** Completion items for a key of an instance node: its undeclared-yet parameters, `id` and the placement keys. */
export function instanceKeys(def, present, item) {
  const params = Object.entries(paramsOf(def)).filter(([p]) => !present.includes(p))
    .map(([p, d]) => item(p, CompletionItemKind.Property, { detail: shown(d).replaceAll("`", "") }));
  const own = ["id", ...PLACEMENT].filter((k) => !present.includes(k)).map((k) => item(k, CompletionItemKind.Field));
  return [...params, ...own];
}

/** Completion items for a `{"param": …}` inside component `name`'s body. */
export const paramNames = (data, name, item) => Object.entries(paramsOf(data.components?.[name]))
  .map(([p, d]) => item(JSON.stringify(p), CompletionItemKind.Variable, { detail: shown(d).replaceAll("`", "") }));

/** Hover markdown for a spot on the JSON path `path` (the key or value under the cursor). */
export function componentHover(data, path, atKey) {
  const key = path[path.length - 1];
  const inst = instanceAt(data, path.slice(0, -1));
  if (inst && key === "type" && !atKey) return componentDoc(inst[0], inst[1]);
  if (inst && atKey && key in paramsOf(inst[1])) return `**${key}** · parameter of \`${inst[0]}\`, ${shown(paramsOf(inst[1])[key])}`;
  const body = bodyOf(path);
  if (body && key === "param" && !atKey) {
    const name = valueAt(data, path);
    return `**${name}** · parameter of \`${body}\`, ${name in paramsOf(data.components[body]) ? shown(paramsOf(data.components[body])[name]) : "not declared"}`;
  }
  return null;
}

/** The tree node a definition lies at, for the spot at `path`: a component's name, or one of its params. */
export function definitionNode(tree, data, path, atKey) {
  const key = path[path.length - 1];
  const comps = val(tree, "components");
  const inst = instanceAt(data, path.slice(0, -1));
  if (inst && key === "type") return prop(comps, inst[0])?.children[0];   // XML's tag name maps onto the key
  if (inst && atKey) return prop(val(val(comps, inst[0]), "params"), key)?.children[0];
  const body = bodyOf(path);
  if (body && key === "param" && !atKey) return prop(val(val(comps, body), "params"), valueAt(data, path))?.children[0];
  return undefined;
}
