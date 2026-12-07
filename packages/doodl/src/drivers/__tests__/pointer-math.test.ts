// @vitest-environment jsdom
/**
 * The shared pointer maths: modifier keys of an event, client point to canvas
 * point.
 */

import { afterEach, describe, expect, test } from "vitest";
import { createView } from "../../view";
import { clientToCanvas, modifiersOf } from "../pointer-math";

const keys = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

describe("modifiersOf", () => {
  test("no key held", () => {
    expect(modifiersOf(keys)).toEqual({ shift: false, ctrl: false, alt: false });
  });

  test("Shift and Alt each set their own flag", () => {
    expect(modifiersOf({ ...keys, shiftKey: true })).toEqual({
      shift: true,
      ctrl: false,
      alt: false,
    });
    expect(modifiersOf({ ...keys, altKey: true })).toEqual({
      shift: false,
      ctrl: false,
      alt: true,
    });
  });

  test("Ctrl and Meta are one modifier", () => {
    expect(modifiersOf({ ...keys, ctrlKey: true }).ctrl).toBe(true);
    expect(modifiersOf({ ...keys, metaKey: true }).ctrl).toBe(true);
    expect(modifiersOf({ ...keys, ctrlKey: true, metaKey: true }).ctrl).toBe(
      true
    );
  });

  test("reads real mouse, pointer and keyboard events", () => {
    const init = { shiftKey: true, metaKey: true };
    const want = { shift: true, ctrl: true, alt: false };
    expect(modifiersOf(new MouseEvent("mousedown", init))).toEqual(want);
    expect(modifiersOf(new KeyboardEvent("keydown", init))).toEqual(want);
    expect(modifiersOf(new MouseEvent("pointerdown", init))).toEqual(want);
  });

  test("a new object each time", () => {
    expect(modifiersOf(keys)).not.toBe(modifiersOf(keys));
  });
});

/** A canvas whose box starts at (left, top) */
function canvasAt(left: number, top: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () =>
    ({ left, top, right: left + 100, bottom: top + 100 }) as DOMRect;
  return canvas;
}

afterEach(() =>
  Object.defineProperty(window, "devicePixelRatio", {
    value: 1,
    configurable: true,
  })
);

describe("clientToCanvas", () => {
  test("is the offset from the canvas's box", () => {
    const view = createView();
    expect(clientToCanvas(canvasAt(40, 30), view, 50, 100)).toEqual({
      x: 10,
      y: 70,
    });
  });

  test("divides by the view's scale, read at each call", () => {
    const view = createView({ scale: 2 });
    const canvas = canvasAt(10, 10);
    expect(clientToCanvas(canvas, view, 30, 50)).toEqual({ x: 10, y: 20 });
    view.scale = 4;
    expect(clientToCanvas(canvas, view, 30, 50)).toEqual({ x: 5, y: 10 });
  });

  test("without a size the point is not clamped", () => {
    expect(clientToCanvas(canvasAt(0, 0), createView(), -20, 900)).toEqual({
      x: -20,
      y: 900,
    });
  });

  test("with a size the point is clamped to the canvas in shape units", () => {
    const view = createView({ scale: 2 });
    const size = { width: 200, height: 100 };
    const canvas = canvasAt(0, 0);
    expect(clientToCanvas(canvas, view, -5, 9999, size)).toEqual({
      x: 0,
      y: 50,
    });
    expect(clientToCanvas(canvas, view, 9999, -5, size)).toEqual({
      x: 100,
      y: 0,
    });
    expect(clientToCanvas(canvas, view, 60, 40, size)).toEqual({
      x: 30,
      y: 20,
    });
  });

  test("the device pixel ratio does not enter: the box is in CSS pixels", () => {
    const canvas = canvasAt(10, 10);
    const view = createView({ scale: 2 });
    const at1 = clientToCanvas(canvas, view, 50, 50);
    Object.defineProperty(window, "devicePixelRatio", {
      value: 3,
      configurable: true,
    });
    canvas.width = 900; // a buffer three times the CSS size
    expect(clientToCanvas(canvas, view, 50, 50)).toEqual(at1);
    expect(at1).toEqual({ x: 20, y: 20 });
  });
});
