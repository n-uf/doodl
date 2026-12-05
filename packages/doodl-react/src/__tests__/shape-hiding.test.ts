/**
 * Where a hidden shape goes back (`placeHiddenShape`), and the page
 * controller's `showShape` with no canvas attached (a zoom detaches it while
 * the editor is open).
 */

import type { DrawShape } from "@n-uf/doodl";
import { describe, expect, test, vi } from "vitest";
import { createPageAnnotationController } from "../page-annotation-controller";
import { placeHiddenShape, type HiddenShape } from "../shape-hiding";

const shape = (id: string): DrawShape =>
  ({
    id,
    type: "text",
    x: 10,
    y: 10,
    text: id,
    fontSize: 16,
    fontFamily: "sans-serif",
    style: { fill: "#000" },
  }) as unknown as DrawShape;

/** A find match or a backdrop: not persisted */
const temporary = (id: string): DrawShape =>
  ({
    id,
    type: "rect",
    x: 0,
    y: 0,
    width: 5,
    height: 5,
    style: { fill: "#ff0" },
    behavior: "backdrop",
  }) as unknown as DrawShape;

const ids = (shapes: DrawShape[] | null): string[] | null =>
  shapes && shapes.map((s) => s.id);

/** "t" hidden from [a, b, t, c, d]: below it was "b" */
const hidden = (over: Partial<HiddenShape> = {}): HiddenShape => ({
  shape: shape("t"),
  index: 2,
  below: "b",
  rest: ["a", "b", "c", "d"],
  selected: [],
  ...over,
});

describe("placeHiddenShape", () => {
  test("goes back above the shape that was below it", () => {
    const now = ["a", "b", "c", "d"].map(shape);
    expect(ids(placeHiddenShape(now, hidden()))).toEqual(["a", "b", "t", "c", "d"]);
  });

  test("follows that shape when the others moved meanwhile", () => {
    // a shape was added at the bottom and "b" removed from index 1 to 3
    const now = ["x", "a", "c", "d", "b"].map(shape);
    expect(ids(placeHiddenShape(now, hidden()))).toEqual(["x", "a", "c", "d", "b", "t"]);
  });

  test("falls back to its index when the shape below it is gone", () => {
    const now = ["a", "c", "d"].map(shape);
    expect(ids(placeHiddenShape(now, hidden()))).toEqual(["a", "c", "t", "d"]);
  });

  test("a shape that was first goes back first", () => {
    const now = ["a", "b"].map(shape);
    expect(
      ids(placeHiddenShape(now, hidden({ below: null, index: 0, rest: ["a", "b"] })))
    ).toEqual(["t", "a", "b"]);
  });

  test("a host that put it back keeps its own: the same array comes back", () => {
    const now = ["a", "t", "b"].map(shape);
    expect(placeHiddenShape(now, hidden())).toBe(now);
  });

  test("shapes replaced by other ones: null, the shape is dropped", () => {
    const now = ["p", "q"].map(shape);
    expect(placeHiddenShape(now, hidden())).toBeNull();
    expect(placeHiddenShape([], hidden())).toBeNull();
  });

  test("replaced by a drawing that has a shape with the hidden one's id: still null", () => {
    expect(placeHiddenShape([shape("t"), shape("q")], hidden())).toBeNull();
  });

  test("when it was the only persisted shape it is always kept, whatever shows up", () => {
    const only = hidden({ below: null, index: 0, rest: [] });
    expect(ids(placeHiddenShape([], only))).toEqual(["t"]);
    expect(ids(placeHiddenShape([shape("n")], only))).toEqual(["t", "n"]);
    expect(ids(placeHiddenShape([temporary("m1")], only))).toEqual(["t", "m1"]);
  });

  test("temporary shapes (find matches, backdrops) say nothing about the drawing", () => {
    // the drawing's own shapes are gone, a find match is there: replaced
    expect(placeHiddenShape([temporary("m1")], hidden())).toBeNull();
    // the drawing's shapes are there next to matches: not replaced
    const now = [temporary("m1"), ...["a", "b", "c", "d"].map(shape)];
    expect(ids(placeHiddenShape(now, hidden()))).toEqual(["m1", "a", "b", "t", "c", "d"]);
    // a shape that only looks like a rest shape but is temporary does not count
    expect(placeHiddenShape([temporary("a")], hidden())).toBeNull();
  });
});

describe("PageAnnotationController.showShape with no canvas attached", () => {
  const make = (): ReturnType<typeof createPageAnnotationController> =>
    createPageAnnotationController({
      pageWidth: 300,
      pageHeight: 200,
      initialShapes: ["a", "b", "c", "d"].map(shape),
    });

  test("puts the shape back into the stored shapes, at its place, and fires shapesChange", () => {
    const controller = make();
    const seen = vi.fn();
    controller.on("shapesChange", seen);
    expect(controller.showShape(hidden())).toBe(true);
    expect(controller.getShapes().map((s) => s.id)).toEqual(["a", "b", "t", "c", "d"]);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  test("a shape that is already there is left alone and nothing fires", () => {
    const controller = createPageAnnotationController({
      pageWidth: 300,
      pageHeight: 200,
      initialShapes: ["a", "t"].map(shape),
    });
    const seen = vi.fn();
    controller.on("shapesChange", seen);
    expect(controller.showShape(hidden({ rest: ["a"] }))).toBe(true);
    expect(seen).not.toHaveBeenCalled();
  });

  test("shapes replaced meanwhile: false, nothing added, nothing fires", () => {
    const controller = make();
    controller.setShapes(["p", "q"].map(shape));
    const seen = vi.fn();
    controller.on("shapesChange", seen);
    expect(controller.showShape(hidden())).toBe(false);
    expect(controller.getShapes().map((s) => s.id)).toEqual(["p", "q"]);
    expect(seen).not.toHaveBeenCalled();
  });

  test("updateShape with no canvas ignores a type in the update", () => {
    const controller = make();
    controller.updateShape("a", { type: "rect", text: "changed" } as Partial<DrawShape>);
    const a = controller.getShapes()[0] as unknown as { type: string; text: string };
    expect(a.type).toBe("text");
    expect(a.text).toBe("changed");
  });
});
