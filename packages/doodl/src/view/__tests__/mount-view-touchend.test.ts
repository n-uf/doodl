// @vitest-environment jsdom
/** Touch-end hardening when a finger release opens text editing. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolDef } from "../../contracts";
import { textTool } from "../../shapes/tools/text-tool";
import { selectTool } from "../select-tool";
import { installBrowser, mount, plate, plateTool, send } from "./harness";

beforeEach(() => installBrowser());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const touch = { pointerType: "touch", pointerId: 5 } as const;

function touchEnd(canvas: HTMLCanvasElement, cancelable = true): Event {
  const event = new Event("touchend", { bubbles: true, cancelable });
  canvas.dispatchEvent(event);
  return event;
}

describe("touchend after opening text editing", () => {
  it("prevents a cancelable touchend once when a touch tap opens onEditText", () => {
    const onEditText = vi.fn();
    const { doc, canvas } = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    doc.setTool("text");

    send(canvas, "pointerdown", 120, 140, touch);
    send(canvas, "pointerup", 120, 140, touch);
    expect(onEditText).toHaveBeenCalledExactlyOnceWith({ point: { x: 120, y: 140 } });

    expect(touchEnd(canvas).defaultPrevented).toBe(true);
    // Consumed immediately: a stray second touchend is untouched.
    expect(touchEnd(canvas).defaultPrevented).toBe(false);
  });

  it("still prevents touchend when lostpointercapture fires right after pointerup", () => {
    const onEditText = vi.fn();
    const { doc, canvas } = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    doc.setTool("text");

    send(canvas, "pointerdown", 120, 140, touch);
    send(canvas, "pointerup", 120, 140, touch);
    send(canvas, "lostpointercapture", 120, 140, touch);

    expect(touchEnd(canvas).defaultPrevented).toBe(true);
  });

  it("handles the deferred tap path when a tool does not own touch on pointerdown", () => {
    const onEditText = vi.fn();
    const deferredTextTool: ToolDef = {
      ...textTool,
      id: "deferred-text",
      ownsTouch: () => false,
    };
    const { doc, canvas } = mount([], { doc: { tools: [selectTool(), deferredTextTool] }, onEditText });
    doc.setTool("deferred-text");

    // Dragged past TAP_SLOP: scrolls the page, does not open the editor or prevent touchend.
    send(canvas, "pointerdown", 100, 100, touch);
    send(canvas, "pointerup", 100, 140, touch);
    expect(onEditText).not.toHaveBeenCalled();
    expect(touchEnd(canvas).defaultPrevented).toBe(false);

    // Tap within TAP_SLOP: opens the editor at pointerup and prevents touchend.
    send(canvas, "pointerdown", 100, 100, touch);
    send(canvas, "pointerup", 102, 101, touch);
    expect(onEditText).toHaveBeenCalledExactlyOnceWith({ point: { x: 100, y: 100 } });
    expect(touchEnd(canvas).defaultPrevented).toBe(true);
  });

  it("prevents touchend on a select double-tap that opens existing text, but not on the first tap", () => {
    const onEditText = vi.fn();
    const { canvas } = mount([plate("a", 100, 100, 50, 50)], { onEditText });

    send(canvas, "pointerdown", 125, 125, { ...touch, at: 1000 });
    send(canvas, "pointerup", 125, 125, { ...touch, at: 1020 });
    expect(onEditText).not.toHaveBeenCalled();
    expect(touchEnd(canvas).defaultPrevented).toBe(false);

    send(canvas, "pointerdown", 125, 125, { ...touch, at: 1150 });
    send(canvas, "pointerup", 125, 125, { ...touch, at: 1170 });
    expect(onEditText).toHaveBeenCalledExactlyOnceWith({ shapeId: "a" });
    expect(touchEnd(canvas).defaultPrevented).toBe(true);
  });

  it("ignores a non-cancelable touchend without throwing and resets the flag cleanly", () => {
    const onEditText = vi.fn();
    const { doc, canvas } = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    doc.setTool("text");

    send(canvas, "pointerdown", 50, 60, touch);
    send(canvas, "pointerup", 50, 60, touch);
    expect(onEditText).toHaveBeenCalledOnce();

    const nonCancelable = touchEnd(canvas, false);
    expect(nonCancelable.defaultPrevented).toBe(false);
    // Flag was already reset by the non-cancelable touchend.
    expect(touchEnd(canvas, true).defaultPrevented).toBe(false);
  });

  it("does not prevent touchend without onEditText, on non-text tools, in readOnly, or after a mouse press", () => {
    // 1. textTool without options.onEditText
    const noCallback = mount([], { doc: { tools: [selectTool(), plateTool, textTool] } });
    noCallback.doc.setTool("text");
    send(noCallback.canvas, "pointerdown", 40, 40, touch);
    send(noCallback.canvas, "pointerup", 40, 40, touch);
    expect(touchEnd(noCallback.canvas).defaultPrevented).toBe(false);

    // 2. Non-text tool (plate/rect) with onEditText
    const onEditText = vi.fn();
    const withTools = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    withTools.doc.setTool("plate");
    send(withTools.canvas, "pointerdown", 10, 10, touch);
    send(withTools.canvas, "pointermove", 60, 60, touch);
    send(withTools.canvas, "pointerup", 60, 60, touch);
    expect(onEditText).not.toHaveBeenCalled();
    expect(touchEnd(withTools.canvas).defaultPrevented).toBe(false);

    // 3. Read-only view on textTool
    withTools.doc.setTool("text");
    withTools.view.setOptions({ readOnly: true });
    send(withTools.canvas, "pointerdown", 40, 40, touch);
    send(withTools.canvas, "pointerup", 40, 40, touch);
    expect(onEditText).not.toHaveBeenCalled();
    expect(touchEnd(withTools.canvas).defaultPrevented).toBe(false);

    // 4. Mouse press opening onEditText does not arm touchend prevention
    withTools.view.setOptions({ readOnly: false });
    send(withTools.canvas, "pointerdown", 150, 150);
    send(withTools.canvas, "pointerup", 150, 150);
    expect(onEditText).toHaveBeenCalledExactlyOnceWith({ point: { x: 150, y: 150 } });
    expect(touchEnd(withTools.canvas).defaultPrevented).toBe(false);
  });

  it("clears a stale flag on the next pointerdown or pointercancel when touchend never fired", () => {
    const onEditText = vi.fn();
    const { doc, canvas } = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    doc.setTool("text");

    // Synthetic press without a following touchend leaves the flag armed.
    send(canvas, "pointerdown", 80, 80, touch);
    send(canvas, "pointerup", 80, 80, touch);
    expect(onEditText).toHaveBeenCalledTimes(1);

    // A new non-text touch press clears the stale flag on pointerdown.
    doc.setTool("plate");
    send(canvas, "pointerdown", 10, 10, touch);
    send(canvas, "pointerup", 50, 50, touch);
    expect(touchEnd(canvas).defaultPrevented).toBe(false);

    // Same if pointercancel arrives after a synthetic pointerup without touchend.
    doc.setTool("text");
    send(canvas, "pointerdown", 80, 80, touch);
    send(canvas, "pointerup", 80, 80, touch);
    expect(onEditText).toHaveBeenCalledTimes(2);
    send(canvas, "pointercancel", 80, 80, touch);
    expect(touchEnd(canvas).defaultPrevented).toBe(false);
  });

  it("removes the touchend listener on destroy()", () => {
    const onEditText = vi.fn();
    const { doc, view, canvas } = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    doc.setTool("text");

    send(canvas, "pointerdown", 90, 90, touch);
    send(canvas, "pointerup", 90, 90, touch);
    expect(onEditText).toHaveBeenCalledOnce();

    view.destroy();
    expect(touchEnd(canvas).defaultPrevented).toBe(false);
  });

  it("does not arm again when onEditText sends a new pointerdown before it returns", () => {
    let other: HTMLCanvasElement | null = null;
    const onEditText = vi.fn(() => {
      doc.setTool("plate");
      send(other!, "pointerdown", 10, 10, { ...touch, pointerId: 6 });
    });
    const { doc, canvas } = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    other = canvas;
    doc.setTool("text");

    send(canvas, "pointerdown", 120, 140, touch);
    send(canvas, "pointerup", 120, 140, touch);
    expect(onEditText).toHaveBeenCalledOnce();
    expect(touchEnd(canvas).defaultPrevented).toBe(false);
  });

  it("opens nothing and prevents nothing when two fingers overlap", () => {
    const onEditText = vi.fn();
    const { doc, canvas } = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    doc.setTool("text");
    const second = { pointerType: "touch", pointerId: 6, isPrimary: false } as const;

    // The first finger is lifted first, then the second, and the other way round.
    for (const [lifted, left] of [[touch, second], [second, touch]] as const) {
      send(canvas, "pointerdown", 120, 140, touch);
      send(canvas, "pointerdown", 300, 140, second);
      send(canvas, "pointerup", 120, 140, lifted);
      expect(touchEnd(canvas).defaultPrevented).toBe(false);
      send(canvas, "pointerup", 300, 140, left);
      expect(touchEnd(canvas).defaultPrevented).toBe(false);
    }
    expect(onEditText).not.toHaveBeenCalled();

    // The next finger on its own opens the editor again.
    send(canvas, "pointerdown", 120, 140, touch);
    send(canvas, "pointerup", 120, 140, touch);
    expect(onEditText).toHaveBeenCalledOnce();
    expect(touchEnd(canvas).defaultPrevented).toBe(true);
  });

  it("drops the edit when pointercancel takes a press that is down", () => {
    const onEditText = vi.fn();
    const { doc, canvas } = mount([], { doc: { tools: [selectTool(), plateTool, textTool] }, onEditText });
    doc.setTool("text");

    send(canvas, "pointerdown", 120, 140, touch);
    send(canvas, "pointercancel", 120, 140, touch);
    send(canvas, "pointerup", 120, 140, touch);

    expect(onEditText).not.toHaveBeenCalled();
    expect(touchEnd(canvas).defaultPrevented).toBe(false);
  });
});
