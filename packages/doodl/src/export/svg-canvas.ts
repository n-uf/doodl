import type { BaseShape, SvgRenderContext } from "../contracts";
import { resolveBehavior } from "../kernel/behavior";
import type { SvgCanvas, SvgPaint } from "../shapes/common/built-in";

const round = (value: number): number => +value.toFixed(3);

const escapeXml = (text: string): string => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

type Attributes = Readonly<Record<string, string | number>>;

/** ` name="value"` of each. Nothing for a value that is empty. */
const listOf = (attributes: Attributes): string =>
  Object.entries(attributes)
    .map(([name, value]) => (value === "" ? "" : ` ${name}="${typeof value === "number" ? round(value) : escapeXml(value)}"`))
    .join("");

const ANCHORS: Partial<Record<CanvasTextAlign, string>> = { left: "start", center: "middle", right: "end" };

/** A line of letters as a `<text>`: they have no path. The font is one that says all of it, "italic bold 16px Arial", as a text shape's does. */
function lettersAt({ font, textAlign, textBaseline }: CanvasRenderingContext2D, x: number, y: number): Attributes {
  const [, style, weight, size, family] = /^(.*?) (.*?) (\S+)px (.*)$/s.exec(font) ?? [];
  const anchor = ANCHORS[textAlign];
  if (size === undefined || !anchor || textBaseline !== "middle") throw new Error("doodl: letters with this font, alignment or baseline cannot be written as SVG");
  return {
    x,
    // (from the middle of the letters to the line they stand on: not every reader of an SVG knows another baseline)
    y: y + 0.31 * Number(size),
    "font-family": family!,
    "font-size": Number(size),
    "font-weight": weight!,
    "font-style": style!,
    "text-anchor": anchor,
    "xml:space": "preserve",
  };
}

/** What a canvas is set to before anybody sets it. */
const INITIAL = {
  fillStyle: "#000000",
  strokeStyle: "#000000",
  globalAlpha: 1,
  globalCompositeOperation: "source-over",
  lineWidth: 1,
  lineCap: "butt",
  lineJoin: "miter",
  miterLimit: 10,
  lineDashOffset: 0,
  shadowColor: "transparent",
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  font: "10px sans-serif",
  textAlign: "start",
  textBaseline: "alphabetic",
} as const;
const SETTINGS = Object.keys(INITIAL) as (keyof typeof INITIAL)[];

/** The SVG of what `render` paints, in page units: a canvas that writes down the calls a shape makes. */
export function svgOf<TShape extends BaseShape>(render: SvgPaint<TShape>, shape: TShape, { measure, markupRenderer }: SvgRenderContext): string {
  let svg = "";
  let d = "";
  let turn = "";
  let dash = "";
  const saved: (() => void)[] = [];
  const command =
    (name: string) =>
    (...values: number[]): void => {
      d += name + values.map(round).join(" ");
    };
  const move =
    (name: string) =>
    (...values: number[]): void => {
      turn += `${name}(${values.map(round).join(" ")})`;
    };
  /** One element, with what the canvas is set to. */
  const write = (tag: string, attributes: Attributes, isStroke: boolean, text?: string): void => {
    const { shadowColor, globalCompositeOperation: blend } = ctx;
    const css =
      // (the filter takes the standard deviation, which is half of a canvas's blur)
      (shadowColor === "transparent"
        ? ""
        : `filter:drop-shadow(${[ctx.shadowOffsetX, ctx.shadowOffsetY, ctx.shadowBlur / 2].map((length) => `${round(length)}px`).join(" ")} ${shadowColor});`) +
      (blend === "source-over" ? "" : `mix-blend-mode:${blend}`);
    const paint: Attributes = isStroke
      ? {
          fill: "none",
          stroke: String(ctx.strokeStyle),
          "stroke-opacity": ctx.globalAlpha,
          "stroke-width": ctx.lineWidth,
          "stroke-linecap": ctx.lineCap,
          "stroke-linejoin": ctx.lineJoin,
          "stroke-miterlimit": ctx.miterLimit,
          "stroke-dasharray": dash,
          "stroke-dashoffset": ctx.lineDashOffset,
        }
      : { fill: String(ctx.fillStyle), "fill-opacity": ctx.globalAlpha };
    const painted = `<${tag}${listOf({ transform: turn, ...paint, ...attributes })}${text === undefined ? "/>" : `>${escapeXml(text)}</${tag}>`}`;
    // (on a group around it: the shadow does not turn with the shape)
    svg += css ? `<g${listOf({ style: css })}>${painted}</g>` : painted;
  };
  /** An empty line writes nothing. */
  const writeText =
    (isStroke: boolean) =>
    (text: string, x: number, y: number): void => {
      if (text) write("text", lettersAt(ctx, x, y), isStroke, text);
    };
  const ctx = {
    ...INITIAL,
    isSvg: true,
    save() {
      const before = [turn, dash] as const;
      const settings = SETTINGS.map((name) => [name, ctx[name]]);
      saved.push(() => {
        [turn, dash] = before;
        Object.assign(ctx, Object.fromEntries(settings));
      });
    },
    restore: () => saved.pop()?.(),
    translate: move("translate"),
    rotate: (radians: number) => move("rotate")((radians * 180) / Math.PI),
    beginPath() {
      d = "";
    },
    moveTo: command("M"),
    lineTo: command("L"),
    quadraticCurveTo: command("Q"),
    bezierCurveTo: command("C"),
    ellipse: (cx: number, cy: number, rx: number, ry: number, _turn: number, _start: number, end: number) =>
      command("A")(rx, ry, 0, 0, 1, cx + rx * Math.cos(end), cy + ry * Math.sin(end)),
    rect(x: number, y: number, width: number, height: number) {
      d += pathOfRect(x, y, width, height);
    },
    closePath: command("Z"),
    setLineDash(lengths: number[]) {
      dash = lengths.map(round).join(" ");
    },
    fill: () => write("path", { d }, false),
    stroke: () => write("path", { d }, true),
    fillRect: (x: number, y: number, width: number, height: number) => write("path", { d: pathOfRect(x, y, width, height) }, false),
    fillText: writeText(false),
    strokeText: writeText(true),
  } as SvgCanvas;
  // (no `scale`: there are no pixels that an edge could lie on)
  render(ctx, shape, { measure, markupRenderer, styleMode: resolveBehavior(shape.behavior).styleMode });
  return svg;
}

const pathOfRect = (x: number, y: number, width: number, height: number): string =>
  `M${round(x)} ${round(y)}L${round(x + width)} ${round(y)}L${round(x + width)} ${round(y + height)}L${round(x)} ${round(y + height)}Z`;
