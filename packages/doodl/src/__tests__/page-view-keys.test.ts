// @vitest-environment jsdom
/**
 * The view's side of the key contract with the document binder (engine stage 5).
 *
 * - `handleKey` (what the binder offers a view first): Delete on a hovered vertex removes it
 *   as one undo step through `readShapeText`; Delete with no hovered vertex, or at the minimum
 *   vertex count, is not the view's (false); Escape leaves vertex editing and says so (true);
 *   outside vertex editing, and in a read-only document, the view answers false; with two
 *   views only the one that is editing answers.
 * - Vertex editing belongs to one selected polygon of its page, while that page is the active
 *   one: it ends when the selection moves off the polygon (a press on a mark of another page),
 *   the polygon is gone from the page (an undo, a host sync) or another page (or none) becomes
 *   the active page.
 */

import { describe, expect, it, vi } from "vitest";
import { createAnnotationDocument } from "../document/annotation-document";
import type { PolygonShape } from "../shapes/polygon/types";
import type { DrawShape } from "../types";
import { addView, click, down, hover, move, rect, up, useViewRig } from "./page-view-harness";

useViewRig();

const MODS = { shift: false, ctrl: false, alt: false };
const STYLE = { stroke: "#000", strokeWidth: 1, fill: "#0f0", fillOpacity: 0.3 };

function polygon(points: [number, number][] = [[20, 20], [120, 20], [120, 90], [20, 90]]): DrawShape {
  return {
    id: "poly",
    type: "polygon",
    points: points.map(([x, y]) => ({ x, y })),
    style: STYLE,
  } as unknown as DrawShape;
}

function twoPages() {
  const doc = createAnnotationDocument({
    pages: [
      { id: "1", width: 200, height: 120 },
      { id: "2", width: 200, height: 120 },
    ],
  });
  const one = addView(doc, "1", {}, { width: 200, height: 120 });
  const two = addView(doc, "2", {}, { width: 200, height: 120 });
  return { doc, one, two };
}

/** The polygon is selected and its page's view is in vertex editing. */
function editPolygon(
  doc: ReturnType<typeof createAnnotationDocument>,
  canvas: HTMLCanvasElement,
  pageId: string,
  shape: DrawShape = polygon()
): void {
  doc.setPageShapes(pageId, [shape]);
  doc.select(["poly"]);
  canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 70, clientY: 50, bubbles: true }));
}

const points = (doc: ReturnType<typeof createAnnotationDocument>, pageId: string): number =>
  (doc.getPageShapes(pageId)[0] as unknown as PolygonShape).points.length;

describe("handleKey: Delete", () => {
  it("removes the hovered vertex as one undo step, and reads the text again through readShapeText", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 120, 90);
    const read = vi.spyOn(one.view, "readShapeText");
    expect(one.view.handleKey("Delete", MODS)).toBe(true);
    expect(points(doc, "1")).toBe(3);
    expect(read).toHaveBeenCalledTimes(1);
    expect((read.mock.calls[0]![0] as unknown as PolygonShape).points).toHaveLength(3);
    // one step: a single undo brings the vertex back, and it was the only step
    expect(doc.undo()).toBe(true);
    expect(points(doc, "1")).toBe(4);
    expect(doc.canUndo()).toBe(false);
  });

  it("with no hovered vertex returns false (the binder then deletes the selection)", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    expect(one.view.handleKey("Delete", MODS)).toBe(false);
    expect(points(doc, "1")).toBe(4);
    expect(doc.canUndo()).toBe(false);
  });

  it("at the polygon's minimum vertex count returns false and changes nothing", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1", polygon([[20, 20], [120, 20], [120, 90]]));
    hover(one.canvas, 120, 90);
    expect(one.view.handleKey("Delete", MODS)).toBe(false);
    expect(points(doc, "1")).toBe(3);
    expect(doc.canUndo()).toBe(false);
  });

  it("Backspace is the same key for the view", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 120, 90);
    expect(one.view.handleKey("Backspace", MODS)).toBe(true);
    expect(points(doc, "1")).toBe(3);
  });

  // The hub's ruling (stage 5 follow-ups): a held Delete takes vertices and never the polygon.
  it("a repeated Delete is used up: with no vertex to take it returns true and changes nothing; a single one returns false", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 120, 90);
    expect(one.view.handleKey("Delete", MODS)).toBe(true); // the press takes the hovered vertex
    expect(points(doc, "1")).toBe(3);
    // the key is held: the repeats find no vertex under the pointer and are used up
    expect(one.view.handleKey("Delete", MODS, true)).toBe(true);
    expect(one.view.handleKey("Delete", MODS, true)).toBe(true);
    expect(points(doc, "1")).toBe(3);
    expect(doc.getPageShapes("1")).toHaveLength(1);
    // the vertex's own removal changed the points under a pointer that has not moved: a single press is used up too
    expect(one.view.handleKey("Delete", MODS)).toBe(true);
    expect(points(doc, "1")).toBe(3);
    // once the pointer moves, one more single press with nothing to take is the document's (the binder deletes the selection)
    hover(one.canvas, 60, 55);
    expect(one.view.handleKey("Delete", MODS)).toBe(false);
  });

  it("a repeated Delete over a vertex that cannot go (the minimum count) is used up too", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1", polygon([[20, 20], [120, 20], [120, 90]]));
    hover(one.canvas, 120, 90);
    expect(one.view.handleKey("Delete", MODS, true)).toBe(true);
    expect(points(doc, "1")).toBe(3);
    expect(doc.canUndo()).toBe(false);
  });

  it("a repeated Delete with a vertex under the pointer takes it, as a press does; Escape's repeat is not special", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 120, 90);
    expect(one.view.handleKey("Delete", MODS, true)).toBe(true);
    expect(points(doc, "1")).toBe(3);
    expect(one.view.handleKey("Escape", MODS, true)).toBe(true);
    expect(one.view.handleKey("Escape", MODS, true)).toBe(false);
  });

  // A host sync lands during a vertex drag (it settles the drag) and the button is released with no further
  // move: the release commits nothing, so the hover was of the old points (a Delete took a vertex the pointer
  // was not on). The view reads the hover again when the settled press ends.
  it("a host sync during a vertex drag, then a release with no move: Delete takes the vertex under the pointer", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 20, 20); // on vertex 0
    down(one.canvas, 20, 20);
    move(24, 24); // dragging vertex 0
    // the host reorders the points: the vertex under the pointer (24, 24) is now index 3
    doc.setPageShapes("1", [polygon([[120, 20], [120, 90], [20, 90], [24, 24]])]);
    up(24, 24);
    expect(one.view.handleKey("Delete", MODS)).toBe(true);
    expect(points(doc, "1")).toBe(3);
    const left = (doc.getPageShapes("1")[0] as unknown as PolygonShape).points;
    expect(left).toEqual([{ x: 120, y: 20 }, { x: 120, y: 90 }, { x: 20, y: 90 }]);
  });

  it("points changed under a still pointer (an undo): a Delete with no vertex under it is used up, until the pointer moves", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 70, 55); // on the body
    doc.transact("Edit", (tx) => tx.update({ ...polygon([[20, 20], [120, 20], [120, 90]]) } as never, "1"), { origin: "user" });
    expect(doc.undo()).toBe(true);
    expect(one.view.handleKey("Delete", MODS)).toBe(true);
    expect(one.view.handleKey("Backspace", MODS)).toBe(true);
    expect(points(doc, "1")).toBe(4);
    hover(one.canvas, 71, 55);
    expect(one.view.handleKey("Delete", MODS)).toBe(false);
  });

  it("a change of selection ends the guard", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 70, 55);
    doc.transact("Edit", (tx) => tx.update({ ...polygon([[20, 20], [120, 20], [120, 90]]) } as never, "1"), { origin: "user" });
    doc.undo();
    expect(one.view.handleKey("Delete", MODS)).toBe(true);
    doc.setPageShapes("1", [polygon(), rect("a", 150, 10, 30, 30)]);
    doc.select(["poly", "a"]);
    expect(one.view.handleKey("Delete", MODS)).toBe(false);
  });

  it("outside vertex editing a repeat is not the view's, and neither in a read-only document", () => {
    const { doc, one } = twoPages();
    doc.setPageShapes("1", [polygon()]);
    doc.select(["poly"]);
    expect(one.view.handleKey("Delete", MODS, true)).toBe(false);
    editPolygon(doc, one.canvas, "1");
    doc.setReadOnly(true);
    expect(one.view.handleKey("Delete", MODS, true)).toBe(false);
  });
});

describe("handleKey: Escape and the other cases", () => {
  it("Escape leaves vertex editing and returns true; the next one has nothing to leave", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    expect(one.view.handleKey("Escape", MODS)).toBe(true);
    expect(doc.getSelection().ids).toEqual(["poly"]);
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
  });

  it("outside vertex editing the view answers false to every key", () => {
    const { doc, one } = twoPages();
    doc.setPageShapes("1", [polygon()]);
    doc.select(["poly"]);
    for (const k of ["Delete", "Backspace", "Escape"]) expect(one.view.handleKey(k, MODS)).toBe(false);
    expect(points(doc, "1")).toBe(4);
  });

  it("in a read-only document it answers false", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 120, 90);
    doc.setReadOnly(true);
    for (const k of ["Delete", "Escape"]) expect(one.view.handleKey(k, MODS)).toBe(false);
    expect(points(doc, "1")).toBe(4);
  });

  it("with two views, only the one that is editing answers", () => {
    const { doc, one, two } = twoPages();
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 120, 90);
    expect(two.view.handleKey("Delete", MODS)).toBe(false);
    expect(two.view.handleKey("Escape", MODS)).toBe(false);
    expect(points(doc, "1")).toBe(4);
    expect(one.view.handleKey("Delete", MODS)).toBe(true);
    expect(points(doc, "1")).toBe(3);
  });
});

describe("vertex editing ends with its polygon's selection or presence", () => {
  it("a press on a mark of another page: page 1 is out of vertex editing", () => {
    const { doc, one, two } = twoPages();
    doc.setPageShapes("2", [rect("b", 10, 10, 40, 40)]);
    editPolygon(doc, one.canvas, "1");
    hover(one.canvas, 120, 90);
    click(two.canvas, 20, 20);
    expect(doc.getSelection().ids).toEqual(["b"]);
    // no mode left on page 1: it answers no key, and no hover is left to delete a vertex
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
    expect(one.view.handleKey("Delete", MODS)).toBe(false);
    expect(points(doc, "1")).toBe(4);
  });

  it("a host select of another mark ends it too, and a selection that keeps the polygon on its page does not", () => {
    const { doc, one } = twoPages();
    doc.setPageShapes("2", [rect("b", 10, 10, 40, 40)]);
    editPolygon(doc, one.canvas, "1");
    doc.setPageShapes("1", [polygon(), rect("a", 150, 10, 30, 30)]);
    doc.select(["poly", "a"]);
    expect(one.view.handleKey("Escape", MODS)).toBe(true);
    editPolygon(doc, one.canvas, "1");
    doc.select(["b"]);
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
  });

  // (page-aware review of stage 5, item 1) the selection still holds the polygon, but the active
  // page is another one: the key filter would no longer offer it a key, so the mode ends with it
  // and a Delete cannot take the whole polygon out from under a mode nobody sees.
  it("a selection that keeps the polygon but makes another page the active one ends it", () => {
    const { doc, one } = twoPages();
    doc.setPageShapes("2", [rect("b", 10, 10, 40, 40)]);
    editPolygon(doc, one.canvas, "1");
    expect(doc.activePageId).toBe("1");
    doc.select(["poly", "b"]);
    expect(doc.activePageId).toBe("2");
    expect(doc.getSelection().ids).toEqual(["poly", "b"]);
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
  });

  it("setActivePage to another page, or to none, ends it; setting the same page again does not", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    doc.setActivePage("1");
    expect(one.view.handleKey("Escape", MODS)).toBe(true);
    editPolygon(doc, one.canvas, "1");
    doc.setActivePage("2");
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
    editPolygon(doc, one.canvas, "1");
    doc.setActivePage(null);
    expect(doc.activePageId).toBeNull();
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
  });

  it("an undo that removes the polygon ends it", () => {
    const { doc, one } = twoPages();
    doc.transact("Add", (tx) => tx.add("1", polygon()), { origin: "user" });
    doc.select(["poly"]);
    one.canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 70, clientY: 50, bubbles: true }));
    hover(one.canvas, 120, 90);
    expect(doc.undo()).toBe(true);
    expect(doc.getPageShapes("1")).toHaveLength(0);
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
    // the redo brings the polygon back selected or not, but not in vertex editing
    doc.redo();
    doc.select(["poly"]);
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
  });

  it("a host sync that removes the polygon ends it", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    doc.setPageShapes("1", [rect("a", 10, 10, 30, 30)]);
    expect(one.view.handleKey("Escape", MODS)).toBe(false);
  });

  it("a host sync that leaves the polygon in place does not end it", () => {
    const { doc, one } = twoPages();
    editPolygon(doc, one.canvas, "1");
    doc.setPageShapes("1", [polygon(), rect("a", 150, 10, 30, 30)]);
    expect(one.view.handleKey("Escape", MODS)).toBe(true);
  });
});
