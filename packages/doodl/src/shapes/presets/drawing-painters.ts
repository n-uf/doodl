import { ellipsePainter } from "../ellipse/paint";
import { freehandPainter } from "../freehand/paint";
import { linePainter } from "../line/paint";
import { rectPainter } from "../rect/paint";

/** The painters of `drawingShapes`: rect, ellipse, line and freehand. */
export const drawingPainters = [rectPainter, ellipsePainter, linePainter, freehandPainter] as const;
