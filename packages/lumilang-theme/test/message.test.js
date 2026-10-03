/* toThemeMessage() is a dn/lumilang/theme the panel takes whole (panel/main/plug_view.c's read_theme()), and a
 * theme in another direction than the panel's reaches it unwalked; the contract is lumilangcheck's. @req UI-46 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DIRECTIONS, MODES, TOKENS, checkMessage, contract, derive, parseThemeId, toThemeMessage } from "../theme.js";

const SEEDS = ["#c9743a", "#5b8def", "#808080", "#ffff00", "#101010", "#8000ff"];

test("a theme in any direction reaches a panel in any other as itself: nothing walked, nothing refused", () => {
  for (const { id: direction } of DIRECTIONS) {
    for (const mode of ["dark", "light"]) {
      for (const seed of SEEDS) {
        const want = derive({ seed, direction, mode }).tokens;
        const msg = toThemeMessage({ seed, direction, mode });
        for (const { id: panelDirection } of DIRECTIONS) {
          const took = checkMessage(msg);
          assert.deepEqual(took.refused, {});
          const got = derive({ seed: took.seed, direction: panelDirection, mode: took.mode, overrides: took.colors });
          assert.deepEqual([got.tokens, got.walked], [want, {}], `${direction}/${mode}/${seed} on ${panelDirection}`);
        }
      }
    }
  }
});

test("a theme with no direction goes as its overrides over the panel's; at night with no colours", () => {
  const theme = { seed: "#03A9F4", mode: "dark", overrides: { bg: "#111111" } };
  assert.deepEqual(toThemeMessage(theme), { seed: "#03a9f4", mode: "dark", colors: { bg: "#111111" } });
  assert.deepEqual(toThemeMessage({ seed: "#03a9f4" }), { seed: "#03a9f4" });
  assert.deepEqual(toThemeMessage({ ...theme, direction: "lumen", mode: "night" }), { seed: "#03a9f4", mode: "night" });
  assert.equal(Object.keys(toThemeMessage({ ...theme, direction: "hearth" }).colors).length, TOKENS.length);
  assert.throws(() => toThemeMessage({ overrides: { sky: "#000000" } }), TypeError);
  assert.throws(() => toThemeMessage({ seed: "blue", direction: "hearth" }), TypeError);
  assert.throws(() => toThemeMessage({ seed: 7 }), TypeError);
  assert.throws(() => toThemeMessage({ direction: "hearth", mode: "dark", overrides: { bg: "#808080" } }), RangeError);
});

test("checkMessage refuses what read_theme() refuses, in its words", () => {
  const long = "x".repeat(30);
  assert.deepEqual(checkMessage({ seed: "#12345", mode: "dusk", colors: { bg: "#000000", fg: 1, nope: "#ffffff" }, dir: "x" }), {
    colors: { bg: "#000000" },
    refused: { seed: "not #rrggbb", mode: "not dark, light or night", fg: "not #rrggbb", nope: "not a token", dir: "not seed, mode or colors" },
  });
  assert.deepEqual(checkMessage({ colors: [] }).refused, { colors: "not seed, mode or colors" });
  assert.deepEqual(Object.keys(checkMessage({ colors: { [long]: "#000000" } }).refused), ["x".repeat(23)]);
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, 1]));
  assert.equal(Object.keys(checkMessage(many).refused).length, 8);
  assert.deepEqual(checkMessage("not an object"), { colors: {}, refused: {} });
});

test("contract is lumilangcheck's theme contract, and the derivation's tokens are its colours", () => {
  const c = JSON.parse(readFileSync(new URL("../../lumilangcheck/theme-contract.json", import.meta.url), "utf8"));
  const colours = Object.keys(c.tokens).filter((k) => c.tokens[k].type === "color");
  assert.deepEqual(contract.colors, colours);
  assert.deepEqual([...TOKENS], colours);
  assert.equal(contract.version, c.version);
  assert.deepEqual(contract.keys, c.contracts.theme.keys);
  assert.deepEqual(contract.keys.mode, [...MODES]);
  for (const k of colours) assert.equal(contract.tokens[k].default, c.tokens[k].default);
  assert.deepEqual(derive().tokens, Object.fromEntries(colours.map((k) => [k, c.tokens[k].default])));
});

test("parseThemeId reads the panel's report", () => {
  assert.deepEqual(parseThemeId("lumen-light"), { direction: "lumen", mode: "light", display: "colour" });
  assert.deepEqual(parseThemeId("hearth-dark-grey"), { direction: "hearth", mode: "dark", display: "grey" });
  assert.equal(parseThemeId("hearth"), null);
  assert.equal(parseThemeId("nope-dark"), null);
});
