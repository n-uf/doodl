/**
 * Shared rig of the facade parity suite (`createDoodl` through its public API).
 *
 * Everything here drives a real `Doodl` with real DOM events: jsdom has no
 * canvas, so the 2D context is a no-op proxy and the render loop is stubbed
 * out. A test file calls `useRig()` once at the top, then `make()`.
 *
 * Stage 0 of the engine ruling (n-uf/doodl#95). These tests pin what develop
 * does today, through the public API only, so that stage 6 (the engine swap)
 * can run the same suite against the new facade. Nothing here reaches into a
 * private member of `Doodl`.
 */

import { afterEach, beforeEach, test, vi } from "vitest";
import { createDoodl, type Doodl, type DoodlOptions } from "../../doodl";
import { createDoodlNext } from "../../doodl-next";
import { registerBuiltinShapes } from "../../shapes/register-builtins";

/**
 * The engine under test: the old `Doodl` class, or with `DOODL_FACADE=next` the facade on the
 * document (stage 6a; the `doodl-next` vitest project sets it). Stage 6b swaps `createDoodl` onto
 * the facade and this switch goes.
 */
export const NEXT = process.env.DOODL_FACADE === "next";

/**
 * A ruled test that flips at stage 6: a plain test on the facade, still `test.fails` on the old
 * class (which keeps the old rule until 6b deletes it).
 */
export const flipsAt6 = NEXT ? test : test.fails;

/** A TODAY test that retires at stage 6: it runs on the old class only. */
export const legacyOnly = NEXT ? test.skip : test;

/**
 * An expectation that the swap changes in passing (an old event order inside a test about something
 * else): `today` on the old class, `ruled` on the facade. 6b keeps `ruled` and drops the call.
 */
export function byEngine<T>(today: T, ruled: T): T {
  return NEXT ? ruled : today;
}

export const W = 400;
export const H = 300;

export function fakeContext(): CanvasRenderingContext2D {
  const fns = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "getTransform") return () => ({ a: 1, d: 1 });
        // 8 px a character, so a text shape has an extent to hit
        if (prop === "measureText") return (text: string) => ({ width: String(text).length * 8 });
        if (!fns.has(prop)) fns.set(prop, () => undefined);
        return fns.get(prop);
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
}

export function createCanvas(
  width = W,
  height = H,
  parent: HTMLElement = document.body,
  context?: CanvasRenderingContext2D
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext = (() => context ?? fakeContext()) as unknown as typeof canvas.getContext;
  // Pointer coordinates are relative to the canvas origin.
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  parent.appendChild(canvas);
  return canvas;
}

const instances: Doodl[] = [];

const rangeProto = Range.prototype as { getBoundingClientRect?: unknown };
let savedRangeRect: unknown;
let rangeStubbed = false;

/** Register the per-test setup and teardown (call once, at the top of a test file). */
export function useRig(): void {
  beforeEach(() => {
    registerBuiltinShapes();
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
  });
  afterEach(() => {
    for (const d of instances.splice(0)) d.destroy();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (rangeStubbed) {
      rangeProto.getBoundingClientRect = savedRangeRect;
      rangeStubbed = false;
    }
  });
}

/** Character width and line height of `mountTextLayer` */
export const CHAR_W = 10;
export const LINE_H = 20;

/**
 * A text layer of monospace lines (CHAR_W px a character, LINE_H px a line, the
 * first line at the top left) over a canvas at the origin. jsdom has no layout,
 * so character boxes come through a stubbed `Range.getBoundingClientRect`
 * (restored after each test by `useRig`).
 */
export function mountTextLayer(...lines: string[]): HTMLElement {
  const tops = new WeakMap<Text, number>();
  if (!rangeStubbed) {
    savedRangeRect = rangeProto.getBoundingClientRect;
    rangeStubbed = true;
  }
  (Range.prototype as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = function (
    this: Range
  ): DOMRect {
    const node = this.startContainer as Text;
    const same = this.startContainer === this.endContainer;
    const start = same ? this.startOffset : 0;
    const end = same ? this.endOffset : (node.textContent ?? "").length;
    return new DOMRect(start * CHAR_W, tops.get(node) ?? 0, (end - start) * CHAR_W, LINE_H);
  };
  const layer = document.createElement("div");
  layer.getBoundingClientRect = () => new DOMRect(0, 0, W, H);
  lines.forEach((line, i) => {
    const span = document.createElement("span");
    const text = document.createTextNode(line);
    tops.set(text, i * LINE_H);
    span.appendChild(text);
    layer.appendChild(span);
  });
  document.body.appendChild(layer);
  return layer;
}

export interface Rig {
  doodl: Doodl;
  canvas: HTMLCanvasElement;
  log: EventLog;
}

/**
 * THE one place that creates the engine in this suite: every test file gets its instance from here (directly, or
 * through `make`). The suite runs against whatever this returns, so running it against another facade (stage 6a:
 * the legacy `Doodl` and the new one) is a change of this one line. The instance is destroyed after the test.
 */
export function makeDoodl(canvas: HTMLCanvasElement, options: DoodlOptions = {}): Doodl {
  const doodl = NEXT
    ? (createDoodlNext(canvas, options) as unknown as Doodl)
    : createDoodl(canvas, options);
  instances.push(doodl);
  return doodl;
}

/**
 * A `Doodl` with an event log attached before anything happens. `context` replaces the canvas's no-op 2D
 * context (a test that reads what was drawn gives a recording one).
 */
export function make(
  options: DoodlOptions = {},
  size: { width: number; height: number } = { width: W, height: H },
  parent: HTMLElement = document.body,
  context?: CanvasRenderingContext2D
): Rig {
  const canvas = createCanvas(size.width, size.height, parent, context);
  const doodl = makeDoodl(canvas, options);
  return { doodl, canvas, log: recordEvents(doodl) };
}

// ---------------------------------------------------------------------------
// Events

export type LoggedEvent =
  | { name: "shapesChange"; ids: string[] }
  | { name: "stateChange"; ids: string[] }
  | { name: "selectionChange"; ids: string[] }
  | { name: "toolChange"; tool: string }
  | { name: "styleChange" }
  | { name: "textStyleChange" }
  | { name: "historyChange"; canUndo: boolean; canRedo: boolean };

export interface EventLog {
  events: LoggedEvent[];
  /** Names in order, optionally only some of them */
  names(only?: LoggedEvent["name"][]): string[];
  count(name: LoggedEvent["name"]): number;
  clear(): void;
}

export function recordEvents(doodl: Doodl): EventLog {
  const events: LoggedEvent[] = [];
  doodl.on("shapesChange", (shapes) => events.push({ name: "shapesChange", ids: shapes.map((s) => s.id) }));
  doodl.on("stateChange", (state) => events.push({ name: "stateChange", ids: state.shapes.map((s) => s.id) }));
  doodl.on("selectionChange", (ids) => events.push({ name: "selectionChange", ids: [...ids] }));
  doodl.on("toolChange", (tool) => events.push({ name: "toolChange", tool }));
  doodl.on("styleChange", () => events.push({ name: "styleChange" }));
  doodl.on("textStyleChange", () => events.push({ name: "textStyleChange" }));
  doodl.on("historyChange", (h) => events.push({ name: "historyChange", ...h }));
  return {
    events,
    names: (only) => events.filter((e) => !only || only.includes(e.name)).map((e) => e.name),
    count: (name) => events.filter((e) => e.name === name).length,
    clear: () => {
      events.length = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Input

export const down = (canvas: HTMLCanvasElement, x: number, y: number, init: MouseEventInit = {}): void => {
  canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: x, clientY: y, bubbles: true, cancelable: true, ...init }));
};
export const move = (x: number, y: number, init: MouseEventInit = {}): void => {
  window.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, ...init }));
};
export const up = (x: number, y: number, init: MouseEventInit = {}): void => {
  window.dispatchEvent(new MouseEvent("mouseup", { clientX: x, clientY: y, ...init }));
};
/** A mouse move over the canvas with no button down (a hover) */
export const hover = (canvas: HTMLCanvasElement, x: number, y: number): void => {
  canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
};
export const dblclick = (canvas: HTMLCanvasElement, x: number, y: number): void => {
  canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: x, clientY: y, bubbles: true, cancelable: true }));
};

/** Press at a, one move halfway, a move to b, release at b */
export function drag(
  canvas: HTMLCanvasElement,
  a: [number, number],
  b: [number, number],
  init: MouseEventInit = {}
): void {
  down(canvas, a[0], a[1], init);
  move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, init);
  move(b[0], b[1], init);
  up(b[0], b[1], init);
}

/** A press and release at one point */
export function click(canvas: HTMLCanvasElement, x: number, y: number): void {
  down(canvas, x, y);
  up(x, y);
}

/**
 * A click as a person makes it: the pointer arrives over the canvas (a hover),
 * then presses and releases. Multi-click tools (the polygon) track the cursor
 * from the hover, so a bare press and release is not the same input.
 */
export function tap(canvas: HTMLCanvasElement, x: number, y: number): void {
  hover(canvas, x, y);
  click(canvas, x, y);
}

/** Dispatch a keydown at `el`; true when the page's default was prevented. */
export function press(el: EventTarget, key: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event.defaultPrevented;
}

// ---------------------------------------------------------------------------
// Shapes

/** A shape of the instance by id, loosely typed for its geometry */
export function shape(doodl: Doodl, id: string): Record<string, unknown> & { id: string; type: string } {
  const found = doodl.getAllShapes().find((s) => s.id === id);
  if (!found) throw new Error(`no shape ${id}`);
  return found as unknown as Record<string, unknown> & { id: string; type: string };
}

/** The last shape on the canvas */
export function lastShape(doodl: Doodl): Record<string, unknown> & { id: string; type: string } {
  const all = doodl.getAllShapes();
  const last = all[all.length - 1];
  if (!last) throw new Error("no shapes");
  return last as unknown as Record<string, unknown> & { id: string; type: string };
}

/** Two rects "a" (50,50 100x80) and "b" (200,50 60x60) added through `addShape`, then the history cleared. */
export function addTwoRects(doodl: Doodl): void {
  const style = doodl.getStyle();
  doodl.addShape({ id: "a", type: "rect", x: 50, y: 50, width: 100, height: 80, style } as never);
  doodl.addShape({ id: "b", type: "rect", x: 200, y: 50, width: 60, height: 60, style } as never);
  doodl.clearHistory();
}
