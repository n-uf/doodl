import type { ShapeDef, ShapeInit, ShapeStyle, TextShape } from "../contracts";
import { defineBuiltIn } from "./common/built-in";
import { makeShape } from "./common/fields";
import { textModel } from "./text/model";
import { textPainter } from "./text/paint";

/** New text is black and has no stroke: the drawing style's would outline its letters. */
const TEXT_STYLE: ShapeStyle = { fill: "#000000", fillOpacity: 1, stroke: "none", strokeWidth: 0 };

/** Text of one or more lines, with a box behind it if you like. */
export const textShape: ShapeDef<"text", TextShape> = /* @__PURE__ */ defineBuiltIn(textModel, textPainter);

/** A new text. */
export const createText: (init: ShapeInit<TextShape>) => TextShape = (init) => makeShape("text", init, TEXT_STYLE);
