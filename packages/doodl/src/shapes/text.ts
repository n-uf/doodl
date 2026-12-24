import type { OrientedBox, Point, ShapeDef, ShapeInit, ShapeStyle, TextMeasurer, TextShape, TransformOp } from "../contracts";
import type { SvgCanvas } from "../export/svg-canvas";
import { normalizeAngle, rotatePoint } from "../kernel/geometry";
import { isPainted } from "../kernel/styles";
import { hitBox, movePoint, transformBox } from "./common/box";
import { defineBuiltIn } from "./common/built-in";
import { isNumber, isShape, makeShape } from "./common/fields";
import { type Mark, paint, paintedBounds, strokeWidthOf, type Tone, traceBox, type View } from "./common/paint";

/** New text is black and has no stroke: the drawing style's would outline its letters. */
const TEXT_STYLE: ShapeStyle = { fill: "#000000", fillOpacity: 1, stroke: "none", strokeWidth: 0 };
/** Letters stay readable where shapes are painted weaker: black ones, and all that are glass, have at least 4.5 to 1 on white. */
const LETTERS: Tone = { glass: "rgba(75,85,99,.9)", muted: 0.75 };
const LINE_HEIGHT = 1.25;

const fontOf = ({ fontStyle = "normal", fontWeight = "normal", fontSize, fontFamily }: TextShape): string =>
  `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;

/** Widths as parts of the font size, close to Arial's: the same on a server, in a worker and in every browser. */
const tableMeasurer: TextMeasurer = {
  measureWidth(text, font) {
    const isMono = /mono|courier/i.test(font);
    let width = 0;
    for (const char of text) {
      width +=
        char >= "\u2e80"
          ? 1 // Chinese, Japanese, Korean, emoji
          : isMono
            ? 0.6
            : /[ijl'|.,:;!]/.test(char)
              ? 0.25
              : /[ frtI()[\]{}/\\-]/.test(char)
                ? 0.31
                : /[mwMW@%]/.test(char)
                  ? 0.87
                  : /[A-Z]/.test(char)
                    ? 0.69
                    : 0.55;
    }
    return width * Number(/([\d.]+)px/.exec(font)?.[1] ?? 0) * (/bold|[6-9]00 /.test(font) ? 1.06 : 1);
  },
};

/** The lines of a text, no wider than `maxWidth`: broken between words, and inside a word that is too long alone. */
function wrap(text: string, maxWidth: number, widthOf: (line: string) => number): readonly string[] {
  // (text that was as wide as its box is that also after rounding)
  const fits = (line: string): boolean => widthOf(line.trimEnd()) <= maxWidth + 1e-6;
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.match(/\S+\s*|\s+/g) ?? []) {
      if (line && !fits(line + word)) {
        lines.push(line.trimEnd());
        line = "";
      }
      line += word;
      while (!fits(line)) {
        const chars = [...line];
        let count = 1;
        while (count < chars.length && fits(chars.slice(0, count + 1).join(""))) count++;
        const rest = chars.slice(count).join("");
        // (one letter that is wider than the width stays on its line)
        if (!rest.trim()) break;
        lines.push(chars.slice(0, count).join(""));
        line = rest;
      }
    }
    return [...lines, line.trimEnd()];
  });
}

interface Layout {
  readonly measure: TextMeasurer;
  readonly lines: readonly string[];
  /** With the padding, turned. */
  readonly box: OrientedBox;
  /** Where the middle of the first line is, by the text's own alignment, before the box is turned. */
  readonly first: Point;
}

const layouts = /* @__PURE__ */ new WeakMap<TextShape, Layout>();

/**
 * `x` and `y` are where the letters start, as on a canvas: with the baseline `"top"` the top of the first line's
 * letters. The line height's extra space is half above a line and half below. The text turns about that point.
 */
function layoutOf(shape: TextShape, measure: TextMeasurer = tableMeasurer): Layout {
  const known = layouts.get(shape);
  if (known?.measure === measure) return known;
  const { x, y, text, fontSize, maxWidth = 0, textAlign, textBaseline = "top", lineHeight = LINE_HEIGHT, rotation = 0 } = shape;
  const font = fontOf(shape);
  const widthOf = (line: string): number => measure.measureWidth(line, font);
  const lines = maxWidth > 0 ? wrap(text, maxWidth, widthOf) : text.split("\n");
  const width = Math.max(maxWidth, ...lines.map(widthOf));
  const pitch = fontSize * lineHeight;
  const height = lines.length * pitch;
  const lead = (pitch - fontSize) / 2;
  const left = textAlign === "center" ? x - width / 2 : textAlign === "right" ? x - width : x;
  const top = textBaseline === "middle" ? y - height / 2 : textBaseline === "bottom" ? y + lead - height : y - lead;
  const middle = { x: left + width / 2, y: top + height / 2 };
  const center = rotatePoint(middle, { x, y }, rotation);
  const padding = 2 * (shape.box?.padding ?? 0);
  const layout: Layout = {
    measure,
    lines,
    box: { cx: center.x, cy: center.y, width: width + padding, height: height + padding, rotation },
    first: { x: x + center.x - middle.x, y: top + pitch / 2 + center.y - middle.y },
  };
  layouts.set(shape, layout);
  return layout;
}

/** The letters, for a canvas or as SVG. */
function lettersOf(shape: TextShape, { lines, first }: Layout): Mark {
  const { fontSize, fontFamily, fontWeight = "normal", fontStyle = "normal", textAlign = "left", lineHeight = LINE_HEIGHT } = shape;
  return (ctx, isStroke) => {
    const { write } = ctx as Partial<SvgCanvas>;
    ctx.font = fontOf(shape);
    ctx.textAlign = textAlign;
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => {
      const y = first.y + i * fontSize * lineHeight;
      if (!write) ctx[isStroke ? "strokeText" : "fillText"](line, first.x, y);
      else if (line) {
        const attributes = {
          x: first.x,
          // (from the middle of the letters to the line they stand on: not every reader of an SVG knows another baseline)
          y: y + 0.31 * fontSize,
          "font-family": fontFamily,
          "font-size": fontSize,
          "font-weight": fontWeight,
          "font-style": fontStyle,
          "text-anchor": { left: "start", center: "middle", right: "end" }[textAlign],
          "xml:space": "preserve",
        };
        write("text", attributes, isStroke, line);
      }
    });
    return true;
  };
}

const boxStroke = ({ box }: TextShape): number => (isPainted(box?.stroke) ? (box.strokeWidth ?? 1) : 0);

function render(ctx: CanvasRenderingContext2D, shape: TextShape, view: View): void {
  const layout = layoutOf(shape, view.measure);
  const { box } = shape;
  const radius = box?.cornerRadius ?? 0;
  const letters = lettersOf(shape, layout);
  paint(
    ctx,
    shape.style,
    view,
    layout.box,
    (pen) => {
      if (box) {
        const edge = traceBox(layout.box, radius);
        pen.fill(edge, box.fill ?? "none");
        if (boxStroke(shape)) pen.stroke(edge, { color: box.stroke, width: boxStroke(shape), dash: [] });
      }
      pen.fill(letters, shape.style.fill, LETTERS);
      pen.stroke(letters, { tone: LETTERS });
    },
    radius,
    "butt",
    "round"
  );
}

/**
 * A resize sets the width the words wrap at, and the letters grow only as far as both sides do, so they are
 * never squeezed. The top left corner of the text goes to the new box's; but where the bottom edge is the one that
 * stays (its top is dragged) and the text is as high as it was, the bottom left one does, and the text stays too.
 */
function transform(shape: TextShape, op: TransformOp, measure?: TextMeasurer): TextShape {
  if (op.kind === "translate" || op.kind === "rotate") {
    const turn = op.kind === "rotate" && { rotation: normalizeAngle((shape.rotation ?? 0) + op.deltaRad) };
    return { ...shape, ...movePoint(shape, op), ...turn };
  }
  const { box } = layoutOf(shape, measure);
  const target = transformBox(box, op);
  const growY = target.height / box.height;
  const growX = box.width ? target.width / box.width : growY;
  // (letters do not get smaller than 1)
  const grow = Math.max(growY > 1 ? Math.max(1, Math.min(growX, growY)) : growY, Math.min(1 / shape.fontSize, 1));
  const padding = (shape.box?.padding ?? 0) * grow;
  const isEven = shape.maxWidth === undefined && Math.abs(growX - grow) < 1e-6;
  const next: TextShape = {
    ...shape,
    fontSize: shape.fontSize * grow,
    rotation: target.rotation,
    ...(shape.box?.padding && { box: { ...shape.box, padding } }),
    ...(!isEven && { maxWidth: Math.max(target.width - 2 * padding, 1) }),
  };
  const after = layoutOf(next, measure).box;
  /** Where the new box's bottom edge is, down from the old one's, as the old box is turned. */
  const bottom = rotatePoint({ x: target.cx, y: target.cy }, { x: box.cx, y: box.cy }, -box.rotation).y - box.cy + (target.height - box.height) / 2;
  const side = op.kind === "resizeOBB" && Math.abs(bottom) < 1e-6 && Math.abs(after.height - box.height) < 1e-6 ? 1 : -1;
  const corner = ({ cx, cy, width, height, rotation }: OrientedBox): Point =>
    rotatePoint({ x: cx - width / 2, y: cy + (side * height) / 2 }, { x: cx, y: cy }, rotation);
  const from = corner(after);
  const to = corner(target);
  return { ...next, x: next.x + to.x - from.x, y: next.y + to.y - from.y };
}

/** Text of one or more lines, with a box behind it if you like. */
export const textShape: ShapeDef<"text", TextShape> = /* @__PURE__ */ defineBuiltIn<"text", TextShape>({
  type: "text",
  capabilities: { rotatable: true, resizable: true, editModes: ["text"] },
  getOBB: (shape, measure) => layoutOf(shape, measure).box,
  getAABB: (shape, measure) =>
    paintedBounds(shape.style, layoutOf(shape, measure).box, Math.max(strokeWidthOf(shape.style), boxStroke(shape)) / 2),
  /** All of its box is the text, also between the letters. */
  hitTest: (shape, point, tolerance, measure) => hitBox({ fill: "#000", stroke: "none" }, layoutOf(shape, measure).box, point, tolerance),
  applyTransform: transform,
  render,
  validate: (raw): raw is TextShape =>
    isShape<TextShape>(
      raw,
      "text",
      ["x", "y", "fontSize"],
      ({ text, fontSize, fontFamily, maxWidth = 0, lineHeight = 1, box = {} }) =>
        typeof text === "string" &&
        typeof fontFamily === "string" &&
        fontSize > 0 &&
        isNumber(maxWidth) &&
        maxWidth >= 0 &&
        isNumber(lineHeight) &&
        lineHeight > 0 &&
        !!box &&
        typeof box === "object"
    ),
});

/** A new text. */
export const createText: (init: ShapeInit<TextShape>) => TextShape = (init) => makeShape("text", init, TEXT_STYLE);
