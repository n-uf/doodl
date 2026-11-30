/**
 * Draws ping effects through a real RenderDriver on a fake canvas whose
 * context records every call (jsdom has no canvas).
 */

import { vi } from "vitest";
import { RenderDriver, type PingEffect } from "../../drivers/render-driver";
import type { DrawShape } from "../../shapes";
import { registerBuiltinShapes } from "../../shapes/register-builtins";
import { createRecordingContext, type RecordedCall } from "./recording-ctx";

export interface HarnessShape {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function rectShape(s: HarnessShape): DrawShape {
  return {
    ...s,
    type: "rect",
    style: { stroke: "#000", strokeWidth: 1, fill: "none", opacity: 1 },
  } as unknown as DrawShape;
}

/**
 * Render one frame at `now` and return only the calls the ping pass made
 * (everything after the shapes themselves).
 */
export function renderPingFrame(opts: {
  shapes: HarnessShape[];
  effects: PingEffect[];
  now: number;
  scale?: number;
  canvas?: { width: number; height: number };
  /**
   * Frames (every 16 ms) rendered on the same driver in the `lead` ms before
   * `now`, whose calls are dropped: a layer such as the spotlight's dim fades
   * in over time, so a single frame is not enough to see it.
   */
  lead?: number;
}): RecordedCall[] {
  registerBuiltinShapes();
  const { ctx, log } = createRecordingContext();
  const size = opts.canvas ?? { width: 400, height: 300 };
  const canvas = {
    width: size.width,
    height: size.height,
    style: {},
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;

  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  let at = opts.now;
  vi.spyOn(performance, "now").mockImplementation(() => at);

  const driver = new RenderDriver(
    canvas,
    {
      getShapes: () => opts.shapes.map(rectShape),
      getSelectedIds: () => new Set<string>(),
      getPreviewShape: () => null,
      getPingEffects: () => opts.effects,
    },
    { scale: opts.scale ?? 1, rendering: { enableHighDPI: false } },
  );
  const lead = opts.lead ?? 0;
  for (let t = opts.now - lead; t < opts.now; t += 16) {
    at = t;
    driver.renderNow();
  }
  at = opts.now;
  log.length = 0;
  driver.renderNow();
  driver.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return log;
}

/**
 * The ping pass of a frame: what the frame drew beyond the shapes alone. The
 * ping pass runs right before the driver's closing `restore`.
 */
export function pingCalls(
  args: Parameters<typeof renderPingFrame>[0],
): RecordedCall[] {
  const withEffects = renderPingFrame(args);
  const without = renderPingFrame({ ...args, effects: [] });
  return withEffects.slice(without.length - 1, withEffects.length - 1);
}

/** What one frame drew of the spotlight's dim. */
export interface DimFrame {
  /** Alpha of every dim fill in the frame (so two stacked dims show as two). */
  alphas: number[];
  /** Cut-out rects in the frame, across all dims. */
  cutouts: number;
}

/**
 * One RenderDriver kept across frames, so layer lifetimes can be followed
 * over time. `frame(now)` renders at `now` with the given effects and shapes.
 */
export function createPingStage(canvas = { width: 400, height: 300 }) {
  registerBuiltinShapes();
  const { ctx, log } = createRecordingContext();
  const fake = {
    ...canvas,
    style: {},
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  let now = 0;
  let shapes: HarnessShape[] = [];
  let effects: PingEffect[] = [];

  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const driver = new RenderDriver(
    fake,
    {
      getShapes: () => shapes.map(rectShape),
      getSelectedIds: () => new Set<string>(),
      getPreviewShape: () => null,
      getPingEffects: () => effects,
    },
    { scale: 1, rendering: { enableHighDPI: false } },
  );

  return {
    frame(args: {
      now: number;
      shapes: HarnessShape[];
      effects: PingEffect[];
    }): DimFrame {
      now = args.now;
      shapes = args.shapes;
      effects = args.effects;
      log.length = 0;
      driver.renderNow();
      const alphas: number[] = [];
      for (const [name, value] of log) {
        const m = name === "set:fillStyle" && /^rgba\(8,10,16,([\d.e-]+)\)$/.exec(String(value));
        if (m) alphas.push(Number(m[1]));
      }
      // each rect shape draws one `rect` itself, each dim one for the canvas
      const rects = log.filter(([n]) => n === "rect").length;
      return {
        alphas,
        cutouts: Math.max(0, rects - alphas.length - args.shapes.length),
      };
    },
    destroy() {
      driver.destroy();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    },
  };
}
