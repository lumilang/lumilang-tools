// @req HW-40. What a display library drives when a file states nothing: size, MADCTL of rotation 0, inversion.
// A MADCTL byte is the DCS one the panel firmware also sends: MY 0x80, MX 0x40, MV 0x20, BGR 0x08.
// Read from TFT_eSPI@16e3759504, LovyanGFX@a22ee9ff4a, ESPHome@c503137936.
export const MY = 0x80, MX = 0x40, MV = 0x20, BGR = 0x08;

const ILI = [MX, MV, MY, MX | MY | MV];
/** The drivers that take rotations 4-7, the mirrored ones (`m % 8` in their Rotation.h). */
const ILI8 = [...ILI, MX | MY, MV | MX, 0, MY | MV];
/** ILI9341_Rotation.h under M5STACK. */
const M5STACK = [MY | MV, 0, MV | MX, MX | MY, MX | MY | MV, MY, MV, MX];
const ST77 = [0, MX | MV, MX | MY, MV | MY];
/** TFT_eSPI TFT_Drivers: size, MADCTL per rotation (without colour), BGR, whether TFT_RGB_ORDER moves it, inversion after init. */
const TFT_ESPI = {
  ILI9341: { size: [240, 320], rot: ILI8, bgr: true, order: true, invert: false },
  ILI9342: { size: [320, 240], rot: ILI8, bgr: true, order: true, invert: false },
  ILI9486: { size: [320, 480], rot: ILI8, bgr: true, invert: true },
  ILI9488: { size: [320, 480], rot: ILI8, bgr: true, invert: false },
  ILI9481: { size: [320, 480], bgr: true },
  ST7796: { size: [320, 480], rot: ILI8, bgr: true, order: true, invert: false },
  ST7789: { size: [240, 320], rot: ST77, order: true, invert: true },
  GC9A01: { size: [240, 240], rot: ST77, bgr: true, invert: true },
  ST7735: { size: [128, 160], rot: [MX | MY, MY | MV, 0, MX | MV], order: true },
  HX8357D: { size: [320, 480], rot: [MX | MY, MV | MY, 0, MX | MV], bgr: false, order: true, invert: false },
  R61581: { size: [320, 480], rot: ILI, bgr: true, invert: false },
  RM68140: { size: [320, 480], bgr: true },
};
/** ST7789 glass with a RAM offset, which TFT_eSPI drives as BGR (ST7789_Defines.h CGRAM_OFFSET); the others as RGB. */
const ST7789_BGR = new Set(["240x240", "135x240", "240x280", "172x320", "170x320", "240x300"]);

/**
 * TFT_eSPI, and openHASP on it. `rotation` is openHASP's TFT_ROTATION.
 * @returns {{size?: number[], mad?: number, bgr?: boolean|null, invert?: boolean, order?: boolean} | null}
 */
export function tftEspiDefaults(controller, width, height, { rotation = 0, m5stack = false } = {}) {
  const t = TFT_ESPI[controller];
  if (!t) return null;
  const w = width || t.size[0], h = height || t.size[1];
  const table = m5stack && controller === "ILI9341" ? M5STACK : t.rot;
  const mad = table?.[rotation % table.length];
  // null: the glass variant decides, so there is no default.
  const bgr = controller === "ST7789" ? ST7789_BGR.has(`${w}x${h}`) : t.bgr ?? null;
  return { size: t.size, mad, bgr, invert: t.invert, order: t.order };
}

/** LovyanGFX panel classes (Panel_*.hpp): size, MADCTL of rotation 0, cfg.invert. cfg.rgb_order is false, which sends BGR. */
const LOVYAN = {
  ILI9341: [240, 320], ILI9342: [320, 240], ILI9481: [320, 480], ILI9486: [320, 480], ILI9488: [320, 480], ILI9488IPS: [320, 480, 0, true],
  HX8357D: [320, 480], ST7789: [240, 320], ST7789P3: [240, 320], ST7796: [320, 480], GC9A01: [240, 240], GC9107: [128, 160], GC9D01: [160, 160, MX],
};
/** LovyanGFX Panel_LCD: MADCTL per rotation 0-7. */
const LOVYAN_TURNS = [0, MX | MV, MX | MY, MV | MY, MY, MV, MX, MV | MX | MY];
/** Panel classes that turn by bits of their own (getMadCtl): no turn is claimed for them. */
const LOVYAN_OWN_TURNS = new Set(["GC9D01"]);
/** Panel_ILI9481 flips the glass by HF and VF, which this firmware does not send: no claim either way. `offset`: cfg.offset_rotation, which the class adds to the sketch's rotation. */
export function lovyanDefaults(panel, offset = 0) {
  const p = LOVYAN[panel];
  if (!p) return null;
  const mad = panel === "ILI9481" ? undefined : !offset ? p[2] || 0 : LOVYAN_OWN_TURNS.has(panel) ? undefined : LOVYAN_TURNS[offset];
  return { size: [p[0], p[1]], mad, invert: !!p[3] };
}

/** The controllers openHASP drives through LovyanGFX (_init_panel) that turn by that table. */
const OPENHASP_LOVYAN = new Set(["ILI9341", "ILI9342", "ILI9486", "ILI9488", "ST7789", "ST7796", "HX8357D", "GC9A01"]);
/**
 * openHASP with LGFX_USE_V1 (tft_driver_lovyangfx.cpp): LovyanGFX sets the glass up, not TFT_eSPI, and turns it the other way round.
 * `offset`: TFT_OFFSET_ROTATION. A build for one board (`board`) turns by TFT_ROTATION twice, in the panel's settings and at the start.
 * @returns {{size?: number[], mad?: number, bgr?: boolean, invert?: boolean, order?: boolean} | null}
 */
export function openhaspLovyanDefaults(controller, { rotation = 0, offset = 0, board = "" } = {}) {
  const p = LOVYAN[controller];
  if (!p) return null;
  const base = board ? rotation : offset;
  const turn = ((rotation + base) & 3) | ((rotation ^ base) & 4);
  // The two boards after the first send a fixed colour order.
  return { size: [p[0], p[1]], mad: OPENHASP_LOVYAN.has(controller) ? LOVYAN_TURNS[turn] : undefined, bgr: true, invert: false, order: !board || board === "ESP32_2432S028R" };
}
/** openHASP's boards with a LovyanGFX setup of their own that reads TFT_ROTATION. */
export const OPENHASP_BOARDS = ["ESP32_2432S028R", "TTGO_T_HMI", "ESP32_2432S022C"];

/** ESPHome ili9xxx models: the MADCTL their init table sets (ili9xxx_init.h). */
export const ILI9XXX_MADCTL = {
  M5STACK: BGR, M5CORE: BGR, ILI9341: MX | BGR, ILI9342: MX | BGR, ILI9481: MV | BGR, ILI9486: MV | BGR, ILI9488: BGR, ILI9488_A: MV | BGR,
  ST7796: MX | BGR, S3BOX: MY | MX | BGR, S3BOX_LITE: MX, ST7789V: BGR, GC9A01A: MX | BGR, ST7735: 0, GC9D01N: BGR,
};
/** Whether ESPHome inverted a model by itself before 2024.7, when invert_colors became required. A model the versions disagree on is left out. */
export const ILI9XXX_INVERTED = { M5STACK: 1, M5CORE: 1, S3BOX_LITE: 1, GC9A01A: 1, S3BOX: 0, ILI9341: 0, ILI9342: 0, ILI9486: 0, ST7796: 0, ST7789V: 0, ST7735: 0 };
/** ESPHome's old ili9341 platform (ili9341_display.cpp, 2022.6): [MADCTL, inverted, width, height]. */
export const ILI9341_OLD = { M5STACK: [BGR, 1, 320, 240], "TFT_2.4": [MX | BGR, 0, 240, 320] };

/** ESPHome st7789v models (st7789v/display.py): size and pins the model gives. */
export const ST7789V = {
  TTGO_TDISPLAY_135X240: { size: [135, 240], pins: { cs: 5, dc: 16, rst: 23 } },   // its backlight pin is left out: other boards borrow the model with a light of their own
};
/** ESPHome mipi_rgb board models with every pin on the chip (mipi_rgb/models), as the keys a config would state. */
export const MIPI_RGB = {
  "GUITION-4848S040": {
    chip: "ST7701S", dimensions: { width: 480, height: 480 }, cs_pin: 39, de_pin: 18, hsync_pin: 16, vsync_pin: 17, pclk_pin: 21,
    pclk_frequency: "12MHz", pclk_inverted: false,
    data_pins: { red: [11, 12, 13, 14, 0], green: [8, 20, 3, 46, 9, 10], blue: [4, 5, 6, 7, 15] },
  },
};

/** mipi_spi models that cannot swap the axes in the controller: ESPHome turns their picture in software (`transforms` in mipi_spi/models). */
export const MIPI_SPI_PARTIAL = new Set(["AXS15231", "JC3248W535", "WAVESHARE-ESP32-S3-TOUCH-LCD-3.49", "WAVESHARE-ESP32-S3-TOUCH-LCD-3.5B", "CO5300",
  "WAVESHARE-ESP32-S3-TOUCH-AMOLED-1.64", "WAVESHARE-ESP32-S3-TOUCH-AMOLED-1.75", "WAVESHARE-ESP32-S3-TOUCH-AMOLED-2.16", "ES3C35P", "ES3C35P-NS",
  "PICO-RESTOUCH-LCD-3.5", "SPD2010", "WAVESHARE-ESP32-S3-TOUCH-LCD-1.46", "SEEED-SENSECAP-WATCHER"]);
/** ESPHome mipi_spi models (components/mipi_spi/models): [MADCTL, invert_colors, width, height]; 0 size: none stated. */
export const MIPI_SPI = {
  "ADAFRUIT-FUNHOUSE": [0xc8, 1, 240, 240],
  "ADAFRUIT-S2-TFT-FEATHER": [0x08, 1, 135, 240],
  "AXS15231": [0x00, 0, 0, 0],
  "CO5300": [0x00, 0, 480, 480],
  "ES3C28P": [0x08, 1, 240, 320],
  "ES3C35P": [0x00, 1, 320, 480],
  "ES3C35P-NS": [0x00, 1, 320, 480],
  "ESP-VOCAT": [0x00, 1, 360, 360],
  "ESP32-2424S012": [0x48, 1, 240, 240],
  "ESP32-2432S028": [0x48, 0, 240, 320],
  "ESP32-2432S028-7789": [0x08, 0, 240, 320],
  "ESP32-2432S028-9342": [0x40, 0, 320, 240],
  "GC9107": [0x08, 0, 128, 128],
  "GC9A01A": [0x48, 0, 240, 240],
  "GC9D01N": [0x08, 0, 160, 160],
  "GEEKMAGIC-SMALLTV": [0x08, 1, 240, 240],
  "GEEKMAGIC-SMALLTV-PRO": [0x08, 1, 240, 240],
  "ILI9341": [0x48, 0, 240, 320],
  "ILI9342": [0x48, 0, 320, 240],
  "ILI9481": [0x48, 0, 320, 480],
  "ILI9486": [0x48, 0, 320, 480],
  "ILI9488": [0x08, 0, 320, 480],
  "ILI9488_A": [0x48, 0, 320, 480],
  "JC3248W535": [0x00, 0, 320, 480],
  "JC3636W518": [0x00, 1, 360, 360],
  "JC3636W518V2": [0x00, 1, 360, 360],
  "JC4827W543": [0x00, 1, 480, 272],
  "JD9853": [0x08, 0, 240, 320],
  "LANBON-L8": [0xc8, 0, 240, 320],
  "M5CORE": [0x08, 0, 320, 240],
  "M5CORE2": [0x08, 1, 320, 240],
  "M5STACK-ATOMS3": [0x08, 1, 128, 128],
  "M5STACK-ATOMS3R-GC9107": [0x08, 1, 128, 128],
  "M5STACK-ATOMS3R-ST7735": [0x08, 1, 128, 128],
  "PICO-RESTOUCH-LCD-3.5": [0x48, 1, 320, 480],
  "RM690B0": [0x00, 0, 480, 600],
  "S3BOX": [0xc8, 0, 320, 240],
  "S3BOXLITE": [0x40, 0, 320, 240],
  "SEEED-SENSECAP-WATCHER": [0x00, 0, 412, 412],
  "SPD2010": [0x00, 0, 412, 412],
  "ST7735": [0x00, 0, 128, 160],
  "ST7789P": [0x00, 1, 240, 320],
  "ST7789V": [0x08, 0, 240, 320],
  "ST7796": [0x48, 0, 320, 480],
  "T-DISPLAY": [0x08, 1, 135, 240],
  "T-DISPLAY-S3": [0x08, 1, 170, 320],
  "T-DISPLAY-S3-AMOLED": [0x00, 0, 240, 536],
  "T-DISPLAY-S3-AMOLED-PLUS": [0x00, 0, 240, 536],
  "T-DISPLAY-S3-PRO": [0x48, 1, 222, 480],
  "T-EMBED": [0x08, 1, 170, 320],
  "T4-S3": [0x00, 0, 450, 600],
  "TFT-2.01-SPI": [0x48, 0, 240, 296],
  "WAVESHARE-1.83-V2": [0x00, 1, 240, 284],
  "WAVESHARE-4-TFT": [0x08, 1, 320, 480],
  "WAVESHARE-ESP32-C6-LCD-1.47": [0x08, 1, 172, 320],
  "WAVESHARE-ESP32-S3-GEEK": [0x08, 1, 135, 240],
  "WAVESHARE-ESP32-S3-TOUCH-AMOLED-1.64": [0x00, 0, 280, 456],
  "WAVESHARE-ESP32-S3-TOUCH-AMOLED-1.75": [0x00, 0, 466, 466],
  "WAVESHARE-ESP32-S3-TOUCH-AMOLED-2.16": [0x00, 0, 480, 480],
  "WAVESHARE-ESP32-S3-TOUCH-LCD-1.46": [0x00, 0, 412, 412],
  "WAVESHARE-ESP32-S3-TOUCH-LCD-3.49": [0x00, 0, 172, 640],
  "WAVESHARE-ESP32-S3-TOUCH-LCD-3.5B": [0x00, 0, 320, 480],
  "WT32-SC01-PLUS": [0x48, 1, 320, 480],
};
