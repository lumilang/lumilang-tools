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
  assert.equal(driverFor("ST7305", "spi").how, "refused");
  assert.deepEqual(tft("ILI9488").errors.map((e) => e.code), ["controller-unsupported"]);
});

test("ST7796 and ST7735 have drivers; ILI9486 starts the ILI9341's and says so", () => {
  for (const c of ["ST7796", "ST7735"]) assert.ok(!tft(c).warnings.some((w) => w.code === "controller-unsupported"), c);
  const r = tft("ILI9486");
  assert.ok(r.ok && r.warnings.some((w) => w.code === "controller-unsupported"));
});
