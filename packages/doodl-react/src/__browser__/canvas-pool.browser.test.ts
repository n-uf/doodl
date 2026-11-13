/**
 * A released pooled canvas comes back clean (real canvas, real context).
 *
 * While a page view holds a canvas it resizes it on zoom, scales the context
 * transform and sets `pointer-events` and `cursor`. The pool used to hand the next
 * page the canvas as the last page left it.
 */

import { afterEach, describe, expect, it } from "vitest";
import { CanvasPool } from "../canvas-pool";

describe("CanvasPool with a real canvas", () => {
  const pools: CanvasPool[] = [];
  afterEach(() => {
    for (const pool of pools.splice(0)) pool.destroy();
  });

  it("resets size, inline styles, transform and pixels on release", () => {
    const pool = new CanvasPool({ pruneInterval: 100000 });
    pools.push(pool);
    const dpr = window.devicePixelRatio || 1;

    const canvas = pool.acquire(120, 80);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    expect(canvas.width).toBe(Math.round(120 * dpr));

    // what a page view leaves behind after a zoom and some drawing
    canvas.width = Math.round(180 * dpr);
    canvas.height = Math.round(120 * dpr);
    canvas.style.width = "180px";
    canvas.style.height = "120px";
    canvas.style.pointerEvents = "none";
    canvas.style.cursor = "crosshair";
    ctx.setTransform(2, 0, 0, 2, 10, 10);
    ctx.fillStyle = "#f00";
    ctx.fillRect(0, 0, 50, 50);

    pool.release(canvas);
    const again = pool.acquire(120, 80);

    expect(again).toBe(canvas);
    expect(canvas.width).toBe(Math.round(120 * dpr));
    expect(canvas.height).toBe(Math.round(80 * dpr));
    expect(canvas.style.width).toBe("120px");
    expect(canvas.style.height).toBe("80px");
    expect(canvas.style.pointerEvents).toBe("");
    expect(canvas.style.cursor).toBe("");
    const t = ctx.getTransform();
    expect([t.a, t.b, t.c, t.d, t.e, t.f]).toEqual([1, 0, 0, 1, 0, 0]);
    const px = ctx.getImageData(5, 5, 1, 1).data;
    expect(Array.from(px)).toEqual([0, 0, 0, 0]);
  });
});
