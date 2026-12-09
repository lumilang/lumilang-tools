/* Media sizes (UI-209): the shared vectors, the refusal of an undefined name and of a variant past its media size. `node packages/lumilangcheck/test_media.mjs` */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { check } from "./lumilangcheck.js";
import { activeMedia } from "./media.js";

const vectors = JSON.parse(readFileSync(new URL("./media_vectors.json", import.meta.url), "utf8"));
for (const c of vectors.cases) assert.deepEqual(activeMedia(c.surface[0], c.surface[1], c.dpi, c.host, c.media), c.active, c.label);

const doc = (when, media, extra = {}) => ({ lumilang: 1, id: "m", ...(media ? { media } : {}), root: { type: "col", id: "r", width: "fill", height: "fill", children: [
  { type: "label", id: "a", text: "x", ...extra, when }, { type: "label", id: "b", text: "y" }] } });
const media = (d, opts) => check(d, opts).filter((f) => f.rule === "media");
const errors = (d, opts) => media(d, opts).filter((f) => f.severity === "error").map((f) => f.message);

assert.deepEqual(errors(doc({ compact: { hidden: true }, narrow: { hidden: true } })), [], "a size class and a host media size need no definition");
assert.deepEqual(errors(doc({ tiny: { hidden: true } }, { tiny: { "max-width": 120 } })), [], "a document media size");
assert.match(errors(doc({ nrrow: { hidden: true } }))[0], /`when.nrrow` names no size class/, "an undefined name is refused");
assert.match(media(doc({ nrrow: { hidden: true } }))[0].fix, /narrow/, "with the nearest name");
assert.match(errors(doc({ tiny: { width: 200 } }, { tiny: { "max-width": 120 } }))[0], /200 px wide \(width\), past tiny's max-width of 120/, "a variant past its media size is refused");
assert.match(errors(doc({ narrow: { "min-width": 300 } }))[0], /past narrow's max-width of 249/, "a host media size bounds its variants too");
assert.deepEqual(errors(doc({ tiny: { width: 120 } }, { tiny: { "max-width": 120 } })), [], "a variant at the bound fits");
assert.match(errors(doc({}, { compact: { "max-width": 1 } }))[0], /takes a name the format or a host already defines/);
assert.match(errors(doc({}, { width: { "max-width": 1 } }))[0], /takes a name the format/);
assert.match(errors(doc({}, { odd: { "min-width": 300, "max-width": 200 } }))[0], /min-width 300 above its max-width 200/);
assert.ok(check(doc({}, { odd: {} })).some((f) => f.rule === "schema"), "a media size states a bound");
assert.ok(check(doc({}, { flat: { "max-width": 0 } })).some((f) => f.rule === "schema"), "a bound is at least 1 px: the engine reads 0 as open");

/* Targets: a widget document whose two siblings both hide when narrow leaves 1x1 empty. */
const both = { type: "col", id: "r", width: "fill", height: "fill", children: [
  { type: "label", id: "a", text: "x", when: { narrow: { hidden: true } } }, { type: "label", id: "b", text: "y", when: { narrow: { hidden: true } } }] };
assert.ok(media({ lumilang: 1, id: "e", root: both }).some((f) => f.severity === "warning" && /nothing in this col shows at widget-1x1 portrait/.test(f.message)));
const nowhere = media({ lumilang: 1, id: "n", media: { huge: { "min-width": 2000 } }, root: { type: "col", id: "r", children: [{ type: "label", id: "a", text: "x", when: { huge: { hidden: true }, short: { hidden: true } } }] } });
assert.ok(nowhere.some((f) => /the media size 'huge' applies at none of/.test(f.message)));
const manifest = { lumilang: 1, panel: { w: 320, h: 240, dpi: 150, shape: "rect" }, classes: ["compact", "landscape"], features: [] };
assert.ok(media(doc({ tiny: { hidden: true } }, { tiny: { "max-width": 120 } }), { manifest }).some((f) => /does not announce `media`/.test(f.message)), "old firmware shows the base layout");
console.log("test_media: ok");
