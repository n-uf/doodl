/**
 * Doodl Configuration
 *
 * Centralized configuration for thresholds and defaults.
 * Values can be overridden via DoodlOptions.
 */

// =============================================================================
// DRAWING THRESHOLDS
// =============================================================================

/**
 * Minimum size for a valid shape (in pixels)
 */
export const MIN_SHAPE_SIZE = 2;

/**
 * Distance threshold to close polygon by clicking near start (in pixels)
 */
export const POLYGON_CLOSE_THRESHOLD = 15;

/**
 * Minimum vertices required for a valid polygon
 */
export const MIN_POLYGON_VERTICES = 3;

/**
 * Tolerance for stroke hit testing, in CSS pixels on screen. Every hit and
 * handle size below is in CSS pixels: the instance divides it by its render
 * scale where it is used, so it is the same on screen at any zoom.
 * The stroke's own half width comes on top of it, so a thick stroke is hit
 * along its whole width.
 */
export const DEFAULT_HIT_TOLERANCE = 6;

// =============================================================================
// SELECTION THRESHOLDS
// =============================================================================

/**
 * Handle hit padding: extra CSS pixels on each side of a resize handle
 * (a 19 px hit box around a 9 px handle)
 */
export const HANDLE_HIT_TOLERANCE = 5;

/** Resize handle size, drawn and hit-tested (CSS pixels) */
export const HANDLE_SIZE = 9;

/** Vertex handle diameter in vertex edit mode (CSS pixels) */
export const VERTEX_HANDLE_SIZE = 8;

/** Hit radius around a polygon vertex in vertex edit mode (CSS pixels) */
export const VERTEX_HIT_TOLERANCE = 8;

/** Hit distance to a polygon edge, to add a vertex (CSS pixels) */
export const EDGE_HIT_TOLERANCE = 8;

// =============================================================================
// PATH SIMPLIFICATION
// =============================================================================

/**
 * Default epsilon for Ramer-Douglas-Peucker simplification
 */
export const DEFAULT_SIMPLIFICATION_EPSILON = 2;

/**
 * Minimum points to keep after simplification
 */
export const MIN_SIMPLIFIED_POINTS = 3;

// =============================================================================
// HISTORY
// =============================================================================

/**
 * Default maximum history size for undo/redo
 */
export const DEFAULT_HISTORY_SIZE = 50;

// =============================================================================
// FONTS
// =============================================================================

/**
 * Default font size and family for text shapes. One source: the text shape
 * module owns them; they are re-exported here for configuration readers.
 */
export { DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE } from "./shapes/text/types";
