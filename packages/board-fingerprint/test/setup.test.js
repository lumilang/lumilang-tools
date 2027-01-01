// What the setup vectors only record, said as properties: the fit finds every wiring, the rules only edit the
// panel's fields and undo themselves, and the table covers every symptom a person can report.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as bs from "../setup.js";

const ALL = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ swap_xy: (n & 4) > 0, mirror_x: (n & 2) > 0, mirror_y: (n & 1) > 0 }));
const bit = (b) => (b ? 1 : 0);
const lineOf = (w, h, t) => `id=t bus=spi w=${w} h=${h} swap_xy=${bit(t.swap_xy)} mirror_x=${bit(t.mirror_x)} mirror_y=${bit(t.mirror_y)}`;

function pressed(w, h, target, round, wired, configured, raw) {
  const events = [2, 0, 3, 1].map((corner, i) => {
    const box = bs.cornerBox({ w, h, target, round }, corner);
    const r = bs.touchUnmap(wired, w, h, { x: box.x + (target >> 1) + i, y: box.y + (target >> 1) - i });
    const t = bs.touchMap(configured, w, h, r), m = { x: Math.min(Math.max(t.x, 0), w - 1), y: Math.min(Math.max(t.y, 0), h - 1) };
    return [i * 400, i * 400 + 300, i * 400 + 380, raw ? r.x : -1, raw ? r.y : -1, m.x, m.y, -1, corner, 0];
  });
  return { w, h, dpi: 160, target, round, rotation: 0, order: [2, 0, 3, 1], counters: { frames: 1, touch_samples: 4, touch_errors: 0 }, events, dropped: 0 };
}

test("map and unmap are inverses for every swap and mirror (HW-75: raw is the inverse transform of mapped)", () => {
  for (const t of ALL) for (const [w, h] of [[320, 240], [240, 320], [480, 480]])
    for (const p of [{ x: 0, y: 0 }, { x: 17, y: 203 }, { x: w, y: h }]) {
      assert.deepEqual(bs.touchUnmap(t, w, h, bs.touchMap(t, w, h, p)), p);
    }
});

// Without raw points the screen's clamp loses what the wrong swap put off a non-square screen, so only square glass.
test("the fit names the wiring, whatever the panel was configured to, from raw points or unmapped ones", () => {
  for (const [w, h, round] of [[320, 240, false], [240, 320, false], [240, 240, true], [480, 480, false]])
    for (const wired of ALL) for (const configured of ALL) for (const raw of w === h ? [true, false] : [true]) {
      const f = bs.fitTouch(pressed(w, h, 40, round, wired, configured, raw), lineOf(w, h, configured));
      const what = `${w}x${h} wired ${JSON.stringify(wired)} configured ${JSON.stringify(configured)} raw ${raw}`;
      assert.equal(f.ok, true, what);
      assert.deepEqual(f.transform, wired, what);
      assert.equal(f.hits, 4, what);
      const kinds = bs.evidenceObservations(pressed(w, h, 40, round, wired, configured, raw), lineOf(w, h, configured)).observations
        .filter((o) => o.origin === "derived").map((o) => o.kind);
      const want = [["swap_xy", "touch.swapped"], ["mirror_x", "touch.mirrored_x"], ["mirror_y", "touch.mirrored_y"]]
        .filter(([k]) => wired[k] !== configured[k]).map(([, kind]) => kind);
      assert.deepEqual(kinds, want, what);
      assert.equal(bs.checkObservations(bs.evidenceObservations(pressed(w, h, 40, round, wired, configured, raw)).observations).ok, true);
    }
});

test("every rule flips bool fields the panel has, and applying its answer twice returns the line", () => {
  const line = "id=t bus=spi w=240 h=320 bl_low=0 swap_xy=0 mirror_x=1 mirror_y=0 bgr=1 swap_bytes=0 invert=0";
  for (const r of bs.RULES) {
    for (const f of r.flip) assert.equal(bs.SETUP_FIELDS[f].kind, "bool", `${r.id}: ${f}`);
    assert.ok(bs.OBS_KINDS[r.kind][1].includes("user"), `${r.id} answers a kind a person reports`);
    const o = [{ kind: r.kind, value: r.value ?? true, origin: "user" }];
    const once = bs.nextLine(line, o);
    assert.deepEqual(once.rules, [r.id]);
    assert.equal(bs.nextLine(once.line, o).line, bs.normaliseLine(line), r.id);
  }
});

// @req SRV-80 - the CrowPanel 1.28 rotary's case: blue seen green, red blue, green red is a byte swap the line mends, alone or with the other colour flags.
test("colours named as a byte swap flip swap_bytes on spi, qspi and i80, with bgr and invert where those were named too, and nothing on rgb", () => {
  const line = "id=elecrow_crowpanel_128_rotary ctrl=GC9A01 bus=spi w=240 h=240 sig=10,11,-1,9,3,14,46 mirror_x=1 bgr=1 invert=1";
  const seen = (...kinds) => kinds.map((kind) => ({ kind, value: true, origin: "user" }));
  for (const extra of [[], ["colour.swapped"], ["colour.inverted"], ["colour.swapped", "colour.inverted"]]) {
    const next = bs.nextLine(line, seen("colour.byteswapped", ...extra));
    assert.ok(next.ok && next.line, extra.join("+"));
    assert.equal(bs.parseLine(next.line).fields.swap_bytes, "1", extra.join("+"));
    assert.equal(bs.parseLine(next.line).fields.bgr, extra.includes("colour.swapped") ? "0" : "1");
    assert.equal(bs.parseLine(next.line).fields.invert, extra.includes("colour.inverted") ? "0" : "1");
  }
  for (const bus of ["qspi", "i80"]) assert.ok(bs.nextLine(`id=a bus=${bus} w=240 h=240`, seen("colour.byteswapped")).flip.includes("swap_bytes"), bus);
  assert.equal(bs.nextLine("id=a bus=rgb w=480 h=480", seen("colour.byteswapped")).line, null);
});

test("every symptom a person can report has a rule, is blocked with a reason, or is knowingly without a rule", () => {
  const known = new Set(["screen.white", "screen.black", "backlight.on", "image.shifted", "image.partial", "touch.none"]);
  for (const [kind, [, origins]] of Object.entries(bs.OBS_KINDS)) {
    if (!origins.includes("user") || kind === "ok" || kind === "text") continue;
    const covered = bs.RULES.some((r) => r.kind === kind) || kind in bs.BLOCKED || known.has(kind) || (kind === "image.shape" && Object.keys(bs.SHAPES).length === 7);
    assert.ok(covered, kind);
  }
});

test("a normalised line is a fixed point, and its order does not depend on the input's", () => {
  const a = "invert=1 w=240 id=t mirror_x=0 h=240", b = "id=t h=240 w=240 mirror_x=0 invert=1";
  assert.equal(bs.normaliseLine(a), bs.normaliseLine(b));
  assert.equal(bs.normaliseLine(bs.normaliseLine(a)), bs.normaliseLine(a));
});

test("evidence from glass with non-square pixels states dpi_x and dpi_y and fits as without them (HW-95)", () => {
  const plain = pressed(1024, 600, 60, false, ALL[0], ALL[0], true), wide = { ...plain, dpi_x: 168.11, dpi_y: 176.18 };
  assert.deepEqual(bs.checkEvidence(wide), bs.checkEvidence(plain));
  assert.deepEqual(bs.fitTouch(wide, lineOf(1024, 600, ALL[0])), bs.fitTouch(plain, lineOf(1024, 600, ALL[0])));
  for (const bad of [-1, 2001, "168", true, null]) assert.deepEqual(bs.checkEvidence({ ...wide, dpi_x: bad }).errors, ["evidence.dpi_x:value"]);
});

const schema = JSON.parse(readFileSync(new URL("../setup_fields.json", import.meta.url), "utf8"));
const KINDS = ["str", "int", "bool", "list", "bus", "shape", "rgb", "epd", "rot", "path", "byte", "power", "outputs", "wake", "parts", "holds", "fit", "aspect", "pixel_by", "copy", "sense"];

test("every schema row is whole: a kind, a default of its length, its NVS keys, a capability and a need per bus (HW-149)", () => {
  assert.equal(new Set(schema.fields.map((row) => row.key)).size, schema.fields.length, "a key once");
  for (const row of schema.fields) {
    const what = row.key;
    assert.ok(KINDS.includes(row.kind), what);
    assert.ok(row.nvs.length > 0 && row.member && row.help, what);
    assert.ok(["confirm", "free"].includes(row.confirm), what);
    assert.ok(row.cap === "baseline" || row.cap === `setup_${row.key}` || (row.key === "tmosi" && row.cap === "setup_tsck"), `${what}: a key's capability is baseline or setup_<key>, and one name for the two that only work together`);
    for (const cap of Object.values(row.word_caps ?? {})) assert.match(cap, new RegExp(`^setup_${row.key}_[a-z]+$`), what);
    for (const word of Object.keys(row.word_caps ?? {})) assert.ok(row.words.includes(word), what);
    for (const need of typeof row.need === "string" ? [row.need] : Object.values(row.need)) assert.ok(["required", "expected", "optional"].includes(need), what);
    if (typeof row.need === "object") for (const bus of Object.keys(row.need)) assert.ok(bus === "*" || schema.buses.includes(bus), `${what}: ${bus}`);
    for (const bus of Object.keys(row.min ?? {})) assert.ok(schema.buses.includes(bus), what);
    if (row.kind === "str") assert.ok(row.size > 1, what);
    if (["list", "fit", "rgb"].includes(row.kind)) {
      assert.ok(row.count > 0, what);
      assert.equal(row.default.split(",").length, row.count, `${what}: the default has one item per slot`);
      if (row.kind === "list") assert.equal(row.nvs.length, row.count, `${what}: one NVS key per slot`);
    }
    if (row.words && row.default !== undefined && row.default !== "") assert.ok(row.words.includes(row.default), what);
  }
  assert.ok(schema.fields.every((row) => row.default !== undefined || schema.fields.some((other) => other.key === row.default_from)));
  for (const key of [...schema.derive.dmm.from, "dmm", ...schema.groups.size.any.flat(), ...schema.expect_with.flatMap((rule) => [...rule.when, ...rule.keys])])
    assert.ok(Object.hasOwn(bs.SETUP_FIELDS, key), key);
});

test("the schema holds the keys twins once refused: dsicopy, batt, sdio, rotby=ppa, out, wake and part", () => {
  for (const line of ["id=a dsicopy=ppa", "id=a batt=1,200,6,0", "id=a rotby=ppa", "id=a sdio=1,2,3,4,5,6,7", "id=a out=relay:40:1:restore", "id=a wake=act.g.5.l.u.od.c", "id=a part=ina226:touch:0x41:-:5000:1:2"]) assert.equal(bs.parseLine(line).ok, true, line);
  assert.deepEqual(bs.PIN_FIELDS, ["sig", "data", "tsda", "tscl", "trst", "tirq", "tcs", "tmiso", "tsck", "tmosi", "ispi", "keys", "expbus", "pwr", "sdio", "out", "wake", "part", "bsense", "colink", "knob"]);
});

test("tsck and tmosi are a touch chip's own SPI bus, whole or refused, on pins the chip has (HW-40)", () => {
  const line = "id=a tctrl=XPT2046 tcs=38", record = { 11: { c: "" }, 12: { c: "" }, 13: { c: "" }, 38: { c: "" }, 30: { c: "R" } };
  assert.equal(bs.parseLine(`${line} tmiso=13 tsck=12 tmosi=11`, record).ok, true);
  assert.deepEqual(bs.parseLine(`${line} tmiso=13 tsck=12`, record).errors, ["line.tmosi:required"]);
  assert.deepEqual(bs.parseLine(`${line} tmiso=13 tmosi=11`, record).errors, ["line.tsck:required"]);
  assert.deepEqual(bs.parseLine("id=a tsck=12 tmosi=11", record).errors, ["line.tmiso:required", "line.tcs:required"]);
  assert.deepEqual(bs.parseLine("tmosi=14").errors, ["line.id:required"], "a one-field correction names no more than its field");
  assert.deepEqual(bs.parseLine(`${line} tmiso=13 tsck=45 tmosi=30`, record).errors, ["line.tsck:pin_absent", "line.tmosi:pin_reserved"]);
  assert.deepEqual(bs.parseLine(`${line} tmiso=13 tsck=55 tmosi=11`).errors, ["line.tsck:value"]);
  assert.deepEqual(bs.lineRoles({ tsck: "12", tmosi: "11", tmiso: "13" }).map(({ role, out }) => [role, out]), [["touch_miso", false], ["touch_sck", true], ["touch_mosi", true]]);
});

test("colink is a coprocessor's UART, tx then rx, whose own pins may be reserved ones (HW-215)", () => {
  const record = { 19: { c: "R" }, 20: { c: "R" }, 21: { c: "" } };
  assert.equal(bs.parseLine("id=a colink=19,20", record).ok, true);
  assert.deepEqual(bs.parseLine("id=a tsda=19 colink=21,20", record).errors, ["line.tsda:pin_reserved"]);
  assert.deepEqual(bs.parseLine("id=a colink=19,20,21").errors, ["line.colink:value"]);
  assert.deepEqual(bs.lineRoles({ colink: "19,20" }), [{ field: "colink", role: "colink_tx", gpio: 19, out: true }, { field: "colink", role: "colink_rx", gpio: 20, out: false }]);
});

test("knob= is a rotary encoder: two GPIOs and the changes a click, asked about on the panel as keys= is, announced by setup_knob (HW-42)", () => {
  assert.equal(bs.parseLine("id=a knob=45,42,4 keys=41").ok, true);
  assert.equal(bs.parseLine("id=a knob=45,42").ok, true, "the changes a click may be left out");
  const record = { 41: { c: "" }, 42: { c: "" }, 45: { c: "" }, 30: { c: "R" } };
  assert.equal(bs.parseLine("id=a knob=45,42,4", record).ok, true, "the third number is no GPIO");
  assert.deepEqual(bs.parseLine("id=a knob=45,30,4", record).errors, ["line.knob:pin_reserved"]);
  assert.deepEqual(bs.parseLine("id=a knob=45,60", record).errors, ["line.knob:pin_absent"]);
  assert.deepEqual(bs.lineRoles({ knob: "45,42,4" }), [{ field: "knob", role: "knob_a", gpio: 45, out: false }, { field: "knob", role: "knob_b", gpio: 42, out: false }]);
  assert.deepEqual(bs.parseLine("id=a knob=45,42,4,1").errors, ["line.knob:value"]);
  assert.equal(bs.SETUP_FIELDS.knob.cap, "setup_knob");
  assert.equal(bs.SETUP_FIELDS.knob.confirm, "confirm");
});

test("light= is a light sensor on an ADC pin: six whole numbers, stored free, announced by setup_light (DEV-69)", () => {
  const row = bs.SETUP_FIELDS.light;
  assert.deepEqual([row.kind, row.count, row.confirm, row.cap, row.default], ["list", 6, "free", "setup_light", "-1,-1,-1,-1,-1,-1"]);
  for (const value of ["34,2,1000000,1000000,-1,-1", "3,1,10000,-1,21,0", "18,1,10000"]) assert.equal(bs.parseLine(`id=a light=${value}`).ok, true, value);
  for (const value of ["34,2,1000000,1000000,-1,-1,0", "34,photoresistor", "34,,2"])
    assert.deepEqual(bs.parseLine(`id=a light=${value}`).errors, ["line.light:value"], value);
  assert.equal(bs.normaliseLine("light=3,1,10000,-1,21,0 bsense=12:1 id=a"), "id=a bsense=12:1 light=3,1,10000,-1,21,0");
});

test("tswap_xy, tmirror_x and tmirror_y are touch-only bools the panel asks about, last in the line (HW-191)", () => {
  const keys = ["tswap_xy", "tmirror_x", "tmirror_y"];
  assert.deepEqual(Object.keys(bs.SETUP_FIELDS).slice(-3), keys);
  for (const key of keys) {
    const row = bs.SETUP_FIELDS[key];
    assert.deepEqual([row.kind, row.confirm, row.default], ["bool", "confirm", "0"], key);
    assert.equal(bs.parseLine(`id=a ${key}=1`).ok, true, key);
    assert.deepEqual(bs.parseLine(`id=a ${key}=2`).errors, [`line.${key}:value`], key);
  }
  assert.equal(bs.normaliseLine("tmirror_y=1 id=a tswap_xy=1"), "id=a tswap_xy=1 tmirror_y=1");
});

test("bsense= takes charging, external power and a fitted cell as a GPIO read at a level, the power monitor's current sign or -, and only a pin is a role (HW-183)", () => {
  for (const value of ["current_sign", "current_sign,current_sign", "0:0", "-,-,48:1", "12:1,current_sign,-"]) assert.equal(bs.parseLine(`id=a bsense=${value}`).ok, true, value);
  for (const value of ["", "-", "-,-,-", "49:1", "12:2", "12", "current", "CURRENT_SIGN", "012:1", "12:1,", ",12:1", "-,-,-,12:1", "12:1;13:0"])
    assert.deepEqual(bs.parseLine(`id=a bsense=${value}`).errors, ["line.bsense:value"], value);
  assert.deepEqual(bs.lineRoles(bs.parseLine("id=a bsense=current_sign,current_sign,12:0").fields), [{ field: "bsense", role: "present", gpio: 12, out: false }]);
});

test("part= takes an INA226 with its shunt, orientation and cells, a clock, a VEML7700 and an ICM-42607-P with no values, one of each, and refuses the value whole on any fault (HW-172, PWR-8, DEV-43, DEV-51, DEV-44)", () => {
  for (const value of ["ina226:touch:0x41:-:5000:1:2", "ina226:touch:0x40:7:100000:0:1", "ina226:touch:0x41:-:5000:1:2,rx8130:touch:0x32:-", "pcf85063:touch:0x51:-",
    "pcf8563:touch:0x51:8", "pcf85063:touch:0x51:48,ina226:touch:0x41:48:9999999:-1:8", "veml7700:touch:0x10:-",
    "ina226:touch:0x41:-:5000:1:2,rx8130:touch:0x32:-,veml7700:touch:0x10:-", "icm42670:touch:0x68:-", "veml7700:touch:0x10:-,icm42670:touch:0x69:3",
    "cores3bl:touch:0x34:-", "ws206pwr:touch:0x34:-,pcf85063:touch:0x51:-"]) assert.equal(bs.parseLine(`id=a part=${value}`).ok, true, value);
  for (const value of ["", "ina226:touch:0x41:-", "ina226:touch:0x41:-:0:1:2", "ina226:touch:0x41:-:5000:2:2", "ina226:touch:0x41:-:5000:1:9",
    "ina219:touch:0x41:-:5000:1:2", "ina226:spi:0x41:-:5000:1:2", "ina226:touch:0x78:-:5000:1:2", "ina226:touch:0x41:49:5000:1:2",
    "ina226:touch:0x40:-:5000:1:2,ina226:touch:0x41:-:5000:1:2", "rx8130:touch:0x32:-:1", "rx8130:touch:0x32", "rx8130x:touch:0x32:-", "rx8130:touch:0x78:-",
    "rx8130:touch:0x32:-,pcf85063:touch:0x51:-", "rx8130:touch:0x32:-,rx8130:touch:0x33:-", "rx8130:touch:0x41:-,ina226:touch:0x41:-:5000:1:2",
    "ina226:touch:0x51:-:5000:1:2,pcf8563:touch:0X51:-", "veml7700:touch:0x10:-:1", "veml7700:touch:0x10", "veml7700:touch:0x10:-,veml7700:touch:0x11:-",
    "veml7700:touch:0x32:-,rx8130:touch:0x32:-", "icm42670:touch:0x68:-:1", "icm42670:touch:0x68:-,icm42670:touch:0x69:-",
    "icm42670:touch:0x10:-,veml7700:touch:0x10:-",
    "cores3bl:touch:0x34:-,ws206pwr:12.11:0x34:-", "cores3bl:touch:0x34:-:1"]) assert.deepEqual(bs.parseLine(`id=a part=${value}`).errors, ["line.part:value"], value);
  assert.deepEqual(bs.lineRoles(bs.parseLine("id=a part=ina226:touch:0x41:7:5000:1:2,pcf85063:touch:0x51:9").fields),
    [{ field: "part", role: "part0", gpio: 7, out: false }, { field: "part", role: "part1", gpio: 9, out: false }]);
});

test("part= names a bus of the part's own pins as sda.scl and a BMI270 as the motion sensor, refusing one pin for both lines (HW-172, DEV-44)", () => {
  for (const value of ["veml7700:19.20:0x10:-", "bmi270:touch:0x68:-", "rx8130:touch:0x32:-,veml7700:0.48:0x32:-,bmi270:48.0:0x32:7",
    "ina226:19.20:0x41:-:5000:1:2,pcf8563:19.20:0x51:-"]) assert.equal(bs.parseLine(`id=a part=${value}`).ok, true, value);
  for (const value of ["veml7700:19:0x10:-", "veml7700:19.:0x10:-", "veml7700:19.19:0x10:-", "veml7700:19.49:0x10:-", "veml7700:019.20:0x10:-",
    "veml7700:19.20.21:0x10:-", "veml7700:19.20:0x10:-,rx8130:19.20:0x10:-", "bmi270:touch:0x68:-:1", "bmi270:touch:0x68:-,bmi270:touch:0x69:-"])
    assert.deepEqual(bs.parseLine(`id=a part=${value}`).errors, ["line.part:value"], value);
  assert.deepEqual(bs.lineRoles(bs.parseLine("id=a part=veml7700:19.20:0x10:7").fields),
    [{ field: "part", role: "part0", gpio: 7, out: false }, { field: "part", role: "part0_sda", gpio: 19, out: true }, { field: "part", role: "part0_scl", gpio: 20, out: true }]);
  const pins = Object.fromEntries([...Array(49).keys()].map((gpio) => [String(gpio), { c: gpio === 20 ? "R" : "" }]));
  assert.deepEqual(bs.parseLine("id=a part=veml7700:19.20:0x10:-", pins).errors, ["line.part:pin_reserved"]);
});

test("a composed line parses, is its own normal form, and its seal counts its bytes (HW-147)", () => {
  const cases = JSON.parse(readFileSync(new URL("../vectors/compose_line.json", import.meta.url), "utf8")).cases.filter((c) => c.out.compose.ok);
  assert.ok(cases.length > 10);
  for (const c of cases) {
    const line = c.out.compose.line;
    assert.equal(bs.normaliseLine(line), line, c.name);
    assert.deepEqual(bs.composeLine(bs.parseLine(line).fields).line, line, c.name);
    assert.ok(line.length <= bs.BODY_MAX, c.name);
    assert.equal(c.out.sealed, `len=${line.length} ${line}`, c.name);
    if ("wmm" in bs.parseLine(line).fields) assert.ok("dmm" in bs.parseLine(line).fields, `${c.name}: a stated size carries dmm`);
  }
});
