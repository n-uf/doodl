import type { EllipseShape, ShapeDef, ShapeInit } from "../contracts";
import { defineBuiltIn } from "./common/built-in";
import { makeShape } from "./common/fields";
import { ellipseModel } from "./ellipse/model";
import { ellipsePainter } from "./ellipse/paint";

/** An ellipse. */
export const ellipseShape: ShapeDef<"ellipse", EllipseShape> = /* @__PURE__ */ defineBuiltIn(ellipseModel, ellipsePainter);

/** A new ellipse. */
export const createEllipse: (init: ShapeInit<EllipseShape>) => EllipseShape = (init) => makeShape("ellipse", init);
