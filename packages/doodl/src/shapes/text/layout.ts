/** Where the lines of a text are: the model's box is around the letters that the painter paints. */
import type { OrientedBox, Point, TextMeasurer, TextShape } from "../../contracts";
import { rotatePoint } from "../../kernel/geometry";
import { isPainted } from "../../kernel/styles";

export const LINE_HEIGHT = 1.25;

export const fontOf = ({ fontStyle = "normal", fontWeight = "normal", fontSize, fontFamily }: TextShape): string =>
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

export interface Layout {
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
export function layoutOf(shape: TextShape, measure: TextMeasurer = tableMeasurer): Layout {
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

/** The width of the stroke of the box behind the text. */
export const boxStroke = ({ box }: TextShape): number => (isPainted(box?.stroke) ? (box.strokeWidth ?? 1) : 0);
