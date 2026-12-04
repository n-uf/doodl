/**
 * State type definitions for Doodl
 */

import type { DrawShape } from "../shapes";
import type { DrawTool } from "../tools";
import type { ShapeStyle } from "./style";

// =============================================================================
// DRAWING STATE
// =============================================================================

/**
 * Current version of the state format
 */
export const DRAWING_STATE_VERSION = 1;

/**
 * Format id of a saved drawing (`"format"` in the JSON envelope).
 */
export const DRAWING_STATE_FORMAT = "doodl.state";

/**
 * Version of the stored shape fields, written as `"shapeVersion"` beside every
 * list of shapes in a saved file.
 *
 * Bump it on any change to a built-in shape's stored fields beyond adding an
 * optional one, and add the migration to `migrateShapes` in the same change.
 * That includes **a new built-in shape type and a new value of any stored
 * enum** (`pathMode`, `fontStyle`, `textAlign`, `strokeAlign`, a line cap, an
 * outline style, a blend mode, a behavior preset ...). An older release drops
 * a shape it does not know without a word; the bump is what makes it refuse the
 * whole file as "made by a newer doodl" instead. `shape-schema.test.ts` pins the
 * version 1 lists and fails until the bump and the pin are updated together.
 */
export const SHAPE_VERSION = 1;

/**
 * Metadata for a drawing state
 */
export interface DrawingMetadata {
  /** Creation timestamp (ISO 8601) */
  createdAt: string;
  /** Last modification timestamp (ISO 8601) */
  modifiedAt: string;
  /** Source identifier (consumer-defined) */
  source?: string;
  /** Page or layer index (consumer-defined) */
  pageIndex?: number;
  /** Custom metadata (consumer-defined) */
  custom?: Record<string, unknown>;
}

/**
 * Complete drawing state (serializable)
 */
export interface DrawingState {
  /**
   * Format id, always `"doodl.state"` when written. Files saved by releases
   * before the envelope have none and are read as `doodl.state` version 1.
   */
  format?: typeof DRAWING_STATE_FORMAT;
  /** State format version */
  version: number;
  /** Version of the stored shape fields (`SHAPE_VERSION` when written; 1 when absent) */
  shapeVersion?: number;
  /** All shapes in the drawing */
  shapes: DrawShape[];
  /** Optional metadata */
  metadata?: DrawingMetadata;
}

/**
 * Create an empty drawing state
 */
export function createEmptyState(
  source?: DrawingMetadata["source"]
): DrawingState {
  const now = new Date().toISOString();
  return {
    format: DRAWING_STATE_FORMAT,
    version: DRAWING_STATE_VERSION,
    shapeVersion: SHAPE_VERSION,
    shapes: [],
    metadata: {
      createdAt: now,
      modifiedAt: now,
      source,
    },
  };
}

// =============================================================================
// RUNTIME STATE
// =============================================================================

/**
 * Selection state
 */
export interface SelectionState {
  /** Set of selected shape IDs */
  selectedIds: Set<string>;
  /** Primary selected shape (for property editing) */
  primaryId: string | null;
}

/**
 * Create empty selection state
 */
export function createEmptySelection(): SelectionState {
  return {
    selectedIds: new Set(),
    primaryId: null,
  };
}

/**
 * Active drawing state (during drawing operation)
 */
export interface ActiveDrawingState {
  /** Whether a drawing operation is in progress */
  isDrawing: boolean;
  /** Starting point of the drawing */
  startPoint: { x: number; y: number } | null;
  /** Current point during drawing */
  currentPoint: { x: number; y: number } | null;
  /** Preview shape (not yet committed) */
  previewShape: DrawShape | null;
  /** Points collected for polygon/freehand */
  collectedPoints: { x: number; y: number }[];
}

/**
 * Create idle active drawing state
 */
export function createIdleDrawingState(): ActiveDrawingState {
  return {
    isDrawing: false,
    startPoint: null,
    currentPoint: null,
    previewShape: null,
    collectedPoints: [],
  };
}

/**
 * Complete runtime state
 */
export interface DoodlRuntimeState {
  /** Persisted drawing state */
  drawing: DrawingState;
  /** Current selection */
  selection: SelectionState;
  /** Active drawing operation */
  activeDrawing: ActiveDrawingState;
  /** Current tool */
  activeTool: DrawTool;
  /** Current style for new shapes */
  currentStyle: ShapeStyle;
  /** History state */
  history: {
    canUndo: boolean;
    canRedo: boolean;
  };
}

// =============================================================================
// STATE UPDATES
// =============================================================================

/**
 * Shape update payload
 */
export interface ShapeUpdate {
  /** Shape ID */
  id: string;
  /** Partial shape properties to update */
  updates: Partial<DrawShape>;
}

/**
 * Batch update for multiple shapes
 */
export interface BatchShapeUpdate {
  /** Updates to apply */
  updates: ShapeUpdate[];
}
