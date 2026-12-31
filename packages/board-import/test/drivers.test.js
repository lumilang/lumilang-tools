// @req HW-40. The importer accepts only a controller the panel image has a driver for, on the bus that driver runs on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { driverFor, importBoard } from "../src/index.js";
import { CONTROLLERS, DRIVERS } from "../src/drivers.js";

const PINS = ["#define TFT_MOSI 13", "#define TFT_SCLK 14", "#define TFT_CS 15", "#define TFT_DC 2"];
const tft = (driver) => importBoard([`#define ${driver}_DRIVER`, ...PINS].join("\n"), { chip: "ESP32", format: "tft_espi" });

test("every driver of the image is reached by a controller name", () => {
  for (const [kind, buses] of Object.entries(DRIVERS)) {
    const [part] = CONTROLLERS.find(([, k]) => k === kind) || [];
    assert.ok(part, kind);
    assert.equal(driverFor(part, buses[0] === "epd" ? "spi" : buses[0]).how, "own", kind);
  }
});

test("a controller without a driver on this bus is refused, not accepted with a hint", () => {
  assert.equal(driverFor("ILI9488", "i80").how, "own");
  assert.equal(driverFor("ILI9488_A", "spi").how, "refused");
  assert.equal(driverFor("RM67162", "spi").how, "ili9341");
  assert.equal(driverFor("RM67162", "qspi").how, "refused");   // the ILI9341's driver has no four-line bus to lend
  assert.equal(driverFor("ST7305", "spi").how, "refused");
  assert.deepEqual(tft("ILI9488").errors.map((e) => e.code), ["controller-unsupported"]);
});

test("ST7796 and ST7735 have drivers; ILI9486 starts the ILI9341's and says so", () => {
  for (const c of ["ST7796", "ST7735"]) assert.ok(!tft(c).warnings.some((w) => w.code === "controller-unsupported"), c);
  const r = tft("ILI9486");
  assert.ok(r.ok && r.warnings.some((w) => w.code === "controller-unsupported"));
});

const QUAD = "esp32: {variant: esp32s3}\nspi: {type: quad, clk_pin: 47, data_pins: [21, 48, 40, 39]}\ndisplay:\n  - platform: mipi_spi\n";
const WIRES = { sck: 47, d0: 21, d1: 48, d2: 40, d3: 39 };

test("a four-line display carries its clock, its four data pins and its chip select", () => {
  const r = importBoard(`${QUAD}    model: JC3248W535\n`);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepEqual([r.board.panel.interface, r.board.panel.controller, r.board.panel.pins], ["qspi", "AXS15231", { ...WIRES, cs: 45 }]);
  const lg = importBoard(`lgfx::Panel_CO5300 _p; lgfx::Bus_SPI _b;
{ auto cfg = _b.config(); cfg.pin_sclk = 47; cfg.pin_io0 = 21; cfg.pin_io1 = 48; cfg.pin_io2 = 40; cfg.pin_io3 = 39; _b.config(cfg); }
{ auto cfg = _p.config(); cfg.pin_cs = 45; cfg.panel_width = 466; cfg.panel_height = 466; _p.config(cfg); }`, { chip: "ESP32-S3" });
  assert.deepEqual([lg.ok, lg.board.panel.interface, lg.board.panel.pins], [true, "qspi", { ...WIRES, cs: 45 }]);
});

test("a four-line display's data pins pass the pin rule", () => {
  const r = importBoard(`${QUAD.replace("48", "35")}    model: JC3248W535\n`);
  assert.ok(!r.ok && r.board.panel.pins.d1 === "unknown" && r.errors.some((e) => e.code === "pin-refused"));
});

test("a board file's 8-bit bus wired to D8-D15 is read in its own order, with the read line held", () => {
  const flags = ["DISPLAY_WIDTH=240", "DISPLAY_HEIGHT=320", "DISPLAY_ST7789_I80", "ST7789_I80_BUS_CONFIG_DC=16", "ST7789_I80_BUS_CONFIG_WR=4", "ST7789_RD=2",
    ...[15, 13, 12, 14, 27, 25, 33, 32].map((g, i) => `ST7789_I80_BUS_CONFIG_DATA_GPIO_D${i + 8}=${g}`), "ST7789_IO_I80_CONFIG_CS=17"];
  const r = importBoard(JSON.stringify({ build: { mcu: "esp32", extra_flags: flags.map((f) => `-D ${f}`) }, upload: {} }));
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepEqual(r.board.panel.pins, { wr: 4, dc: 16, cs: 17, rd: 2, data: [15, 13, 12, 14, 27, 25, 33, 32] });
});
