import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MarkupRenderer, ShapeStyle, SvgExportOptions } from "../contracts";
import { toSVG as fileOf } from "../export/to-svg";
import { createEllipse } from "../shapes/ellipse";
import { createFreehand } from "../shapes/freehand";
import { createLine } from "../shapes/line";
import { organicMarker } from "../shapes/organic-marker";
import { createPolygon } from "../shapes/polygon";
import { createRect } from "../shapes/rect";
import { createText } from "../shapes/text";
import { createTextMarkup } from "../shapes/text-markup";
import { anyShape, FakePath, halfWide, oneOfEach, schema, type StandardShape, TYPES } from "../shapes/__tests__/harness";

/** What the file has of the shape. */
const toSVG = (shape: StandardShape, options: SvgExportOptions = {}): string => fileOf([shape], schema, { measure: halfWide, ...options }).replace(/^<svg[^>]*>|<\/svg>$/g, "");

/** Its elements in order, each as its name with its attributes. It throws for what is not well formed. */
function parse(markup: string): { readonly name: string; readonly attributes: Record<string, string>; readonly text: string }[] {
  const elements: ReturnType<typeof parse> = [];
  const open: string[] = [];
  const rest = markup.replace(/<(\/?)([\w]+)((?: [\w:-]+="[^"<>]*")*)(\/?)>([^<>]*)/g, (_, end, name: string, attributes: string, isEmpty, text: string) => {
    if (end) {
      if (open.pop() !== name) throw new Error(`</${name}> in ${markup}`);
    } else {
      elements.push({ name, attributes: Object.fromEntries([...attributes.matchAll(/ ([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value])), text });
      if (!isEmpty) open.push(name);
    }
    return "";
  });
  if (rest || open.length) throw new Error(`not well formed: ${markup}`);
  return elements;
}

const style: ShapeStyle = { fill: "#fdd835", fillOpacity: 0.5, stroke: "#1e88e5", strokeWidth: 2 };

describe("the SVG of", () => {
  it("a rect", () => {
    const [fill, stroke, ...rest] = parse(toSVG(createRect({ x: 1, y: 2, width: 30, height: 10, style })));
    expect(fill).toMatchObject({ name: "path", attributes: { d: "M1 2L31 2L31 12L1 12Z", fill: "#fdd835", "fill-opacity": "0.5" } });
    expect(stroke!.attributes).toMatchObject({ d: "M1 2L31 2L31 12L1 12Z", fill: "none", stroke: "#1e88e5", "stroke-width": "2", "stroke-linejoin": "miter", "stroke-miterlimit": "10" });
    expect(rest).toEqual([]);
    const [round] = parse(toSVG(createRect({ x: 0, y: 0, width: 30, height: 10, style: { fill: "#000", stroke: "none", cornerRadius: 2 } })));
    expect(round!.attributes.d).toBe("M0 2A2 2 0 0 1 2 0L28 0A2 2 0 0 1 30 2L30 8A2 2 0 0 1 28 10L2 10A2 2 0 0 1 0 8Z");
  });

  it("an ellipse that is turned", () => {
    const [fill] = parse(toSVG(createEllipse({ cx: 50, cy: 20, rx: 30, ry: 10, rotation: Math.PI / 6, style })));
    expect(fill!.attributes).toMatchObject({ transform: "translate(50 20)rotate(30)translate(-50 -20)" });
    expect(fill!.attributes.d).toContain("A30 10 0 0 1 50 10");
  });

  it("an arrow with a bend", () => {
    const [stroke, ...rest] = parse(toSVG(createLine({ start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, control: { x: 50, y: 40 }, endHead: "arrow", style })));
    expect(rest).toEqual([]);
    expect(stroke!.attributes.d).toMatch(/^M0 0Q50 40 100 0M\S+ \S+L100 0L\S+ \S+$/);
    expect(stroke!.attributes).toMatchObject({ "stroke-linecap": "round" });
  });

  it("a freehand stroke, and one with pressure", () => {
    const points = [{ x: 0, y: 0 }, { x: 40, y: 80 }, { x: 80, y: 0 }];
    const [plain] = parse(toSVG(createFreehand({ points, closed: false, style })));
    expect(plain!.attributes).toMatchObject({ d: "M0 0Q40 80 60 40L80 0", stroke: "#1e88e5" });
    const [ribbon, ...rest] = parse(toSVG(createFreehand({ points, pressures: [0.1, 0.9, 0.4], closed: false, style })));
    expect(rest).toEqual([]);
    expect(ribbon!.attributes).toMatchObject({ fill: "#1e88e5" });
    expect(ribbon!.attributes.d).not.toContain("NaN");
  });

  it("a polygon", () => {
    const [fill, stroke] = parse(toSVG(createPolygon({ points: [{ x: 0, y: 0 }, { x: 9.12345, y: 0 }, { x: 0, y: 9 }], style })));
    expect([fill, stroke].map((element) => element!.attributes.d)).toEqual(["M0 0L9.123 0L0 9Z", "M0 0L9.123 0L0 9Z"]);
  });

  it("a text, one element for a line", () => {
    const shape = createText({ text: 'a < "b" & c\n\nd', x: 10, y: 20, fontSize: 10, fontFamily: '"Open Sans", serif', textAlign: "center", box: { fill: "#fff" } });
    const [box, first, second, ...rest] = parse(toSVG(shape));
    expect(rest).toEqual([]);
    expect(box!.name).toBe("path");
    expect(first).toMatchObject({ name: "text", text: "a &#60; &#34;b&#34; &#38; c", attributes: { x: "10", y: "28.1", "text-anchor": "middle", "font-size": "10", fill: "#000000", "xml:space": "preserve" } });
    expect(first!.attributes["font-family"]).toBe("&#34;Open Sans&#34;, serif");
    expect(second).toMatchObject({ text: "d", attributes: { y: "53.1" } });
  });

  it("a text with a font, a weight and a style of its own, filled and outlined", () => {
    const shape = createText({ text: "a", x: 0, y: 0, fontSize: 1 / 3, fontFamily: "Comic 12px Sans", fontStyle: "italic", fontWeight: 650, textAlign: "right", style });
    const [fill, stroke, ...rest] = parse(toSVG(shape));
    expect(rest).toEqual([]);
    const letters = { "font-family": "Comic 12px Sans", "font-size": "0.333", "font-weight": "650", "font-style": "italic", "text-anchor": "end" };
    expect(fill!.attributes).toMatchObject({ ...letters, fill: "#fdd835", "fill-opacity": "0.5" });
    expect(stroke!.attributes).toMatchObject({ ...letters, fill: "none", stroke: "#1e88e5", "stroke-width": "2" });
  });

  it("each kind of text markup", () => {
    const of = (kind: "highlight" | "underline" | "strikeout" | "squiggly") => parse(toSVG(createTextMarkup({ kind, text: "x", rects: [{ x: 0, y: 0, width: 40, height: 10 }] }))).at(-1)!.attributes;
    expect(of("highlight")).toMatchObject({ fill: "#FFEB3B", "fill-opacity": "0.3" });
    expect(of("underline")).toMatchObject({ d: "M0 9L40 9", stroke: "#3B82F6" });
    expect(of("strikeout").d).toBe("M0 5.5L40 5.5");
    expect(of("squiggly").d).toMatch(/^M0 [\d.]+(Q[\d. ]+){10}$/);
  });
});

describe("the SVG of a highlight with a marker", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const highlight = createTextMarkup({ kind: "highlight", text: "x", rects: [{ x: 0, y: 0, width: 40, height: 10 }, { x: 0, y: 14, width: 30, height: 10 }] });
  const drawnBy = (markupRenderer: MarkupRenderer, shape = highlight) => parse(toSVG(shape, { markupRenderer })).filter(({ name }) => name === "path");

  it("is the marker's, with a `Path2D` on the page and without one", () => {
    expect(typeof Path2D).toBe("undefined");
    const markupRenderer = organicMarker();
    const without = drawnBy(markupRenderer);
    expect(without.map(({ attributes }) => attributes["fill-opacity"])).toEqual(["0.09", "0.24", "0.15"]);
    for (const { attributes } of without) {
      expect(attributes.fill).toBe("#FFEB3B");
      // the wavy outline of both boxes: eight pieces for each edge, and round ends
      expect(attributes.d!.match(/M/g)).toHaveLength(2);
      expect(attributes.d!.match(/L/g)).toHaveLength(32);
      expect(attributes.d!.match(/Q/g)).toHaveLength(8);
      expect(attributes.d).not.toMatch(/NaN|undefined/);
    }
    expect(new Set(without.map(({ attributes }) => attributes.d)).size).toBe(3);
    const Path = vi.fn(FakePath);
    vi.stubGlobal("Path2D", Path);
    expect(drawnBy(markupRenderer)).toEqual(without);
    expect(drawnBy(organicMarker())).toEqual(without);
    expect(Path).not.toHaveBeenCalled();
    // one that a document sets counts as well
    const doc = { getSnapshot: () => ({ activePageId: "p" }), getPageSnapshot: () => [highlight], getPageSize: () => null, renderConfig: { markupRenderer } };
    expect(fileOf({ doc } as never, schema)).toContain(`d="${without[0]!.attributes.d}"`);
  });

  it("is the host's, painted from the state of a new canvas and with one for each box", () => {
    const boxes: MarkupRenderer = (ctx, { rects }) => {
      for (const { x, y, width, height } of rects) {
        ctx.save();
        ctx.translate(1, 2);
        ctx.fillStyle = "#0f0";
        ctx.fillRect(x, y, width, height);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.rect(0, 0, 5, 5);
      ctx.fill();
    };
    expect(drawnBy(boxes).map(({ attributes }) => attributes)).toEqual([
      { transform: "translate(1 2)", fill: "#0f0", "fill-opacity": "1", d: "M0 0L40 0L40 10L0 10Z" },
      { transform: "translate(1 2)", fill: "#0f0", "fill-opacity": "1", d: "M0 14L30 14L30 24L0 24Z" },
      { fill: "#000000", "fill-opacity": "1", d: "M0 0L5 0L5 5L0 5Z" },
    ]);
  });

  it("is the crisp box where the host's needs more of a canvas than an SVG has", () => {
    const gradient: MarkupRenderer = (ctx) => {
      ctx.fillRect(0, 0, 1, 1);
      ctx.fillStyle = ctx.createLinearGradient(0, 0, 1, 1);
    };
    expect(toSVG(highlight, { markupRenderer: gradient })).toBe(toSVG(highlight));
    // letters are written only as a text shape sets them
    const letters: MarkupRenderer = (ctx) => {
      ctx.font = "12px Arial";
      ctx.fillText("x", 0, 0);
    };
    expect(toSVG(highlight, { markupRenderer: letters })).toBe(toSVG(highlight));
  });
});

describe("any SVG", () => {
  it("says how it blends and what shadow it has, and is as weak as its behavior", () => {
    const shape = createRect({ x: 0, y: 0, width: 9, height: 9, rotation: 1, behavior: "staged", style: { fill: "#f00", stroke: "none", blendMode: "multiply", shadow: { color: "#000", blur: 4, offsetX: 1 } } });
    const [group, path] = parse(toSVG(shape));
    expect(group).toMatchObject({ name: "g", attributes: { style: "filter:drop-shadow(1px 0px 2px #000);mix-blend-mode:multiply" } });
    expect(path!.attributes).toMatchObject({ "fill-opacity": "0.3" });
    expect(path!.attributes.transform).toContain("rotate(");
  });

  it("has the dashes and the outline", () => {
    const outlined = parse(toSVG(createRect({ x: 0, y: 0, width: 20, height: 20, style: { stroke: "#000", strokeDash: [4, 2], strokeDashOffset: 1, outline: { stroke: "#f0f", strokeWidth: 1 } } })));
    expect(outlined.map(({ attributes }) => [attributes.stroke, attributes["stroke-dasharray"], attributes["stroke-dashoffset"]])).toEqual([["#000", "4 2", "1"], ["#f0f", undefined, "0"]]);
  });

  it("cannot be broken out of by a style or a text", () => {
    const evil = '"/><script>alert(1)</script>';
    for (const shape of oneOfEach({ fill: evil, stroke: evil, blendMode: evil as "normal", shadow: { color: evil } })) {
      const markup = toSVG({ ...shape, ...(shape.type === "text" && { text: evil, fontFamily: evil }) } as StandardShape);
      expect(markup).not.toContain("<script");
      expect(() => parse(markup)).not.toThrow();
    }
  });

  it.each(TYPES)("of a %s is well formed, with finite numbers", async (type) => {
    await fc.assert(
      fc.property(anyShape(type), (shape) => {
        const markup = toSVG(shape);
        parse(markup.replace(/>[^<]*<\/text>/g, "></text>"));
        for (const { attributes } of parse(markup.replace(/>[^<]*<\/text>/g, "></text>"))) {
          for (const value of Object.values(attributes)) expect(value).not.toMatch(/NaN|Infinity|undefined/);
        }
      })
    );
  });
});
