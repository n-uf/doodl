/**
 * Tests for CanvasPool
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CanvasPool } from "../canvas-pool";

// Mock document.createElement for canvas
const createMockCanvas = (): HTMLCanvasElement => {
  const ctx = {
    clearRect: vi.fn(),
  };
  const canvas = {
    width: 0,
    height: 0,
    style: {} as CSSStyleDeclaration,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement;
  return canvas;
};

describe("CanvasPool", () => {
  let pool: CanvasPool;
  let originalCreateElement: typeof document.createElement;

  beforeEach(() => {
    // Store original createElement inside beforeEach where document is available
    originalCreateElement = document.createElement.bind(document);

    // Mock createElement for canvas
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "canvas") {
        return createMockCanvas();
      }
      return originalCreateElement(tag);
    });

    pool = new CanvasPool({
      maxSize: 5,
      staleTimeout: 1000,
      pruneInterval: 500,
    });
  });

  afterEach(() => {
    pool.destroy();
    vi.restoreAllMocks();
  });

  describe("acquire", () => {
    test("should create new canvas when pool is empty", () => {
      const canvas = pool.acquire(100, 100);
      expect(canvas).toBeDefined();
      expect(canvas.width).toBe(100);
      expect(canvas.height).toBe(100);
    });

    test("should reuse canvas with matching dimensions", () => {
      const canvas1 = pool.acquire(100, 100);
      pool.release(canvas1);

      const canvas2 = pool.acquire(100, 100);
      expect(canvas2).toBe(canvas1);
    });

    test("should resize unused canvas when dimensions differ", () => {
      const canvas1 = pool.acquire(100, 100);
      pool.release(canvas1);

      const canvas2 = pool.acquire(200, 200);
      expect(canvas2).toBe(canvas1);
      expect(canvas2.width).toBe(200);
      expect(canvas2.height).toBe(200);
    });

    test("should create new canvas when all are in use", () => {
      const canvas1 = pool.acquire(100, 100);
      const canvas2 = pool.acquire(100, 100);

      expect(canvas1).not.toBe(canvas2);
    });

    test("should not exceed max size in pool", () => {
      const canvases: HTMLCanvasElement[] = [];
      for (let i = 0; i < 7; i++) {
        canvases.push(pool.acquire(100, 100));
      }

      // Release all
      canvases.forEach((c) => pool.release(c));

      // Check pool stats
      const stats = pool.getStats();
      expect(stats.total).toBeLessThanOrEqual(5);
    });
  });

  describe("acquire with a cap on the pixel ratio", () => {
    beforeEach(() => vi.stubGlobal("devicePixelRatio", 3));
    afterEach(() => vi.unstubAllGlobals());
    const bufferOf = ({ width, height }: HTMLCanvasElement) => [width, height];

    test("caps a new canvas, one that is used again and one beside a full pool", () => {
      const canvas = pool.acquire(100, 200, 1.5);
      expect(bufferOf(canvas)).toEqual([150, 300]);
      expect(canvas.style.width).toBe("100px");
      pool.release(canvas);
      expect(pool.acquire(400, 100, 2)).toBe(canvas);
      expect(bufferOf(canvas)).toEqual([800, 200]);
      pool.setMaxSize(1);
      expect(bufferOf(pool.acquire(100, 200, 1.5))).toEqual([150, 300]);
      expect(pool.getStats().total).toBe(1);
    });

    test("never raises the device's own ratio, and without a cap that is the ratio", () => {
      expect(bufferOf(pool.acquire(100, 200, 8))).toEqual([300, 600]);
      expect(bufferOf(pool.acquire(100, 200))).toEqual([300, 600]);
    });

    test("gives back a canvas of the same size only with the same buffer", () => {
      const canvas = pool.acquire(100, 200);
      pool.release(canvas);
      expect(bufferOf(pool.acquire(100, 200, 1.5))).toEqual([150, 300]);
      pool.release(canvas);
      const set = vi.fn();
      Object.defineProperty(canvas, "width", { get: () => 150, set });
      expect(pool.acquire(100, 200, 1.5)).toBe(canvas);
      expect(set).not.toHaveBeenCalled();
      pool.release(canvas);
      pool.acquire(100, 200);
      expect(set).toHaveBeenCalledWith(300);
    });
  });

  describe("release", () => {
    test("should mark canvas as available", () => {
      const canvas = pool.acquire(100, 100);
      pool.release(canvas);

      const stats = pool.getStats();
      expect(stats.available).toBe(1);
      expect(stats.inUse).toBe(0);
    });

    test("should clear canvas content on release", () => {
      const canvas = pool.acquire(100, 100);
      const ctx = canvas.getContext("2d");

      pool.release(canvas);

      expect(ctx?.clearRect).toHaveBeenCalled();
    });

    test("should handle releasing non-pooled canvas", () => {
      const externalCanvas = createMockCanvas();
      expect(() => pool.release(externalCanvas)).not.toThrow();
    });
  });

  describe("resized", () => {
    test("follows a canvas its owner resized in place", () => {
      const canvas = pool.acquire(100, 100);
      // the owner (the engine) sets the buffer and the CSS box itself
      canvas.width = 200;
      canvas.height = 160;
      canvas.style.width = "200px";
      canvas.style.height = "160px";
      pool.resized(canvas, 200, 160);
      expect(pool.getStats().totalPhysicalPixels).toBe(200 * 160);

      // after a release the canvas is found by its new size, not the old one
      pool.release(canvas);
      expect(pool.acquire(200, 160)).toBe(canvas);
      expect(canvas.width).toBe(200);
      pool.release(canvas);
      const again = pool.acquire(100, 100);
      expect(again).toBe(canvas);
      expect(canvas.width).toBe(100);
      expect(canvas.style.width).toBe("100px");
    });

    test("ignores a canvas the pool does not hold", () => {
      const external = createMockCanvas();
      expect(() => pool.resized(external, 10, 10)).not.toThrow();
      expect(pool.getStats().total).toBe(0);
    });
  });

  describe("getStats", () => {
    test("should return correct counts", () => {
      pool.acquire(100, 100);
      pool.acquire(200, 200);
      const canvas3 = pool.acquire(300, 300);
      pool.release(canvas3);

      const stats = pool.getStats();
      expect(stats.total).toBe(3);
      expect(stats.inUse).toBe(2);
      expect(stats.available).toBe(1);
    });
  });

  describe("setMaxSize", () => {
    test("should update max size", () => {
      pool.setMaxSize(3);
      expect(pool.getMaxSize()).toBe(3);
    });

    test("should prune excess unused canvases", () => {
      // Fill pool
      const canvases: HTMLCanvasElement[] = [];
      for (let i = 0; i < 5; i++) {
        canvases.push(pool.acquire(100, 100));
      }
      canvases.forEach((c) => pool.release(c));

      // Reduce max size
      pool.setMaxSize(2);

      const stats = pool.getStats();
      expect(stats.total).toBeLessThanOrEqual(2);
    });
  });

  describe("clear", () => {
    test("should remove all canvases", () => {
      pool.acquire(100, 100);
      pool.acquire(200, 200);
      pool.clear();

      const stats = pool.getStats();
      expect(stats.total).toBe(0);
    });
  });

  describe("prune timer", () => {
    // Made and destroyed under the fake timers, so every timer it starts counts
    let pool: CanvasPool;

    beforeEach(() => {
      vi.useFakeTimers();
      pool = new CanvasPool({ staleTimeout: 1000, pruneInterval: 500 });
    });

    afterEach(() => {
      pool.destroy();
      vi.useRealTimers();
    });

    test("a new pool starts no timer", () => {
      expect(vi.getTimerCount()).toBe(0);
    });

    test("the timer stops when a smaller size empties the pool", () => {
      pool.release(pool.acquire(100, 100));
      expect(vi.getTimerCount()).toBe(1);

      pool.setMaxSize(0);
      expect(pool.getStats().total).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });

    test("the timer runs from the first canvas until the pool is empty", () => {
      const canvas = pool.acquire(100, 100);
      pool.acquire(200, 200);
      expect(vi.getTimerCount()).toBe(1);

      pool.release(canvas);
      vi.advanceTimersByTime(2000);
      expect(pool.getStats().total).toBe(1);
      expect(vi.getTimerCount()).toBe(1);

      pool.clear();
      expect(vi.getTimerCount()).toBe(0);
    });

    test("the timer stops itself after the last stale canvas and starts again", () => {
      pool.release(pool.acquire(100, 100));
      vi.advanceTimersByTime(2000);
      expect(pool.getStats().total).toBe(0);
      expect(vi.getTimerCount()).toBe(0);

      pool.acquire(100, 100);
      expect(vi.getTimerCount()).toBe(1);
    });
  });

  describe("prune", () => {
    test("should remove stale unused canvases", async () => {
      const pool = new CanvasPool({
        staleTimeout: 50,
        pruneInterval: 10000, // Disable auto-prune
      });

      const canvas = pool.acquire(100, 100);
      pool.release(canvas);

      // Wait for stale timeout
      await new Promise((resolve) => setTimeout(resolve, 100));

      pool.prune();

      const stats = pool.getStats();
      expect(stats.total).toBe(0);

      pool.destroy();
    });

    test("should not remove in-use canvases", async () => {
      const pool = new CanvasPool({
        staleTimeout: 50,
        pruneInterval: 10000,
      });

      pool.acquire(100, 100);

      await new Promise((resolve) => setTimeout(resolve, 100));

      pool.prune();

      const stats = pool.getStats();
      expect(stats.total).toBe(1);
      expect(stats.inUse).toBe(1);

      pool.destroy();
    });
  });
});
