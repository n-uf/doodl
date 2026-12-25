import { createLine, createRect } from "@n-uf/doodl/shapes";
import type { AnnotationShape } from "@n-uf/doodl-react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DrawingThumb } from "./drawing-thumb";

const picture = (...shapes: AnnotationShape[]) => renderToStaticMarkup(h(DrawingThumb, { marks: shapes.map((shape) => ({ shape })) }));
const ends = { start: { x: 10, y: 20 }, end: { x: 110, y: 60 } };

describe("the picture of a saved drawing", () => {
  it("has its lines and arrows, straight and bent, and never fills them", () => {
    const line = picture(createLine({ id: "l", ...ends, style: { stroke: "#ff0000", fill: "#00ff00" } }));
    expect(line).toContain('d="M10 20L110 60"');
    expect(line).toContain('stroke="#ff0000"');
    expect(line).toContain('fill="none"');
    expect(picture(createLine({ id: "a", ...ends, endHead: "arrow" }))).toContain('d="M10 20L110 60"');
    expect(picture(createLine({ id: "c", ...ends, control: { x: 60, y: 0 } }))).toContain('d="M10 20Q60 0 110 60"');
  });

  it("has a line beside the other marks", () => {
    const both = picture(createRect({ id: "r", x: 0, y: 0, width: 40, height: 30 }), createLine({ id: "l", ...ends }));
    expect(both).toMatch(/<rect .*<path /);
  });
});
