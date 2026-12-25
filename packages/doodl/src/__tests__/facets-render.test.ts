/**
 * Property 3 of the Wave 2 council: `@n-uf/doodl/render` makes the calls to a canvas that `paintShapes` makes with the
 * whole shapes, each of them, in their order and with the same numbers.
 */
import * as fc from "fast-check";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { BaseShape, PaintOptions, RectShape, ShapeBehaviorValue, ShapeRenderContext, ShapeRenderer, ShapeStyle } from "../contracts";
import { createSchema, defineShape, extendBehavior, paintShapes } from "../entries";
import { type AnyShapePainter, createRenderer, definePainter, drawingPainters, linePainter, organicMarker, rectPainter, standardPainters } from "../entries/render";
import { drawingShapes, lineShape, rectShape, standardShapes } from "../entries/shapes";
import { anyShape, halfWide, oneOfEach, type StandardShape, TYPES } from "../shapes/__tests__/harness";

/** What was done to a canvas, or to a `Path2D`: each call and each setting, one value after the other. */
type Log = unknown[];

/** Writes down all that is done to it. */
function recorder(): { readonly ctx: CanvasRenderingContext2D; readonly log: Log } {
  const log: Log = [];
  const settings: Record<string, unknown> = {};
  const ctx = new Proxy(settings, {
    get: (_, name: string) =>
      Object.hasOwn(settings, name) || name === "isSvg"
        ? settings[name]
        : (...values: unknown[]) => void log.push(name, ...values.flatMap((value) => (value instanceof FakePath2D ? value.log : Array.isArray(value) ? ["[", ...value, "]"] : [value]))),
    set(_, name: string, value) {
      settings[name] = value;
      log.push(`${name} =`, value);
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
}

class FakePath2D {
  readonly log: Log = [];
}
for (const name of ["moveTo", "lineTo", "quadraticCurveTo", "ellipse", "closePath"]) {
  Object.defineProperty(FakePath2D.prototype, name, {
    value(this: FakePath2D, ...values: unknown[]) {
      this.log.push(name, ...values);
    },
  });
}

/** Bit for bit: `Object.is` tells -0 from 0. (By hand, as thousands of long lists are compared.) */
function expectSame(log: Log, wanted: Log): void {
  const at = wanted.findIndex((value, i) => !Object.is(value, log[i]));
  if (at !== -1 || log.length !== wanted.length) expect({ at, log: log.slice(at - 5, at + 5), length: log.length }).toEqual({ at, log: wanted.slice(at - 5, at + 5), length: wanted.length });
}

const optional = <T>(arbitrary: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> => fc.option(arbitrary, { nil: undefined });
const anyLength = fc.double({ min: 0, max: 20, noNaN: true });

/** What the harness's styles leave out. */
const anyLook: fc.Arbitrary<ShapeStyle> = fc.record(
  {
    fillOpacity: fc.double({ min: 0, max: 1, noNaN: true }),
    strokeOpacity: fc.double({ min: 0, max: 1, noNaN: true }),
    strokeDash: fc.array(anyLength, { maxLength: 3 }),
    strokeDashOffset: anyLength,
    screenSpaceStroke: fc.boolean(),
    strokeLineCap: fc.constantFrom("butt", "round", "square"),
    blendMode: fc.constantFrom("normal", "multiply", "screen"),
    outline: fc.record(
      {
        stroke: fc.constant("#ff0000"),
        strokeWidth: anyLength,
        offset: anyLength,
        strokeDash: fc.constant([4, 2]),
        glow: fc.constant({ color: "#00ff00" }),
        style: fc.constantFrom("ring", "corner-bracket"),
      },
      { requiredKeys: ["stroke"] }
    ),
    shadow: fc.record({ color: fc.constant("#000000"), blur: anyLength, offsetX: anyLength }, { requiredKeys: ["color"] }),
  },
  { requiredKeys: [] }
);
const anyBehavior: fc.Arbitrary<ShapeBehaviorValue | undefined> = fc.constantFrom(
  ...(["interactive", "backdrop", "staged", "anchored", "pinned", "transient"] as const),
  extendBehavior("interactive", { zOrder: 70, styleMode: "glass" }),
  undefined
);

const anyScene = fc.array(
  fc.record({
    shape: fc.constantFrom(...TYPES).chain(anyShape),
    look: anyLook,
    behavior: anyBehavior,
    hidden: fc.constantFrom(true, false, undefined, undefined),
    isHiddenByEntry: fc.constantFrom(true, false, false, false),
  }),
  { maxLength: 9 }
);
const anyOptions = fc.record(
  {
    scale: fc.double({ min: 0.1, max: 8, noNaN: true }),
    dpr: fc.constantFrom(1, 1.5, 2, 3),
    offset: fc.record({ x: fc.double({ min: -500, max: 500, noNaN: true }), y: fc.double({ min: -500, max: 500, noNaN: true }) }),
    minStrokePx: fc.constantFrom(0, 1, 2.5),
    styleMode: fc.constantFrom("normal" as const, "muted" as const, "ghost" as const, "glass" as const),
    measure: fc.constant(halfWide),
  },
  { requiredKeys: [] }
);
const anyMarker = optional(fc.record({ edgeSegments: fc.integer({ min: 2, max: 20 }), waveAmplitude: anyLength }, { requiredKeys: [] }));

/** A scene as a page has it, and the shapes an entry of the ephemeral store hides. */
function build(scene: typeof anyScene extends fc.Arbitrary<infer T> ? T : never): { readonly shapes: readonly StandardShape[]; readonly hidesIds: ReadonlySet<string> } {
  const shapes = scene.map(({ shape, look, behavior, hidden }, i) => ({ ...shape, id: `s${i}`, style: { ...shape.style, ...look }, behavior, hidden }) as StandardShape);
  return { shapes, hidesIds: new Set(scene.flatMap(({ isHiddenByEntry }, i) => (isHiddenByEntry ? [`s${i}`] : []))) };
}

const schema = createSchema(standardShapes);
const renderer = createRenderer(standardPainters);

/** What each way paints. Each gets shapes of its own: nothing that one of them kept by a shape helps the other. */
function paintBoth(shapes: readonly StandardShape[], optionsOf: () => PaintOptions & { readonly offset?: { x: number; y: number } }): readonly [facet: Log, whole: Log] {
  const [facet, whole] = [recorder(), recorder()];
  renderer.paint(facet.ctx, structuredClone(shapes), optionsOf());
  paintShapes(whole.ctx, schema, structuredClone(shapes), optionsOf());
  return [facet.log, whole.log];
}

afterEach(() => vi.unstubAllGlobals());

describe("property 3: a renderer paints what the whole shapes paint", () => {
  const holds = (numRuns: number): void => {
    let painted = 0;
    fc.assert(
      fc.property(anyScene, anyOptions, anyMarker, (scene, options, marker) => {
        const { shapes, hidesIds } = build(scene);
        const [facet, whole] = paintBoth(shapes, () => ({ ...options, hidesIds, ...(marker && { markupRenderer: organicMarker(marker) }) }));
        expectSame(facet, whole);
        painted += whole.includes("fill") || whole.includes("stroke") ? 1 : 0;
      }),
      { numRuns }
    );
    // (most scenes show something, or this would hold for anything)
    expect(painted).toBeGreaterThan(numRuns / 2);
  };

  it("in 3,000 scenes of all seven shapes", { timeout: 120_000 }, () => holds(3000));

  it("also where the marker keeps its strokes as paths", { timeout: 60_000 }, () => {
    vi.stubGlobal("Path2D", FakePath2D);
    holds(300);
  });

  it("and `render` as `Schema.render`, on a canvas that is set up already", () => {
    fc.assert(
      fc.property(anyScene, anyOptions, (scene, { offset: _, ...options }) => {
        const { shapes, hidesIds } = build(scene);
        const [facet, whole] = [recorder(), recorder()];
        renderer.render(facet.ctx, shapes, { ...options, hidesIds });
        schema.render(whole.ctx, shapes, { ...options, hidesIds });
        expectSame(facet.log, whole.log);
      })
    );
  });

  it("the record tells a difference: another scale, another order, a shape less", () => {
    const shapes = oneOfEach();
    const logOf = (list: readonly StandardShape[], options?: PaintOptions): Log => {
      const { ctx, log } = recorder();
      renderer.paint(ctx, list, options);
      return log;
    };
    const wanted = logOf(shapes, { scale: 2 });
    for (const other of [logOf(shapes, { scale: 2.0001 }), logOf([...shapes].reverse(), { scale: 2 }), logOf(shapes.slice(1), { scale: 2 })]) {
      expect(() => expectSame(other, wanted)).toThrow();
    }
  });
});

describe("the painters", () => {
  it("are the shapes' own `render`, not a copy", () => {
    expect(standardPainters.map(({ type }) => type)).toEqual(standardShapes.map(({ type }) => type));
    expect(drawingPainters.map(({ type }) => type)).toEqual(drawingShapes.map(({ type }) => type));
    standardPainters.forEach((painter, i) => {
      expect(painter.render, painter.type).toBe(standardShapes[i]!.render);
      expect(Object.keys(painter)).toEqual(["type", "render"]);
    });
  });
});

describe("createRenderer", () => {
  it("passes over a shape it has no painter for, and has no two of one type", () => {
    const [few, whole] = [recorder(), recorder()];
    const lines = createRenderer([linePainter]);
    lines.paint(few.ctx, oneOfEach() as readonly BaseShape[] as never);
    paintShapes(whole.ctx, createSchema([lineShape]), oneOfEach() as readonly BaseShape[] as never);
    expectSame(few.log, whole.log);
    expect(few.log).toContain("stroke");
    expect([lines.getPainter("line"), lines.getPainter("rect"), lines.painters]).toEqual([linePainter, undefined, [linePainter]]);
    expect(() => createRenderer([rectPainter, linePainter, rectPainter])).toThrow('two definitions of the shape type "rect"');
  });

  it("gives a painter of the host's what a shape of the host's gets, and takes whole shapes too", () => {
    interface Stamp extends BaseShape<"stamp"> {
      readonly size: number;
    }
    const seen: ShapeRenderContext[] = [];
    const render = (_: CanvasRenderingContext2D, __: Stamp, context: ShapeRenderContext): void => void seen.push(context);
    const stamp: Stamp = { id: "a", type: "stamp", style: {}, size: 3, behavior: "staged" };
    const stampShape = defineShape<"stamp", Stamp>({
      type: "stamp",
      getOBB: () => ({ cx: 0, cy: 0, width: 1, height: 1, rotation: 0 }),
      getAABB: () => ({ x: 0, y: 0, width: 1, height: 1 }),
      hitTest: () => ({ hit: false }),
      applyTransform: (shape) => shape,
      render,
      validate: (raw): raw is Stamp => !!raw,
    });
    const options = { scale: 3, dpr: 2, offset: { x: 1, y: 2 }, minStrokePx: 1, measure: halfWide, hidesIds: new Set(["b"]) };
    for (const own of [createRenderer([definePainter<"stamp", Stamp>({ type: "stamp", render })]), createRenderer([stampShape])]) own.paint(recorder().ctx, [stamp], options);
    paintShapes(recorder().ctx, createSchema([stampShape]), [stamp], options);
    createRenderer([stampShape]).paint(recorder().ctx, [stamp]);
    const context = { scale: 3, dpr: 2, minStrokePx: 1, measure: halfWide, styleMode: "ghost" };
    expect(seen).toEqual([context, context, context, { scale: 1, styleMode: "ghost" }]);
  });

  it("knows its shapes from its painters", () => {
    expectTypeOf(createRenderer([rectPainter])).toEqualTypeOf<ShapeRenderer<RectShape>>();
    expectTypeOf(renderer).toEqualTypeOf<ShapeRenderer<StandardShape>>();
    expectTypeOf(createRenderer([rectShape])).toEqualTypeOf<ShapeRenderer<RectShape>>();
    const all: readonly AnyShapePainter[] = standardPainters;
    expect(all).toHaveLength(standardShapes.length);
  });
});
