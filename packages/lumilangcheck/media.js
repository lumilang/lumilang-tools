/* Media sizes (UI-209): a named size range a host or a document defines, which a `when` names beside the size classes. */
import { mediaData } from "#data";

export const MEDIA_BOUNDS = ["min-width", "max-width", "min-height", "max-height"];
export const MEDIA_MAX = 8;
export const MEDIA_NAME = /^[a-z][a-z0-9-]{0,15}$/;
/** Every host's media sizes, by host name, in cascade order. */
export const HOST_MEDIA = Object.fromEntries(Object.entries(mediaData.hosts).map(([host, h]) => [host, h.sizes]));
/** The names any host defines; a `when` may name them and a document may not redefine them. */
export const HOST_MEDIA_NAMES = new Set(Object.values(HOST_MEDIA).flat().map((size) => size.name));
/** Widget sizes lumilangcheck draws a document at, each orientation one target: `{label, w, h, dpi}` in document pixels. */
export const WIDGET_TARGETS = mediaData.targets.widget.flatMap((t) => ["portrait", "landscape"].map((o) =>
  ({ label: `${t.label} ${o}`, w: t[o][0], h: t[o][1], dpi: mediaData.targets.dpi, host: "android-widget" })));

/** A bound in document pixels at `dpi`: a number, or `"Nmm"` (the engine compares in tenths of a millimetre). */
export function boundPixels(value, dpi) {
  if (typeof value === "number") return value;
  const mm = typeof value === "string" && /^\d+(\.\d+)?mm$/.test(value) ? Number(value.slice(0, -2)) : NaN;
  return (mm * dpi) / 25.4;
}

/** Whether a surface of `w` x `h` document pixels at `dpi` is inside every bound `size` states. */
export function mediaApplies(size, w, h, dpi) {
  return MEDIA_BOUNDS.every((bound) => {
    if (!(bound in size)) return true;
    const limit = boundPixels(size[bound], dpi), value = bound.endsWith("width") ? w : h;
    return bound.startsWith("min") ? value >= limit : value <= limit;
  });
}

/** The media names that apply, in cascade order: the host's in its order, then the document's as written. */
export function activeMedia(w, h, dpi, host, documentMedia) {
  const hostSizes = (host && HOST_MEDIA[host]) || [];
  const own = Object.entries(documentMedia && typeof documentMedia === "object" ? documentMedia : {}).map(([name, size]) => ({ ...size, name }));
  return [...hostSizes, ...own].filter((size) => mediaApplies(size, w, h, dpi)).map((size) => size.name);
}
