import { describe, expect, it } from "vitest";
import type { LineShape, Point } from "../contracts";
import { createLine, lineShape } from "../shapes/line";
import { NO_KEYS, type Painted, paintedBy } from "../shapes/__tests__/harness";

const line = (more: Partial<LineShape> = {}): LineShape =>
  createLine({ start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, style: { fill: "#f00", stroke: "#000", strokeWidth: 2 }, ...more });
const drag = (shape: LineShape, handle: string, x: number, y: number, shift = false): LineShape => lineShape.applyHandle!(shape, handle, { x, y }, { ...NO_KEYS, shift });
const handle = (shape: LineShape, id: string) => lineShape.getHandles!(shape, "select").find((one) => one.id === id)!;
const rounded = ({ x, y }: Point): number[] => [x, y].map((value) => Number(value.toFixed(3)) + 0);

describe("a line's handles", () => {
  it("are its ends and its middle, and there is no box", () => {
    expect(lineShape.capabilities).toMatchObject({ boxHandles: false });
    expect(lineShape.getHandles!(line(), "select")).toEqual([
      { id: "start", point: { x: 0, y: 0 }, kind: "vertex" },
      { id: "end", point: { x: 100, y: 0 }, kind: "vertex" },
      { id: "control", point: { x: 50, y: 0 }, kind: "midpoint" },
    ]);
  });

  it("move an end, in steps of 15 degrees with Shift", () => {
    expect(drag(line(), "end", 60, 70)).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 60, y: 70 } });
    expect(drag(line(), "start", 10, 20)).toMatchObject({ start: { x: 10, y: 20 }, end: { x: 100, y: 0 } });
    expect(rounded(drag(line(), "end", 70, 74, true).end)).toEqual(rounded({ x: Math.hypot(70, 74) / Math.SQRT2, y: Math.hypot(70, 74) / Math.SQRT2 }));
    expect(rounded(drag(line(), "start", 0, 3, true).start)).toEqual([100 - Math.hypot(100, 3), 0].map((value) => Number(value.toFixed(3))));
  });

  it("bend it so that the curve goes through the pointer, and make it straight again", () => {
    const bent = drag(line(), "control", 50, 30);
    expect(bent.control).toEqual({ x: 50, y: 60 });
    expect(handle(bent, "control")).toEqual({ id: "control", point: { x: 50, y: 30 }, kind: "control" });
    // the curve is there, and nowhere on the old line
    expect(lineShape.hitTest(bent, { x: 50, y: 30 }, 0)).toEqual({ hit: true, part: "stroke" });
    expect(lineShape.hitTest(bent, { x: 50, y: 0 }, 0).hit).toBe(false);
    expect(lineShape.getOBB(bent)).toEqual({ cx: 50, cy: 15, width: 100, height: 30, rotation: 0 });
    const straight = lineShape.deleteHandle!(bent, "control")!;
    expect(straight).toEqual({ ...line(), id: bent.id });
    expect("control" in straight).toBe(false);
  });

  it("cannot be deleted at the ends, nor where there is no bend", () => {
    for (const id of ["start", "end", "nonsense"]) expect(lineShape.deleteHandle!(drag(line(), "control", 1, 2), id)).toBeNull();
    expect(lineShape.deleteHandle!(line(), "control")).toBeNull();
    const shape = line();
    expect(drag(shape, "nonsense", 1, 2)).toBe(shape);
  });
});

describe("a line's heads", () => {
  const partsOf = (painted: Painted) => painted.parts.map((part) => part.map(rounded));

  it("are two sides at the tip, in the line's own stroke", () => {
    const painted = paintedBy(line({ endHead: "arrow" }));
    expect(painted).toHaveLength(1);
    const [shaft, head] = partsOf(painted[0]!);
    const back = Number((100 - 12 * Math.cos(Math.PI / 6)).toFixed(3));
    expect(shaft).toEqual([[0, 0], [100, 0]]);
    expect(head).toEqual([[back, -6], [100, 0], [back, 6]]);
    expect(painted[0]!.state).toMatchObject({ lineCap: "round", lineJoin: "round" });
    expect(partsOf(paintedBy(line({ startHead: "arrow", endHead: "arrow" }))[0]!)).toHaveLength(3);
    expect(partsOf(paintedBy(line())[0]!)).toHaveLength(1);
  });

  it("follow the bend, and a bend that lies on the tip says nothing", () => {
    const headAt = (control: Point): number[] => {
      const [side, tip, other] = paintedBy(line({ endHead: "arrow", control }))[0]!.parts[1]!;
      return rounded({ x: (side!.x + other!.x) / 2 - tip!.x, y: (side!.y + other!.y) / 2 - tip!.y });
    };
    const back = Number((12 * Math.cos(Math.PI / 6)).toFixed(3));
    expect(headAt({ x: 100, y: 80 })).toEqual([0, back]);
    expect(headAt({ x: 100, y: 0 })).toEqual([-back, 0]);
  });

  it("are not dashed", () => {
    const [shaft, heads] = paintedBy(line({ endHead: "arrow", style: { stroke: "#000", strokeDash: [6, 3] } }));
    expect(shaft!.state.dash).toEqual([6, 3]);
    expect(heads!.state.dash).toEqual([]);
    expect(heads!.parts).toHaveLength(1);
  });

  it("are hit, are in the bounds and stay out of the box", () => {
    const arrow = line({ endHead: "arrow" });
    expect(lineShape.hitTest(arrow, { x: 91, y: 5 }, 0.5).hit).toBe(true);
    expect(lineShape.hitTest(line(), { x: 91, y: 5 }, 0.5).hit).toBe(false);
    expect(lineShape.getAABB(arrow)).toMatchObject({ x: -1, width: 102 });
    expect(lineShape.getAABB(arrow).height).toBeCloseTo(14);
    expect(lineShape.getOBB(arrow)).toMatchObject({ width: 100, height: 0 });
  });

  it("are no longer than half of a short line, and gone where it has no length", () => {
    const heads = (length: number) => paintedBy(line({ endHead: "arrow", end: { x: length, y: 0 } }))[0]!.parts;
    expect(Math.hypot(heads(10)[1]![0]!.x - 10, heads(10)[1]![0]!.y)).toBeCloseTo(5);
    expect(heads(0)).toHaveLength(1);
  });
});

describe("a line", () => {
  it("is never filled, and is hit along its stroke only", () => {
    const bent = line({ control: { x: 50, y: 100 } });
    expect(paintedBy(bent).map(({ op }) => op)).toEqual(["stroke"]);
    expect(lineShape.hitTest(bent, { x: 50, y: 25 }, 0).hit).toBe(false);
    expect(lineShape.hitTest(line(), { x: 50, y: 4 }, 3)).toEqual({ hit: true, part: "stroke" });
  });

  it("is resized with its box, and mirrored with it", () => {
    const shape = line({ end: { x: 100, y: 50 }, control: { x: 50, y: 0 } });
    const box = { cx: 100, cy: 50, width: 200, height: 100, rotation: 0 };
    expect(lineShape.applyTransform(shape, { kind: "resizeOBB", box, flipX: true, flipY: false })).toMatchObject({ start: { x: 200, y: 0 }, end: { x: 0, y: 100 }, control: { x: 100, y: 0 } });
    // one without height keeps its place on the axis it has none on
    expect(lineShape.applyTransform(line(), { kind: "resizeOBB", box, flipX: false, flipY: false })).toMatchObject({ start: { x: 0, y: 50 }, end: { x: 200, y: 50 } });
  });
});
