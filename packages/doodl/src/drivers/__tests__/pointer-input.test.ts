// @vitest-environment jsdom
/**
 * Touch and pen input of the MouseDriver (pointer events). jsdom has no
 * PointerEvent: a MouseEvent of the pointer type carries the pointer fields.
 * The mouse path (mouse events) is covered by the other driver and Doodl tests.
 */

import { afterEach, describe, expect, test, vi } from "vitest";
import type { Point } from "../../types";
import { MouseDriver, type MouseDriverCallbacks, type MouseDriverOptions } from "../mouse-driver";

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

/**
 * `ownsTouch` turns touch and pen on (the default here, owning every touch);
 * pass `{ ownsTouch: undefined }` for a driver that looks at no pointer event.
 */
function setup(options: MouseDriverOptions = {}, onPress?: MouseDriverCallbacks["onPress"]): HTMLCanvasElement {
  const canvas = createCanvas();
  const at = (name: string) => (p?: Point) =>
    log.push(p ? `${name} ${p.x},${p.y}` : name);
  driver = new MouseDriver(
    canvas,
    {
      onPress,
      onStart: at("start"),
      onMove: at("move"),
      onEnd: at("end"),
      onDblClick: at("dbl"),
      onHover: at("hover"),
      onCancel: at("cancel"),
    },
    { ownsTouch: () => true, ...options }
  );
  return canvas;
}

afterEach(() => {
  driver?.destroy();
  driver = undefined;
  log.length = 0;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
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

describe("without ownsTouch (the default): no touch or pen handling, as before", () => {
  const mouse = (type: string, x: number, y: number) =>
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });

  test("pointer events of a finger reach no callback; its mouse events do", () => {
    const canvas = setup({ ownsTouch: undefined });
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    window.dispatchEvent(pointer("pointermove", 30, 30));
    window.dispatchEvent(pointer("pointerup", 30, 30));
    expect(log).toEqual([]);
    // what a browser sends after a tap: handled as the mouse always was
    canvas.dispatchEvent(mouse("mousedown", 30, 30));
    window.dispatchEvent(mouse("mouseup", 30, 30));
    expect(log).toEqual(["start 30,30", "end 30,30"]);
  });

  test("a touch move is never stopped from scrolling", () => {
    const canvas = setup({ ownsTouch: undefined });
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    const move = new Event("touchmove", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
  });
});

describe("a mouse and a finger at once (a touch laptop)", () => {
  const mouse = (type: string, x: number, y: number) =>
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });

  test("a finger that lands during a mouse drag does not break it", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 1, type: "mouse" }));
    canvas.dispatchEvent(mouse("mousedown", 10, 10));
    canvas.dispatchEvent(pointer("pointerdown", 200, 200, { id: 5, type: "touch" }));
    window.dispatchEvent(pointer("pointerup", 205, 205, { id: 5, type: "touch" }));
    window.dispatchEvent(mouse("mousemove", 50, 50));
    window.dispatchEvent(mouse("mouseup", 60, 60));
    expect(log).toEqual(["start 10,10", "move 50,50", "end 60,60"]);
    expect(driver!.isActive()).toBe(false);
  });

  test("a mouse press during a finger gesture does not break it", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 5, type: "touch" }));
    canvas.dispatchEvent(pointer("pointerdown", 99, 99, { id: 1, type: "mouse" }));
    canvas.dispatchEvent(mouse("mousedown", 99, 99));
    window.dispatchEvent(mouse("mouseup", 99, 99));
    expect(driver!.isActive()).toBe(true);
    window.dispatchEvent(pointer("pointermove", 20, 20, { id: 5, type: "touch" }));
    window.dispatchEvent(pointer("pointerup", 30, 30, { id: 5, type: "touch" }));
    expect(log).toEqual(["start 10,10", "move 20,20", "end 30,30"]);
  });

  test("a finger's end does not end a mouse gesture that began after it", () => {
    const canvas = setup({ ownsTouch: () => false });
    // an unowned finger is only a tap candidate: it never made the driver active
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { id: 5, type: "touch" }));
    canvas.dispatchEvent(pointer("pointerdown", 99, 99, { id: 1, type: "mouse" }));
    canvas.dispatchEvent(mouse("mousedown", 99, 99)); // refused: a finger is down
    window.dispatchEvent(pointer("pointerup", 300, 300, { id: 5, type: "touch" }));
    expect(log).toEqual([]);
    expect(driver!.isActive()).toBe(false);
  });
});

describe("cancel() during a touch (Escape, a tool change)", () => {
  const touchMove = () => new Event("touchmove", { bubbles: true, cancelable: true });

  test("the rest of that finger's moves still do not scroll, until it lifts", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    driver!.cancel();
    // the gesture draws nothing more ...
    window.dispatchEvent(pointer("pointermove", 20, 20));
    expect(log).toEqual(["start 10,10"]);
    // ... but its scroll stays blocked
    const during = touchMove();
    canvas.dispatchEvent(during);
    expect(during.defaultPrevented).toBe(true);
    // a second cancel() does not lift the block
    driver!.cancel();
    const again = touchMove();
    canvas.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(true);

    window.dispatchEvent(pointer("pointerup", 20, 20));
    const after = touchMove();
    canvas.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
    expect(log).toEqual(["start 10,10"]); // no end, no cancel
  });

  test("a pointercancel after cancel() lifts the block too", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    driver!.cancel();
    window.dispatchEvent(pointer("pointercancel", 10, 10));
    const move = touchMove();
    canvas.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
    expect(log).toEqual(["start 10,10"]);
  });
});

describe("the host's press hook (onPress) at a touch", () => {
  const heard = (p: Point) => log.push(`press ${p.x},${p.y}`);

  test("a touch the view takes: the hook hears it at the finger-down, before the start", () => {
    const canvas = setup({}, (_e, p) => heard(p));
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    window.dispatchEvent(pointer("pointerup", 60, 10));
    expect(log).toEqual(["press 10,10", "start 10,10", "end 60,10"]);
  });

  test("a touch that may scroll the page: a scroll never reaches the hook, a tap does, at its lift", () => {
    const canvas = setup({ ownsTouch: () => false }, (_e, p) => heard(p));
    canvas.dispatchEvent(pointer("pointerdown", 100, 100));
    window.dispatchEvent(pointer("pointermove", 100, 140));
    window.dispatchEvent(pointer("pointerup", 100, 180));
    expect(log).toEqual([]);
    canvas.dispatchEvent(pointer("pointerdown", 100, 100));
    expect(log).toEqual([]);
    window.dispatchEvent(pointer("pointerup", 101, 100));
    expect(log).toEqual(["press 100,100", "start 100,100", "end 101,100"]);
  });

  test("a hook that hands the touch to the page (a tool change): who owns it is asked again; the hook is heard once", () => {
    let owns = true;
    const asked: boolean[] = [];
    const canvas = setup({ ownsTouch: () => (asked.push(owns), owns) }, (_e, p) => {
      heard(p);
      owns = false;
    });
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    expect(asked).toEqual([true, false]);
    expect(log).toEqual(["press 10,10"]);
    // not ours any more: its moves may scroll, and its tap lands without a second call of the hook
    const move = new Event("touchmove", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
    window.dispatchEvent(pointer("pointerup", 10, 10));
    expect(log).toEqual(["press 10,10", "start 10,10", "end 10,10"]);
  });

  test("a throw in the hook is reported and drops that press (touch and mouse); the next press works", () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    let fail = true;
    const canvas = setup({}, () => {
      if (fail) throw new Error("host hook");
    });
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    window.dispatchEvent(pointer("pointerup", 60, 10));
    canvas.dispatchEvent(pointer("pointerdown", 10, 10, { type: "mouse" }));
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 60, clientY: 10, bubbles: true }));
    expect(reported).toHaveBeenCalledTimes(2);
    expect(log).toEqual([]);
    fail = false;
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 10, clientY: 10, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 60, clientY: 10, bubbles: true }));
    expect(log).toEqual(["start 10,10", "end 60,10"]);
  });
});
