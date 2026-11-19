/* A PNG writer for the contact sheets and `lumilang-icons render --out x.png`: 8-bit grey or RGB, stored by zlib. Not in the bundle. */
import { deflateSync } from "node:zlib";

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

/** A PNG (Buffer) of `w` by `h` pixels; `channels` is 1 (grey) or 3 (RGB), `pixels` the rows, top first. */
export function png(w, h, channels, pixels) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = channels === 1 ? 0 : 2;
  const rows = Buffer.alloc((w * channels + 1) * h);
  for (let y = 0; y < h; y++) {
    rows[y * (w * channels + 1)] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset + y * w * channels, w * channels).copy(rows, y * (w * channels + 1) + 1);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
