/**
 * StateDriver - Drawing state management
 *
 * Logical container for all DrawingState operations:
 * - Validation (isValid, isValidMetadata)
 * - Serialization (serialize, deserialize)
 * - Utilities (clone, merge, extract, repair, create)
 *
 * Similar to React hooks - bundles related functionality into a cohesive unit.
 */

import { isValidShape } from "../shapes";
import type { DrawingState, DrawShape } from "../types";
import {
  createEmptyState,
  DRAWING_STATE_FORMAT,
  DRAWING_STATE_VERSION,
  SHAPE_VERSION,
} from "../types";
import {
  assertNotNewer,
  isValidMetadata,
  orderEnvelope,
  readState,
  StateError,
} from "./state-format";

// The error class and the metadata check live in state-format (the reader needs
// them); they are part of this driver's public surface.
export { isValidMetadata, StateError };

// =============================================================================
// VALIDATION
// =============================================================================

/**
 * Validate drawing state structure
 *
 * A state from a newer doodl (a `version` or `shapeVersion` above what this
 * release knows) is not valid here: this release cannot vouch for it.
 */
export function isValidState(obj: unknown): obj is DrawingState {
  if (typeof obj !== "object" || obj === null) return false;
  const state = obj as DrawingState;

  // Check version
  if (typeof state.version !== "number") return false;
  if (state.version > DRAWING_STATE_VERSION) return false;
  if (state.shapeVersion !== undefined) {
    if (typeof state.shapeVersion !== "number") return false;
    if (state.shapeVersion > SHAPE_VERSION) return false;
  }

  // Check shapes array
  if (!Array.isArray(state.shapes)) return false;

  // Validate each shape (delegated to shape-centric validators)
  for (const shape of state.shapes) {
    if (!isValidShape(shape)) return false;
  }

  // Metadata is optional but must be valid if present
  if (state.metadata !== undefined) {
    if (!isValidMetadata(state.metadata)) return false;
  }

  return true;
}

// =============================================================================
// SERIALIZATION
// =============================================================================

/**
 * Serialize drawing state to JSON string
 *
 * Always writes the current envelope, so it refuses a state that says it was
 * made by a newer doodl (`version` or `shapeVersion` too high): relabelling its
 * shapes as this release's would hide fields this release does not know.
 *
 * @throws StateError ("made by a newer doodl") for such a state
 */
export function serializeState(state: DrawingState): string {
  assertNotNewer(state.version, state.shapeVersion);
  const serializable = orderEnvelope({
    ...state,
    format: DRAWING_STATE_FORMAT,
    version: DRAWING_STATE_VERSION,
    shapeVersion: SHAPE_VERSION,
    metadata: {
      ...state.metadata,
      modifiedAt: new Date().toISOString(),
      createdAt: state.metadata?.createdAt ?? new Date().toISOString(),
    },
  });

  return JSON.stringify(serializable, null, 2);
}

/**
 * Serialize drawing state to plain object (for embedding)
 */
export function serializeToObject(state: DrawingState): DrawingState {
  return JSON.parse(serializeState(state)) as DrawingState;
}

/**
 * Deserialize drawing state from JSON string
 */
export function deserializeState(json: string): DrawingState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    throw new StateError("Invalid JSON", error);
  }

  return deserializeFromObject(parsed);
}

/**
 * Deserialize drawing state from plain object
 *
 * Strict: reads like `importJSON` (earlier versions are converted, a file from
 * a newer doodl throws), but a shape that is not valid is an error here, not
 * dropped. Use `importJSON` or `repairState` to load what can be loaded.
 */
export function deserializeFromObject(obj: unknown): DrawingState {
  const { state, dropped } = readState(obj);
  const metadata = (obj as { metadata?: unknown }).metadata;
  if (dropped > 0 || (metadata !== undefined && !isValidMetadata(metadata))) {
    throw new StateError("Invalid drawing state structure", obj);
  }
  return state;
}

// =============================================================================
// UTILITIES
// =============================================================================

/**
 * Create a deep clone of drawing state
 */
export function cloneState(state: DrawingState): DrawingState {
  return JSON.parse(JSON.stringify(state)) as DrawingState;
}

/**
 * Merge two drawing states (overlay shapes take precedence)
 */
export function mergeStates(
  base: DrawingState,
  overlay: DrawingState
): DrawingState {
  const overlayIds = new Set(overlay.shapes.map((s) => s.id));
  const baseShapes = base.shapes.filter((s) => !overlayIds.has(s.id));

  return {
    format: DRAWING_STATE_FORMAT,
    version: DRAWING_STATE_VERSION,
    shapeVersion: SHAPE_VERSION,
    shapes: [...baseShapes, ...overlay.shapes],
    metadata: {
      createdAt:
        base.metadata?.createdAt ??
        overlay.metadata?.createdAt ??
        new Date().toISOString(),
      modifiedAt: new Date().toISOString(),
      source: overlay.metadata?.source ?? base.metadata?.source,
      pageIndex: overlay.metadata?.pageIndex ?? base.metadata?.pageIndex,
    },
  };
}

/**
 * Extract shapes from state (shallow copy)
 */
export function extractShapes(state: DrawingState): DrawShape[] {
  return state.shapes.map((shape) => ({ ...shape }));
}

/**
 * Create state from shapes array
 */
export function createFromShapes(
  shapes: DrawShape[],
  source?: string
): DrawingState {
  const state = createEmptyState(source);
  state.shapes = shapes.map((shape) => ({ ...shape }));
  return state;
}

/**
 * Repair malformed state (returns valid state, filtering invalid shapes)
 *
 * Reads like the lenient `initialState`: anything unusable becomes an empty or
 * version 1 state, never an error. Unknown top-level fields are kept. The one exception is a state from a newer
 * doodl (`version` or `shapeVersion` too high), which is not repaired.
 *
 * @throws StateError ("made by a newer doodl") for such a state
 */
export function repairState(state: unknown): DrawingState {
  if (typeof state !== "object" || state === null) {
    return createEmptyState();
  }

  const { state: read } = readState(state, { lenient: true });
  const createdAt = (state as { metadata?: { createdAt?: unknown } }).metadata
    ?.createdAt;
  const now = new Date().toISOString();

  // `read` carries the envelope's unknown top-level fields (a future `space`,
  // say), as `readState` and `serializeState` keep them; repair keeps them too.
  return orderEnvelope({
    ...read,
    metadata: {
      createdAt: typeof createdAt === "string" ? createdAt : now,
      modifiedAt: now,
    },
  });
}
