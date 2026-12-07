// @vitest-environment jsdom
/**
 * Tests for MouseDriver input clamping on high-DPI canvases.
 *
 * After high-DPI setup `canvas.width` is the PHYSICAL size, rounded from
 * logical * dpr. The clamp takes the logical size from a provider (the render
 * driver's recorded size in Doodl) instead of dividing the buffer by the ratio.
 */

import { afterEach, describe, expect, test } from "vitest";
import type { Point } from "../../types";
import { createView } from "../../view";
import { MouseDriver } from "../mouse-driver";

/** A canvas laid out at the origin, its buffer sized like RenderDriver does at `dpr`. */
function createCanvas(
  logicalW: number,
  logicalH: number,
  dpr: number
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(logicalW * dpr);
  canvas.height = Math.round(logicalH * dpr);
  canvas.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: logicalW,
      bottom: logicalH,
      width: logicalW,
      height: logicalH,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

/** Press inside, drag far past every edge, release; returns the points seen. */
function dragOutside(
  canvas: HTMLCanvasElement,
  options: ConstructorParameters<typeof MouseDriver>[2]
): { start: Point; move: Point; end: Point } {
  const seen = {} as { start: Point; move: Point; end: Point };
  const driver = new MouseDriver(
    canvas,
    {
      onStart: (p) => (seen.start = p),
      onMove: (p) => (seen.move = p),
      onEnd: (p) => (seen.end = p),
      onDblClick: () => {},
    },
    options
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

afterEach(() => {
  document.body.innerHTML = "";
});

describe("MouseDriver clamp at high DPR", () => {
  for (const dpr of [1, 2, 3]) {
    test(`a drag past the edge clamps to 400x300 at DPR ${dpr}`, () => {
      const canvas = createCanvas(400, 300, dpr);
      expect(canvas.width).toBe(400 * dpr);

      const { start, move, end } = dragOutside(canvas, {
        getLogicalSize: () => ({ width: 400, height: 300 }),
      });

      expect(start).toEqual({ x: 10, y: 10 });
      expect(move).toEqual({ x: 400, y: 300 });
      expect(end).toEqual({ x: 400, y: 300 });
    });
  }

  test("a fractional DPR clamps to the recorded logical size, not buffer / dpr", () => {
    // 401x301 at DPR 1.25: the buffer is 501x376, and 501 / 1.25 = 400.8.
    const canvas = createCanvas(401, 301, 1.25);
    expect(canvas.width).toBe(501);
    expect(canvas.height).toBe(376);

    const { end } = dragOutside(canvas, {
      getLogicalSize: () => ({ width: 401, height: 301 }),
    });

    expect(end).toEqual({ x: 401, y: 301 });
  });

  test("a drag past the top-left edge clamps to 0,0 at DPR 2", () => {
    const canvas = createCanvas(400, 300, 2);
    const seen: Point[] = [];
    const driver = new MouseDriver(
      canvas,
      {
        onStart: () => {},
        onMove: (p) => seen.push(p),
        onEnd: () => {},
        onDblClick: () => {},
      },
      { getLogicalSize: () => ({ width: 400, height: 300 }) }
    );
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: -50, clientY: -50 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: -50, clientY: -50 }));
    driver.destroy();

    expect(seen).toEqual([{ x: 0, y: 0 }]);
  });

  test("the user scale still divides the logical size", () => {
    const canvas = createCanvas(400, 300, 2);
    const { end } = dragOutside(canvas, {
      scale: 2,
      getLogicalSize: () => ({ width: 400, height: 300 }),
    });

    expect(end).toEqual({ x: 200, y: 150 });
  });

  test("the provider is read on every event, so a new size applies at once", () => {
    const canvas = createCanvas(400, 300, 2);
    let size = { width: 400, height: 300 };
    const ends: Point[] = [];
    const driver = new MouseDriver(
      canvas,
      {
        onStart: () => {},
        onMove: () => {},
        onEnd: (p) => ends.push(p),
        onDblClick: () => {},
      },
      { getLogicalSize: () => size }
    );
    for (const next of [size, { width: 200, height: 100 }]) {
      size = next;
      canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10 }));
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 5000, clientY: 4000 }));
    }
    driver.destroy();

    expect(ends).toEqual([
      { x: 400, y: 300 },
      { x: 200, y: 100 },
    ]);
  });

  test("without a provider the buffer size is taken as logical (DPR 1)", () => {
    const canvas = createCanvas(400, 300, 1);
    const { end } = dragOutside(canvas, undefined);

    expect(end).toEqual({ x: 400, y: 300 });
  });
});

describe("MouseDriver.setScale after construction", () => {
  /** Press at (100, 60) and release at (5000, 4000): the start and end points. */
  function press(canvas: HTMLCanvasElement): void {
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, clientY: 60 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 5000, clientY: 4000 }));
  }

  function make(options: ConstructorParameters<typeof MouseDriver>[2]) {
    const canvas = createCanvas(400, 300, 1);
    const seen: { start?: Point; end?: Point } = {};
    const driver = new MouseDriver(
      canvas,
      {
        onStart: (p) => (seen.start = p),
        onMove: () => {},
        onEnd: (p) => (seen.end = p),
        onDblClick: () => {},
      },
      options
    );
    return { canvas, driver, seen };
  }

  test("the next point is divided by the new scale, and so is the clamp", () => {
    const { canvas, driver, seen } = make({
      getLogicalSize: () => ({ width: 400, height: 300 }),
    });
    press(canvas);
    expect(seen.start).toEqual({ x: 100, y: 60 });
    expect(seen.end).toEqual({ x: 400, y: 300 });

    driver.setScale(2);
    press(canvas);
    expect(seen.start).toEqual({ x: 50, y: 30 });
    expect(seen.end).toEqual({ x: 200, y: 150 });
    driver.destroy();
  });

  test("with a shared view it writes the view's scale, which its other readers see", () => {
    const view = createView();
    const { canvas, driver, seen } = make({ view });
    view.width = 400;
    view.height = 300;
    driver.setScale(4);
    expect(view.scale).toBe(4);
    press(canvas);
    expect(seen.start).toEqual({ x: 25, y: 15 });
    expect(seen.end).toEqual({ x: 100, y: 75 });

    // the owner of the view changes it directly: the driver follows
    view.scale = 0.5;
    press(canvas);
    expect(seen.start).toEqual({ x: 200, y: 120 });
    driver.destroy();
  });
});
