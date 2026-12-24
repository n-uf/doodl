import type { BaseShape, DroppedShape, MigrateOptions, PageId, ParseStateResult, Schema, SerializedPage, Size, ValidateShapesResult } from "../contracts";
import { type Entry, migratePages } from "./migrate-v1";
import { createState, isRecord, readVersion, STATE_VERSION } from "./version";

/** A page as it is in the file. `null` for its shapes: there is no list of them. */
interface RawPage {
  readonly id: PageId;
  readonly size?: Size;
  readonly entries: readonly Entry[] | null;
  readonly raw: unknown;
}

/** Says of one shape after the other whether it is valid. A second one with an id that was there is not: a document has room for one. */
function createCheck<TShape extends BaseShape>(schema: Schema<TShape>): (raw: unknown) => raw is TShape {
  const ids = new Set<string>();
  return (raw): raw is TShape => {
    try {
      if (!schema.validate(raw) || ids.has(raw.id)) return false;
      ids.add(raw.id);
      return true;
    } catch {
      // (a definition of the host's that does not expect what it was given)
      return false;
    }
  };
}

/** Reads the pages' shapes. What is left out is in `dropped`, a page's list that is none with the index -1. */
function check<TShape extends BaseShape>(raw: readonly RawPage[], schema: Schema<TShape>): Pick<ParseStateResult<TShape>, "dropped"> & { readonly pages: SerializedPage<TShape>[] } {
  const isValid = createCheck(schema);
  const dropped: DroppedShape[] = [];
  const pages = raw.map(({ id, size, entries, raw: page }): SerializedPage<TShape> => {
    const shapes: TShape[] = [];
    if (!entries) dropped.push({ pageId: id, index: -1, raw: page });
    for (const { index, raw: source, shape } of entries ?? []) {
      if (isValid(shape)) shapes.push(shape);
      else dropped.push({ pageId: id, index, raw: source });
    }
    return { id, ...(size && { size }), shapes };
  });
  return { pages, dropped };
}

const toEntries = (shapes: readonly unknown[]): readonly Entry[] => Array.from(shapes, (raw, index) => ({ index, raw, shape: raw }));

const isSize = (value: unknown): value is Size => isRecord(value) && Number.isFinite(value.width) && Number.isFinite(value.height);

const toJSON = (input: unknown): unknown => (typeof input === "string" ? JSON.parse(input) : input);

/** A bare list of shapes is a file of version 1. */
const toFile = (input: unknown): unknown => (Array.isArray(input) ? { shapes: input } : input);

const toV1Pages = (shapes: readonly unknown[], options: MigrateOptions): readonly RawPage[] =>
  [...migratePages(shapes, options)].map(([id, entries]) => ({ id, entries, raw: shapes }));

/**
 * Reads a saved drawing: JSON text or an object, of version 2 or 1, or a bare list of shapes. Throws
 * when it is not one, or was saved by a newer version. A shape that is not valid is left out and is in
 * `dropped`, as it was in the file.
 */
export const parseState = <TShape extends BaseShape>(
  input: unknown,
  schema: Schema<TShape>,
  options: MigrateOptions = {}
): ParseStateResult<TShape> => {
  let file: unknown;
  try {
    file = toFile(toJSON(input));
  } catch (cause) {
    throw new Error("doodl: not a saved drawing, the text is not JSON", { cause });
  }
  const sourceVersion = readVersion(file, STATE_VERSION);
  const { shapes, pages: list, metadata } = file as Readonly<Record<string, unknown>>;
  let raw: readonly RawPage[];
  if (sourceVersion === 1) {
    if (!Array.isArray(shapes)) throw new Error("doodl: the saved drawing has no list of shapes");
    raw = toV1Pages(shapes, options);
  } else {
    if (!Array.isArray(list)) throw new Error("doodl: the saved drawing has no list of pages");
    const ids = new Set<unknown>();
    raw = Array.from(list as unknown[], (page, i) => {
      if (!isRecord(page) || typeof page.id !== "string" || ids.has(page.id) || !Array.isArray(page.shapes) || !(page.size === undefined || isSize(page.size))) {
        throw new Error(`doodl: page ${i + 1} of the saved drawing is damaged; repairState reads what is left`);
      }
      ids.add(page.id);
      return { id: page.id, size: page.size, entries: toEntries(page.shapes), raw: page };
    });
  }
  const { pages, dropped } = check(raw, schema);
  return { state: createState(pages, metadata), sourceVersion, dropped };
};

/** Sorts a list into shapes the schema knows and the rest. Of two with one id the first counts. */
export const validateShapes = <TShape extends BaseShape>(input: readonly unknown[], schema: Schema<TShape>): ValidateShapesResult<TShape> => {
  const isValid = createCheck(schema);
  const shapes: TShape[] = [];
  const dropped: { readonly index: number; readonly raw: unknown }[] = [];
  Array.from(input).forEach((raw, index) => {
    if (isValid(raw)) shapes.push(raw);
    else dropped.push({ index, raw });
  });
  return { shapes, dropped };
};

/** An id for a page that has none, or one that another page has. */
function freeId(id: unknown, i: number, taken: ReadonlySet<PageId>): PageId {
  const wanted = typeof id === "string" ? id : `page-${i + 1}`;
  let free = wanted;
  for (let n = 2; taken.has(free); n++) free = `${wanted}-${n}`;
  return free;
}

/**
 * As `parseState`, for a file that is damaged: takes what can be read and never throws. Also what a
 * newer version saved is read as far as this one knows it. A page, or a whole file, that has no list of
 * shapes is in `dropped` with the index -1. `sourceVersion` is 0 for a file that shows none.
 */
export const repairState = <TShape extends BaseShape>(
  input: unknown,
  schema: Schema<TShape>,
  options: MigrateOptions = {}
): ParseStateResult<TShape> => {
  const { pageId = "main", convertUnknown } = options;
  let file: unknown;
  try {
    file = toFile(toJSON(input));
  } catch {
    file = null;
  }
  const { version, shapes, pages: list, metadata } = isRecord(file) ? file : {};
  // (a version 1 file, also one that names no version, kept every field a host put beside its own, so there `pages`
  // can be anything)
  const hasPages = Array.isArray(list) && !((version === undefined || version === 1) && Array.isArray(shapes));
  let raw: readonly RawPage[];
  if (hasPages) {
    const ids = new Set<PageId>();
    raw = Array.from(list as unknown[], (page, i) => {
      const { id: named, size, shapes: onPage } = isRecord(page) ? page : {};
      const id = freeId(named, i, ids);
      ids.add(id);
      return { id, size: isSize(size) ? size : undefined, entries: Array.isArray(onPage) ? toEntries(onPage) : null, raw: page };
    });
  } else if (Array.isArray(shapes)) {
    raw = toV1Pages(shapes, {
      pageId,
      convertUnknown:
        convertUnknown &&
        ((shape) => {
          try {
            return convertUnknown(shape);
          } catch {
            return shape as unknown as BaseShape;
          }
        }),
    });
  } else raw = [{ id: pageId, entries: input == null ? [] : null, raw: input }];
  const { pages, dropped } = check(raw, schema);
  const sourceVersion = Number.isInteger(version) ? (version as number) : hasPages ? STATE_VERSION : Array.isArray(shapes) ? 1 : 0;
  return { state: createState(pages, metadata), sourceVersion, dropped };
};
