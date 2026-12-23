/**
 * Where the phone, its island and the code card go. Pure: no DOM. Lengths are px; the phone's own are those of its
 * device preset (@n-uf/phone-sim), and `scale` fits it into the room there is.
 */

import { resolvePhoneGeometry, type PhoneOrientation } from "@n-uf/phone-sim";

export type PhoneModel = "iphone" | "android";
export type Turn = PhoneOrientation;
export const PHONES: readonly PhoneModel[] = ["iphone", "android"];
export const TURNS: readonly Turn[] = ["portrait", "landscape"];

export interface Size {
  w: number;
  h: number;
}
export interface Box extends Size {
  x: number;
  y: number;
}

/** The case drawn around the frame (stage.css `--pp-case-w`), in the phone's own px. */
export const CASE = 6;
/** Free space kept around the phone and the card, and between the two. */
export const PAD = 16;
export const GAP = 22;

export function phoneSize(model: PhoneModel, turn: Turn): Size {
  const g = resolvePhoneGeometry(model, { orientation: turn });
  return { w: g.width, h: g.height };
}

/** The card's two parts: the code, and what is under it (the words, if any, and the link). Measured; both of one width. */
export interface CardParts {
  code: Size;
  more: Size;
  /** The parts may stand side by side where the room is low. */
  mayWiden: boolean;
}

/** The card's padding, and the space between its parts, one under the other and side by side. */
export const CARD = { padX: 15, padY: 13, under: 9, beside: 24 };

/** The card with its second part's place in it. The code always starts at the padding. */
export interface CardShape extends Size {
  more: { x: number; y: number };
}

export function cardShape({ code, more }: CardParts, wide: boolean): CardShape {
  const { padX, padY, under, beside } = CARD;
  if (!wide) return { w: 2 * padX + Math.max(code.w, more.w), h: 2 * padY + code.h + under + more.h, more: { x: padX, y: padY + code.h + under } };
  const h = Math.max(code.h, more.h);
  return { w: 2 * padX + code.w + beside + more.w, h: 2 * padY + h, more: { x: padX + code.w + beside, y: padY + (h - more.h) / 2 } };
}

export interface StageLayout {
  scale: number;
  phone: { x: number; y: number };
  card: Box & { wide: boolean; more: { x: number; y: number } };
}

/**
 * The phone and the card, centred together in `room`: side by side for an upright phone, the card under a lying one.
 * The phone is never larger than life; without the room it is scaled down, never cut. A card under the phone goes wide
 * where that leaves the phone larger.
 */
export function stageLayout(room: Size, phone: Size, parts: CardParts, turn: Turn): StageLayout {
  const outer = { w: phone.w + 2 * CASE, h: phone.h + 2 * CASE };
  const free = { w: Math.max(0, room.w - 2 * PAD), h: Math.max(0, room.h - 2 * PAD) };
  const beside = turn === "portrait";
  const scaleWith = (card: Size) =>
    Math.max(0.1, Math.min(1, (free.w - (beside ? card.w + GAP : 0)) / outer.w, (free.h - (beside ? 0 : card.h + GAP)) / outer.h));

  const tall = cardShape(parts, false);
  const broad = cardShape(parts, true);
  const wide = !beside && parts.mayWiden && broad.w <= free.w && scaleWith(broad) > scaleWith(tall);
  const { more, ...card } = wide ? broad : tall;
  const scale = scaleWith(card);
  const w = outer.w * scale;
  const h = outer.h * scale;
  const rim = CASE * scale;
  if (beside) {
    const x = (room.w - (w + GAP + card.w)) / 2;
    return { scale, phone: { x: x + rim, y: (room.h - h) / 2 + rim }, card: { ...card, wide, more, x: x + w + GAP, y: (room.h - card.h) / 2 } };
  }
  const y = (room.h - (h + GAP + card.h)) / 2;
  return { scale, phone: { x: (room.w - w) / 2 + rim, y: y + rim }, card: { ...card, wide, more, x: (room.w - card.w) / 2, y: y + h + GAP } };
}

const n = (v: number): number => Math.round(v * 1000) / 1000;

/** The phone's transform at rest. The same list of functions as `flightFrom`, so the two blend without a jump. */
export const restTransform = ({ phone, scale }: StageLayout): string => `translate(${n(phone.x)}px, ${n(phone.y)}px) rotate(0deg) scale(${n(scale)}, ${n(scale)})`;

/**
 * The transform that lays the phone over the small one. Both boxes are in the stage's coordinates, and the phone's
 * transform origin is its top left. A lying phone stands up on the way, its island at the top.
 */
export function flightFrom(small: Box, phone: Size, turn: Turn): string {
  if (turn === "portrait") return `translate(${n(small.x)}px, ${n(small.y)}px) rotate(0deg) scale(${n(small.w / phone.w)}, ${n(small.h / phone.h)})`;
  return `translate(${n(small.x + small.w)}px, ${n(small.y)}px) rotate(90deg) scale(${n(small.h / phone.w)}, ${n(small.w / phone.h)})`;
}

/** What the island grows to when it speaks. */
const SPEAKING: Record<Turn, Size & { top: number }> = { portrait: { w: 344, h: 60, top: 11 }, landscape: { w: 344, h: 54, top: 9 } };

/** The island in the frame's box (its border included): over the preset's cutout, or grown at the top to speak. */
export function islandBox(model: PhoneModel, turn: Turn, speaking: boolean): Box & { radius: number } {
  const g = resolvePhoneGeometry(model, { orientation: turn });
  if (speaking || g.cutout === null) {
    const s = SPEAKING[turn];
    return { x: (g.width - s.w) / 2, y: s.top + g.bezelWidth, w: s.w, h: s.h, radius: s.h / 2 };
  }
  const c = g.cutout;
  return { x: c.left + g.bezelWidth, y: c.top + g.bezelWidth, w: c.width, h: c.height, radius: c.radius };
}
