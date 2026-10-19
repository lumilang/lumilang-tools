// What answered on which I2C pair, as evidence for or against a reference-corpus board (display-fleet
// boards/reference/board-corpus.json): the probe's `i2cscan` records, its stage-2 `i2c` hits and a record's `i2c`
// section read into one list of scans, each board's parts placed on its pairs, and a score per board. Ranking only:
// no line is invented and nothing is refused here. python/board_device.py is its twin; vectors/device_evidence.json.
// @req SRV-36

import I2C_PARTS from "./i2c_parts.json" with { type: "json" };

export const DEVICE_VERSION = "device/1";

/**
 * Integer weights, so both languages add the same. A touch part where the board puts it outweighs a pair; an answer of
 * another touch part on the board's touch pair outweighs silence there, which counts least (a CST816 sleeps until
 * reset, a GT911 may sit on 0x14, a rail may be off).
 */
export const DEVICE_WEIGHT = Object.freeze({ PAIR: 2, TOUCH: 3, PART: 1, IDENTITY: 1, ADDRESS: 3, ELSEWHERE: 2, SILENT: 1 });

const range = (first, last) => Array.from({ length: last - first + 1 }, (_, offset) => (first + offset).toString(16).padStart(2, "0"));

/**
 * Parts by family: name prefixes as the corpus and setup lines write them, the role, and the 7-bit addresses from the
 * datasheets. A name token takes the first family one of whose prefixes it starts with, so PCA9554A comes before PCA9554.
 */
export const PARTS = Object.freeze([
  { family: "GT911", role: "touch", prefixes: ["GT9", "GT1151"], addresses: ["14", "5d"] },
  { family: "FT5x06", role: "touch", prefixes: ["FT3", "FT5", "FT6"], addresses: ["38"] },
  { family: "CST816", role: "touch", prefixes: ["CST816", "CST820", "CST716"], addresses: ["15"] },
  { family: "CST328", role: "touch", prefixes: ["CST328"], addresses: ["1a"] },
  { family: "CST226", role: "touch", prefixes: ["CST226"], addresses: ["5a"] },
  { family: "TT21100", role: "touch", prefixes: ["TT21100"], addresses: ["24"] },
  { family: "CHSC6x", role: "touch", prefixes: ["CHSC6"], addresses: ["2e"] },
  { family: "GSL", role: "touch", prefixes: ["GSL"], addresses: ["40"] },
  { family: "ST7123", role: "touch", prefixes: ["ST7123"], addresses: ["55"] },
  { family: "AXS15231", role: "touch", prefixes: ["AXS15231"], addresses: ["3b"] },
  { family: "PCA9554A", role: "expander", prefixes: ["PCA9554A"], addresses: range(0x38, 0x3f) },
  { family: "PCA9554", role: "expander", prefixes: ["PCA9554", "TCA9554", "PCA9555", "TCA9555", "XL9535", "XL9555"], addresses: range(0x20, 0x27) },
  { family: "TCA6408", role: "expander", prefixes: ["TCA6408"], addresses: ["20", "21"] },
  { family: "AW9523", role: "expander", prefixes: ["AW9523"], addresses: range(0x58, 0x5b) },
  { family: "CH422G", role: "expander", prefixes: ["CH422G"], addresses: ["23", "24", "26", "38"] },
  { family: "PI4IOE5V6408", role: "expander", prefixes: ["PI4IOE5V6408"], addresses: ["43", "44"] },
  { family: "AXP192", role: "pmic", prefixes: ["AXP192", "AXP2101"], addresses: ["34"] },
  { family: "AXP202", role: "pmic", prefixes: ["AXP202"], addresses: ["35"] },
  { family: "PCF8563", role: "rtc", prefixes: ["PCF8563", "BM8563", "PCF85063"], addresses: ["51"] },
  { family: "RX8130", role: "rtc", prefixes: ["RX8130"], addresses: ["32"] },
  { family: "DS3231", role: "rtc", prefixes: ["DS3231", "DS1307"], addresses: ["68"] },
  { family: "ES8311", role: "codec", prefixes: ["ES8311"], addresses: ["18", "19"] },
  { family: "ES7210", role: "codec", prefixes: ["ES7210"], addresses: range(0x40, 0x43) },
  { family: "ES8388", role: "codec", prefixes: ["ES8388"], addresses: ["10", "11"] },
  { family: "BMI270", role: "imu", prefixes: ["BMI270", "BMI160", "ICM42670", "MPU6050", "MPU6886"], addresses: ["68", "69"] },
  { family: "QMI8658", role: "imu", prefixes: ["QMI8658"], addresses: ["6a", "6b"] },
  { family: "MAG3110", role: "sensor", prefixes: ["MAG3110"], addresses: ["0e"] },
  { family: "AHT", role: "sensor", prefixes: ["AHT"], addresses: ["38"] },
  { family: "BH1750", role: "sensor", prefixes: ["BH1750"], addresses: ["23", "5c"] },
  { family: "HTS221", role: "sensor", prefixes: ["HTS221"], addresses: ["5f"] },
]);
/** Every address a touch part answers at: one of these on a pair the board does not explain is another board's touch. */
export const TOUCH_ADDRESSES = Object.freeze([...new Set(PARTS.filter((part) => part.role === "touch").flatMap((part) => part.addresses))].sort());
/** An expander a register read named ("PCA9554 defaults", "TCA9555 defaults", "AW9523", "CH422G"). */
const EXPANDER_IDENTITY = /^(PCA9554|TCA9555|AW9523|CH422G)\b/;
const GOODIX = ["14", "5d"];
/** Touch identity reads from i2c_parts.json's sourced rows: a text read names its part anywhere, a byte only at the row's addresses. */
const TOUCH_IDENTITY = Object.freeze(Object.fromEntries(I2C_PARTS.parts.filter((row) => row.class === "touch" && row.id?.kind)
  .flatMap((row) => row.id.reads.flatMap((read) => (row.id.text ? [read] : row.addresses.map((address) => `${address}:${read}`))
    .map((key) => [key, partsNamed(row.part)[0]?.family ?? row.part])))));

/** The family an identity read at `address` names, or null. */
export function identityFamily(address, text) {
  const known = [text, `${address}:${text}`].find((key) => Object.hasOwn(TOUCH_IDENTITY, key));
  return known ? TOUCH_IDENTITY[known] : partsNamed(text)[0]?.family ?? null;
}

/**
 * The families a part name names, each once, in name order: "GT911 or TT21100" names two.
 * @param {unknown} name
 */
export function partsNamed(name) {
  const out = [];
  for (const token of String(name ?? "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean)) {
    const part = PARTS.find((candidate) => candidate.prefixes.some((prefix) => token.startsWith(prefix)));
    if (part && !out.includes(part)) out.push(part);
  }
  return out;
}

/**
 * "0x5D", "0x5d" or "5d" -> "5d"; anything else null.
 * @param {unknown} text
 * @returns {string | null}
 */
export function addressOf(text) {
  const match = /^(?:0x)?([0-9a-f]{1,2})$/i.exec(String(text ?? "").trim());
  return match ? match[1].toLowerCase().padStart(2, "0") : null;
}

const isPin = (value) => Number.isInteger(value) && value >= 0;
const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
/** {address: name} with each address normalised; keys that are not an address are dropped. */
const identities = (value) => Object.fromEntries((isObject(value) ? Object.entries(value) : []).filter(([address]) => addressOf(address))
  .map(([address, name]) => [addressOf(address), String(name)]).sort());
const pairKey = (sda, scl) => `${sda}/${scl}`;

/** Which of two scans of one pair is kept: ok, more addresses, more rail tests tried, then its text, so arrival never decides. */
const scanWeight = (scan) => [scan.outcome === "ok" ? 1 : 0, scan.a.length, scan.tried.length, [scan.outcome, scan.a, Object.entries(scan.id).sort().join(";"), scan.tried, scan.seen ?? []].join("|")];
const outweighs = (scan, known) => {
  const mine = scanWeight(scan), theirs = scanWeight(known), deciding = mine.findIndex((part, place) => part !== theirs[place]);
  return deciding >= 0 && mine[deciding] > theirs[deciding];
};

/**
 * The probe's I2C records as scans, one per pair, by sda then scl -> [{sda, scl, outcome, a, id, source, tried}]:
 * of the `i2cscan` lines of a pair the one with the most evidence wins whatever the order they arrive in (an ok scan, then the
 * more addresses, then the more rail tests tried before it; addresses confirmed and acked, `id` the confirmed names), else its stage-2 `i2c` hits
 * (asked twice), else the record's `i2c` entry. `a` is ascending two-digit hex as a record writes it; `tried` the rail
 * tests (reset, power, expander) that ran on the pair before that scan; `seen` (only on an `implausible` scan that listed any) the unconfirmed addresses
 * of a dense bus, never in `a` (SRV-90).
 * @param {any[] | null | undefined} lines
 * @param {any} [record]
 * @returns {{sda: number, scl: number, outcome: string, a: string[], id: Record<string, string>, source: string, tried: string[], seen?: string[]}[]}
 */
export function i2cScans(lines, record = null) {
  const scans = new Map(), tried = new Map();
  const triedOn = (sda, scl, kind) => {
    const key = pairKey(sda, scl);
    tried.set(key, [...new Set([...(tried.get(key) ?? []), kind])].sort());
  };
  for (const line of lines ?? []) {
    if (!isObject(line)) continue;
    if (line.t === "i2cscan" && isPin(line.sda) && isPin(line.scl)) {
      const id = identities(line.confirmed);
      const acked = (Array.isArray(line.acked_only) ? line.acked_only : []).map(addressOf).filter(Boolean);
      const seen = line.outcome === "implausible" && Array.isArray(line.seen) ? [...new Set(line.seen.map(addressOf).filter(Boolean))].sort() : [];
      const scan = { sda: line.sda, scl: line.scl, outcome: String(line.outcome ?? "unknown"),
        a: [...new Set([...Object.keys(id), ...acked])].sort(), id, source: "i2cscan", tried: tried.get(pairKey(line.sda, line.scl)) ?? [], ...(seen.length ? { seen } : {}) };
      const known = scans.get(pairKey(line.sda, line.scl));
      if (!known || known.source !== "i2cscan" || outweighs(scan, known)) scans.set(pairKey(line.sda, line.scl), scan);
    } else if (line.t === "i2c" && isPin(line.sda) && isPin(line.scl) && addressOf(line.addr) && line.confirmed !== false) {
      const key = pairKey(line.sda, line.scl), known = scans.get(key);
      if (known && known.source !== "i2c") continue;
      const scan = known ?? { sda: line.sda, scl: line.scl, outcome: "ok", a: [], id: {}, source: "i2c", tried: [] };
      scan.a = [...new Set([...scan.a, addressOf(line.addr)])].sort();
      scans.set(key, scan);
    } else if (line.t === "touch_reset" && isPin(line.sda) && isPin(line.scl)) {
      triedOn(line.sda, line.scl, "reset");
    } else if ((line.t === "step" || line.t === "expander_step") && Array.isArray(line.pairs)) {
      for (const pair of line.pairs) if (Array.isArray(pair) && isPin(pair[0]) && isPin(pair[1])) triedOn(pair[0], pair[1], line.t === "step" ? "power" : "expander");
    }
  }
  for (const entry of Array.isArray(record?.i2c) ? record.i2c : []) {
    if (!isPin(entry?.sda) || !isPin(entry?.scl) || scans.has(pairKey(entry.sda, entry.scl))) continue;
    const a = (Array.isArray(entry.a) ? entry.a : []).map(addressOf).filter(Boolean);
    const id = identities(entry.id);
    scans.set(pairKey(entry.sda, entry.scl), { sda: entry.sda, scl: entry.scl, outcome: "ok", a: [...new Set(a)].sort(), id, source: "record", tried: [] });
  }
  return [...scans.values()].sort((one, other) => one.sda - other.sda || one.scl - other.scl);
}

/** An address the scan names as an expander by a register read. */
const confirmedExpander = (scan, address) => EXPANDER_IDENTITY.test(scan.id[address] ?? "");

/** Chosen from all scans, never by arrival: an address only a touch part uses before a shared one (0x38), then i2cscan, stage 2, record, then the lower sda and scl. */
function chosenScanWhere(scans, accepts) {
  const certain = (scan) => scan.a.some((address) => classifyAnswer(address, scan.id?.[address]) === "touch");
  const sources = ["i2cscan", "i2c", "record"];
  const [first] = (scans ?? []).filter((scan) => scan.outcome === "ok" && accepts(scan))
    .sort((one, other) => +certain(other) - +certain(one) || sources.indexOf(one.source) - sources.indexOf(other.source) || one.sda - other.sda || one.scl - other.scl);
  return first ? { sda: first.sda, scl: first.scl } : null;
}

/**
 * The pair a touch part answered on -> {sda, scl} or null: an address a touch part uses answered and no register read named it an
 * expander. A bus with only an expander, an RTC or a PMU on it is not a touch bus.
 * @param {any[] | null | undefined} scans
 * @returns {{sda: number, scl: number} | null}
 */
export function touchBus(scans) {
  return chosenScanWhere(scans, (scan) => scan.a.some((address) => TOUCH_ADDRESSES.includes(address) && !confirmedExpander(scan, address)));
}

/** An identity text the table names for a part: equal to a read, or a read followed by a space ("PCA9554 defaults"). */
const readsMatch = (reads, identity) => reads.some((read) => identity === read || identity.startsWith(`${read} `));

/**
 * What answered at `address` (two-digit hex) given the identity read there, if any (i2c_parts.json) -> "touch", "peripheral",
 * "ambiguous" (parts of both classes use the address and no identity names one) or "unknown" (no part in the table).
 * @param {string} address
 * @param {unknown} [identity]
 * @returns {"touch" | "peripheral" | "ambiguous" | "unknown"}
 */
export function classifyAnswer(address, identity = null) {
  const rows = I2C_PARTS.parts.filter((row) => row.addresses.includes(address));
  const named = identity ? rows.find((row) => row.id && readsMatch(row.id.reads, String(identity))) : null;
  if (named) return named.class;
  const classes = new Set(rows.map((row) => row.class));
  return classes.size === 0 ? "unknown" : classes.size === 1 ? [...classes][0] : "ambiguous";
}

/**
 * The pair a touch part answered on, judged by classifyAnswer(): an address touch and other parts share (0x38) counts only
 * when an identity read names the touch part -> {sda, scl} or null.
 * @param {any[] | null | undefined} scans
 * @returns {{sda: number, scl: number} | null}
 */
export function touchAnswerBus(scans) {
  return chosenScanWhere(scans, (scan) => scan.a.some((address) => classifyAnswer(address, scan.id?.[address]) === "touch"));
}

/** A corpus board's I2C pairs: its buses and its touch pair. */
function boardPairs(board) {
  const out = [];
  for (const bus of Array.isArray(board?.i2c) ? board.i2c : []) if (isPin(bus?.sda) && isPin(bus?.scl)) out.push(pairKey(bus.sda, bus.scl));
  const touch = board?.touch;
  if (touch && touch.bus !== "spi" && isPin(touch.sda) && isPin(touch.scl)) out.push(pairKey(touch.sda, touch.scl));
  return [...new Set(out)];
}

/** One part a board places: its pair ("sda/scl", or null where the board says only that it has one), role and addresses. */
function placed(pair, name, address, role) {
  const parts = partsNamed(name), stated = addressOf(address);
  const addresses = stated ? (GOODIX.includes(stated) && parts.some((part) => part.family === "GT911") ? GOODIX : [stated])
    : [...new Set(parts.flatMap((part) => part.addresses))].sort();
  const roles = parts.map((part) => part.role);
  return { pair, name: String(name ?? ""), families: parts.map((part) => part.family), role: role ?? roles[0] ?? "unknown", addresses };
}

/**
 * Every I2C part a corpus board names, placed on a pair: the touch controller, `i2c[].devices`, `expanders`, and a PMU,
 * RTC, codec or sensor where the board names its part or address, each once. A part without a bus of its own sits on the
 * board's only bus, else on none in particular (pair null).
 * @param {any} board
 */
export function boardParts(board) {
  const buses = Array.isArray(board?.i2c) ? board.i2c.filter((bus) => isPin(bus?.sda) && isPin(bus?.scl)) : [];
  const only = buses.length === 1 ? pairKey(buses[0].sda, buses[0].scl) : null;
  const byName = (name) => {
    const bus = buses.find((candidate) => candidate.name === name || (candidate.also_named ?? []).includes(name));
    return bus ? pairKey(bus.sda, bus.scl) : only;
  };
  const out = [];
  const touch = board?.touch;
  let touchPair = null;
  if (touch && touch.bus !== "spi" && (touch.controller || touch.addr)) {
    touchPair = isPin(touch.sda) && isPin(touch.scl) ? pairKey(touch.sda, touch.scl) : byName("touch") ?? byName("touch_bus");
    out.push(placed(touchPair, touch.controller, touch.addr, "touch"));
  }
  for (const bus of buses)
    for (const device of Array.isArray(bus.devices) ? bus.devices : []) {
      const pair = pairKey(bus.sda, bus.scl);
      if (device?.role === "touch" && pair === touchPair) continue;
      out.push(placed(pair, device?.chip, device?.addr, device?.role));
    }
  for (const expander of Array.isArray(board?.expanders) ? board.expanders : [])
    out.push(placed(expander?.bus ? byName(expander.bus) : only, expander?.chip, expander?.addr, "expander"));
  const others = [["pmic", board?.pmic], ["rtc", board?.rtc], ["codec", board?.audio && { chip: board.audio.codec }],
    ...(Array.isArray(board?.sensors) ? board.sensors.map((sensor) => [sensor?.kind ?? "sensor", sensor]) : [])];
  for (const [role, part] of others) {
    const name = part?.chip ?? part?.name;
    if (!part || (!partsNamed(name).length && !addressOf(part.addr))) continue;
    out.push(placed(part.bus ? byName(part.bus) : only, name, part.addr, role));
  }
  const seen = new Set();
  return out.filter((part) => {
    const key = `${part.pair}|${part.families.join(",")}|${part.addresses.join(",")}`;
    return part.addresses.length && !seen.has(key) && !!seen.add(key);
  });
}

/** Why a silent touch pair says nothing yet, or null: a reset, a supply or an expander the rail step has not tried on it. */
function silenceExcused(board, pair, tried) {
  const touch = board?.touch ?? {};
  const bus = (Array.isArray(board?.i2c) ? board.i2c : []).find((candidate) => pairKey(candidate?.sda, candidate?.scl) === pair);
  const feeds = (powers) => String(powers ?? "").split(",").some((word) => ["display", "touch", "i2c", "board", "peripherals"].includes(word.trim()));
  const viaExpander = (Array.isArray(board?.expanders) ? board.expanders : []).some((expander) => expander?.roles?.touch_rst)
    || !!board?.pmic?.roles?.touch_rst;
  if (isPin(touch.rst) && !tried.includes("reset")) return "a touch reset";
  if (((bus?.powered_by ?? []).length || (board?.power_enable ?? []).some((enable) => feeds(enable?.powers))) && !tried.includes("power")) return "a supply";
  if (viaExpander && !tried.includes("expander")) return "a reset behind an expander";
  return null;
}

/**
 * The scans against one corpus board -> {version, board, score, agree, contradict, unknown, why}. agree: a pair the board
 * uses answered (PAIR), its touch part (TOUCH) or another part it names (PART) answered where it puts it, an identity read
 * agrees (IDENTITY). contradict: another touch part answered on its touch pair (ADDRESS), a touch part answered on a pair it
 * does not use while its touch is elsewhere or on SPI (ELSEWHERE), its touch pair scanned clean with nothing left to wake it
 * (SILENT). A refused or failed scan, and silence the rail step may still lift, are unknown. score = agree - contradict;
 * `why` lists each term as "term sda/scl[ address]".
 * @param {any[] | null | undefined} scans
 * @param {any} board
 * @returns {{version: string, board: string | null, score: number, agree: number, contradict: number, unknown: number, why: string[]}}
 */
export function deviceEvidence(scans, board) {
  const weight = DEVICE_WEIGHT, pairs = boardPairs(board), parts = boardParts(board);
  const touch = parts.find((part) => part.role === "touch" && part.pair) ?? null;
  const spiTouch = board?.touch?.bus === "spi";
  let agree = 0, contradict = 0, unknown = 0;
  const why = [];
  const note = (term, pair, address = null) => why.push(`${term} ${pair}${address ? ` ${address}` : ""}`);
  for (const scan of scans ?? []) {
    const pair = pairKey(scan.sda, scan.scl), claimed = pairs.includes(pair);
    if (scan.outcome !== "ok") {
      if (claimed) { unknown++; note(`unknown:${scan.outcome}`, pair); }
      continue;
    }
    if (!scan.a.length) {
      if (touch?.pair !== pair) continue;
      const excuse = silenceExcused(board, pair, scan.tried ?? []);
      if (excuse) { unknown++; note("unknown:silent", pair); }
      else { contradict += weight.SILENT; note("silent", pair); }
      continue;
    }
    const here = parts.filter((part) => part.pair === pair || (part.pair === null && (claimed || !pairs.length)));
    if (claimed) { agree += weight.PAIR; note("pair", pair); }
    const explained = new Set();
    for (const part of here) {
      const hit = scan.a.filter((address) => part.addresses.includes(address));
      if (!hit.length) continue;
      hit.forEach((address) => explained.add(address));
      agree += part.role === "touch" ? weight.TOUCH : weight.PART;
      note(part.role === "touch" ? "touch" : "part", pair, hit[0]);
      if (hit.some((address) => scan.id[address] && part.families.includes(identityFamily(address, scan.id[address])))) {
        agree += weight.IDENTITY;
        note("identity", pair, hit[0]);
      }
    }
    const foreign = scan.a.filter((address) => TOUCH_ADDRESSES.includes(address) && !explained.has(address) && !confirmedExpander(scan, address));
    if (touch?.pair === pair && !touch.addresses.some((address) => scan.a.includes(address))) {
      if (foreign.length) { contradict += weight.ADDRESS; note("address", pair, foreign[0]); }
      else { unknown++; note("unknown:touch_absent", pair); }
    } else if (foreign.length && !claimed && (touch?.pair || spiTouch)) {
      contradict += weight.ELSEWHERE;
      note("elsewhere", pair, foreign[0]);
    }
  }
  return { version: DEVICE_VERSION, board: board?.id ?? null, score: agree - contradict, agree, contradict, unknown, why };
}

/**
 * The corpus's parts by address -> {"5d": {families, boards}}: which part an answer at that address could be (a family
 * whose datasheet address it is, else every family a board names there), and which corpus boards place a part there.
 * @param {any} corpus
 * @returns {Record<string, {families: string[], boards: string[]}>}
 */
export function addressTable(corpus) {
  const table = {};
  for (const board of corpus?.boards ?? [])
    for (const part of boardParts(board))
      for (const address of part.addresses) {
        const entry = table[address] ?? (table[address] = { families: [], boards: [] });
        const fitting = part.families.filter((family) => PARTS.find((known) => known.family === family).addresses.includes(address));
        for (const family of fitting.length ? fitting : part.families) if (!entry.families.includes(family)) entry.families.push(family);
        if (!entry.boards.includes(board.id)) entry.boards.push(board.id);
      }
  return Object.fromEntries(Object.keys(table).sort().map((address) => [address, { families: table[address].families.sort(), boards: table[address].boards.sort() }]));
}
