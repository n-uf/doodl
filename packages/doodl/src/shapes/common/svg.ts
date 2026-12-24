import type { BaseShape, SvgRenderContext } from "../../contracts";
import { resolveBehavior } from "../../kernel/behavior";
import type { View } from "./paint";

const round = (value: number): number => +value.toFixed(3);

export const escapeXml = (text: string): string => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

/** ` name="value"`. Nothing for a value that is empty. */
export const attribute = (name: string, value: unknown): string =>
  value === "" ? "" : ` ${name}="${typeof value === "number" ? round(value) : escapeXml(String(value))}"`;

/** The canvas a shape is painted on when it is written as SVG. Letters have no path: a text writes its own element. */
export interface SvgCanvas extends CanvasRenderingContext2D {
  /** `element` starts with its tag; what the canvas is set to is added to it. */
  write(element: string, isStroke: boolean): void;
}

/** The SVG of what `render` paints, in page units: a canvas that writes down the calls a shape makes. */
export function svgOf<TShape extends BaseShape>(
  render: (ctx: CanvasRenderingContext2D, shape: TShape, view: View) => void,
  shape: TShape,
  { measure }: SvgRenderContext
): string {
  let svg = "";
  let d = "";
  let turn = "";
  let dash = "";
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
  const ctx = {
    save() {},
    restore() {},
    translate: move("translate"),
    rotate: (radians: number) => move("rotate")((radians * 180) / Math.PI),
    beginPath() {
      d = "";
    },
    moveTo: command("M"),
    lineTo: command("L"),
    quadraticCurveTo: command("Q"),
    ellipse: (cx: number, cy: number, rx: number, ry: number, _turn: number, _start: number, end: number) =>
      command("A")(rx, ry, 0, 0, 1, cx + rx * Math.cos(end), cy + ry * Math.sin(end)),
    closePath: command("Z"),
    setLineDash(lengths: number[]) {
      dash = lengths.map(round).join(" ");
    },
    fill: () => ctx.write(`<path${attribute("d", d)}/>`, false),
    stroke: () => ctx.write(`<path${attribute("d", d)}/>`, true),
    write(element, isStroke) {
      const { shadowColor, globalCompositeOperation: blend } = ctx;
      const css =
        // (the filter takes the standard deviation, which is half of a canvas's blur)
        (shadowColor === "transparent"
          ? ""
          : `filter:drop-shadow(${[ctx.shadowOffsetX, ctx.shadowOffsetY, ctx.shadowBlur / 2].map((length) => `${round(length)}px`).join(" ")} ${shadowColor});`) +
        (blend === "source-over" ? "" : `mix-blend-mode:${blend}`);
      const attributes =
        attribute("transform", turn) +
        (isStroke
          ? attribute("fill", "none") +
            attribute("stroke", ctx.strokeStyle) +
            attribute("stroke-opacity", ctx.globalAlpha) +
            attribute("stroke-width", ctx.lineWidth) +
            attribute("stroke-linecap", ctx.lineCap) +
            attribute("stroke-linejoin", ctx.lineJoin) +
            attribute("stroke-miterlimit", ctx.miterLimit) +
            attribute("stroke-dasharray", dash) +
            attribute("stroke-dashoffset", ctx.lineDashOffset)
          : attribute("fill", ctx.fillStyle) + attribute("fill-opacity", ctx.globalAlpha));
      const painted = element.replace(/^<\w+/, (tag) => tag + attributes);
      // (on a group around it: the shadow does not turn with the shape)
      svg += css ? `<g${attribute("style", css)}>${painted}</g>` : painted;
    },
  } as SvgCanvas;
  render(ctx, shape, { measure, styleMode: resolveBehavior(shape.behavior).styleMode });
  return svg;
}
