// @vitest-environment jsdom
/**
 * `createCoreDoodl` and its parts. What needs a real page (pixels, touch, the text layer) is in
 * doodl-react's `__browser__/core-doodl.browser.test.ts`, and what a bundle holds in
 * `core-bundle.test.ts`.
 */

import { afterEach, describe, expect, it } from "vitest";
import { createCoreDoodl, type CoreDoodl, type CoreDoodlOptions } from "../core-doodl";
import { keyboardInput, textHighlighter, touchInput } from "../parts";
import type { DrawShape } from "../types";
import { drag, installCanvasStubs, key } from "./doodl-harness";

let open: { doodl: CoreDoodl; canvas: HTMLCanvasElement }[] = [];

function mount(options?: CoreDoodlOptions): { doodl: CoreDoodl; canvas: HTMLCanvasElement } {
  installCanvasStubs();
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 100;
  document.body.appendChild(canvas);
  const made = { doodl: createCoreDoodl(canvas, options), canvas };
  open.push(made);
  return made;
}

afterEach(() => {
  for (const { doodl, canvas } of open) {
    doodl.destroy();
    canvas.remove();
  }
  open = [];
});

const ids = (doodl: CoreDoodl): string[] => doodl.getShapes().map((s) => s.id);
const highlight = (id: string, x: number): DrawShape =>
  ({
    id,
    type: "text-highlight",
    rects: [{ x, y: 10, width: 60, height: 12 }],
    text: id,
    style: { fill: "#ff0", fillOpacity: 0.4 },
  }) as DrawShape;

describe("createCoreDoodl without parts", () => {
  it("draws, selects, moves and undoes with the mouse", () => {
    const { doodl, canvas } = mount({ initialTool: "rect", initialStyle: { fill: "#f00" } });
    drag(canvas, [10, 10], [50, 40]);
    expect(doodl.getShapes()).toMatchObject([{ type: "rect", x: 10, y: 10, width: 40, height: 30 }]);
    doodl.setTool("select");
    drag(canvas, [30, 25], [50, 35]);
    expect(doodl.getShapes()).toMatchObject([{ x: 30, y: 20 }]);
    expect([doodl.undo(), doodl.undo()]).toEqual([true, true]);
    expect(doodl.getShapes()).toEqual([]);
  });
});

describe("addShape of a highlight that overlaps another", () => {
  it("without the highlighter both stay, as they were given", () => {
    const { doodl } = mount();
    const given = [highlight("a", 10), highlight("b", 40)];
    for (const shape of given) doodl.addShape(shape);
    expect(doodl.getShapes()).toEqual(given);
  });

  it("with the highlighter they become one", () => {
    const { doodl } = mount({ parts: [textHighlighter()] });
    doodl.addShape(highlight("a", 10));
    doodl.addShape(highlight("b", 40));
    expect(doodl.getShapes()).toMatchObject([{ rects: [{ x: 10, y: 10, width: 90, height: 12 }] }]);
  });

  it("with mergeHighlights off they stay", () => {
    const { doodl } = mount({ parts: [textHighlighter({ mergeHighlights: false })] });
    doodl.addShape(highlight("a", 10));
    doodl.addShape(highlight("b", 40));
    expect(ids(doodl)).toEqual(["a", "b"]);
  });
});

describe("one list of parts for several doodls", () => {
  it("each works on its own drawing", () => {
    const parts = [keyboardInput(), touchInput(), textHighlighter()];
    const [one, two] = [mount({ parts }), mount({ parts })];
    one.doodl.addShape(highlight("a", 10));
    two.doodl.addShape(highlight("b", 40));
    expect([ids(one.doodl), ids(two.doodl)]).toEqual([["a"], ["b"]]);

    // the keys too: the first is gone, and the second still answers
    one.doodl.destroy();
    expect(key(two.canvas, "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect([ids(one.doodl), ids(two.doodl)]).toEqual([["a"], []]);
  });
});
