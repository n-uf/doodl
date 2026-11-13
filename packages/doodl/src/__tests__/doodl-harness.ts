/**
 * jsdom harness for standalone `Doodl` tests.
 *
 * jsdom has no 2D canvas, no layout and no PointerEvent. The harness stubs a
 * no-op 2D context, stops the render loop (requestAnimationFrame never fires),
 * and dispatches each pointer step the way a browser does: a `pointer*` event
 * followed by its compatibility `mouse*` event, both bubbling from the target.
 * A canvas's client rect is (0, 0), so client coordinates equal canvas CSS pixels.
 */

import { vi } from "vitest";
import { createDoodl, type Doodl, type DoodlOptions } from "../doodl";
import { registerBuiltinShapes } from "../shapes/register-builtins";

registerBuiltinShapes();

let installed = false;

/** Stub the 2D context and the animation frame loop (idempotent). */
export function installCanvasStubs(): void {
  if (installed) return;
  installed = true;
  const values = new Map<PropertyKey, unknown>();
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop) => (values.has(prop) ? values.get(prop) : () => undefined),
      set: (_t, prop, value) => {
        values.set(prop, value);
        return true;
      },
    }
  );
  (HTMLCanvasElement.prototype as { getContext: unknown }).getContext = function () {
    return ctx;
  };
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
}

export function setDevicePixelRatio(ratio: number): void {
  Object.defineProperty(window, "devicePixelRatio", {
    value: ratio,
    configurable: true,
  });
}

export interface Mods {
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
}

/** One pointer step: `pointer<kind>` then the compatibility `mouse<kind>`. */
export function pointer(
  target: EventTarget,
  kind: "down" | "move" | "up",
  x: number,
  y: number,
  mods: Mods = {}
): void {
  const init: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: kind === "up" ? 0 : 1,
    shiftKey: mods.shift ?? false,
    ctrlKey: mods.ctrl ?? false,
    altKey: mods.alt ?? false,
  };
  const pe = new MouseEvent(`pointer${kind}`, init);
  Object.defineProperties(pe, {
    pointerId: { value: 1 },
    isPrimary: { value: true },
    pointerType: { value: "mouse" },
  });
  target.dispatchEvent(pe);
  target.dispatchEvent(new MouseEvent(`mouse${kind}`, init));
}

/** Press at `from`, move in `steps` steps to `to`, release there. */
export function drag(
  target: EventTarget,
  from: [number, number],
  to: [number, number],
  mods: Mods = {},
  steps = 4
): void {
  pointer(target, "down", from[0], from[1], mods);
  for (let i = 1; i <= steps; i++) {
    const x = from[0] + ((to[0] - from[0]) * i) / steps;
    const y = from[1] + ((to[1] - from[1]) * i) / steps;
    pointer(target, "move", x, y, mods);
  }
  pointer(target, "up", to[0], to[1], mods);
}

/** Press and release at one point. */
export function click(target: EventTarget, x: number, y: number, mods: Mods = {}): void {
  pointer(target, "down", x, y, mods);
  pointer(target, "up", x, y, mods);
}

export function key(
  target: EventTarget,
  keyName: string,
  init: { ctrl?: boolean; shift?: boolean; meta?: boolean } = {}
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: keyName,
    bubbles: true,
    cancelable: true,
    ctrlKey: init.ctrl ?? false,
    shiftKey: init.shift ?? false,
    metaKey: init.meta ?? false,
  });
  target.dispatchEvent(event);
  return event;
}

export interface Mounted {
  doodl: Doodl;
  canvas: HTMLCanvasElement;
  destroy: () => void;
}

/** A canvas of `width` x `height` CSS pixels in the document, with a Doodl on it. */
export function mountDoodl(
  options: DoodlOptions = {},
  width = 200,
  height = 100
): Mounted {
  installCanvasStubs();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  document.body.appendChild(canvas);
  const doodl = createDoodl(canvas, options);
  return {
    doodl,
    canvas,
    destroy: () => {
      doodl.destroy();
      canvas.remove();
    },
  };
}
