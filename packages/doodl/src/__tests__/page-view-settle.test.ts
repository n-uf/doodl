// @vitest-environment jsdom
/**
 * Engine stage 4 (ruling 16 item 2): the drag goes on, seamlessly, after a host
 * sync settles it.
 *
 * A host that keeps the document in step mid-gesture (a zoom, a find update, a
 * controlled React prop) changes the page while the pointer is down. The
 * document commits the drag so far as its own step and frees the lock, ending
 * the gesture with the reason `"settled"`. The view then, on the next move with
 * the pointer still down, begins a new gesture of the same kind, on the marks as
 * the sync left them, with the same selection, starting where the pointer was at
 * the settle, so nothing jumps. If the dragged mark is gone, the drag ends.
 *
 * (`facade-parity/` pins the same for `createDoodl`; the facade runs on this at
 * stage 6.)
 */

import { describe, expect, it } from "vitest";
import type { AnnotationDocument } from "../document/annotation-document";
import type { PolygonShape } from "../shapes/polygon/types";
import type { RectShape } from "../shapes/rect/types";
import type { DrawShape } from "../types";
import {
  addView,
  down,
  mountView,
  move,
  pointerEvent,
  rect,
  up,
  useViewRig,
} from "./page-view-harness";

useViewRig();

const marks = (doc: AnnotationDocument, page = "p"): RectShape[] =>
  [...doc.getPageShapes(page)] as unknown as RectShape[];
const byId = (doc: AnnotationDocument, id: string): RectShape =>
  marks(doc).find((s) => s.id === id)!;

/** The same marks with `a` changed by the host (a sync that is not equal). */
const withA = (doc: AnnotationDocument, changes: Record<string, unknown>): DrawShape[] =>
  marks(doc).map((s) => (s.id === "a" ? ({ ...s, ...changes } as unknown as RectShape) : s)) as DrawShape[];

function setup(): ReturnType<typeof mountView> {
  const rig = mountView();
  rig.doc.setPageShapes("p", [rect("a", 10, 10, 60, 40), rect("b", 120, 10, 40, 40)]);
  rig.doc.select(["a"]);
  return rig;
}

describe("a move goes on after a host sync settles it", () => {
  it("the next move begins a new gesture from the pointer, on the marks as the host left them", () => {
    const { doc, canvas } = setup();
    const reasons: Array<string | undefined> = [];
    doc.on("gestureChange", (info, reason) => {
      if (info === null) reasons.push(reason);
    });

    down(canvas, 30, 30);
    move(40, 30); // a: x 20
    expect(doc.gesture?.shapes[0]).toMatchObject({ id: "a", x: 20 });

    // the host's list wins at the sync: a is back at x 10, and 20 wide more
    doc.setPageShapes("p", withA(doc, { x: 10, width: 80 }));
    expect(reasons).toEqual(["settled"]);
    expect(doc.gesture).toBeNull();
    expect(doc.undoCount).toBe(1); // the settled step: a at x 20
    expect(byId(doc, "a")).toMatchObject({ x: 10, width: 80 });

    // nothing has moved the mark since the sync: it is where the host put it
    move(50, 30);
    expect(doc.gesture).not.toBeNull();
    expect(doc.gesture!.kind).toBe("move");
    // the pointer was at x 40 at the settle and is at 50 now: 10 on
    expect(doc.gesture!.shapes[0]).toMatchObject({ id: "a", x: 20, width: 80 });
    expect(doc.getSelection().ids).toEqual(["a"]);

    move(70, 30);
    up(70, 30);
    expect(doc.gesture).toBeNull();
    expect(byId(doc, "a")).toMatchObject({ x: 40, width: 80 });
    expect(doc.undoCount).toBe(2);
    expect(doc.getSelection().ids).toEqual(["a"]);
    doc.undo(); // the moves after the sync
    expect(byId(doc, "a")).toMatchObject({ x: 10, width: 80 });
    doc.undo(); // the moves before it
    expect(byId(doc, "a")).toMatchObject({ x: 10, width: 60 });
  });

  it("an equal sync changes nothing: the drag was never settled, and goes on as it was", () => {
    const { doc, canvas } = setup();
    down(canvas, 30, 30);
    move(40, 30);
    const reasons: unknown[] = [];
    doc.on("gestureChange", (info, reason) => info === null && reasons.push(reason));
    doc.setPageShapes("p", marks(doc) as unknown as DrawShape[]);
    expect(reasons).toEqual([]);
    move(60, 30);
    up(60, 30);
    expect(byId(doc, "a")).toMatchObject({ x: 40 });
    expect(doc.undoCount).toBe(1);
  });

  it("a mouseup straight after the settle adds no step: the settled one holds the drag", () => {
    const { doc, canvas } = setup();
    down(canvas, 30, 30);
    move(50, 30);
    doc.setPageShapes("p", withA(doc, { height: 44 }));
    up(50, 30);
    expect(doc.gesture).toBeNull();
    expect(doc.undoCount).toBe(1);
    expect(byId(doc, "a")).toMatchObject({ x: 10, height: 44 });
    // and the next press is a press of its own
    down(canvas, 30, 30);
    move(40, 30);
    up(40, 30);
    expect(byId(doc, "a")).toMatchObject({ x: 20 });
    expect(doc.undoCount).toBe(2);
  });

  it("a drag whose mark is gone ends there: nothing is moved or brought back", () => {
    const { doc, canvas } = setup();
    down(canvas, 30, 30);
    move(50, 30);
    doc.setPageShapes("p", [rect("n", 100, 60, 20, 20)]);
    expect(doc.gesture).toBeNull();
    move(70, 30);
    expect(doc.gesture).toBeNull();
    move(90, 30);
    up(90, 30);
    expect(marks(doc).map((s) => s.id)).toEqual(["n"]);
    expect(byId(doc, "n")).toMatchObject({ x: 100, y: 60 });
    expect(doc.undoCount).toBe(0); // no step for a mark that was about to be gone
  });

  it("one of the dragged marks gone while others of the selection stay: the drag ends there (ruling 16 item 2)", () => {
    const { doc, canvas } = setup();
    doc.select(["a", "b"]);
    down(canvas, 30, 30);
    move(40, 30);
    doc.setPageShapes("p", marks(doc).filter((s) => s.id !== "b") as unknown as DrawShape[]);
    expect(doc.gesture).toBeNull();
    move(60, 30);
    expect(doc.gesture).toBeNull();
    up(60, 30);
    // the host's list had a at x 10 (its sync wins); nothing followed the pointer
    expect(marks(doc).map((s) => [s.id, s.x])).toEqual([["a", 10]]);
    expect(doc.undoCount).toBe(1); // the settled step only
  });

  it("a dragged mark that is still there but no longer editable is skipped; the rest go on", () => {
    const { doc, canvas } = setup();
    doc.select(["a", "b"]);
    down(canvas, 30, 30);
    move(40, 30);
    doc.setPageShapes("p", [
      byId(doc, "a"),
      { ...byId(doc, "b"), behavior: "staged" } as unknown as DrawShape,
    ]);
    expect(doc.gesture).toBeNull();
    move(60, 30);
    expect(doc.gesture?.shapes.map((s) => s.id)).toEqual(["a"]);
    up(60, 30);
    expect(byId(doc, "a")).toMatchObject({ x: 30 });
    expect(byId(doc, "b")).toMatchObject({ x: 120 });
  });

  it("a sync of another page does not touch the drag", () => {
    const { doc, canvas } = setup();
    addView(doc, "q");
    down(canvas, 30, 30);
    move(40, 30);
    doc.setPageShapes("q", [rect("z", 1, 1, 5, 5)]);
    expect(doc.gesture).not.toBeNull();
    move(50, 30);
    up(50, 30);
    expect(byId(doc, "a")).toMatchObject({ x: 30 });
    expect(doc.undoCount).toBe(1);
  });

  it("a settled drag is followed by a touch or pen the same way", () => {
    const { doc, canvas } = setup();
    canvas.dispatchEvent(pointerEvent("pointerdown", 30, 30));
    window.dispatchEvent(pointerEvent("pointermove", 40, 30));
    doc.setPageShapes("p", withA(doc, { width: 70 }));
    window.dispatchEvent(pointerEvent("pointermove", 55, 30));
    expect(doc.gesture?.shapes[0]).toMatchObject({ x: 25, width: 70 });
    window.dispatchEvent(pointerEvent("pointerup", 55, 30));
    expect(byId(doc, "a")).toMatchObject({ x: 25, width: 70 });
    expect(doc.gesture).toBeNull();
  });
});

describe("a resize goes on with the same handle", () => {
  it("after the settle the corner follows the pointer from where it was", () => {
    const { doc, canvas } = setup();
    // a is 10,10 60x40: its bottom-right handle is at (70, 50)
    down(canvas, 70, 50);
    move(80, 60); // a: 70 x 50
    expect(doc.gesture?.kind).toBe("resize");
    expect(doc.gesture?.shapes[0]).toMatchObject({ width: 70, height: 50 });

    doc.setPageShapes("p", withA(doc, { x: 12 }));
    move(90, 60);
    expect(doc.gesture?.kind).toBe("resize");
    // 10 wider than the host's a (60 wide at x 12), the pointer having moved 10 on from 80; the
    // height is the host's (40): the pointer did not move down
    expect(doc.gesture?.shapes[0]).toMatchObject({ x: 12, width: 70, height: 40 });
    up(90, 60);
    expect(byId(doc, "a")).toMatchObject({ x: 12, width: 70, height: 40 });
  });
});

describe("a vertex drag goes on with the same vertex", () => {
  function polygon(): DrawShape {
    return {
      id: "poly",
      type: "polygon",
      points: [
        { x: 20, y: 20 },
        { x: 120, y: 20 },
        { x: 120, y: 90 },
      ],
      style: { stroke: "#000", strokeWidth: 1, fill: "#0f0", fillOpacity: 0.3 },
    } as unknown as DrawShape;
  }

  it("the dragged vertex follows the pointer after the sync", () => {
    const { doc, canvas } = mountView({ size: { width: 200, height: 120 } });
    doc.setPageShapes("p", [polygon()]);
    doc.select(["poly"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 30, bubbles: true }));
    down(canvas, 120, 20); // on the second vertex
    move(130, 25);
    expect(doc.gesture?.kind).toBe("vertex");

    const live = doc.getPageShapes("p")[0] as unknown as PolygonShape;
    doc.setPageShapes("p", [{ ...live, style: { ...live.style, fill: "#f00" } } as unknown as DrawShape]);
    expect(doc.gesture).toBeNull();
    move(140, 30);
    expect(doc.gesture?.kind).toBe("vertex");
    up(140, 30);
    const done = doc.getPageShapes("p")[0] as unknown as PolygonShape;
    expect(done.points[1]).toEqual({ x: 140, y: 30 });
    expect(done.points[0]).toEqual({ x: 20, y: 20 });
    expect(done.style.fill).toBe("#f00"); // the host's change stays
  });

  it("a vertex that is gone ends the drag", () => {
    const { doc, canvas } = mountView({ size: { width: 200, height: 120 } });
    doc.setPageShapes("p", [polygon()]);
    doc.select(["poly"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 30, bubbles: true }));
    down(canvas, 120, 90); // the third vertex
    move(125, 95);
    doc.setPageShapes("p", [rect("n", 1, 1, 5, 5)]);
    move(130, 95);
    up(130, 95);
    expect(doc.gesture).toBeNull();
    expect(marks(doc).map((s) => s.id)).toEqual(["n"]);
  });

  it("the host removing the polygon mid-drag leaves no vertex editing behind (no dangling id)", () => {
    const { doc, canvas, view } = mountView({ size: { width: 200, height: 120 } });
    const mods = { shift: false, ctrl: false, alt: false };
    doc.setPageShapes("p", [polygon()]);
    doc.select(["poly"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 30, bubbles: true }));
    down(canvas, 120, 90);
    move(125, 95);
    doc.setPageShapes("p", [rect("n", 1, 1, 5, 5)]);
    move(130, 95);
    up(130, 95);
    // Escape has no vertex editing to leave: the view reports the key as not its own
    expect(view.handleKey("Escape", mods)).toBe(false);
    // a touch on the old vertex is the browser's (a scroll), not captured
    canvas.dispatchEvent(pointerEvent("pointerdown", 120, 90));
    expect(doc.gesture).toBeNull();
    window.dispatchEvent(pointerEvent("pointerup", 120, 90));
  });

  it("the polygon removed mid-drag and the pointer lifting with no move after it: no vertex editing left", () => {
    const { doc, canvas, view } = mountView({ size: { width: 200, height: 120 } });
    const mods = { shift: false, ctrl: false, alt: false };
    doc.setPageShapes("p", [polygon()]);
    doc.select(["poly"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 30, bubbles: true }));
    down(canvas, 120, 90);
    move(125, 95);
    doc.setPageShapes("p", [rect("n", 1, 1, 5, 5)]);
    up(125, 95); // no move after the sync
    expect(doc.gesture).toBeNull();
    expect(view.handleKey("Escape", mods)).toBe(false);
    expect(marks(doc).map((s) => s.id)).toEqual(["n"]);
  });
});

describe("what a sync does not settle", () => {
  it("a draw under way goes on and commits its own mark, next to the host's", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect" } });
    down(canvas, 10, 10);
    move(60, 40);
    doc.setPageShapes("p", [rect("h", 120, 10, 30, 30)]);
    expect(doc.gesture).not.toBeNull();
    move(80, 60);
    up(80, 60);
    expect(marks(doc).map((s) => s.id).sort()).toHaveLength(2);
    const drawn = marks(doc).find((s) => s.id !== "h")!;
    expect(drawn).toMatchObject({ x: 10, y: 10, width: 70, height: 50 });
    expect(doc.gesture).toBeNull();
  });

  it("a sync that arrives when the drag has ended leaves nothing behind", () => {
    const { doc, canvas } = setup();
    down(canvas, 30, 30);
    move(50, 30);
    up(50, 30);
    doc.setPageShapes("p", withA(doc, { width: 90 }));
    move(70, 30); // a stray move, no press
    expect(doc.gesture).toBeNull();
    expect(byId(doc, "a")).toMatchObject({ x: 30, width: 90 });
  });
});
