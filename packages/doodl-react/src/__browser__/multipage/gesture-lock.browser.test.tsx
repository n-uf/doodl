/**
 * One gesture lock per document. Flip rule: every `it.fails` here is red the moment its behaviour exists, so the stage named on it flips it to `it` in that same stage.
 *
 * Pages that are views of one document share one gesture lock: while one pointer gesture (a draw, a
 * move) is under way on a page, a press on another page starts nothing, and the gesture stays
 * clamped to the page it began on, also when the pointer leaves it. Today each page has its own
 * engine and nothing stops two pages gesturing at once.
 *
 * Real input: a mouse held down through CDP `Input.dispatchMouseEvent`, and a second pointer as a
 * touch (touch emulation on), so the two gestures overlap in time. The lock itself is also
 * unit-tested on the document model (`packages/doodl/src/document/__tests__/gestures.test.ts`).
 */

/// <reference types="@vitest/browser/providers/playwright" />

import { cdp, userEvent } from "@vitest/browser/context";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  mountMultiPage,
  PAGE_HEIGHT,
  type MultiPageHarness,
  type PageNumber,
} from "./adapter";
import { rectsOf, settle, type Point, type PositionedDrag } from "./input";

let h: MultiPageHarness | null = null;
function hn(): MultiPageHarness {
  if (!h) throw new Error("harness is not mounted");
  return h;
}
afterEach(() => {
  h?.unmount();
  h = null;
});

// ---------------------------------------------------------------------------
// A held mouse and a touch, through CDP (the test runs in an iframe of the main frame)
// ---------------------------------------------------------------------------

type Cdp = ReturnType<typeof cdp>;
let session: Cdp;

beforeAll(async () => {
  session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
});
afterAll(async () => {
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

/** A point of a page's canvas (CSS px from its top left) in the main frame's viewport. */
function toViewport(page: PageNumber, at: Point): Point {
  const r = hn().canvas(page).getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return {
    x: (frame?.left ?? 0) + (r.left + at.x) * k,
    y: (frame?.top ?? 0) + (r.top + at.y) * k,
  };
}

const mouse = (
  type: "mousePressed" | "mouseMoved" | "mouseReleased",
  page: PageNumber,
  at: Point,
): Promise<unknown> =>
  session.send("Input.dispatchMouseEvent", {
    type,
    ...toViewport(page, at),
    button: type === "mouseMoved" ? "none" : "left",
    buttons: type === "mouseReleased" ? 0 : 1,
    clickCount: type === "mouseMoved" ? 0 : 1,
  });

const touch = (
  type: "touchStart" | "touchMove" | "touchEnd",
  page: PageNumber,
  at: Point,
): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" ? [] : [{ ...toViewport(page, at), id: 1 }],
  });

describe("one gesture lock across two pages", () => {
  // Holds today and after: a plain `it`. A touch alone draws on page 2, so in the test below the
  // touch is a working pointer and page 2 stays empty only because of the lock, not because the
  // touch helper or the page 2 mount is broken (an `it.fails` passes on any thrown error).
  it("a touch alone draws a rect on page 2", async () => {
    h = await mountMultiPage({ scale: 1, tool: "rect" });

    await touch("touchStart", 2, { x: 60, y: 60 });
    await touch("touchMove", 2, { x: 90, y: 90 });
    await touch("touchMove", 2, { x: 120, y: 110 });
    await touch("touchEnd", 2, { x: 120, y: 110 });
    await settle(80);

    expect(hn().pageShapes(1)).toHaveLength(0);
    expect(hn().pageShapes(2)).toHaveLength(1);
    const rect = rectsOf(hn(), 2)[0]!;
    expect(rect.x).toBeCloseTo(60, 0);
    expect(rect.width).toBeCloseTo(60, 0);
  });

  // Stage 4 flips it (a page view takes the document's lock before it starts a gesture).
  it.fails("a press on page 2 while a draw is under way on page 1 starts nothing", async () => {
    h = await mountMultiPage({ scale: 1, tool: "rect" });

    await mouse("mousePressed", 1, { x: 40, y: 40 });
    await mouse("mouseMoved", 1, { x: 90, y: 80 });
    // a second pointer draws on page 2 while the mouse is still held on page 1
    await touch("touchStart", 2, { x: 60, y: 60 });
    await touch("touchMove", 2, { x: 120, y: 110 });
    await touch("touchEnd", 2, { x: 120, y: 110 });
    await mouse("mouseMoved", 1, { x: 130, y: 100 });
    await mouse("mouseReleased", 1, { x: 130, y: 100 });
    await settle(80);

    expect(hn().pageShapes(2)).toHaveLength(0);
    expect(hn().pageShapes(1)).toHaveLength(1);
    const rect = rectsOf(hn(), 1)[0]!;
    expect(rect.x).toBeCloseTo(40, 0);
    expect(rect.width).toBeCloseTo(90, 0);
    // and the selection is the page 1 rect alone
    expect(hn().selection().pages).toEqual([1]);
  });

  // Holds today (the engine clamps a draw to its canvas and the pointer is captured by it). A plain
  // `it`, a guard: the page view of stage 4 must keep it, now clamped by the document's gesture page.
  it("a drag-draw from page 1 into page 2 is clamped to page 1", async () => {
    h = await mountMultiPage({ scale: 1, tool: "rect" });

    await userEvent.dragAndDrop(hn().canvas(1), hn().canvas(2), {
      sourcePosition: { x: 100, y: 100 },
      targetPosition: { x: 250, y: 60 },
    } as PositionedDrag);
    await settle();

    expect(hn().pageShapes(2)).toHaveLength(0);
    expect(hn().pageShapes(1)).toHaveLength(1);
    const rect = rectsOf(hn(), 1)[0]!;
    expect(rect.x).toBeCloseTo(100, 0);
    expect(rect.y).toBeCloseTo(100, 0);
    expect(rect.width).toBeCloseTo(150, 0);
    // it ends at the bottom edge of page 1 (200 page units), not 60 units into page 2
    expect(rect.y + rect.height).toBeCloseTo(PAGE_HEIGHT, 0);
  });

  // Holds today, a guard like the one above, at a buffer twice the CSS size.
  it("the same drag at devicePixelRatio 2 is clamped to page 1 as well", async () => {
    Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
    try {
      h = await mountMultiPage({ scale: 1, tool: "rect" });
      expect(hn().canvas(1).width).toBe(600);

      await userEvent.dragAndDrop(hn().canvas(1), hn().canvas(2), {
        sourcePosition: { x: 100, y: 100 },
        targetPosition: { x: 250, y: 60 },
      } as PositionedDrag);
      await settle();

      expect(hn().pageShapes(2)).toHaveLength(0);
      expect(hn().pageShapes(1)).toHaveLength(1);
      const rect = rectsOf(hn(), 1)[0]!;
      expect(rect.x).toBeCloseTo(100, 0);
      expect(rect.width).toBeCloseTo(150, 0);
      expect(rect.y + rect.height).toBeCloseTo(PAGE_HEIGHT, 0);
    } finally {
      delete (window as { devicePixelRatio?: number }).devicePixelRatio;
    }
  });
});
