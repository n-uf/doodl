// @vitest-environment jsdom
/**
 * Pins what the existing presets draw ("ping", "locateFlash", "pulse") at
 * t = 0, 0.25, 0.5, 0.75 and 1, so a later change to the effects can prove it
 * left them as they were. The "ping" comet is drawn by RenderDriver itself, so
 * it is recorded through a driver with a fake canvas.
 */

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { RenderDriver, type PingEffect } from "../../drivers/render-driver";
import { registerBuiltinShapes } from "../../shapes/register-builtins";
import type { DrawShape } from "../../shapes";
import { getActivationAnimationRenderer } from "../activation-animation";
import { createRecordingContext } from "./recording-ctx";

const TIMES = [0, 0.25, 0.5, 0.75, 1];
const BOUNDS = { x: 40, y: 30, width: 120, height: 24 };
const COLOR: [number, number, number] = [59, 130, 246];

describe("existing presets keep their draw calls", () => {
  for (const type of ["locateFlash", "pulse"]) {
    test(`${type} at fixed frames`, () => {
      const renderer = getActivationAnimationRenderer(type);
      const frames = TIMES.map((t) => {
        const { ctx, log } = createRecordingContext();
        renderer(ctx, { t, ...BOUNDS, color: COLOR, scale: 2 });
        return { t, log };
      });
      expect(frames).toMatchSnapshot();
    });
  }
});

describe("the ping comet, drawn by RenderDriver", () => {
  let driver: RenderDriver | null = null;
  beforeEach(() => {
    registerBuiltinShapes();
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });
  afterEach(() => {
    driver?.destroy();
    driver = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("draws the same calls at fixed frames", () => {
    const shape = {
      id: "a",
      type: "rect",
      ...BOUNDS,
      style: { stroke: "#000", strokeWidth: 1, fill: "none", opacity: 1 },
    } as unknown as DrawShape;
    const frames = TIMES.map((t) => {
      const { ctx, log } = createRecordingContext();
      const canvas = {
        width: 400,
        height: 300,
        style: {},
        getContext: () => ctx,
      } as unknown as HTMLCanvasElement;
      const start = 1000;
      const effect: PingEffect = {
        shapeId: "a",
        startTime: start,
        duration: 1200,
        color: COLOR,
        type: "ping",
      };
      vi.spyOn(performance, "now").mockReturnValue(start + t * 1200);
      driver = new RenderDriver(
        canvas,
        {
          getShapes: () => [shape],
          getSelectedIds: () => new Set<string>(),
          getPreviewShape: () => null,
          getPingEffects: () => [effect],
        },
        { scale: 2, rendering: { enableHighDPI: false } },
      );
      driver.renderNow();
      driver.destroy();
      driver = null;
      // The comet is 120 segments of path calls: pin the count and a digest
      // of the whole log rather than thousands of lines.
      const digest = createHash("sha1").update(JSON.stringify(log)).digest("hex");
      return { t, calls: log.length, digest };
    });
    expect(frames).toMatchSnapshot();
  });
});
