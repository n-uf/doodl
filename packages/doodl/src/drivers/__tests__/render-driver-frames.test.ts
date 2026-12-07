// @vitest-environment jsdom
/**
 * Frames on demand (engine stage 6a, RULED.md stage 6, point 6): the render driver asks the browser for a frame
 * only when there is something to draw. An idle canvas asks for none; changes before the next frame share one;
 * after `destroy` none is asked for again.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { RenderDriver } from "../render-driver";

function fakeContext(): CanvasRenderingContext2D {
  const fns = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "getTransform") return () => ({ a: 1, d: 1 });
        if (prop === "measureText") return () => ({ width: 0 });
        if (!fns.has(prop)) fns.set(prop, () => undefined);
        return fns.get(prop);
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
}

let frames: Array<{ id: number; run: FrameRequestCallback }>;
let nextId: number;
let cancelled: number[];

/** Runs the frames asked for so far (not the ones they ask for in turn); returns how many ran. */
function flush(): number {
  const due = frames;
  frames = [];
  for (const frame of due) frame.run(0);
  return due.length;
}

function makeDriver(): RenderDriver {
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 100;
  canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
  return new RenderDriver(canvas, {
    getShapes: () => [],
    getSelectedIds: () => new Set(),
    getPreviewShape: () => null,
  });
}

beforeEach(() => {
  frames = [];
  nextId = 0;
  cancelled = [];
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
    nextId += 1;
    frames.push({ id: nextId, run });
    return nextId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    cancelled.push(id);
    frames = frames.filter((frame) => frame.id !== id);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("frames on demand", () => {
  test("the first frame draws; an idle canvas then asks for none", () => {
    const driver = makeDriver();
    expect(frames).toHaveLength(1);
    expect(flush()).toBe(1);
    expect(frames).toHaveLength(0);
    driver.destroy();
  });

  test("one frame per change; changes before the frame share it", () => {
    const driver = makeDriver();
    flush();
    driver.requestRender();
    expect(frames).toHaveLength(1);
    driver.requestRender();
    driver.forceFullRedraw();
    driver.markBoundsDirty({ x: 0, y: 0, width: 10, height: 10 });
    expect(frames).toHaveLength(1);
    expect(flush()).toBe(1);
    expect(frames).toHaveLength(0);
    driver.requestRender();
    expect(frames).toHaveLength(1);
    driver.destroy();
  });

  test("destroy cancels the frame asked for, and no frame is asked for after it", () => {
    const driver = makeDriver();
    driver.destroy();
    expect(cancelled).toEqual([1]);
    expect(frames).toHaveLength(0);
    driver.requestRender();
    driver.forceFullRedraw();
    expect(frames).toHaveLength(0);
  });
});
