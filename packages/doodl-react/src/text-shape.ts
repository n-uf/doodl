/**
 * Text shapes made by the inline editor.
 *
 * The core's text tool builds a shape from the instance's text style
 * (`getTextStyle()`) and the drawing style; the editor here has to build the
 * same shape, so new text is the same from either path. The core exports no
 * helper for it, so this is the one place the rule lives in doodl-react.
 */

import {
  DEFAULT_TEXT_STYLE,
  generateShapeId,
  type ShapeStyle,
  type TextShape,
  type TextStyle,
} from "@n-uf/doodl";

/**
 * The `style` of new text: starts from `DEFAULT_TEXT_STYLE` (opaque, never
 * outlined), then `fill` is the text style's colour, else the drawing fill, and
 * `fillOpacity` is the text style's opacity.
 */
export function newTextShapeStyle(
  textStyle: TextStyle,
  drawingStyle: ShapeStyle
): ShapeStyle {
  const drawingFill =
    drawingStyle.fill && drawingStyle.fill !== "none"
      ? drawingStyle.fill
      : DEFAULT_TEXT_STYLE.fill;
  return {
    ...DEFAULT_TEXT_STYLE,
    fill: textStyle.color ?? drawingFill,
    fillOpacity: textStyle.opacity,
  };
}

/** A text shape in the given text style, as the core's text tool makes it */
export function createStyledTextShape(
  text: string,
  x: number,
  y: number,
  textStyle: TextStyle,
  drawingStyle: ShapeStyle
): TextShape {
  // The same literal as the core's text controller (so no `maxWidth` key, which
  // `createTextShape` would add as undefined): the shapes are `toStrictEqual`
  return {
    id: generateShapeId(),
    type: "text",
    text,
    x,
    y,
    fontSize: textStyle.fontSize,
    fontFamily: textStyle.fontFamily,
    // "normal" is the shape's default, so it is left out, as the core does
    fontWeight:
      textStyle.fontWeight === "normal" ? undefined : textStyle.fontWeight,
    fontStyle:
      textStyle.fontStyle === "normal" ? undefined : textStyle.fontStyle,
    textAlign: textStyle.textAlign,
    textBaseline: "top",
    style: newTextShapeStyle(textStyle, drawingStyle),
  };
}
