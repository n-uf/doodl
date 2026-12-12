/**
 * Per-frame render context for shape painters.
 *
 * RenderDriver sets this before drawing so shape modules can honor
 * pixel-snapping and screen-space stroke widths without threading options
 * through every render signature.
 */

import type { MarkerSettings } from "../../text-highlight/render";

export interface ShapeRenderContext {
  /** When true, axis-aligned rects snap to device pixels */
  enablePixelSnapping: boolean;
  /** Page → CSS scale factor currently applied via the context transform */
  scale: number;
  /**
   * The thinnest a scaled stroke is drawn, in CSS px (default 0: no floor).
   * Set by RenderDriver from the instance's `minStrokePx`; a painter called
   * outside a render (an export) sees none.
   */
  minStrokePx?: number;
  /**
   * When true, a selected mark shows its frame without resize handles (a press on them
   * would not resize it). Set by RenderDriver from the view.
   */
  hideHandles?: boolean;
  /**
   * The marker look the document being drawn sets itself (only its own fields, set by
   * its view for each render). Each field not set here, and all of them when unset, is
   * the page-wide default as it is when drawing (`setMarkerSettings`).
   */
  markerSettings?: Partial<MarkerSettings>;
}

const DEFAULT_SHAPE_RENDER_CONTEXT: ShapeRenderContext = {
  enablePixelSnapping: true,
  scale: 1,
};

let activeContext: ShapeRenderContext = DEFAULT_SHAPE_RENDER_CONTEXT;

/**
 * Read the active shape render context (defaults when unset).
 */
export function getShapeRenderContext(): ShapeRenderContext {
  return activeContext;
}

/**
 * Replace the active shape render context.
 */
export function setShapeRenderContext(context: ShapeRenderContext): void {
  activeContext = context;
}

/**
 * Run `fn` with a temporary shape render context, then restore the previous one.
 */
export function runWithShapeRenderContext<T>(
  context: ShapeRenderContext,
  fn: () => T
): T {
  const previous = activeContext;
  activeContext = context;
  try {
    return fn();
  } finally {
    activeContext = previous;
  }
}
