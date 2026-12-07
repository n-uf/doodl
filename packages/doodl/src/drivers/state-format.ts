/**
 * The `doodl.state` saved-file format: envelope, shape version and the reader.
 *
 * Promise: every release reads every earlier version of this format and
 * converts it itself, and refuses a file from a newer release with a clear
 * message. One reader (`readState`) stands behind `importJSON`, `setState`
 * and the `initialState` option.
 *
 * The reader validates, migrates and repairs. It never applies the bounds
 * policy: opening a file must not move its shapes (the policy is for drawing
 * and editing).
 */

import { isValidShape } from "../shapes/common/dispatch";
import { generateShapeId } from "../shapes/common/registry";
import { DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE } from "../shapes/text/types";
import type { DrawShape } from "../shapes";
import type { DrawingMetadata, DrawingState } from "../types/state";
import {
  DRAWING_STATE_FORMAT,
  DRAWING_STATE_VERSION,
  SHAPE_VERSION,
} from "../types/state";

// =============================================================================
// ERROR AND METADATA CHECK (re-exported by state-driver)
// =============================================================================

/**
 * State operation error
 */
export class StateError extends Error {
  constructor(
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = "StateError";
  }
}

/**
 * Validate drawing metadata
 */
export function isValidMetadata(obj: unknown): obj is DrawingMetadata {
  if (typeof obj !== "object" || obj === null) return false;

  const meta = obj as DrawingMetadata;
  if (meta.createdAt !== undefined && typeof meta.createdAt !== "string")
    return false;
  if (meta.modifiedAt !== undefined && typeof meta.modifiedAt !== "string")
    return false;
  if (meta.source !== undefined && typeof meta.source !== "string")
    return false;
  if (meta.pageIndex !== undefined && typeof meta.pageIndex !== "number")
    return false;

  return true;
}

// =============================================================================
// SHAPE VERSION: validate and migrate
// =============================================================================

/**
 * One step of the shape migration chain: takes the shapes as stored at version
 * `N` and returns them as stored at version `N + 1`. Entries may be anything
 * (they are validated after the last step), so a step must leave values it does
 * not understand alone.
 */
type ShapeMigration = (shapes: unknown[]) => unknown[];

/**
 * Shape migrations, keyed by the version they migrate from. Empty at version 1.
 *
 * When `SHAPE_VERSION` becomes 2, add `1: (shapes) => ...` here in the same
 * change, and keep a fixture of the version 1 file in `__fixtures__/formats`.
 */
const SHAPE_MIGRATIONS: Readonly<Record<number, ShapeMigration>> = {};

function newerDoodlError(
  what: string,
  found: number,
  supported: number
): StateError {
  return new StateError(
    `This drawing was made by a newer doodl (${what} ${found}; this version reads up to ${supported}). Update @n-uf/doodl to open it.`,
    { what, found, supported }
  );
}

function isVersionNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

/**
 * Refuse a document or shape version above what this release reads.
 *
 * This is the one rule behind every entry point (`readState`, `repairState`,
 * `serializeState`, `isValidState`): a release must never read, repair or write
 * as its own a file that a newer release made.
 *
 * @throws StateError ("made by a newer doodl") when either is a whole number
 * above the known version; anything else (a fraction, a string) can come from
 * no release, and is left for the caller to judge
 */
export function assertNotNewer(version: unknown, shapeVersion: unknown): void {
  if (isVersionNumber(version) && version > DRAWING_STATE_VERSION) {
    throw newerDoodlError("version", version, DRAWING_STATE_VERSION);
  }
  if (isVersionNumber(shapeVersion) && shapeVersion > SHAPE_VERSION) {
    throw newerDoodlError("shapeVersion", shapeVersion, SHAPE_VERSION);
  }
}

/**
 * Fill what hand-built shapes leave out, without touching geometry.
 *
 * Before this format was checked, `importJSON` drew shapes a person wrote by
 * hand with fields the factories always set. They stay loadable at version 1:
 * a freehand without `closed` is open, a text without `fontSize` or
 * `fontFamily` gets the factory defaults, a text highlight without `text` has
 * an empty one, and a shape without an `id` gets a generated one. A missing
 * coordinate, point or rect is never invented: such a shape is invalid.
 *
 * Returns the same object when nothing needs filling.
 */
function fillV1Defaults(shape: unknown): unknown {
  if (typeof shape !== "object" || shape === null) return shape;
  const s = shape as Record<string, unknown>;
  const fill: Record<string, unknown> = {};
  if (s.id === undefined || s.id === "") fill.id = generateShapeId();
  switch (s.type) {
    case "freehand":
      if (s.closed === undefined) fill.closed = false;
      break;
    case "text":
      if (s.fontSize === undefined) fill.fontSize = DEFAULT_FONT_SIZE;
      if (s.fontFamily === undefined) fill.fontFamily = DEFAULT_FONT_FAMILY;
      break;
    case "text-highlight":
      if (s.text === undefined) fill.text = "";
      break;
  }
  return Object.keys(fill).length > 0 ? { ...s, ...fill } : shape;
}

/**
 * Keep the valid shapes of a list and count the rest.
 *
 * First fills the fields hand-built shapes leave out (see `fillV1Defaults`:
 * never geometry). A shape is then invalid when its type is not registered or
 * its module's validator rejects it. Valid shapes are returned as they are
 * (unknown fields kept, the same object when nothing was filled) and in their
 * original order.
 *
 * @throws StateError when `shapes` is not an array
 */
export function validateShapes(shapes: unknown): {
  shapes: DrawShape[];
  dropped: number;
} {
  if (!Array.isArray(shapes)) {
    throw new StateError("Invalid shapes: expected an array", shapes);
  }
  const valid: DrawShape[] = [];
  for (const entry of shapes as unknown[]) {
    const shape = fillV1Defaults(entry);
    if (isValidShape(shape)) valid.push(shape);
  }
  return { shapes: valid, dropped: shapes.length - valid.length };
}

/**
 * Convert shapes stored at `fromVersion` to the current `SHAPE_VERSION`.
 *
 * Does not validate (run `validateShapes` on the result). Returns a new array;
 * entries a migration does not touch are the same objects.
 *
 * @throws StateError when `fromVersion` is above `SHAPE_VERSION` (made by a
 * newer doodl) or is not a whole number of at least 1
 */
export function migrateShapes(
  shapes: readonly unknown[],
  fromVersion: number
): DrawShape[] {
  if (!isVersionNumber(fromVersion)) {
    throw new StateError(
      `Invalid shapeVersion: ${String(fromVersion)}`,
      fromVersion
    );
  }
  if (fromVersion > SHAPE_VERSION) {
    throw newerDoodlError("shapeVersion", fromVersion, SHAPE_VERSION);
  }
  let current: unknown[] = [...shapes];
  for (let v = fromVersion; v < SHAPE_VERSION; v++) {
    const step = SHAPE_MIGRATIONS[v];
    if (!step) {
      throw new StateError(`No shape migration from version ${v}`, v);
    }
    current = step(current);
  }
  return current as DrawShape[];
}

// =============================================================================
// READER
// =============================================================================

/** A version field of a file: 1 when missing (or, if lenient, unusable). */
function versionOf(value: unknown, name: string, lenient: boolean): number {
  if (value === undefined) return 1;
  if (isVersionNumber(value)) return value;
  if (lenient) return 1;
  throw new StateError(
    `Invalid drawing state: ${name} ${String(value)}`,
    value
  );
}

/**
 * What the reader returns.
 */
export interface ReadStateResult {
  /** The document at the current format and shape versions, with only valid shapes */
  state: DrawingState;
  /** The envelope version the file was written in (1 for a file without one) */
  version: number;
  /** How many shapes were dropped as invalid */
  dropped: number;
}

/**
 * Read a saved drawing from an already parsed value.
 *
 * Order of the checks, so a file from a newer doodl is always recognised as
 * one, whatever else changed in it:
 *
 * 1. `format`, when present, must be `"doodl.state"`. Without one, the file must
 *    have a `shapes` array to be read as `doodl.state` version 1 (a file saved
 *    before the envelope, or just `{ "shapes": [...] }`); any other object is
 *    not a drawing.
 * 2. `version` and `shapeVersion` above what this release knows: `StateError`
 *    ("made by a newer doodl"), before anything else about the file is judged.
 *    A missing one is 1; one that is not a whole number of at least 1 is an error.
 * 3. A `shapes` array is required.
 * 4. Shapes are migrated from `shapeVersion`, then invalid ones are dropped
 *    (counted in `dropped`).
 *
 * Unknown top-level fields are kept.
 *
 * `lenient` is for `initialState`, which never rejected anything: a state that
 * is not an object, has no `shapes` array, an unknown `format`, or a `version`
 * or `shapeVersion` that is not a whole number reads as an empty or version 1
 * state. Only a newer `version` or `shapeVersion` still throws.
 *
 * @throws StateError for a file that is not a drawing, or one from a newer doodl
 */
export function readState(
  input: unknown,
  options: { lenient?: boolean } = {}
): ReadStateResult {
  const lenient = options.lenient === true;
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    if (!lenient) {
      throw new StateError("Invalid drawing state: expected an object", input);
    }
    return readState({}, options);
  }
  const raw = input as Record<string, unknown>;

  if (raw.format !== undefined) {
    if (raw.format !== DRAWING_STATE_FORMAT && !lenient) {
      throw new StateError(
        `Unknown format ${JSON.stringify(raw.format)}; expected "${DRAWING_STATE_FORMAT}"`,
        raw.format
      );
    }
  } else if (!Array.isArray(raw.shapes) && !lenient) {
    // Without a format, `shapes` is how a doodl.state is recognised.
    throw new StateError(
      "Invalid drawing state: expected a shapes array",
      input
    );
  }

  // A missing version is version 1: the two shapes-only forms (a bare
  // `{ shapes }` and the unversioned legacy file) predate the envelope.
  assertNotNewer(raw.version, raw.shapeVersion);
  const version = versionOf(raw.version, "version", lenient);
  const shapeVersion = versionOf(raw.shapeVersion, "shapeVersion", lenient);
  // Envelope migrations would run here, one per version below the current
  // one. There are none: version 1 is the only one ever written.

  let rawShapes: unknown[] = [];
  if (Array.isArray(raw.shapes)) {
    rawShapes = raw.shapes;
  } else if (!lenient) {
    throw new StateError(
      "Invalid drawing state: expected a shapes array",
      input
    );
  }
  const migrated = migrateShapes(rawShapes, shapeVersion);
  const { shapes, dropped } = validateShapes(migrated);

  // Metadata is optional; a malformed one is dropped, not an error.
  const { format, version: v, shapeVersion: sv, shapes: s, metadata, ...rest } = raw;
  return {
    state: makeEnvelope(shapes, isValidMetadata(metadata) ? metadata : undefined, rest),
    version,
    dropped,
  };
}

/**
 * Parse JSON text and read it (see `readState`).
 *
 * @throws StateError when the text is not JSON, or as `readState`
 */
export function readStateJSON(json: string): ReadStateResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    throw new StateError("Invalid JSON", error);
  }
  return readState(parsed);
}

/**
 * Build a `doodl.state` envelope at the current format and shape versions: the
 * one place that writes it (the reader, `serializeState`, `mergeStates` and the
 * document's `getState` all come here). `rest` is the unknown top-level fields
 * to keep; `format`, `version`, `shapeVersion`, `shapes` and `metadata` in it
 * are ignored. The envelope comes first, then `metadata`, then `rest`.
 */
export function makeEnvelope(
  shapes: DrawShape[],
  metadata?: DrawingMetadata,
  rest: Record<string, unknown> = {}
): DrawingState {
  return orderEnvelope({
    ...rest,
    format: DRAWING_STATE_FORMAT,
    version: DRAWING_STATE_VERSION,
    shapeVersion: SHAPE_VERSION,
    shapes,
    ...(metadata !== undefined ? { metadata } : {}),
  });
}

/**
 * Put `format`, `version` and `shapeVersion` first, so a written file starts
 * with its envelope.
 */
export function orderEnvelope(state: DrawingState): DrawingState {
  const { format, version, shapeVersion, shapes, metadata, ...rest } = state;
  return {
    format,
    version,
    shapeVersion,
    shapes,
    ...(metadata !== undefined ? { metadata } : {}),
    ...rest,
  };
}
