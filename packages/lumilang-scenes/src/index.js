/* @lumilang/scenes: pure generators for LumiLang example documents, and the registry that lists them.
 * Nothing exported here reads a clock, a file, the network or the environment; the Node-only command line is ./node/harness.js. */
export { GENERATORS, find, run } from "./registry.js";
export { ParamError, resolveCtx, resolveParams, schemaProblems } from "./params.js";
export { MAX_NOTE, NoteError, ROLES, checkNotes, countNodes, note } from "./notes.js";
export { KNOB_TOUCH, stateText } from "./common.js";
export { classRefs, classUses, tidy } from "./classes.js";
export { fmtG, pyRound, rng } from "./num.js";
export * as components from "./components.js";
export * as meter from "./meter.js";
export * as room from "./room.js";
export * as house from "./house.js";
export * as meadow from "./meadow.js";
