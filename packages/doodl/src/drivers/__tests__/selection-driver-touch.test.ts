// @vitest-environment jsdom
/**
 * SelectionDriver by touch and pen (pointer events): a drag selects from the
 * text under the press to the text under the pointer, the primary pointer
 * only; the container takes `touch-action: none` while enabled; pointercancel
 * drops the half-made highlight; the mouse events after a press are ignored;
 * with `touch` off nothing is listened to or styled.
 *
 * jsdom has no layout: one text node on one line, CHAR_W px per character,
 * and `caretPositionFromPoint` is stubbed to match.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Bounds } from "../../types";
import { SelectionDriver, type SelectionDriverOptions } from "../selection-driver";
import { FakeMatrix, FakeQuad } from "./dom-geometry";

const CHAR_W = 8;
const LINE_H = 20;
const LEFT = 10;
const TEXT = "Hello plain world";

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

const originalGetClientRects = Range.prototype.getClientRects;

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  vi.stubGlobal("DOMMatrix", FakeMatrix);
  vi.stubGlobal("DOMQuad", FakeQuad);
  Range.prototype.getClientRects = function (this: Range) {
    if (this.endOffset <= this.startOffset) return [] as unknown as DOMRectList;
    return [
      rect(
        LEFT + this.startOffset * CHAR_W,
        10,
        (this.endOffset - this.startOffset) * CHAR_W,
        LINE_H,
      ),
    ] as unknown as DOMRectList;
  };
});

/** Every driver a test made: its document listeners must not outlive the test */
const drivers: SelectionDriver[] = [];

afterEach(() => {
  for (const driver of drivers.splice(0)) driver.destroy();
  Range.prototype.getClientRects = originalGetClientRects;
  delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

function setup(options: SelectionDriverOptions = {}, enable = true) {
  document.body.innerHTML = `<canvas></canvas><div id="text">${TEXT}</div>`;
  const canvas = document.querySelector("canvas")!;
  const container = document.getElementById("text")!;
  container.getBoundingClientRect = () => rect(0, 0, 600, 400);
  const node = container.firstChild!;
  (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = (
    x: number,
  ) => ({
    offsetNode: node,
    offset: Math.max(0, Math.min(TEXT.length, Math.round((x - LEFT) / CHAR_W))),
  });
  const onSelectionStart = vi.fn();
  const onSelectionEnd = vi.fn<(rects: Bounds[], text: string) => void>();
  const onSelectionCancel = vi.fn<() => void>();
  const driver = new SelectionDriver(
    canvas,
    container,
    { onSelectionStart, onSelectionEnd, onSelectionCancel },
    options,
  );
  drivers.push(driver);
  if (enable) driver.enable();
  return { canvas, container, node, driver, onSelectionStart, onSelectionEnd, onSelectionCancel };
}

/** The x that puts the caret at character `i` */
const x = (i: number): number => LEFT + i * CHAR_W;

/** The event time (ms) of the events the tests send; `clock += n` lets time pass */
let clock = 1000;

interface Ptr {
  buttons?: number;
  pointerId?: number;
  pointerType?: "touch" | "pen" | "mouse";
  isPrimary?: boolean;
  button?: number;
  /** In the line unless given */
  y?: number;
}

/** A PointerEvent as jsdom has none: a MouseEvent carrying the pointer fields */
function pointer(
  type: string,
  at: number,
  init: Ptr = {},
  target: EventTarget = document.getElementById("text")!,
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    clientX: x(at),
    clientY: init.y ?? 20,
  });
  Object.defineProperties(event, {
    pointerId: { value: init.pointerId ?? 1 },
    pointerType: { value: init.pointerType ?? "touch" },
    isPrimary: { value: init.isPrimary ?? true },
    // a pointer is pressed (buttons 1) from its down to its up
    buttons: { value: init.buttons ?? (type === "pointerdown" || type === "pointermove" ? 1 : 0) },
    timeStamp: { value: clock },
  });
  target.dispatchEvent(event);
  return event;
}

describe("SelectionDriver by touch and pen", () => {
  test("a finger drag selects from the press to the pointer", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    expect(h.onSelectionStart).toHaveBeenCalledTimes(1);
    pointer("pointermove", 9);
    pointer("pointermove", 11);
    pointer("pointerup", 11);

    expect(h.onSelectionCancel).not.toHaveBeenCalled();
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);
    const [rects, text] = h.onSelectionEnd.mock.calls[0]!;
    expect(text).toBe("plain");
    expect(rects).toEqual([{ x: x(6), y: 10, width: 5 * CHAR_W, height: LINE_H }]);
  });

  test("a pen does the same", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 0, { pointerType: "pen" });
    pointer("pointermove", 5, { pointerType: "pen" });
    pointer("pointerup", 5, { pointerType: "pen" });
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("Hello");
  });

  test("a drag backwards selects the same text", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 11);
    pointer("pointermove", 6);
    pointer("pointerup", 6);
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("plain");
  });

  test("a tap selects nothing", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointerup", 6);
    expect(h.onSelectionEnd).not.toHaveBeenCalled();
    expect(h.onSelectionCancel).toHaveBeenCalledTimes(1);
  });

  test("a stale selection is not taken by a tap", () => {
    const h = setup({ touch: true });
    const range = document.createRange();
    range.setStart(h.node, 0);
    range.setEnd(h.node, 5);
    window.getSelection()!.addRange(range);
    pointer("pointerdown", 6);
    pointer("pointerup", 6);
    expect(h.onSelectionEnd).not.toHaveBeenCalled();
  });

  test("pointercancel drops the half-made highlight and the selection", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointermove", 11);
    expect(window.getSelection()!.toString()).toBe("plain");
    pointer("pointercancel", 11);

    expect(h.onSelectionEnd).not.toHaveBeenCalled();
    expect(h.onSelectionCancel).toHaveBeenCalledTimes(1);
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(h.driver.isSelecting()).toBe(false);
    // a pointerup that follows (it should not) finalizes nothing
    pointer("pointerup", 11);
    expect(h.onSelectionEnd).not.toHaveBeenCalled();
  });

  test("only the primary pointer selects: a second finger is ignored", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointerdown", 0, { pointerId: 2, isPrimary: false });
    pointer("pointermove", 3, { pointerId: 2, isPrimary: false });
    pointer("pointermove", 11);
    pointer("pointerup", 3, { pointerId: 2, isPrimary: false });
    expect(h.driver.isSelecting()).toBe(true);
    pointer("pointerup", 11);
    expect(h.onSelectionStart).toHaveBeenCalledTimes(1);
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("plain");
  });

  test("a press outside the text container starts nothing", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6, {}, h.canvas);
    expect(h.onSelectionStart).not.toHaveBeenCalled();
    expect(h.driver.isSelecting()).toBe(false);
  });

  test("a non-primary mouse button does not start a touch selection", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6, { button: 2 });
    expect(h.onSelectionStart).not.toHaveBeenCalled();
  });

  test("the mouse events after a touch press are ignored (and the mousedown is cancelled)", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointermove", 11);
    pointer("pointerup", 11);
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);

    // what the browser sends after the touch
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: x(11) });
    h.container.dispatchEvent(down);
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: x(11) }));
    expect(down.defaultPrevented).toBe(true);
    expect(h.onSelectionStart).toHaveBeenCalledTimes(1);
    expect(h.driver.isSelecting()).toBe(false);
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);
    expect(h.onSelectionCancel).not.toHaveBeenCalled();
  });

  test("a mouse press after a touch is the mouse's again, with touch on", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointerup", 6);

    pointer("pointerdown", 0, { pointerType: "mouse" });
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientY: 20 });
    h.container.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    expect(h.driver.isSelecting()).toBe(true);
    // the mouse path selects natively: the browser's selection is read
    const range = document.createRange();
    range.setStart(h.node, 0);
    range.setEnd(h.node, 5);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientY: 20 }));
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("Hello");
  });

  test("a mouse pointer makes no selection of its own", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6, { pointerType: "mouse" });
    pointer("pointermove", 11, { pointerType: "mouse" });
    expect(h.onSelectionStart).not.toHaveBeenCalled();
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });

  test("the container takes touch-action none while enabled and gets its own value back", () => {
    const h = setup({ touch: true }, false);
    h.container.style.touchAction = "pan-y";
    h.driver.enable();
    expect(h.container.style.touchAction).toBe("none");
    h.driver.enable(); // again: the saved value is not overwritten by "none"
    h.driver.disable();
    expect(h.container.style.touchAction).toBe("pan-y");

    h.driver.enable();
    expect(h.container.style.touchAction).toBe("none");
    h.driver.destroy();
    expect(h.container.style.touchAction).toBe("pan-y");
  });

  test("a disabled driver ignores the pointer", () => {
    const h = setup({ touch: true });
    h.driver.disable();
    pointer("pointerdown", 6);
    pointer("pointerup", 11);
    expect(h.onSelectionStart).not.toHaveBeenCalled();
  });

  test("touch off: no pointer listener, no touch-action, the finger is not handled", () => {
    const add = vi.spyOn(document, "addEventListener");
    const h = setup({}, false);
    h.container.style.touchAction = "pan-y";
    h.driver.enable();
    const types = add.mock.calls.map((c) => c[0]);
    expect(types.some((t) => t.startsWith("pointer") || t.startsWith("touch"))).toBe(false);
    expect(h.container.style.touchAction).toBe("pan-y");

    pointer("pointerdown", 6);
    pointer("pointermove", 11);
    pointer("pointerup", 11);
    expect(h.onSelectionStart).not.toHaveBeenCalled();
    expect(h.onSelectionEnd).not.toHaveBeenCalled();
    h.driver.disable();
    expect(h.container.style.touchAction).toBe("pan-y");
  });

  test("touch off: the mouse still works, and a mousedown is not cancelled", () => {
    const h = setup({});
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientY: 20 });
    h.container.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    expect(h.onSelectionStart).toHaveBeenCalledTimes(1);
  });

  test("falls back to caretRangeFromPoint", () => {
    const h = setup({ touch: true });
    delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    (document as unknown as { caretRangeFromPoint: unknown }).caretRangeFromPoint = (x0: number) => {
      const r = document.createRange();
      const offset = Math.round((x0 - LEFT) / CHAR_W);
      r.setStart(h.node, offset);
      r.setEnd(h.node, offset);
      return r;
    };
    try {
      pointer("pointerdown", 6);
      pointer("pointermove", 11);
      pointer("pointerup", 11);
      expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("plain");
    } finally {
      delete (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint;
    }
  });
});

/** A native (mouse) selection of characters `from` to `to` */
function nativeSelect(node: Node, from: number, to: number): void {
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, to);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

const mouseDown = (target: EventTarget): MouseEvent => {
  const e = new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientY: 20 });
  target.dispatchEvent(e);
  return e;
};
const mouseUp = (): void => {
  document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientY: 20 }));
};

describe("SelectionDriver: a mouse and a finger at once", () => {
  test("a finger landing during a mouse drag starts nothing and leaves the mouse's selection", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 0, { pointerType: "mouse" });
    mouseDown(h.container);
    nativeSelect(h.node, 0, 5);
    expect(h.driver.isSelecting()).toBe(true);

    pointer("pointerdown", 6, { pointerId: 2 });
    pointer("pointermove", 11, { pointerId: 2 });
    pointer("pointerup", 11, { pointerId: 2 });
    // what the browser sends after a finger tap
    const copy = mouseDown(h.container);
    expect(copy.defaultPrevented).toBe(true);

    expect(h.onSelectionStart).toHaveBeenCalledTimes(1);
    expect(window.getSelection()!.toString()).toBe("Hello");
    expect(h.driver.isSelecting()).toBe(true);
    mouseUp();
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("Hello");
  });

  test("a mouse press during a finger drag does not start, move or end the finger's selection", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointermove", 9);
    expect(h.onSelectionStart).toHaveBeenCalledTimes(1);

    pointer("pointerdown", 0, { pointerId: 9, pointerType: "mouse" });
    const down = mouseDown(h.container);
    document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientY: 300 }));
    mouseUp();
    expect(down.defaultPrevented).toBe(true);
    expect(h.onSelectionStart).toHaveBeenCalledTimes(1);
    expect(h.onSelectionEnd).not.toHaveBeenCalled();
    expect(h.driver.isSelecting()).toBe(true);

    pointer("pointermove", 11);
    pointer("pointerup", 11);
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("plain");
    // the mouse copy of the finger's lift is still the finger's
    expect(mouseDown(h.container).defaultPrevented).toBe(true);
  });
});

describe("SelectionDriver: touch details", () => {
  /** jsdom's style object drops `-webkit-touch-callout`: keep it where the test can read it */
  function trackCallout(el: HTMLElement): { value: () => string; set: (v: string) => void; calls: string[][] } {
    const store = new Map<string, string>();
    const calls: string[][] = [];
    vi.spyOn(el.style, "setProperty").mockImplementation((p: string, v: string | null) => {
      calls.push([p, v ?? ""]);
      if (p === "-webkit-touch-callout") store.set(p, v ?? "");
    });
    vi.spyOn(el.style, "getPropertyValue").mockImplementation((p: string) => store.get(p) ?? "");
    return {
      value: () => store.get("-webkit-touch-callout") ?? "",
      set: (v) => void store.set("-webkit-touch-callout", v),
      calls,
    };
  }

  test("the container takes -webkit-touch-callout none while enabled and gets its own value back", () => {
    const h = setup({ touch: true }, false);
    const callout = trackCallout(h.container);
    callout.set("default");
    h.driver.enable();
    expect(callout.value()).toBe("none");
    h.driver.disable();
    expect(callout.value()).toBe("default");

    callout.set("");
    h.driver.enable();
    h.driver.destroy();
    expect(callout.value()).toBe("");
  });

  test("touch off: -webkit-touch-callout is not touched", () => {
    const h = setup({}, false);
    const callout = trackCallout(h.container);
    h.driver.enable();
    h.driver.disable();
    expect(callout.calls.filter(([p]) => p === "-webkit-touch-callout")).toEqual([]);
  });

  test("the container takes -webkit-user-select text while enabled (Safari that reads only the prefixed property, before 27.3) and drops it on disable", () => {
    const h = setup({}, false);
    const set = vi.spyOn(h.container.style, "setProperty");
    const remove = vi.spyOn(h.container.style, "removeProperty");
    h.driver.enable();
    expect(set).toHaveBeenCalledWith("-webkit-user-select", "text");
    h.driver.disable();
    expect(remove).toHaveBeenCalledWith("-webkit-user-select");
  });

  test("a -webkit-user-select the container had of its own comes back on disable", () => {
    const h = setup({}, false);
    const style = h.container.style;
    vi.spyOn(style, "getPropertyValue").mockImplementation((p: string) => (p === "-webkit-user-select" ? "none" : ""));
    const set = vi.spyOn(style, "setProperty");
    h.driver.enable();
    h.driver.disable();
    expect(set.mock.calls.filter(([p]) => p === "-webkit-user-select").map(([, v]) => v)).toEqual(["text", "none"]);
  });

  test("a context menu (long press) is prevented only while a finger is down", () => {
    const h = setup({ touch: true });
    const menu = () => {
      const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "timeStamp", { value: clock });
      h.container.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(menu()).toBe(false);
    pointer("pointerdown", 6);
    expect(menu()).toBe(true);
    pointer("pointerup", 6);
    clock += 200;
    expect(menu()).toBe(false);
    h.driver.disable();
    pointer("pointerdown", 6);
    expect(menu()).toBe(false);
  });

  test("a context menu that follows the lift by a moment (Windows) is prevented too", () => {
    const h = setup({ touch: true });
    const menu = () => {
      const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "timeStamp", { value: clock });
      h.container.dispatchEvent(e);
      return e.defaultPrevented;
    };
    pointer("pointerdown", 6);
    pointer("pointermove", 11);
    pointer("pointerup", 11);
    clock += 20;
    expect(menu()).toBe(true);
    clock += 100;
    expect(menu()).toBe(false);
    // a cancelled press is a lifted one
    pointer("pointerdown", 6);
    pointer("pointercancel", 6);
    clock += 20;
    expect(menu()).toBe(true);
  });

  test("a lost lift: a new finger ends the old press, starts its own, and the menu is free after it", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6, { pointerId: 1 });
    pointer("pointermove", 9, { pointerId: 1 });
    // no pointerup for id 1: the next finger lands
    pointer("pointerdown", 0, { pointerId: 2 });
    expect(h.onSelectionCancel).toHaveBeenCalledTimes(1);
    expect(h.onSelectionStart).toHaveBeenCalledTimes(2);
    // the old press is nothing now
    pointer("pointermove", 15, { pointerId: 1 });
    pointer("pointermove", 5, { pointerId: 2 });
    pointer("pointerup", 5, { pointerId: 2 });
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("Hello");

    clock += 200;
    const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "timeStamp", { value: clock });
    h.container.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(h.driver.isSelecting()).toBe(false);
  });

  test("a mouse press or a second finger does not end a press (only a new first finger does)", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointerdown", 0, { pointerId: 2, isPrimary: false });
    pointer("pointerdown", 0, { pointerId: 3, pointerType: "mouse" });
    expect(h.onSelectionCancel).not.toHaveBeenCalled();
    expect(h.onSelectionStart).toHaveBeenCalledTimes(1);
    expect(h.driver.isSelecting()).toBe(true);
  });

  test("a move with nothing pressed ends the press (its lift was lost) and finalizes it", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointermove", 11);
    pointer("pointermove", 11, { buttons: 0 }); // a pen released outside the window, hovering back
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("plain");
    expect(h.driver.isSelecting()).toBe(false);
    // the next press is a fresh one
    pointer("pointerdown", 0);
    expect(h.onSelectionStart).toHaveBeenCalledTimes(2);
    expect(h.driver.isSelecting()).toBe(true);
  });

  test("disabling between the lift and the next frame gives no highlight after it", () => {
    const frames: FrameRequestCallback[] = [];
    const h = setup({ touch: true });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return 0;
    });
    pointer("pointerdown", 6);
    pointer("pointermove", 11);
    pointer("pointerup", 11);
    expect(frames).toHaveLength(1);
    h.driver.disable(); // the tool changed
    for (const frame of frames) frame(0);
    expect(h.onSelectionEnd).not.toHaveBeenCalled();
  });

  test("the same for a mouse drag", () => {
    const frames: FrameRequestCallback[] = [];
    const h = setup({});
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return 0;
    });
    mouseDown(h.container);
    nativeSelect(h.node, 0, 5);
    mouseUp();
    h.driver.disable();
    for (const frame of frames) frame(0);
    expect(h.onSelectionEnd).not.toHaveBeenCalled();
  });

  test("touch off: a context menu is left alone", () => {
    const h = setup({});
    const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    h.container.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  test("a point over text outside the container extends nothing", () => {
    const h = setup({ touch: true });
    const other = document.createElement("p");
    other.textContent = "another page";
    document.body.append(other);
    const real = (document as unknown as { caretPositionFromPoint: (x: number) => unknown })
      .caretPositionFromPoint;
    (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = (x: number) =>
      x > LEFT + 14 * CHAR_W ? { offsetNode: other.firstChild, offset: 5 } : real(x);

    pointer("pointerdown", 6);
    pointer("pointermove", 9);
    pointer("pointermove", 15);
    expect(window.getSelection()!.toString()).toBe("pla");
    pointer("pointerup", 15);
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("pla");
  });

  test("a drag that leaves the line runs on to the end of the text, where the browser names the container", () => {
    // (Chromium up to 150, below a line of a PDF.js text layer: the layer, offset 0)
    const h = setup({ touch: true });
    const doc = document as unknown as { caretPositionFromPoint: (x: number, y: number) => unknown };
    const real = doc.caretPositionFromPoint;
    doc.caretPositionFromPoint = (x, y) =>
      y > 10 + LINE_H ? { offsetNode: h.container, offset: 0 } : real(x, y);
    pointer("pointerdown", 6);
    pointer("pointermove", 6, { y: 60 });
    expect(window.getSelection()!.toString()).toBe("plain world");
    pointer("pointermove", 5, { y: 300 });
    pointer("pointerup", 5, { y: 300 });
    expect(h.onSelectionEnd).toHaveBeenCalledTimes(1);
    expect(h.onSelectionEnd.mock.calls[0]![1]).toBe("plain world");
  });

  test("disabling during a press drops the selection the driver made", () => {
    const h = setup({ touch: true });
    pointer("pointerdown", 6);
    pointer("pointermove", 11);
    expect(window.getSelection()!.toString()).toBe("plain");
    h.driver.disable();
    expect(window.getSelection()!.isCollapsed).toBe(true);
    expect(h.onSelectionCancel).toHaveBeenCalledTimes(1);
    expect(h.driver.isSelecting()).toBe(false);
    pointer("pointerup", 11);
    expect(h.onSelectionEnd).not.toHaveBeenCalled();
  });

  test("disabling with no press under way leaves a selection that is not the driver's", () => {
    const h = setup({ touch: true });
    nativeSelect(h.node, 0, 5);
    h.driver.disable();
    expect(window.getSelection()!.toString()).toBe("Hello");
    expect(h.onSelectionCancel).not.toHaveBeenCalled();
  });

  test("a text layer in a shadow root takes a finger drag (the press is found by its composed path)", () => {
    document.body.innerHTML = `<canvas></canvas><div id="host"></div>`;
    const canvas = document.querySelector("canvas")!;
    const hostEl = document.getElementById("host")!;
    const shadow = hostEl.attachShadow({ mode: "open" });
    const container = document.createElement("div");
    container.textContent = TEXT;
    container.getBoundingClientRect = () => rect(0, 0, 600, 400);
    shadow.append(container);
    const node = container.firstChild!;
    const seen: unknown[] = [];
    (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = (
      x: number,
      _y: number,
      options?: unknown,
    ) => {
      seen.push(options);
      return { offsetNode: node, offset: Math.round((x - LEFT) / CHAR_W) };
    };
    const onSelectionStart = vi.fn();
    const driver = new SelectionDriver(canvas, container, { onSelectionStart, onSelectionEnd: vi.fn() }, {
      touch: true,
    });
    driver.enable();

    // seen from `document` the target is the host: the composed path has the container
    const down = new MouseEvent("pointerdown", { bubbles: true, composed: true, cancelable: true, clientX: x(6), clientY: 20 });
    Object.defineProperties(down, {
      pointerId: { value: 1 },
      pointerType: { value: "touch" },
      isPrimary: { value: true },
    });
    container.dispatchEvent(down);
    expect(onSelectionStart).toHaveBeenCalledTimes(1);
    // the shadow root is handed to the caret lookup
    expect(seen[0]).toEqual({ shadowRoots: [shadow] });
    driver.destroy();
  });
});
