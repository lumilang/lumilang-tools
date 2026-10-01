/* What lumilang/examples/_common.py shares that is not a command line: the knobs' touch and the state files' text. Pure.
 * The write-or-diff command line itself lives in ./node/harness.js, which may use fs and child processes. */
import { deepFreeze } from "./num.js";

/** A knob a finger covers turns by the angle travelled; its middle holds the value (UI-57). */
export const KNOB_TOUCH = deepFreeze({ mode: "relative", zone: { pad: "2mm", ring: { inner: "3.5mm" } } });

/**
 * A state or sequence file's text: two-space indent, a degree sign stays one character, a final newline.
 * (JSON has one number type: a reading Python wrote as `21.0` is `21` here.)
 * @param {*} obj
 * @returns {string}
 */
export const stateText = (obj) => `${JSON.stringify(obj, null, 2)}\n`;
