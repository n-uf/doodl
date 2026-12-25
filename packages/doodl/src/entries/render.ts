/** `@n-uf/doodl/render`: shows shapes on a canvas and does nothing else with them. Each painter is in a bundle only if it is used. */
export { definePainter } from "../kernel/define";
export { createRenderer } from "../render/create-renderer";
export { ellipsePainter } from "../shapes/ellipse/paint";
export { freehandPainter } from "../shapes/freehand/paint";
export { linePainter } from "../shapes/line/paint";
export { organicMarker } from "../shapes/organic-marker";
export { polygonPainter } from "../shapes/polygon/paint";
export { drawingPainters } from "../shapes/presets/drawing-painters";
export { standardPainters } from "../shapes/presets/standard-painters";
export { rectPainter } from "../shapes/rect/paint";
export { textMarkupPainter } from "../shapes/text-markup/paint";
export { textPainter } from "../shapes/text/paint";

export type { AnyShapePainter, PaintOptions, ShapePainter, ShapeRenderContext, ShapeRenderer } from "../contracts";
export type { OrganicMarkerSettings } from "../shapes/organic-marker";
