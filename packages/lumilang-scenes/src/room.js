/* The room scenes' shared contract: state keys, verbs, sample states and scene paint. Ported from lumilang/examples/_room.py.
 *
 * room_scene, room_iso and room_pixel draw one room differently and are driven alike. A tap reports
 * `{"verb": "light.toggle", "from": "ceiling", "value": 0|1}` (the node's id is the entity); a drag's release reports its key,
 * `{"verb": "cover.set", "from": "blind.position", "value": N}`. Pure. */
import { deepFreeze } from "./num.js";

/** Node ids: the entity each drawn part stands for. */
export const CEILING = "ceiling", LAMP = "lamp", BLIND = "blind", TV = "tv";
export const ON = { [CEILING]: "ceiling.on", [LAMP]: "lamp.on", [TV]: "tv.playing" };
export const BRIGHTNESS = "ceiling.level"; // 0-100 brightness; a key the panel writes is at most 15 bytes
export const POSITION = "blind.position"; // 0-100, 100 fully open
export const DAYLIGHT = "sun.up"; // 1 day, 0 night: what the window shows
export const VERB = { [CEILING]: "light.toggle", [LAMP]: "light.toggle", [BLIND]: "cover.toggle", [TV]: "media.toggle" };
export const SET = { [BRIGHTNESS]: "light.set", [POSITION]: "cover.set" };

/**
 * A room's state, every key.
 * @param {{ceiling?: number, brightness?: number, position?: number, lamp?: number, tv?: number, sun?: number}} [o]
 * @returns {Record<string, number>}
 */
export function state({ ceiling = 0, brightness = 70, position = 100, lamp = 0, tv = 0, sun = 1 } = {}) {
  return {
    [ON[CEILING]]: ceiling, [BRIGHTNESS]: brightness, [POSITION]: position,
    [ON[LAMP]]: lamp, [ON[TV]]: tv, [DAYLIGHT]: sun,
  };
}

export const SCENES = deepFreeze({
  day: state({ position: 80, sun: 1 }),
  night: state({ ceiling: 1, brightness: 60, position: 0, lamp: 1, tv: 1, sun: 0 }),
  all_off: state({ position: 0, sun: 0 }),
  all_on: state({ ceiling: 1, brightness: 100, position: 100, lamp: 1, tv: 1, sun: 1 }),
});

/** `{"<name>-<scene>.state.json": state}` for the harness's extra files. @param {string} name */
export function extra(name) {
  return Object.fromEntries(Object.entries(SCENES).map(([k, v]) => [`${name}-${k}.state.json`, v]));
}

/** A `when` that drops a node on boards of `sizeClass`. @param {string} sizeClass */
export const hides = (sizeClass) => ({ [sizeClass]: { hidden: true } });

/** Paint: each scene part a theme token, so a room follows the seed and mode. */
export const PAINT = deepFreeze({
  wall: "surface-1", ceiling: "surface-2", floor: "surface-2", wood: "surface-3",
  sofa: "accent-container", sky_day: "cool", sky_night: "bg", fabric: "shade", lit: "light",
});

/** A target drawn by the scene under it: a transparent box whose press shows, grown to a finger's width round a small part. */
export const HIT = deepFreeze({
  "background-color": "fg", "background-opacity": 0, "border-width": 0, "border-radius": "1.5mm",
  while: [{ state: "pressed", "background-opacity": 16, duration: [0, 120] }],
});
