// @vitest-environment jsdom
/**
 * The ring, halo, spotlight and sweep presets: each draws over the run and is
 * gone at its end; halo takes `fill`; spotlight dims once for all its shapes.
 */

import { describe, expect, test } from "vitest";
import type { PingEffect } from "../../drivers/render-driver";
import {
  getActivationAnimationRenderer,
  getActivationLayerRenderer,
} from "../activation-animation";
import { pingCalls } from "./driver-harness";
import { createRecordingContext, drawCalls } from "./recording-ctx";

const BOUNDS = { x: 40, y: 30, width: 120, height: 24 };
const COLOR: [number, number, number] = [0, 107, 125];

/** Does the preset draw anything at t, with its own renderer? */
function draws(type: string, t: number): boolean {
  const { ctx, log } = createRecordingContext();
  getActivationAnimationRenderer(type)(ctx, {
    t,
    ...BOUNDS,
    color: COLOR,
    scale: 1,
  });
  return drawCalls(log).length > 0;
}

describe("new presets draw over their run and clear at the end", () => {
  // Spotlight fades in over its first 20 %, so its first frame is empty.
  const cases: Array<[string, boolean]> = [
    ["ring", true],
    ["halo", true],
    ["spotlight", false],
    ["sweep", true],
  ];
  for (const [type, atStart] of cases) {
    test(type, () => {
      expect(draws(type, 0)).toBe(atStart);
      expect(draws(type, 0.5)).toBe(true);
      expect(draws(type, 1)).toBe(false);
    });
  }
});

describe("ring", () => {
  test("draws itself clockwise with a dash, then holds and fades", () => {
    const at = (t: number) => {
      const { ctx, log } = createRecordingContext();
      getActivationAnimationRenderer("ring")(ctx, {
        t,
        ...BOUNDS,
        color: COLOR,
        scale: 2,
      });
      return log;
    };
    // padded by 3 px at scale 2, perimeter 2 * (123 + 27)
    const per = 2 * (BOUNDS.width + 3 + BOUNDS.height + 3);
    const early = at(0.175); // half way through the draw phase
    const dash = early.find(([n]) => n === "setLineDash");
    expect(dash).toBeDefined();
    expect((dash![1] as number[])[1]).toBeCloseTo(per * 2, 3);
    expect(at(0.5).some(([n]) => n === "setLineDash")).toBe(false);
    const fading = at(0.875).find(([n]) => n === "set:strokeStyle");
    expect(fading![1]).toBe("rgba(0,107,125,0.475)");
  });
});

describe("halo", () => {
  test("fill and glow take `fill`, else the stroke colour", () => {
    const run = (fill?: [number, number, number]) => {
      const { ctx, log } = createRecordingContext();
      getActivationAnimationRenderer("halo")(ctx, {
        t: 0,
        ...BOUNDS,
        color: COLOR,
        fill,
        scale: 1,
      });
      return log;
    };
    const fillStyle = (log: ReturnType<typeof run>) =>
      log.find(([n]) => n === "set:fillStyle")![1] as string;
    expect(fillStyle(run([0, 221, 255]))).toBe("rgba(0,221,255,0.35)");
    expect(fillStyle(run())).toBe("rgba(0,107,125,0.35)");
    // the outline stays in the stroke colour either way
    const stroke = run([0, 221, 255]).find(
      ([n, v]) => n === "set:strokeStyle" && typeof v === "string",
    );
    expect(stroke![1]).toBe("rgba(0,107,125,0.7)");
  });
});

describe("spotlight", () => {
  const effect = (id: string, startTime = 0): PingEffect => ({
    shapeId: id,
    startTime,
    duration: 1000,
    color: COLOR,
    type: "spotlight",
  });
  const shapes = [
    { id: "a", x: 10, y: 10, width: 50, height: 20 },
    { id: "b", x: 100, y: 80, width: 60, height: 20 },
    { id: "c", x: 20, y: 150, width: 40, height: 20 },
  ];

  test("has a layer renderer", () => {
    expect(getActivationLayerRenderer("spotlight")).toBeDefined();
    expect(getActivationLayerRenderer("ring")).toBeUndefined();
  });

  test("one dim pass for all shapes, not one per shape", () => {
    const calls = pingCalls({
      shapes,
      effects: shapes.map((s) => ({
        ...effect(s.id),
        run: { id: 1, startTime: 0, duration: 1000 },
      })),
      now: 500,
      lead: 400,
      canvas: { width: 400, height: 300 },
    });
    const dims = calls.filter(
      ([n, v]) =>
        n === "set:fillStyle" && String(v).startsWith("rgba(8,10,16"),
    );
    expect(dims).toHaveLength(1);
    // the canvas rect, then one cut-out per shape, filled once, even-odd
    const rects = calls.filter(([n]) => n === "rect");
    expect(rects).toHaveLength(1 + shapes.length);
    expect(rects[0]).toEqual(["rect", 0, 0, 400, 300]);
    expect(calls.filter(([n]) => n === "fill")).toEqual([["fill", "evenodd"]]);
    // each shape still gets its own outline
    expect(calls.filter(([n]) => n === "strokeRect")).toHaveLength(3);
  });

  test("the cut-outs are padded by 4 px over the shape's bounds", () => {
    const calls = pingCalls({
      shapes: [shapes[0]!],
      effects: [effect("a")],
      now: 500,
      lead: 400,
    });
    const rects = calls.filter(([n]) => n === "rect");
    expect(rects[1]).toEqual(["rect", 6, 6, 58, 28]);
  });

  const dimCount = (calls: ReturnType<typeof pingCalls>) =>
    calls.filter(
      ([n, v]) => n === "set:fillStyle" && String(v).startsWith("rgba(8,10,16"),
    ).length;

  test("three single-id pings give one dim with all three cut out", () => {
    const calls = pingCalls({
      shapes,
      effects: [effect("a", 0), effect("b", 100), effect("c", 200)],
      now: 500,
      lead: 400,
    });
    expect(dimCount(calls)).toBe(1);
    expect(calls.filter(([n]) => n === "rect")).toHaveLength(1 + shapes.length);
  });

  test("a re-ping of one shape mid-sequence keeps one dim, all three cut out", () => {
    const run1 = { id: 1, startTime: 0, duration: 1300 };
    const run2 = { id: 2, startTime: 400, duration: 1000 };
    const effects: PingEffect[] = [
      { ...effect("a", 400), run: run2 }, // the re-ping replaced a's effect
      { ...effect("b", 150), run: run1 },
      { ...effect("c", 300), run: run1 },
    ];
    for (const now of [450, 1000, 1250]) {
      const calls = pingCalls({ shapes, effects, now, lead: 400 });
      expect(dimCount(calls)).toBe(1);
      expect(calls.filter(([n]) => n === "rect")).toHaveLength(1 + 3);
    }
    // once the first run has ended only the re-pinged shape is still lit
    const late = pingCalls({ shapes, effects, now: 1350, lead: 400 });
    expect(dimCount(late)).toBe(1);
    expect(late.filter(([n]) => n === "rect")).toHaveLength(1 + 1);
  });

  test("a finished run's shapes leave the dim, and the dim ends with the last run", () => {
    const effects: PingEffect[] = [
      { ...effect("a", 0), run: { id: 1, startTime: 0, duration: 1000 } },
      { ...effect("b", 800), run: { id: 2, startTime: 800, duration: 1000 } },
    ];
    const calls = pingCalls({ shapes, effects, now: 1200, lead: 400 });
    expect(dimCount(calls)).toBe(1);
    expect(calls.filter(([n]) => n === "rect")).toHaveLength(1 + 1);
    // b ends at 1800; the dim has faded out 360 ms later
    expect(dimCount(pingCalls({ shapes, effects, now: 2200, lead: 800 }))).toBe(0);
  });

  test("a run's dim keeps every shape's cut-out until the run ends", () => {
    const run = { id: 7, startTime: 0, duration: 1150 };
    const effects: PingEffect[] = [
      { ...effect("a", 0), run },
      { ...effect("b", 150), run },
    ];
    // at 1100 ms the first shape (0..1000) is done, the dim still holds both
    const calls = pingCalls({
      shapes: shapes.slice(0, 2),
      effects,
      now: 1100,
      lead: 400,
    });
    expect(calls.filter(([n]) => n === "rect")).toHaveLength(3);
    expect(calls.filter(([n]) => n === "strokeRect")).toHaveLength(1);
  });
});

describe("sweep", () => {
  test("the bar grows with t and sits under the shape", () => {
    const { ctx, log } = createRecordingContext();
    getActivationAnimationRenderer("sweep")(ctx, {
      t: 0.55,
      ...BOUNDS,
      color: COLOR,
      scale: 1,
    });
    const bar = log.find(([n]) => n === "fillRect")!;
    expect(bar).toEqual(["fillRect", 40, 30 + 24 + 2, 120, 2.5]);
  });
});
