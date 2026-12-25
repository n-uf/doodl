import { ellipseShape } from "../ellipse";
import { freehandShape } from "../freehand";
import { lineShape } from "../line";
import { rectShape } from "../rect";

/** The shapes to draw on a page with: rect, ellipse, line and freehand. */
export const drawingShapes = [rectShape, ellipseShape, lineShape, freehandShape] as const;
