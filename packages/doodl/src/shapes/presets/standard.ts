import { ellipseShape } from "../ellipse";
import { freehandShape } from "../freehand";
import { lineShape } from "../line";
import { polygonShape } from "../polygon";
import { rectShape } from "../rect";
import { textMarkupShape } from "../text-markup";
import { textShape } from "../text";
import { arrowTool } from "../tools/arrow-tool";
import { ellipseTool } from "../tools/ellipse-tool";
import { eraserTool } from "../tools/eraser-tool";
import { freehandTool } from "../tools/freehand-tool";
import { highlighterTool } from "../tools/highlighter-tool";
import { lineTool } from "../tools/line-tool";
import { polygonTool } from "../tools/polygon-tool";
import { rectTool } from "../tools/rect-tool";
import { textTool } from "../tools/text-tool";

/** All seven built-in shapes. */
export const standardShapes = [rectShape, ellipseShape, lineShape, freehandShape, polygonShape, textShape, textMarkupShape] as const;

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
