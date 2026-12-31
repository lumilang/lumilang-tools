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

test("a pin behind a name is wiring: a branch no reading reaches is not left out silently", () => {
  const codes = (r) => [...r.errors, ...r.warnings].map((x) => x.code);
  const head = (cond, a, b) => `#define LCD_SCK 14\n#define LCD_MOSI 13\n${cond}\n${a}\n#else\n${b}\n#endif`;
  const both = "#if defined(A) && defined(B)";
  assert.ok(codes(lovyan(head(both, "#define LCD_DC 15", "#define LCD_DC 5"))).includes("several-boards"));
  assert.ok(codes(lovyan(head("#if __has_include(<x.h>)", "constexpr int LCD_DC = 15;", "constexpr int LCD_DC = 5;"))).includes("several-boards"));
  assert.ok(codes(lovyan("#define LCD_DC MY_DC\n" + head(both, "#define MY_DC 15", "#define MY_DC 5"))).includes("several-boards"), "through another name");
  const own = lovyan("#ifndef BOARD\n#define BOARD 1\n#endif\n" + head("#if BOARD == 2", "#define LCD_DC 15", "#define LCD_DC 5"));
  assert.equal(own.board.panel.pins.dc, 5);
  assert.ok(codes(own).includes("header-default"));
  const tft = (a, b) => importBoard("#define ILI9341_DRIVER\n#define TFT_MOSI 13\n#define TFT_SCLK 14\n#define TFT_DC MY_DC\n#define TFT_WIDTH MY_W\n" + head(both, a, b), { chip: "ESP32" });
  assert.ok(codes(tft("#define MY_DC 15\n#define MY_W 240", "#define MY_DC 5\n#define MY_W 240")).includes("several-boards"));
  assert.ok(!codes(tft("#define MY_W 320", "#define MY_DC 5\n#define MY_W 240")).includes("several-boards"), "a size is not wiring");
});
