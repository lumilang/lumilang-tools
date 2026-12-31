// @req HW-40. A pin written as a named constant of the same file is read; a name the file does not state stays unknown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importBoard } from "../src/index.js";

const lovyan = (head) => importBoard(`${head}
lgfx::Panel_ILI9341 _p; lgfx::Bus_SPI _b;
{ auto cfg = _b.config(); cfg.freq_write = 40 * 1000 * 1000; cfg.pin_sclk = LCD_SCK; cfg.pin_mosi = (gpio_num_t)LCD_MOSI; cfg.pin_dc = LCD_DC; _b.config(cfg); }
{ auto cfg = _p.config(); cfg.pin_cs = 15; _p.config(cfg); }`, { chip: "ESP32" });

test("LovyanGFX: #define, const and constexpr names are followed", () => {
  const r = lovyan("#define SPI_SCK 14\n#define LCD_SCK SPI_SCK\nconstexpr gpio_num_t LCD_MOSI = GPIO_NUM_13;\nstatic const int LCD_DC = 2;");
  assert.deepEqual(r.errors, []);
  const { sck, mosi, dc } = r.board.panel.pins;
  assert.deepEqual([sck, mosi, dc, r.board.panel.timing.freq_write_hz], [14, 13, 2, 40e6]);
});

test("a name that is not stated, or stated twice differently, is not guessed", () => {
  const r = lovyan("#define LCD_SCK 14\n#define LCD_MOSI 13\nconst int LCD_DC = 2;\nconst int LCD_DC = 4;");
  assert.equal(r.board.panel.pins.dc, "unknown");
  assert.equal(r.ok, false);
  assert.equal(lovyan("#define LCD_SCK 14\n#define LCD_MOSI 13").board.panel.pins.dc, "unknown");
});

test("TFT_eSPI and PlatformIO: a macro set to another macro is followed", () => {
  const h = importBoard("#define MY_DC 2\n#define ILI9341_DRIVER\n#define TFT_MOSI 13\n#define TFT_SCLK 14\n#define TFT_DC MY_DC\n", { chip: "ESP32" });
  assert.equal(h.board.panel.pins.dc, 2);
  const ini = importBoard("[env:a]\nboard = esp32dev\nbuild_flags =\n  -D MY_DC=2\n  -D ILI9341_DRIVER\n  -D TFT_MOSI=13\n  -D TFT_SCLK=14\n  -D TFT_DC=MY_DC\n", { chip: "ESP32" });
  assert.equal(ini.board.panel.pins.dc, 2);
});
