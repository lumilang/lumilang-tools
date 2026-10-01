/* Notes: the `_comment` (one line: what this node or function is) and optional `_role` every generated node carries.
 * A `_`-prefixed member is a LumiLang note: the panel's parser, lumilangcheck and the host's sender all drop it (FMT-6),
 * so a note costs the device nothing and the committed example is the document with its notes dropped. */

export const MAX_NOTE = 200;
/** `_role` values: what a node is for. */
export const ROLES = ["target", "reading", "link", "scenery", "label", "layout", "control", "gauge"];

/**
 * Stamps a note on `node` (first key, so it reads before the node's own members) and returns it.
 * @template {Record<string, any>} T
 * @param {T} node
 * @param {string} comment one line, at most 200 characters
 * @param {string} [role] one of ROLES
 * @returns {T}
 */
export function note(node, comment, role) {
  const fixed = problem("_comment", comment);
  if (fixed) throw new NoteError(fixed);
  if (role !== undefined && !ROLES.includes(role)) throw new NoteError(`note_invalid: '_role' is '${role}'; the roles are ${ROLES.join(", ")}.`);
  const rest = { ...node };
  for (const k of Object.keys(node)) delete node[k];
  node._comment = comment;
  if (role !== undefined) node._role = role;
  Object.assign(node, rest);
  return node;
}

export class NoteError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = "NoteError";
    this.code = "note_invalid";
  }
}

/** @param {string} key @param {unknown} v @returns {string|null} Why `v` is not an acceptable note, else null. */
function problem(key, v) {
  if (typeof v !== "string") return `note_invalid: '${key}' is ${typeof v}; a note is a string.`;
  if (v === "" || v.trim() !== v) return `note_invalid: '${key}' is empty or has edge whitespace; write one line.`;
  if (/[\r\n]/.test(v)) return `note_invalid: '${key}' has a line break; a note is one line.`;
  if (v.length > MAX_NOTE) return `note_invalid: '${key}' is ${v.length} characters; the limit is ${MAX_NOTE}. Shorten it.`;
  return null;
}

/**
 * Every refusal for the notes in `doc`: a bad `_comment` or `_role`, and a container with no `_comment`.
 * A container is a node with `children` (box, row, col, shapes, repeat ...); a leaf may stay silent.
 * @param {any} doc
 * @returns {string[]} empty when the notes are in order
 */
export function checkNotes(doc) {
  /** @type {string[]} */
  const out = [];
  const walk = (v, path) => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}/${i}`));
    if (v === null || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (k === "_comment") {
        const why = problem(k, x);
        if (why) out.push(`${path}: ${why}`);
      } else if (k === "_role") {
        if (!ROLES.includes(/** @type {string} */ (x))) out.push(`${path}: note_invalid: '_role' is '${x}'; the roles are ${ROLES.join(", ")}.`);
      } else if (k.startsWith("_")) out.push(`${path}: note_invalid: unknown note '${k}'; use _comment or _role.`);
      else walk(x, `${path}/${k}`);
    }
    if (typeof v.type === "string" && Array.isArray(v.children) && v.children.length && !("_comment" in v)) out.push(`${path}: note_missing: a ${v.type} with children has no _comment.`);
  };
  walk(doc, "");
  return out;
}

/**
 * The nodes of a document: objects with a string `type`.
 * @param {any} doc
 * @returns {number}
 */
export function countNodes(doc) {
  let n = 0;
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      if (typeof v.type === "string") n++;
      for (const [k, x] of Object.entries(v)) if (!k.startsWith("_")) walk(x);
    }
  };
  walk(doc);
  return n;
}
