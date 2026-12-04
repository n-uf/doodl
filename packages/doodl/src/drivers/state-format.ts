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

import { getShapeModuleByType } from "../shapes/common/registry";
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
 * Keep the valid shapes of a list and count the rest.
 *
 * A shape is invalid when its type is not registered or its module's validator
 * rejects it. Valid shapes are returned as they are (unknown fields kept) and
 * in their original order.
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
  for (const shape of shapes as unknown[]) {
    if (isKnownValidShape(shape)) valid.push(shape);
  }
  return { shapes: valid, dropped: shapes.length - valid.length };
}

function isKnownValidShape(shape: unknown): shape is DrawShape {
  if (typeof shape !== "object" || shape === null) return false;
  const type = (shape as { type?: unknown }).type;
  if (typeof type !== "string") return false;
  const module = getShapeModuleByType(type);
  return module !== undefined && module.isValid(shape);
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
 * - `format` present: must be `"doodl.state"`.
 * - `format` absent: any object with a `shapes` array is `doodl.state` version 1
 *   when `version` is missing or 1 (`{ "shapes": [...] }`, or a file saved before
 *   the envelope). A larger `version` is refused as newer.
 * - `version` or `shapeVersion` above what this release knows: `StateError`
 *   ("made by a newer doodl").
 * - Shapes are migrated from `shapeVersion` (1 when absent), then invalid ones
 *   are dropped (counted in `dropped`).
 * - Unknown top-level fields are kept.
 *
 * @throws StateError for a file that is not a drawing, or one from a newer doodl
 */
export function readState(input: unknown): ReadStateResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new StateError("Invalid drawing state: expected an object", input);
  }
  const raw = input as Record<string, unknown>;

  if (raw.format !== undefined && raw.format !== DRAWING_STATE_FORMAT) {
    throw new StateError(
      `Unknown format ${JSON.stringify(raw.format)}; expected "${DRAWING_STATE_FORMAT}"`,
      raw.format
    );
  }
  if (!Array.isArray(raw.shapes)) {
    throw new StateError(
      "Invalid drawing state: expected a shapes array",
      input
    );
  }

  // A missing version is version 1: the two shapes-only forms (a bare
  // `{ shapes }` and the unversioned legacy file) predate the envelope.
  const version = raw.version === undefined ? 1 : raw.version;
  if (!isVersionNumber(version)) {
    throw new StateError(
      `Invalid drawing state: version ${String(raw.version)}`,
      raw.version
    );
  }
  if (version > DRAWING_STATE_VERSION) {
    throw newerDoodlError("version", version, DRAWING_STATE_VERSION);
  }
  // Envelope migrations would run here, one per version below the current
  // one. There are none: version 1 is the only one ever written.

  const shapeVersion = raw.shapeVersion === undefined ? 1 : raw.shapeVersion;
  const migrated = migrateShapes(raw.shapes, shapeVersion as number);
  const { shapes, dropped } = validateShapes(migrated);

  const state: DrawingState = {
    ...raw,
    format: DRAWING_STATE_FORMAT,
    version: DRAWING_STATE_VERSION,
    shapeVersion: SHAPE_VERSION,
    shapes,
  };
  // Metadata is optional; a malformed one is dropped, not an error.
  if (raw.metadata !== undefined && !isValidMetadata(raw.metadata)) {
    delete state.metadata;
  } else if (raw.metadata !== undefined) {
    state.metadata = raw.metadata as DrawingMetadata;
  }

  return { state: orderEnvelope(state), version, dropped };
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
