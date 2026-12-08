// @vitest-environment jsdom
/**
 * Facade parity: `createDoodl` and a root binding on one page (page-aware review of stage 5, item 6).
 *
 * A host page can hold a `createDoodl` canvas (its own surface-scope key binding) next to a document whose
 * pages sit in a root (`bindDocumentInput`, root scope). Both hear the window's keys, so the key arbiter and
 * the Escape table must keep them apart:
 *
 * - a key aimed at the root is the root binding's, a key aimed at the canvas is the instance's;
 * - a key aimed at the page (body) goes to the binding pressed last, when both are in scope of it;
 * - Escape with a gesture under way (level 2) is the busy side's, wherever it was aimed and whoever was pressed
 *   last, and never touches the other side's selection.
 *
 * Runs on both engines (the instance is `makeDoodl`'s).
 */

import { afterEach, describe, expect, test } from "vitest";
import { bindDocumentInput } from "../../document/input-binder";
import { createAnnotationDocument, type AnnotationDocument } from "../../document/annotation-document";
import { createPageView } from "../../page-view";
import { createCanvas, down, make, move, press, up, useRig } from "./harness";

useRig();

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});

const STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };
const mark = (id: string): never =>
  ({ id, type: "rect", x: 50, y: 50, width: 100, height: 80, style: STYLE }) as never;

interface Both {
  doodl: ReturnType<typeof make>["doodl"];
  canvasA: HTMLCanvasElement;
  doc: AnnotationDocument;
  root: HTMLDivElement;
  canvasB: HTMLCanvasElement;
}

/** An instance on canvas A (in the body) with the mark "d", and a document page in a root with the mark "r". */
function mountBoth(): Both {
  const { doodl, canvas: canvasA } = make();
  doodl.setShapes([mark("d")]);
  const root = document.createElement("div");
  document.body.appendChild(root);
  const canvasB = createCanvas(400, 300, root);
  const doc = createAnnotationDocument({ pages: [{ id: 1, width: 400, height: 300 }] });
  doc.setPageShapes(1, [mark("r")]);
  const view = createPageView(doc, 1, canvasB);
  const unbind = bindDocumentInput(doc, root);
  cleanups.push(() => {
    unbind();
    view.destroy();
    root.remove();
  });
  return { doodl, canvasA, doc, root, canvasB };
}

/** The pointerdown a browser sends first (the arbiter and the binder hear it), without the mouse events. */
function pointerDownOn(el: EventTarget, x: number, y: number): void {
  const e = new MouseEvent("pointerdown", { clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true });
  Object.defineProperties(e, { pointerType: { value: "mouse" }, pointerId: { value: 1 }, isPrimary: { value: true } });
  el.dispatchEvent(e);
}

/** A click as a browser sends it, at a point of paper where nothing is (it clears a selection). */
function clickOn(canvas: HTMLCanvasElement, x = 390, y = 290): void {
  pointerDownOn(canvas, x, y);
  down(canvas, x, y);
  up(x, y);
}

const ids = (list: readonly { id: string }[]): string[] => list.map((s) => s.id);

describe("a key aimed at one side is that side's alone", () => {
  test("aimed at the root: the document; aimed at the instance's canvas: the instance", () => {
    const { doodl, canvasA, doc, root, canvasB } = mountBoth();
    clickOn(canvasB);
    doc.select(["r"]);
    doodl.select(["d"]);
    root.focus();
    expect(press(root, "Delete")).toBe(true);
    expect(ids(doc.getPageShapes(1))).toEqual([]);
    expect(ids(doodl.getAllShapes())).toEqual(["d"]);
    clickOn(canvasA);
    doodl.select(["d"]);
    expect(press(canvasA, "Delete")).toBe(true);
    expect(ids(doodl.getAllShapes())).toEqual([]);
  });
});

describe("a key aimed at the page, with both in scope of it: the one pressed last acts", () => {
  test("after a press in the root, with nothing focused: the document acts and the instance is silenced", () => {
    const { doodl, canvasA, doc, root, canvasB } = mountBoth();
    clickOn(canvasA);
    clickOn(canvasB); // the root is the most recent press, and takes the focus
    doc.select(["r"]);
    doodl.select(["d"]);
    root.blur();
    expect(document.activeElement).toBe(document.body);
    expect(press(document.body, "Delete")).toBe(true);
    expect(ids(doc.getPageShapes(1))).toEqual([]);
    expect(ids(doodl.getAllShapes())).toEqual(["d"]);
    // and Ctrl+Z: the document's step, not the instance's
    doodl.addShape({ ...(mark("e") as object), x: 300 } as never);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
    expect(ids(doc.getPageShapes(1))).toEqual(["r"]);
    expect(ids(doodl.getAllShapes())).toEqual(["d", "e"]);
  });

  test("after a press on the instance's canvas the instance acts, and the root binding stays away", () => {
    const { doodl, canvasA, doc, root, canvasB } = mountBoth();
    clickOn(canvasB);
    clickOn(canvasA); // the instance is the most recent press; the root's last place is outside now
    doc.select(["r"]);
    doodl.select(["d"]);
    root.blur();
    expect(press(document.body, "Delete")).toBe(true);
    expect(ids(doodl.getAllShapes())).toEqual([]);
    expect(ids(doc.getPageShapes(1))).toEqual(["r"]);
    expect(doc.getSelection().ids).toEqual(["r"]);
  });
});

describe("Escape with a gesture under way (level 2) is the busy side's", () => {
  test("the instance is dragging: Escape puts its mark back wherever it is aimed and leaves the document's selection alone", () => {
    const { doodl, canvasA, doc, root, canvasB } = mountBoth();
    clickOn(canvasB);
    doc.select(["r"]);
    doodl.select(["d"]);
    // the instance's drag, and a second pointer presses in the root meanwhile: the root is the most recent press
    pointerDownOn(canvasA, 100, 90);
    down(canvasA, 100, 90);
    move(140, 120);
    expect((doodl.getAllShapes()[0] as unknown as { x: number }).x).toBe(90);
    pointerDownOn(canvasB, 10, 10);
    root.blur();
    expect(press(document.body, "Escape")).toBe(true);
    expect((doodl.getAllShapes()[0] as unknown as { x: number }).x).toBe(50);
    expect(doc.getSelection().ids).toEqual(["r"]);
    up(140, 120);
    expect((doodl.getAllShapes()[0] as unknown as { x: number }).x).toBe(50);
    expect(doodl.canUndo()).toBe(false);
  });

  test("the document's page is dragging: Escape aimed at the root cancels it and leaves the instance's selection alone", () => {
    const { doodl, canvasB, doc, root } = mountBoth();
    clickOn(canvasB);
    doc.select(["r"]);
    doodl.select(["d"]);
    pointerDownOn(canvasB, 100, 90);
    down(canvasB, 100, 90);
    move(140, 120);
    expect(doc.gesture?.kind).toBe("move");
    expect(press(root, "Escape")).toBe(true);
    expect(doc.gesture).toBeNull();
    expect((doc.getPageShapes(1)[0] as unknown as { x: number }).x).toBe(50);
    expect(doodl.getSelectedIds()).toEqual(["d"]);
    up(140, 120);
    expect(doc.canUndo()).toBe(false);
  });

  test("the document's page is dragging and the instance was pressed last: Escape aimed at the page still cancels the drag", () => {
    const { doodl, canvasA, canvasB, doc, root } = mountBoth();
    clickOn(canvasB);
    doc.select(["r"]);
    doodl.select(["d"]);
    pointerDownOn(canvasB, 100, 90);
    down(canvasB, 100, 90);
    move(140, 120);
    expect(doc.gesture?.kind).toBe("move");
    pointerDownOn(canvasA, 390, 290); // a second pointer on the instance: it is the most recent press now
    root.blur();
    expect(press(document.body, "Escape")).toBe(true);
    expect(doc.gesture).toBeNull();
    expect((doc.getPageShapes(1)[0] as unknown as { x: number }).x).toBe(50);
    // the instance's selection is not cleared by Escape (surface scope: Escape never clears it)
    expect(doodl.getSelectedIds()).toEqual(["d"]);
    up(140, 120);
  });

  test("neither side is busy: Escape aimed at the root clears the document's selection and not the instance's", () => {
    const { doodl, canvasB, doc, root } = mountBoth();
    clickOn(canvasB);
    doc.select(["r"]);
    doodl.select(["d"]);
    root.focus();
    expect(press(root, "Escape")).toBe(true);
    expect(doc.getSelection().ids).toEqual([]);
    expect(doodl.getSelectedIds()).toEqual(["d"]);
  });
});
