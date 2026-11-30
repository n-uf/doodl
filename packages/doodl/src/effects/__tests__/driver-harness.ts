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
  vi.spyOn(performance, "now").mockReturnValue(opts.now);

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
