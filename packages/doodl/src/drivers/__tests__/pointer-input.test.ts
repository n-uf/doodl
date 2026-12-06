// @vitest-environment jsdom
/**
 * Touch and pen input of the MouseDriver (pointer events). jsdom has no
 * PointerEvent: a MouseEvent of the pointer type carries the pointer fields.
 * The mouse path (mouse events) is covered by the other driver and Doodl tests.
 */

import { afterEach, describe, expect, test } from "vitest";
import type { Point } from "../../types";
import { MouseDriver, type MouseDriverOptions } from "../mouse-driver";

const W = 400;
const H = 300;

function createCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

interface Ptr {
  id?: number;
  type?: "touch" | "pen" | "mouse";
  primary?: boolean;
  button?: number;
}

function pointer(type: string, x: number, y: number, p: Ptr = {}): MouseEvent {
  const e = new MouseEvent(type, {
    clientX: x,
    clientY: y,
    button: p.button ?? 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(e, {
    pointerId: { value: p.id ?? 1 },
    pointerType: { value: p.type ?? "touch" },
    isPrimary: { value: p.primary ?? true },
  });
  return e;
}

const log: string[] = [];
let driver: MouseDriver | undefined;

function setup(options: MouseDriverOptions = {}): HTMLCanvasElement {
  const canvas = createCanvas();
  const at = (name: string) => (p?: Point) =>
    log.push(p ? `${name} ${p.x},${p.y}` : name);
  driver = new MouseDriver(
    canvas,
    {
      onStart: at("start"),
      onMove: at("move"),
      onEnd: at("end"),
      onDblClick: at("dbl"),
      onHover: at("hover"),
      onCancel: at("cancel"),
    },
    options
  );
  return canvas;
}

afterEach(() => {
  driver?.destroy();
  driver = undefined;
  log.length = 0;
  document.body.innerHTML = "";
});

describe("touch and pen press, move and lift", () => {
  for (const type of ["touch", "pen"] as const) {
    test(`a ${type} drag is one start, its moves and one end`, () => {
      const canvas = setup();
      canvas.dispatchEvent(pointer("pointerdown", 10, 20, { type }));
      window.dispatchEvent(pointer("pointermove", 30, 40, { type }));
      window.dispatchEvent(pointer("pointermove", 50, 60, { type }));
      window.dispatchEvent(pointer("pointerup", 70, 80, { type }));
      expect(log).toEqual([
        "start 10,20",
        "move 30,40",
        "move 50,60",
        "end 70,80",
      ]);
      expect(driver!.isActive()).toBe(false);
    });
  }

  test("points are clamped to the canvas like the mouse's", () => {
    const canvas = setup({ getLogicalSize: () => ({ width: W, height: H }) });
    canvas.dispatchEvent(pointer("pointerdown", 10, 20));
    window.dispatchEvent(pointer("pointermove", 5000, -50));
    window.dispatchEvent(pointer("pointerup", 5000, -50));
    expect(log).toEqual(["start 10,20", `move ${W},0`, `end ${W},0`]);
  });

  test("a second finger is ignored: no start, no move, no end", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 1 }));
    canvas.dispatchEvent(pointer("pointerdown", 200, 200, { id: 2, primary: false }));
    window.dispatchEvent(pointer("pointermove", 200, 210, { id: 2, primary: false }));
    window.dispatchEvent(pointer("pointerup", 200, 210, { id: 2, primary: false }));
    expect(log).toEqual(["start 10,10"]);
    // the first finger goes on and ends on its own
    window.dispatchEvent(pointer("pointermove", 20, 20, { id: 1 }));
    window.dispatchEvent(pointer("pointerup", 20, 20, { id: 1 }));
    expect(log).toEqual(["start 10,10", "move 20,20", "end 20,20"]);
  });

  test("a pen's barrel or eraser button does not draw", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { type: "pen", button: 5 }));
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { type: "pen", button: 2 }));
    expect(log).toEqual([]);
  });

  test("pointercancel ends the gesture with onCancel, not onEnd", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    window.dispatchEvent(pointer("pointermove", 20, 20));
    window.dispatchEvent(pointer("pointercancel", 20, 20));
    // a late up and move reach nobody
    window.dispatchEvent(pointer("pointermove", 30, 30));
    window.dispatchEvent(pointer("pointerup", 30, 30));
    expect(log).toEqual(["start 10,10", "move 20,20", "cancel"]);
    expect(driver!.isActive()).toBe(false);
  });

  test("a new press while one never ended cancels the old one first", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 1 }));
    canvas.dispatchEvent(pointer("pointerdown", 50, 50, { id: 3 }));
    expect(log).toEqual(["start 10,10", "cancel", "start 50,50"]);
  });

  test("cancel() and setDisabled(true) drop the press without a callback", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    driver!.cancel();
    window.dispatchEvent(pointer("pointermove", 20, 20));
    window.dispatchEvent(pointer("pointerup", 20, 20));
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 2 }));
    driver!.setDisabled(true);
    window.dispatchEvent(pointer("pointerup", 20, 20, { id: 2 }));
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 4 }));
    expect(log).toEqual(["start 10,10", "start 10,10"]);
  });

  test("destroy() removes the listeners", () => {
    const canvas = setup();
    driver!.destroy();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    expect(log).toEqual([]);
  });
});

describe("a press the host does not own is the browser's (a scroll), a tap still lands", () => {
  const unowned = { ownsTouch: () => false };

  test("a drag gives no callback at all", () => {
    const canvas = setup(unowned);
    canvas.dispatchEvent(pointer("pointerdown", 100, 100));
    window.dispatchEvent(pointer("pointermove", 100, 140));
    window.dispatchEvent(pointer("pointerup", 100, 180));
    expect(log).toEqual([]);
  });

  test("a cancelled press (the browser scrolls) gives no callback", () => {
    const canvas = setup(unowned);
    canvas.dispatchEvent(pointer("pointerdown", 100, 100));
    window.dispatchEvent(pointer("pointercancel", 100, 130));
    expect(log).toEqual([]);
  });

  test("a tap is a start and an end at once", () => {
    const canvas = setup(unowned);
    canvas.dispatchEvent(pointer("pointerdown", 100, 100));
    window.dispatchEvent(pointer("pointerup", 102, 101));
    expect(log).toEqual(["start 100,100", "end 102,101"]);
  });

  test("the host is asked with the point under the finger", () => {
    const asked: Point[] = [];
    const canvas = setup({ ownsTouch: (p) => (asked.push(p), true) });
    canvas.dispatchEvent(pointer("pointerdown", 33, 44));
    expect(asked).toEqual([{ x: 33, y: 44 }]);
  });

  test("an owned touch stops the browser's scroll once it moves; an unowned one does not", () => {
    let owns = true;
    const canvas = setup({ ownsTouch: () => owns });
    const touchMove = () => new Event("touchmove", { bubbles: true, cancelable: true });

    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 1 }));
    const owned = touchMove();
    canvas.dispatchEvent(owned);
    expect(owned.defaultPrevented).toBe(true);
    window.dispatchEvent(pointer("pointerup", 10, 10, { id: 1 }));

    owns = false;
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 2 }));
    const free = touchMove();
    canvas.dispatchEvent(free);
    expect(free.defaultPrevented).toBe(false);
  });
});

describe("the mouse events a touch leaves behind", () => {
  const mouse = (type: string, x: number, y: number) =>
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });

  test("are ignored: a tap is one gesture, not two", () => {
    const canvas = setup({ ownsTouch: () => false });
    canvas.dispatchEvent(pointer("pointerdown", 50, 50));
    window.dispatchEvent(pointer("pointerup", 50, 50));
    // what a browser sends after a tap
    canvas.dispatchEvent(mouse("mousemove", 50, 50));
    canvas.dispatchEvent(mouse("mousedown", 50, 50));
    window.dispatchEvent(mouse("mouseup", 50, 50));
    expect(log).toEqual(["start 50,50", "end 50,50"]);
  });

  test("a mouse takes over again with its own pointer events", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 50, 50));
    window.dispatchEvent(pointer("pointerup", 50, 50));
    log.length = 0;

    canvas.dispatchEvent(pointer("pointerdown", 60, 60, { id: 9, type: "mouse" }));
    canvas.dispatchEvent(mouse("mousedown", 60, 60));
    window.dispatchEvent(mouse("mouseup", 60, 60));
    expect(log).toEqual(["start 60,60", "end 60,60"]);
  });

  test("a mouse hover after a touch counts once the mouse moves", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 50, 50));
    window.dispatchEvent(pointer("pointerup", 50, 50));
    log.length = 0;

    canvas.dispatchEvent(mouse("mousemove", 70, 70));
    expect(log).toEqual([]); // still the touch's own
    canvas.dispatchEvent(pointer("pointermove", 71, 71, { id: 7, type: "mouse" }));
    canvas.dispatchEvent(mouse("mousemove", 71, 71));
    expect(log).toEqual(["hover 71,71"]);
  });

  test("a mouse event with no pointer event before it is the mouse's", () => {
    const canvas = setup();
    canvas.dispatchEvent(mouse("mousedown", 10, 10));
    window.dispatchEvent(mouse("mouseup", 10, 10));
    expect(log).toEqual(["start 10,10", "end 10,10"]);
  });

  test("a real mouse press through pointer events is not handled twice", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { type: "mouse" }));
    canvas.dispatchEvent(mouse("mousedown", 10, 10));
    window.dispatchEvent(pointer("pointerup", 10, 10, { type: "mouse" }));
    window.dispatchEvent(mouse("mouseup", 10, 10));
    expect(log).toEqual(["start 10,10", "end 10,10"]);
  });
});
