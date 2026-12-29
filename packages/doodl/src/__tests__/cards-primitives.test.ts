// @vitest-environment jsdom
/**
 * The three property tests of `doodl · Council` (2026-12-29) for what a host's own tools and shapes are made with:
 * the selection after a commit and the dot of a tap, the order a text is painted in, and a box with limits.
 */
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoundsPolicy, FreehandShape, OrientedBox, Point, TextMeasurer, TextShape, ToolContext, ToolDef, ToolPointerEvent, TransformOp } from "../contracts";
import { toSVG } from "../export/to-svg";
import { createDocument } from "../kernel/document";
import { getBoxBounds, rotatePoint } from "../kernel/geometry";
import { transformBox } from "../shapes/common/box-geometry";
import { type BoxTransformConstraints, transformBoxConstrained } from "../shapes/common/transform-box-constrained";
import { freehandModel } from "../shapes/freehand/model";
import { createRect } from "../shapes/rect";
import { textModel } from "../shapes/text/model";
import { layoutOf } from "../shapes/text/layout";
import { textPainter } from "../shapes/text/paint";
import { createFreehandTool } from "../shapes/tools/create-freehand-tool";
import { freehandTool } from "../shapes/tools/freehand-tool";
import { anyAngle, anyOfType, anyPoint, fakeCanvas, halfWide, type Painted, paintedBy, schema, type StandardShape } from "../shapes/__tests__/harness";
import { parseState } from "../state/parse";
import { parseV2State } from "../state/parse-v2";
import { serializeState } from "../state/serialize";
import { createCanvas, drag, installBrowser } from "../view/__tests__/harness";
import { mountView } from "../view/mount-view";
import { selectTool } from "../view/select-tool";

type PointerType = ToolPointerEvent["pointerType"];

const EPSILON = 1e-6;
const SIDE = 200;

beforeEach(() => installBrowser());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** The shape after a save and a load, by both readers. */
function reloaded(shape: StandardShape): readonly unknown[] {
  const doc = createDocument({ schema, pages: [{ id: "p", shapes: [shape] }] });
  const file = JSON.stringify(serializeState(doc));
  return [parseState, parseV2State].map((parse) => {
    const { state, dropped } = parse(file, schema);
    expect(dropped).toEqual([]);
    return state.pages[0]!.shapes[0];
  });
}
const asSaved = (shape: StandardShape): unknown => JSON.parse(JSON.stringify(shape));

// =============================================================================
// 1. THE SELECTION AFTER A COMMIT, AND THE DOT OF A TAP
// =============================================================================

describe("a tool's commit", () => {
  const anyFlag = fc.constantFrom(undefined, false, true);

  interface Setup {
    readonly tool: ToolDef;
    readonly list?: readonly string[];
    readonly boundsPolicy?: BoundsPolicy;
    readonly strokeWidth?: number;
  }

  /** Draws from `from` to `to` on a page with one shape, which is selected and lies apart from the stroke. */
  function draw({ tool, list, boundsPolicy, strokeWidth = 4 }: Setup, from: Point, to: Point, pointerType: PointerType = "mouse") {
    const other = createRect({ id: "other", x: 170, y: 170, width: 10, height: 10, style: { fill: "#000" } });
    const doc = createDocument<StandardShape>({
      schema,
      tools: [selectTool(), tool],
      tool: tool.id,
      style: { stroke: "#1e88e5", strokeWidth },
      pages: [{ id: "p", size: { width: SIDE, height: SIDE }, shapes: [other] }],
    });
    doc.select(["other"]);
    const canvas = createCanvas(SIDE, SIDE);
    const view = mountView(doc, canvas, { ...(list && { selectionAdjustingTools: list }), ...(boundsPolicy && { boundsPolicy }) });
    const labels: string[] = [];
    doc.on("change", ({ label }) => labels.push(label));
    drag(canvas, [from.x, from.y], [to.x, to.y], { pointerType, pressure: 0.3 });
    view.destroy();
    canvas.remove();
    const drawn = doc.getPageSnapshot("p").filter(({ id }) => id !== "other") as FreehandShape[];
    expect(drawn.length).toBeLessThanOrEqual(1);
    return { shape: drawn[0], labels, selected: doc.getSelection().ids };
  }

  it("selects as `selectOnCommit` says, or else as the tool adjusts the selection, and keeps to the page's edges", () => {
    const outcomes = new Set<string>();
    fc.assert(
      fc.property(
        fc.record({
          adjustsSelection: anyFlag,
          selectOnCommit: anyFlag,
          list: fc.constantFrom<(readonly string[] | undefined)[]>(undefined, [], ["pen"]),
          boundsPolicy: fc.constantFrom<(BoundsPolicy | undefined)[]>(undefined, "constrain", "reject", "allow"),
          dotOnTap: anyFlag,
          closed: anyFlag,
          isTap: fc.boolean(),
          x: fc.integer({ min: -10, max: 80 }),
          y: fc.integer({ min: -10, max: 80 }),
        }),
        ({ adjustsSelection, selectOnCommit, list, boundsPolicy, dotOnTap, closed, isTap, x, y }) => {
          const tool = createFreehandTool({ id: "pen", adjustsSelection, selectOnCommit, dotOnTap, closed });
          const from = { x, y };
          const { shape, labels, selected } = draw({ tool, list, boundsPolicy }, from, isTap ? from : { x: x + 30, y: y + 20 });

          // (the stroke has three points, and is 2 wide on each side)
          const isDrawn = !isTap || (!!dotOnTap && !closed);
          const isOut = x < 2 || y < 2;
          const isCommitted = isDrawn && !(isOut && boundsPolicy === "reject");
          expect(!!shape).toBe(isCommitted);
          expect(labels).toEqual(isCommitted ? [isTap ? "Dot" : "Draw"] : []);

          const adjusts = !!adjustsSelection || (list?.includes("pen") ?? false);
          const isSelected = isCommitted && (selectOnCommit ?? adjusts);
          expect(selected).toEqual([isSelected ? shape!.id : "other"]);

          if (shape) {
            const by = boundsPolicy === "allow" ? { x: 0, y: 0 } : { x: Math.max(2 - x, 0), y: Math.max(2 - y, 0) };
            expect(shape.points[0]!.x).toBeCloseTo(x + by.x, 6);
            expect(shape.points[0]!.y).toBeCloseTo(y + by.y, 6);
            expect(shape.closed).toBe(!!closed);
          }
          outcomes.add(`${isTap ? "tap" : "stroke"} ${isCommitted ? "kept" : "gone"} ${isSelected ? "selected" : "left"}`);
        }
      ),
      { numRuns: 600 }
    );
    // (the property saw every case)
    expect([...outcomes].sort()).toEqual(["stroke gone left", "stroke kept left", "stroke kept selected", "tap gone left", "tap kept left", "tap kept selected"]);
  });

  it("leaves a dot where a pen of `dotOnTap` was tapped, as wide as it is painted, hit and saved", () => {
    fc.assert(
      fc.property(
        fc.record({ x: fc.integer({ min: 20, max: 120 }), y: fc.integer({ min: 20, max: 120 }) }),
        fc.double({ min: 0.5, max: 30, noNaN: true }),
        fc.constantFrom<PointerType[]>("mouse", "pen"),
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        (at, strokeWidth, pointerType, angle) => {
          const { shape, labels } = draw({ tool: createFreehandTool({ dotOnTap: true }), strokeWidth }, at, at, pointerType);
          expect(labels).toEqual(["Dot"]);
          expect(shape).toMatchObject({ type: "freehand", points: [at], closed: false });
          expect(freehandModel.validate(shape)).toBe(true);
          const half = strokeWidth / 2;

          const { x, y, width, height } = freehandModel.getAABB(shape!);
          [x - at.x + half, y - at.y + half, width - strokeWidth, height - strokeWidth].forEach((off) => expect(Math.abs(off)).toBeLessThan(EPSILON));

          const painted = paintedBy(shape!);
          expect(painted.map(({ op }) => op)).toEqual(["fill"]);
          const points = painted[0]!.parts.flat();
          for (const point of points) expect(Math.abs(Math.hypot(point.x - at.x, point.y - at.y) - half)).toBeLessThan(EPSILON);

          const isHitAt = (distance: number): boolean =>
            freehandModel.hitTest(shape!, { x: at.x + distance * Math.cos(angle), y: at.y + distance * Math.sin(angle) }, 0).hit;
          expect([0, half * 0.99, half * 1.01 + EPSILON].map(isHitAt)).toEqual([true, true, false]);

          for (const again of reloaded(shape!)) expect(again).toEqual(asSaved(shape!));
        }
      )
    );
  });

  it("is none for a tap with `freehandTool`, and with a pen that does not ask for a dot or goes back to its start", () => {
    fc.assert(
      fc.property(
        fc.record({ x: fc.integer({ min: 0, max: 120 }), y: fc.integer({ min: 0, max: 120 }) }),
        fc.constantFrom<ToolDef[]>(freehandTool, createFreehandTool(), createFreehandTool({ closed: true, dotOnTap: true })),
        (at, tool) => {
          expect(draw({ tool }, at, at)).toEqual({ shape: undefined, labels: [], selected: ["other"] });
        }
      )
    );
  });

  it("commits once for any press of a pen of `dotOnTap`: a dot until a point has moved, also one between events or left again", () => {
    // (steps about the 2 CSS pixels a move takes, also out and back to where the press was)
    const anyStep = fc.record({ x: fc.integer({ min: -4, max: 4 }), y: fc.integer({ min: -4, max: 4 }) });
    const kinds = new Set<string>();
    fc.assert(
      fc.property(
        fc.array(fc.array(anyStep, { minLength: 1, maxLength: 3 }), { maxLength: 3 }),
        anyStep,
        fc.constantFrom(0.5, 1, 4),
        (moves, end, scale) => {
          const commit = vi.fn<ToolContext["commit"]>();
          const ctx = { scale, style: {}, commit, preview: () => {} } as unknown as ToolContext;
          const at = (point: Point): ToolPointerEvent => ({ point, coalesced: [], pressure: 0.5, pointerType: "mouse", modifiers: { shift: false, ctrl: false, alt: false }, clickCount: 1 });
          const gesture = createFreehandTool({ dotOnTap: true }).begin!(ctx, at({ x: 0, y: 0 }))!;
          for (const batch of moves) gesture.move!({ ...at(batch.at(-1)!), coalesced: batch.map((point) => ({ point, pressure: 0.5 })) });
          expect(gesture.up(at(end))).toBe("done");

          const isMoved = [...moves.flat(), end].some(({ x, y }) => Math.hypot(x, y) * scale >= 2);
          expect(commit.mock.calls.map(([, label]) => label)).toEqual([isMoved ? "Draw" : "Dot"]);
          expect((commit.mock.calls[0]![0] as FreehandShape).points.length > 1).toBe(isMoved);
          kinds.add(isMoved ? "stroke" : "dot");
        }
      )
    );
    expect([...kinds].sort()).toEqual(["dot", "stroke"]);
  });

  it("has the defaults of `freehandTool`, and what it is given in their place", () => {
    const { begin: _begin, ...own } = createFreehandTool();
    const { begin: _other, ...builtIn } = freehandTool;
    expect(own).toEqual(builtIn);
    const options = { id: "quill", label: "Quill", shortcut: "Q", cursor: selectTool().cursor!, adjustsSelection: true, selectOnCommit: false, styleOverride: { stroke: "#000" } };
    expect(createFreehandTool(options)).toMatchObject({ ...options, shapeType: "freehand" });
  });
});

// =============================================================================
// 2. THE ORDER A TEXT IS PAINTED IN
// =============================================================================

describe("the paintOrder of a text", () => {
  const anyText = fc
    .record({
      shape: anyOfType.text,
      fill: fc.constantFrom("#123456", undefined, "none"),
      stroke: fc.constantFrom("#fff", undefined, "none"),
      strokeWidth: fc.double({ min: 0, max: 20, noNaN: true }),
    })
    .map(({ shape, ...style }): TextShape => ({ ...shape, style: { ...shape.style, ...style } }));
  const ordered = (shape: TextShape, paintOrder?: "fill-stroke" | "stroke-fill"): TextShape => ({ ...shape, style: { ...shape.style, paintOrder } });
  const isLetters = ({ op }: Painted): boolean => op.endsWith("Text");
  /** What is seen of a call: a fill does not have the width that a stroke before it set. */
  const seen = ({ op, text, parts, state }: Painted): unknown => [
    op,
    text,
    parts,
    state.font,
    state.textAlign,
    state.globalAlpha,
    ...(op.startsWith("fill") ? [state.fillStyle] : [state.strokeStyle, state.lineWidth, state.lineJoin]),
  ];
  const sorted = (ops: readonly string[], first: string): readonly string[] => [...ops.filter((op) => op === first), ...ops.filter((op) => op !== first)];

  /** Counts what is measured. A layout that is done again would measure again. */
  function counter() {
    let count = 0;
    const measure: TextMeasurer = { measureWidth: (text, font) => (count++, halfWide.measureWidth(text, font)) };
    return { measure, count: () => count };
  }

  it("changes when the stroke is painted, and nothing else, on a canvas", () => {
    let both = 0;
    fc.assert(
      fc.property(anyText, (shape) => {
        const [plain, over, under] = [undefined, "fill-stroke" as const, "stroke-fill" as const].map((order) => paintedBy(ordered(shape, order), { measure: halfWide }));
        expect(over).toEqual(plain);
        const ops = plain!.filter(isLetters).map(({ op }) => op);
        expect(ops).toEqual(sorted(ops, "fillText"));
        expect(under!.filter(isLetters).map(({ op }) => op)).toEqual(sorted(ops, "strokeText"));
        // the box behind the letters stays first, and the same calls are made
        const boxes = plain!.filter((call) => !isLetters(call));
        expect(under!.slice(0, boxes.length)).toEqual(boxes);
        for (const op of ["fillText", "strokeText"]) {
          expect(under!.filter((call) => call.op === op).map(seen)).toEqual(plain!.filter((call) => call.op === op).map(seen));
        }
        if (new Set(ops).size === 2) both++;
      }),
      { numRuns: 300 }
    );
    expect(both).toBeGreaterThan(20);
  });

  it("is the same in an SVG", () => {
    /** The elements of letters, as they are written one after the other. */
    const lettersIn = (svg: string): readonly string[] => svg.match(/<text [^>]*>[^<]*<\/text>/g) ?? [];
    const isStroke = (element: string): boolean => element.includes(' fill="none" stroke="');
    fc.assert(
      fc.property(anyText, (shape) => {
        const [plain, over, under] = [undefined, "fill-stroke" as const, "stroke-fill" as const].map((order) => toSVG([ordered(shape, order)], schema, { measure: halfWide }));
        expect(over).toBe(plain);
        const letters = lettersIn(plain!);
        const fills = letters.filter((element) => !isStroke(element));
        const strokes = letters.filter(isStroke);
        expect(letters).toEqual([...fills, ...strokes]);
        expect(lettersIn(under!)).toEqual([...strokes, ...fills]);
        expect(under!.replace(/<text [^>]*>[^<]*<\/text>/g, "")).toBe(plain!.replace(/<text [^>]*>[^<]*<\/text>/g, ""));
      }),
      { numRuns: 300 }
    );
  });

  it("needs one layout", () => {
    fc.assert(
      fc.property(anyText, (shape) => {
        const once = counter();
        layoutOf({ ...shape }, once.measure);
        expect(once.count()).toBeGreaterThan(0);
        const painted = counter();
        textPainter.render(fakeCanvas().ctx, ordered(shape, "stroke-fill"), { scale: 1, dpr: 1, styleMode: "normal", measure: painted.measure });
        expect(painted.count()).toBe(once.count());
        const written = counter();
        toSVG([ordered(shape, "stroke-fill")], schema, { measure: written.measure });
        expect(written.count()).toBe(once.count());
      })
    );
  });

  it("leaves the halo in the bounds, and is saved", () => {
    fc.assert(
      fc.property(anyText, fc.constantFrom("fill-stroke" as const, "stroke-fill" as const), (text, paintOrder) => {
        const shape = ordered(text, paintOrder);
        const { stroke, strokeWidth = 0 } = shape.style;
        const halo = stroke && stroke !== "none" ? strokeWidth : 0;
        const { box } = layoutOf(shape, halfWide);
        const inner = getBoxBounds({ ...box, width: box.width + halo, height: box.height + halo });
        const outer = textModel.getAABB(shape, halfWide);
        expect(outer.x).toBeLessThanOrEqual(inner.x + EPSILON);
        expect(outer.y).toBeLessThanOrEqual(inner.y + EPSILON);
        expect(outer.x + outer.width).toBeGreaterThanOrEqual(inner.x + inner.width - EPSILON);
        expect(outer.y + outer.height).toBeGreaterThanOrEqual(inner.y + inner.height - EPSILON);

        for (const again of reloaded(shape)) {
          expect(again).toEqual(asSaved(shape));
          expect((again as TextShape).style.paintOrder).toBe(paintOrder);
        }
      })
    );
  });
});

// =============================================================================
// 3. A BOX WITH LIMITS
// =============================================================================

describe("transformBoxConstrained", () => {
  const anySide = fc.double({ min: 1, max: 500, noNaN: true });
  const anyBox: fc.Arbitrary<OrientedBox> = fc
    .record({ at: anyPoint, width: anySide, height: anySide, rotation: anyAngle })
    .map(({ at, ...rest }) => ({ cx: at.x, cy: at.y, ...rest }));
  const anyLimit = fc.option(fc.double({ min: 0, max: 700, noNaN: true }), { nil: undefined });
  const anyConstraints: fc.Arbitrary<BoxTransformConstraints> = fc.record({
    lockAspect: fc.constantFrom(undefined, false, true),
    minWidth: anyLimit,
    maxWidth: anyLimit,
    minHeight: anyLimit,
    maxHeight: anyLimit,
  });
  const anyFactor = fc.double({ min: -3, max: 4, noNaN: true });

  interface Drag {
    readonly dirX: number;
    readonly dirY: number;
    /** Alt: about the middle. */
    readonly isCentered: boolean;
    readonly sx: number;
    readonly sy: number;
  }
  /** One of the eight handles, and how far it is dragged. Below 0 it is past the opposite one. */
  const anyDrag: fc.Arbitrary<Drag> = fc
    .record({
      dir: fc.constantFrom(...[-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => [x, y] as const)).filter(([x, y]) => x || y)),
      isCentered: fc.boolean(),
      sx: anyFactor,
      sy: anyFactor,
    })
    // (a side that changes by hardly more than rounding is neither the same nor another one)
    .filter(({ sx, sy }) => [sx, sy].every((factor) => factor === 1 || Math.abs(factor - 1) > 1e-4))
    .map(({ dir: [dirX, dirY], isCentered, sx, sy }) => ({ dirX, dirY, isCentered, sx: dirX ? sx : 1, sy: dirY ? sy : 1 }));

  /** A point of the box, by its sides: (-1, -1) is the top left corner before it is turned. */
  const pointOf = ({ cx, cy, width, height, rotation }: OrientedBox, u: number, v: number): Point =>
    rotatePoint({ x: cx + (u * width) / 2, y: cy + (v * height) / 2 }, { x: cx, y: cy }, rotation);
  /** What the select tool gives a shape for such a drag. */
  const resizeOf = (box: OrientedBox, { dirX, dirY, isCentered, sx, sy }: Drag): Extract<TransformOp, { kind: "resizeOBB" }> => {
    const [u, v] = isCentered ? [0, 0] : [dirX * (sx - 1), dirY * (sy - 1)];
    const { x: cx, y: cy } = pointOf(box, u, v);
    return { kind: "resizeOBB", box: { ...box, cx, cy, width: box.width * Math.abs(sx), height: box.height * Math.abs(sy) }, flipX: sx < 0, flipY: sy < 0 };
  };
  const anyOp: fc.Arbitrary<Exclude<TransformOp, { kind: "resizeOBB" }>> = fc.oneof(
    fc.record({ kind: fc.constant("translate" as const), dx: anyFactor, dy: anyFactor }),
    fc.record({ kind: fc.constant("rotate" as const), origin: anyPoint, deltaRad: anyAngle }),
    fc.record({ kind: fc.constant("scale" as const), origin: anyPoint, sx: anyFactor, sy: anyFactor })
  );

  /** At most rounding above or below. */
  const expectNear = (actual: number, expected: number, epsilon = EPSILON): void =>
    expect(Math.abs(actual - expected), `${actual} is not ${expected}`).toBeLessThanOrEqual(epsilon);

  /** The least and the most a side may be: where they contradict each other, the least. */
  const rangeOf = (min = 0, max = Infinity): readonly [number, number] => [Math.max(min, EPSILON), Math.max(min, max, EPSILON)];

  /** What holds for every box that has limits. */
  function expectLimited(box: OrientedBox, next: OrientedBox, { lockAspect, minWidth = 0, maxWidth = Infinity, minHeight = 0, maxHeight = Infinity }: BoxTransformConstraints): void {
    expect(Object.values(next).every(Number.isFinite), JSON.stringify(next)).toBe(true);
    expect(Math.min(next.width, next.height)).toBeGreaterThan(0);
    const isIn = (value: number, [min, max]: readonly [number, number]): void => {
      expect(value).toBeGreaterThanOrEqual(min * (1 - 1e-9));
      expect(value).toBeLessThanOrEqual(max * (1 + 1e-9));
    };
    if (!lockAspect) {
      isIn(next.width, rangeOf(minWidth, maxWidth));
      isIn(next.height, rangeOf(minHeight, maxHeight));
      return;
    }
    const ratio = box.width / box.height;
    expectNear(next.width / next.height, ratio, EPSILON * Math.max(1, ratio));
    const least = Math.max(minWidth / box.width, minHeight / box.height, EPSILON);
    const most = Math.min(maxWidth / box.width, maxHeight / box.height);
    // (one factor cannot keep to limits that contradict each other: then the lower ones hold)
    isIn(next.width / box.width, [least, Math.max(least, most)]);
  }

  it("resizes within the limits, and what the drag leaves in place stays there", () => {
    let flipped = 0;
    fc.assert(
      fc.property(anyBox, anyDrag, anyConstraints, (box, drag, constraints) => {
        const op = resizeOf(box, drag);
        const next = transformBoxConstrained(box, op, constraints);
        expect(next.rotation).toBe(box.rotation);
        const isFree = !constraints.lockAspect && Object.values(constraints).every((value) => value === undefined || value === false);
        if (isFree) {
          expect(next).toEqual(op.box);
          return;
        }
        expectLimited(box, next, constraints);

        // (a side that is as long as it was grows on both of its ends)
        const u = drag.isCentered || drag.sx === 1 ? 0 : -drag.dirX;
        const v = drag.isCentered || drag.sy === 1 ? 0 : -drag.dirY;
        const before = pointOf(box, u, v);
        const after = pointOf(next, u, v);
        expectNear(after.x, before.x);
        expectNear(after.y, before.y);
        if (op.flipX || op.flipY) flipped++;
      }),
      { numRuns: 2000 }
    );
    expect(flipped).toBeGreaterThan(100);
  });

  it("gives the box that was asked for where the limits allow it", () => {
    fc.assert(
      fc.property(anyBox, anyDrag, (box, drag) => {
        const op = resizeOf(box, { ...drag, sx: Math.abs(drag.sx) + 0.01, sy: Math.abs(drag.sy) + 0.01, ...(!drag.dirX && { sx: 1 }), ...(!drag.dirY && { sy: 1 }) });
        const next = transformBoxConstrained(box, op, { minWidth: 1e-3, maxWidth: 1e4, minHeight: 1e-3, maxHeight: 1e4 });
        for (const name of ["cx", "cy", "width", "height"] as const) expectNear(next[name], op.box[name]);
      })
    );
  });

  it("goes by the side that changed most where the proportions are kept", () => {
    const box = { cx: 50, cy: 25, width: 100, height: 50, rotation: 0 };
    const to = (dirX: number, dirY: number, sx: number, sy: number, constraints: BoxTransformConstraints = {}): OrientedBox =>
      transformBoxConstrained(box, resizeOf(box, { dirX, dirY, isCentered: false, sx, sy }), { lockAspect: true, ...constraints });
    // the corner, the right edge, the bottom edge
    expect(to(1, 1, 2, 1.5)).toEqual({ cx: 100, cy: 50, width: 200, height: 100, rotation: 0 });
    expect(to(1, 1, 1.5, 0.5)).toEqual({ cx: 25, cy: 12.5, width: 50, height: 25, rotation: 0 });
    expect(to(1, 0, 2, 1)).toEqual({ cx: 100, cy: 25, width: 200, height: 100, rotation: 0 });
    expect(to(0, 1, 1, 2)).toEqual({ cx: 50, cy: 50, width: 200, height: 100, rotation: 0 });
    // past the opposite handle, and down to nothing: as small as it may be
    for (const sx of [-2, 0]) expect(to(1, 1, sx, 3, { minWidth: 20 })).toEqual({ cx: 10, cy: 5, width: 20, height: 10, rotation: 0 });
    // the nearest limit of the two sides holds, and of limits that contradict each other the lower one
    expect(to(1, 1, 9, 9, { maxWidth: 400, maxHeight: 100 })).toMatchObject({ width: 200, height: 100 });
    expect(to(1, 1, 9, 9, { minWidth: 300, maxHeight: 100 })).toMatchObject({ width: 300, height: 150 });
  });

  it("scales within the limits, and the middle and the angle go where `transformBox` puts them", () => {
    fc.assert(
      fc.property(anyBox, anyPoint, anyFactor, anyFactor, anyConstraints, (box, origin, sx, sy, constraints) => {
        const op = { kind: "scale", origin, sx, sy } as const;
        const next = transformBoxConstrained(box, op, constraints);
        const free = transformBox(box, op);
        const { cx, cy, rotation } = free;
        expect(next).toMatchObject({ cx, cy, rotation });
        if (Object.values(constraints).some((value) => value !== undefined && value !== false)) expectLimited(box, next, constraints);
        else expect(next).toEqual(free);
      }),
      { numRuns: 1000 }
    );
    // turned or not, one factor for both sides is that factor
    fc.assert(
      fc.property(anyBox, anyPoint, fc.double({ min: 0.1, max: 4, noNaN: true }), fc.constantFrom(1, -1), (box, origin, factor, sign) => {
        const { width, height } = transformBoxConstrained(box, { kind: "scale", origin, sx: factor, sy: factor * sign }, { lockAspect: true });
        expectNear(width, box.width * factor);
        expectNear(height, box.height * factor);
      })
    );
  });

  it("is `transformBox` without limits, and for a change that keeps the size", () => {
    fc.assert(
      fc.property(anyBox, anyOp, anyDrag, anyConstraints, (box, op, drag, constraints) => {
        for (const free of [undefined, {}, { lockAspect: false }, { minWidth: undefined, maxHeight: undefined }]) {
          for (const one of [op, resizeOf(box, drag)]) expect(transformBoxConstrained(box, one, free)).toEqual(transformBox(box, one));
        }
        if (op.kind !== "scale") expect(transformBoxConstrained(box, op, constraints)).toEqual(transformBox(box, op));
      }),
      { numRuns: 500 }
    );
  });

  it("gives a box also for one without a width or a height", () => {
    fc.assert(
      fc.property(anyBox, anyConstraints, fc.boolean(), fc.boolean(), fc.double({ min: 0, max: 100, noNaN: true }), (some, constraints, isFlat, isThin, side) => {
        const box = { ...some, ...(isFlat && { height: 0 }), ...(isThin && { width: 0 }) };
        // (with one limit at least, or it is `transformBox`)
        const limits = { ...constraints, minWidth: constraints.minWidth ?? 0 };
        const ops: TransformOp[] = [
          { kind: "scale", origin: { x: 0, y: 0 }, sx: 0, sy: 2 },
          { kind: "resizeOBB", box: { ...box, width: side, height: side }, flipX: false, flipY: true },
        ];
        // (without a length there are no proportions to keep)
        for (const op of ops) expectLimited(box, transformBoxConstrained(box, op, limits), { ...limits, lockAspect: limits.lockAspect && !isFlat && !isThin });
      })
    );
  });

  it("takes a middle that is off by rounding for one that stays", () => {
    const box = { cx: 100, cy: 100, width: 100, height: 100, rotation: 1 };
    const op = { kind: "resizeOBB", box: { ...box, cx: 100 + 1e-12, cy: 100 - 1e-12, width: 300, height: 300 }, flipX: false, flipY: false } as const;
    expect(transformBoxConstrained(box, op, { maxWidth: 200 })).toEqual({ ...box, width: 200, height: 300 });
  });
});
