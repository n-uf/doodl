// @vitest-environment jsdom
/**
 * prefers-reduced-motion: `reducedMotion` (or the media query when it is not
 * given) holds an outline for the duration instead of any motion.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../../doodl";
import type { PingEffect } from "../../drivers/render-driver";
import { REDUCED_MOTION_HOLD_MS, resolveReducedMotion } from "../ping-plan";
import { pingCalls } from "./driver-harness";
import { createRecordingContext } from "./recording-ctx";

describe("resolveReducedMotion", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("the option wins, either way", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(resolveReducedMotion(false)).toBe(false);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(resolveReducedMotion(true)).toBe(true);
  });

  test("without the option it reads prefers-reduced-motion", () => {
    const query = vi.fn(() => ({ matches: true }));
    vi.stubGlobal("matchMedia", query);
    expect(resolveReducedMotion(undefined)).toBe(true);
    expect(query).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(resolveReducedMotion(undefined)).toBe(false);
  });

  test("with no matchMedia, or one that throws, it is motion", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(resolveReducedMotion(undefined)).toBe(false);
    vi.stubGlobal("matchMedia", () => {
      throw new Error("no");
    });
    expect(resolveReducedMotion(undefined)).toBe(false);
  });
});

describe("Doodl.ping with reduced motion", () => {
  let doodl: Doodl;

  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.spyOn(performance, "now").mockReturnValue(5000);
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
      initialState: {
        version: 1,
        shapes: [shape("a", 20, 38), shape("b", 120, 40), shape("c", 200, 100)],
      } as never,
    });
  });
  afterEach(() => {
    doodl.destroy();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // The effects live in the page view the Doodl drives.
  const effects = (): PingEffect[] =>
    Array.from(
      (
        doodl as unknown as { _view: { _pings: Map<string, PingEffect> } }
      )._view._pings.values(),
    );

  test("holds for 1200 ms whatever the preset's own default is", () => {
    doodl.ping("a", { type: "pulse", reducedMotion: true });
    expect(effects()[0]).toEqual(
      expect.objectContaining({ reduced: true, duration: REDUCED_MOTION_HOLD_MS }),
    );
  });

  test("holds for the duration the caller gave, any number", () => {
    doodl.ping("a", { type: "halo", reducedMotion: true, duration: 2750 });
    expect(effects()[0]!.duration).toBe(2750);
  });

  test("no stagger, no quiet shapes, no shared layer", () => {
    doodl.ping(["a", "b", "c"], {
      type: "spotlight",
      timing: "sequence",
      reducedMotion: true,
    });
    expect(effects().map((e) => e.startTime)).toEqual([5000, 5000, 5000]);
    expect(effects().every((e) => e.reduced && !e.run)).toBe(true);
    doodl.ping(["a", "b", "c"], { type: "ring", timing: "lead", reducedMotion: true });
    expect(effects().every((e) => !e.quiet)).toBe(true);
  });

  test("follows the media query when the option is not given", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    doodl.ping("a", { type: "ring" });
    expect(effects()[0]!.reduced).toBe(true);
    doodl.ping("a", { type: "ring", reducedMotion: false });
    expect(effects()[0]!.reduced).toBeUndefined();
  });

  test("motion stays the default where the query is off or missing", () => {
    doodl.ping("a", { type: "ring" });
    expect(effects()[0]!.reduced).toBeUndefined();
    expect(effects()[0]!.duration).toBe(1200);
  });
});

describe("reduced motion, drawn", () => {
  const shapes = [
    { id: "a", x: 10, y: 10, width: 50, height: 20 },
    { id: "b", x: 100, y: 10, width: 50, height: 20 },
  ];
  const held = (type: string, id = "a"): PingEffect => ({
    shapeId: id,
    startTime: 0,
    duration: 1200,
    color: [0, 107, 125],
    type,
    reduced: true,
  });
  const at = (type: string, now: number) =>
    pingCalls({ shapes, effects: [held(type)], now });

  for (const type of ["ping", "locateFlash", "pulse", "ring", "halo", "spotlight", "sweep"]) {
    test(`${type}: the same still outline for the whole duration, then gone`, () => {
      const first = at(type, 0);
      expect(first.filter(([n]) => n === "strokeRect")).toEqual([
        ["strokeRect", 7, 7, 56, 26],
      ]);
      // no motion: nothing changes from frame to frame
      expect(at(type, 600)).toEqual(first);
      expect(at(type, 1199)).toEqual(first);
      // and none of the effect's own drawing: no dash, arc, fill or dim
      const names = new Set(first.map(([n]) => n));
      for (const motion of ["setLineDash", "arc", "fill", "fillRect", "lineTo"]) {
        expect(names.has(motion)).toBe(false);
      }
      expect(at(type, 1200)).toEqual([]);
    });
  }

  test("the held outline is solid, in the colour, 2 px wide", () => {
    const calls = at("halo", 300);
    expect(calls.find(([n]) => n === "set:strokeStyle")![1]).toBe("rgba(0,107,125,1)");
    expect(calls.find(([n]) => n === "set:lineWidth")![1]).toBe(2);
  });

  test("a shape that has not started yet shows nothing", () => {
    const later = { ...held("ring", "b"), startTime: 400 };
    expect(pingCalls({ shapes, effects: [later], now: 100 })).toEqual([]);
  });
});
