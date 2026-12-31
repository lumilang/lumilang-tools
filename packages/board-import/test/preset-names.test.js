// @req HW-40. A model name of ESPHome's mipi_rgb that is no chip never becomes the screen's chip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importBoard } from "../src/index.js";

const RGB = (model) => `esp32:
  variant: esp32s3
display:
  - platform: mipi_rgb
    model: ${model}
    dimensions: 480x480
    de_pin: 17
    hsync_pin: 46
    vsync_pin: 3
    pclk_pin: 9
    data_pins:
      red: [10, 11, 12, 13, 14]
      green: [21, 8, 18, 45, 38, 39]
      blue: [40, 41, 42, 2, 1]
`;
const codes = (r) => r.errors.map((e) => e.code);

test("a board's name is no chip, and its hidden steps are said", () => {
  const r = importBoard(RGB("WAVESHARE-4-480x480"));
  assert.equal(r.board.panel.controller, undefined);
  assert.deepEqual(codes(r), ["preset-unknown"]);
  assert.equal(r.errors[0].what, "WAVESHARE-4-480x480");
});

test("RPI is a plain RGB screen with no chip to set up, and a chip stays a chip", () => {
  const plain = importBoard(RGB("RPI"));
  assert.equal(plain.board.panel.controller, undefined);
  assert.deepEqual(codes(plain), []);
  assert.equal(importBoard(RGB("ST7701S")).board.panel.controller, "ST7701S");
});

test("a custom screen is refused where the file holds start-up steps, and is a plain one where it holds none", () => {
  for (const own of ["CUSTOM", "custom"]) {
    assert.deepEqual(codes(importBoard(RGB(`${own}\n    init_sequence:\n      - [0x11]\n      - [0x29]`))), ["own-start-up"]);
    assert.deepEqual(codes(importBoard(RGB(own))), []);
  }
});

test("qspi_dbi's JC4832W535 is a board with an AXS15231, which the firmware drives; other board names stay refused", () => {
  const file = (model) => ["esp32:", "  variant: esp32s3", "spi:", "  type: quad", "  clk_pin: 47", "  data_pins: [21, 48, 40, 39]", "display:", "  - platform: qspi_dbi", `    model: ${model}`,
    "    cs_pin: 45", "    dimensions: 320x480", "output:", "  - platform: ledc", "    id: backlight_pwm", "    pin: 1"].join("\n");
  const r = importBoard(file("JC4832W535"));
  assert.deepEqual([r.ok, r.board.panel.controller, r.board.panel.interface], [true, "AXS15231", "qspi"]);
  assert.deepEqual(codes(importBoard(file("JC3636W518"))), ["controller-unsupported"]);
});
