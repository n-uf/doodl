/**
 * Touch and pen on two core page views of one document (engine stage 4; real Chromium, real input),
 * inside a scrollable box like pages on a phone.
 *
 * The page view takes develop's input module: touch and pen come through pointer events (primary
 * pointer only) when `touch` is on, with the canvas's `touch-action` following the tool. A finger
 * drag with a drawing tool draws one mark and does not scroll; with Select a drag on empty paper
 * scrolls the box, a drag on the selected mark moves it, a drag that starts on an unselected mark
 * scrolls. A touch the browser cancels leaves no mark and no undo step; a second finger draws
 * nothing. The selection is the document's: a tap on a mark of page 2 deselects page 1's. With
 * `touch: false` the view listens to no pointer event and leaves `touch-action` to the host.
 *
 * Same CDP input as `touch-draw.browser.test.tsx`: touches are `Input.dispatchTouchEvent` with
 * touch emulation on; the pen is `Input.dispatchMouseEvent` with `pointerType: "pen"`.
 */

/// <reference types="@vitest/browser/providers/playwright" />

import { cdp } from "@vitest/browser/context";
import { registerBuiltinShapes, type DrawShape, type DrawTool } from "@n-uf/doodl";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createAnnotationDocument,
  createPageView,
  type AnnotationDocument,
  type PageView,
} from "./multipage/core-internal";

registerBuiltinShapes();

const W = 600;
const H = 400;
/** The visible height of the scrolling box: the two pages are taller together */
const BOX = 300;
const PAGE_TOP = [0, H + 60] as const;

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 60));
};

type Cdp = ReturnType<typeof cdp>;
let session: Cdp;

beforeAll(async () => {
  session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
});
afterAll(async () => {
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

// ---------------------------------------------------------------------------
// The rig: one document, two page views in a scrolling box
// ---------------------------------------------------------------------------

type PageNumber = 1 | 2;
interface Pt {
  x: number;
  y: number;
}

let box: HTMLDivElement;
let doc: AnnotationDocument;
let views: PageView[] = [];
const canvases: HTMLCanvasElement[] = [];

beforeEach(() => {
  box = document.createElement("div");
  box.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${BOX}px;overflow:auto`;
  const inner = document.createElement("div");
  inner.style.cssText = `position:relative;width:${W}px;height:${H * 2 + 400}px`;
  box.appendChild(inner);
  document.body.appendChild(box);
  canvases.length = 0;
  views = [];
  PAGE_TOP.forEach((top) => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    canvas.style.cssText = `position:absolute;left:0;top:${top}px;display:block;width:${W}px;height:${H}px`;
    inner.appendChild(canvas);
    canvases.push(canvas);
  });
});

afterEach(() => {
  for (const v of views) v.destroy();
  box.remove();
});

function mount(tool: DrawTool, shapes: Partial<Record<PageNumber, DrawShape[]>> = {}, touch = true): void {
  doc = createAnnotationDocument({ tool });
  for (const page of [1, 2] as const) {
    doc.definePage(String(page), { width: W, height: H });
    const view = createPageView(doc, String(page), canvases[page - 1]!, { touch, syncPageSize: false });
    view.setDimensions(W, H);
    views.push(view);
    if (shapes[page]) doc.setPageShapes(String(page), shapes[page]!);
  }
}

const canvas = (page: PageNumber): HTMLCanvasElement => canvases[page - 1]!;
const marks = (page: PageNumber): Array<{ id: string; type: string; x: number; y: number; width: number; height: number }> =>
  doc.getPageShapes(String(page)) as unknown as Array<{
    id: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>;

const rectShape = (id: string): DrawShape =>
  ({
    id,
    type: "rect",
    x: 50,
    y: 50,
    width: 100,
    height: 80,
    style: { fill: "#4f46e5", fillOpacity: 0.4, stroke: "#4f46e5", strokeWidth: 2, strokeOpacity: 1 },
  }) as unknown as DrawShape;

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/** A point of a page's canvas (CSS px from its top left) in the main frame's viewport */
function toViewport(page: PageNumber, x: number, y: number): Pt {
  const r = canvas(page).getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return {
    x: (frame?.left ?? 0) + (r.left + x) * k,
    y: (frame?.top ?? 0) + (r.top + y) * k,
  };
}

type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

const touch = (type: TouchType, points: (Pt & { id: number })[]): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : points,
  });

async function swipe(
  page: PageNumber,
  a: [number, number],
  b: [number, number],
  { steps = 10, end = "touchEnd" as TouchType } = {}
): Promise<void> {
  const from = toViewport(page, ...a);
  const to = toViewport(page, ...b);
  await touch("touchStart", [{ ...from, id: 1 }]);
  for (let i = 1; i <= steps; i++) {
    await touch("touchMove", [
      { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 },
    ]);
    await new Promise((r) => setTimeout(r, 16));
  }
  await touch(end, []);
  await nextFrames(3);
}

const tapAt = (page: PageNumber, x: number, y: number): Promise<void> =>
  swipe(page, [x, y], [x, y], { steps: 0 });

async function penStroke(page: PageNumber, a: [number, number], b: [number, number]): Promise<void> {
  const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", p: Pt, buttons: number) =>
    session.send("Input.dispatchMouseEvent", {
      type,
      x: p.x,
      y: p.y,
      pointerType: "pen",
      ...(type === "mouseMoved" ? null : { button: "left", clickCount: 1 }),
      buttons,
    });
  const from = toViewport(page, ...a);
  const to = toViewport(page, ...b);
  await send("mouseMoved", from, 0);
  await send("mousePressed", from, 1);
  for (let i = 1; i <= 8; i++) {
    await send(
      "mouseMoved",
      { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 },
      1
    );
  }
  await send("mouseReleased", to, 0);
  await nextFrames(3);
}

// ---------------------------------------------------------------------------

describe("drawing tools, on the second page too", () => {
  for (const tool of ["rect", "ellipse", "freehand"] as const) {
    it(`a finger drag with ${tool} draws one mark and the box does not scroll`, async () => {
      mount(tool);
      expect(canvas(1).style.touchAction).toBe("none");
      await swipe(1, [60, 60], [260, 240]);
      expect(marks(1)).toHaveLength(1);
      expect(marks(1)[0]!.type).toBe(tool);
      expect(box.scrollTop).toBe(0);
      expect(doc.undoCount).toBe(1);
    });
  }

  it("a rectangle drawn by touch on page 2 has the dragged size, in that page's units", async () => {
    mount("rect");
    // page 2 starts below the box's visible part: scroll it into view first
    box.scrollTop = PAGE_TOP[1] - 20;
    await nextFrames(2);
    await swipe(2, [60, 60], [260, 140]);
    expect(marks(1)).toHaveLength(0);
    expect(marks(2)).toHaveLength(1);
    expect(marks(2)[0]).toMatchObject({ type: "rect" });
    expect(marks(2)[0]!.x).toBeCloseTo(60, 0);
    expect(marks(2)[0]!.y).toBeCloseTo(60, 0);
    expect(marks(2)[0]!.width).toBeCloseTo(200, 0);
    expect(marks(2)[0]!.height).toBeCloseTo(80, 0);
  });

  it("a pen draws one rectangle (the browser's mouse events after it add none)", async () => {
    mount("rect");
    await penStroke(1, [60, 60], [260, 240]);
    expect(marks(1)).toHaveLength(1);
    expect(marks(1)[0]!.type).toBe("rect");
    expect(doc.undoCount).toBe(1);
  });

  it("a pen draws a freehand stroke", async () => {
    mount("freehand");
    await penStroke(1, [60, 60], [260, 240]);
    expect(marks(1)).toHaveLength(1);
    expect(marks(1)[0]!.type).toBe("freehand");
  });

  it("a touch the browser cancels mid-draw leaves no mark and no undo step; the next drag is a fresh one", async () => {
    mount("rect");
    await swipe(1, [60, 60], [260, 240], { steps: 5, end: "touchCancel" });
    expect(marks(1)).toHaveLength(0);
    expect(doc.canUndo()).toBe(false);
    expect(doc.gesture).toBeNull();
    await swipe(1, [60, 60], [160, 140]);
    expect(marks(1)).toHaveLength(1);
  });

  it("a second finger makes no mark and leaves no half mark", async () => {
    mount("rect");
    const a = toViewport(1, 60, 60);
    const b = toViewport(1, 400, 200);
    await touch("touchStart", [{ ...a, id: 1 }]);
    await touch("touchStart", [{ ...a, id: 1 }, { ...b, id: 2 }]);
    for (let i = 1; i <= 6; i++) {
      await touch("touchMove", [
        { ...toViewport(1, 60 + i * 20, 60 + i * 15), id: 1 },
        { ...toViewport(1, 400 + i * 10, 200 + i * 10), id: 2 },
      ]);
      await new Promise((r) => setTimeout(r, 16));
    }
    await touch("touchEnd", []);
    await nextFrames(3);
    expect(marks(1)).toHaveLength(1);
    expect(marks(1)[0]!.x).toBeCloseTo(60, 0);
    expect(marks(1)[0]!.y).toBeCloseTo(60, 0);
    expect(marks(1)[0]!.width).toBeCloseTo(120, 0);
    expect(marks(1)[0]!.height).toBeCloseTo(90, 0);
  });
});

describe("Select", () => {
  it("lets the page scroll and zoom (touch-action)", () => {
    mount("select", { 1: [rectShape("r1")] });
    expect(canvas(1).style.touchAction).toBe("pan-x pan-y pinch-zoom");
    expect(canvas(2).style.touchAction).toBe("pan-x pan-y pinch-zoom");
  });

  it("a finger drag on empty paper scrolls the box: no mark, no selection, no change", async () => {
    mount("select", { 1: [rectShape("r1")] });
    await swipe(1, [450, 260], [450, 60]);
    expect(box.scrollTop).toBeGreaterThan(60);
    expect(marks(1)).toHaveLength(1);
    expect(marks(1)[0]).toMatchObject({ x: 50, y: 50 });
    expect(doc.getSelection().ids).toEqual([]);
    expect(doc.canUndo()).toBe(false);
  });

  it("a drag that starts on an unselected mark scrolls and does not select it", async () => {
    mount("select", { 1: [rectShape("r1")] });
    await swipe(1, [100, 100], [100, 5]);
    expect(box.scrollTop).toBeGreaterThan(40);
    expect(marks(1)[0]).toMatchObject({ x: 50, y: 50 });
    expect(doc.getSelection().ids).toEqual([]);
  });

  it("a tap on a mark selects it, and the next drag on it moves it without scrolling", async () => {
    mount("select", { 1: [rectShape("r1")] });
    await tapAt(1, 100, 90);
    expect(doc.getSelection().ids).toEqual(["r1"]);
    await swipe(1, [100, 90], [160, 140]);
    expect(box.scrollTop).toBe(0);
    expect(marks(1)[0]!.x).toBeCloseTo(110, 0);
    expect(marks(1)[0]!.y).toBeCloseTo(100, 0);
    expect(doc.undoCount).toBe(1);
  });

  it("a drag on a resize handle of the selection resizes it", async () => {
    mount("select", { 1: [rectShape("r1")] });
    await tapAt(1, 100, 90);
    await swipe(1, [150, 130], [200, 170]);
    expect(box.scrollTop).toBe(0);
    expect(marks(1)[0]!.width).toBeCloseTo(150, 0);
    expect(marks(1)[0]!.height).toBeCloseTo(120, 0);
  });

  it("a touch the browser cancels mid-move puts the mark back, with no undo step, and keeps the selection", async () => {
    mount("select", { 1: [rectShape("r1")] });
    await tapAt(1, 100, 90);
    await swipe(1, [100, 90], [160, 140], { steps: 5, end: "touchCancel" });
    expect(marks(1)[0]).toMatchObject({ x: 50, y: 50 });
    expect(doc.canUndo()).toBe(false);
    expect(doc.getSelection().ids).toEqual(["r1"]);
  });

  it("one selection across the pages: a tap on a mark of page 2 deselects the one on page 1", async () => {
    mount("select", { 1: [rectShape("a")], 2: [rectShape("b")] });
    await tapAt(1, 100, 90);
    expect(doc.getSelection().ids).toEqual(["a"]);
    box.scrollTop = PAGE_TOP[1] - 20;
    await nextFrames(2);
    await tapAt(2, 100, 90);
    expect(doc.getSelection().ids).toEqual(["b"]);
    expect([...doc.getSelection().byPage.keys()]).toEqual(["2"]);
  });
});

describe("touch: false", () => {
  it("sets no touch-action, hears no pointer event: a finger drag draws nothing", async () => {
    mount("rect", {}, false);
    expect(canvas(1).style.touchAction).toBeFalsy();
    await swipe(1, [60, 60], [260, 240]);
    expect(marks(1)).toHaveLength(0);
    expect(doc.gesture).toBeNull();
    expect(doc.canUndo()).toBe(false);
  });

  it("the mouse still draws (through mouse events)", async () => {
    mount("rect", {}, false);
    const from = toViewport(1, 60, 60);
    const to = toViewport(1, 260, 240);
    const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", p: Pt, buttons: number) =>
      session.send("Input.dispatchMouseEvent", {
        type,
        x: p.x,
        y: p.y,
        ...(type === "mouseMoved" ? null : { button: "left", clickCount: 1 }),
        buttons,
      });
    await send("mouseMoved", from, 0);
    await send("mousePressed", from, 1);
    await send("mouseMoved", { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, 1);
    await send("mouseMoved", to, 1);
    await send("mouseReleased", to, 0);
    await nextFrames(3);
    expect(marks(1)).toHaveLength(1);
  });
});
