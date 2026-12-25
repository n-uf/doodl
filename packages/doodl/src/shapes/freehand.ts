import type { FreehandShape, ShapeDef, ShapeInit } from "../contracts";
import { defineBuiltIn } from "./common/built-in";
import { makeShape } from "./common/fields";
import { freehandModel } from "./freehand/model";
import { freehandPainter } from "./freehand/paint";

/** A stroke of a pen, as wide as it was pressed where the pen says so. */
export const freehandShape: ShapeDef<"freehand", FreehandShape> = /* @__PURE__ */ defineBuiltIn(freehandModel, freehandPainter);

/** A new stroke. */
export const createFreehand: (init: ShapeInit<FreehandShape>) => FreehandShape = (init) => makeShape("freehand", init);
