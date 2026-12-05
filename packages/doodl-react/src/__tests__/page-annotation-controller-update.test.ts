/**
 * The page controller's `updateShape` and `updateShapes` with no canvas
 * attached: they change the stored shapes (no history, no bounds policy), as
 * `addShape` loads one, and fire `shapesChange` once. The attached path (one
 * undo step, selection kept) is covered by the browser tests.
 */

import type { DrawShape } from "@n-uf/doodl";
import { describe, expect, test, vi } from "vitest";
import { createPageAnnotationController } from "../page-annotation-controller";

const rect = (id: string, x: number): DrawShape =>
  ({
    id,
    type: "rect",
    x,
    y: 10,
    width: 40,
    height: 30,
    style: { fill: "#00f", fillOpacity: 1, stroke: "#000", strokeWidth: 2, strokeOpacity: 1 },
  }) as unknown as DrawShape;

const make = (): ReturnType<typeof createPageAnnotationController> =>
  createPageAnnotationController({
    pageWidth: 300,
    pageHeight: 200,
    initialShapes: [rect("a", 10), rect("b", 100), rect("c", 200)],
  });

/** `DrawShape` has no geometry fields: a patch of `x` is passed through this */
const p = (o: object): Partial<DrawShape> => o as Partial<DrawShape>;

const xOf = (s: DrawShape | undefined): unknown => (s as unknown as { x: number }).x;

describe("PageAnnotationController.updateShapes (no canvas attached)", () => {
  test("changes the stored shapes and fires shapesChange once", () => {
    const controller = make();
    const seen = vi.fn();
    controller.on("shapesChange", seen);
    controller.updateShapes([
      { id: "a", updates: p({ x: 11 }) },
      { id: "c", updates: p({ x: 222 }) },
    ]);
    expect(seen).toHaveBeenCalledTimes(1);
    const shapes = controller.getShapes();
    expect(shapes.map((s) => xOf(s))).toStrictEqual([11, 100, 222]);
    expect(shapes.map((s) => s.id)).toStrictEqual(["a", "b", "c"]);
    expect(controller.canUndo()).toBe(false);
  });

  test("updateShape is the one-patch form; a patch cannot change the id", () => {
    const controller = make();
    controller.updateShape("b", p({ id: "z", x: 5 }));
    expect(controller.getShapes().map((s) => [s.id, xOf(s)])).toStrictEqual([
      ["a", 10],
      ["b", 5],
      ["c", 200],
    ]);
  });

  test("an unknown id, or a patch that changes nothing, fires nothing", () => {
    const controller = make();
    const seen = vi.fn();
    controller.on("shapesChange", seen);
    controller.updateShapes([
      { id: "nope", updates: p({ x: 1 }) },
      { id: "a", updates: p({ x: 10 }) },
    ]);
    controller.updateShapes([]);
    expect(seen).not.toHaveBeenCalled();
  });

  test("the shapes it holds are not mutated in place", () => {
    const controller = make();
    const before = controller.getShapes();
    controller.updateShape("a", p({ x: 99 }));
    expect(xOf(before[0])).toBe(10);
  });
});
