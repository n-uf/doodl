import { ellipsePainter } from "../ellipse/paint";
import { freehandPainter } from "../freehand/paint";
import { linePainter } from "../line/paint";
import { polygonPainter } from "../polygon/paint";
import { rectPainter } from "../rect/paint";
import { textMarkupPainter } from "../text-markup/paint";
import { textPainter } from "../text/paint";

/** The painters of all seven built-in shapes, as `standardShapes` has them. */
export const standardPainters = [rectPainter, ellipsePainter, linePainter, freehandPainter, polygonPainter, textPainter, textMarkupPainter] as const;
