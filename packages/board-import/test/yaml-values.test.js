// @req HW-40. ESPHome's words for true and false, and values it puts in by name: read as ESPHome reads them, and asked for where the file does not hold them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importBoard } from "../src/index.js";

/** A small SPI screen; `display` adds to it, `subs` are its substitutions, `rest` follows. */
const file = (display, subs = {}, rest = "") => ["substitutions:", "  unused: x", ...Object.entries(subs).map(([k, v]) => `  ${k}: ${v}`), "esp32:", "  variant: esp32",
  "spi:", "  clk_pin: 18", "  mosi_pin: 23", "display:", "  - platform: ili9xxx", "    model: ILI9341", "    cs_pin: 14", "    dc_pin: 27", ...display.map((l) => `    ${l}`), rest].join("\n");
const read = (...a) => importBoard(file(...a));
const open = (r, path) => r.uncertain.filter((u) => u.path === path);

test("a value kept as text or in a substitution is true or false as ESPHome reads it", () => {
  for (const [word, is] of [["false", false], ['"false"', false], ['"False"', false], ["no", false], ['"no"', false], ['"off"', false], ['"disable"', false],
    ["true", true], ['"true"', true], ['"yes"', true], ["on", true], ['"Enable"', true]]) {
    for (const r of [read([`invert_colors: ${word}`]), read(["invert_colors: ${x}"], { x: word }), read(["invert_colors: $x"], { x: word })]) {
      assert.equal(r.board.panel.invert, is, word);
      assert.deepEqual(open(r, "panel.invert"), [], `${word} is stated, not open`);
    }
  }
});

test("turning and mirroring kept in substitutions", () => {
  const turn = ["transform:", "  swap_xy: ${swap}", "  mirror_x: ${across}", "  mirror_y: ${down}"];
  assert.deepEqual(read(turn, { swap: '"false"', across: '"true"', down: '"false"' }).board.panel.rotation, { mirror_x: true });
  const none = read(turn, { swap: '"false"', across: '"false"', down: '"no"' });
  assert.equal(none.board.panel.rotation, undefined);
  assert.deepEqual(open(none, "panel.rotation"), []);
});

test("a value that is not in the file is left open, never taken as true", () => {
  const r = read(["invert_colors: ${elsewhere}", "transform:", "  swap_xy: false", "  mirror_x: !secret turned"]);
  assert.notEqual(r.board.panel.invert, true);
  assert.equal(open(r, "panel.invert").some((u) => /not in it/.test(u.why)), true);
  assert.equal(r.board.panel.rotation?.mirror_x, undefined);
  assert.equal(open(r, "panel.rotation").length > 0, true);
});

test("a substitution may name another one, have a default, or hold a whole block", () => {
  assert.equal(read(["invert_colors: ${a}"], { a: "${b}", b: '"false"' }).board.panel.invert, false);
  assert.equal(read(['invert_colors: ${ a | default("yes") }']).board.panel.invert, true);
  assert.equal(read(["dimensions: ${size}"], { size: "{width: 320, height: 240}" }).board.panel.width, 320);
  assert.equal(importBoard(file([]).replace("esp32:", "${kind}:").replace("unused: x", "kind: esp32")).board.mcu.chip, "ESP32");
  assert.doesNotThrow(() => read(["invert_colors: ${a}"], { a: "${b}", b: "${a}" }), "two that name each other");
});

test("the light's polarity follows the same words", () => {
  const light = (inverted, subs) => read([], subs, ["output:", "  - platform: ledc", "    id: backlight_pwm", "    pin: 32", `    inverted: ${inverted}`].join("\n"));
  assert.equal(light("${i}", { i: '"false"' }).board.panel.pins.backlight_active, "high");
  assert.equal(light("${i}", { i: '"true"' }).board.panel.pins.backlight_active, "low");
  assert.equal(open(light("${i}"), "panel.pins.backlight_active").length, 1);
});

test("`backlight_pin: no` means none of its own: the light named elsewhere is used", () => {
  const r = read(["backlight_pin: no"], {}, ["output:", "  - platform: ledc", "    id: panel_pwm", "    pin: 4", "light:", "  - platform: monochromatic", "    output: panel_pwm", "    id: backlight"].join("\n"));
  assert.equal(r.board.panel.pins.backlight, 4);
});
