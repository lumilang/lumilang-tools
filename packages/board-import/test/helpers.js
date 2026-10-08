import { readFileSync } from "node:fs";
import { importBoard } from "../src/index.js";

export const fixture = (p) => readFileSync(new URL(`./fixtures/${p}`, import.meta.url), "utf8");
export const imp = (p, opts) => importBoard(fixture(p), opts);

/** The facts that make two descriptions the same wiring: bus, size, every pin. */
export function wiring(board) {
  const p = board.panel, t = board.touch || { pins: {} };
  return { interface: p.interface, width: p.width, height: p.height, pins: p.pins, touch: t.pins };
}
