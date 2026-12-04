/**
 * The text style a `textStyle` prop gives on the first render.
 *
 * The instance does not exist yet then (it is made in a layout effect), but
 * `useDoodl` and `<Doodl>` return `textStyle` from the first render and it
 * should already match the prop. The core's `mergeTextStyle` is not exported,
 * so this mirrors its rules; a browser test checks the two agree on valid and
 * invalid input, and the layout effect replaces this with the instance's own
 * `getTextStyle()` as soon as it exists.
 */

import { DEFAULT_TEXT_TOOL_STYLE, type TextStyle } from "@n-uf/doodl";

/** The defaults with the prop's valid fields over them (the core's rules) */
export function initialTextStyle(
  prop: Partial<TextStyle> | undefined
): TextStyle {
  return mergeTextStyleOver({ ...DEFAULT_TEXT_TOOL_STYLE }, prop);
}

/**
 * A complete text style with the valid fields of `prop` over it, by the core's
 * `mergeTextStyle` rules: a field that is not valid is ignored (it keeps
 * `base`'s), `opacity` is clamped, and a `color` key with an undefined value
 * clears the colour.
 */
export function mergeTextStyleOver(
  base: TextStyle,
  prop: Partial<TextStyle> | undefined
): TextStyle {
  const next: TextStyle = { ...base };
  if (!prop) return next;

  if (typeof prop.fontFamily === "string" && prop.fontFamily.trim()) {
    next.fontFamily = prop.fontFamily;
  }
  if (
    typeof prop.fontSize === "number" &&
    Number.isFinite(prop.fontSize) &&
    prop.fontSize > 0
  ) {
    next.fontSize = prop.fontSize;
  }
  const weight = prop.fontWeight;
  if (
    weight === "normal" ||
    weight === "bold" ||
    (typeof weight === "number" && weight >= 1 && weight <= 1000)
  ) {
    next.fontWeight = weight;
  }
  if (prop.fontStyle === "normal" || prop.fontStyle === "italic") {
    next.fontStyle = prop.fontStyle;
  }
  if (
    prop.textAlign === "left" ||
    prop.textAlign === "center" ||
    prop.textAlign === "right"
  ) {
    next.textAlign = prop.textAlign;
  }
  if (typeof prop.opacity === "number" && Number.isFinite(prop.opacity)) {
    next.opacity = Math.min(1, Math.max(0, prop.opacity));
  }
  if ("color" in prop) {
    if (typeof prop.color === "string" && prop.color.trim()) {
      next.color = prop.color;
    } else if (prop.color === undefined) {
      delete next.color;
    }
  }
  return next;
}
