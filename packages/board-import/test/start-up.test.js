// @req HW-288. ESPHome's JC3636W518V2 names the start of a screen: accepted only for a caller that can send that table, with the file's own pins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importBoard } from "../src/index.js";

const file = (model, { chip = "esp32s3", more = [], cs = 21 } = {}) => ["esp32:", `  variant: ${chip}`, "spi:", "  type: quad", "  clk_pin: 40", "  data_pins: [46, 45, 42, 41]", "display:",
  "  - platform: mipi_spi", `    model: ${model}`, `    cs_pin: ${cs}`, "    reset_pin: 47", ...more, "output:", "  - platform: ledc", "    id: backlight_pwm", "    pin: 5"].join("\n");
const codes = (r) => r.errors.map((e) => e.code), startUp = true;

test("without the caller's word nothing changes: the screen is refused", () => {
  const r = importBoard(file("JC3636W518V2"));
  assert.equal(r.ok, false);
  assert.equal(r.board.panel.start_up, undefined);
});

test("with it the table is named, the size is the model's, and the pins are the file's", () => {
  const r = importBoard(file("JC3636W518V2"), { startUp });
  assert.deepEqual(codes(r), []);
  const { controller, interface: bus, width, height, start_up, pins } = r.board.panel;
  assert.deepEqual([controller, bus, width, height, start_up], ["ST77916", "qspi", 360, 360, "st77916_rev2"]);
  assert.deepEqual([pins.cs, pins.sck, pins.d0, pins.rst], [21, 40, 46, 47]);
});

test("the first version, steps of the file's own and another chip stay refused", () => {
  assert.equal(importBoard(file("JC3636W518"), { startUp }).ok, false);
  assert.equal(importBoard(file("JC3636W518V2", { more: ["    init_sequence:", "      - [0x11]"] }), { startUp }).ok, false);
  assert.deepEqual(codes(importBoard(file("JC3636W518V2", { chip: "esp32" }), { startUp })).includes("controller-unsupported"), true);
});
