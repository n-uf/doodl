// @vitest-environment jsdom
/**
 * Facade parity, part 8: the order of the core's own pointer listeners against
 * a host's, as `doodl-notes` relies on it (`packages/doodl-notes/src/draw-session.ts`,
 * about lines 306-312, 359-361 and 396-402).
 *
 * doodl-notes does not wrap the core: it puts its own listeners on the same
 * canvas and window and counts on WHERE they run relative to the core's:
 *
 *   1. a capture-phase `mousedown` on the canvas runs BEFORE the core's press,
 *      so a `setTool`, `select` or `setShapes` made there is what the press sees
 *      (the next mark is drawn "by this very press"; a press on a mark selects
 *      it first); and its `preventDefault` does not stop the core;
 *   2. a bubble `mousedown` on the canvas added AFTER the core's runs after the
 *      core's press, so a window `mouseup` listener added there is the SECOND
 *      `mouseup` on the window: it runs after the core finished the gesture (the
 *      shape exists and `shapesChange` has fired) and the stroke becomes a note;
 *   3. a capture `mousemove` on the window runs before the core's;
 *   4. `shapesChange` of a select drag is synchronous, during the move.
 *
 * The ruling (n-uf/doodl#95, stage 6) swaps the engine behind `createDoodl`;
 * the facade must keep this order or doodl-notes breaks without a test of its
 * own failing. Notes uses `keyboard: false` and `touch: false`, as here.
 */

import { describe, expect, test } from "vitest";
import { addTwoRects, down, make, move, up, useRig } from "./harness";

useRig();

const notes = (options = {}): ReturnType<typeof make> => make({ keyboard: false, touch: false, ...options });

describe("a capture-phase mousedown on the canvas runs before the core's press", () => {
  test("a tool set there is the tool of this very press (the next mark is drawn by the press that asked for it)", () => {
    const { doodl, canvas } = notes({ initialTool: "select" });
    canvas.addEventListener("mousedown", () => doodl.setTool("rect"), true);
    down(canvas, 50, 50);
    move(150, 120);
    up(150, 120);
    expect(doodl.getAllShapes()).toHaveLength(1);
    expect(doodl.getAllShapes()[0]).toMatchObject({ type: "rect", x: 50, y: 50, width: 100, height: 70 });
  });

  test("a selection made there is the selection of this press (a press on a mark selects it, then moves it)", () => {
    const { doodl, canvas } = notes();
    addTwoRects(doodl);
    // the core's select tool selects on the press and drags only from the next one; the host selects first
    canvas.addEventListener("mousedown", () => doodl.select(["a"]), true);
    down(canvas, 100, 90);
    move(130, 120);
    up(130, 120);
    expect(doodl.getAllShapes().find((s) => s.id === "a")).toMatchObject({ x: 80, y: 80 });
  });

  test("shapes set there are the shapes the press sees", () => {
    const { doodl, canvas } = notes({ initialTool: "rect" });
    canvas.addEventListener("mousedown", () => doodl.setShapes([]), true);
    doodl.addShape({ id: "old", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never);
    down(canvas, 50, 50);
    move(90, 90);
    up(90, 90);
    expect(doodl.getAllShapes().map((s) => s.id)).not.toContain("old");
    expect(doodl.getAllShapes()).toHaveLength(1);
  });

  test("preventDefault there does not stop the core: it still takes the press", () => {
    const { doodl, canvas } = notes({ initialTool: "rect" });
    let prevented = false;
    canvas.addEventListener(
      "mousedown",
      (e) => {
        e.preventDefault();
        prevented = e.defaultPrevented;
      },
      true
    );
    down(canvas, 50, 50);
    move(90, 90);
    up(90, 90);
    expect(prevented).toBe(true);
    expect(doodl.getAllShapes()).toHaveLength(1);
  });

  test("the order on one press: the capture listener, then the core's own handler, then a late bubble listener", () => {
    const { doodl, canvas } = notes();
    addTwoRects(doodl);
    const order: string[] = [];
    // the core's handler is seen through its effect: a press on a shape selects it, and `selectionChange` fires
    // inside the core's `mousedown` handler
    doodl.on("selectionChange", (ids) => order.push(`core:selects=${ids.join(",")}`));
    canvas.addEventListener("mousedown", () => order.push(`capture:selected=${doodl.getSelectedIds().length}`), true);
    canvas.addEventListener("mousedown", () => order.push(`late-bubble:selected=${doodl.getSelectedIds().join(",")}`));
    down(canvas, 100, 90);
    expect(order).toEqual(["capture:selected=0", "core:selects=a", "late-bubble:selected=a"]);
    up(100, 90);
  });
});

describe("a window mouseup added by a late bubble mousedown on the canvas runs after the core's", () => {
  test("the shape exists and shapesChange has fired by the time it runs", () => {
    const { doodl, canvas, log } = notes({ initialTool: "rect" });
    const seen: Array<{ shapes: number; shapesChange: number; selected: string[] }> = [];
    const onUp = (): void => {
      seen.push({ shapes: doodl.getAllShapes().length, shapesChange: log.count("shapesChange"), selected: doodl.getSelectedIds() });
      window.removeEventListener("mouseup", onUp);
    };
    // the core's own bubble listener is first on the canvas; this one is second, like notes' `onMouseDownLate`
    canvas.addEventListener("mousedown", () => window.addEventListener("mouseup", onUp));
    down(canvas, 50, 50);
    move(150, 120);
    expect(doodl.getAllShapes()).toHaveLength(0); // nothing is made until the pointer goes up
    up(150, 120);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.shapes).toBe(1);
    expect(seen[0]!.shapesChange).toBe(1);
    expect(seen[0]!.selected).toHaveLength(1); // the new shape is selected too: selectionChange came first
  });

  test("a window mouseup listener added at construction time runs BEFORE the core's (the core adds its own at the press)", () => {
    const { doodl, canvas, log } = notes({ initialTool: "rect" });
    const seen: number[] = [];
    window.addEventListener("mouseup", () => seen.push(doodl.getAllShapes().length));
    down(canvas, 50, 50);
    move(150, 120);
    up(150, 120);
    // it ran before the core finished the drawing: no shape yet
    expect(seen).toEqual([0]);
    expect(doodl.getAllShapes()).toHaveLength(1);
    expect(log.count("shapesChange")).toBe(1);
  });

  test("a window mouseup listener added by a CAPTURE mousedown (before the core's press) also runs before the core's", () => {
    const { doodl, canvas } = notes({ initialTool: "rect" });
    const seen: number[] = [];
    const onUp = (): void => {
      seen.push(doodl.getAllShapes().length);
      window.removeEventListener("mouseup", onUp);
    };
    canvas.addEventListener("mousedown", () => window.addEventListener("mouseup", onUp), true);
    down(canvas, 50, 50);
    move(150, 120);
    up(150, 120);
    expect(seen).toEqual([0]);
  });
});

describe("the window's mousemove and the core's", () => {
  test("a capture mousemove on the window runs before the core's own (the shape is not yet moved)", () => {
    const { doodl, canvas } = notes();
    addTwoRects(doodl);
    doodl.select(["a"]);
    const seen: number[] = [];
    window.addEventListener("mousemove", () => seen.push((doodl.getAllShapes()[0] as unknown as { x: number }).x), { capture: true });
    down(canvas, 100, 90);
    move(130, 120);
    move(140, 120);
    // the first move is seen with the shape where it was; the second with the first move's result
    expect(seen).toEqual([50, 80]);
    up(140, 120);
  });

  test("a bubble mousemove added at construction runs before the core's too (the core's is added at the press)", () => {
    const { doodl, canvas } = notes();
    addTwoRects(doodl);
    doodl.select(["a"]);
    const seen: number[] = [];
    window.addEventListener("mousemove", () => seen.push((doodl.getAllShapes()[0] as unknown as { x: number }).x));
    down(canvas, 100, 90);
    move(130, 120);
    expect(seen).toEqual([50]);
    up(130, 120);
  });
});

describe("a select drag tells the host as it goes", () => {
  test("shapesChange fires synchronously during each move, with the moved shapes; the final mouseup adds no further move", () => {
    const { doodl, canvas } = notes();
    addTwoRects(doodl);
    doodl.select(["a"]);
    const xs: number[] = [];
    doodl.on("shapesChange", (shapes) => xs.push((shapes.find((s) => s.id === "a") as unknown as { x: number }).x));
    down(canvas, 100, 90);
    expect(xs).toEqual([]);
    move(130, 120);
    expect(xs).toEqual([80]); // already fired when the dispatch returned
    move(140, 120);
    expect(xs).toEqual([80, 90]);
    up(140, 120);
    expect(xs.slice(0, 2)).toEqual([80, 90]);
    expect(doodl.getAllShapes().find((s) => s.id === "a")).toMatchObject({ x: 90 });
  });

  test("a mouseup on the window that comes from outside the canvas still ends the gesture (the core listens on the window)", () => {
    const { doodl, canvas } = notes();
    addTwoRects(doodl);
    doodl.select(["a"]);
    down(canvas, 100, 90);
    move(130, 120);
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 900, clientY: 900, bubbles: true }));
    expect(doodl.canUndo()).toBe(true);
  });
});
