// @vitest-environment jsdom
/**
 * PointerDriver: the point it reports (offset from the canvas's box divided by
 * the scale, with the pointer's pressure and type) and the modifiers it reads.
 * jsdom has no PointerEvent: a MouseEvent of the pointer type carries the
 * pointer fields.
 */

import { afterEach, describe, expect, test } from "vitest";
import type { DrawModifiers } from "../../types";
import { PointerDriver, type PointerPoint } from "../pointer-driver";

function createCanvas(left: number, top: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () =>
    ({ left, top, right: left + 400, bottom: top + 300 }) as DOMRect;
  // jsdom has no pointer capture
  canvas.setPointerCapture = () => {};
  canvas.releasePointerCapture = () => {};
  document.body.appendChild(canvas);
  return canvas;
}

function pointer(
  type: string,
  x: number,
  y: number,
  init: MouseEventInit & { pressure?: number; kind?: string } = {}
): MouseEvent {
  const { pressure = 0.5, kind = "pen", ...mouse } = init;
  const e = new MouseEvent(type, {
    clientX: x,
    clientY: y,
    bubbles: true,
    cancelable: true,
    ...mouse,
  });
  Object.defineProperties(e, {
    pointerId: { value: 1 },
    pointerType: { value: kind },
    pressure: { value: pressure },
  });
  return e;
}

interface Seen {
  point: PointerPoint;
  modifiers: DrawModifiers;
}

let driver: PointerDriver | undefined;
const seen: Record<string, Seen> = {};

function setup(left = 0, top = 0, scale?: number): HTMLCanvasElement {
  const canvas = createCanvas(left, top);
  const at =
    (name: string) => (point: PointerPoint, modifiers: DrawModifiers) => {
      seen[name] = { point, modifiers };
    };
  driver = new PointerDriver(
    canvas,
    {
      onStart: at("start"),
      onMove: at("move"),
      onEnd: at("end"),
      onDblClick: at("dbl"),
      onHover: at("hover"),
    },
    { scale }
  );
  return canvas;
}

afterEach(() => {
  driver?.destroy();
  driver = undefined;
  for (const k of Object.keys(seen)) delete seen[k];
  document.body.innerHTML = "";
});

describe("PointerDriver points", () => {
  test("a point is the offset from the canvas's box, with the pointer's pressure and type", () => {
    const canvas = setup(40, 30);
    canvas.dispatchEvent(pointer("pointerdown", 50, 100, { pressure: 0.7 }));
    expect(seen.start!.point).toEqual({
      x: 10,
      y: 70,
      pressure: 0.7,
      pointerType: "pen",
    });
  });

  test("a pressure of 0 (a mouse) reads as 1", () => {
    const canvas = setup();
    canvas.dispatchEvent(
      pointer("pointerdown", 5, 5, { pressure: 0, kind: "mouse" })
    );
    expect(seen.start!.point.pressure).toBe(1);
    expect(seen.start!.point.pointerType).toBe("mouse");
  });

  test("the scale divides the point, and setScale changes it for the next one", () => {
    const canvas = setup(10, 10, 2);
    canvas.dispatchEvent(pointer("pointerdown", 30, 50));
    expect(seen.start!.point).toMatchObject({ x: 10, y: 20 });
    driver!.setScale(4);
    window.dispatchEvent(pointer("pointermove", 30, 50));
    expect(seen.move!.point).toMatchObject({ x: 5, y: 10 });
  });

  test("a point is not clamped to the canvas", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 10, 10));
    window.dispatchEvent(pointer("pointerup", -50, 9000));
    expect(seen.end!.point).toMatchObject({ x: -50, y: 9000 });
  });

  test("a double click is a mouse point with pressure 1", () => {
    const canvas = setup(10, 20);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 30, clientY: 60 }));
    expect(seen.dbl!.point).toEqual({
      x: 20,
      y: 40,
      pressure: 1,
      pointerType: "mouse",
    });
  });

  test("hover reports a point while no pointer is down", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointermove", 12, 34));
    expect(seen.hover!.point).toMatchObject({ x: 12, y: 34 });
  });
});

describe("PointerDriver modifiers", () => {
  test("Shift and Alt are read from the event", () => {
    const canvas = setup();
    canvas.dispatchEvent(
      pointer("pointerdown", 1, 1, { shiftKey: true, altKey: true })
    );
    expect(seen.start!.modifiers).toEqual({
      shift: true,
      ctrl: false,
      alt: true,
    });
  });

  test("Ctrl and Meta are one modifier", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 1, 1, { metaKey: true }));
    expect(seen.start!.modifiers.ctrl).toBe(true);
    window.dispatchEvent(pointer("pointerup", 1, 1, { ctrlKey: true }));
    expect(seen.end!.modifiers.ctrl).toBe(true);
  });

  test("getModifiers follows the latest event and returns a copy", () => {
    const canvas = setup();
    canvas.dispatchEvent(pointer("pointerdown", 1, 1, { shiftKey: true }));
    const mods = driver!.getModifiers();
    expect(mods).toEqual({ shift: true, ctrl: false, alt: false });
    mods.shift = false;
    expect(driver!.getModifiers().shift).toBe(true);
    window.dispatchEvent(pointer("pointermove", 2, 2));
    expect(driver!.getModifiers().shift).toBe(false);
  });
});
