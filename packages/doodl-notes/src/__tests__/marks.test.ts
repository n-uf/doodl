/** The seam between the format's shapes and the core's (`marks.ts`), held against the core's own reader of version 1. */
import { migrateV1Shapes } from "@n-uf/doodl/state";
import { describe, expect, it } from "vitest";
import { moveMark, schema, stretchMarks, toMarks, toNoteShape } from "../marks";
import type { NoteShape } from "../notes";

const style = { fill: "none", stroke: "#e5484d", strokeWidth: 3 };
const shape = (fields: object): NoteShape => ({ id: "s", type: "rect", style, ...fields }) as NoteShape;

describe("toMarks", () => {
  it("reads the shapes that version 1 drew as the core's migration does", () => {
    const old = [
      shape({ x: 1, y: 2, width: 30, height: 40 }),
      shape({ x: 1, y: 2, width: 30, height: 40, rotation: 90 }),
      shape({ type: "ellipse", cx: 5, cy: 6, rx: 7, ry: 8, rotation: -45 }),
      shape({ type: "freehand", points: [{ x: 0, y: 0 }, { x: 5, y: 9 }] }),
      shape({ type: "freehand", points: [{ x: 0, y: 0 }, { x: 5, y: 9 }], closed: true, pathMode: "linear" }),
    ];
    expect(toMarks(old)).toEqual(migrateV1Shapes(old));
  });

  it("gives an angle back in the format's degrees", () => {
    const old = shape({ x: 1, y: 2, width: 30, height: 40, rotation: 30 });
    const [mark] = toMarks([old]);
    expect(mark).toMatchObject({ rotation: Math.PI / 6 });
    expect((toNoteShape(mark!) as { rotation?: number }).rotation).toBeCloseTo(30, 10);
  });

  it("draws a polygon as the closed line it is, and leaves out what it cannot draw", () => {
    const points = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 9 }];
    expect(toMarks([shape({ type: "polygon", points })])).toMatchObject([{ type: "freehand", points, closed: true, pathMode: "linear" }]);
    expect(toMarks([shape({ type: "text", text: "hi" }), shape({ type: "region" }), shape({ x: 1 }), shape({ type: "freehand", points: [] })])).toEqual([]);
  });

  it("does not trip over a behavior or a dash that is none, nor over an empty id", () => {
    const [mark] = toMarks([shape({ id: "", behavior: "locked", x: 0, y: 0, width: 9, height: 9, style: { ...style, strokeDash: "no" } })]);
    expect(mark!.id).not.toBe("");
    expect(mark!.style.strokeDash).toBeUndefined();
    expect(schema.hitTest(mark!, { x: 0, y: 4 }).hit).toBe(true);
  });

  it("has no handle that turns a mark", () => {
    expect(schema.defs.map((def) => [def.type, def.capabilities?.rotatable])).toEqual([["rect", false], ["ellipse", false], ["line", false], ["freehand", false]]);
  });
});

describe("stretchMarks", () => {
  it("stretches each side by its own factor, and leaves the stroke as wide as it was", () => {
    const [rect] = toMarks([shape({ x: 10, y: 20, width: 100, height: 50 })]);
    const [out] = stretchMarks([rect!], { x: 10, y: 20, width: 100, height: 50 }, { x: 0, y: 30, width: 200, height: 200 });
    expect(out).toMatchObject({ x: 0, y: 30, width: 200, height: 200, style: { strokeWidth: 3 } });
  });

  it("moves a side of no length", () => {
    const [line] = toMarks([shape({ type: "freehand", points: [{ x: 0, y: 5 }, { x: 10, y: 5 }] })]);
    const [out] = stretchMarks([line!], { x: 0, y: 5, width: 10, height: 0 }, { x: 0, y: 50, width: 20, height: 30 });
    expect(out).toMatchObject({ points: [{ x: 0, y: 50 }, { x: 20, y: 50 }] });
  });

  it("gives the same mark back when nothing moves", () => {
    const [rect] = toMarks([shape({ x: 10, y: 20, width: 100, height: 50 })]);
    expect(moveMark(rect!, 0, 0)).toBe(rect);
  });
});
