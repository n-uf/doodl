/** What all seven shapes have in common when they are painted, and what a rect and an ellipse do. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Bounds, Point, ShapeStyle, ShapeStyleMode } from "../contracts";
import { toSVG } from "../export/to-svg";
import { createEllipse, ellipseShape } from "../shapes/ellipse";
import { createRect, rectShape } from "../shapes/rect";
import { anyShape, fakeCanvas, halfWide, oneOfEach, type Painted, paintedBy, schema, TYPES } from "../shapes/__tests__/harness";

const boundsOf = (points: readonly Point[]): Bounds => {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};
const pointsOf = (painted: Painted): readonly Point[] => painted.parts.flat();
const expectBounds = (actual: Bounds, expected: Bounds): void => {
  for (const name of ["x", "y", "width", "height"] as const) expect(actual[name], name).toBeCloseTo(expected[name], 6);
};
const alphas = (painted: readonly Painted[]): unknown[] => painted.map(({ state }) => state.globalAlpha);

describe.each(oneOfEach().map((shape) => [shape.type, shape] as const))("%s", (_, shape) => {
  const withStyle = (style: ShapeStyle) => ({ ...shape, style: { ...shape.style, ...style } });

  it("is painted weaker when it is muted or a ghost, and grey when it is glass", () => {
    const inMode = (styleMode: ShapeStyleMode): readonly Painted[] => paintedBy(shape, { styleMode, measure: halfWide });
    const normal = inMode("normal");
    expect(normal.length).toBeGreaterThan(0);
    expect(new Set(alphas(normal))).toEqual(new Set([1]));
    for (const { op, state } of inMode("muted")) expect(state.globalAlpha, op).toBe(op.endsWith("Text") ? 0.75 : 0.5);
    expect(new Set(alphas(inMode("ghost")))).toEqual(new Set([0.3]));
    for (const { op, state } of inMode("glass")) {
      expect(state.globalCompositeOperation).toBe("multiply");
      expect(state.globalAlpha).toBe(1);
      expect(state[op.startsWith("stroke") ? "strokeStyle" : "fillStyle"], op).toBe(
        op.endsWith("Text") ? "rgba(75,85,99,.9)" : op === "stroke" ? "rgba(107,114,128,.77)" : "rgba(156,163,175,.3)"
      );
    }
    // the behavior's own mode, where nobody names one
    expect(new Set(alphas(paintedBy({ ...shape, behavior: "staged" })))).toEqual(new Set([0.3]));
  });

  it("has the style's shadow and blend mode", () => {
    const painted = paintedBy(withStyle({ blendMode: "darken", shadow: { color: "#f00", blur: 6, offsetX: 1, offsetY: 2 } }), { dpr: 2 });
    for (const { state } of painted) {
      expect(state).toMatchObject({ globalCompositeOperation: "darken", shadowColor: "#f00", shadowBlur: 12, shadowOffsetX: 2, shadowOffsetY: 4 });
    }
  });

  it("has an outline around it, and bounds that hold it", () => {
    const outline = { stroke: "#0f0", strokeWidth: 3, offset: 4, strokeOpacity: 0.5, strokeDash: [5, 1], glow: { color: "#00f" } };
    const plain = paintedBy(shape, { measure: halfWide });
    for (const kind of ["ring", "corner-bracket"] as const) {
      const outlined = withStyle({ outline: { ...outline, style: kind }, shadow: { color: "#f00", blur: 1 } });
      const painted = paintedBy(outlined, { measure: halfWide });
      expect(painted).toHaveLength(plain.length + 1);
      const last = painted.at(-1)!;
      expect(last).toMatchObject({ op: "stroke", state: { strokeStyle: "#0f0", lineWidth: 3, globalAlpha: 0.5, dash: [5, 1], shadowColor: "#00f", shadowBlur: 12 } });
      expect(last.parts).toHaveLength(kind === "ring" ? 1 : 4);
      const { cx, cy, width, height } = schema.getDef(shape.type)!.getOBB(shape, halfWide);
      const by = 4 + 1.5;
      expectBounds(boundsOf(pointsOf(last)), { x: cx - width / 2 - by, y: cy - height / 2 - by, width: width + 2 * by, height: height + 2 * by });
      const reach = 4 + 3 + 18;
      const bounds = schema.bounds(outlined, halfWide);
      expect(bounds.x).toBeLessThanOrEqual(cx - width / 2 - reach + 1e-9);
      expect(bounds.x + bounds.width).toBeGreaterThanOrEqual(cx + width / 2 + reach - 1e-9);
    }
  });

  it("paints nothing without a colour, and is no SVG then", () => {
    const { box: _, ...rest } = withStyle({ fill: "none", stroke: "none" }) as typeof shape & { box?: unknown };
    expect(paintedBy(rest as typeof shape)).toEqual([]);
    expect(toSVG([rest as typeof shape], schema)).toMatch(/^<svg[^>]*><\/svg>$/);
  });
});

describe("what a weaker mode leaves to see on a white page", () => {
  type Rgb = readonly [number, number, number];
  const WHITE: Rgb = [255, 255, 255];
  const light = (color: Rgb): number => {
    const [r, g, b] = color.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: Rgb, b: Rgb): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  /** The colour a mark gives on `under`, as a canvas mixes it. */
  const over = ({ op, state }: Painted, under: Rgb): Rgb => {
    const css = state[op.startsWith("stroke") ? "strokeStyle" : "fillStyle"] as string;
    const hex = css.length === 4 ? css.replace(/\w/g, "$&$&") : css;
    const [r, g, b, a = 1] = hex.startsWith("#") ? [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) : css.match(/[\d.]+/g)!.map(Number);
    const alpha = a * (state.globalAlpha as number);
    const isMultiplied = state.globalCompositeOperation === "multiply";
    return [r!, g!, b!].map((value, i) => (isMultiplied ? (value * under[i]!) / 255 : value) * alpha + under[i]! * (1 - alpha)) as unknown as Rgb;
  };
  const black = { fill: "#000000", stroke: "#000000", strokeWidth: 2 };
  const inMode = (styleMode: ShapeStyleMode) => oneOfEach(black).map((shape) => paintedBy(shape, { styleMode, measure: halfWide }));

  it.each(["glass", "muted"] as const)("%s: letters can be read, lines can be seen, and an area is a tint that can be told from the page", (styleMode) => {
    let letters = 0;
    for (const painted of inMode(styleMode)) {
      for (const mark of painted) {
        // (the text has a white box behind it: what it leaves is what the letters are on)
        const under = mark.op.endsWith("Text") ? over(painted[0]!, WHITE) : WHITE;
        if (mark.op.endsWith("Text")) letters++;
        if (mark.state.fillStyle === "#fff") continue;
        const least = mark.op.endsWith("Text") ? 4.5 : mark.op === "stroke" ? 3 : 1.2;
        expect(contrast(over(mark, under), under), `${styleMode} ${mark.op}`).toBeGreaterThanOrEqual(least);
      }
    }
    expect(letters).toBeGreaterThan(0);
  });
});

describe.each(TYPES)("the bounds of any %s", (type) => {
  it("hold everything it paints", async () => {
    await fc.assert(
      fc.property(anyShape(type), (shape) => {
        const { x, y, width, height } = schema.bounds(shape, halfWide);
        for (const { op, parts, state } of paintedBy(shape, { measure: halfWide, scale: 0 })) {
          // (letters: where they start, which is inside)
          const reach = op === "stroke" ? (state.lineWidth as number) / 2 : 0;
          const mitred = op === "stroke" && state.lineJoin === "miter";
          // the corners of a rect that is turned: their mitre goes along with it, so only the line itself counts
          const by = (mitred || shape.type === "rect") && op === "stroke" ? reach / Math.SQRT2 : reach;
          for (const point of parts.flat()) {
            expect(point.x - by, op).toBeGreaterThanOrEqual(x - 1e-6);
            expect(point.y - by, op).toBeGreaterThanOrEqual(y - 1e-6);
            expect(point.x + by, op).toBeLessThanOrEqual(x + width + 1e-6);
            expect(point.y + by, op).toBeLessThanOrEqual(y + height + 1e-6);
          }
        }
      })
    );
  });
});

describe("a stroke", () => {
  const rect = (style: ShapeStyle) => createRect({ x: 0, y: 0, width: 100, height: 50, style: { stroke: "#000", ...style } });
  const strokeOf = (style: ShapeStyle, options?: Parameters<typeof paintedBy>[1]) => paintedBy(rect(style), options).find(({ op }) => op === "stroke")!.state;

  it("is in page units, or in pixels with screenSpaceStroke, and not thinner than minStrokePx", () => {
    expect(strokeOf({}, { scale: 4 }).lineWidth).toBe(2);
    expect(strokeOf({ strokeWidth: 3, strokeDash: [8, 4], strokeDashOffset: 2, screenSpaceStroke: true }, { scale: 4 })).toMatchObject({ lineWidth: 0.75, dash: [2, 1], lineDashOffset: 0.5 });
    expect(strokeOf({ strokeWidth: 1 }, { scale: 0.5, minStrokePx: 1 }).lineWidth).toBe(2);
    expect(strokeOf({ strokeWidth: 5 }, { scale: 0.5, minStrokePx: 1 }).lineWidth).toBe(5);
    expect(paintedBy(rect({ strokeWidth: 0 }), { minStrokePx: 1 })).toEqual([]);
  });

  it("is dashed for a ghost, unless it has its own dashes", () => {
    expect(strokeOf({}, { styleMode: "ghost" }).dash).toEqual([4, 2]);
    expect(strokeOf({ strokeDash: [9] }, { styleMode: "ghost" }).dash).toEqual([9]);
  });

  it.each([
    ["center", 0, 2],
    ["outside", 2, 4],
    ["inside", -2, 0],
  ] as const)("runs %s", (strokeAlign, shift, reach) => {
    const style: ShapeStyle = { fill: "none", stroke: "#000", strokeWidth: 4, strokeAlign };
    const box = { x: 0, y: 0, width: 100, height: 50 };
    const grown = (by: number): Bounds => ({ x: -by, y: -by, width: 100 + 2 * by, height: 50 + 2 * by });
    for (const shape of [createRect({ ...box, style }), createEllipse({ cx: 50, cy: 25, rx: 50, ry: 25, style })]) {
      expectBounds(boundsOf(pointsOf(paintedBy(shape)[0]!)), grown(shift));
      expectBounds(schema.bounds(shape), grown(reach));
      const hit = (x: number): string | undefined => schema.hitTest(shape, { x, y: 25 }).part;
      expect(hit(-reach + 0.1)).toBe("stroke");
      expect(hit(-reach - 0.1)).toBeUndefined();
      expect(hit(-reach + 4.1)).toBeUndefined();
      expect(schema.hitTest(shape, { x: -reach - 3, y: 25 }, { tolerance: 3.5 }).hit).toBe(true);
    }
  });
});

describe("rect", () => {
  const style: ShapeStyle = { fill: "#f00", stroke: "none" };

  it("has its edges on device pixels, unless it is turned", () => {
    const shape = createRect({ x: 10.3, y: 20.3, width: 30.4, height: 0.1, style });
    expectBounds(boundsOf(pointsOf(paintedBy(shape, { scale: 1, dpr: 2 })[0]!)), { x: 10.5, y: 20.5, width: 30, height: 0.1 });
    const { x, y, width } = boundsOf(pointsOf(paintedBy({ ...shape, height: 10, rotation: Math.PI }, { scale: 1, dpr: 2 })[0]!));
    expect([x, y, width].map((value) => Number(value.toFixed(6)))).toEqual([10.3, 20.3, 30.4]);
  });

  it("has round corners, at most half of its shorter side", () => {
    const corners = (cornerRadius: number, options?: Parameters<typeof paintedBy>[1], more?: ShapeStyle): Painted => paintedBy(createRect({ x: 0, y: 0, width: 100, height: 20, style: { ...style, ...more, cornerRadius } }), options)[0]!;
    const topOf = (painted: Painted): number => Math.min(...pointsOf(painted).filter(({ y }) => Math.abs(y) < 1e-9).map(({ x }) => x));
    expect(topOf(corners(5))).toBeCloseTo(5);
    expect(topOf(corners(500))).toBeCloseTo(10);
    expect(topOf(corners(8, { scale: 2 }, { screenSpaceStroke: true }))).toBeCloseTo(4);
    expect(pointsOf(corners(0))).toHaveLength(5);
  });

  it("is turned about its middle", () => {
    const shape = createRect({ x: 0, y: 0, width: 100, height: 20, rotation: Math.PI / 2, style });
    expect(rectShape.getOBB(shape)).toEqual({ cx: 50, cy: 10, width: 100, height: 20, rotation: Math.PI / 2 });
    expectBounds(rectShape.getAABB(shape), { x: 40, y: -40, width: 20, height: 100 });
    expectBounds(boundsOf(pointsOf(paintedBy(shape)[0]!)), { x: 40, y: -40, width: 20, height: 100 });
    expect(rectShape.hitTest(shape, { x: 50, y: 55 }, 0)).toEqual({ hit: true, part: "fill" });
    expect(rectShape.hitTest(shape, { x: 90, y: 10 }, 0)).toEqual({ hit: false });
  });

  it("keeps its numbers clean when it moves, and its angle in (-π, π]", () => {
    const shape = createRect({ x: 10.1, y: 0, width: 33.3, height: 1, rotation: 1.5 * Math.PI, style });
    expect(shape.rotation).toBeCloseTo(-Math.PI / 2);
    expect(rectShape.applyTransform(shape, { kind: "translate", dx: 1, dy: 0 })).toEqual({ ...shape, x: 11.1 });
    expect(rectShape.applyTransform(shape, { kind: "rotate", origin: { x: 0, y: 0 }, deltaRad: -Math.PI }).rotation).toBeCloseTo(Math.PI / 2);
    // a mirror turns it the other way round
    expect(rectShape.applyTransform(shape, { kind: "scale", origin: { x: 0, y: 0 }, sx: -1, sy: 1 }).rotation).toBeCloseTo(Math.PI / 2);
  });

  it("can be a line without height, and can be drawn to the left", () => {
    const flat = createRect({ x: 0, y: 5, width: 50, height: 0, style: { fill: "none", stroke: "#000" } });
    expect(rectShape.hitTest(flat, { x: 25, y: 5 }, 0).hit).toBe(true);
    const back = createRect({ x: 50, y: 5, width: -50, height: 10, style });
    expect(rectShape.getOBB(back)).toMatchObject({ cx: 25, width: 50 });
    expect(rectShape.hitTest(back, { x: 5, y: 10 }, 0).hit).toBe(true);
  });

  it("is hit inside only where it is filled", () => {
    const hit = (fill: string | undefined) => rectShape.hitTest(createRect({ x: 0, y: 0, width: 50, height: 50, style: { fill, stroke: "#000" } }), { x: 25, y: 25 }, 5);
    expect([hit("#fff"), hit("none"), hit(undefined)].map(({ part }) => part)).toEqual(["fill", undefined, undefined]);
  });

  it("can be painted without a schema, and leaves the canvas as it was", () => {
    const { ctx, painted, depth } = fakeCanvas();
    rectShape.render(ctx, createRect({ x: 0, y: 0, width: 5, height: 5, style }), { scale: 1 });
    expect(painted).toHaveLength(1);
    expect(depth()).toBe(0);
  });
});

describe("ellipse", () => {
  it("has exact bounds when it is turned", () => {
    const shape = createEllipse({ cx: 0, cy: 0, rx: 50, ry: 10, rotation: Math.PI / 4, style: { fill: "#f00", stroke: "none" } });
    const half = Math.sqrt((50 ** 2 + 10 ** 2) / 2);
    expectBounds(ellipseShape.getAABB(shape), { x: -half, y: -half, width: 2 * half, height: 2 * half });
    expect(ellipseShape.hitTest(shape, { x: 30, y: 30 }, 0).hit).toBe(true);
    expect(ellipseShape.hitTest(shape, { x: 30, y: -30 }, 0).hit).toBe(false);
  });

  it("has bounds that hold a stroke on its inside, which is not an ellipse at its outer edge", () => {
    const shape = createEllipse({ cx: 0, cy: 0, rx: 50, ry: 10, rotation: Math.PI / 4, style: { stroke: "#000", strokeWidth: 10, strokeAlign: "inside" } });
    const half = Math.sqrt((45 ** 2 + 5 ** 2) / 2) + 5;
    expectBounds(ellipseShape.getAABB(shape), { x: -half, y: -half, width: 2 * half, height: 2 * half });
  });
});

describe("what is not a shape", () => {
  it.each(oneOfEach().map((shape) => [shape.type, shape] as const))("is not a %s", (_, shape) => {
    const def = schema.getDef(shape.type)!;
    const broken: unknown[] = [null, undefined, 7, "rect", [], {}, { ...shape, type: "other" }, { ...shape, id: "" }, { ...shape, id: 7 }, { ...shape, style: null }];
    for (const [name, value] of Object.entries(shape)) {
      if (typeof value === "number") broken.push({ ...shape, [name]: null }, { ...shape, [name]: "1" }, { ...shape, [name]: Infinity });
      if (Array.isArray(value)) broken.push({ ...shape, [name]: null }, { ...shape, [name]: {} }, { ...shape, [name]: [null, ...value] }, { ...shape, [name]: [{ x: 1 }, ...value] });
    }
    if (shape.type === "text") broken.push({ ...shape, lineHeight: 0 }, { ...shape, lineHeight: -1 }, { ...shape, lineHeight: NaN }, { ...shape, maxWidth: -1 });
    for (const raw of broken) expect(def.validate(raw), JSON.stringify(raw)).toBe(false);
    if ("rotation" in shape || ["rect", "ellipse", "text"].includes(shape.type)) expect(def.validate({ ...shape, rotation: "90" })).toBe(false);
  });
});
