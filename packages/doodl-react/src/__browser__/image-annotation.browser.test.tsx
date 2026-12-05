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

import { userEvent } from "@vitest/browser/context";
import { registerBuiltinShapes, type DrawShape } from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ImageAnnotation,
  type ImageAnnotationProps,
} from "../image-annotation";
import type { PageAnnotationController } from "../page-annotation-controller";

registerBuiltinShapes();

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

/** A filled red rect, as stored (image pixels). */
const redRect = (x: number, y: number, width: number, height: number): DrawShape =>
  ({
    id: "red",
    type: "rect",
    x,
    y,
    width,
    height,
    style: { fill: "#ff0000", fillOpacity: 1, stroke: "#ff0000", strokeWidth: 2 },
  }) as unknown as DrawShape;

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
  log: DrawShape[][];
  errors: number[];
  loads: Array<{ width: number; height: number }>;
  controllerRef: React.MutableRefObject<PageAnnotationController | null>;
  rerender(next?: Partial<ImageAnnotationProps>): void;
  /** Resize the container the image fits. */
  setWidth(px: number): void;
}

let harness: Harness | null = null;

function Controlled(props: Partial<ImageAnnotationProps> & { log: DrawShape[][] }) {
  const { log, shapes: initial, ...rest } = props;
  const [shapes, setShapes] = useState<DrawShape[]>(initial ?? []);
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

function mount(
  initial: Partial<ImageAnnotationProps> & { containerWidth?: number } = {},
): Harness {
  const host = document.createElement("div");
  host.style.width = `${initial.containerWidth ?? 400}px`;
  document.body.appendChild(host);
  const root = createRoot(host);
  const log: DrawShape[][] = [];
  const errors: number[] = [];
  const loads: Array<{ width: number; height: number }> = [];
  const controllerRef: React.MutableRefObject<PageAnnotationController | null> = {
    current: null,
  };
  let props: Partial<ImageAnnotationProps> = { ...initial };
  delete (props as { containerWidth?: number }).containerWidth;

  const render = (): void => {
    flushSync(() =>
      root.render(
        <Controlled
          log={log}
          controllerRef={controllerRef}
          onError={() => errors.push(1)}
          onLoad={(size) => loads.push(size)}
          {...props}
        />,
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

describe("ImageAnnotation: marks in image pixels", () => {
  it("reports a mark drawn at scale 0.5 in image pixels (about twice the screen point)", async () => {
    const h = mount({ containerWidth: 200, tool: "rect" });
    const canvas = await ready(h);
    expect(canvas.getBoundingClientRect().width).toBeCloseTo(200, 1);

    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });

    expect(h.log.length).toBeGreaterThan(0);
    const shapes = h.log.at(-1)!;
    expect(shapes).toHaveLength(1);
    const r = rectOf(shapes[0]);
    expect(r.x).toBeCloseTo(40, 0);
    expect(r.y).toBeCloseTo(20, 0);
    expect(r.width).toBeCloseTo(160, 0);
    expect(r.height).toBeCloseTo(100, 0);
  });

  it("draws in image pixels at DPR 2 too, and the buffer is 2x the box", async () => {
    setDpr(2);
    const h = mount({ containerWidth: 200, tool: "rect" });
    const canvas = await ready(h);
    expect(canvas.width).toBe(400);
    expect(canvas.height).toBe(300);
    expectSameBox(h);

    await drag(h, { x: 20, y: 10 }, { x: 100, y: 60 });
    const r = rectOf(h.log.at(-1)![0]);
    expect(r.x).toBeCloseTo(40, 0);
    expect(r.y).toBeCloseTo(20, 0);
    expect(r.width).toBeCloseTo(160, 0);
    expect(r.height).toBeCloseTo(100, 0);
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
    expect(JSON.stringify(h.controllerRef.current?.getShapes())).toContain('"x":100');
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

    // and now draw on the larger image: screen point (250, 150) is image (200, 120)
    await drag(h, { x: 250, y: 150 }, { x: 375, y: 225 });
    const second = h.log.at(-1)!;
    expect(second).toHaveLength(2);
    const r = rectOf(second[1]);
    expect(r.x).toBeCloseTo(200, 0);
    expect(r.y).toBeCloseTo(120, 0);
    expect(r.width).toBeCloseTo(100, 0);
    expect(r.height).toBeCloseTo(60, 0);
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
    const r = rectOf(h.log.at(-1)![0]);
    expect(r.x).toBeCloseTo(40, 0);
    expect(r.y).toBeCloseTo(20, 0);
    expect(r.width).toBeCloseTo(120, 0);
    expect(r.height).toBeCloseTo(80, 0);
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
