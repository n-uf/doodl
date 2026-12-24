/**
 * What the browsers tell each other of this moment: a gesture with a mark, a comment as it is typed, and what each person has
 * on the screen. None of it is saved, and a browser with an older version of this add-on leaves it out (see `Message` in
 * `session.ts`: it reads the fields it knows).
 *
 * All of it is another browser's word. So each thing is read field by field into a new object: a field that is not named here
 * does not come in, a number is finite and of a size a page has, a text and a list have a length, a colour is `#rrggbb`. What
 * goes out is read the same way, after it is made small. Pure data: no DOM, no network.
 */

import type { NoteShape, PeerEphemeral, ViewportState } from "@n-uf/doodl-notes";
import { cleanLine } from "./people";

/** A gesture as it is sent. Whose it is, their name and their colour are known from the connection. */
export interface Gesture extends Pick<PeerEphemeral, "kind" | "tool" | "noteIds" | "anchor" | "shapes" | "cursor"> {
  /** The first words of the element, for someone who does not have it on their page. */
  words?: string;
}
/** A comment as it is typed. */
export interface Draft {
  noteId: string;
  text: string;
  words?: string;
}
/** What someone has on the screen. */
export interface View extends Pick<ViewportState, "width" | "height" | "scrollY" | "centre"> {
  /** Left out: as they were the last time. */
  disclosures?: ViewportState["disclosures"];
}

/** (The overlay takes no longer selector, and no longer comment.) */
const MAX_SELECTOR = 1000;
export const MAX_DRAFT_CHARS = 2000;
const MAX_ID = 200;
/** "The first words", in characters. */
export const MAX_WORDS_CHARS = 80;
const MAX_NOTES = 50;
const MAX_SHAPES = 50;
/** The most points of all the strokes of one gesture. */
export const MAX_POINTS = 4000;
/** A stroke goes out with at most this many: it is sent anew many times a second. (The note itself has all of them.) */
export const SENT_POINTS = 300;
const MAX_DISCLOSURES = 100;
/** No page is this large (CSS px). */
const MAX_PX = 1e7;
const NO_COLOR = "#687076";

type Read<T> = (raw: unknown) => T | undefined;

/** A field of the thing itself, never one it inherits. */
export const own = (raw: unknown, key: string): unknown => (typeof raw === "object" && raw !== null && Object.hasOwn(raw, key) ? (raw as Record<string, unknown>)[key] : undefined);

const number =
  (min = -MAX_PX, max = MAX_PX): Read<number> =>
  (raw) =>
    typeof raw === "number" && Number.isFinite(raw) && raw >= min && raw <= max ? raw : undefined;
const text =
  (max: number): Read<string> =>
  (raw) =>
    typeof raw === "string" && raw !== "" && raw.length <= max ? raw : undefined;
const yes: Read<boolean> = (raw) => (typeof raw === "boolean" ? raw : undefined);
const word =
  (...words: string[]): Read<string> =>
  (raw) =>
    typeof raw === "string" && words.includes(raw) ? raw : undefined;
/** `#rrggbb` or none. In the place of any other colour (a file can bring one) is `other`. */
const color =
  (other: string): Read<string> =>
  (raw) =>
    typeof raw !== "string" ? undefined : raw === "none" || /^#[0-9a-f]{6}$/i.test(raw) ? raw : other;
/** All of them read, or there is no list. */
const list =
  <T>(read: Read<T>, max: number): Read<T[]> =>
  (raw) => {
    if (!Array.isArray(raw) || raw.length > max) return undefined;
    const made = raw.map(read);
    return made.includes(undefined) ? undefined : (made as T[]);
  };
/** The fields that are there and read. */
function fields(raw: unknown, readers: Record<string, Read<unknown>>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(readers).flatMap(([key, read]) => {
      const value = read(own(raw, key));
      return value === undefined ? [] : [[key, value]];
    }),
  );
}

const px = number();
const share = number(0, 1);
const point: Read<{ x: number; y: number }> = (raw) => {
  const [x, y] = [px(own(raw, "x")), px(own(raw, "y"))];
  return x === undefined || y === undefined ? undefined : { x, y };
};
const wide = number(0, 1000);
const STYLE: Record<string, Read<unknown>> = {
  fill: color("none"),
  fillOpacity: share,
  stroke: color(NO_COLOR),
  strokeWidth: wide,
  strokeOpacity: share,
  strokeDash: list(wide, 10),
  strokeDashOffset: number(-1000, 1000),
  strokeAlign: word("center", "outside", "inside"),
  screenSpaceStroke: yes,
  strokeLineCap: word("butt", "round", "square"),
  strokeLineJoin: word("bevel", "miter", "round"),
  miterLimit: wide,
  cornerRadius: wide,
  blendMode: word("normal", "multiply", "screen", "overlay", "darken", "lighten"),
};
const SHAPE: Record<string, Read<unknown>> = {
  ...Object.fromEntries(["x", "y", "width", "height", "cx", "cy", "rx", "ry", "rotation"].map((key) => [key, px])),
  ...Object.fromEntries(["start", "end", "control"].map((key) => [key, point])),
  points: list(point, MAX_POINTS),
  pressures: list(share, MAX_POINTS),
  closed: yes,
  pathMode: word("smooth", "linear"),
  startHead: word("none", "arrow"),
  endHead: word("none", "arrow"),
};
const shape: Read<NoteShape> = (raw) => {
  const id = text(MAX_ID)(own(raw, "id"));
  const type = word("rect", "ellipse", "line", "freehand", "polygon")(own(raw, "type"));
  if (id === undefined || type === undefined) return undefined;
  const made = fields(raw, SHAPE);
  if ((made.pressures as unknown[] | undefined)?.length !== (made.points as unknown[] | undefined)?.length) delete made.pressures;
  return { ...made, id, type, style: fields(own(raw, "style"), STYLE) } as NoteShape;
};
const pointsOf = (one: NoteShape): number => (one as { points?: unknown[] }).points?.length ?? 0;

const words = (raw: unknown): { words?: string } => {
  const line = cleanLine(own(raw, "words"), MAX_WORDS_CHARS);
  return line ? { words: line } : {};
};

/** A gesture from another browser, or undefined when it does not read. */
export function readGesture(raw: unknown): Gesture | undefined {
  const kind = word("draw", "transform")(own(raw, "kind")) as Gesture["kind"] | undefined;
  const tool = text(30)(own(raw, "tool"));
  const noteIds = list(text(MAX_ID), MAX_NOTES)(own(raw, "noteIds"));
  const on = own(raw, "anchor");
  const selector = text(MAX_SELECTOR)(own(on, "selector"));
  const [width, height] = [number(0)(own(on, "width")), number(0)(own(on, "height"))];
  const shapes = list(shape, MAX_SHAPES)(own(raw, "shapes"));
  const cursor = point(own(raw, "cursor"));
  if (!kind || !tool || !/^[a-z][a-z-]*$/.test(tool) || !noteIds || !selector || !width || !height || !shapes) return undefined;
  if ((shapes.length === 0 && !cursor) || shapes.reduce((sum, one) => sum + pointsOf(one), 0) > MAX_POINTS) return undefined;
  return { kind, tool, noteIds, anchor: { selector, width, height }, shapes, ...(cursor ? { cursor } : {}), ...words(raw) };
}

/** What someone types, or undefined when it does not read. */
export function readDraft(raw: unknown): Draft | undefined {
  const noteId = text(MAX_ID)(own(raw, "noteId"));
  const typed = own(raw, "text");
  return noteId === undefined || typeof typed !== "string" ? undefined : { noteId, text: typed.slice(0, MAX_DRAFT_CHARS), ...words(raw) };
}

const disclosure: Read<{ selector: string; open: boolean }> = (raw) => {
  const [selector, open] = [text(MAX_SELECTOR)(own(raw, "selector")), yes(own(raw, "open"))];
  return selector === undefined || open === undefined ? undefined : { selector, open };
};

/** What someone has on the screen, or undefined when it does not read. */
export function readView(raw: unknown): View | undefined {
  const size = number(1, 100_000);
  const [width, height, scrollY] = [size(own(raw, "width")), size(own(raw, "height")), number(0)(own(raw, "scrollY"))];
  if (width === undefined || height === undefined) return undefined;
  const middle = own(raw, "centre");
  const [selector, y] = [text(MAX_SELECTOR)(own(middle, "selector")), share(own(middle, "y"))];
  const disclosures = list(disclosure, MAX_DISCLOSURES)(own(raw, "disclosures"));
  return { width, height, scrollY: scrollY ?? 0, ...(selector !== undefined && y !== undefined ? { centre: { selector, y } } : {}), ...(disclosures ? { disclosures } : {}) };
}

// ── What goes out ──

const round = (value: number, digits: number): number => Number(value.toFixed(digits));
/** Every number in it, to a tenth of a pixel. (Opacities and pressures are 0 to 1: two decimals.) */
const small = <T>(value: T): T => JSON.parse(JSON.stringify(value, (_key, each: unknown) => (typeof each === "number" ? round(each, Math.abs(each) <= 1 ? 2 : 1) : each))) as T;

/** A stroke with fewer points, evenly taken out, and always its last one. */
function thin(one: NoteShape, most: number): NoteShape {
  const { points, pressures } = one as { points?: readonly unknown[]; pressures?: readonly number[] };
  if (!points || points.length <= most) return one;
  const step = (points.length - 1) / (most - 1);
  const pick = <T>(from: readonly T[]): T[] => Array.from({ length: most }, (_, at) => from[Math.round(at * step)]!);
  return { ...one, points: pick(points), ...(pressures?.length === points.length ? { pressures: pick(pressures) } : {}) } as NoteShape;
}

/** The person's gesture as it is sent, or undefined: one that is too much to be sent. */
export function packGesture({ kind, tool, noteIds, anchor, shapes, cursor }: PeerEphemeral, said?: string): Gesture | undefined {
  const most = Math.max(2, Math.min(SENT_POINTS, Math.floor(MAX_POINTS / Math.max(1, shapes.length))));
  return readGesture(small({ kind, tool, noteIds, anchor, shapes: shapes.map((one) => thin(one, most)), cursor, words: said }));
}

export const packDraft = (noteId: string, typed: string, said?: string): Draft | undefined => readDraft({ noteId, text: typed, words: said });

/** (A part of the page is told by its selector and never by what is in it.) */
export function packView({ width, height, scrollY, centre, disclosures }: ViewportState): View | undefined {
  return readView({
    width: Math.round(width),
    height: Math.round(height),
    scrollY: Math.max(0, Math.round(scrollY)),
    ...(centre ? { centre: { selector: centre.selector, y: round(Math.min(1, Math.max(0, centre.y)), 3) } } : {}),
    disclosures: disclosures.filter(({ selector }) => selector.length <= MAX_SELECTOR).slice(0, MAX_DISCLOSURES),
  });
}
