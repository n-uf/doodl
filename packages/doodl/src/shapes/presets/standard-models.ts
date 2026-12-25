import { ellipseModel } from "../ellipse/model";
import { freehandModel } from "../freehand/model";
import { lineModel } from "../line/model";
import { polygonModel } from "../polygon/model";
import { rectModel } from "../rect/model";
import { textMarkupModel } from "../text-markup/model";
import { textModel } from "../text/model";

/** The models of all seven built-in shapes, as `standardShapes` has them. */
export const standardModels = [rectModel, ellipseModel, lineModel, freehandModel, polygonModel, textModel, textMarkupModel] as const;
