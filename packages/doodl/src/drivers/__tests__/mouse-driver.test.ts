// @vitest-environment jsdom
/**
 * Tests for MouseDriver input clamping on high-DPI canvases.
 *
 * After high-DPI setup `canvas.width` is the PHYSICAL size (logical * dpr),
 * so the clamp must divide by the device pixel ratio to stay in logical
 * units.
 */

import { afterEach, describe, expect, test } from "vitest";
import type { Point } from "../../types";
import { MouseDriver } from "../mouse-driver";

const LOGICAL_W = 400;
const LOGICAL_H = 300;

/** A canvas laid out at the origin, sized like RenderDriver does at `dpr`. */
function createCanvas(dpr: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(LOGICAL_W * dpr);
  canvas.height = Math.round(LOGICAL_H * dpr);
  canvas.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: LOGICAL_W,
      bottom: LOGICAL_H,
      width: LOGICAL_W,
      height: LOGICAL_H,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

/** Press inside, drag far outside the canvas, release; returns the end point. */
function dragOutside(canvas: HTMLCanvasElement): {
  start: Point;
  move: Point;
  end: Point;
} {
  const seen = {} as { start: Point; move: Point; end: Point };
  const driver = new MouseDriver(
    canvas,
    {
      onStart: (p) => (seen.start = p),
      onMove: (p) => (seen.move = p),
      onEnd: (p) => (seen.end = p),
      onDblClick: () => {},
    },
    { getDevicePixelRatio: () => dprOf(canvas) }
  );
  canvas.dispatchEvent(
    new MouseEvent("mousedown", { clientX: 10, clientY: 10, bubbles: true })
  );
  window.dispatchEvent(
    new MouseEvent("mousemove", { clientX: 5000, clientY: 4000 })
  );
  window.dispatchEvent(
    new MouseEvent("mouseup", { clientX: 5000, clientY: 4000 })
  );
  driver.destroy();
  return seen;
}

function dprOf(canvas: HTMLCanvasElement): number {
  return canvas.width / LOGICAL_W;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("MouseDriver clamp at high DPR", () => {
  for (const dpr of [1, 2, 3]) {
    test(`a drag past the edge clamps to ${LOGICAL_W}x${LOGICAL_H} at DPR ${dpr}`, () => {
      const canvas = createCanvas(dpr);
      expect(canvas.width).toBe(LOGICAL_W * dpr);

      const { start, move, end } = dragOutside(canvas);

      expect(start).toEqual({ x: 10, y: 10 });
      expect(move).toEqual({ x: LOGICAL_W, y: LOGICAL_H });
      expect(end).toEqual({ x: LOGICAL_W, y: LOGICAL_H });
    });
  }

  test("a drag past the top-left edge clamps to 0,0 at DPR 2", () => {
    const canvas = createCanvas(2);
    const seen: Point[] = [];
    const driver = new MouseDriver(
      canvas,
      {
        onStart: () => {},
        onMove: (p) => seen.push(p),
        onEnd: () => {},
        onDblClick: () => {},
      },
      { getDevicePixelRatio: () => 2 }
    );
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: -50, clientY: -50 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: -50, clientY: -50 }));
    driver.destroy();

    expect(seen).toEqual([{ x: 0, y: 0 }]);
  });

  test("the user scale still divides the logical size", () => {
    const canvas = createCanvas(2);
    const ends: Point[] = [];
    const driver = new MouseDriver(
      canvas,
      {
        onStart: () => {},
        onMove: () => {},
        onEnd: (p) => ends.push(p),
        onDblClick: () => {},
      },
      { scale: 2, getDevicePixelRatio: () => 2 }
    );
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 5000, clientY: 4000 }));
    driver.destroy();

    expect(ends).toEqual([{ x: LOGICAL_W / 2, y: LOGICAL_H / 2 }]);
  });

  test("without a provider the buffer size is taken as logical (DPR 1)", () => {
    const canvas = createCanvas(1);
    const ends: Point[] = [];
    const driver = new MouseDriver(canvas, {
      onStart: () => {},
      onMove: () => {},
      onEnd: (p) => ends.push(p),
      onDblClick: () => {},
    });
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 5000, clientY: 4000 }));
    driver.destroy();

    expect(ends).toEqual([{ x: LOGICAL_W, y: LOGICAL_H }]);
  });
});
