/* Parameter schemas for the generators: JSON-schema-like, every number bounded, a value out of range refused. Pure. */

/**
 * @typedef {object} ParamSpec
 * @property {"integer"|"number"|"boolean"|"enum"|"string"} type
 * @property {string} description one line
 * @property {*} default what reproduces the committed example
 * @property {number} [min] required for integer and number
 * @property {number} [max] required for integer and number
 * @property {string} [unit]
 * @property {string[]} [enum] the values of an enum
 * @property {number} [maxLength] required for string
 */

/** A refused parameter, never a clamped one: `code` is stable, `message` names the value and the limit. */
export class ParamError extends Error {
  /** @param {"param_invalid"|"param_unknown"|"ctx_invalid"} code @param {string} message @param {string} [param] */
  constructor(code, message, param) {
    super(`${code}: ${message}`);
    this.name = "ParamError";
    this.code = code;
    this.param = param;
  }
}

/**
 * Checks a schema itself: a numeric parameter without both bounds is a bug in the generator, found by the tests.
 * @param {Record<string, ParamSpec>} schema
 * @returns {string[]} problems, empty when sound
 */
export function schemaProblems(schema) {
  const out = [];
  for (const [name, s] of Object.entries(schema)) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(name)) out.push(`${name}: name must match ^[a-z][a-z0-9_]{0,31}$`);
    if (!["integer", "number", "boolean", "enum", "string"].includes(s.type)) out.push(`${name}: unknown type ${s.type}`);
    if ((s.type === "integer" || s.type === "number") && !(Number.isFinite(s.min) && Number.isFinite(s.max) && s.min <= s.max)) out.push(`${name}: a number needs min and max`);
    if (s.type === "string" && !(Number.isInteger(s.maxLength) && s.maxLength > 0)) out.push(`${name}: a string needs maxLength`);
    if (s.type === "enum" && !(Array.isArray(s.enum) && s.enum.length)) out.push(`${name}: an enum needs values`);
    if (typeof s.description !== "string" || !s.description || /\n/.test(s.description)) out.push(`${name}: description must be one line`);
    if (!("default" in s)) out.push(`${name}: no default`);
    else {
      try {
        checkOne(name, s, s.default);
      } catch (e) {
        out.push(`${name}: its default is refused: ${e.message}`);
      }
    }
  }
  return out;
}

/** @param {string} name @param {ParamSpec} s @param {*} v */
function checkOne(name, s, v) {
  const show = (x) => (typeof x === "string" ? JSON.stringify(x.length > 40 ? `${x.slice(0, 40)}...` : x) : String(x));
  const bad = (why) => new ParamError("param_invalid", `'${name}' is ${show(v)}; ${why}`, name);
  switch (s.type) {
    case "boolean":
      if (typeof v !== "boolean") throw bad("a boolean is true or false.");
      return;
    case "enum":
      if (!s.enum.includes(v)) throw bad(`the values are ${s.enum.join(", ")}.`);
      return;
    case "string":
      if (typeof v !== "string") throw bad("a string is expected.");
      if (v.length > s.maxLength) throw bad(`the limit is ${s.maxLength} characters.`);
      return;
    default: {
      if (typeof v !== "number" || !Number.isFinite(v)) throw bad("a finite number is expected.");
      if (s.type === "integer" && !Number.isInteger(v)) throw bad("a whole number is expected.");
      const u = s.unit ? ` ${s.unit}` : "";
      if (v < s.min || v > s.max) throw bad(`the range is ${s.min}..${s.max}${u}. Use a value in range; nothing is clamped.`);
    }
  }
}

/**
 * Fills defaults and refuses everything out of range, of the wrong type or unknown. Never clamps.
 * @param {string} id generator id, for the message
 * @param {Record<string, ParamSpec>} schema
 * @param {Record<string, any>|undefined} given
 * @returns {Record<string, any>} every parameter, resolved
 * @throws {ParamError}
 */
export function resolveParams(id, schema, given) {
  const g = given === undefined ? {} : given;
  if (g === null || typeof g !== "object" || Array.isArray(g)) throw new ParamError("param_invalid", "params must be an object.");
  for (const k of Object.keys(g)) {
    if (!(k in schema)) throw new ParamError("param_unknown", `generator '${id}' has no parameter '${k}'. Parameters: ${Object.keys(schema).join(", ") || "none"}.`, k);
  }
  /** @type {Record<string, any>} */
  const out = {};
  for (const [name, s] of Object.entries(schema)) {
    const v = name in g ? g[name] : s.default;
    checkOne(name, s, v);
    out[name] = v;
  }
  return out;
}

/** The context every `run` takes besides its parameters. Nothing here is read from a clock or an environment.
 * @typedef {object} Ctx
 * @property {number} seed uint32, for generators that want noise (`rng(seed)`); the ported ones draw none
 * @property {number} [hour] 0..23, reserved for the sky generators
 * @property {string} [date] ISO date, reserved
 * @property {string} [weather] reserved
 */

/** @param {Ctx|undefined} ctx @returns {Ctx} @throws {ParamError} */
export function resolveCtx(ctx) {
  const c = ctx === undefined ? { seed: 0 } : ctx;
  if (typeof c !== "object" || c === null || !Number.isInteger(c.seed) || c.seed < 0 || c.seed > 4294967295) {
    throw new ParamError("ctx_invalid", `ctx.seed is ${JSON.stringify(c?.seed)}; a whole number 0..4294967295 is required.`, "seed");
  }
  return c;
}
