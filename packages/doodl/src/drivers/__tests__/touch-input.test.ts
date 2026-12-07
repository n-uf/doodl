// @vitest-environment jsdom
/**
 * The touch input module on its own: pointer events for touch and pen, the
 * rules for a press the host does not own, and what attaches (and what does
 * not). jsdom has no PointerEvent: a MouseEvent of the pointer type carries the
 * pointer fields. MouseDriver's use of it is covered by pointer-input.test.ts.
 */

import { afterEach, describe, expect, test, vi } from "vitest";
import type { DrawModifiers, Point } from "../../types";
import { MouseDriver } from "../mouse-driver";
import {
  createTouchInput,
  touchActionFor,
  type TouchInput,
  type TouchInputOptions,
} from "../touch-input";

const NONE: DrawModifiers = { shift: false, ctrl: false, alt: false };

function createCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 400, bottom: 300 }) as DOMRect;
  document.body.appendChild(canvas);
  return canvas;
}

function pointer(
  type: string,
  x: number,
  y: number,
  p: { id?: number; kind?: string; primary?: boolean; button?: number } = {}
): MouseEvent {
  const e = new MouseEvent(type, {
    clientX: x,
    clientY: y,
    button: p.button ?? 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(e, {
    pointerId: { value: p.id ?? 1 },
    pointerType: { value: p.kind ?? "touch" },
    isPrimary: { value: p.primary ?? true },
  });
  return e;
}

const log: string[] = [];
let input: TouchInput | undefined;
let state: { disabled: boolean; mouseBusy: boolean };

function setup(
  extra: Partial<TouchInputOptions> = {}
): HTMLCanvasElement {
  const canvas = createCanvas();
  state = { disabled: false, mouseBusy: false };
  const at = (name: string) => (p?: Point) =>
    log.push(p ? `${name} ${p.x},${p.y}` : name);
  input = createTouchInput(
    canvas,
    {
      onStart: at("start"),
      onMove: at("move"),
      onEnd: at("end"),
      onCancel: at("cancel"),
    },
    {
      ownsTouch: () => true,
      read: (e) => ({ x: e.clientX, y: e.clientY }),
      modifiers: () => NONE,
      isDisabled: () => state.disabled,
      isMouseBusy: () => state.mouseBusy,
      ...extra,
    }
  );
  return canvas;
}

afterEach(() => {
  input?.destroy();
  input = undefined;
  log.length = 0;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("touchActionFor", () => {
  test("the page scrolls and zooms under a finger where it may", () => {
    expect(touchActionFor(true)).toBe("pan-x pan-y pinch-zoom");
  });

  test("a drawing tool takes every touch", () => {
    expect(touchActionFor(false)).toBe("none");
  });
});

describe("an owned press", () => {
  test("a drag is one start, its moves and one end, with the host's modifiers", () => {
    const seen: DrawModifiers[] = [];
    const shift: DrawModifiers = { shift: true, ctrl: false, alt: false };
    const canvas = createCanvas();
    input = createTouchInput(
      canvas,
      {
        onStart: (_p, m) => seen.push(m),
        onMove: (_p, m) => seen.push(m),
        onEnd: (_p, m) => seen.push(m),
      },
      {
        ownsTouch: () => true,
        read: (e) => ({ x: e.clientX, y: e.clientY }),
        modifiers: () => shift,
        isDisabled: () => false,
        isMouseBusy: () => false,
      }
    );
    canvas.dispatchEvent(pointer("pointerdown", 1, 1));
    window.dispatchEvent(pointer("pointermove", 2, 2));
    window.dispatchEvent(pointer("pointerup", 3, 3));
    expect(seen).toEqual([shift, shift, shift]);
  });

  test("start, moves wherever the finger goes, end", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 20));
    expect(input!.isActive()).toBe(true);
    window.dispatchEvent(pointer("pointermove", 30, 40));
    window.dispatchEvent(pointer("pointerup", 50, 60));
    expect(log).toEqual(["start 10,20", "move 30,40", "end 50,60"]);
    expect(input!.isActive()).toBe(false);
  });

  test("ownsTouch is asked with the point under the finger", () => {
    const ownsTouch = vi.fn(() => true);
    const canvas = setup({ ownsTouch });
    canvas.dispatchEvent(pointer("pointerdown", 7, 9));
    expect(ownsTouch).toHaveBeenCalledWith({ x: 7, y: 9 });
  });

  test("a cancelled gesture calls onCancel, and no end follows", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 20));
    window.dispatchEvent(pointer("pointercancel", 10, 20));
    expect(log).toEqual(["start 10,20", "cancel"]);
    expect(input!.isActive()).toBe(false);
  });

  test("a new press while one never ended cancels the old one first", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 1, 1, { id: 1 }));
    canvas.dispatchEvent(pointer("pointerdown", 5, 5, { id: 2 }));
    expect(log).toEqual(["start 1,1", "cancel", "start 5,5"]);
  });

  test("the browser's touch move is stopped while the press is ours", () => {
    const canvas = setup();
    const move = () => new Event("touchmove", { cancelable: true });
    const before = move();
    canvas.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(false);
    canvas.dispatchEvent(pointer("pointerdown", 1, 1));
    const during = move();
    canvas.dispatchEvent(during);
    expect(during.defaultPrevented).toBe(true);
  });

  test("cancel() draws nothing more but keeps the scroll blocked until the lift", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 1, 1));
    input!.cancel();
    expect(input!.isActive()).toBe(false);
    const stray = new Event("touchmove", { cancelable: true });
    canvas.dispatchEvent(stray);
    expect(stray.defaultPrevented).toBe(true);
    window.dispatchEvent(pointer("pointermove", 9, 9));
    window.dispatchEvent(pointer("pointerup", 9, 9));
    expect(log).toEqual(["start 1,1"]);
    const after = new Event("touchmove", { cancelable: true });
    canvas.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});

describe("a press the host does not own", () => {
  test("a tap (no movement) is a start and an end", () => {
    const canvas = setup({ ownsTouch: () => false });
    canvas.dispatchEvent(pointer("pointerdown", 10, 20));
    expect(log).toEqual([]);
    window.dispatchEvent(pointer("pointerup", 12, 21));
    expect(log).toEqual(["start 10,20", "end 12,21"]);
  });

  test("a scroll (it moved past the slop) reaches nothing", () => {
    const canvas = setup({ ownsTouch: () => false });
    canvas.dispatchEvent(pointer("pointerdown", 10, 20));
    window.dispatchEvent(pointer("pointermove", 10, 80));
    window.dispatchEvent(pointer("pointerup", 10, 90));
    expect(log).toEqual([]);
  });

  test("the browser's touch move is not stopped", () => {
    const canvas = setup({ ownsTouch: () => false });
    canvas.dispatchEvent(pointer("pointerdown", 10, 20));
    const move = new Event("touchmove", { cancelable: true });
    canvas.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
  });
});

describe("which pointers count", () => {
  test("the mouse's pointer events are ignored: it has its own events", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 20, { kind: "mouse" }));
    expect(log).toEqual([]);
    expect(input!.touched()).toBe(false);
  });

  test("a second finger is ignored", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 1, 1, { id: 1 }));
    canvas.dispatchEvent(
      pointer("pointerdown", 9, 9, { id: 2, primary: false })
    );
    window.dispatchEvent(pointer("pointermove", 5, 5, { id: 2 }));
    expect(log).toEqual(["start 1,1"]);
  });

  test("a press by a button other than the contact button is ignored", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 1, 1, { button: 2 }));
    expect(log).toEqual([]);
  });

  test("nothing starts while disabled", () => {
    const canvas = setup();
    state.disabled = true;
    canvas.dispatchEvent(pointer("pointerdown", 1, 1));
    expect(log).toEqual([]);
  });

  test("a finger does not break a mouse gesture under way", () => {
    const canvas = setup();
    state.mouseBusy = true;
    canvas.dispatchEvent(pointer("pointerdown", 1, 1));
    expect(log).toEqual([]);
    expect(input!.isActive()).toBe(false);
  });
});

describe("what the mouse side is told", () => {
  test("touched(): a touch or pen pointer was the latest, a mouse move on the canvas ends it", () => {
    const canvas = setup();
    expect(input!.touched()).toBe(false);
    canvas.dispatchEvent(pointer("pointerdown", 1, 1, { kind: "pen" }));
    expect(input!.touched()).toBe(true);
    canvas.dispatchEvent(pointer("pointermove", 2, 2, { kind: "mouse" }));
    expect(input!.touched()).toBe(false);
  });

  test("busy(): a press is tracked, even after the mouse moved", () => {
    const canvas = setup();
    expect(input!.busy()).toBe(false);
    canvas.dispatchEvent(pointer("pointerdown", 1, 1));
    canvas.dispatchEvent(pointer("pointermove", 2, 2, { kind: "mouse" }));
    expect(input!.touched()).toBe(false);
    expect(input!.busy()).toBe(true);
    window.dispatchEvent(pointer("pointerup", 2, 2));
    expect(input!.busy()).toBe(false);
  });
});

describe("listeners", () => {
  test("destroy detaches the canvas and the window listeners", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 1, 1));
    input!.destroy();
    window.dispatchEvent(pointer("pointermove", 2, 2));
    window.dispatchEvent(pointer("pointerup", 3, 3));
    canvas.dispatchEvent(pointer("pointerdown", 4, 4));
    expect(log).toEqual(["start 1,1"]);
  });

  test("a driver made with no ownsTouch attaches no pointer or touch listener, on the canvas or the window", () => {
    const canvas = createCanvas();
    const onCanvas = vi.spyOn(canvas, "addEventListener");
    const onWindow = vi.spyOn(window, "addEventListener");
    const driver = new MouseDriver(canvas, {
      onStart: () => {},
      onMove: () => {},
      onEnd: () => {},
      onDblClick: () => {},
    });
    canvas.dispatchEvent(pointer("pointerdown", 1, 1));
    const types = [...onCanvas.mock.calls, ...onWindow.mock.calls].map(
      (c) => c[0]
    );
    expect(types.filter((t) => /pointer|touch/.test(t))).toEqual([]);
    expect(types).toContain("mousedown");
    driver.destroy();
  });

  test("a driver made with ownsTouch attaches them, after the mouse's own, in a fixed order", () => {
    const canvas = createCanvas();
    const onCanvas = vi.spyOn(canvas, "addEventListener");
    const driver = new MouseDriver(
      canvas,
      {
        onStart: () => {},
        onMove: () => {},
        onEnd: () => {},
        onDblClick: () => {},
      },
      { ownsTouch: () => true }
    );
    expect(onCanvas.mock.calls.map((c) => c[0])).toEqual([
      "mousedown",
      "dblclick",
      "mousemove",
      "pointerdown",
      "pointermove",
      "touchmove",
    ]);
    driver.destroy();
  });
});
