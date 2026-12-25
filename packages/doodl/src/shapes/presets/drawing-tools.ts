// Apart from `drawing-shapes.ts`: an app can show a drawing first and load the tools later, and a bundler splits by file.
import { arrowTool } from "../tools/arrow-tool";
import { ellipseTool } from "../tools/ellipse-tool";
import { freehandTool } from "../tools/freehand-tool";
import { highlighterTool } from "../tools/highlighter-tool";
import { lineTool } from "../tools/line-tool";
import { rectTool } from "../tools/rect-tool";

/** The tools that make `drawingShapes`. Add `selectTool()` to have them selected, and `eraserTool` to wipe them. */
export const drawingTools = [rectTool, ellipseTool, lineTool, arrowTool, freehandTool, highlighterTool] as const;
