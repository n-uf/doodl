// Apart from `standard-shapes.ts`, for the same reason as `drawing-tools.ts`.
import { arrowTool } from "../tools/arrow-tool";
import { ellipseTool } from "../tools/ellipse-tool";
import { eraserTool } from "../tools/eraser-tool";
import { freehandTool } from "../tools/freehand-tool";
import { highlighterTool } from "../tools/highlighter-tool";
import { lineTool } from "../tools/line-tool";
import { polygonTool } from "../tools/polygon-tool";
import { rectTool } from "../tools/rect-tool";
import { textTool } from "../tools/text-tool";

/** All nine tools of this entry. `selectTool()` is in `@n-uf/doodl`, the text tools are in `@n-uf/doodl/text-layer`. */
export const standardTools = [
  rectTool,
  ellipseTool,
  lineTool,
  arrowTool,
  freehandTool,
  highlighterTool,
  polygonTool,
  textTool,
  eraserTool,
] as const;
