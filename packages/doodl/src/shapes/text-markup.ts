import type { ShapeDef, ShapeInit, ShapeStyle, TextMarkupShape } from "../contracts";
import { DEFAULT_STYLE, HIGHLIGHT_STYLE } from "../kernel/styles";
import { defineBuiltIn } from "./common/built-in";
import { makeShape } from "./common/fields";
import { textMarkupModel } from "./text-markup/model";
import { textMarkupPainter } from "./text-markup/paint";

/** A highlight, underline, strikeout or squiggly line on the text of a page. */
export const textMarkupShape: ShapeDef<"text-markup", TextMarkupShape> = /* @__PURE__ */ defineBuiltIn(textMarkupModel, textMarkupPainter);

/** The drawing style's stroke, for a line on the text. */
const LINE_STYLE: ShapeStyle = /* @__PURE__ */ (() => ({ ...DEFAULT_STYLE, fill: "none" }))();

/** A new text markup. */
export const createTextMarkup: (init: ShapeInit<TextMarkupShape>) => TextMarkupShape = (init) =>
  makeShape("text-markup", init, init.kind === "highlight" ? HIGHLIGHT_STYLE : LINE_STYLE);
