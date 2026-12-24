/**
 * `<ImageAnnotation>` in real Chromium: marks are stored in image pixels (the
 * image's natural size) and stay on the same image pixel when the image is
 * shown at another size (container resize, `zoom`, device pixel ratio).
 *
 * The test image is made here: 400x300 with a grid line every 50 px. A mark's
 * place is checked two ways: the layer's canvas has the same box as the image,
 * and the pixels of the canvas (a filled red rect) sit where the image pixel
 * says, at the canvas's own resolution.
 */

import { userEvent } from "vitest/browser";
import type { DoodlDocument, PageView, ShapeStyle } from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ImageAnnotation,
  type ImageAnnotationLayout,
  type ImageAnnotationProps,
  type ImageCoordinateSpace,
} from "../image-annotation";
import { readImageDocument, toImageDocument } from "../image-document";
import { toBoxes } from "../image-boxes";
import type { AnnotationShape as DrawShape } from "../annotation-document";

type Doc = DoodlDocument<DrawShape>;

/** What these tests ask the document and the view of the marks. The same object for the same document. */
interface Marks {
  getShapes(): readonly DrawShape[];
  getSelectedIds(): readonly string[];
  select(ids: string[]): void;
  getStyle(): ShapeStyle;
  setStyle(style: ShapeStyle): void;
  getScale(): number;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
}

const marksOf = new WeakMap<Doc, Marks>();
function toMarks(doc: Doc, viewRef: React.RefObject<PageView<DrawShape> | null>): Marks {
  let marks = marksOf.get(doc);
  if (!marks) {
    marks = {
      getShapes: () => doc.getPageSnapshot("main"),
      getSelectedIds: () => doc.getSelection().ids,
      select: (ids) => doc.select(ids),
      getStyle: () => doc.getSnapshot().style,
      setStyle: (style) => doc.setStyle({ ...doc.getSnapshot().style, ...style }),
      getScale: () => viewRef.current!.transform.scale,
      undo: () => doc.undo(),
      redo: () => doc.redo(),
      canUndo: () => doc.canUndo(),
      canRedo: () => doc.canRedo(),
    };
    marksOf.set(doc, marks);
  }
  return marks;
}

const NAT_W = 400;
const NAT_H = 300;

/** A PNG data URL of `w` x `h` px: white, with a dark grid line every 50 px. */
function gridImage(w = NAT_W, h = NAT_H): string {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#333333";
  for (let x = 0; x < w; x += 50) ctx.fillRect(x, 0, 1, h);
  for (let y = 0; y < h; y += 50) ctx.fillRect(0, y, w, 1);
  return canvas.toDataURL("image/png");
}

const SRC = gridImage();

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 40));
};

async function until<T>(read: () => T | null | undefined | false): Promise<T> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const realDpr = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
function setDpr(dpr: number): void {
  Object.defineProperty(window, "devicePixelRatio", {
    configurable: true,
    get: () => dpr,
  });
}

interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

const rectOf = (shape: DrawShape | undefined): RectLike =>
  shape as unknown as RectLike;

/**
 * The coordinate space the harness mounts with, and how many of its units are
 * one pixel of the 400x300 test image: the default "relative" space is 1000
 * units wide (2.5 per pixel).
 */
let SPACE: ImageCoordinateSpace = "relative";
let K = 1000 / NAT_W;

/** A filled red rect from IMAGE PIXELS, as stored in the current space. */
const redRect = (x: number, y: number, width: number, height: number): DrawShape =>
  ({
    id: "red",
    type: "rect",
    x: x * K,
    y: y * K,
    width: width * K,
    height: height * K,
    style: { fill: "#ff0000", fillOpacity: 1, stroke: "#ff0000", strokeWidth: 2 },
  }) as unknown as DrawShape;

/** A drawn rect is where the image pixels (x, y, width, height) say, in the current space (within half a pixel). */
function expectRect(
  shape: DrawShape | undefined,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const r = rectOf(shape);
  const tolerance = 0.6 * K;
  expect(Math.abs(r.x - x * K)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(r.y - y * K)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(r.width - width * K)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(r.height - height * K)).toBeLessThanOrEqual(tolerance);
}

// Vitest's userEvent forwards the options to Playwright (offsets inside the
// element); its public types leave them out. Pass fresh objects on each call.
type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2] & {
  sourcePosition: { x: number; y: number };
  targetPosition: { x: number; y: number };
};

interface Harness {
  host: HTMLDivElement;
  root: Root;
  /** Every `onShapesChange` call, in order. */
  log: (readonly DrawShape[])[];
  errors: number[];
  loads: Array<{ width: number; height: number }>;
  layouts: ImageAnnotationLayout[];
  controllerRef: { readonly current: Marks | null };
  rerender(next?: Partial<ImageAnnotationProps>): void;
  /** Resize the container the image fits. */
  setWidth(px: number): void;
}

let harness: Harness | null = null;

function Controlled(props: Partial<ImageAnnotationProps> & { log: (readonly DrawShape[])[] }) {
  const { log, shapes: initial, ...rest } = props;
  const [shapes, setShapes] = useState<readonly DrawShape[]>(initial ?? []);
  // A new `shapes` prop from the host replaces the state (the host loaded a file)
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    setShapes(initial ?? []);
  }
  return (
    <ImageAnnotation
      src={SRC}
      alt="A grid"
      {...rest}
      shapes={shapes}
      onShapesChange={(next) => {
        log.push(next);
        setShapes(next);
      }}
    />
  );
}

interface MountOptions {
  containerWidth?: number;
  /** The host's CSS instead of a plain width (a shrink-to-fit parent, ...). */
  hostCss?: string;
  /** No `shapes` prop: the layer keeps the shapes itself. */
  uncontrolled?: boolean;
}

function mount(
  initial: Partial<ImageAnnotationProps> & MountOptions = {},
): Harness {
  const host = document.createElement("div");
  if (initial.hostCss) host.style.cssText = initial.hostCss;
  else host.style.width = `${initial.containerWidth ?? 400}px`;
  document.body.appendChild(host);
  const root = createRoot(host);
  const log: (readonly DrawShape[])[] = [];
  const errors: number[] = [];
  const loads: Array<{ width: number; height: number }> = [];
  const layouts: ImageAnnotationLayout[] = [];
  const docRef = React.createRef<Doc>();
  const viewRef = React.createRef<PageView<DrawShape>>();
  const controllerRef = {
    get current(): Marks | null {
      return docRef.current && toMarks(docRef.current, viewRef);
    },
  };
  const uncontrolled = initial.uncontrolled === true;
  let props: Partial<ImageAnnotationProps> = { ...initial };
  delete (props as MountOptions).containerWidth;
  delete (props as MountOptions).hostCss;
  delete (props as MountOptions).uncontrolled;

  const render = (): void => {
    flushSync(() =>
      root.render(
        uncontrolled ? (
          <ImageAnnotation
            src={SRC}
            alt="A grid"
            docRef={docRef}
            viewRef={viewRef}
            coordinateSpace={SPACE}
            onError={() => errors.push(1)}
            onLoad={(size) => loads.push(size)}
            onLayout={(layout) => layouts.push(layout)}
            onShapesChange={(next) => log.push(next)}
            {...props}
          />
        ) : (
          <Controlled
            log={log}
            docRef={docRef}
            viewRef={viewRef}
            coordinateSpace={SPACE}
            onError={() => errors.push(1)}
            onLoad={(size) => loads.push(size)}
            onLayout={(layout) => layouts.push(layout)}
            {...props}
          />
        ),
      ),
    );
  };
  render();
  harness = {
    host,
    root,
    log,
    errors,
    loads,
    layouts,
    controllerRef,
    rerender: (next) => {
      props = { ...props, ...next };
      render();
    },
    setWidth: (px) => {
      host.style.width = `${px}px`;
    },
  };
  return harness;
}

const imgOf = (h: Harness): HTMLImageElement =>
  h.host.querySelector("img") as HTMLImageElement;
const canvasOf = (h: Harness): HTMLCanvasElement | null =>
  h.host.querySelector("canvas");

/** The layer is up and sits at the image's size: wait for both. */
async function ready(h: Harness): Promise<HTMLCanvasElement> {
  const canvas = await until(() => canvasOf(h));
  await until(() => {
    const img = imgOf(h).getBoundingClientRect();
    const box = canvas.getBoundingClientRect();
    return Math.abs(img.width - box.width) < 0.01 && img.width > 0;
  });
  await nextFrames();
  return canvasOf(h)!;
}

/** The canvas has exactly the image's box: no offset, no size difference. */
function expectSameBox(h: Harness): void {
  const img = imgOf(h).getBoundingClientRect();
  const box = canvasOf(h)!.getBoundingClientRect();
  expect(box.left).toBeCloseTo(img.left, 2);
  expect(box.top).toBeCloseTo(img.top, 2);
  expect(box.width).toBeCloseTo(img.width, 2);
  expect(box.height).toBeCloseTo(img.height, 2);
}

/** The RGBA of the canvas at an image pixel (at the canvas's own resolution). */
function pixelAt(
  canvas: HTMLCanvasElement,
  x: number,
  y: number,
  natW = NAT_W,
  natH = NAT_H,
): number[] {
  const px = Math.round((x * canvas.width) / natW);
  const py = Math.round((y * canvas.height) / natH);
  const data = canvas.getContext("2d")!.getImageData(px, py, 1, 1).data;
  return [data[0]!, data[1]!, data[2]!, data[3]!];
}

const isRed = (p: number[]): boolean => p[0]! > 200 && p[1]! < 60 && p[3]! > 200;
const isEmpty = (p: number[]): boolean => p[3] === 0;

/** The red rect at (100, 75, 100, 50) in image pixels is where it should be. */
function expectRedRectAligned(canvas: HTMLCanvasElement): void {
  expect(isRed(pixelAt(canvas, 150, 100))).toBe(true); // inside
  expect(isRed(pixelAt(canvas, 106, 81))).toBe(true); // just in, top left
  expect(isRed(pixelAt(canvas, 194, 119))).toBe(true); // just in, bottom right
  expect(isEmpty(pixelAt(canvas, 94, 100))).toBe(true); // just out, left
  expect(isEmpty(pixelAt(canvas, 206, 100))).toBe(true); // just out, right
  expect(isEmpty(pixelAt(canvas, 150, 69))).toBe(true); // just out, above
  expect(isEmpty(pixelAt(canvas, 150, 131))).toBe(true); // just out, below
}

async function drag(
  h: Harness,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const canvas = canvasOf(h)!;
  await userEvent.dragAndDrop(canvas, canvas, {
    sourcePosition: { x: from.x, y: from.y },
    targetPosition: { x: to.x, y: to.y },
  } as PositionedDrag);
  await nextFrames();
}

beforeEach(() => {
  setDpr(1);
  SPACE = "relative";
  K = 1000 / NAT_W;
});

afterEach(() => {
  if (harness) {
    harness.root.unmount();
    harness.host.remove();
    harness = null;
  }
  if (realDpr) Object.defineProperty(window, "devicePixelRatio", realDpr);
});

describe("ImageAnnotation: the image", () => {
  it("shows the image with its alt text and fits the container", async () => {
    const h = mount({ containerWidth: 320 });
    await ready(h);
    expect(imgOf(h).getAttribute("alt")).toBe("A grid");
    expect(imgOf(h).getBoundingClientRect().width).toBeCloseTo(320, 1);
    // aspect ratio kept
    expect(imgOf(h).getBoundingClientRect().height).toBeCloseTo(240, 1);
    expect(h.loads).toEqual([{ width: NAT_W, height: NAT_H }]);
    expectSameBox(h);
  });

  it("takes a CSS width, and the canvas still covers the image", async () => {
    const h = mount({ containerWidth: 600, width: 250 });
    await ready(h);
    expect(imgOf(h).getBoundingClientRect().width).toBeCloseTo(250, 1);
    expectSameBox(h);
  });

  it("has the same box as the image at a fractional width", async () => {
    const h = mount({ containerWidth: 333 });
    h.host.style.width = "333.4px";
    await ready(h);
    await until(() => Math.abs(imgOf(h).getBoundingClientRect().width - 333) < 1);
    expectSameBox(h);
  });

  it("a load error shows the alt text, no layer, and calls onError", async () => {
    const h = mount({ src: "data:image/png;base64,AAAA", alt: "Broken one" });
    await until(() => h.errors.length > 0);
    await nextFrames();
    expect(h.errors).toHaveLength(1);
    expect(canvasOf(h)).toBeNull();
    expect(h.host.querySelector("img")).toBeNull();
    expect(h.host.textContent).toContain("Broken one");
    expect(h.host.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      "Broken one",
    );
    // a good src afterwards brings the image and the layer back
    h.rerender({ src: SRC });
    await ready(h);
    expect(h.errors).toHaveLength(1);
  });

  it("another src is another page: the layer follows the new natural size", async () => {
    const h = mount({ containerWidth: 300 });
    await ready(h);
    h.rerender({ src: gridImage(200, 100), alt: "Small" });
    await until(() => h.loads.length === 2);
    await until(() => Math.abs(imgOf(h).getBoundingClientRect().height - 150) < 1);
    await ready(h);
    expect(h.loads[1]).toEqual({ width: 200, height: 100 });
    expectSameBox(h);
  });
});

// The same alignment checks hold in every space: the space is one reference
// size, and `K` (units per image pixel) is all they need to know of it
const SPACES: Array<[string, ImageCoordinateSpace, number]> = [
  ["relative (default)", "relative", 1000 / NAT_W],
  ["pixels", "pixels", 1],
  ["explicit 800 x 600", { width: 800, height: 600 }, 2],
];

for (const [label, space, k] of SPACES)
describe(`ImageAnnotation: marks stay on the image, space ${label}`, () => {
  beforeEach(() => {
    SPACE = space;
    K = k;
  });

  it("reports a mark drawn at scale 0.5 in image pixels (about twice the screen point)", async () => {
    const h = mount({ containerWidth: 200, tool: "rect" });
    const canvas = await ready(h);
    expect(canvas.getBoundingClientRect().width).toBeCloseTo(200, 1);

    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });

    expect(h.log.length).toBeGreaterThan(0);
    const shapes = h.log.at(-1)!;
    expect(shapes).toHaveLength(1);
    expectRect(shapes[0], 40, 20, 160, 100);
  });

  it("draws in image pixels at DPR 2 too, and the buffer is 2x the box", async () => {
    setDpr(2);
    const h = mount({ containerWidth: 200, tool: "rect" });
    const canvas = await ready(h);
    expect(canvas.width).toBe(400);
    expect(canvas.height).toBe(300);
    expectSameBox(h);

    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    expectRect(h.log.at(-1)![0], 40, 20, 160, 100);
  });

  it("renders controlled shapes (image pixels) in the right place", async () => {
    const h = mount({ containerWidth: 400, shapes: [redRect(100, 75, 100, 50)] });
    const canvas = await ready(h);
    expectRedRectAligned(canvas);
    expect(h.log).toHaveLength(0);

    // at half size: the same image pixels
    h.setWidth(200);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 200);
    await nextFrames();
    expectRedRectAligned(canvasOf(h)!);
  });

  it("a new `shapes` prop from the host is drawn in the right place", async () => {
    const h = mount({ containerWidth: 200 });
    await ready(h);
    h.rerender({ shapes: [redRect(100, 75, 100, 50)] });
    await nextFrames();
    expectRedRectAligned(canvasOf(h)!);
  });

  it("stays on the same image pixel when the container grows and shrinks, data unchanged", async () => {
    const shapes = [redRect(100, 75, 100, 50)];
    const before = JSON.stringify(shapes);
    const h = mount({ containerWidth: 400, shapes });

    for (const width of [400, 640, 250, 161, 800, 300]) {
      h.setWidth(width);
      await until(() =>
        Math.abs(imgOf(h).getBoundingClientRect().width - width) < 0.01,
      );
      await until(() => {
        const c = canvasOf(h);
        return c && Math.abs(c.getBoundingClientRect().width - width) < 0.01;
      });
      await nextFrames();
      expectSameBox(h);
      expectRedRectAligned(canvasOf(h)!);
    }

    expect(h.log).toHaveLength(0);
    expect(JSON.stringify(shapes)).toBe(before);
    expect(JSON.stringify(h.controllerRef.current?.getShapes())).toContain(
      `"x":${100 * K}`,
    );
  });

  it("a mark drawn, then the container resized, is saved the same in image pixels", async () => {
    const h = mount({ containerWidth: 200, tool: "rect" });
    await ready(h);
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    const first = JSON.stringify(h.log.at(-1));
    const count = h.log.length;

    h.setWidth(500);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 500);
    await nextFrames();
    expect(h.log.length).toBe(count);
    expect(JSON.stringify(h.controllerRef.current?.getShapes().map((s) => rectOf(s).x))).toBe(
      JSON.stringify([rectOf(h.log.at(-1)![0]).x]),
    );
    expect(JSON.stringify(h.log.at(-1))).toBe(first);

    // and now draw on the larger image: screen point (250, 150) is image (200, 120), the first mark's corner.
    // (selected, the mark would take that press: the next test)
    h.controllerRef.current!.select([]);
    await drag(h, { x: 250, y: 150 }, { x: 375, y: 225 });
    const second = h.log.at(-1)!;
    expect(second).toHaveLength(2);
    expectRect(second[1], 200, 120, 100, 60);
  });

  // The core's `selectionAdjustingTools` (n-uf/doodl, council round 7): with a shape tool a press on the selection
  // adjusts it, and a press anywhere else draws
  it("with a shape tool, a press on the selected mark's corner resizes it and adds no mark, also after a resize of the container", async () => {
    const h = mount({ containerWidth: 200, tool: "rect" });
    await ready(h);
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    expectRect(h.log.at(-1)![0], 40, 20, 160, 100);
    h.setWidth(500);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 500);
    await nextFrames();

    await drag(h, { x: 250, y: 150 }, { x: 375, y: 225 });
    const adjusted = h.log.at(-1)!;
    expect(adjusted).toHaveLength(1);
    expectRect(adjusted[0], 40, 20, 260, 160);
  });

  it("selectionAdjustingTools reaches the engine: with [] a press on the selected mark's corner draws a new mark", async () => {
    const h = mount({ containerWidth: 200, tool: "rect", selectionAdjustingTools: [] });
    await ready(h);
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    expectRect(h.log.at(-1)![0], 40, 20, 160, 100);

    // The same press that adjusts the mark by default (the test above) draws here
    await drag(h, { x: 100, y: 60 }, { x: 150, y: 110 });
    const drawn = h.log.at(-1)!;
    expect(drawn).toHaveLength(2);
    expectRect(drawn[0], 40, 20, 160, 100);
  });

  it("a later change of selectionAdjustingTools applies in place: the mark and the history stay", async () => {
    const h = mount({ containerWidth: 200, tool: "rect", selectionAdjustingTools: [] });
    await ready(h);
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    const first = h.log.at(-1)![0];
    const controller = h.controllerRef.current!;
    expect(controller.canUndo()).toBe(true);

    h.rerender({ selectionAdjustingTools: ["rect"] });
    await nextFrames();
    // The same controller (no re-attach), its undo step kept
    expect(h.controllerRef.current).toBe(controller);
    expect(controller.canUndo()).toBe(true);

    await drag(h, { x: 100, y: 60 }, { x: 150, y: 110 });
    const adjusted = h.log.at(-1)!;
    expect(adjusted).toHaveLength(1);
    expect(adjusted[0]!.id).toBe(first!.id);
    expect(rectOf(adjusted[0]).width).toBeGreaterThan(rectOf(first).width);
  });

  it("zoom 2 makes the image twice as wide, the marks follow, the data is unchanged", async () => {
    const shapes = [redRect(100, 75, 100, 50)];
    const h = mount({ containerWidth: 200, shapes, zoom: 2 });
    const canvas = await ready(h);
    expect(imgOf(h).getBoundingClientRect().width).toBeCloseTo(400, 1);
    expect(canvas.getBoundingClientRect().width).toBeCloseTo(400, 1);
    expectSameBox(h);
    expectRedRectAligned(canvas);
    expect(h.log).toHaveLength(0);

    h.rerender({ zoom: 1 });
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 200);
    await nextFrames();
    expectSameBox(h);
    expectRedRectAligned(canvasOf(h)!);

    h.rerender({ zoom: 3 });
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 600);
    await nextFrames();
    expectSameBox(h);
    expectRedRectAligned(canvasOf(h)!);
    expect(h.log).toHaveLength(0);
  });

  it("draws in image pixels under zoom", async () => {
    const h = mount({ containerWidth: 150, zoom: 2, tool: "rect" });
    await ready(h);
    // 300 px wide: scale 0.75
    expect(canvasOf(h)!.getBoundingClientRect().width).toBeCloseTo(300, 1);
    await drag(h, { x: 30, y: 15 }, { x: 120, y: 75 });
    expectRect(h.log.at(-1)![0], 40, 20, 120, 80);
  });

  it("aligns at DPR 2: resize and zoom", async () => {
    setDpr(2);
    const h = mount({ containerWidth: 300, shapes: [redRect(100, 75, 100, 50)] });
    let canvas = await ready(h);
    expect(canvas.width).toBe(600);
    expectRedRectAligned(canvas);

    h.setWidth(210);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 210);
    await nextFrames();
    canvas = canvasOf(h)!;
    expect(canvas.width).toBe(420);
    expectSameBox(h);
    expectRedRectAligned(canvas);

    h.rerender({ zoom: 2 });
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 420);
    await nextFrames();
    canvas = canvasOf(h)!;
    expect(canvas.width).toBe(840);
    expectSameBox(h);
    expectRedRectAligned(canvas);
  });
});

describe("ImageAnnotation: modes", () => {
  it("readOnly: nothing is drawn", async () => {
    const h = mount({ containerWidth: 200, tool: "rect", readOnly: true });
    await ready(h);
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    expect(h.log).toHaveLength(0);
    expect(h.controllerRef.current?.getShapes()).toHaveLength(0);
  });

  it("with the layer off (enabled false) the image still shows, with no canvas", async () => {
    const h = mount({ containerWidth: 200, enabled: false });
    await until(() => h.loads.length === 1);
    await nextFrames();
    expect(canvasOf(h)).toBeNull();
    expect(imgOf(h).getBoundingClientRect().width).toBeCloseTo(200, 1);
  });
});

/** Sample the image's width over several frames: the size must not drift. */
async function widthsOverFrames(h: Harness, frames = 8): Promise<number[]> {
  const seen: number[] = [];
  for (let i = 0; i < frames; i++) {
    await nextFrames(2);
    seen.push(imgOf(h).getBoundingClientRect().width);
  }
  return seen;
}

describe("ImageAnnotation: parents that shrink to their content, zoom is stable", () => {
  // The natural width is the fit where the parent sizes itself to its content
  const SHRINK: Array<[string, string]> = [
    ["inline-block", "display:inline-block"],
    ["float", "float:left"],
    ["absolute, no width", "position:absolute;left:0;top:0"],
    ["inline-flex column, centred", "display:inline-flex;flex-direction:column;align-items:center"],
    ["table cell", "display:table-cell"],
    ["fit-content", "width:fit-content"],
  ];
  for (const [name, css] of SHRINK) {
    for (const zoom of [2, 0.5]) {
      it(`${name}, zoom ${zoom}: the image is natural width x zoom and stays there`, async () => {
        const h = mount({ hostCss: css, zoom, shapes: [redRect(100, 75, 100, 50)] });
        await ready(h);
        const expected = NAT_W * zoom;
        const seen = await widthsOverFrames(h);
        for (const w of seen) expect(w).toBeCloseTo(expected, 1);
        expectSameBox(h);
        expectRedRectAligned(canvasOf(h)!);
        // the fit box is the natural width: only the zoomed stage differs
        // CSS px per space unit: the relative space is 1000 units wide
        expect(h.layouts.at(-1)?.scale).toBeCloseTo((NAT_W * zoom) / 1000, 4);
        expect(h.layouts.length).toBeLessThanOrEqual(3);
      });
    }
  }

  it("a centred flex column that fills its parent: the fit is the parent's width", async () => {
    const h = mount({
      hostCss: "width:500px;display:flex;flex-direction:column;align-items:center",
      zoom: 2,
    });
    await ready(h);
    for (const w of await widthsOverFrames(h)) expect(w).toBeCloseTo(1000, 1);
  });

  it("zoom 1 in an inline-block parent is the natural width", async () => {
    const h = mount({ hostCss: "display:inline-block" });
    await ready(h);
    for (const w of await widthsOverFrames(h, 4)) expect(w).toBeCloseTo(NAT_W, 1);
  });
});

describe("ImageAnnotation: a hidden container", () => {
  it("keeps the layer, its shapes, undo and the controller while hidden and shown again", async () => {
    const h = mount({ containerWidth: 300, tool: "rect", uncontrolled: true });
    await ready(h);
    const controller = h.controllerRef.current!;
    expect(controller).toBeTruthy();
    await drag(h, { x: 30, y: 20 }, { x: 150, y: 100 });
    expect(controller.getShapes()).toHaveLength(1);
    expect(controller.canUndo()).toBe(true);

    h.host.style.display = "none";
    await nextFrames(5);
    expect(h.controllerRef.current).toBe(controller);
    expect(canvasOf(h)).not.toBeNull();
    expect(controller.getShapes()).toHaveLength(1);

    h.host.style.display = "";
    await nextFrames(5);
    expect(h.controllerRef.current).toBe(controller);
    expect(controller.getShapes()).toHaveLength(1);
    expect(controller.canUndo()).toBe(true);
    expectSameBox(h);

    // undo still works after being shown again
    expect(controller.undo()).toBe(true);
    expect(controller.getShapes()).toHaveLength(0);
    expect(controller.redo()).toBe(true);

    // shown at another width: it follows, the controller, the shapes and the
    // undo history are the same (the canvas is resized in place)
    h.setWidth(150);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 150);
    expect(h.controllerRef.current).toBe(controller);
    expect(controller.getShapes()).toHaveLength(1);
    expect(controller.canUndo()).toBe(true);
  });

  it("a resize keeps the undo history: undo after it removes the mark, redo brings it back", async () => {
    const h = mount({ containerWidth: 400, tool: "rect", uncontrolled: true });
    await ready(h);
    const controller = h.controllerRef.current!;
    await drag(h, { x: 40, y: 30 }, { x: 160, y: 110 });
    expect(controller.getShapes()).toHaveLength(1);
    expect(controller.canUndo()).toBe(true);
    const drawn = JSON.stringify(controller.getShapes());

    // the container is resized (a window resize): the canvas follows
    h.setWidth(220);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 220);
    await nextFrames();
    expect(h.controllerRef.current).toBe(controller);
    expectSameBox(h);
    expect(controller.canUndo()).toBe(true);
    expect(controller.canRedo()).toBe(false);
    expect(JSON.stringify(controller.getShapes())).toBe(drawn);

    expect(controller.undo()).toBe(true);
    expect(controller.getShapes()).toHaveLength(0);
    expect(controller.canRedo()).toBe(true);

    // another resize with a step undone: redo is still there
    h.setWidth(300);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 300);
    await nextFrames();
    expect(controller.canRedo()).toBe(true);
    expect(controller.redo()).toBe(true);
    expect(JSON.stringify(controller.getShapes())).toBe(drawn);
  });

  it("a tall image whose canvas is capped keeps undo, selection and the controller across resizes that cross the cap", async () => {
    // 200 x 4000 natural (aspect 20) at device ratio 2: the stage is 20 x its
    // width tall, so the buffer is capped from about 410 px wide up
    setDpr(2);
    const h = mount({
      src: gridImage(200, 4000),
      containerWidth: 300,
      tool: "rect",
      uncontrolled: true,
    });
    await ready(h);
    const controller = h.controllerRef.current!;
    const canvas = canvasOf(h)!;
    await drag(h, { x: 40, y: 30 }, { x: 160, y: 120 });
    expect(controller.getShapes()).toHaveLength(1);
    expect(controller.canUndo()).toBe(true);
    const id = controller.getShapes()[0]!.id;
    controller.select([id]);
    const drawn = JSON.stringify(controller.getShapes());

    const ratios: number[] = [];
    // (not 1000: another test watches the one-time warning for that size)
    for (const w of [500, 450, 700, 380, 960, 300, 900]) {
      h.setWidth(w);
      await until(() => canvasOf(h)!.getBoundingClientRect().width === w);
      await nextFrames();
      expect(h.controllerRef.current).toBe(controller);
      expect(canvasOf(h)).toBe(canvas);
      expect(controller.canUndo()).toBe(true);
      expect(controller.canRedo()).toBe(false);
      expect(controller.getSelectedIds()).toEqual([id]);
      expect(JSON.stringify(controller.getShapes())).toBe(drawn);
      // the buffer is inside the browsers' limits at every width
      expect(canvas.width).toBeLessThanOrEqual(16384);
      expect(canvas.height).toBeLessThanOrEqual(16384);
      expect(canvas.width * canvas.height).toBeLessThanOrEqual(16_000_000);
      ratios.push(canvas.width / w);
    }
    // the walk really crossed the threshold: full ratio at 380 and 300, capped at the others
    expect(ratios[3]).toBeCloseTo(2, 2);
    expect(ratios[5]).toBeCloseTo(2, 2);
    expect(ratios[0]!).toBeLessThan(2);
    expect(ratios[4]!).toBeLessThan(1);

    expect(controller.undo()).toBe(true);
    expect(controller.getShapes()).toHaveLength(0);
    expect(controller.redo()).toBe(true);
    expect(JSON.stringify(controller.getShapes())).toBe(drawn);
  });

  it("a capped tall image never writes a canvas buffer over the browsers' limits while it is resized, shrinking or growing", async () => {
    setDpr(2);
    const h = mount({
      src: gridImage(200, 4000),
      containerWidth: 300,
      tool: "rect",
      uncontrolled: true,
    });
    const canvas = await ready(h);

    // Every write of the buffer's width or height, as the browser sees it: the
    // canvas is reallocated at each one, so each (width, height) in between
    // must be inside what Chrome and Safari allow (16 384 a side, 16 M px).
    const size = { width: canvas.width, height: canvas.height };
    const seen: Array<{ width: number; height: number }> = [];
    const restore: Array<() => void> = [];
    for (const key of ["width", "height"] as const) {
      const proto = HTMLCanvasElement.prototype;
      const original = Object.getOwnPropertyDescriptor(proto, key)!;
      Object.defineProperty(proto, key, {
        configurable: true,
        enumerable: original.enumerable,
        get(this: HTMLCanvasElement) {
          return original.get!.call(this) as number;
        },
        set(this: HTMLCanvasElement, value: number) {
          original.set!.call(this, value);
          if (this === canvas) {
            size[key] = original.get!.call(this) as number;
            seen.push({ ...size });
          }
        },
      });
      restore.push(() => Object.defineProperty(proto, key, original));
    }
    try {
      // 300 -> 960 grows into the cap, 960 -> 300 shrinks out of it, 960 -> 500 shrinks inside it
      for (const w of [960, 300, 960, 500, 700, 450, 380, 900, 400]) {
        h.setWidth(w);
        await until(() => canvasOf(h)!.getBoundingClientRect().width === w);
        await nextFrames();
      }
    } finally {
      for (const undo of restore) undo();
    }

    expect(seen.length).toBeGreaterThan(10);
    for (const s of seen) {
      expect(s.width).toBeLessThanOrEqual(16384);
      expect(s.height).toBeLessThanOrEqual(16384);
      expect(s.width * s.height).toBeLessThanOrEqual(16_000_000);
    }
  });

  it("hidden from the start: the layer mounts at the natural width, then follows the real width", async () => {
    const h = mount({ hostCss: "width:200px;display:none", uncontrolled: true });
    const canvas = await until(() => canvasOf(h));
    expect(canvas).toBeTruthy();
    const controller = h.controllerRef.current;
    expect(controller).toBeTruthy();
    expect(h.layouts.at(-1)?.width).toBe(NAT_W);

    h.host.style.display = "";
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 200);
    expect(h.controllerRef.current).toBe(controller);
    expectSameBox(h);
  });
});

describe("ImageAnnotation: maxHeight", () => {
  it("fits both the width and a pixel maxHeight, keeping the aspect ratio", async () => {
    const h = mount({ containerWidth: 600, maxHeight: 150 });
    await ready(h);
    await until(() => Math.abs(imgOf(h).getBoundingClientRect().width - 200) < 0.5);
    const img = imgOf(h).getBoundingClientRect();
    expect(img.width).toBeCloseTo(200, 0);
    expect(img.height).toBeCloseTo(150, 0);
    expectSameBox(h);
    expect(h.layouts.at(-1)).toMatchObject({ width: 200, height: 150 });
    expect(h.layouts.at(-1)!.scale).toBeCloseTo(0.2, 4); // 200 px over 1000 units
  });

  it("the width wins when it is the smaller one, and a CSS length works", async () => {
    const h = mount({ containerWidth: 100, maxHeight: 500 });
    await ready(h);
    expect(imgOf(h).getBoundingClientRect().width).toBeCloseTo(100, 0);
    // 20vh at 400:300 is 4/3 of that wide; the container is 100, so the width wins
    const vh = window.innerHeight / 5;
    h.rerender({ maxHeight: "20vh" });
    await nextFrames(4);
    expect(imgOf(h).getBoundingClientRect().width).toBeCloseTo(100, 0);
    // a wide container: the height limit wins
    h.setWidth(1000);
    await until(() =>
      Math.abs(imgOf(h).getBoundingClientRect().height - vh) < 1.5,
    );
    expect(imgOf(h).getBoundingClientRect().width).toBeCloseTo((vh * 4) / 3, 0);
  });

  it("combines with zoom and still draws in image pixels", async () => {
    const h = mount({ containerWidth: 600, maxHeight: 150, zoom: 2, tool: "rect" });
    await ready(h);
    await until(() => Math.abs(imgOf(h).getBoundingClientRect().width - 400) < 1);
    await ready(h);
    await drag(h, { x: 40, y: 30 }, { x: 200, y: 150 });
    expectRect(h.log.at(-1)![0], 40, 30, 160, 120);
  });
});

describe("ImageAnnotation: onLayout and children", () => {
  it("reports the scale and the stage size when the size changes", async () => {
    const h = mount({ containerWidth: 200 });
    await ready(h);
    expect(h.layouts.at(-1)).toMatchObject({
      width: 200,
      height: 150,
      space: { width: 1000, height: 750 },
      natural: { width: NAT_W, height: NAT_H },
      aspectMismatch: false,
    });
    expect(h.layouts.at(-1)!.scale).toBeCloseTo(0.2, 4); // CSS px per space unit

    h.setWidth(400);
    await until(() => h.layouts.at(-1)?.width === 400);
    expect(h.layouts.at(-1)!.scale).toBeCloseTo(0.4, 4);
    h.rerender({ zoom: 2 });
    await until(() => h.layouts.at(-1)?.width === 800);
    expect(h.layouts.at(-1)).toMatchObject({ width: 800, height: 600 });
    const count = h.layouts.length;
    await nextFrames(4);
    expect(h.layouts.length).toBe(count); // no change, no call
  });

  it("children sit in the stage's box above the canvas and do not block drawing", async () => {
    const h = mount({
      containerWidth: 200,
      tool: "rect",
      children: (
        <div
          data-testid="pin"
          style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }}
        >
          <div
            data-testid="hotspot"
            style={{
              position: "absolute",
              left: 150,
              top: 100,
              width: 30,
              height: 30,
              pointerEvents: "auto",
            }}
          />
        </div>
      ),
    });
    const canvas = await ready(h);
    const box = canvas.getBoundingClientRect();
    const pin = h.host.querySelector('[data-testid="pin"]') as HTMLElement;
    expect(pin.getBoundingClientRect().width).toBeCloseTo(box.width, 1);
    expect(pin.getBoundingClientRect().left).toBeCloseTo(box.left, 1);
    // the pin covers the image but the click goes to the canvas...
    expect(document.elementFromPoint(box.left + 50, box.top + 50)).toBe(canvas);
    // ...except on a child that opts in
    expect(
      document.elementFromPoint(box.left + 160, box.top + 110),
    ).toBe(h.host.querySelector('[data-testid="hotspot"]'));
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    expectRect(h.log.at(-1)![0], 40, 20, 160, 100);
  });
});

describe("ImageAnnotation: images with no natural size", () => {
  const origW = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "naturalWidth")!;
  const origH = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "naturalHeight")!;
  beforeEach(() => {
    // Firefox (and the spec) report 0 for an SVG with no width and height
    const zeroForSvg = (orig: PropertyDescriptor) => ({
      configurable: true,
      get(this: HTMLImageElement) {
        return this.src.startsWith("data:image/svg") ? 0 : orig.get!.call(this);
      },
    });
    Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", zeroForSvg(origW));
    Object.defineProperty(HTMLImageElement.prototype, "naturalHeight", zeroForSvg(origH));
  });
  afterEach(() => {
    Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", origW);
    Object.defineProperty(HTMLImageElement.prototype, "naturalHeight", origH);
  });

  const svg = (attrs: string): string =>
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect width="100%" height="100%" fill="#9cf"/></svg>`,
    );

  it("uses the viewBox when it can be read, and it is not an error", async () => {
    const h = mount({ containerWidth: 300, src: svg('viewBox="0 0 200 100"') });
    await ready(h);
    expect(h.errors).toHaveLength(0);
    expect(h.loads).toEqual([{ width: 200, height: 100 }]);
    expect(imgOf(h).getBoundingClientRect().height).toBeCloseTo(150, 0);
    expectSameBox(h);
  });

  it("falls back to 300 x 150 with no viewBox", async () => {
    const h = mount({ containerWidth: 300, src: svg("") });
    await ready(h);
    expect(h.errors).toHaveLength(0);
    expect(h.loads).toEqual([{ width: 300, height: 150 }]);
    expectSameBox(h);
  });

  it("a real failure is still an error", async () => {
    const h = mount({ src: "data:image/png;base64,AAAA" });
    await until(() => h.errors.length > 0);
    expect(canvasOf(h)).toBeNull();
  });
});

describe("ImageAnnotation: accessibility and img attributes", () => {
  it("an empty alt that fails to load shows nothing exposed to assistive technology", async () => {
    const h = mount({ src: "data:image/png;base64,AAAA", alt: "" });
    await until(() => h.errors.length > 0);
    await nextFrames();
    const box = h.host.querySelector("[data-doodl-image-error]")!;
    expect(box.getAttribute("aria-hidden")).toBe("true");
    expect(box.getAttribute("role")).toBeNull();
    expect(h.host.querySelector('[role="img"]')).toBeNull();
  });

  it("annotationsLabel names the stage as a group", async () => {
    const h = mount({ containerWidth: 200, annotationsLabel: "Photo with 0 marks" });
    await ready(h);
    const group = h.host.querySelector('[role="group"]')!;
    expect(group.getAttribute("aria-label")).toBe("Photo with 0 marks");
    expect(group.contains(imgOf(h))).toBe(true);
    expect(group.contains(canvasOf(h))).toBe(true);
  });

  it("passes crossOrigin, referrerPolicy, loading and decoding to the img", async () => {
    const h = mount({
      containerWidth: 200,
      crossOrigin: "anonymous",
      referrerPolicy: "no-referrer",
      loading: "eager",
      decoding: "async",
    });
    await ready(h);
    const img = imgOf(h);
    expect(img.crossOrigin).toBe("anonymous");
    expect(img.referrerPolicy).toBe("no-referrer");
    expect(img.loading).toBe("eager");
    expect(img.decoding).toBe("async");
  });

  it("className and style go to the wrapper, shapeStyle to new shapes", async () => {
    const h = mount({
      containerWidth: 200,
      tool: "rect",
      className: "wrap-me",
      style: { outline: "1px solid red" },
      shapeStyle: { fill: "#00ff00", stroke: "#00ff00", strokeWidth: 3 },
    });
    await ready(h);
    const wrapper = h.host.querySelector("[data-doodl-image-annotation]") as HTMLElement;
    expect(wrapper.className).toBe("wrap-me");
    expect(wrapper.style.outline).toContain("red");
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    const shape = h.log.at(-1)![0] as unknown as { style: { fill: string } };
    expect(shape.style.fill).toBe("#00ff00");
  });
});

// ---------------------------------------------------------------------------
// I1: the coordinate space (relative by default), renditions, rounding, guards
// ---------------------------------------------------------------------------

/** The grid picture at `k` times the size (400k x 300k, a line every 50k px): a rendition of the same picture. */
const gridAt = (k: number): string => {
  const canvas = document.createElement("canvas");
  canvas.width = NAT_W * k;
  canvas.height = NAT_H * k;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#333333";
  for (let x = 0; x < NAT_W; x += 50) ctx.fillRect(x * k, 0, k, canvas.height);
  for (let y = 0; y < NAT_H; y += 50) ctx.fillRect(0, y * k, canvas.width, k);
  return canvas.toDataURL("image/png");
};

const ellipseOf = (shape: DrawShape | undefined) =>
  shape as unknown as { type: string; rx: number; ry: number; cx: number; cy: number };

describe("ImageAnnotation: the coordinate space", () => {
  it("relative is the default: 1000 units wide, 1000 x aspect high, one scale on both axes", async () => {
    const h = mount({ containerWidth: 300, coordinateSpace: undefined });
    await ready(h);
    expect(h.layouts.at(-1)).toMatchObject({
      space: { width: 1000, height: 750 },
      natural: { width: 400, height: 300 },
      aspectMismatch: false,
    });
    expect(h.controllerRef.current?.getScale()).toBeCloseTo(0.3, 6);
  });

  it("pixels is the natural size; an explicit reference is used as given", async () => {
    const px = mount({ containerWidth: 200, coordinateSpace: "pixels" });
    await ready(px);
    expect(px.layouts.at(-1)).toMatchObject({ space: { width: 400, height: 300 } });
    expect(px.controllerRef.current?.getScale()).toBeCloseTo(0.5, 6);
    px.root.unmount();
    px.host.remove();

    const ex = mount({ containerWidth: 200, coordinateSpace: { width: 800, height: 600 } });
    await ready(ex);
    expect(ex.layouts.at(-1)).toMatchObject({
      space: { width: 800, height: 600 },
      aspectMismatch: false,
    });
    expect(ex.controllerRef.current?.getScale()).toBeCloseTo(0.25, 6);
  });

  it("the same stored shapes land on the same image spot in 1x and 2x renditions", async () => {
    const h = mount({ containerWidth: 300, src: gridAt(1), shapes: [redRect(100, 75, 100, 50)] });
    await ready(h);
    expectRedRectAligned(canvasOf(h)!);
    expect(h.loads.at(-1)).toEqual({ width: 400, height: 300 });

    h.rerender({ src: gridAt(2) });
    await until(() => h.loads.at(-1)?.width === 800);
    await ready(h);
    expect(h.loads.at(-1)).toEqual({ width: 800, height: 600 });
    expectRedRectAligned(canvasOf(h)!);
    expect(h.log).toHaveLength(0);
  });

  it("srcSet and sizes reach the img, the rendition the browser picks is what is measured", async () => {
    const small = gridAt(1);
    const big = gridAt(2);
    const h = mount({
      containerWidth: 300,
      src: small,
      srcSet: `${small} 400w, ${big} 800w`,
      sizes: "800px",
      shapes: [redRect(100, 75, 100, 50)],
    });
    await ready(h);
    const img = imgOf(h);
    expect(img.getAttribute("srcset")).toContain("800w");
    expect(img.getAttribute("sizes")).toBe("800px");
    expect(img.currentSrc).toBe(big);
    expectRedRectAligned(canvasOf(h)!);
    // the space is the same whichever file was picked
    expect(h.layouts.at(-1)).toMatchObject({ space: { width: 1000, height: 750 } });
  });

  it("a thumbnail with an explicit space of the original's pixels lands on the same features", async () => {
    SPACE = { width: NAT_W, height: NAT_H }; // the original's pixels
    K = 1;
    const h = mount({
      containerWidth: 200,
      src: gridAt(0.5), // a 200 x 150 thumbnail
      shapes: [redRect(100, 75, 100, 50)],
    });
    await ready(h);
    expect(h.loads.at(-1)).toEqual({ width: 200, height: 150 });
    expect(h.layouts.at(-1)).toMatchObject({
      space: { width: 400, height: 300 },
      natural: { width: 200, height: 150 },
      aspectMismatch: false,
    });
    expectRedRectAligned(canvasOf(h)!);
  });

  it("pixels mode with a 1x and a 2x file: the same shapes are for 1x only (documented)", async () => {
    SPACE = "pixels";
    K = 1;
    const h = mount({ containerWidth: 400, src: gridAt(1), shapes: [redRect(100, 75, 100, 50)] });
    await ready(h);
    expectRedRectAligned(canvasOf(h)!);
    h.rerender({ src: gridAt(2) });
    await until(() => h.layouts.at(-1)?.space.width === 800);
    await ready(h);
    // the space is now the 2x file's: the same numbers sit at half the place
    const canvas = canvasOf(h)!;
    expect(isRed(pixelAt(canvas, 75, 56))).toBe(true);
    expect(isEmpty(pixelAt(canvas, 150, 100))).toBe(true);
  });
});

describe("ImageAnnotation: shapes keep their form", () => {
  it("a circle drawn on a 2:1 image is a circle in the data", async () => {
    const h = mount({ containerWidth: 400, tool: "ellipse", src: gridImage(400, 200) });
    await ready(h);
    expect(h.layouts.at(-1)).toMatchObject({ space: { width: 1000, height: 500 } });
    await drag(h, { x: 100, y: 40 }, { x: 200, y: 140 }); // a 100 x 100 screen square
    const e = ellipseOf(h.log.at(-1)![0]);
    expect(e.type).toBe("ellipse");
    expect(Math.abs(e.rx - e.ry)).toBeLessThanOrEqual(0.01);
    // 50 CSS px radius at 0.4 px per unit is 125 units
    expect(e.rx).toBeCloseTo(125, 0);
  });

  it("an edit changes only the edited shape: the others come back as the same objects, byte for byte", async () => {
    const a = { ...redRect(0, 0, 10, 10), id: "a", x: 12.345678, y: 100.987654321, width: 50.123456, height: 20.5 };
    const b = { ...redRect(0, 0, 10, 10), id: "b", x: 400.1, y: 300.2, width: 80.05, height: 90.0049 };
    // 333 px for 1000 units: 20 px is 60.060060... units, which is rounded on the way out
    const h = mount({ containerWidth: 333, tool: "rect", shapes: [a, b] });
    await ready(h);
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    const out = h.log.at(-1)!;
    expect(out).toHaveLength(3);
    expect(out[0]).toBe(a);
    expect(out[1]).toBe(b);
    expect(JSON.stringify(out[0])).toBe(JSON.stringify(a));
    expect(JSON.stringify(out[1])).toBe(JSON.stringify(b));
    // the new one is rounded to 2 decimals
    expect(rectOf(out[2]).x).toBeCloseTo(60.06, 5);
    for (const v of [rectOf(out[2]).x, rectOf(out[2]).y, rectOf(out[2]).width, rectOf(out[2]).height]) {
      expect(Math.abs(v * 100 - Math.round(v * 100))).toBeLessThan(1e-6);
    }
  });

  it("without a `shapes` prop the document keeps the marks as they were drawn, and what is emitted is rounded", async () => {
    // at 333 px (20 px is 60.0600... units)
    const h = mount({ containerWidth: 333, tool: "rect", uncontrolled: true });
    await ready(h);
    const controller = h.controllerRef.current!;
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    expect(rectOf(h.log.at(-1)![0]).x).toBe(60.06);
    expect(rectOf(controller.getShapes()[0]).x).toBeCloseTo(60.06, 2);
    h.setWidth(250);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 250);
    expect(h.controllerRef.current).toBe(controller);
  });

  it("feeding the output back causes no further emit, and the data round-trips byte for byte", async () => {
    const h = mount({ containerWidth: 200, tool: "rect" });
    await ready(h);
    await drag(h, { x: 21, y: 13 }, { x: 97, y: 61 });
    await nextFrames(4);
    const count = h.log.length;
    expect(count).toBeGreaterThan(0);
    const saved = JSON.stringify(h.log.at(-1));
    // the harness fed the output back as `shapes`; the controller holds the same
    expect(JSON.stringify(h.controllerRef.current?.getShapes())).toBe(saved);
    await nextFrames(6);
    expect(h.log.length).toBe(count);

    // a fresh component at another size loads that file: the same bytes come out of it
    h.root.unmount();
    h.host.remove();
    const again = mount({ containerWidth: 530, shapes: JSON.parse(saved) });
    await ready(again);
    expect(JSON.stringify(again.controllerRef.current?.getShapes())).toBe(saved);
    expect(again.log).toHaveLength(0);
  });

  it("100 zoom and resize cycles write nothing and change nothing", async () => {
    const shapes = [redRect(100, 75, 100, 50), { ...redRect(10, 10, 20, 20), id: "other", x: 3.14159265 }];
    const before = JSON.stringify(shapes);
    const h = mount({ containerWidth: 300, shapes });
    await ready(h);
    const widths = [300, 520, 180, 410, 300];
    for (let i = 0; i < 100; i++) {
      const w = widths[i % widths.length]!;
      const z = i % 2 === 0 ? 1 : 1.5;
      h.setWidth(w);
      h.rerender({ zoom: z });
      await until(() => {
        const c = canvasOf(h);
        return c && Math.abs(c.getBoundingClientRect().width - Math.round(w * z)) < 1.01;
      });
    }
    await nextFrames(4);
    expect(h.log).toHaveLength(0);
    expect(JSON.stringify(h.controllerRef.current?.getShapes())).toBe(before);
    expectRedRectAligned(canvasOf(h)!);
  }, 60000);
});

describe("ImageAnnotation: a different picture than the space expects", () => {
  it("an aspect more than 1 % off is reported, not stretched, and the data is not touched", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // 400 x 300 is 0.75; this space is 0.76125 (1.5 % taller)
      const shapes = [redRect(100, 75, 100, 50)];
      const before = JSON.stringify(shapes);
      SPACE = { width: 1000, height: 761.25 };
      const h = mount({ containerWidth: 300, shapes });
      await ready(h);
      expect(h.layouts.at(-1)).toMatchObject({
        aspectMismatch: true,
        space: { width: 1000, height: 761.25 },
        natural: { width: 400, height: 300 },
      });
      // the image box is the image's aspect, the canvas has the same box...
      expect(imgOf(h).getBoundingClientRect().height).toBeCloseTo(225, 0);
      expectSameBox(h);
      // ...and the marks are placed by one scale by width: not stretched
      expectRedRectAligned(canvasOf(h)!);
      expect(JSON.stringify(shapes)).toBe(before);
      expect(h.log).toHaveLength(0);
      expect(warn.mock.calls.some((c) => String(c[0]).includes("aspect"))).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });

  it("an aspect within 1 % is not a mismatch", async () => {
    SPACE = { width: 1000, height: 753.75 }; // 0.5 % off
    const h = mount({ containerWidth: 300 });
    await ready(h);
    expect(h.layouts.at(-1)?.aspectMismatch).toBe(false);
  });

  it("a replaced image of another aspect leaves the stored shapes alone; putting the right one back restores them", async () => {
    const shapes = [redRect(100, 75, 100, 50)];
    SPACE = { width: 1000, height: 750 };
    const h = mount({ containerWidth: 300, shapes });
    await ready(h);
    h.rerender({ src: gridImage(400, 400) }); // 1:1 instead of 4:3
    await until(() => h.layouts.at(-1)?.aspectMismatch === true);
    expect(h.log).toHaveLength(0);
    h.rerender({ src: SRC });
    await until(() => h.layouts.at(-1)?.aspectMismatch === false);
    await ready(h);
    expectRedRectAligned(canvasOf(h)!);
    expect(JSON.stringify(h.controllerRef.current?.getShapes())).toBe(JSON.stringify(shapes));
  });
});

/** A 300 x 200 landscape JPEG with an EXIF orientation of 6 (rotate 90 degrees): shown as 200 x 300. */
async function exifPortraitJpeg(): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = 300;
  canvas.height = 200;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#6699cc";
  ctx.fillRect(0, 0, 300, 200);
  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b!), "image/jpeg", 0.9),
  );
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  // SOI, then an APP1 "Exif" segment holding one IFD0 entry: Orientation (0x0112) = 6
  const exif = new Uint8Array([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
  const out = new Uint8Array(jpeg.length + exif.length);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(exif, 2);
  out.set(jpeg.subarray(2), 2 + exif.length);
  return URL.createObjectURL(new Blob([out], { type: "image/jpeg" }));
}

describe("ImageAnnotation: images as displayed", () => {
  it("an EXIF-rotated photo is stored in the oriented space", async () => {
    const src = await exifPortraitJpeg();
    const h = mount({ containerWidth: 200, src, alt: "Portrait" });
    await ready(h);
    expect(h.loads.at(-1)).toEqual({ width: 200, height: 300 });
    expect(h.layouts.at(-1)).toMatchObject({
      space: { width: 1000, height: 1500 },
      natural: { width: 200, height: 300 },
    });
    expectSameBox(h);
    expect(imgOf(h).getBoundingClientRect().height).toBeCloseTo(300, 0);
  });

  /** A canvas buffer is inside what Safari allows: 16 M px, 16 384 px a side. */
  const withinLimits = (c: HTMLCanvasElement): boolean =>
    c.width <= 16384 && c.height <= 16384 && c.width * c.height <= 16_000_000;

  it("a 1:20 image at 1000 px wide and DPR 2 draws, its buffer at a fractional ratio inside the limits", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      setDpr(2);
      // a 200 x 4000 picture: 1000 x 20000 units, 1000 x 20000 CSS px. Even one pixel per CSS pixel is
      // over 16 384 px a side, so the ratio goes below 1: min(2, 16384 / 20000, sqrt(16e6 / 2e7)) = 0.819
      const shape = {
        ...redRect(0, 0, 0, 0),
        x: 250,
        y: 10000,
        width: 250,
        height: 500,
      } as unknown as DrawShape; // image px (50, 2000, 50, 100)
      const h = mount({ hostCss: "width:1000px", src: gridImage(200, 4000), shapes: [shape] });
      const canvas = await until(() => canvasOf(h));
      await until(() => canvas.getBoundingClientRect().height > 19000);
      await nextFrames();
      expect(canvas.getBoundingClientRect().width).toBeCloseTo(1000, 0);
      expect(canvas.getBoundingClientRect().height).toBeCloseTo(20000, 0);
      expect(withinLimits(canvas)).toBe(true);
      expect(canvas.width / 1000).toBeCloseTo(0.819, 3);
      expect(canvas.height / 20000).toBeCloseTo(0.819, 3);
      // marks are softer, not wrong: the shape is where it should be
      expect(isRed(pixelAt(canvas, 75, 2050, 200, 4000))).toBe(true);
      expect(isEmpty(pixelAt(canvas, 75, 1980, 200, 4000))).toBe(true);
      const messages = warn.mock.calls.map((c) => String(c[0]));
      expect(messages.some((m) => m.includes("pixel ratio of 0.819"))).toBe(true);
      expect(messages.some((m) => m.includes("Safari"))).toBe(false);
    } finally {
      warn.mockRestore();
    }
  }, 30000);

  it("a canvas over the area limit at DPR 2 gets a lower ratio, still above 1, and still draws in place", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      setDpr(2);
      // 3000 x 2250 CSS px: 27 M px at 2x. min(2, 16384 / 2250, sqrt(16e6 / 6.75e6)) = 1.539
      const h = mount({ hostCss: "width:3000px", shapes: [redRect(100, 75, 100, 50)] });
      const canvas = await until(() => canvasOf(h));
      await until(() => canvas.getBoundingClientRect().width > 2990);
      await nextFrames();
      expect(withinLimits(canvas)).toBe(true);
      expect(canvas.width / 3000).toBeCloseTo(1.539, 3);
      expectSameBox(h);
      expectRedRectAligned(canvas);
      const messages = warn.mock.calls.map((c) => String(c[0]));
      expect(messages.some((m) => m.includes("pixel ratio of 1.539"))).toBe(true);
    } finally {
      warn.mockRestore();
    }
  }, 30000);

  it("pointer input on a capped canvas is in CSS pixels, whatever the buffer's ratio", async () => {
    setDpr(2);
    const h = mount({ hostCss: "width:1000px", src: gridImage(200, 4000), tool: "rect" });
    const canvas = await until(() => canvasOf(h));
    await until(() => canvas.getBoundingClientRect().height > 19000);
    await nextFrames();
    // the relative space is 1000 units wide here, so a CSS pixel is a unit
    await drag(h, { x: 100, y: 200 }, { x: 200, y: 600 });
    const r = rectOf(h.log.at(-1)![0]);
    expect(Math.abs(r.x - 100)).toBeLessThanOrEqual(2);
    expect(Math.abs(r.y - 200)).toBeLessThanOrEqual(2);
    expect(Math.abs(r.width - 100)).toBeLessThanOrEqual(2);
    expect(Math.abs(r.height - 400)).toBeLessThanOrEqual(2);
  }, 30000);

  it("a normal image keeps the full device pixel ratio", async () => {
    setDpr(2);
    const h = mount({ containerWidth: 300 });
    const canvas = await ready(h);
    expect(canvas.width).toBe(600);
  });
});

// ---------------------------------------------------------------------------
// I2: strokes and hit areas on a small display
// ---------------------------------------------------------------------------

type PositionedClick = Parameters<typeof userEvent.click>[1] & {
  position: { x: number; y: number };
};

/** An outline-only rect (image px 100, 75, 100, 50 in the relative space) with this stroke. */
const outline = (strokeWidth: number, extra: Record<string, unknown> = {}): DrawShape =>
  ({
    id: "o",
    type: "rect",
    x: 250,
    y: 187.5,
    width: 250,
    height: 125,
    style: { fill: "none", stroke: "#ff0000", strokeWidth, strokeOpacity: 1, ...extra },
  }) as unknown as DrawShape;

/**
 * How wide the outline's left edge draws, in CSS pixels at row `yCss`: the sum
 * of the alpha of the pixels around it. The outline's left edge is at 250 units.
 */
function edgeWidth(canvas: HTMLCanvasElement): number {
  const cssWidth = canvas.getBoundingClientRect().width;
  const ratio = canvas.width / cssWidth; // buffer pixels per CSS pixel
  const scale = cssWidth / 1000; // CSS px per unit
  const x = 250 * scale;
  const y = 250 * scale; // the middle of the rect's height (187.5 + 62.5)
  const x0 = Math.floor((x - 8) * ratio);
  const n = Math.round(16 * ratio);
  const data = canvas.getContext("2d")!.getImageData(x0, Math.round(y * ratio), n, 1).data;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += data[i * 4 + 3]! / 255;
  return sum / ratio;
}

describe("ImageAnnotation: strokes on a small display", () => {
  it("a thin stroke keeps a one-pixel floor on a small display, and the data is untouched", async () => {
    const shapes = [outline(2)]; // 2 units at 0.1 px per unit is 0.2 px
    const before = JSON.stringify(shapes);
    const h = mount({ containerWidth: 100, shapes });
    const canvas = await ready(h);
    expect(edgeWidth(canvas)).toBeGreaterThan(0.8);
    expect(edgeWidth(canvas)).toBeLessThan(1.3);
    expect(JSON.stringify(shapes)).toBe(before);
    expect(h.log).toHaveLength(0);
  });

  it("minStrokePx={0} turns the floor off: the stroke is as thin as it scales", async () => {
    const h = mount({ containerWidth: 100, shapes: [outline(2)], minStrokePx: 0 });
    const canvas = await ready(h);
    expect(edgeWidth(canvas)).toBeLessThan(0.4);
  });

  it("strokes grow with the image by default: the same stroke is twice as wide at twice the size", async () => {
    const shapes = [outline(40)]; // 40 units: 4 px at 100 px wide, 8 px at 200
    const h = mount({ containerWidth: 100, shapes });
    let canvas = await ready(h);
    const small = edgeWidth(canvas);
    expect(small).toBeGreaterThan(3.5);
    expect(small).toBeLessThan(4.6);
    h.setWidth(200);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 200);
    await nextFrames();
    canvas = canvasOf(h)!;
    expect(edgeWidth(canvas) / small).toBeGreaterThan(1.8);
    expect(edgeWidth(canvas) / small).toBeLessThan(2.2);
  });

  it("a screenSpaceStroke stroke keeps its width in CSS pixels at any size", async () => {
    const shapes = [outline(4, { screenSpaceStroke: true })];
    const h = mount({ containerWidth: 100, shapes });
    let canvas = await ready(h);
    expect(edgeWidth(canvas)).toBeGreaterThan(3.5);
    expect(edgeWidth(canvas)).toBeLessThan(4.6);
    h.setWidth(300);
    await until(() => canvasOf(h)!.getBoundingClientRect().width === 300);
    await nextFrames();
    canvas = canvasOf(h)!;
    expect(edgeWidth(canvas)).toBeGreaterThan(3.5);
    expect(edgeWidth(canvas)).toBeLessThan(4.6);
  });

  it("strokeScaling \"screen\" stores screenSpaceStroke on new shapes; \"image\" (the default) does not", async () => {
    const screen = mount({ containerWidth: 200, tool: "rect", strokeScaling: "screen" });
    await ready(screen);
    await drag(screen, { x: 20, y: 10 }, { x: 100, y: 60 });
    const drawn = screen.log.at(-1)![0] as unknown as { style: Record<string, unknown> };
    expect(drawn.style.screenSpaceStroke).toBe(true);
    // the default style is kept (a fill and a stroke), only the flag is added
    expect(drawn.style.stroke).toBeTruthy();
    screen.root.unmount();
    screen.host.remove();

    const image = mount({ containerWidth: 200, tool: "rect" });
    await ready(image);
    await drag(image, { x: 20, y: 10 }, { x: 100, y: 60 });
    const plain = image.log.at(-1)![0] as unknown as { style: Record<string, unknown> };
    expect(plain.style.screenSpaceStroke).toBeFalsy();
  });

  it("strokeScaling \"screen\" keeps the shapeStyle you pass", async () => {
    const h = mount({
      containerWidth: 200,
      tool: "rect",
      strokeScaling: "screen",
      shapeStyle: { fill: "none", stroke: "#00ff00", strokeWidth: 3 },
    });
    await ready(h);
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    const drawn = h.log.at(-1)![0] as unknown as { style: Record<string, unknown> };
    expect(drawn.style).toMatchObject({
      stroke: "#00ff00",
      strokeWidth: 3,
      screenSpaceStroke: true,
    });
  });

  /** The shape drawn last, with its style. */
  const lastDrawn = (h: Harness) =>
    h.log.at(-1)!.at(-1) as unknown as { style: Record<string, unknown> };

  it("switching strokeScaling back and forth changes what new marks are stored with, and the controller's style", async () => {
    const h = mount({ containerWidth: 200, tool: "rect", strokeScaling: "image" });
    await ready(h);
    const controller = h.controllerRef.current!;
    const modes = ["image", "screen", "image", "screen", "image"] as const;
    let y = 5; // the image is 150 px high: five marks of 15 px, 25 px apart
    for (const mode of modes) {
      h.rerender({ strokeScaling: mode });
      await nextFrames(2);
      expect(controller.getStyle().screenSpaceStroke === true).toBe(mode === "screen");
      await drag(h, { x: 20, y }, { x: 100, y: y + 15 });
      y += 25;
      expect(lastDrawn(h).style.screenSpaceStroke === true).toBe(mode === "screen");
      // the default fill and stroke are never lost on the way
      expect(lastDrawn(h).style.stroke).toBeTruthy();
    }
    expect(h.log.at(-1)).toHaveLength(modes.length);
  });

  it("image shapes drawn before any screen mode do not carry screenSpaceStroke at all", async () => {
    const h = mount({ containerWidth: 200, tool: "rect" });
    await ready(h);
    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    expect("screenSpaceStroke" in lastDrawn(h).style).toBe(false);
  });

  for (const mode of ["image", "screen"] as const) {
    it(`a style the host set through the controller survives a new shapeStyle (${mode})`, async () => {
      const h = mount({ containerWidth: 200, tool: "rect", strokeScaling: mode });
      await ready(h);
      const controller = h.controllerRef.current!;
      controller.setStyle({ stroke: "#123456", fill: "#654321" });
      // a new shapeStyle that names only the stroke width
      h.rerender({ shapeStyle: { strokeWidth: 5 } });
      await nextFrames(2);
      expect(controller.getStyle()).toMatchObject({
        stroke: "#123456",
        fill: "#654321",
        strokeWidth: 5,
      });
      expect(controller.getStyle().screenSpaceStroke === true).toBe(mode === "screen");
      await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
      expect(lastDrawn(h).style).toMatchObject({
        stroke: "#123456",
        fill: "#654321",
        strokeWidth: 5,
      });
      // and another shapeStyle change keeps what the host set that it does not name
      h.rerender({ shapeStyle: { strokeWidth: 7 } });
      await nextFrames(2);
      expect(controller.getStyle()).toMatchObject({ stroke: "#123456", fill: "#654321", strokeWidth: 7 });
    });
  }
});

describe("ImageAnnotation: saving, loading and exporting with the space", () => {
  it("a mark drawn in the relative space, saved with toImageDocument, loads aligned in a pixels-space component at another size", async () => {
    const a = mount({
      containerWidth: 400,
      tool: "rect",
      shapeStyle: { fill: "#ff0000", fillOpacity: 1, stroke: "#ff0000", strokeWidth: 2 },
    });
    await ready(a);
    // image pixels (100, 75) to (200, 125) of the 400 x 300 picture
    await drag(a, { x: 100, y: 75 }, { x: 200, y: 125 });
    const layout = a.layouts.at(-1)!;
    const json = toImageDocument(a.log.at(-1)!, layout);
    expect(JSON.parse(json).metadata.space).toMatchObject({
      kind: "image",
      width: 1000,
      height: 750,
      natural: { width: 400, height: 300 },
    });

    // the same file feeds the converters: pixels of the natural image
    const { boxes } = toBoxes(a.log.at(-1)!, layout, {
      format: "coco",
      segmentation: false,
    });
    expect(boxes).toHaveLength(1);
    expect(Math.abs(boxes[0]!.bbox[0] - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes[0]!.bbox[1] - 75)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes[0]!.bbox[2] - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes[0]!.bbox[3] - 50)).toBeLessThanOrEqual(1);
    a.root.unmount();
    a.host.remove();

    // another component, in pixels, at another size: read the file into its space
    SPACE = "pixels";
    K = 1;
    const b = mount({ containerWidth: 250 });
    await ready(b);
    const read = readImageDocument(json, b.layouts.at(-1)!.space);
    expect(read.rescaled).toBe(true);
    expect(read.aspectMismatch).toBe(false);
    b.rerender({ shapes: read.shapes });
    await nextFrames();
    expectRedRectAligned(canvasOf(b)!);
  });
});

describe("ImageAnnotation: hit areas are constant on screen", () => {
  it("a thin mark on a small display is selected by a click a few CSS pixels from it", async () => {
    // 100 px wide: 0.1 px per unit, the 2-unit stroke is 0.2 px (1 px with the floor)
    const h = mount({ containerWidth: 100, shapes: [outline(2)] });
    const canvas = await ready(h);
    const controller = h.controllerRef.current!;
    // the rect's left edge is at 25 CSS px, its middle at y 25: click 3 px beside it
    await userEvent.click(canvas, { position: { x: 28, y: 25 } } as PositionedClick);
    await nextFrames();
    expect(controller.getSelectedIds()).toEqual(["o"]);
    // far from it: nothing
    await userEvent.click(canvas, { position: { x: 85, y: 70 } } as PositionedClick);
    await nextFrames();
    expect(controller.getSelectedIds()).toEqual([]);
  });

  it("the same click distance works at a large size too (the tolerance is in CSS pixels)", async () => {
    const h = mount({ containerWidth: 700, shapes: [outline(2)] });
    const canvas = await ready(h);
    const controller = h.controllerRef.current!;
    // the rect's left edge is at 175 CSS px, its middle at y 175: click 3 px beside it
    await userEvent.click(canvas, { position: { x: 178, y: 175 } } as PositionedClick);
    await nextFrames();
    expect(controller.getSelectedIds()).toEqual(["o"]);
    // 20 CSS px away is a miss
    await userEvent.click(canvas, { position: { x: 195, y: 175 } } as PositionedClick);
    await nextFrames();
    expect(controller.getSelectedIds()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Server-rendered markup that is hydrated after the image settled
// ---------------------------------------------------------------------------

/**
 * Server-render the component, let the browser settle the `<img>` (its load or
 * error event fires with nobody listening), then hydrate: React attaches its
 * handlers to an image that is already complete.
 */
async function hydrateSettled(src: string, alt: string) {
  const errors: number[] = [];
  const loads: Array<{ width: number; height: number }> = [];
  const element = (
    <ImageAnnotation
      src={src}
      alt={alt}
      onError={() => errors.push(1)}
      onLoad={(size) => loads.push(size)}
    />
  );
  const host = document.createElement("div");
  host.style.width = "300px";
  host.innerHTML = renderToString(element);
  document.body.appendChild(host);
  const img = host.querySelector("img") as HTMLImageElement;
  await until(() => img.complete);
  await new Promise((resolve) => setTimeout(resolve, 100)); // the event has fired, unheard
  const root = hydrateRoot(host, element);
  return {
    host,
    errors,
    loads,
    cleanup: () => {
      root.unmount();
      host.remove();
    },
  };
}

describe("ImageAnnotation: hydration after the image settled", () => {
  it("a broken image that failed before hydration is an error: onError, the alt text, no layer", async () => {
    const h = await hydrateSettled("data:image/png;base64,AAAA", "Broken before hydration");
    try {
      await until(() => h.errors.length > 0);
      await nextFrames();
      expect(h.errors).toHaveLength(1);
      expect(h.host.querySelector("canvas")).toBeNull();
      expect(h.host.querySelector("img")).toBeNull();
      expect(h.host.querySelector("[data-doodl-image-error]")?.textContent).toBe(
        "Broken before hydration",
      );
    } finally {
      h.cleanup();
    }
  });

  it("a good image that loaded before hydration gets its layer", async () => {
    const h = await hydrateSettled(SRC, "Good before hydration");
    try {
      await until(() => h.host.querySelector("canvas"));
      expect(h.loads).toEqual([{ width: NAT_W, height: NAT_H }]);
      expect(h.errors).toHaveLength(0);
    } finally {
      h.cleanup();
    }
  });

  it("a sizeless SVG that loaded before hydration is not an error", async () => {
    const svg =
      "data:image/svg+xml;utf8," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="100%" height="100%" fill="#9cf"/></svg>',
      );
    // Chromium sizes this one itself, so there is a real natural size and no error either way
    const h = await hydrateSettled(svg, "Svg before hydration");
    try {
      await until(() => h.host.querySelector("canvas"));
      expect(h.errors).toHaveLength(0);
    } finally {
      h.cleanup();
    }
  });
});
