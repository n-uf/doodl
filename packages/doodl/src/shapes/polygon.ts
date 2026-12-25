import type { PolygonShape, ShapeDef, ShapeInit } from "../contracts";
import { defineBuiltIn } from "./common/built-in";
import { makeShape } from "./common/fields";
import { polygonModel } from "./polygon/model";
import { polygonPainter } from "./polygon/paint";

/** A closed polygon. Its vertices are its handles in vertex mode. */
export const polygonShape: ShapeDef<"polygon", PolygonShape> = /* @__PURE__ */ defineBuiltIn(polygonModel, polygonPainter);

/** A new polygon. */
export const createPolygon: (init: ShapeInit<PolygonShape>) => PolygonShape = (init) => makeShape("polygon", init);
