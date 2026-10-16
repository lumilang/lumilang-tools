// @req HW-40. Which GPIOs an imported board may name: probe/main/logic.c pl_pin_reserved, as data.
// display-fleet's tools/test_board_import.py compiles logic.c and holds reservedTable() to it.

/** @typedef {"ESP32"|"ESP32-S2"|"ESP32-S3"|"ESP32-C3"|"ESP32-P4"} Chip */

export const CHIPS = /** @type {const} */ (["ESP32", "ESP32-S2", "ESP32-S3", "ESP32-C3", "ESP32-P4"]);

// logic.h PL_PKG_*: the ESP32 packages that keep their flash on GPIO 16/17.
export const PKG_ESP32D2WDQ5 = 2;
export const PKG_ESP32PICOD4 = 4;

/**
 * pl_pin_reserved(): a pin the chip keeps for flash, PSRAM, the console UART or native USB, or one not bonded out.
 * ESP32-C3 is not in logic.c (the probe has no C3 build); its row is from the C3 datasheet: 12-17 SPI flash,
 * 18/19 USB, 20/21 UART0, >21 absent.
 * @param {Chip} chip @param {number} pkgVer @param {number} gpio
 */
export function pinReserved(chip, pkgVer, gpio) {
  if (!Number.isInteger(gpio) || gpio < 0) return true;
  switch (chip) {
    case "ESP32":
      if ((pkgVer === PKG_ESP32D2WDQ5 || pkgVer === PKG_ESP32PICOD4) && (gpio === 16 || gpio === 17)) return true;
      if (gpio >= 6 && gpio <= 11) return true;
      if (gpio >= 34) return true;
      if (gpio === 20 || gpio === 24) return true;
      if (gpio >= 28 && gpio <= 31) return true;
      return gpio === 1 || gpio === 3;
    case "ESP32-P4":
      if (gpio >= 14 && gpio <= 19) return true;
      if (gpio === 24 || gpio === 25 || gpio === 54) return true;
      if (gpio === 37 || gpio === 38) return true;
      return gpio > 54;
    case "ESP32-C3":
      if (gpio >= 12 && gpio <= 17) return true;
      return gpio >= 18;
    default: // ESP32-S2 / ESP32-S3: logic.c treats the two alike for pins
      if (gpio >= 22 && gpio <= 37) return true;
      if (gpio > 48) return true;
      if (gpio === 43 || gpio === 44) return true;
      return gpio === 19 || gpio === 20;
  }
}

/** pl_native_usb_relaxed(): native USB D-/D+ may be driven once the console is proven to run over a UART bridge. */
export function nativeUsbPin(chip, gpio) {
  if (chip === "ESP32-S2" || chip === "ESP32-S3") return gpio === 19 || gpio === 20;
  if (chip === "ESP32-C3") return gpio === 18 || gpio === 19;
  return false;
}

/** ESP32 34-39 have no output driver: logic.c reserves them because the probe drives; an input role may use them. */
export function inputOnlyPin(chip, gpio) {
  return chip === "ESP32" && gpio >= 34 && gpio <= 39;
}

/** Strapping pins, sampled at reset. Not refused: a vendor's wiring already holds them right at reset; warned. */
const STRAPS = {
  "ESP32": [0, 2, 5, 12, 15],
  "ESP32-S2": [0, 45, 46],
  "ESP32-S3": [0, 3, 45, 46],
  "ESP32-C3": [2, 8, 9],
  "ESP32-P4": [34, 35, 36, 37, 38],
};
export function strapPin(chip, gpio) {
  return (STRAPS[chip] || []).includes(gpio);
}

/** Highest GPIO number each chip has; past it a number is not a pin (an IO-expander line, usually). */
export const MAX_GPIO = { "ESP32": 39, "ESP32-S2": 46, "ESP32-S3": 48, "ESP32-C3": 21, "ESP32-P4": 54 };

/**
 * The verdict on one pin in one role. `input` roles (MISO, BUSY, touch INT) may use input-only pads.
 * @param {Chip|null} chip  null: every chip's reservations at once (the importer could not tell the chip)
 * @param {number} gpio @param {{input?: boolean, uartConsole?: boolean, pkgVer?: number}} o
 * @returns {{ok: boolean, why?: string, warn?: string}}
 */
export function judgePin(chip, gpio, o = {}) {
  const chips = chip ? [chip] : CHIPS.filter((c) => c !== "ESP32-P4" && c !== "ESP32-C3");
  for (const c of chips) {
    if (gpio > MAX_GPIO[c]) return { ok: false, why: `GPIO ${gpio} does not exist on the ${c}` };
    if (!pinReserved(c, o.pkgVer || 0, gpio)) continue;
    if (o.input && inputOnlyPin(c, gpio)) continue;
    if (o.uartConsole && nativeUsbPin(c, gpio)) continue;
    if (nativeUsbPin(c, gpio)) return { ok: false, why: `GPIO ${gpio} is the ${c}'s USB data line: driving it cuts the USB console` };
    if (inputOnlyPin(c, gpio)) return { ok: false, why: `GPIO ${gpio} is input-only on the ${c}: it cannot drive this line` };
    return { ok: false, why: `GPIO ${gpio} belongs to the ${c}'s flash, PSRAM or console: driving it stops the chip` };
  }
  const s = chips.filter((c) => strapPin(c, gpio));
  return s.length ? { ok: true, warn: `GPIO ${gpio} is a strapping pin on ${s.join("/")}` } : { ok: true };
}

/** The whole pl_pin_reserved table, for the parity gate: {chip: {pkgVer: [reserved gpios 0..63]}}. */
export function reservedTable() {
  /** @type {Record<string, Record<string, number[]>>} */
  const out = {};
  for (const c of CHIPS) {
    if (c === "ESP32-C3") continue; // not in logic.c
    const pkgs = c === "ESP32" ? [0, PKG_ESP32D2WDQ5, PKG_ESP32PICOD4] : [0];
    out[c] = {};
    for (const p of pkgs) out[c][p] = [...Array(64).keys()].filter((g) => pinReserved(/** @type {Chip} */ (c), p, g));
  }
  return out;
}
