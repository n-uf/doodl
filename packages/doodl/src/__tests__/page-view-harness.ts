/**
 * jsdom rig for page view tests (engine stage 4): an `AnnotationDocument` with
 * one or more `PageView`s on stubbed canvases, driven by real DOM events through
 * the real input drivers. jsdom has no canvas, so the 2D context is a no-op proxy
 * and the render loop is stubbed out; a canvas's client rect is its own box at the
 * origin, so client coordinates are canvas CSS pixels.
 */

import { afterEach, beforeEach, vi } from "vitest";
import {
  createAnnotationDocument,
  type AnnotationDocument,
} from "../document/annotation-document";
import type { AnnotationDocumentOptions } from "../document/types";
import { createPageView, type PageView, type PageViewOptions } from "../page-view";
import { registerBuiltinShapes } from "../shapes/register-builtins";
import type { DrawShape } from "../types";
import { createCanvas, down, move, up } from "./facade-parity/harness";

export { createCanvas, down, move, up };

const views: PageView[] = [];

/** Register the per-test setup and teardown (call once at the top of a test file). */
export function useViewRig(): void {
  beforeEach(() => {
    registerBuiltinShapes();
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
  });
  afterEach(() => {
    for (const v of views.splice(0)) v.destroy();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Object.defineProperty(window, "devicePixelRatio", { value: 1, configurable: true });
  });
}

export function setDevicePixelRatio(ratio: number): void {
  Object.defineProperty(window, "devicePixelRatio", { value: ratio, configurable: true });
}

/** A view on a document, tracked for teardown. */
export function addView(
  doc: AnnotationDocument,
  pageId: string,
  options: PageViewOptions = {},
  size: { width: number; height: number } = { width: 200, height: 100 },
  parent: HTMLElement = document.body
): { view: PageView; canvas: HTMLCanvasElement } {
  const canvas = createCanvas(size.width, size.height, parent);
  const view = createPageView(doc, pageId, canvas, options);
  views.push(view);
  return { view, canvas };
}

export interface ViewRig {
  doc: AnnotationDocument;
  view: PageView;
  canvas: HTMLCanvasElement;
}

/** One document with one page `"p"` of 200 x 100 and a view on it. */
export function mountView(
  options: {
    doc?: AnnotationDocumentOptions;
    view?: PageViewOptions;
    size?: { width: number; height: number };
  } = {}
): ViewRig {
  const doc = createAnnotationDocument(options.doc);
  const { view, canvas } = addView(doc, "p", options.view, options.size);
  return { doc, view, canvas };
}

/** A fill makes the interior hittable (a stroke-only rect is hit on its outline). */
export const FILL_STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };

export function rect(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Record<string, unknown> = {}
): DrawShape {
  return { id, type: "rect", x, y, width: w, height: h, style: FILL_STYLE, ...extra } as DrawShape;
}

/** Press at `from`, move in `steps` steps to `to`, release there (mouse events). */
export function drag(
  canvas: HTMLCanvasElement,
  from: [number, number],
  to: [number, number],
  steps = 4,
  init: MouseEventInit = {}
): void {
  down(canvas, from[0], from[1], init);
  for (let i = 1; i <= steps; i++) {
    move(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps, init);
  }
  up(to[0], to[1], init);
}

/** The pointer moves over the canvas with no button down (a hover: multi-click tools track it). */
export function hover(canvas: HTMLCanvasElement, x: number, y: number, init: MouseEventInit = {}): void {
  canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true, cancelable: true, ...init }));
}

/** Press and release at one point (mouse events). */
export function click(canvas: HTMLCanvasElement, x: number, y: number, init: MouseEventInit = {}): void {
  down(canvas, x, y, init);
  up(x, y, init);
}

/** A pointer event of the touch or pen kind (jsdom has no PointerEvent: a MouseEvent with the fields). */
export function pointerEvent(
  type: string,
  x: number,
  y: number,
  p: { id?: number; kind?: "touch" | "pen" | "mouse"; primary?: boolean } = {}
): MouseEvent {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
  Object.defineProperties(e, {
    pointerId: { value: p.id ?? 1 },
    pointerType: { value: p.kind ?? "touch" },
    isPrimary: { value: p.primary ?? true },
  });
  return e;
}

/** Finger (or pen) down at a, two moves towards b, up at b. */
export function touchDrag(
  canvas: HTMLCanvasElement,
  a: [number, number],
  b: [number, number],
  kind: "touch" | "pen" = "touch"
): void {
  const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  canvas.dispatchEvent(pointerEvent("pointerdown", a[0], a[1], { kind }));
  window.dispatchEvent(pointerEvent("pointermove", mid[0], mid[1], { kind }));
  window.dispatchEvent(pointerEvent("pointermove", b[0], b[1], { kind }));
  window.dispatchEvent(pointerEvent("pointerup", b[0], b[1], { kind }));
}
