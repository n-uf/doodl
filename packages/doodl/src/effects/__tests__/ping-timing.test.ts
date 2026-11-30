// @vitest-environment jsdom
/**
 * Several shapes in one `ping()`: the order they play in and when each starts,
 * and the quiet outline the others get under `timing: "lead"`.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../../doodl";
import type { PingEffect } from "../../drivers/render-driver";
import { planPing, readingOrder, type PingTarget } from "../ping-plan";
import { pingCalls } from "./driver-harness";
import { createRecordingContext } from "./recording-ctx";

function target(id: string, x: number, y: number): PingTarget {
  return { id, bounds: { x, y, width: 50, height: 16 } };
}

// A paragraph: two lines, the second line's shapes not exactly level.
const SCATTERED = [
  target("c", 200, 100),
  target("b", 120, 40),
  target("d", 20, 103), // 3 units lower than "c": same line, left of it
  target("a", 20, 38),
];

describe("reading order", () => {
  test("top to bottom, then left to right, with a little tolerance per line", () => {
    expect(readingOrder(SCATTERED).map((t) => t.id)).toEqual(["a", "b", "d", "c"]);
  });

  test("a clearly lower shape is the next line even when further left", () => {
    const order = readingOrder([target("low", 0, 200), target("high", 300, 10)]);
    expect(order.map((t) => t.id)).toEqual(["high", "low"]);
  });

  test("does not touch the input", () => {
    const input = [...SCATTERED];
    readingOrder(input);
    expect(input).toEqual(SCATTERED);
  });
});

describe("planPing", () => {
  test("together: everyone starts at 0, nobody is quiet", () => {
    expect(planPing(SCATTERED, { timing: "together" })).toEqual([
      { id: "a", delay: 0, quiet: false },
      { id: "b", delay: 0, quiet: false },
      { id: "d", delay: 0, quiet: false },
      { id: "c", delay: 0, quiet: false },
    ]);
  });

  test("is together by default", () => {
    expect(planPing(SCATTERED).every((p) => p.delay === 0 && !p.quiet)).toBe(true);
  });

  test("sequence: the nth starts at n * 150 ms by default", () => {
    expect(planPing(SCATTERED, { timing: "sequence" }).map((p) => p.delay)).toEqual([
      0, 150, 300, 450,
    ]);
  });

  test("sequence takes a stagger, 0 included", () => {
    expect(
      planPing(SCATTERED, { timing: "sequence", stagger: 80 }).map((p) => p.delay),
    ).toEqual([0, 80, 160, 240]);
    expect(
      planPing(SCATTERED, { timing: "sequence", stagger: 0 }).map((p) => p.delay),
    ).toEqual([0, 0, 0, 0]);
  });

  test("a bad stagger falls back to the default", () => {
    for (const stagger of [-5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        planPing(SCATTERED, { timing: "sequence", stagger }).map((p) => p.delay),
      ).toEqual([0, 150, 300, 450]);
    }
  });

  test("lead: the first leads, the others are quiet, all start at 0", () => {
    expect(planPing(SCATTERED, { timing: "lead" })).toEqual([
      { id: "a", delay: 0, quiet: false },
      { id: "b", delay: 0, quiet: true },
      { id: "d", delay: 0, quiet: true },
      { id: "c", delay: 0, quiet: true },
    ]);
  });

  test("order: given keeps the caller's order, so the caller's first leads", () => {
    const plan = planPing(SCATTERED, { timing: "lead", order: "given" });
    expect(plan.map((p) => p.id)).toEqual(["c", "b", "d", "a"]);
    expect(plan.map((p) => p.quiet)).toEqual([false, true, true, true]);
    expect(
      planPing(SCATTERED, { timing: "sequence", order: "given" }).map((p) => p.id),
    ).toEqual(["c", "b", "d", "a"]);
  });

  test("a single shape is the same in every timing", () => {
    const one = [target("a", 0, 0)];
    for (const timing of ["together", "sequence", "lead"] as const) {
      expect(planPing(one, { timing })).toEqual([{ id: "a", delay: 0, quiet: false }]);
    }
  });
});

describe("Doodl.ping with several ids", () => {
  let doodl: Doodl;
  let now = 5000;

  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const { ctx } = createRecordingContext();
    canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext;
    const shape = (id: string, x: number, y: number) => ({
      id,
      type: "rect",
      x,
      y,
      width: 50,
      height: 16,
      style: { stroke: "#000", strokeWidth: 1, fill: "none", opacity: 1 },
    });
    doodl = new Doodl(canvas, {
      readOnly: true,
      enablePing: true,
      initialState: {
        version: 1,
        shapes: [
          shape("c", 200, 100),
          shape("b", 120, 40),
          shape("a", 20, 38),
        ] as never,
      } as never,
    });
  });
  afterEach(() => {
    doodl.destroy();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // The effects live in the page view the Doodl drives.
  type ViewInternals = { _pings: Map<string, PingEffect>; _activePings(): PingEffect[] };
  const view = () => (doodl as unknown as { _view: ViewInternals })._view;
  const effects = (): PingEffect[] => Array.from(view()._pings.values());

  test("a string ping of a type without a layer starts now, is not quiet and has no run", () => {
    doodl.ping("a", { type: "ring" });
    expect(effects()).toEqual([
      expect.objectContaining({
        shapeId: "a",
        startTime: 5000,
        duration: 1200,
        type: "ring",
      }),
    ]);
    expect(effects()[0]!.quiet).toBeUndefined();
    expect(effects()[0]!.run).toBeUndefined();
  });

  test("together: all start now", () => {
    doodl.ping(["c", "a", "b"], { type: "ring", timing: "together" });
    expect(effects().map((e) => e.startTime)).toEqual([5000, 5000, 5000]);
  });

  test("sequence: each shape starts at its offset, in reading order", () => {
    doodl.ping(["c", "a", "b"], { type: "ring", timing: "sequence", stagger: 100 });
    const byId = Object.fromEntries(effects().map((e) => [e.shapeId, e.startTime]));
    expect(byId).toEqual({ a: 5000, b: 5100, c: 5200 });
  });

  test("sequence with order: given starts them as the caller listed", () => {
    doodl.ping(["c", "a", "b"], { type: "ring", timing: "sequence", order: "given" });
    const byId = Object.fromEntries(effects().map((e) => [e.shapeId, e.startTime]));
    expect(byId).toEqual({ c: 5000, a: 5150, b: 5300 });
  });

  test("lead: only the first is full, the others are quiet", () => {
    doodl.ping(["c", "a", "b"], { type: "halo", timing: "lead" });
    const quiet = Object.fromEntries(effects().map((e) => [e.shapeId, !!e.quiet]));
    expect(quiet).toEqual({ a: false, b: true, c: true });
  });

  test("ids that name no shape are skipped, duplicates collapse", () => {
    doodl.ping(["a", "nope", "a"], { type: "ring", timing: "sequence" });
    expect(effects().map((e) => e.shapeId)).toEqual(["a"]);
    doodl.ping(["nope"]);
    expect(effects()).toHaveLength(1);
  });

  test("any positive duration is kept; a bad one falls back to the default", () => {
    doodl.ping("a", { type: "ring", duration: 2400 });
    expect(effects()[0]!.duration).toBe(2400);
    doodl.ping("a", { type: "ring", duration: 333 });
    expect(effects()[0]!.duration).toBe(333);
    doodl.ping("a", { type: "ring", duration: 0 });
    expect(effects()[0]!.duration).toBe(1200);
  });

  test("spotlight shapes share one run that ends with the last shape", () => {
    doodl.ping(["a", "b", "c"], {
      type: "spotlight",
      timing: "sequence",
      duration: 1000,
    });
    const runs = new Set(effects().map((e) => e.run?.id));
    expect(runs.size).toBe(1);
    expect(effects()[0]!.run).toEqual(
      expect.objectContaining({ startTime: 5000, duration: 1300 }),
    );
    // after the first shape's own end the run, and its shapes, are still there
    now = 6100;
    expect(view()._activePings()).toHaveLength(3);
    now = 6300;
    expect(view()._activePings()).toHaveLength(0);
  });
});

describe("lead, drawn", () => {
  const shapes = [
    { id: "a", x: 10, y: 10, width: 50, height: 20 },
    { id: "b", x: 100, y: 10, width: 50, height: 20 },
  ];
  const effect = (id: string, quiet: boolean): PingEffect => ({
    shapeId: id,
    startTime: 0,
    duration: 1000,
    color: [0, 107, 125],
    type: "sweep",
    quiet: quiet || undefined,
  });

  test("the quiet shape draws a still, low-alpha outline, not the effect", () => {
    const calls = pingCalls({
      shapes,
      effects: [effect("a", false), effect("b", true)],
      now: 500,
    });
    // the leader sweeps (a filled bar), the other only strokes an outline
    expect(calls.filter(([n]) => n === "fillRect")).toHaveLength(2); // bar + glow tip
    const outline = calls.filter(([n]) => n === "strokeRect");
    expect(outline).toEqual([["strokeRect", 97, 7, 56, 26]]);
    const alpha = calls.find(
      ([n, v]) => n === "set:strokeStyle" && String(v).startsWith("rgba(0,107,125,0.38"),
    );
    expect(alpha).toBeDefined();
  });

  test("a quiet shape's outline fades in and out and has no motion", () => {
    const at = (now: number) =>
      pingCalls({ shapes, effects: [effect("b", true)], now }).filter(
        ([n]) => n === "strokeRect",
      );
    expect(at(0)).toHaveLength(0);
    expect(at(500)).toHaveLength(1);
    // the same box at every frame it shows: it never moves
    expect(at(250)).toEqual(at(500));
    expect(at(600)).toEqual(at(500));
    expect(at(999)).toHaveLength(0);
  });
});
