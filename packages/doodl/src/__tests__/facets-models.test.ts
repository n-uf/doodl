/**
 * Property 4 of the Wave 2 council: a schema of `@n-uf/doodl/models` measures, hits, changes and checks shapes as one of
 * the whole shapes does; and TypeScript lets no view show a document that has one.
 */
import * as fc from "fast-check";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { AnyShapeModel, DocumentOptions, DoodlDocument, ModelSchema, OrientedBox, Point, RectShape, Schema, ShapeModel, TextLayerIndex, TransformOp } from "../contracts";
import { createDocument, createSchema, getBoxCorners, mountView, rotatePoint, transformBox } from "../entries";
import { createEffects, ping } from "../entries/effects";
import { createHistory } from "../entries/history";
import { bindKeyboard } from "../entries/keyboard";
import { createModelSchema, defineModel, drawingModels, ellipseModel, rectModel, standardModels } from "../entries/models";
import { createRect, drawingShapes, rectShape, standardShapes } from "../entries/shapes";
import { parseState, parseV2State, repairState, serializeState, validateShapes } from "../entries/state";
import { extractTextInShape } from "../entries/text-layer";
import { anyAngle, anyOfType, anyPoint, anyShape, halfWide, NO_KEYS, oneOfEach, type StandardShape, TYPES } from "../shapes/__tests__/harness";

const whole = createSchema(standardShapes);
const models = createModelSchema(standardModels);

const anyFactor = fc.oneof(fc.double({ min: -3, max: -0.1, noNaN: true }), fc.double({ min: 0.1, max: 3, noNaN: true }));
const anyBox: fc.Arbitrary<OrientedBox> = fc.record({
  cx: fc.double({ min: -500, max: 500, noNaN: true }),
  cy: fc.double({ min: -500, max: 500, noNaN: true }),
  width: fc.double({ min: 1, max: 400, noNaN: true }),
  height: fc.double({ min: 1, max: 400, noNaN: true }),
  rotation: anyAngle,
});
const anyOp: fc.Arbitrary<TransformOp> = fc.oneof(
  fc.record({ kind: fc.constant("translate" as const), dx: fc.double({ min: -500, max: 500, noNaN: true }), dy: fc.double({ min: -500, max: 500, noNaN: true }) }),
  fc.record({ kind: fc.constant("rotate" as const), origin: anyPoint, deltaRad: anyAngle }),
  fc.record({ kind: fc.constant("scale" as const), origin: anyPoint, sx: anyFactor, sy: anyFactor }),
  fc.record({ kind: fc.constant("resizeOBB" as const), box: anyBox, flipX: fc.boolean(), flipY: fc.boolean() })
);
const anyStandard = fc.constantFrom(...TYPES).chain(anyShape);
const anyPage = fc
  .array(fc.tuple(anyStandard, fc.constantFrom("interactive" as const, "backdrop" as const, "staged" as const, undefined), fc.constantFrom(true, undefined, undefined)), { maxLength: 8 })
  .map((page) => page.map(([shape, behavior, hidden], i) => ({ ...shape, id: `s${i}`, behavior, hidden }) as StandardShape));
/** Often near a shape: one of its points. */
const anyQuery = (shapes: readonly StandardShape[]): fc.Arbitrary<Point> =>
  shapes.length
    ? fc.oneof(
        { weight: 1, arbitrary: anyPoint },
        {
          weight: 5,
          arbitrary: fc.tuple(fc.constantFrom(...shapes), fc.integer({ min: 0, max: 3 }), fc.double({ min: 0, max: 1, noNaN: true })).map(([shape, corner, t]) => {
            const box = whole.getDef(shape.type)!.getOBB(shape);
            const { x, y } = getBoxCorners(box)[corner]!;
            return { x: x + (box.cx - x) * t, y: y + (box.cy - y) * t };
          }),
        }
      )
    : anyPoint;

/** What both say, each of a copy of its own: a path or a layout that one kept by the shape does not help the other. */
const bothSay = <T>(shape: StandardShape, ask: (schema: ModelSchema<StandardShape>, shape: StandardShape) => T): T => {
  const [said, wanted] = [ask(models, structuredClone(shape)), ask(whole, structuredClone(shape))];
  expect(said).toStrictEqual(wanted);
  return wanted;
};

describe("property 4: models are the shapes, but for the painting", () => {
  it("of any shape: its boxes, hits, handles and changes", { timeout: 60_000 }, () => {
    let hits = 0;
    fc.assert(
      fc.property(
        anyStandard.chain((shape) => fc.tuple(fc.constant(shape), anyQuery([shape]))),
        fc.double({ min: 0, max: 20, noNaN: true }),
        anyOp,
        fc.constantFrom(undefined, halfWide),
        ([shape, point], tolerance, op, measure) => {
          bothSay(shape, (schema, one) => schema.getDef(one.type)!.getOBB(one, measure));
          bothSay(shape, (schema, one) => [schema.getDef(one.type)!.getAABB(one, measure), schema.bounds(one, measure), schema.combinedBounds([one, one], measure)]);
          hits += Number(bothSay(shape, (schema, one) => schema.hitTest(one, point, { tolerance, measure })).hit);
          bothSay(shape, (schema, one) => schema.getDef(one.type)!.hitTest(one, point, tolerance, measure));
          const moved = bothSay(shape, (schema, one) => schema.transform(one, op, measure));
          expect(bothSay(moved, (schema, one) => schema.validate(one))).toBe(true);
          for (const mode of ["select", "vertex"] as const) {
            const handles = bothSay(shape, (schema, one) => schema.getDef(one.type)!.getHandles?.(one, mode));
            for (const { id } of handles?.slice(0, 3) ?? []) {
              bothSay(shape, (schema, one) => schema.getDef(one.type)!.applyHandle!(one, id, point, { ...NO_KEYS, shift: tolerance > 10 }));
              bothSay(shape, (schema, one) => schema.getDef(one.type)!.deleteHandle!(one, id));
            }
          }
        }
      ),
      { numRuns: 2000 }
    );
    expect(hits).toBeGreaterThan(200);
  });

  it("of any page: what is on top at a point, and the bounds of all", { timeout: 60_000 }, () => {
    let found = 0;
    fc.assert(
      fc.property(
        anyPage.chain((page) => fc.tuple(fc.constant(page), anyQuery(page))),
        fc.double({ min: 0, max: 20, noNaN: true }),
        ([page, point], tolerance) => {
          const wanted = whole.findTopmost(page, point, { tolerance });
          expect(models.findTopmost(page, point, { tolerance })).toBe(wanted);
          expect(models.findTopmost(page, point, { tolerance, filter: () => true })).toBe(whole.findTopmost(page, point, { tolerance, filter: () => true }));
          expect(models.combinedBounds(page)).toStrictEqual(whole.combinedBounds(page));
          found += Number(wanted !== null);
        }
      ),
      { numRuns: 2000 }
    );
    // (about 230 are on a shape that can be picked)
    expect(found).toBeGreaterThan(100);
  });

  it("of anything at all: whether it is a shape", () => {
    const anyKey = fc.constantFrom("id", "type", "style", "x", "width", "points", "rects", "text", "fontSize", "rotation", "closed", "pressures", "kind", "start");
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.tuple(anyStandard, anyKey, fc.anything()).map(([shape, key, value]) => ({ ...shape, [key]: value }))), (raw) => {
        expect(models.validate(raw)).toBe(whole.validate(raw));
      }),
      { numRuns: 2000 }
    );
    for (const shape of oneOfEach()) expect(models.validate(shape)).toBe(true);
  });

  it("and a type it does not have is an error in the same words, or no hit", () => {
    const [few, wholeFew] = [createModelSchema([rectModel]), createSchema([rectShape])];
    const line = oneOfEach().find(({ type }) => type === "line")! as unknown as RectShape;
    const wordsOf = (schema: ModelSchema<RectShape>): unknown[] =>
      [() => schema.bounds(line), () => schema.transform(line, { kind: "translate", dx: 1, dy: 1 })].map((ask) => {
        try {
          return ask();
        } catch (error) {
          return (error as Error).message;
        }
      });
    expect(wordsOf(few)).toEqual(wordsOf(wholeFew));
    expect(wordsOf(few)[0]).toBe('doodl: the schema has no shape type "line"');
    expect([few.hitTest(line, line), few.validate(line), few.getDef("line")]).toEqual([{ hit: false }, false, undefined]);
    expect(() => createModelSchema([rectModel, ellipseModel, rectModel])).toThrow('two definitions of the shape type "rect"');
  });

  it("they are the shapes' own functions, not copies, and none of them paints", () => {
    expect(standardModels.map(({ type }) => type)).toEqual(standardShapes.map(({ type }) => type));
    expect(drawingModels.map(({ type }) => type)).toEqual(drawingShapes.map(({ type }) => type));
    standardModels.forEach((model: AnyShapeModel, i) => {
      expect(model).not.toHaveProperty("render");
      for (const [name, part] of Object.entries(model)) expect((standardShapes[i] as unknown as Record<string, unknown>)[name], `${model.type}.${name}`).toBe(part);
    });
    expect(models).not.toHaveProperty("render");
  });
});

describe("transformBox", () => {
  it("is what the box shapes change by", () => {
    fc.assert(
      fc.property(anyOfType.ellipse, anyOfType.rect, anyOp, (ellipse, rect, op) => {
        const { rx, ry, cx, cy, rotation } = models.transform(ellipse, op);
        const box = transformBox(ellipseModel.getOBB(ellipse), op);
        expect({ cx, cy, width: 2 * rx, height: 2 * ry, rotation }).toStrictEqual({ cx: box.cx, cy: box.cy, width: box.width, height: box.height, rotation: box.rotation });
        if (op.kind === "translate") return;
        const { cx: x, cy: y, width, height, rotation: turn } = transformBox(rectModel.getOBB(rect), op);
        expect(models.transform(rect, op)).toStrictEqual({ ...rect, x: x - width / 2, y: y - height / 2, width, height, rotation: turn });
      }),
      { numRuns: 2000 }
    );
  });

  it("takes each corner where the change takes a point", () => {
    /** By an own reckoning. */
    const move = ({ x, y }: Point, op: TransformOp): Point => {
      if (op.kind === "translate") return { x: x + op.dx, y: y + op.dy };
      if (op.kind === "rotate") return rotatePoint({ x, y }, op.origin, op.deltaRad);
      if (op.kind === "scale") return { x: op.origin.x + (x - op.origin.x) * op.sx, y: op.origin.y + (y - op.origin.y) * op.sy };
      throw new Error("a resize names its box");
    };
    fc.assert(
      fc.property(anyBox, anyOp, (box, op) => {
        const after = transformBox(box, op);
        if (op.kind === "resizeOBB") return void expect(after).toBe(op.box);
        // (scaled by two factors a turned box would be no box: only its middle is where the point goes)
        const isExact = op.kind !== "scale" || Math.abs(op.sx) === Math.abs(op.sy);
        const center = move({ x: box.cx, y: box.cy }, op);
        expect(Math.hypot(center.x - after.cx, center.y - after.cy)).toBeLessThan(1e-6);
        expect(after.rotation > -Math.PI && after.rotation <= Math.PI).toBe(true);
        if (!isExact) return;
        const corners = getBoxCorners(after);
        for (const corner of getBoxCorners(box)) {
          const { x, y } = move(corner, op);
          // (a mirrored box has its corners in another order)
          expect(Math.min(...corners.map((other) => Math.hypot(other.x - x, other.y - y)))).toBeLessThan(1e-6);
        }
      }),
      { numRuns: 2000 }
    );
    // the same factor on both sides, also mirrored
    const box = { cx: 10, cy: 20, width: 40, height: 10, rotation: Math.PI / 6 };
    for (const [sx, sy] of [[2, 2], [-2, 2], [2, -2], [-1, -1]] as const) {
      const op = { kind: "scale", origin: { x: 1, y: 2 }, sx, sy } as const;
      const corners = getBoxCorners(transformBox(box, op));
      for (const corner of getBoxCorners(box)) {
        const { x, y } = move(corner, op);
        expect(Math.min(...corners.map((other) => Math.hypot(other.x - x, other.y - y)))).toBeLessThan(1e-9);
      }
    }
  });
});

describe("a document of models", () => {
  const rect = createRect({ id: "a", x: 1, y: 2, width: 30, height: 20 });

  it("works as any other: transactions, undo, selection, effects, and saving", () => {
    const doc = createDocument({ schema: createModelSchema(drawingModels), history: createHistory(), plugins: [createEffects({ animations: { ping } })] });
    doc.transact("Add", (tx) => tx.add("main", rect));
    expect(doc.select(["a"])).toBe(true);
    expect(doc.nudgeSelection(4, 5)).toBe(true);
    expect(doc.getShape("a")).toMatchObject({ x: 5, y: 7 });
    expect(doc.locate("a", { ping: true })).toMatchObject({ pageId: "main" });
    expect(doc.effects!.getActive("main")).toHaveLength(1);
    expect(doc.undo()).toBe(true);
    expect(doc.getShape("a")).toEqual(rect);

    const saved = JSON.stringify(serializeState(doc));
    for (const read of [parseState, parseV2State, repairState]) {
      expect(read(saved, doc.schema)).toEqual({ state: JSON.parse(saved), sourceVersion: 2, dropped: [] });
    }
    expect(validateShapes([rect, 5], doc.schema)).toEqual({ shapes: [rect], dropped: [{ index: 1, raw: 5 }] });
    doc.destroy();
  });

  it("is no document for a view, and the types say so", () => {
    type Drawing = Extract<StandardShape, { readonly type: "rect" | "ellipse" | "line" | "freehand" }>;
    const headless = createDocument({ schema: createModelSchema(drawingModels) });
    expectTypeOf(headless).toEqualTypeOf<DoodlDocument<Drawing, ModelSchema<Drawing>>>();
    // (never called: there is no canvas here)
    const show = (canvas: HTMLCanvasElement): void => {
      // @ts-expect-error a `ModelSchema` cannot paint
      mountView(headless, canvas);
      // @ts-expect-error the same, with nothing in between
      mountView(createDocument({ schema: createModelSchema(standardModels) }), canvas);
      mountView(createDocument({ schema: createSchema(standardShapes) }), canvas);
    };
    expect(show).toBeTypeOf("function");
    // @ts-expect-error nor has it a `render`
    expect(headless.schema.render).toBeUndefined();
    // history, keyboard and text extraction accept a `ModelSchema` document / model without a cast
    const handle = createHistory().attach(headless);
    expect(handle.history).toBeDefined();
    const unbind = bindKeyboard(headless, new EventTarget());
    unbind();
    const emptyIndex: TextLayerIndex = { layer: null as unknown as HTMLElement, text: "", getRects: () => [], nodes: [] };
    expect(extractTextInShape(emptyIndex, rect, headless.schema)).toBe("");
    expect(extractTextInShape(emptyIndex, rect, rectModel)).toBe("");
    expect(extractTextInShape(emptyIndex, rect, createSchema([rectShape]))).toBe("");
    expect(extractTextInShape(emptyIndex, rect, rectShape)).toBe("");
  });

  it("changes no type of code that has whole shapes", () => {
    const doc = createDocument({ schema: createSchema(drawingShapes) });
    expectTypeOf(doc.schema.render).toBeFunction();
    // as it was written before there were models: one type argument, or none
    const named: DoodlDocument<RectShape> = createDocument<RectShape>({ schema: createSchema([rectShape]), pages: [{ id: "p", shapes: [rect] }] });
    const wrap = (options: DocumentOptions<RectShape>): DoodlDocument<RectShape> => createDocument(options);
    expectTypeOf(wrap({ schema: createSchema([rectShape]) }).schema).toEqualTypeOf<Schema<RectShape>>();
    // a schema is a model schema, a shape a model, and a document of one is a document of the other
    const base: ModelSchema<RectShape> = named.schema;
    const model: ShapeModel<"rect", RectShape> = rectShape;
    const headless: DoodlDocument<RectShape, ModelSchema<RectShape>> = named;
    expect([base.defs.length, model.type, headless.pageIds]).toEqual([1, "rect", ["p"]]);
    expect(defineModel(rectModel)).toBe(rectModel);
  });
});
