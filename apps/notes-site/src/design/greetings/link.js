// A greeting card in an address: `#card=<which card>.<payload>`. The payload is bytes as base64url: the format's number,
// the wish (its length, then UTF-8), the number of strokes, then each stroke: its pen, its number of points, the first
// point and the steps from each point to the next. Lengths are whole units of the picture, which is 1000 x 1000.
//
// Everything here is a format that sent links are in: INKS and SIZES may grow at their ends, and must not change order.
// No DOM, so Node reads it too (scripts/site.test.mjs).
import { simplifyPath } from "@n-uf/doodl/shapes";

/** The pens. Their place in the list is what a link says. (Room for eight.) */
export const INKS = [
  { name: "White", color: "#ffffff" },
  { name: "Yellow", color: "#ffd23f" },
  { name: "Orange", color: "#ff8a3d" },
  { name: "Red", color: "#ee3b46" },
  { name: "Green", color: "#36c275" },
  { name: "Blue", color: "#5b8cff" },
  { name: "Coal", color: "#23264d" },
];
/** How wide they draw, in units of the picture. (Room for four.) */
export const SIZES = [
  { name: "Fine", width: 8 },
  { name: "Medium", width: 18 },
  { name: "Broad", width: 42 },
];

/** Chat and mail programs cut long links: Telegram's messages end at 4,096 characters, others at about 8,000. */
export const GOOD_LINK = 4000;
export const MAX_LINK = 8000;
/** The longest wish, in characters: two lines of a card. */
export const MAX_WORDS = 60;

const FORMAT = 1;
/** How far a line may be off when the link gets too long: at first by nothing that is seen, at most by a pixel of a phone. */
const LOOSER = [1.2, 2, 3];
/** (What a chat put behind the link, a full stop or a bracket, is not a part of it.) */
const KEY = /^#card=([a-z]+)\.([\w-]*)/;

/**
 * @typedef {{ ink: number, size: number, points: readonly { x: number, y: number }[], pressures?: readonly number[] }} Stroke
 * @typedef {{ card: string, words: string, strokes: readonly Stroke[] }} Card
 */

/** @param {Card} card */
function pack({ words, strokes }, off) {
  const out = [FORMAT];
  const put = (n) => { while (n > 127) { out.push((n & 127) | 128); n >>>= 7; } out.push(n); };
  const step = (n) => put(n < 0 ? -2 * n - 1 : 2 * n);
  const text = new TextEncoder().encode(words);
  put(text.length); out.push(...text); put(strokes.length);
  for (const { ink, size, points, pressures: pressed } of strokes) {
    // (A pen that was pressed more here and less there keeps its points: each one has its own width.)
    const pressures = pressed?.some((pressure) => pressure !== pressed[0]) ? pressed : undefined;
    const kept = (pressures ? points : simplifyPath(points, off)).map(({ x, y }) => [Math.round(x), Math.round(y)]);
    out.push(ink | (size << 3) | (pressures ? 32 : 0)); put(kept.length);
    let last = [0, 0];
    kept.forEach(([x, y], i) => { step(x - last[0]); step(y - last[1]); last = [x, y]; if (pressures) out.push(Math.round(Math.min(Math.max(pressures[i], 0), 1) * 100)); });
  }
  let binary = ""; for (const byte of out) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The card's whole address. Lines are kept a little more loosely when that brings a long link under GOOD_LINK.
 * @param {Card} card @param {string} page the address of its page @returns {{ url: string, fits: "well" | "long" | "no" }}
 */
export function writeLink(card, page) {
  let url = "";
  for (const off of LOOSER) { url = `${page}#card=${card.card}.${pack(card, off)}`; if (url.length <= GOOD_LINK) return { url, fits: "well" }; }
  return { url, fits: url.length <= MAX_LINK ? "long" : "no" };
}

/**
 * What an address has in it, or `undefined`: no card. Of a link that was cut off it gives what is there, with `whole: false`.
 * @param {string} hash @returns {(Card & { whole: boolean }) | undefined}
 */
export function readLink(hash) {
  const [, card, payload] = KEY.exec(hash) ?? [];
  if (!card) return undefined;
  /** @type {Stroke[]} */ const strokes = [];
  let words = "", at = 0;
  try {
    // (Four characters are three bytes. One that is left over is none, and `atob` would refuse all of them for it.)
    const base64 = payload.length % 4 === 1 ? payload.slice(0, -1) : payload;
    const bytes = Uint8Array.from(atob(base64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const byte = () => { if (at >= bytes.length) throw new RangeError("the link ends here"); return bytes[at++]; };
    const take = () => { let n = 0, by = 0, b; do { b = byte(); n |= (b & 127) << by; by += 7; } while (b & 128 && by < 28); return n; };
    const step = () => { const n = take(); return n & 1 ? -(n + 1) / 2 : n / 2; };
    if (byte() !== FORMAT) return { card, words, strokes, whole: false };
    const length = take(), text = bytes.slice(at, at + length); at += length;
    words = new TextDecoder().decode(text).slice(0, MAX_WORDS);
    for (let left = take(); left > 0; left--) {
      const pen = byte(), ink = pen & 7, size = (pen >> 3) & 3, pressed = !!(pen & 32), points = [], pressures = [];
      if (!INKS[ink] || !SIZES[size]) throw new RangeError("a pen of a newer card");
      let x = 0, y = 0;
      try { for (let n = take(); n > 0; n--) { x += step(); y += step(); const pressure = pressed ? Math.min(byte() / 100, 1) : 0; points.push({ x, y }); if (pressed) pressures.push(pressure); } }
      finally { if (points.length) strokes.push({ ink, size, points, ...(pressed && { pressures }) }); }
    }
    return { card, words, strokes, whole: true };
  } catch { return { card, words, strokes, whole: false }; }
}
