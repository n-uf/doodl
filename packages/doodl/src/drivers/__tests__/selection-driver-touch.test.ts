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

afterEach(() => {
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
  if (enable) driver.enable();
  return { canvas, container, node, driver, onSelectionStart, onSelectionEnd, onSelectionCancel };
}

/** The x that puts the caret at character `i` */
const x = (i: number): number => LEFT + i * CHAR_W;

interface Ptr {
  pointerId?: number;
  pointerType?: "touch" | "pen" | "mouse";
  isPrimary?: boolean;
  button?: number;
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
    clientY: 20,
  });
  Object.defineProperties(event, {
    pointerId: { value: init.pointerId ?? 1 },
    pointerType: { value: init.pointerType ?? "touch" },
    isPrimary: { value: init.isPrimary ?? true },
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
