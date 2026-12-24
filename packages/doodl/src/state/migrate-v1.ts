import type { BaseShape, MigrateOptions, PageId, SerializedDocument, SerializedPage } from "../contracts";
import { generateShapeId } from "../kernel/ids";
import { createState, isRecord, readVersion } from "./version";

/** A shape of a file, with what it was there. (Internal.) */
export interface Entry {
  /** Its place in the file's list. */
  readonly index: number;
  readonly raw: unknown;
  /** Not checked yet. */
  readonly shape: unknown;
}

/** The types version 1 had, and those that are new in version 2. For any other one the host is asked. */
const KNOWN = /^(rect|ellipse|polygon|freehand|text|text-highlight|line|text-markup)$/;
const TURNED = /^(rect|ellipse|text)$/;

/** Fields that version 1 filled in as it read a shape somebody wrote by hand. A coordinate was never made up. */
const DEFAULTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  freehand: { closed: false },
  text: { fontSize: 16, fontFamily: "sans-serif" },
  "text-highlight": { text: "" },
};

/** Degrees as radians in (-π, π]. It is brought into one turn first, where that is exact. */
function toRadians(degrees: number): number {
  const angle = degrees % 360;
  // (`+ 0`: no negative zero, JSON does not keep it)
  return ((angle > 180 ? angle - 360 : angle <= -180 ? angle + 360 : angle) / 180) * Math.PI + 0;
}

/** One shape. `undefined`: the host leaves it out. What is no shape at all stays as it is. */
function migrateShape(raw: unknown, { convertUnknown }: MigrateOptions): unknown {
  if (!isRecord(raw)) return raw;
  const type = typeof raw.type === "string" ? raw.type : "";
  const isKnown = KNOWN.test(type);
  const source = type && !isKnown && convertUnknown ? convertUnknown(raw) : raw;
  if (!isRecord(source)) return undefined;
  const changes: Record<string, unknown> = {};
  if (source.id === undefined || source.id === "") changes.id = generateShapeId();
  if (isKnown) {
    for (const [key, value] of Object.entries(DEFAULTS[type] ?? {})) if (raw[key] === undefined) changes[key] = value;
    if (TURNED.test(type) && Number.isFinite(raw.rotation)) changes.rotation = toRadians(raw.rotation as number);
    if (type === "text-highlight") Object.assign(changes, { type: "text-markup", kind: "highlight" });
  }
  return Object.keys(changes).length ? { ...source, ...changes } : source;
}

const migrateList = (input: readonly unknown[], options: MigrateOptions): readonly Entry[] =>
  Array.from(input, (raw, index) => ({ index, raw, shape: migrateShape(raw, options) })).filter(({ shape }) => shape !== undefined);

/**
 * Version 1's one list of shapes by the page they name. The page then has them, so they do not name it
 * any more. Without a shape there is one empty page. (Internal.)
 */
export function migratePages(input: readonly unknown[], options: MigrateOptions): ReadonlyMap<PageId, readonly Entry[]> {
  const { pageId: defaultId = "main" } = options;
  const pages = new Map<PageId, Entry[]>();
  for (const entry of migrateList(input, options)) {
    const named = isRecord(entry.raw) ? entry.raw.pageId : undefined;
    const pageId = typeof named === "string" && named ? named : defaultId;
    let { shape } = entry;
    if (isRecord(shape) && "pageId" in shape) {
      const { pageId: _, ...rest } = shape;
      shape = rest;
    }
    const entries = pages.get(pageId);
    if (entries) entries.push({ ...entry, shape });
    else pages.set(pageId, [{ ...entry, shape }]);
  }
  return pages.size ? pages : new Map([[defaultId, []]]);
}

/**
 * A version 1 `doodl.state` object as version 2, or a bare list of its shapes. `text-highlight` becomes
 * `text-markup`, and degrees become radians. The shapes are not checked: `parseState` does both.
 */
export const migrateV1State = (input: unknown, options: MigrateOptions = {}): SerializedDocument => {
  const file: unknown = Array.isArray(input) ? { shapes: input } : input;
  readVersion(file, 1);
  const { shapes, metadata } = file as Readonly<Record<string, unknown>>;
  if (!Array.isArray(shapes)) throw new Error("doodl: the saved drawing has no list of shapes");
  const pages = [...migratePages(shapes, options)].map(([id, entries]): SerializedPage => ({ id, shapes: entries.map(({ shape }) => shape as BaseShape) }));
  return createState(pages, metadata);
};

/** The same for a bare list of version 1 shapes. A `pageId` on a shape stays there, for the caller to sort them by. */
export const migrateV1Shapes = (input: readonly unknown[], options: MigrateOptions = {}): readonly BaseShape[] =>
  migrateList(input, options).map(({ shape }) => shape as BaseShape);
