import type { RectShape, ShapeDef, ShapeInit } from "../contracts";
import { defineBuiltIn } from "./common/built-in";
import { makeShape } from "./common/fields";
import { rectModel } from "./rect/model";
import { rectPainter } from "./rect/paint";

/** A rectangle. */
export const rectShape: ShapeDef<"rect", RectShape> = /* @__PURE__ */ defineBuiltIn(rectModel, rectPainter);

/** A new rectangle. */
export const createRect: (init: ShapeInit<RectShape>) => RectShape = (init) => makeShape("rect", init);
