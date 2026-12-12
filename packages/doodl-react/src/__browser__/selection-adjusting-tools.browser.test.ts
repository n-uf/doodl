/**
 * `selectionAdjustingTools` with real input (real Chromium): with the Rect tool still active, the
 * shape just drawn is resized by its handle and moved by its body, and a press elsewhere draws.
 * First with a mouse (the owner's report: "I draw a shape, then I can't adjust it"), then with a
 * finger, inside a scrollable box like a page on a phone.
 *
 * The rules themselves are unit-tested in the core (`packages/doodl/src/__tests__/
 * selection-adjusting-tools.test.ts`); here the browser's own events, cursor and pixels are the
 * point. The option is on the new engine only, which is not on the package entry yet, so the
 * facade is imported by its source path (as `multipage/core-internal.ts` does for the page view).
 * Stage 6b, which makes it `createDoodl`, changes that import.
 */

/// <reference types="@vitest/browser/providers/playwright" />

import { cdp } from "@vitest/browser/context";
import { registerBuiltinShapes } from "@n-uf/doodl";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDoodlNext, type DoodlNext } from "../../../doodl/src/doodl-next";

registerBuiltinShapes();

const W = 600;
const H = 400;
/** The visible height of the scrolling box: the canvas is taller */
const BOX = 300;

type At = [number, number];

let box: HTMLDivElement;
let canvas: HTMLCanvasElement;
let doodl: DoodlNext;
let session: ReturnType<typeof cdp>;

beforeAll(() => {
  session = cdp();
});

beforeEach(async () => {
  box = document.createElement("div");
  box.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${BOX}px;overflow:auto`;
  canvas = document.createElement("canvas");
  canvas.style.cssText = `display:block;width:${W}px;height:${H}px`;
  box.appendChild(canvas);
  document.body.appendChild(box);
  doodl = createDoodlNext(canvas, {
    initialTool: "rect",
    initialStyle: { fill: "#4f46e5", fillOpacity: 0.4, stroke: "#4f46e5", strokeWidth: 2 },
  });
  doodl.setDimensions(W, H);
  await settle();
});

afterEach(() => {
  doodl.destroy();
  box.remove();
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
  await new Promise((done) => setTimeout(done, 40));
};

/** Canvas-relative (x, y) to the main frame's viewport (the test runs in an iframe) */
function toViewport([x, y]: At): { x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return { x: (frame?.left ?? 0) + (r.left + x) * k, y: (frame?.top ?? 0) + (r.top + y) * k };
}

/** The points of a drag from `a` to `b`, `a` first, where the canvas is at the call. */
function path(a: At, b: At): { x: number; y: number }[] {
  const from = toViewport(a);
  const to = toViewport(b);
  return Array.from({ length: 9 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / 8,
    y: from.y + ((to.y - from.y) * i) / 8,
  }));
}

const mouse = (
  type: "mouseMoved" | "mousePressed" | "mouseReleased",
  at: { x: number; y: number },
  held = false
): Promise<unknown> =>
  session.send("Input.dispatchMouseEvent", {
    type,
    ...at,
    button: type === "mouseMoved" && !held ? "none" : "left",
    buttons: held ? 1 : 0,
    clickCount: type === "mouseMoved" ? 0 : 1,
  });

async function mouseDrag(a: At, b: At): Promise<void> {
  const points = path(a, b);
  await mouse("mouseMoved", points[0]!);
  await mouse("mousePressed", points[0]!, true);
  for (const p of points.slice(1)) await mouse("mouseMoved", p, true);
  await mouse("mouseReleased", points[8]!);
  await settle();
}

async function cursorAt(at: At): Promise<string> {
  await mouse("mouseMoved", toViewport(at));
  await settle();
  return getComputedStyle(canvas).cursor;
}

/** The pixel painted at a point: a handle is opaque white inside. */
function isWhite([x, y]: At): boolean {
  const k = canvas.width / W;
  const pixel = canvas.getContext("2d")!.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data;
  return [...pixel].every((channel) => channel === 255);
}

async function fingerDrag(a: At, b: At): Promise<void> {
  const points = path(a, b);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }): Promise<unknown> =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ ...at, id: 1 }] : [] });
  await send("touchStart", points[0]);
  for (const p of points.slice(1)) {
    await send("touchMove", p);
    await new Promise((done) => setTimeout(done, 16));
  }
  await send("touchEnd");
  await settle();
}

/** The rects there are, to whole units. */
const rects = (): number[][] =>
  doodl
    .getAllShapes()
    .map((s) => s as unknown as Record<"x" | "y" | "width" | "height", number>)
    .map((r) => [r.x, r.y, r.width, r.height].map(Math.round));

describe("with the Rect tool active, the shape just drawn can be adjusted", () => {
  it("by mouse: its handle resizes it, its body moves it, elsewhere the next one is drawn", async () => {
    await mouseDrag([60, 60], [200, 160]);
    expect(rects()).toEqual([[60, 60, 140, 100]]);
    expect(isWhite([200, 160])).toBe(true);
    expect(await cursorAt([200, 160])).toBe("nwse-resize");
    expect(await cursorAt([130, 110])).toBe("move");
    expect(await cursorAt([400, 200])).toBe("crosshair");

    await mouseDrag([200, 160], [260, 200]);
    expect(rects()).toEqual([[60, 60, 200, 140]]);
    await mouseDrag([130, 110], [150, 120]);
    expect(rects()).toEqual([[80, 70, 200, 140]]);
    expect(doodl.getTool()).toBe("rect");

    await mouseDrag([400, 60], [500, 160]);
    expect(rects()).toEqual([[80, 70, 200, 140], [400, 60, 100, 100]]);

    // one undo step each
    for (const left of [[[80, 70, 200, 140]], [[60, 60, 200, 140]], [[60, 60, 140, 100]], []]) {
      doodl.undo();
      expect(rects()).toEqual(left);
    }
  });

  it("with the Pen instead, no handle is painted and the press draws", async () => {
    await mouseDrag([60, 60], [200, 160]);
    doodl.setTool("freehand");
    await settle();
    expect(isWhite([200, 160])).toBe(false);
    await mouseDrag([200, 160], [260, 200]);
    expect(doodl.getAllShapes().map((s) => s.type)).toEqual(["rect", "freehand"]);
    expect(rects()[0]).toEqual([60, 60, 140, 100]);
  });

  it("by finger: the same, and the page under it does not scroll", async () => {
    await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    try {
      await fingerDrag([60, 60], [200, 160]);
      expect(rects()).toEqual([[60, 60, 140, 100]]);
      await fingerDrag([200, 160], [260, 220]);
      expect(rects()).toEqual([[60, 60, 200, 160]]);
      await fingerDrag([130, 150], [150, 110]);
      expect(rects()).toEqual([[80, 20, 200, 160]]);
      await fingerDrag([400, 240], [500, 140]);
      expect(rects()).toEqual([[80, 20, 200, 160], [400, 140, 100, 100]]);
      expect(box.scrollTop).toBe(0);
      expect(doodl.getTool()).toBe("rect");
    } finally {
      await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    }
  });
});
