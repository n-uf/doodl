/**
 * Text shape type definitions
 */

import type { Bounds, Point } from "../../types/geometry";
import type { ShapeStyle } from "../../types/style";
import type { DrawShape } from "../common/registry";
import { generateShapeId } from "../common/registry";
import { cachedTextWidth } from "./measure";

/**
 * Text alignment options
 */
export type TextAlign = "left" | "center" | "right";

/**
 * Text vertical alignment options
 */
export type TextBaseline = "top" | "middle" | "bottom";

/**
 * Text shape
 */
export interface TextShape extends DrawShape {
  type: "text";
  /** Text content */
  text: string;
  /** Position X (based on alignment) */
  x: number;
  /** Position Y (based on baseline) */
  y: number;
  /** Font size in pixels */
  fontSize: number;
  /** Font family */
  fontFamily: string;
  /** Font weight */
  fontWeight?: "normal" | "bold" | number;
  /** Font style */
  fontStyle?: "normal" | "italic";
  /** Text alignment */
  textAlign?: TextAlign;
  /** Text baseline */
  textBaseline?: TextBaseline;
  /** Maximum width (for wrapping, optional) */
  maxWidth?: number;
  /** Rotation in degrees (optional) */
  rotation?: number;
}

/**
 * Default text style
 */
export const DEFAULT_TEXT_STYLE: ShapeStyle = {
  fill: "#000000",
  fillOpacity: 1,
  stroke: "none",
  strokeWidth: 0,
};

/**
 * Default font settings
 */
export const DEFAULT_FONT_SIZE = 16;
export const DEFAULT_FONT_FAMILY = "sans-serif";

/**
 * Generic CSS font families that every browser resolves without loading
 * anything. The library loads no fonts; a host that wants a web font loads it
 * itself and passes its family name to `setTextStyle`.
 */
export const GENERIC_FONT_FAMILIES = [
  "sans-serif",
  "serif",
  "monospace",
  "cursive",
  "system-ui",
] as const;

/**
 * Style of text created by the text tool (the "text style for new text").
 *
 * Field names follow {@link TextShape}. `color` and `opacity` are not shape
 * fields: when text is created they become `style.fill` and
 * `style.fillOpacity`, so a saved drawing carries no extra data.
 */
export interface TextStyle {
  /**
   * Any CSS font-family list. The library loads no fonts: load a web font
   * first, and call `remeasureText()` after it loads if text already uses it.
   */
  fontFamily: string;
  /** Font size in shape units (CSS px at scale 1) */
  fontSize: number;
  fontWeight: NonNullable<TextShape["fontWeight"]>;
  fontStyle: NonNullable<TextShape["fontStyle"]>;
  textAlign: NonNullable<TextShape["textAlign"]>;
  /** Text colour. Unset: new text takes the drawing style's fill. */
  color?: string;
  /** Text opacity, 0 to 1 (default 1) */
  opacity: number;
}

/**
 * Defaults of the text style for new text. (`DEFAULT_TEXT_STYLE` is a
 * `ShapeStyle`, the fill and stroke new text starts from.)
 */
export const DEFAULT_TEXT_TOOL_STYLE: Readonly<TextStyle> = {
  fontFamily: DEFAULT_FONT_FAMILY,
  fontSize: DEFAULT_FONT_SIZE,
  fontWeight: "normal",
  fontStyle: "normal",
  textAlign: "left",
  opacity: 1,
};

/**
 * Merge a partial text style over a complete one. Values that are not valid
 * are ignored (a non-positive or non-finite `fontSize`, a weight outside
 * 1-1000 or not "normal"/"bold", an unknown style or alignment, an empty
 * family); `opacity` is clamped to 0..1. An
 * explicit `color: undefined` clears the colour so new text follows the
 * drawing fill again.
 */
export function mergeTextStyle(
  base: TextStyle,
  partial: Partial<TextStyle> | undefined
): TextStyle {
  const next: TextStyle = { ...base };
  if (!partial) return next;

  if (typeof partial.fontFamily === "string" && partial.fontFamily.trim()) {
    next.fontFamily = partial.fontFamily;
  }
  if (
    typeof partial.fontSize === "number" &&
    Number.isFinite(partial.fontSize) &&
    partial.fontSize > 0
  ) {
    next.fontSize = partial.fontSize;
  }
  const weight = partial.fontWeight;
  if (
    weight === "normal" ||
    weight === "bold" ||
    (typeof weight === "number" && weight >= 1 && weight <= 1000)
  ) {
    next.fontWeight = weight;
  }
  if (partial.fontStyle === "normal" || partial.fontStyle === "italic") {
    next.fontStyle = partial.fontStyle;
  }
  if (
    partial.textAlign === "left" ||
    partial.textAlign === "center" ||
    partial.textAlign === "right"
  ) {
    next.textAlign = partial.textAlign;
  }
  if (
    typeof partial.opacity === "number" &&
    Number.isFinite(partial.opacity)
  ) {
    next.opacity = Math.min(1, Math.max(0, partial.opacity));
  }
  if ("color" in partial) {
    if (typeof partial.color === "string" && partial.color.trim()) {
      next.color = partial.color;
    } else if (partial.color === undefined) {
      delete next.color;
    }
  }
  return next;
}

/**
 * Create a text shape
 */
export function createTextShape(
  text: string,
  x: number,
  y: number,
  options: {
    fontSize?: number;
    fontFamily?: string;
    fontWeight?: "normal" | "bold" | number;
    fontStyle?: "normal" | "italic";
    textAlign?: TextAlign;
    textBaseline?: TextBaseline;
    maxWidth?: number;
    style?: ShapeStyle;
  } = {}
): TextShape {
  return {
    id: generateShapeId(),
    type: "text",
    text,
    x,
    y,
    fontSize: options.fontSize ?? DEFAULT_FONT_SIZE,
    fontFamily: options.fontFamily ?? DEFAULT_FONT_FAMILY,
    fontWeight: options.fontWeight,
    fontStyle: options.fontStyle,
    textAlign: options.textAlign ?? "left",
    textBaseline: options.textBaseline ?? "top",
    maxWidth: options.maxWidth,
    style: options.style ?? { ...DEFAULT_TEXT_STYLE },
  };
}

/**
 * Get bounding box of a text shape
 * Note: This requires a canvas context for accurate measurement. Without one
 * (or when the context measures nothing, as a stubbed canvas does), the width
 * is estimated from the font size and text length.
 */
export function getTextBounds(
  text: TextShape,
  ctx?: CanvasRenderingContext2D
): Bounds {
  let estimatedWidth = text.text.length * text.fontSize * 0.6;
  // `ctx` is checked by shape, not by truthiness: `shapes.map(getShapeBounds)`
  // passes the array index in its place.
  if (typeof ctx?.measureText === "function") {
    const measured = cachedTextWidth(text, ctx, () =>
      measureTextWidth(text, ctx)
    );
    if (Number.isFinite(measured) && (measured > 0 || text.text === "")) {
      // Drawn text is squeezed to `maxWidth`, so it never extends past it
      estimatedWidth =
        text.maxWidth && text.maxWidth > 0
          ? Math.min(measured, text.maxWidth)
          : measured;
    }
  }
  const height = text.fontSize * 1.2; // Line height approximation

  let x = text.x;
  let y = text.y;

  // Adjust x based on text alignment
  const align = text.textAlign ?? "left";
  if (align === "center") {
    x -= estimatedWidth / 2;
  } else if (align === "right") {
    x -= estimatedWidth;
  }

  // Adjust y based on baseline
  const baseline = text.textBaseline ?? "top";
  if (baseline === "middle") {
    y -= height / 2;
  } else if (baseline === "bottom") {
    y -= height;
  }

  return {
    x,
    y,
    width: estimatedWidth,
    height,
  };
}

/**
 * Measure text width using canvas context
 */
export function measureTextWidth(
  text: TextShape,
  ctx: CanvasRenderingContext2D
): number {
  ctx.save();
  ctx.font = buildFontString(text);
  const metrics = ctx.measureText(text.text);
  ctx.restore();
  return metrics.width;
}

/**
 * Build CSS font string from text shape properties
 */
export function buildFontString(text: TextShape): string {
  const style = text.fontStyle ?? "normal";
  const weight = text.fontWeight ?? "normal";
  const size = `${text.fontSize}px`;
  const family = text.fontFamily;
  return `${style} ${weight} ${size} ${family}`;
}

/**
 * Get text position
 */
export function getTextPosition(text: TextShape): Point {
  return { x: text.x, y: text.y };
}
