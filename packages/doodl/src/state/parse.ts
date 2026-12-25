import type { BaseShape, MigrateOptions, ModelSchema, PageId, ParseStateResult } from "../contracts";
import { migratePages } from "./migrate-v1";
import { checkPages, isSize, parseV2State, type RawPage, readJSON, toEntries } from "./parse-v2";
import { createState, isRecord, readVersion, STATE_VERSION } from "./version";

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
  schema: ModelSchema<TShape>,
  options: MigrateOptions = {}
): ParseStateResult<TShape> => {
  const file = toFile(readJSON(input));
  const sourceVersion = readVersion(file, STATE_VERSION);
  if (sourceVersion !== 1) return parseV2State(file, schema);
  const { shapes, metadata } = file as Readonly<Record<string, unknown>>;
  if (!Array.isArray(shapes)) throw new Error("doodl: the saved drawing has no list of shapes");
  const { pages, dropped } = checkPages(toV1Pages(shapes, options), schema);
  return { state: createState(pages, metadata), sourceVersion, dropped };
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
  schema: ModelSchema<TShape>,
  options: MigrateOptions = {}
): ParseStateResult<TShape> => {
  const { pageId = "main", convertUnknown } = options;
  let file: unknown;
  try {
    file = toFile(readJSON(input));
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
  const { pages, dropped } = checkPages(raw, schema);
  const sourceVersion = Number.isInteger(version) ? (version as number) : hasPages ? STATE_VERSION : Array.isArray(shapes) ? 1 : 0;
  return { state: createState(pages, metadata), sourceVersion, dropped };
};
