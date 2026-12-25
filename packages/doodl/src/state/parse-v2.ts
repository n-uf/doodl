/** Reading version 2, and checking shapes. Nothing of version 1 is imported here: `parse.ts` adds that. */
import type { BaseShape, DroppedShape, ModelSchema, PageId, ParseStateResult, SerializedPage, Size, ValidateShapesResult } from "../contracts";
import { createState, type Entry, isRecord, readVersion, STATE_VERSION } from "./version";

/** A page as it is in the file. `null` for its shapes: there is no list of them. (Internal.) */
export interface RawPage {
  readonly id: PageId;
  readonly size?: Size;
  readonly entries: readonly Entry[] | null;
  readonly raw: unknown;
}

/** Says of one shape after the other whether it is valid. A second one with an id that was there is not: a document has room for one. */
function createCheck<TShape extends BaseShape>(schema: ModelSchema<TShape>): (raw: unknown) => raw is TShape {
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

/** Reads the pages' shapes. What is left out is in `dropped`, a page's list that is none with the index -1. (Internal.) */
export function checkPages<TShape extends BaseShape>(
  raw: readonly RawPage[],
  schema: ModelSchema<TShape>
): Pick<ParseStateResult<TShape>, "dropped"> & { readonly pages: SerializedPage<TShape>[] } {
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

/** (Internal.) */
export const toEntries = (shapes: readonly unknown[]): readonly Entry[] => Array.from(shapes, (raw, index) => ({ index, raw, shape: raw }));

/** (Internal.) */
export const isSize = (value: unknown): value is Size => isRecord(value) && Number.isFinite(value.width) && Number.isFinite(value.height);

/** What a saved drawing's text says, or the input as it is when it is no text. (Internal.) */
export function readJSON(input: unknown): unknown {
  try {
    return typeof input === "string" ? JSON.parse(input) : input;
  } catch (cause) {
    throw new Error("doodl: not a saved drawing, the text is not JSON", { cause });
  }
}

/**
 * As `parseState`, for an app that never saved with version 1: it reads version 2 alone, and a bundle has nothing of
 * how version 1 is converted. A file of version 1, one that names no version, and a bare list of shapes throw.
 */
export const parseV2State = <TShape extends BaseShape>(input: unknown, schema: ModelSchema<TShape>): ParseStateResult<TShape> => {
  const file = readJSON(input);
  if (Array.isArray(file) || readVersion(file, STATE_VERSION) === 1) {
    throw new Error("doodl: the saved drawing is of version 1, or names no version; parseState reads it");
  }
  const { pages: list, metadata } = file as Readonly<Record<string, unknown>>;
  if (!Array.isArray(list)) throw new Error("doodl: the saved drawing has no list of pages");
  const ids = new Set<unknown>();
  const raw = Array.from(list as unknown[], (page, i): RawPage => {
    if (!isRecord(page) || typeof page.id !== "string" || ids.has(page.id) || !Array.isArray(page.shapes) || !(page.size === undefined || isSize(page.size))) {
      throw new Error(`doodl: page ${i + 1} of the saved drawing is damaged; repairState reads what is left`);
    }
    ids.add(page.id);
    return { id: page.id, size: page.size, entries: toEntries(page.shapes), raw: page };
  });
  const { pages, dropped } = checkPages(raw, schema);
  return { state: createState(pages, metadata), sourceVersion: STATE_VERSION, dropped };
};

/** Sorts a list into shapes the schema knows and the rest. Of two with one id the first counts. */
export const validateShapes = <TShape extends BaseShape>(input: readonly unknown[], schema: ModelSchema<TShape>): ValidateShapesResult<TShape> => {
  const isValid = createCheck(schema);
  const shapes: TShape[] = [];
  const dropped: { readonly index: number; readonly raw: unknown }[] = [];
  Array.from(input).forEach((raw, index) => {
    if (isValid(raw)) shapes.push(raw);
    else dropped.push({ index, raw });
  });
  return { shapes, dropped };
};
