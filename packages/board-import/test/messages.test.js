// lumilang-tools/MESSAGES.md: every warning and error an import can raise on the fixtures, and on inputs built to
// raise the rest, says what and why in at most 25 words, one fix in at most 15, under a stable kebab-case code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { fixture } from "./helpers.js";
import { importBoard } from "../src/index.js";

const words = (s) => s.trim().split(/\s+/).length;
const JARGON = /panel\/main|pl_pin|uartConsole|esp_lcd|\bopts?\b|\.js\b|\bHW-\d+|\bBuilder\b/;

function* inputs() {
  for (const dir of ["esphome", "openhasp", "tft_espi", "lovyangfx", "platformio", "tasmota"])
    for (const f of readdirSync(new URL(`./fixtures/${dir}`, import.meta.url))) {
      yield [f, fixture(`${dir}/${f}`), {}];
      yield [`${f} as S3`, fixture(`${dir}/${f}`), { chip: "ESP32-S3" }];
    }
  yield ["foreign", "hello", {}];
  yield ["bad json", '{"build": {"mcu": "esp32"}, "upload": ', { format: "platformio" }];
  yield ["no header", ":S,2,1\n#\n", { format: "tasmota" }];
  yield ["no env", "[env:x]\nbuild_flags = -D TFT_MOSI=1\n", { format: "openhasp", env: "y" }];
  yield ["esp8266", "#define TFT_CS PIN_D8\n#define TFT_MOSI 13\n#define ILI9341_DRIVER\n", {}];
  yield ["two boards", "#define ILI9341_DRIVER\n#define TFT_MOSI 13\n#ifdef A\n#define TFT_CS 5\n#else\n#define TFT_CS 15\n#endif\n", {}];
  yield ["two speeds", "#define ILI9341_DRIVER\n#define TFT_MOSI 13\n#ifdef A\n#define TFT_WIDTH 5\n#endif\n", {}];
  yield ["own default", "#ifndef B\n#define B 1\n#endif\n#define ILI9341_DRIVER\n#define TFT_MOSI 13\n#if B == 1\n#define TFT_CS 5\n#else\n#define TFT_CS 15\n#endif\n", {}];
  yield ["one display", "#ifdef A\n#define ILI9341_DRIVER\n#define TFT_MOSI 13\n#endif\n", {}];
  yield ["qspi", "esp32:\n  variant: esp32s3\ndisplay:\n  - platform: qspi_dbi\n    model: RM67162\n", {}];
  yield ["octal", "display:\n  - platform: mipi_spi\n    model: ST7789V\n    bus_mode: octal\n", {}];
  yield ["enable pin", "display:\n  - platform: mipi_spi\n    model: T4-S3\n", {}];
  yield ["no drivers", "esp32:\n  board: esp32dev\ndisplay:\n  - platform: ili9xxx\n    model: ILI9488\ntouchscreen:\n  - platform: ektf2232\n", {}];
  yield ["touch bus", "esp32:\n  variant: esp32c3\ntouchscreen:\n  - platform: xpt2046\n", {}];
  yield ["two lines", "esp32:\n  variant: esp32s3\ndisplay:\n  - platform: mipi_spi\n    model: ST7789V\n    bus_mode: dual\n", {}];
  yield ["power chip", "display:\n  - platform: mipi_spi\n    model: M5CORE2\n", {}];
  yield ["expander pin", "display:\n  - platform: ili9xxx\n    model: ILI9341\n    reset_pin:\n      ch422g: hub\n      number: 3\n", {}];
  yield ["enable pin", "display:\n  - platform: mipi_spi\n    model: T4-S3\n", {}];
}

test("every message meets MESSAGES.md", () => {
  const codes = new Map();
  for (const [name, text, opts] of inputs()) {
    const r = importBoard(text, opts);
    for (const m of [...r.warnings, ...r.errors]) {
      const at = `${name}: ${m.code}: ${m.message}`;
      assert.match(m.code, /^[a-z0-9]+(-[a-z0-9]+)*$/, at);
      assert.ok(words(m.message) <= 25, `${at} (${words(m.message)} words)`);
      assert.ok(m.fix && words(m.fix) <= 15, `${at} fix: ${m.fix}`);
      assert.ok(!JARGON.test(m.message + " " + m.fix), `${at}: jargon`);
      assert.ok(!/\b(likely|may|might|probably)\b/i.test(m.message), `${at}: hedged`);
      codes.set(m.code, (codes.get(m.code) || 0) + 1);
    }
  }
  for (const c of ["power-chip", "enable-pin", "expander-pin", "strap-pin", "chip-unknown", "pin-refused", "touch-unsupported", "env-choice", "ini-include", "parse", "no-header", "env-missing", "esp8266-pin", "several-boards", "header-choice", "header-default", "header-assumed", "bus-unsupported", "format-unknown", "controller-unsupported"])
    assert.ok(codes.has(c), `no input raises ${c}`);
});
