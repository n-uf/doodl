/** How a shape gets on a canvas. An SVG is painted by the same calls, see `export/svg-canvas.ts`. */
import type { Bounds, OrientedBox, ShapeRenderContext, ShapeShadow, ShapeStyle } from "../../contracts";
import { isPainted } from "../../kernel/styles";

export type PathSink = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "quadraticCurveTo" | "ellipse" | "closePath">;
/** Draws an outline. */
export type Trace = (path: PathSink) => void;
/** An outline to be filled or stroked, or what paints itself (letters) and says so with `true`. */
export type Mark = (ctx: CanvasRenderingContext2D, isStroke: boolean) => void | true;
export type View = Partial<ShapeRenderContext>;

/** How a mark looks in the modes that paint a shape weaker. */
export interface Tone {
  /** Its colour as glass. */
  readonly glass: string;
  /** The part of its opacity that is left when it is muted. */
  readonly muted: number;
}

/** What a shape paints with. Each call paints nothing where the style has no such colour. */
export interface Pen {
  /** With the style's fill, or a colour of the shape's own. */
  fill(mark: Mark, color?: string, tone?: Tone): void;
  /** With the style's stroke, or parts of the shape's own. The width 0: the mark is the stroke's whole area. */
  stroke(mark: Mark, own?: { readonly color?: string; readonly width?: number; readonly dash?: readonly number[]; readonly tone?: Tone }): void;
}

/** Page units of one CSS pixel. */
const pixelOf = (view: View): number => 1 / (view.scale || 1);

/** Page units of one unit of the style's lengths. */
export const unitOf = (style: ShapeStyle, view: View = {}): number => (style.screenSpaceStroke ? pixelOf(view) : 1);

/** The width a stroke is painted with, in page units. 0: there is none. */
export function strokeWidthOf(style: ShapeStyle, view: View = {}): number {
  const { stroke, strokeWidth = 2 } = style;
  return isPainted(stroke) && strokeWidth > 0 ? Math.max(strokeWidth * unitOf(style, view), (view.minStrokePx ?? 0) * pixelOf(view)) : 0;
}

/** A box, `by` larger on each side. With a radius its corners are round, with the radius `Infinity` it is an ellipse. */
export const traceBox =
  ({ cx, cy, width, height }: OrientedBox, radius = 0, by = 0): Trace =>
  (path) => {
    const w = Math.max(width / 2 + by, 0);
    const h = Math.max(height / 2 + by, 0);
    // (a sharp corner stays sharp)
    const corner = radius && Math.max(radius + by, 0);
    const rx = Math.min(corner, w, corner < Infinity ? h : w);
    const ry = Math.min(corner, h, corner < Infinity ? w : h);
    for (let i = 0; i < 4; i++) {
      const sx = i % 3 ? 1 : -1;
      const sy = i > 1 ? 1 : -1;
      path[i ? "lineTo" : "moveTo"](cx + sx * (i % 2 ? w - rx : w), cy + sy * (i % 2 ? h : h - ry));
      if (rx && ry) path.ellipse(cx + sx * (w - rx), cy + sy * (h - ry), rx, ry, 0, ((i + 2) * Math.PI) / 2, ((i + 3) * Math.PI) / 2);
    }
    path.closePath();
  };

/**
 * Glass is grey, whatever the shape's colours are. It is multiplied, so what is under it stays readable. An area is
 * a tint, and a line has a contrast of 3 to 1 on white, the least of WCAG for what is not text. (Letters: `text.ts`.)
 */
const AREA: Tone = { glass: "rgba(156,163,175,.3)", muted: 0.5 };
const LINE: Tone = { glass: "rgba(107,114,128,.77)", muted: 0.5 };

/**
 * Paints a shape: what `draw` does, with the style's shadow, and then the style's outline around `box`.
 * Everything is turned with the box. `radius` is the outline's, as in `traceBox`; `cap` and `join` are for
 * a style that names none.
 */
export function paint(
  ctx: CanvasRenderingContext2D,
  style: ShapeStyle,
  view: View,
  box: OrientedBox,
  draw: (pen: Pen) => void,
  radius = 0,
  cap: CanvasLineCap = "butt",
  join: CanvasLineJoin = "miter"
): void {
  const { cx, cy, rotation } = box;
  const { styleMode = "normal", dpr = 1 } = view;
  const { outline, blendMode = "normal" } = style;
  const unit = unitOf(style, view);
  const isGlass = styleMode === "glass";
  /** The width 0: an area. */
  const put = (mark: Mark, color: string | undefined, { glass, muted }: Tone, opacity = 1, width = 0, dash: readonly number[] = []): void => {
    if (!isPainted(color)) return;
    ctx.globalAlpha = isGlass ? 1 : opacity * (styleMode === "muted" ? muted : styleMode === "ghost" ? 0.3 : 1);
    ctx.fillStyle = ctx.strokeStyle = isGlass ? glass : color;
    ctx.setLineDash(dash.map((length) => length * unit));
    ctx.beginPath();
    if (width) ctx.lineWidth = width;
    if (mark(ctx, width > 0)) return;
    if (width) ctx.stroke();
    else ctx.fill();
  };
  // (a canvas does not scale a shadow: its lengths are device pixels)
  const shade = ({ color, blur = 0, offsetX = 0, offsetY = 0 }: ShapeShadow = { color: "transparent" }): void => {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * dpr;
    ctx.shadowOffsetX = offsetX * dpr;
    ctx.shadowOffsetY = offsetY * dpr;
  };
  ctx.save();
  if (rotation) {
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.translate(-cx, -cy);
  }
  ctx.globalCompositeOperation = isGlass ? "multiply" : blendMode === "normal" ? "source-over" : blendMode;
  ctx.lineCap = style.strokeLineCap ?? cap;
  ctx.lineJoin = style.strokeLineJoin ?? join;
  ctx.miterLimit = style.miterLimit ?? 10;
  ctx.lineDashOffset = (style.strokeDashOffset ?? 0) * unit;
  shade(style.shadow);
  draw({
    fill: (mark, color = style.fill, tone = AREA) => put(mark, color, tone, style.fillOpacity),
    stroke(mark, { color = style.stroke, width, dash = style.strokeDash ?? (styleMode === "ghost" ? [4, 2] : []), tone = LINE } = {}) {
      const own = width ?? strokeWidthOf(style, view);
      if (own || width === 0) put(mark, color, tone, style.strokeOpacity, own, dash);
    },
  });
  if (outline) {
    const { stroke, strokeWidth = 2, offset = 0, strokeOpacity, strokeDash, glow, armLength = 10 } = outline;
    const by = (offset + strokeWidth / 2) * unit;
    ctx.lineDashOffset = 0;
    shade(glow && { blur: 12, ...glow });
    put(
      outline.style === "corner-bracket"
        ? (path) => {
            const w = box.width / 2 + by;
            const h = box.height / 2 + by;
            const arm = Math.min(armLength * unit, w, h);
            for (const sx of [-1, 1]) {
              for (const sy of [-1, 1]) {
                path.moveTo(cx + sx * w, cy + sy * (h - arm));
                path.lineTo(cx + sx * w, cy + sy * h);
                path.lineTo(cx + sx * (w - arm), cy + sy * h);
              }
            }
          }
        : traceBox(box, radius, by),
      stroke,
      LINE,
      strokeOpacity,
      strokeWidth * unit,
      strokeDash
    );
  }
  ctx.restore();
}

/**
 * The bounds of what `paint` paints. `reach`: how far the shape's strokes go out of the box. For an ellipse
 * (`isRound`) that is from the middle of the stroke, which runs `shift` outside of the box.
 */
export function paintedBounds({ outline, shadow }: ShapeStyle, box: OrientedBox, reach: number, isRound = false, shift = 0): Bounds {
  // (a blur is gone within 1.5 times its size)
  const by = Math.max(
    reach,
    outline ? (outline.strokeWidth ?? 2) + (outline.offset ?? 0) + (outline.glow ? (outline.glow.blur ?? 12) * 1.5 : 0) - Math.min(shift, 0) : 0,
    0
  );
  const cos = Math.abs(Math.cos(box.rotation));
  const sin = Math.abs(Math.sin(box.rotation));
  const half = (a: number, b: number): number =>
    isRound && outline?.style !== "corner-bracket"
      ? Math.hypot((box.width / 2 + shift) * a, (box.height / 2 + shift) * b) + by
      : (box.width / 2 + shift + by) * a + (box.height / 2 + shift + by) * b;
  const w = half(cos, sin);
  const h = half(sin, cos);
  const { blur = 0, offsetX = 0, offsetY = 0 } = shadow ?? {};
  const left = Math.max(w, w + blur * 1.5 - offsetX);
  const top = Math.max(h, h + blur * 1.5 - offsetY);
  return {
    x: box.cx - left,
    y: box.cy - top,
    width: left + Math.max(w, w + blur * 1.5 + offsetX),
    height: top + Math.max(h, h + blur * 1.5 + offsetY),
  };
}
