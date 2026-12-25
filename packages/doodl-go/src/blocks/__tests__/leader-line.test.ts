// @vitest-environment jsdom
import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeLeaderGeometry,
  LeaderLine,
  type LeaderGeometryInput,
  type LeaderRect,
} from "../leader-line";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Deterministic Mulberry32 PRNG for reproducible property trials. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function range(rand: () => number, min: number, max: number): number {
  return min + rand() * (max - min);
}

function makeRect(left: number, top: number, width: number, height: number): LeaderRect {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

function toViewportRect(
  local: { left: number; top: number; width: number; height: number },
  shellOriginX: number,
  shellOriginY: number,
  scaleX: number,
  scaleY: number
): LeaderRect {
  return makeRect(
    shellOriginX + local.left * scaleX,
    shellOriginY + local.top * scaleY,
    local.width * scaleX,
    local.height * scaleY
  );
}

/** Extracts all (x, y) coordinates from `M x1 y1 H mx V y2 H x2` path strings. */
function parseHorizontalElbowCoords(d: string): { xs: number[]; ys: number[] } {
  const match = /^M\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+H\s+(-?\d+(?:\.\d+)?)\s+V\s+(-?\d+(?:\.\d+)?)\s+H\s+(-?\d+(?:\.\d+)?)$/.exec(
    d
  );
  if (!match) {
    throw new Error(`Unexpected path syntax: ${d}`);
  }
  const [, x1, y1, mx, y2, x2] = match;
  return {
    xs: [Number(x1), Number(mx), Number(x2)],
    ys: [Number(y1), Number(y2)],
  };
}

function boxesIntersectPositive(
  a: { left: number; top: number; width: number; height: number },
  b: { left: number; top: number; width: number; height: number }
): boolean {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  return right > left + 1e-6 && bottom > top + 1e-6;
}

describe("Property Test 6: computeLeaderGeometry", () => {
  it("satisfies visibility, finite bounds, and CSS-transform invariance across 500 seeded trials", () => {
    const rand = mulberry32(0x5eed2026);
    let visibleCount = 0;
    let hiddenCount = 0;

    for (let trial = 0; trial < 500; trial++) {
      const shellW = Math.round(range(rand, 280, 1800));
      const shellH = Math.round(range(rand, 220, 1200));
      const scaleX = range(rand, 0.35, 2.5);
      const scaleY = rand() < 0.5 ? scaleX : range(rand, 0.35, 2.5);
      const originX = range(rand, -300, 500);
      const originY = range(rand, -300, 500);

      const splitX = Math.round(shellW * range(rand, 0.55, 0.78));
      const topChrome = Math.round(range(rand, 48, 100));
      const stageLocal = {
        left: Math.round(range(rand, 36, 70)),
        top: topChrome,
        width: Math.max(40, splitX - 70),
        height: Math.max(40, shellH - topChrome),
      };
      const marginsLocal = {
        left: splitX,
        top: topChrome,
        width: Math.max(40, shellW - splitX),
        height: Math.max(40, shellH - topChrome),
      };

      // Generate marks and cards that can be inside, partially clipped, or scrolled completely out.
      const markLocal = {
        left: range(rand, -180, shellW + 100),
        top: range(rand, -180, shellH + 180),
        width: range(rand, 8, 220),
        height: range(rand, 8, 120),
      };
      const cardLocal = {
        left: marginsLocal.left + range(rand, -120, marginsLocal.width + 120),
        top: range(rand, -180, shellH + 180),
        width: range(rand, 40, Math.max(60, marginsLocal.width)),
        height: range(rand, 24, 140),
      };

      const shellBox = { left: 0, top: 0, width: shellW, height: shellH };
      const stageInShell = {
        left: Math.max(stageLocal.left, shellBox.left),
        top: Math.max(stageLocal.top, shellBox.top),
        width: Math.max(0, Math.min(stageLocal.left + stageLocal.width, shellW) - Math.max(stageLocal.left, 0)),
        height: Math.max(0, Math.min(stageLocal.top + stageLocal.height, shellH) - Math.max(stageLocal.top, 0)),
      };
      const marginsInShell = {
        left: Math.max(marginsLocal.left, shellBox.left),
        top: Math.max(marginsLocal.top, shellBox.top),
        width: Math.max(0, Math.min(marginsLocal.left + marginsLocal.width, shellW) - Math.max(marginsLocal.left, 0)),
        height: Math.max(0, Math.min(marginsLocal.top + marginsLocal.height, shellH) - Math.max(marginsLocal.top, 0)),
      };

      const scaledInput: LeaderGeometryInput = {
        shellRect: makeRect(originX, originY, shellW * scaleX, shellH * scaleY),
        shellOffsetWidth: shellW,
        shellOffsetHeight: shellH,
        stageClipRect: toViewportRect(stageLocal, originX, originY, scaleX, scaleY),
        marginsClipRect: toViewportRect(marginsLocal, originX, originY, scaleX, scaleY),
        markRect: toViewportRect(markLocal, originX, originY, scaleX, scaleY),
        cardRect: toViewportRect(cardLocal, originX, originY, scaleX, scaleY),
      };

      const unscaledInput: LeaderGeometryInput = {
        shellRect: makeRect(0, 0, shellW, shellH),
        shellOffsetWidth: shellW,
        shellOffsetHeight: shellH,
        stageClipRect: makeRect(stageLocal.left, stageLocal.top, stageLocal.width, stageLocal.height),
        marginsClipRect: makeRect(marginsLocal.left, marginsLocal.top, marginsLocal.width, marginsLocal.height),
        markRect: makeRect(markLocal.left, markLocal.top, markLocal.width, markLocal.height),
        cardRect: makeRect(cardLocal.left, cardLocal.top, cardLocal.width, cardLocal.height),
      };

      const scaledResult = computeLeaderGeometry(scaledInput);
      const unscaledResult = computeLeaderGeometry(unscaledInput);

      const markVisible = boxesIntersectPositive(markLocal, stageInShell);
      const cardVisible = boxesIntersectPositive(cardLocal, marginsInShell);

      if (markVisible && cardVisible) {
        expect(scaledResult.visible).toBe(true);
        expect(unscaledResult.visible).toBe(true);
      }

      if (!scaledResult.visible) {
        hiddenCount++;
        // Must only hide when mark or card failed to have strictly positive overlap
        expect(markVisible && cardVisible).toBe(false);
        continue;
      }

      visibleCount++;

      // (b) Every coordinate is finite and strictly within [0, shellW] x [0, shellH]
      expect(Number.isFinite(scaledResult.start.x)).toBe(true);
      expect(Number.isFinite(scaledResult.start.y)).toBe(true);
      expect(Number.isFinite(scaledResult.end.x)).toBe(true);
      expect(Number.isFinite(scaledResult.end.y)).toBe(true);
      expect(scaledResult.start.x).toBeGreaterThanOrEqual(0);
      expect(scaledResult.start.x).toBeLessThanOrEqual(shellW);
      expect(scaledResult.start.y).toBeGreaterThanOrEqual(0);
      expect(scaledResult.start.y).toBeLessThanOrEqual(shellH);
      expect(scaledResult.end.x).toBeGreaterThanOrEqual(0);
      expect(scaledResult.end.x).toBeLessThanOrEqual(shellW);
      expect(scaledResult.end.y).toBeGreaterThanOrEqual(0);
      expect(scaledResult.end.y).toBeLessThanOrEqual(shellH);

      // Anchor points stay inside their respective clip rects (allowing 0.01 rounding tolerance)
      expect(scaledResult.start.x).toBeGreaterThanOrEqual(stageInShell.left - 0.01);
      expect(scaledResult.start.x).toBeLessThanOrEqual(stageInShell.left + stageInShell.width + 0.01);
      expect(scaledResult.start.y).toBeGreaterThanOrEqual(stageInShell.top - 0.01);
      expect(scaledResult.start.y).toBeLessThanOrEqual(stageInShell.top + stageInShell.height + 0.01);

      expect(scaledResult.end.x).toBeGreaterThanOrEqual(marginsInShell.left - 0.01);
      expect(scaledResult.end.x).toBeLessThanOrEqual(marginsInShell.left + marginsInShell.width + 0.01);
      expect(scaledResult.end.y).toBeGreaterThanOrEqual(marginsInShell.top - 0.01);
      expect(scaledResult.end.y).toBeLessThanOrEqual(marginsInShell.top + marginsInShell.height + 0.01);

      const { xs, ys } = parseHorizontalElbowCoords(scaledResult.d);
      for (const x of xs) {
        expect(Number.isFinite(x)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(shellW);
      }
      for (const y of ys) {
        expect(Number.isFinite(y)).toBe(true);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(shellH);
      }

      // (c) CSS transform scaling produces invariant local coordinates
      if (unscaledResult.visible) {
        expect(Math.abs(scaledResult.start.x - unscaledResult.start.x)).toBeLessThanOrEqual(0.02);
        expect(Math.abs(scaledResult.start.y - unscaledResult.start.y)).toBeLessThanOrEqual(0.02);
        expect(Math.abs(scaledResult.end.x - unscaledResult.end.x)).toBeLessThanOrEqual(0.02);
        expect(Math.abs(scaledResult.end.y - unscaledResult.end.y)).toBeLessThanOrEqual(0.02);
      }
    }

    // Ensure both visible and hidden branches were exercised substantially.
    expect(visibleCount).toBeGreaterThan(50);
    expect(hiddenCount).toBeGreaterThan(50);
  });

  it("returns visible: false for null, zero-size, off-screen, or non-finite inputs", () => {
    const base: LeaderGeometryInput = {
      shellRect: makeRect(0, 0, 1000, 700),
      shellOffsetWidth: 1000,
      shellOffsetHeight: 700,
      stageClipRect: makeRect(52, 92, 600, 608),
      marginsClipRect: makeRect(652, 92, 348, 608),
      markRect: makeRect(200, 220, 80, 24),
      cardRect: makeRect(670, 260, 280, 64),
    };

    expect(computeLeaderGeometry(base).visible).toBe(true);
    expect(computeLeaderGeometry({ ...base, shellRect: null })).toEqual({ visible: false });
    expect(computeLeaderGeometry({ ...base, stageClipRect: null })).toEqual({ visible: false });
    expect(computeLeaderGeometry({ ...base, marginsClipRect: null })).toEqual({ visible: false });
    expect(computeLeaderGeometry({ ...base, markRect: null })).toEqual({ visible: false });
    expect(computeLeaderGeometry({ ...base, cardRect: null })).toEqual({ visible: false });
    expect(computeLeaderGeometry({ ...base, shellOffsetWidth: 0 })).toEqual({ visible: false });
    expect(computeLeaderGeometry({ ...base, shellOffsetHeight: -10 })).toEqual({ visible: false });
    expect(computeLeaderGeometry({ ...base, shellRect: makeRect(0, 0, 0, 700) })).toEqual({ visible: false });
    expect(computeLeaderGeometry({ ...base, markRect: makeRect(Number.NaN, 220, 80, 24) })).toEqual({
      visible: false,
    });
    expect(computeLeaderGeometry({ ...base, cardRect: makeRect(670, Number.POSITIVE_INFINITY, 280, 64) })).toEqual({
      visible: false,
    });
    expect(computeLeaderGeometry({ ...base, markRect: makeRect(200, 220, 0, 24) })).toEqual({ visible: false });
    // Mark scrolled completely above stageClipRect
    expect(computeLeaderGeometry({ ...base, markRect: makeRect(200, 20, 80, 70) })).toEqual({ visible: false });
    // Card scrolled completely below marginsClipRect
    expect(computeLeaderGeometry({ ...base, cardRect: makeRect(670, 700, 280, 64) })).toEqual({ visible: false });
  });
});

describe("<LeaderLine /> imperative DOM updates", () => {
  let host: HTMLDivElement;
  let root: Root;
  let rafQueue: FrameRequestCallback[];

  beforeEach(() => {
    rafQueue = [];
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
    });
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const flushRaf = (): void => {
    const pending = rafQueue.splice(0, rafQueue.length);
    for (const cb of pending) cb(16);
  };

  it("updates SVG geometry imperatively on mount and scroll without React re-renders, and hides when inactive", () => {
    const shellRef = createRef<HTMLDivElement>();
    const stageRef = createRef<HTMLDivElement>();
    const marginsRef = createRef<HTMLDivElement>();
    let markTop = 200;
    let markVisible = true;
    let renderCount = 0;

    function Harness({ active }: { active: boolean }) {
      renderCount++;
      return createElement(
        "div",
        { ref: shellRef, className: "dg-shell" },
        createElement(
          "div",
          { ref: stageRef, className: "dg-desk" },
          createElement("div", { className: "dg-scroll", "data-testid": "nested-scroll" })
        ),
        createElement("div", { ref: marginsRef, className: "dg-margins" }),
        createElement(LeaderLine, {
          active,
          shellRef,
          stageClipRef: stageRef,
          marginsClipRef: marginsRef,
          getMarkRect: () => (markVisible ? makeRect(200, markTop, 100, 20) : null),
          getCardRect: () => makeRect(700, 260, 240, 50),
        })
      );
    }

    act(() => {
      root.render(createElement(Harness, { active: true }));
    });

    const shell = shellRef.current!;
    const stage = stageRef.current!;
    const margins = marginsRef.current!;
    Object.defineProperty(shell, "offsetWidth", { value: 1000, configurable: true });
    Object.defineProperty(shell, "offsetHeight", { value: 700, configurable: true });
    vi.spyOn(shell, "getBoundingClientRect").mockReturnValue(makeRect(0, 0, 1000, 700) as DOMRect);
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(makeRect(52, 92, 600, 608) as DOMRect);
    vi.spyOn(margins, "getBoundingClientRect").mockReturnValue(makeRect(652, 92, 348, 608) as DOMRect);

    flushRaf();

    const svg = host.querySelector("svg.dg-leader")!;
    const path = svg.querySelector("path")!;
    const dots = svg.querySelectorAll("circle.dg-leader-dot");
    expect(dots).toHaveLength(2);
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("data-dg-open")).toBe("true");
    expect(svg.getAttribute("viewBox")).toBe("0 0 1000 700");
    expect(path.getAttribute("d")).toBe("M 300 210 H 500 V 285 H 700");
    expect(dots[0]!.getAttribute("cx")).toBe("300");
    expect(dots[0]!.getAttribute("cy")).toBe("210");
    expect(dots[1]!.getAttribute("cx")).toBe("700");
    expect(dots[1]!.getAttribute("cy")).toBe("285");

    const rendersAfterMount = renderCount;

    // Nested scroll inside stageClipRef triggers capture-phase scroll listener -> RAF update with ZERO React re-renders
    markTop = 320;
    const nested = host.querySelector('[data-testid="nested-scroll"]')!;
    nested.dispatchEvent(new Event("scroll", { bubbles: false }));
    flushRaf();

    expect(renderCount).toBe(rendersAfterMount);
    expect(path.getAttribute("d")).toBe("M 300 330 H 500 V 285 H 700");

    // Mark unmounts -> hides line without throwing
    markVisible = false;
    stage.dispatchEvent(new Event("scroll"));
    flushRaf();
    expect(svg.getAttribute("data-dg-open")).toBe("false");

    // Restoring mark and then deactivating immediately sets data-dg-open="false"
    markVisible = true;
    stage.dispatchEvent(new Event("scroll"));
    flushRaf();
    expect(svg.getAttribute("data-dg-open")).toBe("true");

    act(() => {
      root.render(createElement(Harness, { active: false }));
    });
    expect(svg.getAttribute("data-dg-open")).toBe("false");
  });
});
