// @vitest-environment jsdom
/**
 * Facade parity: the vertex editing of a polygon after its points changed under the hover.
 *
 * The page-aware review of stage 5 (item 2) and of 6a: the vertex and the edge the pointer was over
 * were read from the polygon's points at the last move. An undo of an edge click (or a host sync)
 * changes the points without a move, so the next Delete took a vertex that is not under the pointer
 * (or an index that is not there: an empty "Edit" step), and the Delete after it removed the whole
 * polygon. The page view reads the hover again at the pointer's last position when the marks of its
 * page change, so Delete answers for what is under the pointer. The old class keeps the stale index
 * (`TODAY (retires at stage 6)`; it is deleted at stage 6b); the tests of the fix run on the facade.
 *
 * The second part is the hub's ruling on a held Delete in vertex editing (`event.repeat`): it takes
 * vertices and never falls back to deleting the whole polygon.
 */

import { describe, expect, test } from "vitest";
import { dblclick, down, hover, legacyOnly, make, NEXT, press, shape, up, useRig } from "./harness";

useRig();

const nextOnly = NEXT ? test : test.skip;

const SQUARE = [
  { x: 100, y: 100 },
  { x: 300, y: 100 },
  { x: 300, y: 250 },
  { x: 100, y: 250 },
];
const STYLE = { stroke: "#000", strokeWidth: 2, fill: "#f00" };
const square = (): never => ({ id: "p", type: "polygon", points: SQUARE, closed: true, style: STYLE }) as never;

type Rig = ReturnType<typeof make>;

/** Vertex editing on the square; an edge click at `at` adds a vertex (5 points). The pointer rests there. */
function editAndAddVertex(at: [number, number]): Rig {
  const rig = make();
  const { doodl, canvas } = rig;
  doodl.setShapes([square()]);
  doodl.select(["p"]);
  dblclick(canvas, 200, 100); // vertex editing
  hover(canvas, at[0], at[1]);
  down(canvas, at[0], at[1]); // an edge press adds a vertex and drags it
  up(at[0], at[1]);
  expect(shape(doodl, "p").points).toHaveLength(5);
  return rig;
}

const count = (rig: Rig): number => (shape(rig.doodl, "p").points as unknown[]).length;

describe("vertex editing after an undo changed the points under the hover", () => {
  // The edge click at (100, 175) is on the last edge (vertex 3 to vertex 0): the new vertex is index 4,
  // and the polygon has four points again after the undo, so index 4 is not there.
  nextOnly("an index that is out of range after the undo: Delete makes no empty step and takes no vertex", () => {
    const rig = editAndAddVertex([100, 175]);
    const { doodl } = rig;
    expect(doodl.undo()).toBe(true);
    expect(count(rig)).toBe(4);
    const before = doodl.getAllShapes();
    // nothing is under the pointer (it rests on the edge): a single Delete is the document's, as it is
    // with no hover at all (render-and-hit.test.ts "Delete takes the hovered vertex, else the shape")
    expect(press(document.body, "Delete")).toBe(true);
    expect(doodl.getAllShapes()).toEqual([]);
    // it is one step: undone, the polygon is back with its four points, and no empty "Edit" step is
    // under it (the step before is the edge click's, already undone)
    expect(doodl.undo()).toBe(true);
    expect(doodl.getAllShapes()).toEqual(before);
    expect(doodl.undo()).toBe(false);
  });

  // The edge click at (200, 100) is on the first edge: the new vertex is index 1, a real vertex of the
  // four-point polygon after the undo, but not the one under the pointer (it rests mid-edge).
  nextOnly("an index that is in range after the undo: Delete does not take a vertex that is not under the pointer", () => {
    const rig = editAndAddVertex([200, 100]);
    const { doodl } = rig;
    expect(doodl.undo()).toBe(true);
    expect(count(rig)).toBe(4);
    expect(press(document.body, "Delete")).toBe(true);
    // nothing is under the pointer: the whole polygon goes in one step, never a corner of it first
    expect(doodl.getAllShapes()).toEqual([]);
    expect(doodl.undo()).toBe(true);
    expect(count(rig)).toBe(4);
    expect(doodl.undo()).toBe(false);
  });

  nextOnly("a second Delete after that has nothing left: not taken, no step", () => {
    const rig = editAndAddVertex([100, 175]);
    const { doodl } = rig;
    doodl.undo();
    expect(press(document.body, "Delete")).toBe(true);
    expect(press(document.body, "Delete")).toBe(false);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(doodl.undo()).toBe(true);
    expect(doodl.undo()).toBe(false);
  });

  nextOnly("with the pointer on a vertex when the marks change under it (a host sync), Delete takes that vertex: the hover is read again, not cleared", () => {
    const rig = editAndAddVertex([200, 100]);
    const { doodl, canvas } = rig;
    expect(doodl.undo()).toBe(true);
    hover(canvas, 300, 100); // on a vertex of the four-point polygon
    doodl.setShapes([square()]); // the host puts the same points again: the marks changed, the pointer did not move
    expect(press(document.body, "Delete")).toBe(true);
    expect(count(rig)).toBe(3);
  });

  nextOnly("after a vertex drag ends, the vertex under the pointer is still the one Delete takes", () => {
    const rig = editAndAddVertex([200, 100]);
    // the edge press added vertex 1 under the pointer and the release committed it: it is still the hovered one
    expect(press(document.body, "Delete")).toBe(true);
    expect(count(rig)).toBe(4);
  });

  legacyOnly("TODAY (retires at stage 6): the hover index of the old points stays after an undo: Delete takes vertex 1 of the square, which is not under the pointer", () => {
    const rig = editAndAddVertex([200, 100]);
    rig.doodl.undo();
    expect(press(document.body, "Delete")).toBe(true);
    expect(count(rig)).toBe(3);
  });
});

describe("a held Delete in vertex editing", () => {
  /** The square in vertex editing, the pointer on its first vertex. */
  function onFirstVertex(): Rig {
    const rig = make();
    rig.doodl.setShapes([square()]);
    rig.doodl.select(["p"]);
    dblclick(rig.canvas, 200, 100);
    hover(rig.canvas, 100, 100);
    return rig;
  }
  const held = (repeat: boolean): boolean => press(document.body, "Delete", { repeat });

  // The hub's ruling (stage 5 follow-ups): auto-repeat takes vertices and never the whole polygon.
  nextOnly("takes the hovered vertex once and then the repeats do nothing: the polygon stays", () => {
    const rig = onFirstVertex();
    const { doodl } = rig;
    expect(held(false)).toBe(true);
    expect(count(rig)).toBe(3);
    for (let i = 0; i < 4; i++) expect(held(true)).toBe(true); // used up (prevented), nothing taken
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["p"]);
    expect(count(rig)).toBe(3);
    // one step; the key released and pressed again with no vertex under the pointer is the single-press rule
    expect(doodl.undo()).toBe(true);
    expect(count(rig)).toBe(4);
    expect(doodl.canUndo()).toBe(false);
  });

  nextOnly("a single Delete with no vertex under the pointer still removes the polygon", () => {
    const { doodl, canvas } = onFirstVertex();
    hover(canvas, 200, 175); // inside, away from every vertex and edge
    expect(held(false)).toBe(true);
    expect(doodl.getAllShapes()).toEqual([]);
  });

  nextOnly("a repeat with no vertex under the pointer, in vertex editing, removes nothing", () => {
    const { doodl, canvas } = onFirstVertex();
    hover(canvas, 200, 175);
    expect(held(true)).toBe(true);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["p"]);
  });

  legacyOnly("TODAY (retires at stage 6): the old class takes the vertex and then the whole polygon on the repeat", () => {
    const rig = onFirstVertex();
    expect(held(false)).toBe(true);
    expect(count(rig)).toBe(3);
    expect(held(true)).toBe(true);
    expect(rig.doodl.getAllShapes()).toEqual([]);
  });
});
