import { ellipseModel } from "../ellipse/model";
import { freehandModel } from "../freehand/model";
import { lineModel } from "../line/model";
import { rectModel } from "../rect/model";

/** The models of `drawingShapes`: rect, ellipse, line and freehand. */
export const drawingModels = [rectModel, ellipseModel, lineModel, freehandModel] as const;
