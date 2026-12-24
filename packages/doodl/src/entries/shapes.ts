/** `@n-uf/doodl/shapes`: the built-in shapes and the tools that draw them. Each one is in a bundle only if it is used. */
export { createEllipse, ellipseShape } from "../shapes/ellipse";
export { createFreehand, freehandShape } from "../shapes/freehand";
export { createInkBrackets, createUnderline } from "../shapes/ink-chrome";
export { createLine, lineShape } from "../shapes/line";
export { organicMarker } from "../shapes/organic-marker";
export { createPolygon, polygonShape } from "../shapes/polygon";
export { drawingShapes, drawingTools } from "../shapes/presets/drawing";
export { standardShapes, standardTools } from "../shapes/presets/standard";
export { createRect, rectShape } from "../shapes/rect";
export { simplifyPath } from "../shapes/simplify-path";
export { createText, textShape } from "../shapes/text";
export { createTextMarkup, textMarkupShape } from "../shapes/text-markup";
export { arrowTool } from "../shapes/tools/arrow-tool";
export { ellipseTool } from "../shapes/tools/ellipse-tool";
export { eraserTool } from "../shapes/tools/eraser-tool";
export { freehandTool } from "../shapes/tools/freehand-tool";
export { highlighterTool } from "../shapes/tools/highlighter-tool";
export { lineTool } from "../shapes/tools/line-tool";
export { polygonTool } from "../shapes/tools/polygon-tool";
export { rectTool } from "../shapes/tools/rect-tool";
export { textTool } from "../shapes/tools/text-tool";

export type { EllipseShape, FreehandShape, LineShape, PolygonShape, RectShape, TextMarkupShape, TextShape } from "../contracts";
export type { OrganicMarkerSettings } from "../shapes/organic-marker";
