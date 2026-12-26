import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { FreehandShape, Point } from "../contracts";
import { toSVG } from "../export/to-svg";
import { createFreehand, freehandShape } from "../shapes/freehand";
import { createInkBrackets, createUnderline } from "../shapes/ink-chrome";
import { simplifyPath } from "../shapes/simplify-path";
import { distanceToSegment } from "../shapes/common/path-geometry";
import { anyPoint, fakeCanvas, type Painted, paintedBy, schema, turnsAround } from "../shapes/__tests__/harness";
import { parseState, repairState } from "../state/parse";

const ZIGZAG: readonly Point[] = [{ x: 0, y: 0 }, { x: 40, y: 80 }, { x: 80, y: 0 }, { x: 120, y: 80 }];
const ink = (more: Partial<FreehandShape> = {}): FreehandShape => createFreehand({ points: ZIGZAG, closed: false, style: { fill: "none", stroke: "#000", strokeWidth: 4 }, ...more });
const hit = (shape: FreehandShape, x: number, y: number, tolerance = 0) => freehandShape.hitTest(shape, { x, y }, tolerance);

describe("a freehand stroke", () => {
  it("is a round pen that goes through the middles, or straight from point to point", () => {
    const { ctx } = fakeCanvas();
    const calls: string[] = [];
    const spy = new Proxy(ctx, { get: (target, name) => (["moveTo", "lineTo", "quadraticCurveTo", "closePath"].includes(name as string) ? (...at: number[]) => calls.push(`${String(name)} ${at.join(" ")}`) : Reflect.get(target, name)) });
    freehandShape.render(spy, ink(), { scale: 1 });
    expect(calls).toEqual(["moveTo 0 0", "quadraticCurveTo 40 80 60 40", "quadraticCurveTo 80 0 100 40", "lineTo 120 80"]);
    expect(paintedBy(ink())[0]!.state).toMatchObject({ lineCap: "round", lineJoin: "round" });
    const linear = paintedBy(ink({ pathMode: "linear" }))[0]!;
    expect(linear.parts).toEqual([ZIGZAG]);
    expect(linear.state).toMatchObject({ lineCap: "butt", lineJoin: "miter" });
  });

  it("is hit on the curve that is painted, not on the points", () => {
    expect(hit(ink(), 40, 80).hit).toBe(false);
    expect(hit(ink(), 60, 40)).toEqual({ hit: true, part: "stroke" });
    expect(hit(ink({ pathMode: "linear" }), 40, 80).hit).toBe(true);
    expect(hit(ink(), 60, 47, 0).hit).toBe(false);
    expect(hit(ink(), 60, 47, 5).hit).toBe(true);
  });

  it("is filled only when it is closed", () => {
    const style = { fill: "#ff0", stroke: "none" };
    expect(paintedBy(ink({ style }))).toEqual([]);
    expect(hit(ink({ style }), 40, 30).hit).toBe(false);
    const closed = ink({ style, closed: true, points: ZIGZAG.slice(0, 3) });
    expect(paintedBy(closed).map(({ op }) => op)).toEqual(["fill"]);
    expect(hit(closed, 40, 20)).toEqual({ hit: true, part: "fill" });
  });

  it("has a box around the curve, which is resized exactly", () => {
    const { cx, cy, width, height } = freehandShape.getOBB(ink());
    expect([cx - width / 2, cy - height / 2, width]).toEqual([0, 0, 120]);
    expect(height).toBe(80);
    const arch = ink({ points: ZIGZAG.slice(0, 3) });
    // y = 2 t (1 - t) 80 + t² 40, at its highest
    expect(freehandShape.getOBB(arch).height).toBeCloseTo(160 / 3);
    const box = { cx: 0, cy: 0, width: 10, height: 10, rotation: 0 };
    expect(freehandShape.getOBB(freehandShape.applyTransform(arch, { kind: "resizeOBB", box, flipX: true, flipY: true })).height).toBeCloseTo(10);
  });

  it("can be a dot, and can have no points", () => {
    const dot = ink({ points: [{ x: 5, y: 5 }], style: { fill: "none", stroke: "#00f", strokeOpacity: 0.5, strokeWidth: 4 } });
    const [painted] = paintedBy(dot);
    expect(painted).toMatchObject({ op: "fill", state: { fillStyle: "#00f", globalAlpha: 0.5 } });
    const pts = painted!.parts[0]!;
    expect(pts.length).toBeGreaterThan(1);
    const xs = pts.map(({ x }) => x);
    const ys = pts.map(({ y }) => y);
    expect(Math.min(...xs)).toBeCloseTo(3);
    expect(Math.max(...xs)).toBeCloseTo(7);
    expect(Math.min(...ys)).toBeCloseTo(3);
    expect(Math.max(...ys)).toBeCloseTo(7);
    for (const p of pts) expect(Math.hypot(p.x - 5, p.y - 5)).toBeCloseTo(2);
    // respects minStrokePx, styleMode and unstroked styles
    const [minDot] = paintedBy(ink({ points: [{ x: 5, y: 5 }], style: { stroke: "#000", strokeWidth: 1 } }), { minStrokePx: 6, scale: 1, styleMode: "muted" });
    expect(minDot).toMatchObject({ op: "fill", state: { globalAlpha: 0.5 } });
    expect(Math.max(...minDot!.parts[0]!.map(({ x }) => x)) - Math.min(...minDot!.parts[0]!.map(({ x }) => x))).toBeCloseTo(6);
    expect(paintedBy(ink({ points: [{ x: 5, y: 5 }], style: { stroke: "none", strokeWidth: 4 } }))).toEqual([]);
    expect(paintedBy(ink({ points: [{ x: 5, y: 5 }], style: { stroke: "#000", strokeWidth: 0 } }))).toEqual([]);
    // toSVG emits a filled path of diameter w (radius 2)
    const svg = toSVG([dot], schema);
    expect(svg).toContain('fill="#00f"');
    expect(svg).toContain('fill-opacity="0.5"');
    expect(svg).toContain("A2 2");
    expect(hit(ink({ points: [{ x: 5, y: 5 }] }), 6, 6).hit).toBe(true);
    const none = ink({ points: [] });
    expect(paintedBy(none)).toEqual([]);
    expect(hit(none, 0, 0).hit).toBe(false);
    expect(Object.values(freehandShape.getAABB(none)).every(Number.isFinite)).toBe(true);
  });

  it.each([
    { closed: false, pathMode: undefined },
    { closed: true, pathMode: undefined },
    { closed: false, pathMode: "linear" as const },
    { closed: true, pathMode: "linear" as const },
  ])("that never moved is one dot, closed $closed, pathMode $pathMode", ({ closed, pathMode }) => {
    const at = { x: 5, y: 5 };
    // no `strokeWidth`: the default of 2
    const style = { fill: "#ff0", stroke: "#00f" };
    for (const points of [[at], [at, { ...at }], [at, { ...at }, { ...at }]]) {
      for (const pressures of [undefined, points.map(() => 0.9)]) {
        const painted = paintedBy(ink({ points, pressures, closed, pathMode, style }));
        // (the fill of a closed one has no area, and nothing is stroked as a line)
        expect(painted.map(({ op }) => op)).toEqual(closed ? ["fill", "fill"] : ["fill"]);
        const dot = painted.at(-1)!;
        expect(dot.state.fillStyle).toBe("#00f");
        for (const p of dot.parts[0]!) expect(Math.hypot(p.x - 5, p.y - 5)).toBeCloseTo(1);
      }
    }
    // pressed more at one end than the other, on the same spot: the ribbon's round end, as wide as the first press
    const [dot] = paintedBy(ink({ points: [at, { ...at }], pressures: [1, 0], closed: false, pathMode, style }));
    expect(dot).toMatchObject({ op: "fill", state: { fillStyle: "#00f" } });
    for (const p of dot!.parts.flat()) expect(Math.hypot(p.x - 5, p.y - 5)).toBeCloseTo(1.8);
  });

  it.each([true, false])("without points can be asked for anything, and saved: closed %s", (closed) => {
    const plain: FreehandShape = { id: "none", type: "freehand", points: [], closed, style: {} };
    const styled: FreehandShape = { ...plain, id: "styled", pressures: [], style: { fill: "#ff0", stroke: "#000", strokeWidth: 4, outline: { stroke: "#f00" } } };
    const straight: FreehandShape = { ...styled, pathMode: "linear" };
    for (const shape of [plain, styled, straight]) {
      expect(freehandShape.getOBB(shape)).toEqual({ cx: 0, cy: 0, width: 0, height: 0, rotation: 0 });
      expect(Object.values(freehandShape.getAABB(shape)).every(Number.isFinite)).toBe(true);
      expect(hit(shape, 0, 0, 5).hit).toBe(false);
      for (const op of [
        { kind: "translate", dx: 1, dy: 2 },
        { kind: "rotate", origin: { x: 0, y: 0 }, deltaRad: 1 },
        { kind: "scale", origin: { x: 0, y: 0 }, sx: 2, sy: 2 },
        { kind: "resizeOBB", box: { cx: 0, cy: 0, width: 9, height: 9, rotation: 0 }, flipX: false, flipY: false },
      ] as const) {
        expect(freehandShape.applyTransform(shape, op)).toEqual(shape);
      }
      expect(paintedBy(shape)).toEqual([]);
      expect(toSVG([shape], schema)).toMatch(/^<svg[^>]*><\/svg>$/);
    }
    const file = { version: 2, pages: [{ id: "p", shapes: [plain, styled] }] };
    for (const read of [parseState, repairState]) {
      const { state, dropped } = read(JSON.stringify(file), schema);
      expect(dropped).toEqual([]);
      expect(state.pages[0]!.shapes).toEqual([plain, styled]);
    }
  });

  it("mitres the corners of straight pieces, inside of its bounds", () => {
    const { y, height } = freehandShape.getAABB(ink({ pathMode: "linear" }));
    // the angle at a corner is 2 * atan(1/2)
    expect(y).toBeCloseTo(-2 * Math.sqrt(5));
    expect(height).toBeCloseTo(80 + 4 * Math.sqrt(5));
  });
});

describe("a pen's pressure", () => {
  const pressures = [0, 0.5, 1, 1];
  const ribbon = (more: Partial<FreehandShape> = {}): Painted => paintedBy(ink({ pressures, ...more }))[0]!;

  it("makes a ribbon in the stroke's colour, thin where the pen was light", () => {
    const painted = ribbon({ style: { fill: "#f00", stroke: "#00f", strokeOpacity: 0.5, fillOpacity: 0.1, strokeWidth: 10 } });
    expect(painted).toMatchObject({ op: "fill", state: { fillStyle: "#00f", globalAlpha: 0.5 } });
    expect(turnsAround(painted.parts, { x: 120, y: 87 })).not.toBe(0);
    expect(turnsAround(painted.parts, { x: 0, y: -2 })).toBe(0);
    // the hit test goes by the width that is painted
    const shape = ink({ pressures, style: { stroke: "#00f", strokeWidth: 10 } });
    expect(hit(shape, 120, 87).hit).toBe(true);
    expect(hit(shape, 0, -2).hit).toBe(false);
    expect(hit(ink({ style: shape.style }), 0, -2).hit).toBe(true);
  });

  it("does nothing when it is even, is not one per point, or the stroke is dashed", () => {
    expect(ribbon({ pressures: [0.7, 0.7, 0.7, 0.7] }).op).toBe("stroke");
    expect(ribbon({ pressures: [0.1, 0.7] }).op).toBe("stroke");
    expect(ribbon({ style: { stroke: "#000", strokeDash: [4] } }).op).toBe("stroke");
    expect(paintedBy(ink({ pressures, style: { stroke: "none", fill: "#f00" } }))).toEqual([]);
    expect(paintedBy(ink({ pressures, style: { stroke: "#000", strokeWidth: 0 } }))).toEqual([]);
  });

  it("is not thinner than minStrokePx", () => {
    const [painted] = paintedBy(ink({ pressures }), { minStrokePx: 6, scale: 1 });
    expect(turnsAround(painted!.parts, { x: 0, y: -2.5 })).not.toBe(0);
  });

  it("leaves no hole along the pen's way, however it turns", async () => {
    const anyInk = fc.array(fc.tuple(anyPoint, fc.integer({ min: 0, max: 100 })), { minLength: 2, maxLength: 12 });
    await fc.assert(
      fc.property(anyInk, fc.constantFrom("smooth" as const, "linear" as const), fc.integer({ min: 1, max: 60 }), fc.constantFrom(1, 0.02), (samples, pathMode, strokeWidth, size) => {
        // (small ones too: the ribbon is wider than the way is long)
        const points = samples.map(([{ x, y }]) => ({ x: x * size, y: y * size }));
        const shape = ink({ points, pathMode, pressures: samples.map(([, pressure]) => pressure / 100), style: { stroke: "#000", strokeWidth } });
        const [painted] = paintedBy(shape);
        if (painted?.op !== "fill") return;
        const plain = paintedBy({ ...shape, pressures: undefined })[0]!;
        for (const point of plain.parts.flat()) {
          // (a little off the way: a point on the edge between two parts of the outline is on neither side)
          expect(turnsAround(painted.parts, { x: point.x + 0.013, y: point.y + 0.017 })).not.toBe(0);
        }
      }),
      { numRuns: 300 }
    );
  });
});

describe("simplifyPath", () => {
  it("leaves out what is on the line, and keeps the points it was given", () => {
    const points = [{ x: 0, y: 0 }, { x: 10, y: 1 }, { x: 20, y: 0 }, { x: 20, y: 30 }];
    const simple = simplifyPath(points);
    expect(simple).toEqual([points[0], points[2], points[3]]);
    expect(simple[1]).toBe(points[2]);
    expect(simplifyPath(points, 0.5)).toEqual(points);
    expect(simplifyPath([])).toEqual([]);
    expect(simplifyPath(points.slice(0, 2), 100)).toEqual(points.slice(0, 2));
  });

  it("keeps the far end of a way there and back", () => {
    const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 10, y: 0 }];
    expect(simplifyPath(points)).toEqual(points);
  });

  it("is never farther off than epsilon, and takes a path of any length", async () => {
    await fc.assert(
      fc.property(fc.array(anyPoint, { minLength: 2, maxLength: 60 }), fc.integer({ min: 0, max: 100 }), (points, epsilon) => {
        const simple = simplifyPath(points, epsilon);
        expect([simple[0], simple.at(-1)]).toEqual([points[0], points.at(-1)]);
        let piece = 0;
        for (const point of points) {
          if (point === simple[piece + 1] && piece < simple.length - 2) piece++;
          expect(distanceToSegment(point, simple[piece]!, simple[piece + 1]!)).toBeLessThanOrEqual(epsilon + 1e-9);
        }
      })
    );
    const spiral = Array.from({ length: 3000 }, (_, i) => ({ x: i * Math.cos(i), y: i * Math.sin(i) }));
    expect(simplifyPath(spiral, 0.01).length).toBeGreaterThan(1000);
  });
});

describe("marks of ink", () => {
  const bounds = { x: 10, y: 20, width: 90, height: 40 };
  const style = { stroke: "#f00", strokeWidth: 1 };

  it("are two brackets around bounds", () => {
    const [tl, br] = createInkBrackets(bounds, style, { idPrefix: "note" });
    expect(tl).toEqual({ id: "note:tl", type: "freehand", closed: false, pathMode: "linear", style, points: [{ x: 8, y: 28 }, { x: 8, y: 18 }, { x: 18, y: 18 }] });
    expect(br).toMatchObject({ id: "note:br", points: [{ x: 102, y: 52 }, { x: 102, y: 62 }, { x: 92, y: 62 }] });
    const small = createInkBrackets({ ...bounds, width: 9 }, style, { pad: 0 });
    expect(small[0]!.points[0]).toEqual({ x: 10, y: 23 });
    expect(small[0]!.id).not.toBe(small[1]!.id);
    expect(createInkBrackets({ ...bounds, height: 0 }, style)).toEqual([]);
  });

  it("are a line below bounds", () => {
    const xs = (options?: Parameters<typeof createUnderline>[2]): number[] | undefined => createUnderline(bounds, style, options)?.points.map(({ x }) => x);
    expect(createUnderline(bounds, style, { gap: 3, id: "u" })).toMatchObject({ id: "u", pathMode: "linear", points: [{ x: 10, y: 63 }, { x: 100, y: 63 }] });
    expect(xs({ inset: 5 })).toEqual([15, 95]);
    expect(xs({ maxWidth: 30 })).toEqual([10, 40]);
    expect(xs({ maxWidth: 30, align: "center" })).toEqual([40, 70]);
    expect(xs({ maxWidth: 30, align: "end", inset: 10 })).toEqual([60, 90]);
    expect(createUnderline(bounds, style, { inset: 45 })).toBeNull();
    expect(createUnderline(bounds, style, { maxWidth: 0 })).toBeNull();
  });
});
