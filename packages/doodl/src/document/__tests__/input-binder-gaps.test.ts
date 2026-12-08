// @vitest-environment jsdom
/**
 * The binder with views that come and go, and a document whose active page is not where the work is
 * (page-aware review of stage 5, item 6): the cases the first stage-5 tests did not cover.
 *
 * - unmounting the active view while it is busy or in vertex editing, then Delete, Ctrl+Z, Escape and a remount;
 * - a host sync that moves the edited polygon to another page;
 * - `activePageId === null`.
 *
 * Each ends with the document and the binder in a state the next key can still use.
 */

import { afterEach, describe, expect, it } from "vitest";
import { click, installCanvasStubs, key, pointer } from "../../__tests__/doodl-harness";
import { createPageView, type PageView } from "../../page-view";
import type { DrawShape } from "../../types";
import { createAnnotationDocument, type AnnotationDocument } from "../annotation-document";
import { bindDocumentInput } from "../input-binder";

const STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };
const MODS = { shift: false, ctrl: false, alt: false };

const rect = (id: string, x: number, y = 10): DrawShape =>
  ({ id, type: "rect", x, y, width: 30, height: 30, style: STYLE }) as unknown as DrawShape;

const SQUARE = [
  { x: 20, y: 20 },
  { x: 120, y: 20 },
  { x: 120, y: 90 },
  { x: 20, y: 90 },
];
const square = (): DrawShape =>
  ({ id: "poly", type: "polygon", points: SQUARE.map((p) => ({ ...p })), style: STYLE }) as unknown as DrawShape;

interface Rig {
  doc: AnnotationDocument;
  root: HTMLDivElement;
  c1: HTMLCanvasElement;
  c2: HTMLCanvasElement;
  views: { one: PageView | null; two: PageView | null };
  mount: (n: 1 | 2) => PageView;
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
});

function mountRig(): Rig {
  installCanvasStubs();
  const root = document.createElement("div");
  const c1 = document.createElement("canvas");
  const c2 = document.createElement("canvas");
  for (const c of [c1, c2]) {
    c.width = 200;
    c.height = 100;
  }
  root.append(c1, c2);
  document.body.appendChild(root);
  const doc = createAnnotationDocument({
    pages: [
      { id: 1, width: 200, height: 100 },
      { id: 2, width: 200, height: 100 },
    ],
  });
  const views: Rig["views"] = { one: null, two: null };
  const mount = (n: 1 | 2): PageView => {
    const view = createPageView(doc, n, n === 1 ? c1 : c2);
    views[n === 1 ? "one" : "two"] = view;
    return view;
  };
  mount(1);
  mount(2);
  const unbind = bindDocumentInput(doc, root);
  cleanups.push(() => {
    unbind();
    views.one?.destroy();
    views.two?.destroy();
    root.remove();
  });
  return { doc, root, c1, c2, views, mount };
}

const dblclick = (c: HTMLCanvasElement, x: number, y: number): void => {
  c.dispatchEvent(new MouseEvent("dblclick", { clientX: x, clientY: y, bubbles: true }));
};
const moveOver = (c: HTMLCanvasElement, x: number, y: number): void => {
  c.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
};
const ids = (doc: AnnotationDocument, page: number): string[] => doc.getPageShapes(page).map((s) => s.id);
const pointsOf = (doc: AnnotationDocument, page: number): number =>
  (doc.getPageShapes(page)[0] as unknown as { points: unknown[] }).points.length;

describe("unmounting the active view", () => {
  it("while it is busy: its drag is dropped with no step, and Delete, Ctrl+Z, Escape and a remount work", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [rect("a", 10), rect("b", 100)]);
    m.doc.transact("Add", (tx) => tx.add(1, rect("c", 150, 60)), { origin: "user" });
    click(m.c1, 20, 20); // a selected
    pointer(m.c1, "down", 20, 20); // the next press drags it
    pointer(m.c1, "move", 60, 20);
    expect(m.doc.gesture?.kind).toBe("move");
    m.views.one!.destroy();
    m.views.one = null;
    expect(m.doc.gesture).toBeNull();
    expect((m.doc.getPageShapes(1).find((s) => s.id === "a") as unknown as { x: number }).x).toBe(10);
    // the pointer lifting later (the view is gone) changes nothing
    pointer(m.c1, "up", 60, 20);
    expect(m.doc.canUndo()).toBe(true); // only the "Add" of c
    expect(m.doc.getSelection().ids).toEqual(["a"]);
    m.root.focus();
    // Delete: the document's, on the selection
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(ids(m.doc, 1)).toEqual(["b", "c"]);
    // Ctrl+Z puts it back, one step
    expect(key(m.root, "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect(ids(m.doc, 1)).toEqual(["a", "b", "c"]);
    // Escape: nothing runs, the selection is cleared (level 4)
    expect(key(m.root, "Escape").defaultPrevented).toBe(true);
    expect(m.doc.getSelection().ids).toEqual([]);
    // a remount takes presses again and keys reach its page
    const again = m.mount(1);
    expect(again.isBusy()).toBe(false);
    click(m.c1, 20, 20);
    expect(m.doc.getSelection().ids).toEqual(["a"]);
    pointer(m.c1, "down", 20, 20);
    pointer(m.c1, "move", 60, 20);
    expect(m.doc.gesture?.kind).toBe("move");
    expect(key(m.root, "Escape").defaultPrevented).toBe(true); // level 2 on the new view
    expect(m.doc.gesture).toBeNull();
    pointer(m.c1, "up", 60, 20);
    expect((m.doc.getPageShapes(1).find((s) => s.id === "a") as unknown as { x: number }).x).toBe(10);
  });

  it("in vertex editing: Delete removes the whole polygon (no mode is left), Ctrl+Z brings it back, a remount can edit it again", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [square()]);
    m.doc.select(["poly"]);
    dblclick(m.c1, 70, 55);
    m.root.focus();
    moveOver(m.c1, 120, 90); // over a vertex
    m.views.one!.destroy();
    m.views.one = null;
    // no view holds the hover: Delete is the document's
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(ids(m.doc, 1)).toEqual([]);
    expect(key(m.root, "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect(pointsOf(m.doc, 1)).toBe(4);
    expect(m.doc.getSelection().ids).toEqual(["poly"]);
    // Escape clears the selection: there is no mode to leave
    expect(key(m.root, "Escape").defaultPrevented).toBe(true);
    expect(m.doc.getSelection().ids).toEqual([]);
    // remounted: it starts with no mode, and can enter vertex editing and take a vertex
    const again = m.mount(1);
    expect(again.handleKey("Escape", MODS)).toBe(false);
    m.doc.select(["poly"]);
    dblclick(m.c1, 70, 55);
    moveOver(m.c1, 120, 90);
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(pointsOf(m.doc, 1)).toBe(3);
  });

  it("in vertex editing, the other page's view is not asked and nothing throws", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [square()]);
    m.doc.select(["poly"]);
    dblclick(m.c1, 70, 55);
    m.root.focus();
    m.views.two!.destroy();
    m.views.two = null;
    moveOver(m.c1, 120, 90);
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(pointsOf(m.doc, 1)).toBe(3); // page 1's view is still there and took the vertex
  });
});

describe("a host sync that moves the edited polygon to another page", () => {
  it("both views are out of vertex editing; Delete removes the whole polygon from its new page in one step", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [square()]);
    m.doc.select(["poly"]);
    dblclick(m.c1, 70, 55);
    m.root.focus();
    moveOver(m.c1, 120, 90);
    // the host takes the polygon off page 1 and puts it on page 2, and selects it there
    m.doc.setPageShapes(1, []);
    m.doc.setPageShapes(2, [square()]);
    m.doc.select(["poly"]);
    expect(m.doc.activePageId).toBe("2");
    expect(m.views.one!.handleKey("Escape", MODS)).toBe(false);
    expect(m.views.two!.handleKey("Escape", MODS)).toBe(false);
    // the hover index of page 1 does not follow the polygon: Delete is the whole polygon, once
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(ids(m.doc, 2)).toEqual([]);
    expect(m.doc.undo()).toBe(true);
    expect(pointsOf(m.doc, 2)).toBe(4);
    expect(m.doc.canUndo()).toBe(false);
  });

  it("page 2's view can enter vertex editing on it afterwards, with a fresh hover", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [square()]);
    m.doc.select(["poly"]);
    dblclick(m.c1, 70, 55);
    moveOver(m.c1, 120, 90);
    m.doc.setPageShapes(1, []);
    m.doc.setPageShapes(2, [square()]);
    m.doc.select(["poly"]);
    m.root.focus();
    dblclick(m.c2, 70, 55);
    // nothing is hovered on page 2 yet: Delete is the whole polygon's rule, a single press
    expect(m.views.two!.handleKey("Delete", MODS)).toBe(false);
    moveOver(m.c2, 20, 90);
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(pointsOf(m.doc, 2)).toBe(3);
  });
});

describe("activePageId === null", () => {
  it("keys still reach the document: Delete, Ctrl+Z and Escape act on the selection, no view is asked", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [rect("a", 10), rect("b", 100)]);
    m.doc.select(["a"]);
    m.root.focus();
    m.doc.setActivePage(null);
    expect(m.doc.activePageId).toBeNull();
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(ids(m.doc, 1)).toEqual(["b"]);
    expect(key(m.root, "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect(ids(m.doc, 1)).toEqual(["a", "b"]);
    m.doc.select(["a"]);
    m.doc.setActivePage(null);
    expect(key(m.root, "Escape").defaultPrevented).toBe(true);
    expect(m.doc.getSelection().ids).toEqual([]);
  });

  it("extended keys with no active page do nothing and are not prevented", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [rect("a", 10), rect("b", 100)]);
    m.root.focus();
    m.doc.setActivePage(null);
    expect(key(m.root, "a", { ctrl: true }).defaultPrevented).toBe(false);
    expect(m.doc.getSelection().ids).toEqual([]);
    expect(() => key(m.root, "ArrowRight")).not.toThrow();
  });

  it("a press on a page makes it the active one again, and vertex editing works there", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [square()]);
    m.doc.setActivePage(null);
    click(m.c1, 70, 55); // selects the polygon; its page is active
    expect(m.doc.activePageId).toBe("1");
    expect(m.doc.getSelection().ids).toEqual(["poly"]);
    dblclick(m.c1, 70, 55);
    m.root.focus();
    moveOver(m.c1, 120, 90);
    expect(key(m.root, "Delete").defaultPrevented).toBe(true);
    expect(pointsOf(m.doc, 1)).toBe(3);
  });

  it("a view's own handleKey and vertex editing end at null, and nothing is left to answer a key", () => {
    const m = mountRig();
    m.doc.setPageShapes(1, [square()]);
    m.doc.select(["poly"]);
    dblclick(m.c1, 70, 55);
    m.doc.setActivePage(null);
    for (const k of ["Delete", "Backspace", "Escape"]) expect(m.views.one!.handleKey(k, MODS)).toBe(false);
    expect(pointsOf(m.doc, 1)).toBe(4);
  });
});
