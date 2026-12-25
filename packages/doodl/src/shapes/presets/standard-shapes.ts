import { ellipseShape } from "../ellipse";
import { freehandShape } from "../freehand";
import { lineShape } from "../line";
import { polygonShape } from "../polygon";
import { rectShape } from "../rect";
import { textMarkupShape } from "../text-markup";
import { textShape } from "../text";

/** All seven built-in shapes. */
export const standardShapes = [rectShape, ellipseShape, lineShape, freehandShape, polygonShape, textShape, textMarkupShape] as const;
