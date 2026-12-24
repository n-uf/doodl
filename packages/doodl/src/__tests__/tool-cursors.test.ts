/**
 * The cursor of every tool, as a value (`getToolCursor`, `getToolColor`, `TOOL_CONFIGS`): no page is
 * needed, so this runs in Node, as a server does. What the canvas shows is in `tool-cursor-view.test.ts`.
 */

import { afterEach, describe, expect, it } from "vitest";
import { getToolColor, getToolCursor, TOOL_CONFIGS, type DrawTool } from "../../index";

const TOOLS = Object.keys(TOOL_CONFIGS) as DrawTool[];

/** What is in a cursor of ours: the picture, its hot spot and the browser's own cursor. */
function read(cursor: string): { svg: string; x: number; y: number; system: string } {
  const [, data, x, y, system] = /^url\("data:image\/svg\+xml,([^"]*)"\) (\d+) (\d+), (\w+)$/.exec(cursor)!;
  return { svg: decodeURIComponent(data!), x: Number(x), y: Number(y), system: system! };
}
/** The fill of the tool's shape. */
const ink = (cursor: string): string => / fill='([^']*)'\/><\/svg>$/.exec(read(cursor).svg)![1]!;

describe("the cursor of each tool", () => {
  const FALLBACK: Record<DrawTool, string> = {
    select: "default",
    rect: "crosshair",
    ellipse: "crosshair",
    polygon: "crosshair",
    freehand: "crosshair",
    highlight: "crosshair",
    text: "text",
    "text-highlight": "text",
    "text-unhighlight": "text",
  };

  it.each(TOOLS)("%s: a picture of its own with the browser's cursor after it", (tool) => {
    const { svg, x, y, system } = read(getToolCursor(tool, "#e5484d"));
    expect(system).toBe(FALLBACK[tool]);
    // no larger than a browser takes, and the hot spot inside it
    expect(svg).toContain("width='32' height='32'");
    expect(Math.max(x, y)).toBeLessThan(32);
    // a light halo under a dark line, for any page
    expect(svg.indexOf("stroke='#fff'")).toBeGreaterThan(0);
    expect(svg).toContain("stroke='#111'");
    expect(getToolCursor(tool, "#e5484d")).not.toMatch(/[<>#]/); // as Safari and Firefox want it in a url()
  });

  it("no two tools look the same, but the two highlighters, which are one marker", () => {
    const pictures = TOOLS.map((tool) => read(getToolCursor(tool, "red")).svg);
    expect(new Set(pictures).size).toBe(TOOLS.length - 1);
    expect(pictures[TOOLS.indexOf("highlight")]).toBe(pictures[TOOLS.indexOf("text-highlight")]);
  });

  it("the hot spot is on the point drawn: the middle of the cross, of the beam and of the ring, the arrow's tip", () => {
    // (a line runs through the middle of the hot spot's pixel, so it is half a pixel further)
    for (const tool of ["rect", "ellipse", "polygon"] as const) {
      const { svg, x, y } = read(getToolCursor(tool));
      expect(svg).toContain(`M${x + 0.5} 3.5v14M3.5 ${y + 0.5}h14`);
      expect([x + 0.5, y + 0.5]).toEqual([3.5 + 7, 3.5 + 7]);
    }
    for (const tool of ["text", "highlight", "text-highlight", "text-unhighlight"] as const) {
      const { svg, x, y } = read(getToolCursor(tool));
      expect(svg).toContain(`M${x + 0.5} 14.5v14`);
      expect(y + 0.5).toBe(14.5 + 7);
    }
    const pen = read(getToolCursor("freehand"));
    expect(pen.svg).toContain(`M${pen.x - 4} ${pen.y}a4 4 0 1 0 8 0a4 4 0 1 0-8 0`);
    const arrow = read(getToolCursor("select"));
    expect(arrow.svg).toContain(`M${arrow.x + 0.5} ${arrow.y + 0.5}L`);
  });

  it("has the colour it is given, whatever a colour is written like", () => {
    for (const color of ["#e5484d", "rebeccapurple", "rgb(229 72 77 / 80%)", "hsl(0, 100%, 50%)"]) {
      expect(ink(getToolCursor("rect", color))).toBe(color);
      expect(getToolCursor("rect", color)).not.toMatch(/%(?![0-9A-F]{2})/); // a `%` is written as %25
    }
  });

  it("a word that names no colour, and `none`, are taken as they are: the shape is left empty", () => {
    for (const word of ["none", "blurple"]) expect(ink(getToolCursor("rect", word))).toBe(word);
  });

  it("without a colour has the tool's own, or blue", () => {
    expect(ink(getToolCursor("text-highlight"))).toBe("#FFEB3B");
    expect(ink(getToolCursor("text-unhighlight"))).toBe("#ff6b6b");
    expect(ink(getToolCursor("rect"))).toBe("#3b82f5");
    expect(getToolCursor("rect")).toBe(TOOL_CONFIGS.rect.cursor);
  });

  it("a host's own cursors are given as they are, and `false` is the browser's", () => {
    const cursors = { rect: "url(mine.png) 2 2, cell" };
    expect(getToolCursor("rect", "red", cursors)).toBe("url(mine.png) 2 2, cell");
    expect(getToolCursor("ellipse", "red", cursors)).toBe(getToolCursor("ellipse", "red"));
    for (const tool of TOOLS) expect(getToolCursor(tool, "red", false)).toBe(FALLBACK[tool]);
  });

  describe("a host that changed TOOL_CONFIGS", () => {
    const { cursor } = TOOL_CONFIGS.rect;
    afterEach(() => {
      TOOL_CONFIGS.rect.cursor = cursor;
    });

    it("has its own cursor, not recoloured", () => {
      for (const own of ["cell", `url("data:image/svg+xml,%3Csvg fill='%233b82f6'/%3E") 1 1, cell`]) {
        TOOL_CONFIGS.rect.cursor = own;
        expect(getToolCursor("rect", "red")).toBe(own);
        expect(getToolCursor("rect", "red", false)).toBe("cell");
      }
    });
  });

  it("a tool that is none has the arrow", () => {
    expect(getToolCursor("laser" as DrawTool)).toBe("default");
  });
});

describe("the colour a tool's cursor shows: the one a new mark gets", () => {
  const style = { fill: "gold", stroke: "teal" };

  it("the stroke, or the fill where there is no stroke", () => {
    for (const tool of ["rect", "ellipse", "polygon", "freehand"] as const) {
      expect(getToolColor(tool, style)).toBe("teal");
      expect(getToolColor(tool, { ...style, stroke: "none" })).toBe("gold");
      expect(getToolColor(tool, { fill: "none", stroke: "none" })).toBeUndefined();
    }
  });

  it("Text: the text's own colour, else the fill, else black", () => {
    expect(getToolColor("text", style, { color: "navy" })).toBe("navy");
    expect(getToolColor("text", style, {})).toBe("gold");
    expect(getToolColor("text", { fill: "none" })).toBe("#000");
  });

  it("the markers: their own, whatever the style is; Select: none", () => {
    expect(getToolColor("highlight", style)).toBe("#FFEB3B");
    expect(getToolColor("text-highlight", style)).toBe("#FFEB3B");
    expect(getToolColor("text-unhighlight", style)).toBe("#ff6b6b");
    expect(getToolColor("select", style)).toBeUndefined();
  });
});
