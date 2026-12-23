/**
 * Where the phone, its island, the settings and the teaser go. Pure: no DOM. Lengths are px; the phone's own are those of its
 * device preset (@n-uf/phone-sim), and `scale` fits it into the room there is.
 */

import { DEVICE_PRESETS, defineDevicePreset, resolvePhoneGeometry, type DevicePreset, type PhoneGeometry } from "@n-uf/phone-sim";

export type PhoneModel = "iphone" | "android";
export type Turn = "portrait" | "landscape";
export const PHONES: readonly PhoneModel[] = ["iphone", "android"];
export const TURNS: readonly Turn[] = ["portrait", "landscape"];

/**
 * The library's phones, but lying as the framed pages are laid out for: with a status bar, and a margin at the cutout's
 * side only. A preset that says nothing of `landscape` lies like that.
 */
const lying = ({ landscape: _, ...preset }: DevicePreset): DevicePreset => defineDevicePreset(preset);
export const PRESETS: Readonly<Record<PhoneModel, DevicePreset>> = { iphone: lying(DEVICE_PRESETS.iphone), android: lying(DEVICE_PRESETS.android) };
export const phoneGeometry = (model: PhoneModel, turn: Turn): PhoneGeometry => resolvePhoneGeometry(PRESETS[model], { orientation: turn });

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
/** Free space kept around everything, between the phone and what stands beside or under it, and round the small phone's place. */
export const PAD = 16;
export const GAP = 28;
export const CLEAR = 8;

export function phoneSize(model: PhoneModel, turn: Turn): Size {
  const g = phoneGeometry(model, turn);
  return { w: g.width, h: g.height };
}

/** The teaser, measured: its height follows from the size of its headline and what it shows (stage.css has the same numbers). */
export interface TeaserParts {
  /** The headline: its width per px of its size, and its lines. */
  ratio: number;
  lines: number;
  /** The narrowest the rest of it can be (the install command's button). */
  least: number;
  /** The height of the quiet line in a given width. */
  textHeight: (width: number) => number;
  /** It has the install command. */
  install: boolean;
}

/** Sizes of the headline; its line height; the space over the quiet line and the buttons, and a button's height. */
export const TEASER = { most: 38, fewest: 26, line: 1.05, overText: 14, overGet: 20, overInstall: 8, button: 40 };

/** What a low room leaves of the teaser. The headline and the main button always stay. */
export interface Shown {
  text: boolean;
  install: boolean;
}

export function teaserSize(teaser: TeaserParts, headline: number, shown: Shown): Size {
  const w = Math.max(teaser.ratio * headline, teaser.least);
  const { line, overText, overGet, overInstall, button } = TEASER;
  const text = shown.text ? overText + teaser.textHeight(w) : 0;
  return { w, h: teaser.lines * headline * line + text + overGet + button + (shown.install && teaser.install ? overInstall + button : 0) };
}

export interface StageInput {
  room: Size;
  phone: Size;
  turn: Turn;
  settings: Size;
  teaser?: TeaserParts;
  /** The small phone's place, which stays in sight: nothing lies on it. */
  keep?: Box;
}

export interface StageLayout {
  scale: number;
  phone: { x: number; y: number };
  settings: { x: number; y: number };
  teaser: (Box & { headline: number; shown: Shown }) | null;
  /**
   * `sides`: the phone between the two. `column`: both at its right, one over the other. `under`: both under it, side by
   * side. `stacked`: both under it, one over the other.
   */
  way: "sides" | "column" | "under" | "stacked";
}

/** The phone may get this much smaller for the words' sake, before they give way: upright the headline's size, lying a line. */
const A_LITTLE = 0.9;
const A_LITTLE_LYING = 0.83;
/** What is shown, from all of it to the least. */
const SHOWN: readonly Shown[] = [
  { text: true, install: true },
  { text: true, install: false },
  { text: false, install: false },
];
const clamp = (min: number, v: number, max: number): number => Math.min(max, Math.max(min, v));
const meet = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where everything goes. The phone is never larger than life and never cut: it is scaled down.
 *
 * Upright, it stands in the middle of the room, the teaser at its left and the settings at its right, both centred on
 * it. Where they don't fit, first the phone gets a little smaller, then the headline; and where that is not enough, the
 * two stand in one column at its right. Lying, it has both under it, along its two edges, or one over the other in a room
 * too narrow for that; in a low room the teaser first loses the install command, then the quiet line. Without a teaser
 * the settings stand alone, beside the phone or under it.
 */
export function stageLayout({ room, phone, turn, settings, teaser, keep }: StageInput): StageLayout {
  const outer = { w: phone.w + 2 * CASE, h: phone.h + 2 * CASE };
  const freeH = Math.max(0, room.h - 2 * PAD);
  const kept = keep && { x: keep.x - CLEAR, y: keep.y - CLEAR, w: keep.w + 2 * CLEAR, h: keep.h + 2 * CLEAR };
  /** The left edge of what has to stand clear of the small phone's place. */
  const beside = kept ? Math.max(PAD, kept.x + kept.w) : PAD;
  const onKept = (b: Box): boolean => !!kept && meet(b, kept);
  /** Lays out from the room's edge, and again from beside the kept place if something came to lie on it. */
  const clearOf = <T extends { check: Box }>(lay: (left: number) => T | null): T | null => {
    const first = lay(PAD);
    return first && onKept(first.check) ? lay(beside) : first;
  };
  /** The headline's size in a given width. */
  const headlineIn = (width: number, t: TeaserParts) => (t.ratio > 0 ? clamp(TEASER.fewest, Math.floor((width / t.ratio) * 10) / 10, TEASER.most) : TEASER.most);
  const at = (scale: number, x: number, y: number) => ({ scale, phone: { x: x + CASE * scale, y: y + CASE * scale } });
  type Laid = StageLayout & { check: Box };
  const strip = ({ check: _check, ...layout }: Laid): StageLayout => layout;

  const full = clamp(0.1, freeH / outer.h, 1);

  const sides = (t: TeaserParts) => (left: number): Laid | null => {
    /** The room at the left and at the right of the phone. */
    const spare = (scale: number) => (room.w - outer.w * scale) / 2 - GAP;
    const widest = Math.max(teaserSize(t, TEASER.most, SHOWN[0]!).w + left, settings.w + PAD);
    const least = A_LITTLE * full;
    const scale = clamp(least, (room.w - 2 * (GAP + widest)) / outer.w, full);
    const headline = headlineIn(spare(scale) - left, t);
    // by the headline it has got: with a smaller one the teaser is narrower, and its text may take more lines
    const shown = SHOWN.find((s) => teaserSize(t, headline, s).h <= freeH) ?? SHOWN.at(-1)!;
    const size = teaserSize(t, headline, shown);
    if (size.w > spare(scale) - left + 0.01 || settings.w > spare(scale) - PAD + 0.01) return null;
    const x = (room.w - outer.w * scale) / 2;
    const box = { x: x - GAP - size.w, y: (room.h - size.h) / 2, ...size };
    return {
      ...at(scale, x, (room.h - outer.h * scale) / 2),
      settings: { x: x + outer.w * scale + GAP, y: (room.h - settings.h) / 2 },
      teaser: { ...box, headline, shown },
      way: "sides",
      check: box,
    };
  };

  const column = (left: number): Laid => {
    const width = room.w - PAD - left - GAP;
    const headline = teaser ? headlineIn(width - outer.w * A_LITTLE * full, teaser) : 0;
    const over = (s: Shown) => (teaser ? teaserSize(teaser, headline, s).h + GAP : 0);
    const shown = SHOWN.find((s) => over(s) + settings.h <= freeH) ?? SHOWN.at(-1)!;
    const words = teaser ? teaserSize(teaser, headline, shown) : { w: 0, h: 0 };
    const w = Math.max(settings.w, words.w);
    const scale = clamp(0.1, (width - w) / outer.w, full);
    const x = Math.max(left, (room.w - (outer.w * scale + GAP + w)) / 2);
    const y = (room.h - outer.h * scale) / 2;
    const inColumn = x + outer.w * scale + GAP;
    const top = (room.h - (over(shown) + settings.h)) / 2;
    return {
      ...at(scale, x, y),
      settings: { x: inColumn, y: top + over(shown) },
      teaser: teaser ? { x: inColumn, y: top, ...words, headline, shown } : null,
      way: "column",
      check: { x, y, w: outer.w * scale, h: outer.h * scale },
    };
  };

  const under = (left: number): Laid => {
    const free = room.w - 2 * left;
    const widest = clamp(0.1, free / outer.w, 1);
    const scaleOver = (h: number) => clamp(0.1, (freeH - GAP - h) / outer.h, widest);
    if (!teaser) {
      const scale = scaleOver(settings.h);
      const w = outer.w * scale;
      const h = outer.h * scale;
      const y = (room.h - (h + GAP + settings.h)) / 2;
      const box = { x: (room.w - w) / 2, y, w, h };
      return { ...at(scale, box.x, y), settings: { x: (room.w - settings.w) / 2, y: y + h + GAP }, teaser: null, way: "under", check: box };
    }
    /** What the two need side by side; a room without that has them one over the other. */
    const need = teaserSize(teaser, TEASER.fewest, SHOWN[0]!).w + GAP + settings.w;
    const stacked = need > free;
    const lay = (shown: Shown) => {
      let scale = widest;
      let headline = TEASER.most;
      let words = teaserSize(teaser, headline, shown);
      const height = () => (stacked ? words.h + GAP + settings.h : Math.max(words.h, settings.h));
      // a smaller phone may mean a smaller headline, a narrower teaser and so more lines of text: until nothing changes
      for (let i = 0; i < 6; i++) {
        const next = Math.min(scale, scaleOver(height()));
        const across = Math.max(outer.w * next, Math.min(need, free));
        const now = headlineIn(stacked ? free : across - settings.w - GAP, teaser);
        if (next === scale && now === headline) break;
        scale = next;
        headline = now;
        words = teaserSize(teaser, headline, shown);
      }
      return { shown, scale, headline, words, height: height() };
    };
    const { shown, scale, headline, words, height } = SHOWN.map(lay).find((l) => l.scale >= A_LITTLE_LYING * widest) ?? lay(SHOWN.at(-1)!);
    const w = outer.w * scale;
    const h = outer.h * scale;
    const y = (room.h - (h + GAP + height)) / 2;
    const row = y + h + GAP;
    // along the phone's edges, or a little past them under a small one
    const across = Math.max(w, stacked ? Math.max(words.w, settings.w) : need);
    const x = (room.w - across) / 2;
    return {
      ...at(scale, (room.w - w) / 2, y),
      settings: stacked ? { x, y: row + words.h + GAP } : { x: x + across - settings.w, y: row },
      teaser: { x, y: row, ...words, headline, shown },
      way: stacked ? "stacked" : "under",
      check: { x, y, w: across, h: h + GAP + height },
    };
  };

  if (turn === "landscape") return strip(clearOf(under)!);
  return strip((teaser && clearOf(sides(teaser))) || clearOf(column)!);
}

const n = (v: number): number => Math.round(v * 1000) / 1000;

/** The phone's transform at rest. The same list of functions as `flightFrom`, so the two blend without a jump. */
export const restTransform = ({ phone, scale }: Pick<StageLayout, "phone" | "scale">): string => `translate(${n(phone.x)}px, ${n(phone.y)}px) rotate(0deg) scale(${n(scale)}, ${n(scale)})`;

/**
 * The transform that lays the phone over the small one. Both boxes are in the stage's coordinates, and the phone's
 * transform origin is its top left. A lying phone stands up on the way, its island at the top.
 */
export function flightFrom(small: Box, phone: Size, turn: Turn): string {
  if (turn === "portrait") return `translate(${n(small.x)}px, ${n(small.y)}px) rotate(0deg) scale(${n(small.w / phone.w)}, ${n(small.h / phone.h)})`;
  return `translate(${n(small.x + small.w)}px, ${n(small.y)}px) rotate(90deg) scale(${n(small.h / phone.w)}, ${n(small.w / phone.h)})`;
}

/** What the island grows to at the top of an upright phone when it speaks. */
const SPEAKING = { w: 344, h: 60, top: 11 };
/**
 * On a lying phone it stays on its cutout at the short edge and grows along it: a little wider than the cutout, but wide
 * enough for the words (`least`); longer than the cutout by `more` at least, with `ends` px round the words' two ends.
 */
const LYING = { wider: 2, least: 26, more: 20, ends: 20 };

/**
 * The island in the frame's box (its border included): over the preset's cutout, or grown to speak. `words` is the length
 * of the line it says (px), or null while it says nothing.
 */
export function islandBox(model: PhoneModel, turn: Turn, words: number | null): Box & { radius: number } {
  const g = phoneGeometry(model, turn);
  const c = g.cutout;
  if (words === null && c) return { x: c.left + g.bezelWidth, y: c.top + g.bezelWidth, w: c.width, h: c.height, radius: c.radius };
  if (turn === "portrait" || !c) return { x: (g.width - SPEAKING.w) / 2, y: SPEAKING.top + g.bezelWidth, w: SPEAKING.w, h: SPEAKING.h, radius: SPEAKING.h / 2 };
  const w = Math.max(c.width + LYING.wider, LYING.least);
  // between the phone's rounded corners
  const h = Math.min(g.height - 2 * g.cornerRadius, Math.max(c.height + LYING.more, (words ?? 0) + 2 * LYING.ends));
  // centred on the cutout, and a px off the page beside it: a narrow cutout grows towards the edge instead
  const page = g.bezelWidth + g.safeArea.left;
  const x = Math.min(g.bezelWidth + c.left + (c.width - w) / 2, page - 1 - w);
  return { x, y: g.bezelWidth + c.top + (c.height - h) / 2, w, h, radius: w / 2 };
}
