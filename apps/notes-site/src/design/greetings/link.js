// A greeting card in an address: `#card=<which card>.<payload>`. The payload is bytes as base64url:
//
//   the format's number · the paper's colour · the wish · the typed name · the drawn signature · what is on the picture
//
// A text is its length and its UTF-8. The signature is a number of strokes and the strokes; the picture is a number of
// things and the things, from the lowest up: strokes, stickers and texts, told apart by the two upper bits of their first
// byte. Lengths are whole units of the picture, which is 1000 x 1000 (the signature's field: 1000 x 460), and a point is
// the step from the point before it. The words come first, so a link that was cut off still has them.
//
// A card that answers one has that one behind it: `#card=<which card>.<payload>.<which card>.<payload>`; a page from
// before there were answers takes it for what a chat put behind the link. `#back=<which card>.<payload>` is the desk of
// who answers that card, and not a card itself.
//
// A payload has a `/` after every RUN characters, which says nothing: iPhones and Macs take a text for a link only up to
// some 300 letters and digits in a row, and the friend would get the page without the card. The first links have none.
//
// Everything here is a format that sent links are in: INKS, SIZES and PAPERS, and STICKERS in stickers.js, may grow at
// their ends, and must not change order. No DOM, so Node reads it too (scripts/site.test.mjs).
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
/** The colours of the plain card. The first place is the card's own. `seam`: of the stitches near its edge; `isLight`: white is not seen on it. */
export const PAPERS = [
  { name: "The card’s own" },
  { name: "Pine", color: "#0f5a45", seam: "#6cc09e" },
  { name: "Berry", color: "#a8202c", seam: "#f08e8e" },
  { name: "Night", color: "#1d2370", seam: "#8d97ec" },
  { name: "Violet", color: "#3b1f78", seam: "#9a7be0" },
  { name: "Teal", color: "#1b7083", seam: "#8fd3dd" },
  { name: "Gold", color: "#eba923", seam: "#fff0bd", isLight: true },
  { name: "Rose", color: "#d95c8a", seam: "#ffd0e0" },
  { name: "Snow", color: "#ffffff", seam: "#c3c8dc", isLight: true },
];

/** Chat and mail programs cut long links: Telegram's messages end at 4,096 characters, others at about 8,000. */
export const GOOD_LINK = 4000;
export const MAX_LINK = 8000;
/** The longest run of letters and digits in a link. (Apple's link detector ends the link at a run of some 300.) */
export const RUN = 64;
/** The longest wish, name and text on the picture, in characters. */
export const MAX_WORDS = 60;
export const MAX_NAME = 24;
export const MAX_TEXT = 60;

/** (1 was tried before the pages were out; no link of it was sent.) */
const FORMAT = 2;
/** How far a line may be off when the link gets too long: at first by nothing that is seen, at most by a pixel of a phone. */
const LOOSER = [1.2, 2, 3];
/** (What a chat put behind the link, a full stop or a bracket, is not a part of it.) */
const KEY = /^#(?:card|back)=([a-z]+)\.([\w/-]*)(?:\.([a-z]+)\.([\w/-]+))?/;
const STICKER = 64, TEXT = 128, PRESSED = 32;

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ ink: number, size: number, points: readonly Point[], pressures?: readonly number[] }} Stroke
 * @typedef {{ art: number, x: number, y: number, width: number, turn: number }} Sticker its middle, and its turn in degrees
 * @typedef {{ text: string, ink: number, x: number, y: number, size: number, wrap: number, turn: number }} Text where it begins, the letters' size, and the width it breaks at (0: none)
 * @typedef {Stroke | Sticker | Text} Thing
 * @typedef {{ card: string, paper?: number, words?: string, name?: string, sign?: readonly Stroke[], things?: readonly Thing[], to?: Card }} Card `to`: the card that it answers
 */

/** @param {Card} card */
function pack({ paper = 0, words = "", name = "", sign = [], things = [] }, off) {
  const out = [FORMAT, paper];
  const put = (n) => { n = Math.max(0, Math.round(n)); while (n > 127) { out.push((n & 127) | 128); n >>>= 7; } out.push(n); };
  const step = (n) => put(n < 0 ? -2 * n - 1 : 2 * n);
  const text = (value) => { const bytes = new TextEncoder().encode(value); put(bytes.length); out.push(...bytes); };
  const turn = (degrees) => put(((Math.round(degrees) % 360) + 360) % 360);
  const stroke = ({ ink, size, points, pressures: pressed }) => {
    // (A pen that was pressed more here and less there keeps its points: each one has its own width.)
    const pressures = pressed?.some((pressure) => pressure !== pressed[0]) ? pressed : undefined;
    const kept = (pressures ? points : simplifyPath(points, off)).map(({ x, y }) => [Math.round(x), Math.round(y)]);
    out.push(ink | (size << 3) | (pressures ? PRESSED : 0)); put(kept.length);
    let last = [0, 0];
    kept.forEach(([x, y], i) => { step(x - last[0]); step(y - last[1]); last = [x, y]; if (pressures) out.push(Math.round(Math.min(Math.max(pressures[i], 0), 1) * 100)); });
  };
  text(words); text(name); put(sign.length); sign.forEach(stroke); put(things.length);
  for (const thing of things) {
    if ("points" in thing) { stroke(thing); continue; }
    if ("art" in thing) { out.push(STICKER); put(thing.art); step(Math.round(thing.x)); step(Math.round(thing.y)); put(thing.width); turn(thing.turn); continue; }
    out.push(TEXT | thing.ink); text(thing.text); step(Math.round(thing.x)); step(Math.round(thing.y)); put(thing.size); put(Math.ceil(thing.wrap)); turn(thing.turn);
  }
  let binary = ""; for (const byte of out) binary += String.fromCharCode(byte);
  const payload = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), runs = [];
  for (let at = 0; at < payload.length; at += RUN) runs.push(payload.slice(at, at + RUN));
  return runs.join("/");
}

/**
 * The card's whole address. Lines are kept a little more loosely when that brings a long link under GOOD_LINK.
 * @param {Card} card @param {string} page the address of its page @returns {{ url: string, fits: "well" | "long" | "no" }}
 */
export function writeLink(card, page) {
  let url = "";
  for (const off of LOOSER) { url = `${page}#card=${card.card}.${pack(card, off)}${card.to ? `.${card.to.card}.${pack(card.to, off)}` : ""}`; if (url.length <= GOOD_LINK) return { url, fits: "well" }; }
  return { url, fits: url.length <= MAX_LINK ? "long" : "no" };
}

/** The address of the desk where `card` is answered. @param {Card} card @param {string} page */
export const backTo = (card, page) => writeLink({ ...card, to: undefined }, page).url.replace("#card=", "#back=");

/**
 * What an address has in it, or `undefined`: no card. Of a link that was cut off it gives what is there, with `whole: false`.
 * @param {string} hash @returns {(Required<Omit<Card, "to">> & { whole: boolean, to?: Card }) | undefined}
 */
export function readLink(hash) {
  const [, card, payload, first, theirs] = KEY.exec(hash) ?? [];
  if (!card) return undefined;
  // (Whole or not at all: a half of the other card says nothing, and words that a chat put there are none.)
  const { whole, ...to } = first ? unpack(first, theirs) : { whole: false };
  return { ...unpack(card, payload), ...(whole && { to: /** @type {Card} */ (to) }) };
}

/** @param {string} card @param {string} runs its payload, with or without a `/` between the runs */
function unpack(card, runs) {
  const payload = runs.replaceAll("/", "");
  const came = { card, paper: 0, words: "", name: "", sign: /** @type {Stroke[]} */ ([]), things: /** @type {Thing[]} */ ([]), whole: false };
  let at = 0;
  try {
    // (Four characters are three bytes. One that is left over is none, and `atob` would refuse all of them for it.)
    const base64 = payload.length % 4 === 1 ? payload.slice(0, -1) : payload;
    const bytes = Uint8Array.from(atob(base64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const byte = () => { if (at >= bytes.length) throw new RangeError("the link ends here"); return bytes[at++]; };
    const take = () => { let n = 0, by = 0, b; do { b = byte(); n |= (b & 127) << by; by += 7; } while (b & 128 && by < 28); return n; };
    const step = () => { const n = take(); return n & 1 ? -(n + 1) / 2 : n / 2; };
    const text = (max) => { const length = take(), part = bytes.slice(at, at + length); at += length; return [...new TextDecoder().decode(part)].slice(0, max).join(""); };
    /** A stroke goes into the list also when the link ends in it, with the points that came. */
    const stroke = (pen, into) => {
      const ink = pen & 7, size = (pen >> 3) & 3, pressed = !!(pen & PRESSED), points = [], pressures = [];
      if (!INKS[ink] || !SIZES[size]) throw new RangeError("a pen of a newer card");
      let x = 0, y = 0;
      try { for (let n = take(); n > 0; n--) { x += step(); y += step(); const pressure = pressed ? Math.min(byte() / 100, 1) : 0; points.push({ x, y }); if (pressed) pressures.push(pressure); } }
      finally { if (points.length) into.push({ ink, size, points, ...(pressed && { pressures }) }); }
    };
    if (byte() !== FORMAT) return came;
    const paper = byte(); came.paper = PAPERS[paper] ? paper : 0;
    came.words = text(MAX_WORDS); came.name = text(MAX_NAME).replace(/\s+/g, " ").trim(); // (it stands in the page's own sentences)
    for (let left = take(); left > 0; left--) stroke(byte(), came.sign);
    for (let left = take(); left > 0; left--) {
      const kind = byte();
      if (kind & TEXT) { const ink = kind & 7, value = text(MAX_TEXT), x = step(), y = step(), size = take(), wrap = take(), turn = take() % 360; if (INKS[ink] && value.trim() && size) came.things.push({ text: value, ink, x, y, size: Math.min(size, 1000), wrap, turn }); }
      else if (kind & STICKER) { const art = take(), x = step(), y = step(), width = Math.min(take(), 3000), turn = take() % 360; if (width) came.things.push({ art, x, y, width, turn }); }
      else stroke(kind, came.things);
    }
    came.whole = true;
  } catch { /* the link ends here, or was made by a newer page: what came before is shown */ }
  return came;
}
