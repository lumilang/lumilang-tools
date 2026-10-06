/* Theme tokens held to a firmware's theme contract (display-fleet #1440). `node packages/lumilangcheck/test_theme_contract.mjs` */
import assert from "node:assert/strict";
import { check, lumilangSchema, themeContract } from "./lumilangcheck.js";
import { contractProblems, names, schemaFor } from "./themecontract.js";
import { readFileSync } from "node:fs";

const names_ = JSON.parse(readFileSync(new URL("./names.json", import.meta.url), "utf8"));

assert.deepEqual(contractProblems(themeContract), []);
/* dn/lumilang/theme's keys, as a producer (display-fleet-ha) reads them. */
assert.deepEqual(Object.keys(themeContract.contracts.theme.keys), Object.keys(themeContract.contracts.theme.payload));
assert.deepEqual(themeContract.contracts.theme.keys.mode, ["dark", "light", "night"]);
/* The schema the panel's firmware words are generated from is this contract's, name for name, in order. */
assert.equal(schemaFor(lumilangSchema, themeContract), lumilangSchema);
assert.deepEqual(lumilangSchema.$defs.colour.oneOf.find((a) => a.enum).enum, names(themeContract, "color"));
assert.deepEqual(lumilangSchema.$defs.font.enum, names(themeContract, "font"));
for (const k of Object.keys(themeContract.tokens)) assert.ok(names_.values.includes(k), `${k} is a names.json value`);

const doc = (cls, style = {}) => ({ lumilang: 1, id: "t", classes: { c: cls },
  root: { type: "col", id: "r", children: [{ type: "label", id: "l", text: "x", class: "c", style }] } });
const errors = (d, opts) => check(d, opts).filter((f) => f.severity === "error").map((f) => `${f.rule}: ${f.message}. ${f.fix}`);

assert.deepEqual(errors(doc({ background_color: "surface_2", color: "fg", font: "body" })), []);
assert.deepEqual(errors(doc({ background_color: "#12ab34" })), []);
const id = `${themeContract.name} v${themeContract.version}`;
assert.ok(errors(doc({ background_color: "surface2" }))[0].startsWith(`schema: 'surface2' is not a colour in the theme (${id})`));
assert.match(errors(doc({ background_color: "surface2" }))[0], /Did you mean 'surface_2'\?/);
assert.match(errors(doc({ font: "bodyy" }))[0], /^schema: 'bodyy' is not a font in the theme.*Did you mean 'body'\?/);
assert.ok(errors(doc({ color: "body" }))[0].startsWith("schema: 'body' is a font name in the theme, not a colour: "));
assert.match(errors(doc({ font: "accent" }))[0], /'accent' is a color name in the theme, not a font/);
assert.doesNotMatch(errors(doc({}, { color: "zzzzzzzz" }))[0], /Did you mean/, "nothing near: no guess");
assert.match(errors(doc({ while: [{ state: "pressed", background_color: { to: "acent" } }] })).join(), /Did you mean 'accent'\?/);

/* Another firmware's contract: its names, not the panel's. */
const tok = (type, since, extra = {}) => ({ contract: "theme", type, kind: "any", since, stability: "stable", ...extra });
const other = { _doc: "", name: "other-panel", version: 2, changelog: [{ version: 2, date: "2026-10-02", change: "ink" }],
  contracts: { theme: { owner: "x", source: "y" } }, aliases: { paper: "page" },
  tokens: { page: tok("color", 1, { default: "#ffffff" }), ink: tok("color", 2, { default: "#000000" }), text: tok("font", 1) } };
assert.deepEqual(contractProblems(other), []);
assert.deepEqual(errors(doc({ background_color: "page", color: "ink", font: "text" }), { themeContract: other }), []);
assert.deepEqual(errors(doc({ background_color: "paper" }), { themeContract: other }), [], "an alias is the token's old name");
assert.match(errors(doc({ background_color: "bg" }), { themeContract: other })[0], /'bg' is not a colour in the theme \(other-panel v2\)/);
assert.deepEqual(errors(doc({ background_color: "bg" })), [], "the panel's schema is back after another contract's check");

assert.ok(contractProblems({ ...other, version: 3 }).some((m) => m.includes("no changelog")));
assert.ok(contractProblems({ ...other, tokens: { "Bad-Name": tok("color", 1, { default: "#000000" }) }, aliases: {} }).length);
assert.ok(contractProblems({ ...other, tokens: { ink: tok("color", 1, { default: "black" }) }, aliases: {} }).length);
assert.ok(contractProblems({ ...other, tokens: { ink: tok("color", 1) }, aliases: {} }).length, "a color token has a default");
assert.ok(contractProblems({ ...other, tokens: { ink: tok("color", 3, { default: "#000000" }) }, aliases: {} }).some((m) => m.includes("past version")));
assert.ok(contractProblems({ ...other, aliases: { x: "nope" } }).some((m) => m.includes("no token")));
console.log("test_theme_contract: ok");
