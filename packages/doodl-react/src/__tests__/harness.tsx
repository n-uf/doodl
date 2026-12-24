/** What these tests share: a canvas for jsdom, a root to render in, and a pointer. */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A 2D context that takes every call. A letter is half as wide as the font is high. */
function createContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const fields: Record<string, unknown> = { canvas };
  return new Proxy(fields, {
    get(target, name: string) {
      if (name in target) return target[name];
      if (name === "measureText") return (text: string) => ({ width: (text.length * Number(/([\d.]+)px/.exec(String(target.font))?.[1] ?? 20)) / 2 });
      if (name === "write") return undefined;
      return () => undefined;
    },
    set(target, name: string, value) {
      target[name] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** Sets up and takes down a page for each test of a file. */
export function setUpPage(): { readonly host: () => HTMLElement; readonly render: (ui: React.ReactNode) => void; readonly unmount: () => void } {
  let host: HTMLElement;
  let root: Root | null;
  beforeEach(() => {
    const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      let context = contexts.get(this);
      if (!context) contexts.set(this, (context = createContext(this)));
      return context as never;
    });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  const unmount = (): void => {
    if (root) act(() => root!.unmount());
    root = null;
  };
  afterEach(() => {
    unmount();
    host.remove();
    vi.restoreAllMocks();
  });
  return { host: () => host, render: (ui) => act(() => root!.render(ui)), unmount };
}

type PointerInit = PointerEventInit & { readonly at?: number };

/** A pointer event of a mouse, unless told otherwise, at a point of the canvas (which is at the window's corner in jsdom). */
export function send(target: Element, type: string, x: number, y: number, { at, ...init }: PointerInit = {}): void {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    button: 0,
    buttons: type === "pointerup" ? 0 : 1,
    clientX: x,
    clientY: y,
    ...init,
  });
  if (at !== undefined) Object.defineProperty(event, "timeStamp", { value: at });
  act(() => void target.dispatchEvent(event));
}

let time = 1e6;

export function drag(target: Element, from: readonly [number, number], to: readonly [number, number]): void {
  send(target, "pointerdown", ...from, { at: (time += 1e4) });
  send(target, "pointermove", (from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  send(target, "pointermove", ...to);
  send(target, "pointerup", ...to);
}

/** `count` clicks, quickly one after the other. */
export function click(target: Element, x: number, y: number, count = 1): void {
  time += 1e4;
  for (let i = 0; i < count; i++) {
    send(target, "pointerdown", x, y, { at: time + i * 100 });
    send(target, "pointerup", x, y);
  }
}

export function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key, bubbles: true, cancelable: true, composed: true, ...init });
  act(() => void target.dispatchEvent(event));
  return event;
}

export const canvasIn = (root: ParentNode, i = 0): HTMLCanvasElement => root.querySelectorAll("canvas")[i]!;
/** The inline editor, while it is open. */
export const editorIn = (root: ParentNode): HTMLElement | null => root.querySelector<HTMLElement>("[contenteditable]");

/** Types a text into the editor in place of what is there. */
export function type(editor: HTMLElement, text: string): void {
  act(() => {
    editor.textContent = text;
    editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
}
