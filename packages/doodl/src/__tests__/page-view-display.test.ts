// @vitest-environment jsdom
/**
 * Engine stage 4: a page view's display and hit areas are develop's.
 *
 * Hit areas are in CSS pixels, constant on screen at any scale; the device pixel
 * ratio cap sizes only the canvas buffer; `minStrokePx` floors the drawn stroke
 * and the hit tests use the same width. The view also keeps the document's page
 * size, hands out hit tests in page units, and shows two views of one document.
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_HIT_TOLERANCE } from "../config";
import { getToolCursor } from "../tools";
import type { DrawShape } from "../types";
import {
  addView,
  click,
  drag,
  mountView,
  rect,
  setDevicePixelRatio,
  useViewRig,
} from "./page-view-harness";
import { createAnnotationDocument } from "../document/annotation-document";

useViewRig();

/** A stroke-only rect: hit on its outline only. */
function outline(id: string, x: number, y: number, w: number, h: number): DrawShape {
  return {
    id,
    type: "rect",
    x,
    y,
    width: w,
    height: h,
    style: { stroke: "#000", strokeWidth: 1 },
  } as DrawShape;
}

const BIG = { width: 600, height: 400 };

describe("hit areas are constant on screen, in CSS pixels", () => {
  for (const scale of [0.25, 1, 4]) {
    it(`at scale ${scale}: a point inside the tolerance hits the outline, one outside misses`, () => {
      const { doc, view } = mountView({ view: { scale }, size: BIG });
      // 100..200 x 100..160 in page units (the canvas shows 600/scale x 400/scale of them)
      doc.setPageShapes("p", [outline("o", 100 / scale, 100 / scale, 100 / scale, 60 / scale)]);
      const edgeX = 100 / scale;
      const midY = 130 / scale;
      const near = (DEFAULT_HIT_TOLERANCE - 2) / scale;
      const far = (DEFAULT_HIT_TOLERANCE + 4) / scale;
      expect(view.hitTest({ x: edgeX - near, y: midY })?.id).toBe("o");
      expect(view.hitTest({ x: edgeX + near, y: midY })?.id).toBe("o");
      expect(view.hitTest({ x: edgeX - far, y: midY })).toBeNull();
    });
  }

  it("the press uses the same area: a real click a few CSS pixels off the outline selects it", () => {
    const { doc, canvas } = mountView({ view: { scale: 0.5 }, size: BIG });
    doc.setPageShapes("p", [outline("o", 200, 200, 200, 120)]);
    // client x = units x scale: the outline's left edge is at 100 CSS px
    click(canvas, 100 - (DEFAULT_HIT_TOLERANCE - 2), 130);
    expect(doc.getSelection().ids).toEqual(["o"]);
    click(canvas, 100 - (DEFAULT_HIT_TOLERANCE + 6), 130);
    expect(doc.getSelection().ids).toEqual([]);
  });

  it("a change of scale at run time reaches the hit test (the index is rebuilt)", () => {
    const { doc, view } = mountView({ size: BIG });
    doc.setPageShapes("p", [outline("o", 100, 100, 100, 60)]);
    const off = DEFAULT_HIT_TOLERANCE * 2 - 2; // CSS px 10: outside at scale 1
    expect(view.hitTest({ x: 100 - off, y: 130 })).toBeNull();
    view.setScale(0.5); // the same units are 5 CSS px: inside
    expect(view.hitTest({ x: 100 - off, y: 130 })?.id).toBe("o");
    view.setScale(1);
    expect(view.hitTest({ x: 100 - off, y: 130 })).toBeNull();
  });

  it("the page size follows the scale: a 600 x 400 canvas at scale 2 is a 300 x 200 page", () => {
    const { doc, view } = mountView({ view: { scale: 2 }, size: BIG });
    expect(doc.getPageInfo("p")).toMatchObject({ width: 300, height: 200 });
    view.setScale(1);
    expect(doc.getPageInfo("p")).toMatchObject({ width: 600, height: 400 });
  });
});

describe("the device pixel ratio cap sizes the buffer and nothing else", () => {
  it("a display ratio of 3 with a cap of 2 gives a buffer of twice the CSS size", () => {
    setDevicePixelRatio(3);
    const { canvas } = mountView({
      view: { performanceConfig: { rendering: { maxDevicePixelRatio: 2 } } },
      size: { width: 200, height: 100 },
    });
    expect(canvas.width).toBe(400);
    expect(canvas.height).toBe(200);
  });

  it("no cap: the display's ratio", () => {
    setDevicePixelRatio(3);
    const { canvas } = mountView({ size: { width: 200, height: 100 } });
    expect(canvas.width).toBe(600);
  });

  it("setMaxDevicePixelRatio resizes the buffer at once; pointer input and hit tests are in CSS pixels throughout", () => {
    setDevicePixelRatio(3);
    const { doc, view, canvas } = mountView({ doc: { tool: "rect" }, size: { width: 200, height: 100 } });
    expect(canvas.width).toBe(600);
    view.setMaxDevicePixelRatio(1);
    expect(canvas.width).toBe(200);
    drag(canvas, [10, 10], [60, 40]);
    expect(doc.getPageShapes("p")[0]).toMatchObject({ x: 10, y: 10, width: 50, height: 30 });
    view.setMaxDevicePixelRatio(undefined);
    expect(canvas.width).toBe(600);
  });
});

describe("minStrokePx", () => {
  it("floors the drawn stroke, and the hit test uses the floored width", () => {
    const { doc, view } = mountView({ view: { scale: 0.25 }, size: BIG });
    doc.setPageShapes("p", [outline("o", 400, 400, 400, 240)]);
    // a stroke of 1 unit is 0.25 CSS px at this scale; 14 CSS px off the outline is out of reach
    const off = 14 / 0.25;
    expect(view.hitTest({ x: 400 - off, y: 520 })).toBeNull();
    // a floor of 40 CSS px draws it 40 wide: the point is inside half of that
    view.setMinStrokePx(40);
    expect(view.hitTest({ x: 400 - off, y: 520 })?.id).toBe("o");
    view.setMinStrokePx(undefined);
    expect(view.hitTest({ x: 400 - off, y: 520 })).toBeNull();
  });

  it("is an option at creation", () => {
    const { doc, view } = mountView({ view: { scale: 0.25, minStrokePx: 40 }, size: BIG });
    doc.setPageShapes("p", [outline("o", 400, 400, 400, 240)]);
    expect(view.hitTest({ x: 400 - 14 / 0.25, y: 520 })?.id).toBe("o");
  });
});

describe("two views of one document", () => {
  it("a mark picked on one page deselects the one on the other: one selection", () => {
    const doc = createAnnotationDocument();
    const one = addView(doc, "1");
    const two = addView(doc, "2");
    doc.setPageShapes("1", [rect("a", 10, 10, 40, 40)]);
    doc.setPageShapes("2", [rect("b", 10, 10, 40, 40)]);
    click(one.canvas, 20, 20);
    expect(doc.getSelection().ids).toEqual(["a"]);
    click(two.canvas, 20, 20);
    expect(doc.getSelection().ids).toEqual(["b"]);
  });

  it("a press on bare paper of the second page clears the selection of the first", () => {
    const doc = createAnnotationDocument();
    const one = addView(doc, "1");
    const two = addView(doc, "2");
    doc.setPageShapes("1", [rect("a", 10, 10, 40, 40)]);
    click(one.canvas, 20, 20);
    expect(doc.getSelection().ids).toEqual(["a"]);
    click(two.canvas, 150, 80);
    expect(doc.getSelection().ids).toEqual([]);
  });

  it("a Shift press on the other page adds to the selection: one mark on each page", () => {
    const doc = createAnnotationDocument();
    const one = addView(doc, "1");
    const two = addView(doc, "2");
    doc.setPageShapes("1", [rect("a", 10, 10, 40, 40)]);
    doc.setPageShapes("2", [rect("b", 10, 10, 40, 40)]);
    click(one.canvas, 20, 20);
    click(two.canvas, 20, 20, { shiftKey: true });
    expect([...doc.getSelection().ids].sort()).toEqual(["a", "b"]);
    expect(doc.getSelection().byPage.size).toBe(2);
    // Shift again toggles it off
    click(two.canvas, 20, 20, { shiftKey: true });
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("drawing on each page leaves exactly the last mark selected", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    const one = addView(doc, "1");
    const two = addView(doc, "2");
    drag(one.canvas, [10, 10], [60, 40]);
    drag(two.canvas, [20, 20], [90, 60]);
    expect(doc.getSelection().ids).toHaveLength(1);
    expect(doc.getSelection().ids[0]).toBe(doc.getPageShapes("2")[0]!.id);
    expect(doc.undoCount).toBe(2);
  });

  it("one gesture lock: a press on page 2 while a draw runs on page 1 starts nothing", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    const one = addView(doc, "1");
    const two = addView(doc, "2");
    one.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10, bubbles: true }));
    two.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 20, clientY: 20, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 60, clientY: 40 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 60, clientY: 40 }));
    expect(doc.getPageShapes("2")).toHaveLength(0);
    expect(doc.getPageShapes("1")).toHaveLength(1);
    expect(doc.gesture).toBeNull();
  });

  it("one gesture lock: a Select press on page 2 while a move runs on page 1 changes no selection", () => {
    const doc = createAnnotationDocument();
    const one = addView(doc, "1");
    const two = addView(doc, "2");
    doc.setPageShapes("1", [rect("a", 10, 10, 40, 40)]);
    doc.setPageShapes("2", [rect("b", 10, 10, 40, 40)]);
    doc.select(["a"]);
    one.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 20, clientY: 20, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 40, clientY: 20 }));
    expect(doc.gesture?.kind).toBe("move");
    // a press on page 2's mark, and on its bare paper: neither touches the selection
    two.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 20, clientY: 20, bubbles: true }));
    expect(doc.getSelection().ids).toEqual(["a"]);
    two.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 150, clientY: 80, bubbles: true }));
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(doc.gesture?.kind).toBe("move");
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 60, clientY: 20 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 60, clientY: 20 }));
    expect(doc.getPageShapes("1")[0]).toMatchObject({ x: 50 });
    expect(doc.getPageShapes("2")[0]).toMatchObject({ x: 10 });
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(doc.gesture).toBeNull();
  });

  it("a draw dragged out of its page stays clamped to it", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    const one = addView(doc, "1");
    addView(doc, "2");
    drag(one.canvas, [100, 50], [900, 400]);
    expect(doc.getPageShapes("1")[0]).toMatchObject({ x: 100, y: 50, width: 100, height: 50 });
    expect(doc.getPageShapes("2")).toHaveLength(0);
  });

  it("a tool change reaches every view: the cursor of each canvas follows", () => {
    const doc = createAnnotationDocument();
    const one = addView(doc, "1");
    const two = addView(doc, "2");
    doc.setTool("rect");
    const cursor = getToolCursor("rect", doc.style.stroke);
    expect(one.canvas.style.cursor).toBe(cursor);
    expect(two.canvas.style.cursor).toBe(cursor);
  });

  it("views come and go: the marks, the selection and the history stay in the document", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    const one = addView(doc, "1");
    drag(one.canvas, [10, 10], [60, 40]);
    one.view.destroy();
    expect(doc.viewCount("1")).toBe(0);
    const again = addView(doc, "1");
    expect(doc.getPageShapes("1")).toHaveLength(1);
    expect(doc.undoCount).toBe(1);
    doc.setTool("select");
    click(again.canvas, 30, 20);
    expect(doc.getSelection().ids).toHaveLength(1);
  });
});
