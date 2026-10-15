// Pin repairs for a board whose trial failed, proposed from corpus peers (boards with the same display controller, bus and size):
// which pin classes a repair may change (as one unit from one peer, never a pin spliced from two), the pins it never targets, and
// what the trial would drive for the consent card. Also the touch controllers peers use, most common first. Proposing only:
// nothing is driven here. python/board_repair.py is its twin; vectors/repair_candidates.json and touch_controller_order.json.
// @req SRV-36 @req SRV-38

import { partsNamed } from "./device.js";
import { RISKY_STRAPS } from "./index.js";
import { USB_PINS } from "./rail.js";
import { agreement, inventoryFromRecord } from "./rank.js";

const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const isPin = (value) => Number.isInteger(value) && value >= 0;
const valueAt = (value, path) => path.split(".").reduce((node, key) => (isObject(node) ? node[key] : undefined), value);
const pinAt = (board, path) => (isPin(valueAt(board, path)) ? valueAt(board, path) : -1);

/** obs/1 observations that point at a class: the kind, and where given the exact value or a count of at least `min`. */
const TOUCH_SYMPTOMS = Object.freeze([{ kind: "touch.none" }, { kind: "touch.answering", value: false }, { kind: "touch.errors", min: 1 }, { kind: "touch.samples", value: 0 }]);
const LIGHT_SYMPTOMS = Object.freeze([{ kind: "backlight.off" }, { kind: "screen.blank" }, { kind: "screen.black" }]);
const CONTROL_SYMPTOMS = Object.freeze([{ kind: "screen.blank" }, { kind: "screen.white" }, { kind: "screen.black" }, { kind: "panel.init_errors", min: 1 }, { kind: "panel.flush_errors", min: 1 }]);

/**
 * The pin classes a repair may change. Each is one unit read whole from one peer: `roles` are the setup line's
 * pin roles (setup.js PIN_ROLES) with the corpus path each reads, `flags` the non-pin roles that travel with them, `needs` the roles
 * a peer must state, `shared` the display pin a role may equal (a touch on the display's SPI bus). Display data and sync pins, power
 * enables and anything not listed are never changed by a repair.
 */
export const REPAIR_CLASSES = Object.freeze([
  { class: "touch", touch: "i2c", symptoms: TOUCH_SYMPTOMS, needs: ["touch_sda", "touch_scl"],
    roles: { touch_sda: "touch.sda", touch_scl: "touch.scl", touch_rst: "touch.rst", touch_int: "touch.int" }, flags: {} },
  { class: "touch", touch: "spi", symptoms: TOUCH_SYMPTOMS, needs: ["touch_cs"],
    roles: { touch_cs: "touch.cs", touch_miso: "touch.miso", touch_int: "touch.int" }, flags: {}, shared: { touch_miso: "pins.miso" } },
  { class: "backlight", symptoms: LIGHT_SYMPTOMS, needs: ["bl"], roles: { bl: "pins.backlight" }, flags: { bl_low: "backlight_active" } },
  { class: "display_control", buses: ["spi", "i80"], symptoms: CONTROL_SYMPTOMS, needs: ["dc"],
    roles: { rst: "pins.rst", dc: "pins.dc", cs: "pins.cs" }, flags: {} },
]);

/** Roles the panel only reads: a repair's trial does not drive them. */
const READ_ROLES = new Set(["touch_int", "touch_miso"]);
const range = (first, last) => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
/** Pins no repair targets, even one a board file already uses: SPI flash and console UART per chip (PSRAM and the rest come from the record's reserved class). */
export const NEVER_TARGET = Object.freeze({
  flash: Object.freeze({ ESP32: range(6, 11), "ESP32-S2": range(26, 32), "ESP32-S3": range(26, 32), "ESP32-C3": range(12, 17) }),
  console: Object.freeze({ ESP32: [1, 3], "ESP32-S2": [43, 44], "ESP32-S3": [43, 44], "ESP32-C3": [20, 21], "ESP32-C6": [16, 17] }),
});
/** The record's pin states a repair never drives, and the scan outcomes that contradict a declared touch pair (DEC-133). */
const UNSAFE_STATES = ["reserved", "unusable", "busy", "owned", "none"];
const CONTRADICTING_OUTCOMES = ["clamped", "reserved"];
/** Corpus sections whose integers are another device's or the display's GPIOs; an expander's pin is not one. */
const DEVICE_PATHS = ["pins", "touch", "i2c", "power_enable", "sd", "buttons", "leds", "audio", "battery", "sensors", "radio", "other", "camera",
  "microphone", "coprocessor", "rtc", "pmic.int", "reserved", "unknown_roles", "usb"];

const chipName = (name) => String(name ?? "").toUpperCase().replace(/^ESP32S/, "ESP32-S").replace(/^ESP32C/, "ESP32-C").replace(/^ESP32P/, "ESP32-P");
const controllersOf = (board) => [].concat(board?.panel?.controller ?? []).map((name) => String(name).toUpperCase());
const sizeOf = (board) => [board?.panel?.width, board?.panel?.height];
const sameSize = (left, right) => [left, right].every((size) => size.every((side) => Number.isInteger(side) && side > 0)) && ((left[0] === right[0] && left[1] === right[1]) || (left[0] === right[1] && left[1] === right[0]));
const namesOf = (board) => [board?.id, ...(Array.isArray(board?.aliases) ? board.aliases : [])].filter((name) => typeof name === "string").map((name) => name.toLowerCase());
const touchKind = (touch) => touch?.bus ?? (isPin(touch?.sda) ? "i2c" : null);

/**
 * The corpus boards sharing `board`'s display controller, bus and size (either way round), never the board itself or an alias of it,
 * in corpus order. With `chip`, only boards that state the same chip: a GPIO number names another pin on other silicon.
 * @param {any} board
 * @param {any} corpus
 * @param {string | null} [chip]
 */
export function peersOf(board, corpus, chip = null) {
  const controllers = controllersOf(board), own = namesOf(board);
  if (!controllers.length || !board?.panel?.bus) return [];
  return (Array.isArray(corpus?.boards) ? corpus.boards : []).filter((peer) => peer !== board
    && !namesOf(peer).some((name) => own.includes(name)) && peer.panel?.bus === board.panel.bus && sameSize(sizeOf(peer), sizeOf(board))
    && controllersOf(peer).some((name) => controllers.includes(name)) && (!chip || chipName(peer.mcu) === chip));
}

/** The touch controller families a name gives, each once; a part the table does not know is its upper-cased name. */
const familiesOf = (name) => {
  const known = partsNamed(name).filter((part) => part.role === "touch").map((part) => part.family);
  return known.length ? known : [String(name ?? "").trim().toUpperCase()].filter(Boolean);
};

/**
 * The touch controllers the peers of `board` use, most peers first, then by name -> [{controller, bus, peers}]: families only, no pins
 * or addresses; a peer that names two ("GT911 or TT21100") counts for both. Empty for a board with no peers.
 * @param {any} board
 * @param {any} corpus
 */
export function touchControllerOrder(board, corpus) {
  const by = new Map();
  for (const peer of peersOf(board, corpus))
    for (const controller of familiesOf(peer.touch?.controller)) {
      const entry = by.get(controller) ?? { controller, bus: peer.touch.bus ?? "i2c", peers: [] };
      entry.peers.push(peer.id);
      by.set(controller, entry);
    }
  return [...by.values()].map((entry) => ({ ...entry, peers: entry.peers.sort() }))
    .sort((left, right) => right.peers.length - left.peers.length || (left.controller < right.controller ? -1 : left.controller > right.controller ? 1 : 0));
}

const matches = (symptom, observation) => isObject(observation) && observation.kind === symptom.kind
  && (!("value" in symptom) || observation.value === symptom.value) && (!("min" in symptom) || (Number.isInteger(observation.value) && observation.value >= symptom.min));

/** Every GPIO the board file gives the display or another device, apart from the corpus paths `own` that the unit changes -> Map gpio -> section. */
function claimedPins(board, own) {
  const touch = board?.touch, claimed = new Map();
  const walk = (value, path, section) => {
    if (isPin(value)) {
      if (!own.includes(path) && !claimed.has(value)) claimed.set(value, section);
    } else if (Array.isArray(value)) {
      for (const item of value) if (!(isObject(item) && "expander" in item)) walk(item, path, section);
    } else if (isObject(value)) {
      if (path === "i2c" && value.sda === touch?.sda && value.scl === touch?.scl) return;
      for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`, section);
    }
  };
  for (const path of DEVICE_PATHS) walk(valueAt(board, path), path, path.split(".")[0]);
  return claimed;
}

/** `board`'s values for a class: its pin roles in table order, then its flags (backlight polarity is 1 when the board says low). */
const unitOf = (board, repairClass) => [...Object.values(repairClass.roles).map((path) => pinAt(board, path)), ...Object.values(repairClass.flags).map((path) => (valueAt(board, path) === "low" ? 1 : 0))];

/** Why a pin is never a target, or null: flash, console, and unless `inherited` (the board file has it in that role, or it is the display's pin a role may share) a boot strap or native USB. */
function fixedRefusal(pin, inherited, context) {
  const { chip, con } = context;
  if ((NEVER_TARGET.flash[chip] ?? []).includes(pin)) return "flash";
  if ((NEVER_TARGET.console[chip] ?? []).includes(pin)) return "console";
  if (inherited) return null;
  if ((RISKY_STRAPS[chip] ?? []).includes(pin)) return "a boot strap";
  return (USB_PINS[chip] ?? []).includes(pin) && con?.u0 !== true ? "native USB" : null;
}

/** Why the board file or the record rules a pin out, or null: another device's pin (not the display's shared one), a pin the record did not measure or measured unsafe. */
function declaredRefusal(pin, shared, context) {
  const { inventory, claimed } = context, state = inventory.pins[String(pin)]?.state;
  if (claimed.has(pin) && !shared) return `claimed by ${claimed.get(pin)}`;
  if (state === undefined) return "not in the record";
  return UNSAFE_STATES.includes(state) ? `measured ${state}` : null;
}

/** Why an I2C pair may not be tried, or null: the file would contradict the record (agreement/1: a part answered elsewhere, a pin unmeasured, the pair scanned clean), or the pair scanned clamped or reserved. */
function pairRefusal(to, inventory) {
  const contradiction = agreement(inventory, { touch: to.slice(0, 4) }).contradictions[0], [sda, scl] = to;
  if (contradiction) return contradiction.why;
  return inventory.i2c.some((scan) => CONTRADICTING_OUTCOMES.includes(scan.outcome) && [scan.sda, scan.scl].includes(sda) && [scan.sda, scan.scl].includes(scl)) ? "the pair measured clamped or reserved" : null;
}

/** Why a unit may not be tried, or null: a pin used twice, a pin refused, or an I2C pair the scans contradict. */
function refusal(repairClass, from, to, context) {
  const roles = Object.keys(repairClass.roles), pins = to.slice(0, roles.length).filter((pin) => pin >= 0);
  if (new Set(pins).size !== pins.length) return "a pin used twice";
  for (const [index, role] of roles.entries()) {
    const pin = to[index], shared = pin === pinAt(context.board, repairClass.shared?.[role] ?? "");
    const why = pin >= 0 ? fixedRefusal(pin, shared || pin === from[index], context) ?? declaredRefusal(pin, shared, context) : null;
    if (why) return `${role} ${pin}: ${why}`;
  }
  return repairClass.touch === "i2c" ? pairRefusal(to, context.inventory) : null;
}

const compare = (left, right) => { for (const [index, value] of left.entries()) if (value !== right[index]) return value - right[index]; return 0; };
const unique = (pins) => [...new Set(pins)].sort((left, right) => left - right);

/** Whether the symptoms and the board's own display and touch bus make this class worth proposing. */
function applies(repairClass, board, symptoms) {
  const kind = touchKind(board.touch);
  return (Array.isArray(symptoms) ? symptoms : []).some((seen) => repairClass.symptoms.some((symptom) => matches(symptom, seen)))
    && (!repairClass.buses || repairClass.buses.includes(board.panel.bus)) && (!repairClass.touch || !kind || kind === repairClass.touch);
}

/** A peer whose touch is on the class's bus, not on a bus of its own the setup line cannot name, with a controller of the board's family where the board names one. */
function peerFits(repairClass, board, peer) {
  if (!repairClass.touch) return true;
  if (touchKind(peer.touch) !== repairClass.touch || peer.touch.separate_spi_bus) return false;
  return !board.touch?.controller || familiesOf(board.touch.controller).some((name) => familiesOf(peer.touch.controller).includes(name));
}

/** The peers' units that state what the class needs and differ from the board's pins -> [{to, ids}], one per distinct unit. */
function peerUnits(repairClass, board, peers, from) {
  const roles = Object.keys(repairClass.roles), units = new Map();
  for (const peer of peers.filter((candidate) => peerFits(repairClass, board, candidate))) {
    const to = unitOf(peer, repairClass);
    if (!repairClass.needs.every((role) => to[roles.indexOf(role)] >= 0) || compare(to.slice(0, roles.length), from.slice(0, roles.length)) === 0) continue;
    units.set(to.join(), { to, ids: [...(units.get(to.join())?.ids ?? []), peer.id] });
  }
  return [...units.values()];
}

/** The sentence that says who wires the unit and how. */
function whyOf(repairClass, board, ids, fields, to) {
  const display = `${controllersOf(board).join("/")} ${board.panel.bus} ${board.panel.width}x${board.panel.height}`;
  const wired = fields.map((field, index) => `${field} ${to[index]}`).join(", ");
  return `${ids.length} board${ids.length === 1 ? "" : "s"} with the same ${display} display wire the ${repairClass.class.replace("_", " ")} as ${wired}`;
}

/** One candidate: the unit's change, its GPIOs, those the trial drives, and the peers that wire it. */
function candidateOf(repairClass, board, { to, ids }, from) {
  const roles = Object.keys(repairClass.roles), fields = [...roles, ...Object.keys(repairClass.flags)], pins = to.slice(0, roles.length);
  return {
    change: { field: fields, from, to },
    pins: unique(pins.filter((pin) => pin >= 0)),
    why: whyOf(repairClass, board, ids, fields, to),
    class: repairClass.class,
    peers: ids.sort(),
    drives: unique(roles.flatMap((role, index) => (!READ_ROLES.has(role) && pins[index] >= 0 ? [pins[index]] : []))),
  };
}

/**
 * Pin repairs for `board` after `symptoms` (obs/1 observations), from its `corpus` peers on the chip `record` measured (`lines`: the probe's
 * console lines) -> [{change: {field, from, to}, pins, why, class, peers, drives}], most peers first. `change` is a whole unit: setup-line
 * pin roles (`bl_low` among them) with the board's values and the peer's, -1 for none; `pins` its GPIOs; `drives` those the trial drives,
 * for the consent card. No peers, no symptom that names a class, or a unit equal to the board's gives none. A unit is dropped when it has
 * a pin the table never targets, one the board file gives the display or another device, one the record measured reserved, a touch pair
 * the measurement contradicts, or a pin twice.
 * @param {any} record a fingerprint record or null
 * @param {any} board the corpus board the person chose
 * @param {any[]} symptoms
 * @param {any} corpus
 * @param {any[]} [lines]
 */
export function repairCandidates(record, board, symptoms, corpus, lines = []) {
  const chip = chipName(record?.chip ?? board?.mcu);
  const peers = chip ? peersOf(board, corpus, chip) : [];
  if (!peers.length) return [];
  const inventory = inventoryFromRecord(record ?? null, {}, lines), found = [];
  for (const [rank, repairClass] of REPAIR_CLASSES.entries()) {
    if (!applies(repairClass, board, symptoms)) continue;
    const from = unitOf(board, repairClass);
    const context = { chip, board, con: record?.con ?? null, inventory, claimed: claimedPins(board, Object.values(repairClass.roles)) };
    for (const unit of peerUnits(repairClass, board, peers, from))
      if (!refusal(repairClass, from, unit.to, context)) found.push({ rank, key: unit.to, candidate: candidateOf(repairClass, board, unit, from) });
  }
  return found.sort((left, right) => right.candidate.peers.length - left.candidate.peers.length || left.rank - right.rank || compare(left.key, right.key)).map((entry) => entry.candidate);
}
