// @vitest-environment jsdom
/**
 * Facade parity, part 7: key handling by scope, and the keys themselves.
 *
 * Today `createDoodl` puts ONE key listener on `window` and filters by where a
 * key was aimed ("surface" scope, the rule of the ruling's section 3 kept for
 * the facade): the canvas, the page (window, document, html, body), and an
 * element inside the canvas's container; never an editable field or any other
 * element of the host page. The ruling keeps this scope for `createDoodl`,
 * changes Escape's reach by scope (surface: the selection is never cleared,
 * which is today's rule and stays), and moves several instances on one page to
 * "the one pressed last acts" (stage 3). Tests marked `TODAY` retire at the
 * stage named; the `RULED` one beside each is a `test.fails` until that stage
 * flips it (RULED.md). The two-instance tests with no press pin the rule that
 * stays: with no press yet, every instance in scope acts.
 *
 * Reused, not repeated (see README.md): the editable-target and shadow-DOM
 * cases, Escape by situation and the key-less `keyboard: false` listener check
 * are `doodl-key-guard.test.ts`; the driver itself is `src/drivers/__tests__/keyboard-driver*.test.ts`.
 */

import { describe, expect, test } from "vitest";
import { addTwoRects, createCanvas, down, make, move, press, shape, tap, up, useRig } from "./harness";

useRig();

/** a canvas inside a container with one control inside it and one outside, in a body that holds more */
function page(options = {}): ReturnType<typeof make> & { inside: HTMLButtonElement; outside: HTMLButtonElement; field: HTMLInputElement; inField: HTMLInputElement } {
  const container = document.createElement("div");
  const inside = document.createElement("button");
  const outside = document.createElement("button");
  const field = document.createElement("input");
  const inField = document.createElement("input");
  document.body.append(container, outside, field);
  container.append(inside, inField);
  const rig = make(options, undefined, container);
  return { ...rig, inside, outside, field, inField };
}

describe("which command a key is", () => {
  test("Ctrl+Z and Cmd+Z undo; Ctrl+Shift+Z, Cmd+Shift+Z and Ctrl+Y redo; Alt does not matter", () => {
    const { doodl } = make();
    doodl.addShape({ id: "a", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never);
    doodl.addShape({ id: "b", type: "rect", x: 9, y: 9, width: 5, height: 5, style: {} } as never);
    const count = (): number => doodl.getAllShapes().length;

    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
    expect(count()).toBe(1);
    expect(press(document.body, "z", { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(count()).toBe(2);
    expect(press(document.body, "z", { metaKey: true })).toBe(true);
    expect(count()).toBe(1);
    expect(press(document.body, "z", { metaKey: true, shiftKey: true })).toBe(true);
    expect(count()).toBe(2);
    expect(press(document.body, "z", { ctrlKey: true, altKey: true })).toBe(true);
    expect(count()).toBe(1);
    expect(press(document.body, "y", { ctrlKey: true })).toBe(true);
    expect(count()).toBe(2);
  });

  // RULED (flips at stage 3, the key driver; section 3 rule 4, the key list of decision 1.7: Ctrl and Cmd; Z,
  // Shift+Z and Y; section 15 item 5 sets the matcher): a real Ctrl+Shift+Z reports "Z" and is a redo, and so is
  // Ctrl+Y with caps lock ("Y"). The full 8-case table (AZERTY, Dvorak, Russian, `history: false`) is at the driver:
  // `drivers/__tests__/key-matcher-ruled.test.ts`. Fails today on the first `true`.
  test.fails("RULED (flips at stage 3): a real Ctrl+Shift+Z (key \"Z\") and Cmd+Shift+Z redo; Ctrl+Y with caps lock (\"Y\") redoes too", () => {
    const { doodl } = make();
    doodl.addShape({ id: "a", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never);
    doodl.undo();
    expect(press(document.body, "Z", { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(doodl.getAllShapes()).toHaveLength(1);
    doodl.undo();
    expect(press(document.body, "Z", { metaKey: true, shiftKey: true })).toBe(true);
    expect(doodl.getAllShapes()).toHaveLength(1);
    doodl.undo();
    expect(press(document.body, "Y", { ctrlKey: true })).toBe(true);
    expect(doodl.getAllShapes()).toHaveLength(1);
    // Ctrl+Z with Caps Lock reports "Z" with no Shift: an undo
    expect(press(document.body, "Z", { ctrlKey: true })).toBe(true);
    expect(doodl.getAllShapes()).toHaveLength(0);
  });

  // TODAY. Retires at stage 3.
  test("TODAY (retires at stage 3): the key is matched as the lower-case letter. A real Ctrl+Shift+Z reports \"Z\", and is not a redo; nor is Ctrl+Y with caps lock", () => {
    const { doodl } = make();
    doodl.addShape({ id: "a", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never);
    doodl.undo();
    expect(doodl.canRedo()).toBe(true);
    expect(press(document.body, "Z", { ctrlKey: true, shiftKey: true })).toBe(false);
    expect(press(document.body, "Y", { ctrlKey: true })).toBe(false);
    expect(doodl.canRedo()).toBe(true);
    // and a capital Z with no Shift is not an undo either
    doodl.redo();
    expect(press(document.body, "Z", { ctrlKey: true })).toBe(false);
    expect(doodl.getAllShapes()).toHaveLength(1);
  });

  test("a bare z, Ctrl+X and the arrows are not commands", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.updateShapes([{ id: "a", updates: { x: 70 } as never }]);
    doodl.select(["a"]);
    for (const [key, init] of [["z", {}], ["x", { ctrlKey: true }], ["ArrowRight", {}], ["a", { ctrlKey: true }], ["Enter", {}]] as const) {
      expect(press(document.body, key, init), key).toBe(false);
    }
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(doodl.canUndo()).toBe(true);
  });

  test("a key is prevented only when its command acted", () => {
    const { doodl } = make();
    expect(press(document.body, "z", { ctrlKey: true })).toBe(false); // nothing to undo
    expect(press(document.body, "y", { ctrlKey: true })).toBe(false); // nothing to redo
    expect(press(document.body, "Delete")).toBe(false); // nothing selected
    expect(press(document.body, "Escape")).toBe(false); // nothing to cancel
    doodl.addShape({ id: "a", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
  });

  test("the instance never stops a key's propagation", () => {
    const { doodl } = make();
    doodl.addShape({ id: "a", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never);
    let reached = 0;
    document.addEventListener("keydown", () => reached++);
    window.addEventListener("keydown", () => reached++);
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(reached).toBe(2);
  });
});

describe("where a key is heard (surface scope)", () => {
  /** What happens to Delete (a selected shape) and Ctrl+Z (a step) aimed at `target` */
  function aimed(target: (p: ReturnType<typeof page>) => EventTarget): { delete: boolean; undo: boolean; escapeWhileDrawing: boolean } {
    const p = page({ initialTool: "select" });
    addTwoRects(p.doodl);
    p.doodl.select(["a"]);
    const del = press(target(p), "Delete");
    const deleted = p.doodl.getShapes().length === 1;
    p.doodl.addShape({ id: "c", type: "rect", x: 300, y: 200, width: 10, height: 10, style: {} } as never);
    const undoPrevented = press(target(p), "z", { ctrlKey: true });
    const undone = p.doodl.getShapes().every((s) => s.id !== "c");
    // Escape needs something to cancel: a press that is down
    p.doodl.setTool("rect");
    down(p.canvas, 20, 20);
    move(60, 60);
    const esc = press(target(p), "Escape");
    up(60, 60);
    return { delete: del && deleted, undo: undoPrevented && undone, escapeWhileDrawing: esc };
  }

  const heard = { delete: true, undo: true, escapeWhileDrawing: true };
  const notHeard = { delete: false, undo: false, escapeWhileDrawing: true };
  const notHeardAtAll = { delete: false, undo: false, escapeWhileDrawing: false };

  test("aimed at the canvas, body, html, document and window: the instance acts", () => {
    expect(aimed((p) => p.canvas)).toEqual(heard);
    expect(aimed(() => document.body)).toEqual(heard);
    expect(aimed(() => document.documentElement)).toEqual(heard);
    expect(aimed(() => document)).toEqual(heard);
    expect(aimed(() => window)).toEqual(heard);
  });

  test("aimed at an element inside the canvas's container: the instance acts", () => {
    expect(aimed((p) => p.inside)).toEqual(heard);
  });

  test("aimed at a control elsewhere on the page: no command and no preventDefault, except Escape while a gesture is under way", () => {
    expect(aimed((p) => p.outside)).toEqual(notHeard);
  });

  test("aimed at a text field, inside the container or not: the instance leaves every key alone, Escape mid-gesture included", () => {
    expect(aimed((p) => p.field)).toEqual(notHeardAtAll);
    expect(aimed((p) => p.inField)).toEqual(notHeardAtAll);
  });

  test("a canvas placed straight in the body: its container is the page, so only the canvas and the page itself count", () => {
    const { doodl, canvas } = make();
    addTwoRects(doodl);
    doodl.select(["a"]);
    const stray = document.createElement("button");
    document.body.appendChild(stray);
    expect(press(stray, "Delete")).toBe(false);
    expect(doodl.getShapes()).toHaveLength(2);
    expect(press(canvas, "Delete")).toBe(true);
    expect(doodl.getShapes()).toHaveLength(1);
  });
});

describe("keyboard: false", () => {
  test("no key is ever seen: Delete, Ctrl+Z and Escape mid-gesture do nothing and are not prevented", () => {
    const { doodl, canvas } = make({ keyboard: false });
    addTwoRects(doodl);
    doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]);
    doodl.select(["a"]);
    expect(press(document.body, "Delete")).toBe(false);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(false);
    expect(doodl.getShapes()).toHaveLength(2);
    expect(doodl.canUndo()).toBe(true);

    doodl.setTool("rect");
    down(canvas, 20, 20);
    move(80, 80);
    expect(press(document.body, "Escape")).toBe(false);
    up(80, 80);
    expect(doodl.getShapes()).toHaveLength(3); // the gesture was not cancelled
  });

  test("the API does what the keys would: undo, redo, deleteSelected", () => {
    const { doodl } = make({ keyboard: false });
    addTwoRects(doodl);
    doodl.select(["a"]);
    doodl.deleteSelected();
    expect(doodl.undo()).toBe(true);
    expect(doodl.redo()).toBe(true);
  });
});

describe("Escape", () => {
  test("it cancels a press under way, wherever focus is; the selection stays", () => {
    const { doodl, canvas, log } = make({ initialTool: "rect" });
    doodl.select(["nope"]);
    down(canvas, 20, 20);
    move(80, 80);
    log.clear();
    expect(press(document.body, "Escape")).toBe(true);
    up(80, 80);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(doodl.getSelectedIds()).toEqual(["nope"]);
    expect(log.events).toEqual([]);
  });

  test("with a selection and nothing else it does nothing and is left to the page: Escape never clears the selection", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.select(["a", "b"]);
    expect(press(document.body, "Escape")).toBe(false);
    expect(doodl.getSelectedIds()).toEqual(["a", "b"]);
  });

  // RULED (flips at stage 6; the binder's Escape table, stage 5; section 3 level 3, section 14 item 5): leaving a
  // view-local mode is an action, so the key's default is prevented. The selection is kept. Fails today on the
  // `true` assertion (the facade reports "not ours").
  test.fails("RULED (flips at stage 6): Escape that leaves vertex editing of a polygon prevents the key's default and keeps the selection", () => {
    const { doodl, canvas } = make();
    doodl.addShape({
      id: "p",
      type: "polygon",
      points: [
        { x: 50, y: 200 },
        { x: 150, y: 200 },
        { x: 150, y: 280 },
        { x: 50, y: 280 },
      ],
      style: doodl.getStyle(),
    } as never);
    doodl.select(["p"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 240, bubbles: true })); // vertex editing
    expect(press(document.body, "Escape")).toBe(true);
    expect(doodl.getSelectedIds()).toEqual(["p"]);
    // the mode is over: Escape again has nothing to leave, and nothing to cancel
    expect(press(document.body, "Escape")).toBe(false);
    expect(doodl.getSelectedIds()).toEqual(["p"]);
  });

  // TODAY. Retires at stage 6.
  test("TODAY (retires at stage 6): Escape leaves vertex editing of a polygon, keeps the selection, and still reports false (the key is left to the page)", () => {
    const { doodl, canvas } = make();
    doodl.addShape({
      id: "p",
      type: "polygon",
      points: [
        { x: 50, y: 200 },
        { x: 150, y: 200 },
        { x: 150, y: 280 },
        { x: 50, y: 280 },
      ],
      style: doodl.getStyle(),
    } as never);
    doodl.select(["p"]);
    const hoverFirstVertex = (): void => {
      canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: 50, clientY: 200, bubbles: true }));
    };
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 240, bubbles: true })); // vertex editing

    // in vertex editing, Delete on a hovered vertex removes the vertex, not the shape
    hoverFirstVertex();
    expect(press(document.body, "Delete")).toBe(true);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["p"]);
    expect(shape(doodl, "p").points).toHaveLength(3);

    // put it back to four vertices and leave vertex editing with Escape
    doodl.undo();
    doodl.select(["p"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 100, clientY: 240, bubbles: true }));
    expect(press(document.body, "Escape")).toBe(false); // the controller leaves the mode, but the facade reports "not ours"
    expect(doodl.getSelectedIds()).toEqual(["p"]);

    // proof that the mode is over: Delete now removes the selected shape
    hoverFirstVertex();
    expect(press(document.body, "Delete")).toBe(true);
    expect(doodl.getAllShapes()).toEqual([]);
  });

  test("a polygon under way: Escape cancels it from a control outside the container too (a gesture is under way)", () => {
    const p = page({ initialTool: "polygon" });
    tap(p.canvas, 50, 50);
    tap(p.canvas, 150, 50);
    expect(press(p.outside, "Escape")).toBe(true);
    expect(press(p.outside, "Escape")).toBe(false);
  });
});

describe("several instances on one page (today: every instance in scope acts)", () => {
  // RULED (flips at stage 3, the key arbiter; section 3 "Several bindings on one page"): when a key is in the
  // scope of more than one binding, only the one with the most recent press acts; with no press yet, every
  // in-scope binding acts (the first test below, which stays). Fails today: both instances act.
  test.fails("RULED (flips at stage 3): after a press on one instance's canvas, a key aimed at the page acts there alone", () => {
    const a = make();
    const b = make();
    for (const { doodl } of [a, b]) addTwoRects(doodl);
    tap(b.canvas, 380, 280); // a press on empty paper of b: b is the most recent
    for (const { doodl } of [a, b]) doodl.select(["b"]);
    expect(press(document.body, "Delete")).toBe(true);
    expect(b.doodl.getShapes().map((s) => s.id)).toEqual(["a"]);
    expect(a.doodl.getShapes().map((s) => s.id)).toEqual(["a", "b"]);
    // and a press on a hands the keys over
    tap(a.canvas, 380, 280);
    a.doodl.select(["a"]);
    b.doodl.select(["a"]);
    expect(press(document.body, "Delete")).toBe(true);
    expect(a.doodl.getShapes().map((s) => s.id)).toEqual(["b"]);
    expect(b.doodl.getShapes().map((s) => s.id)).toEqual(["a"]);
  });

  test("a key aimed at the page reaches all of them: Ctrl+Z undoes a step in each, Delete deletes in each", () => {
    const a = make();
    const b = make();
    for (const { doodl } of [a, b]) {
      addTwoRects(doodl);
      doodl.updateShapes([{ id: "a", updates: { x: 70 } as never }]);
      doodl.select(["b"]);
    }
    expect(press(document.body, "Delete")).toBe(true);
    expect(a.doodl.getShapes().map((s) => s.id)).toEqual(["a"]);
    expect(b.doodl.getShapes().map((s) => s.id)).toEqual(["a"]);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(true);
    expect(a.doodl.getShapes().map((s) => s.id)).toEqual(["a", "b"]);
    expect(b.doodl.getShapes().map((s) => s.id)).toEqual(["a", "b"]);
  });

  test("a key aimed at one canvas (in the body) is that instance's alone", () => {
    const a = make();
    const b = make();
    for (const { doodl } of [a, b]) {
      addTwoRects(doodl);
      doodl.select(["a"]);
    }
    expect(press(a.canvas, "Delete")).toBe(true);
    expect(a.doodl.getShapes()).toHaveLength(1);
    expect(b.doodl.getShapes()).toHaveLength(2);
  });

  test("a canvas that is destroyed stops hearing keys; the others go on", () => {
    const a = make();
    const b = make();
    for (const { doodl } of [a, b]) {
      addTwoRects(doodl);
      doodl.select(["a"]);
    }
    a.doodl.destroy();
    press(document.body, "Delete");
    expect(a.doodl.getShapes()).toHaveLength(2);
    expect(b.doodl.getShapes()).toHaveLength(1);
  });
});

describe("a readOnly instance", () => {
  test("leaves Backspace, Delete, Ctrl+Z, Ctrl+Y and Escape to the page, and keeps its selection and its shapes", () => {
    const { doodl } = make({ readOnly: true });
    doodl.setShapes([{ id: "a", type: "rect", x: 10, y: 10, width: 50, height: 50, style: doodl.getStyle() } as never]);
    doodl.select(["a"]);
    expect(press(document.body, "Backspace")).toBe(false);
    expect(press(document.body, "Delete")).toBe(false);
    expect(press(document.body, "z", { ctrlKey: true })).toBe(false);
    expect(press(document.body, "y", { ctrlKey: true })).toBe(false);
    expect(press(document.body, "Escape")).toBe(false);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a"]);
  });

  test("hears keys again once it is writable", () => {
    const { doodl } = make({ readOnly: true });
    doodl.setShapes([{ id: "a", type: "rect", x: 10, y: 10, width: 50, height: 50, style: doodl.getStyle() } as never]);
    doodl.select(["a"]);
    expect(press(document.body, "Delete")).toBe(false);
    doodl.setReadOnly(false);
    expect(press(document.body, "Delete")).toBe(true);
    expect(doodl.getAllShapes()).toEqual([]);
  });
});

test("a canvas made through createCanvas is a plain element: the harness has no key listener of its own", () => {
  const canvas = createCanvas();
  expect(press(canvas, "Delete")).toBe(false);
});
