import type { LineShape, ShapeDef, ShapeInit } from "../contracts";
import { defineBuiltIn } from "./common/built-in";
import { makeShape } from "./common/fields";
import { lineModel } from "./line/model";
import { linePainter } from "./line/paint";

/** A line, an arrow or a curve with one bend. Its handles are its ends and its middle. */
export const lineShape: ShapeDef<"line", LineShape> = /* @__PURE__ */ defineBuiltIn(lineModel, linePainter);

/** A new line. */
export const createLine: (init: ShapeInit<LineShape>) => LineShape = (init) => makeShape("line", init);
