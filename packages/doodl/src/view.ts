/**
 * View - what one canvas shows, in one object.
 *
 * The scale, the logical size, the cap on the device pixel ratio, the stroke
 * floor and the hit tolerance used to live in the instance, the render driver,
 * the mouse driver and the selection driver, each with its own copy to keep in
 * step. Now the instance makes one `View` and hands it to the drivers that read
 * it; a change is written once and every reader sees it.
 *
 * One owner changes it: the `Doodl` today (the page view later), which also
 * redraws and rebuilds what depends on it (the spatial index, the selection
 * driver's own scale). A driver holding the view only reads it; the setters
 * `RenderDriver.setScale` and `MouseDriver.setScale` write the shared object,
 * and the second does not redraw, so only the owner should call them.
 *
 * A `View` is a plain object, so it can be passed where a `HitTestView` (scale
 * and `minStrokePx`) is wanted.
 *
 * @internal Not exported from the package. (It still appears in the `.d.ts`
 * through the drivers' `view` option until the build strips internals.)
 */

import { DEFAULT_HIT_TOLERANCE } from "./config";
import { getDevicePixelRatio } from "./shapes/common/utils/canvas";
import { pxToUnits } from "./shapes/common/utils/scale";
import type { MarkerSettings } from "./shapes/text-highlight/render";

export interface View {
  /** Render scale: CSS pixels per shape unit */
  scale: number;
  /**
   * Logical (CSS pixel, unscaled) canvas size. NaN until the render driver,
   * which sizes the canvas, records it (from the canvas's own size when it is
   * made): readers fall back to the canvas's own size meanwhile.
   */
  width: number;
  height: number;
  /** Cap on the device pixel ratio of the canvas buffer (Infinity: no cap) */
  maxDpr: number;
  /** The thinnest a scaled stroke is drawn, in CSS pixels (0: no floor) */
  minStrokePx: number;
  /** Tolerance of a stroke hit test, in CSS pixels */
  hitTolerancePx: number;
  /**
   * A selected mark shows its frame without resize handles: the page view sets it while a
   * press on one would draw (`selectionAdjustingTools`), and while several marks are
   * selected (their common frame has the handles). Not set: handles show.
   */
  hideHandles?: boolean;
  /**
   * The marker fields the document sets itself (`AnnotationDocument.markerSettings`), over
   * the page-wide ones: the page view keeps it up to date. Not set: the page-wide ones.
   */
  markerSettings?: Partial<MarkerSettings>;
}

export interface ViewInit {
  scale?: number;
  /** `undefined`, or a value that is not a positive finite number: no cap */
  maxDevicePixelRatio?: number;
  minStrokePx?: number;
}

/** A cap on the device pixel ratio as the view holds it: no cap is Infinity */
export function toMaxDpr(ratio: number | undefined): number {
  return ratio !== undefined && Number.isFinite(ratio) && ratio > 0
    ? ratio
    : Number.POSITIVE_INFINITY;
}

/** A stroke floor as the view holds it: anything but a positive finite number is 0 */
export function toMinStrokePx(px: number | undefined): number {
  return px !== undefined && Number.isFinite(px) && px > 0 ? px : 0;
}

export function createView(init: ViewInit = {}): View {
  return {
    scale: init.scale ?? 1,
    width: NaN,
    height: NaN,
    maxDpr: toMaxDpr(init.maxDevicePixelRatio),
    minStrokePx: init.minStrokePx ?? 0,
    hitTolerancePx: DEFAULT_HIT_TOLERANCE,
  };
}

/**
 * The device pixel ratio the canvas buffer is sized by: the display's, capped
 * by the view. Only the buffer is affected; CSS size, pointer maths and hit
 * tests stay in CSS pixels.
 */
export function effectiveDpr(view: View): number {
  return Math.min(getDevicePixelRatio(), view.maxDpr);
}

/** The stroke hit tolerance in shape units at the view's scale */
export function hitToleranceUnits(view: View): number {
  return pxToUnits(view.hitTolerancePx, view.scale);
}
