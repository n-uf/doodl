import { ellipseShape } from "../ellipse";
import { freehandShape } from "../freehand";
import { lineShape } from "../line";
import { rectShape } from "../rect";
import { arrowTool } from "../tools/arrow-tool";
import { ellipseTool } from "../tools/ellipse-tool";
import { freehandTool } from "../tools/freehand-tool";
import { highlighterTool } from "../tools/highlighter-tool";
import { lineTool } from "../tools/line-tool";
import { rectTool } from "../tools/rect-tool";

/** The shapes to draw on a page with: rect, ellipse, line and freehand. */
export const drawingShapes = [rectShape, ellipseShape, lineShape, freehandShape] as const;

/** The tools that make `drawingShapes`. Add `selectTool()` to have them selected, and `eraserTool` to wipe them. */
export const drawingTools = [rectTool, ellipseTool, lineTool, arrowTool, freehandTool, highlighterTool] as const;
