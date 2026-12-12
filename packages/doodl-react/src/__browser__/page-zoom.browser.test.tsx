/**
 * A zoom (a change of `scale`) keeps the page layer's engine: the canvas is
 * resized in place, so the selection (ids and handles) and the undo history
 * stay, and pages at different scales do not touch each other (real Chromium,
 * `PageAnnotationLayer`).
 *
 * Handles are looked for on the canvas itself: they are drawn with an opaque
 * white fill and nothing else on the page is white (the marks are red, the
 * rest of the canvas is transparent).
 */

import { userEvent } from "@vitest/browser/context";
import { registerBuiltinShapes, type DrawShape, type DrawTool } from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const PAGE_W = 300;
const PAGE_H = 200;

interface Point {
  x: number;
  y: number;
}

// Vitest's userEvent forwards the options to Playwright (offsets inside the
// element); its public types leave them out. Pass fresh objects on each call.
type PositionedClick = Parameters<typeof userEvent.click>[1] & {
  position: Point;
};
type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2] & {
  sourcePosition: Point;
  targetPosition: Point;
};

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 40));
};

/** A red filled rect in page units: its fill is not white, so handles are the only white */
const redRect = (id: string, x: number, y: number, w: number, h: number): DrawShape =>
  ({
    id,
    type: "rect",
    x,
    y,
    width: w,
    height: h,
    style: { fill: "#ff0000", fillOpacity: 1, stroke: "#ff0000", strokeWidth: 2 },
  }) as unknown as DrawShape;

interface Harness {
  root: Root;
  host: HTMLDivElement;
  controllers: Array<React.MutableRefObject<PageAnnotationController | null>>;
  /** Every `onHistoryChange` call, per page. */
  history: Array<Array<{ canUndo: boolean; canRedo: boolean }>>;
  canvas(page: number): HTMLCanvasElement;
  rerender(next: { scales?: number[]; tool?: DrawTool }): void;
}

let harness: Harness | null = null;

function Page(props: {
  scale: number;
  tool: DrawTool;
  initial: DrawShape[];
  controllerRef: React.MutableRefObject<PageAnnotationController | null>;
  onHistory: (state: { canUndo: boolean; canRedo: boolean }) => void;
}): React.ReactElement {
  const [shapes, setShapes] = useState<DrawShape[]>(props.initial);
  return (
    <div
      style={{
        position: "relative",
        width: Math.round(PAGE_W * props.scale),
        height: Math.round(PAGE_H * props.scale),
        marginBottom: 20,
        background: "#fff",
      }}
    >
      <PageAnnotationLayer
        pageWidth={PAGE_W}
        pageHeight={PAGE_H}
        scale={props.scale}
        tool={props.tool}
        shapes={shapes}
        onShapesChange={setShapes}
        onHistoryChange={props.onHistory}
        controllerRef={props.controllerRef}
        style_={{ position: "absolute" }}
      />
    </div>
  );
}

async function mount(opts: {
  scales: number[];
  tool: DrawTool;
  initial?: DrawShape[][];
}): Promise<Harness> {
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:700px";
  document.body.appendChild(host);
  const root = createRoot(host);
  const controllers = opts.scales.map(() => ({
    current: null as PageAnnotationController | null,
  }));
  const history = opts.scales.map(
    () => [] as Array<{ canUndo: boolean; canRedo: boolean }>,
  );
  let state = { scales: opts.scales, tool: opts.tool };
  const render = (): void => {
    flushSync(() =>
      root.render(
        <>
          {state.scales.map((scale, i) => (
            <Page
              key={i}
              scale={scale}
              tool={state.tool}
              initial={opts.initial?.[i] ?? []}
              controllerRef={controllers[i]!}
              onHistory={(s) => history[i]!.push(s)}
            />
          ))}
        </>,
      ),
    );
  };
  render();
  harness = {
    root,
    host,
    controllers,
    history,
    canvas: (page) => host.querySelectorAll("canvas")[page]!,
    rerender: (next) => {
      state = { ...state, ...next };
      render();
    },
  };
  const deadline = Date.now() + 5000;
  while (
    !controllers.every(
      (c) => c.current?.getCanvas() && c.current.getTool() === opts.tool,
    )
  ) {
    if (Date.now() > deadline) throw new Error("layers did not come up");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await nextFrames();
  return harness;
}

afterEach(() => {
  if (harness) {
    harness.root.unmount();
    harness.host.remove();
    harness = null;
  }
});

/** The engine inside a controller (a test peeks; the public API has no handle). */
const engineOf = (c: PageAnnotationController): unknown =>
  (c as unknown as { _doodl: unknown })._doodl;

/** Opaque white pixels on the canvas: the selection handles' fill. */
function handlePixels(canvas: HTMLCanvasElement): number {
  const { data } = canvas
    .getContext("2d")!
    .getImageData(0, 0, canvas.width, canvas.height);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]! > 250 && data[i + 1]! > 250 && data[i + 2]! > 250 && data[i + 3]! > 250) {
      n++;
    }
  }
  return n;
}

async function drag(canvas: HTMLCanvasElement, from: Point, to: Point): Promise<void> {
  await userEvent.dragAndDrop(canvas, canvas, {
    sourcePosition: { x: from.x, y: from.y },
    targetPosition: { x: to.x, y: to.y },
  } as PositionedDrag);
  await nextFrames();
}

async function click(canvas: HTMLCanvasElement, at: Point): Promise<void> {
  await userEvent.click(canvas, { position: { x: at.x, y: at.y } } as PositionedClick);
  await nextFrames();
}

describe("PageAnnotationLayer: a zoom keeps the selection", () => {
  it("handles stay drawn and the selected ids are unchanged, on the same engine and canvas", async () => {
    const h = await mount({
      scales: [1],
      tool: "select",
      initial: [[redRect("a", 60, 50, 120, 80), redRect("b", 200, 20, 50, 40)]],
    });
    const controller = h.controllers[0]!.current!;
    await click(h.canvas(0), { x: 120, y: 90 });
    expect(controller.getSelectedIds()).toEqual(["a"]);
    expect(handlePixels(h.canvas(0))).toBeGreaterThan(100);

    const engine = engineOf(controller);
    const canvas = h.canvas(0);

    for (const scale of [1.5, 2.5, 0.75, 1]) {
      h.rerender({ scales: [scale] });
      await nextFrames();
      expect(h.controllers[0]!.current).toBe(controller);
      expect(engineOf(controller)).toBe(engine);
      expect(h.canvas(0)).toBe(canvas);
      expect(controller.getSelectedIds()).toEqual(["a"]);
      expect(controller.getScale()).toBe(scale);
      // the buffer follows the scale (at the device ratio)
      const ratio = canvas.width / Math.round(PAGE_W * scale);
      expect(ratio).toBeGreaterThanOrEqual(1);
      expect(canvas.height).toBe(Math.round(Math.round(PAGE_H * scale) * ratio));
      expect(canvas.getBoundingClientRect().width).toBeCloseTo(
        Math.round(PAGE_W * scale),
        1,
      );
      // 8 handles of 9 x 9 CSS pixels, at any zoom
      expect(handlePixels(canvas)).toBeGreaterThan(100);
    }
  });

  it("the selection still works after a zoom: a click at the new scale selects another mark", async () => {
    const h = await mount({
      scales: [1],
      tool: "select",
      initial: [[redRect("a", 60, 50, 120, 80), redRect("b", 200, 20, 50, 40)]],
    });
    const controller = h.controllers[0]!.current!;
    await click(h.canvas(0), { x: 120, y: 90 });
    h.rerender({ scales: [2] });
    await nextFrames();
    expect(controller.getSelectedIds()).toEqual(["a"]);

    // mark "b" is at (200..250, 20..60) in page units: 2x on screen
    await click(h.canvas(0), { x: 450, y: 80 });
    expect(controller.getSelectedIds()).toEqual(["b"]);
  });
});

describe("PageAnnotationLayer: a zoom keeps the undo history", () => {
  it("draw, zoom, undo removes the drawing and redo restores it", async () => {
    const h = await mount({ scales: [1], tool: "rect" });
    const controller = h.controllers[0]!.current!;
    await drag(h.canvas(0), { x: 30, y: 30 }, { x: 130, y: 100 });
    expect(controller.getShapes()).toHaveLength(1);
    const drawn = JSON.stringify(controller.getShapes());
    expect(controller.canUndo()).toBe(true);
    expect(controller.canRedo()).toBe(false);

    h.rerender({ scales: [1.5] });
    await nextFrames();
    expect(controller.canUndo()).toBe(true);
    expect(controller.canRedo()).toBe(false);
    expect(JSON.stringify(controller.getShapes())).toBe(drawn);
    // no history event said otherwise on the way
    expect(h.history[0]!.every((s) => s.canUndo || !s.canRedo)).toBe(true);

    expect(controller.undo()).toBe(true);
    expect(controller.getShapes()).toHaveLength(0);
    expect(controller.canUndo()).toBe(false);
    expect(controller.canRedo()).toBe(true);

    // zoom again with the step undone: redo is kept too
    h.rerender({ scales: [0.75] });
    await nextFrames();
    expect(controller.canRedo()).toBe(true);
    expect(controller.redo()).toBe(true);
    expect(JSON.stringify(controller.getShapes())).toBe(drawn);
  });

  it("undo after a zoom restores the state before the zoom, at the new scale", async () => {
    const h = await mount({ scales: [1], tool: "rect" });
    const controller = h.controllers[0]!.current!;
    await drag(h.canvas(0), { x: 30, y: 30 }, { x: 130, y: 100 });
    const first = JSON.stringify(controller.getShapes());

    h.rerender({ scales: [2] });
    await nextFrames();
    // a second mark, drawn at 2x: (80..240, 60..200) on screen is (40..120, 30..100) in page units. It starts on
    // the first mark: while that is selected a press there moves it (`selectionAdjustingTools`)
    controller.select([]);
    await drag(h.canvas(0), { x: 80, y: 60 }, { x: 240, y: 200 });
    expect(controller.getShapes()).toHaveLength(2);
    const second = controller.getShapes()[1] as unknown as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    expect(second.x).toBeCloseTo(40, 0);
    expect(second.y).toBeCloseTo(30, 0);
    expect(second.width).toBeCloseTo(80, 0);
    expect(second.height).toBeCloseTo(70, 0);

    // the first undo takes the second mark; the first one is as it was drawn at 1x
    expect(controller.undo()).toBe(true);
    expect(controller.getShapes()).toHaveLength(1);
    expect(JSON.stringify(controller.getShapes())).toBe(first);
    // and it is drawn at 2x: red pixels at its screen place ((60..260, 60..200))
    const canvas = h.canvas(0);
    const ratio = canvas.width / Math.round(PAGE_W * 2);
    await nextFrames();
    const alphaAt = (x: number, y: number): number =>
      canvas
        .getContext("2d")!
        .getImageData(Math.round(x * ratio), Math.round(y * ratio), 1, 1).data[3]!;
    expect(alphaAt(160, 130)).toBeGreaterThan(0); // inside the mark at 2x (60..260), outside it at 1x
    expect(alphaAt(290, 130)).toBe(0);

    expect(controller.undo()).toBe(true);
    expect(controller.getShapes()).toHaveLength(0);
    expect(controller.canUndo()).toBe(false);
  });

  it("the history survives a size change that moves the canvas buffer (a device ratio of 2)", async () => {
    const real = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, get: () => 2 });
    try {
      const h = await mount({ scales: [1], tool: "rect" });
      const controller = h.controllers[0]!.current!;
      await drag(h.canvas(0), { x: 30, y: 30 }, { x: 130, y: 100 });
      h.rerender({ scales: [1.5] });
      await nextFrames();
      const canvas = h.canvas(0);
      expect(canvas.width).toBe(Math.round(PAGE_W * 1.5) * 2);
      expect(canvas.getBoundingClientRect().width).toBeCloseTo(Math.round(PAGE_W * 1.5), 1);
      expect(controller.canUndo()).toBe(true);
      expect(controller.undo()).toBe(true);
      expect(controller.getShapes()).toHaveLength(0);
    } finally {
      if (real) Object.defineProperty(window, "devicePixelRatio", real);
    }
  });
});

describe("PageAnnotationLayer: pages at different scales", () => {
  it("are independent: a zoom of one keeps its own selection and history and leaves the other alone", async () => {
    const h = await mount({
      scales: [1, 2],
      tool: "select",
      initial: [[redRect("a", 60, 50, 120, 80)], [redRect("b", 20, 20, 100, 60)]],
    });
    const [c1, c2] = [h.controllers[0]!.current!, h.controllers[1]!.current!];
    expect(c1).not.toBe(c2);
    await click(h.canvas(0), { x: 120, y: 90 });
    await click(h.canvas(1), { x: 140, y: 100 }); // (70, 50) in page units
    expect(c1.getSelectedIds()).toEqual(["a"]);
    expect(c2.getSelectedIds()).toEqual(["b"]);

    // draw on page 2 (rect tool), so it has history; page 1 has none
    h.rerender({ tool: "rect" });
    await nextFrames();
    await drag(h.canvas(1), { x: 300, y: 200 }, { x: 560, y: 380 });
    expect(c2.getShapes()).toHaveLength(2);
    expect(c2.canUndo()).toBe(true);
    expect(c1.canUndo()).toBe(false);
    const page2Canvas = h.canvas(1);
    const page2Size = page2Canvas.width;

    // zoom page 1 only
    h.rerender({ scales: [1.5, 2] });
    await nextFrames();
    expect(c1.getScale()).toBe(1.5);
    expect(c2.getScale()).toBe(2);
    expect(h.canvas(0).getBoundingClientRect().width).toBeCloseTo(450, 1);
    expect(h.canvas(1)).toBe(page2Canvas);
    expect(page2Canvas.width).toBe(page2Size);
    expect(c1.getSelectedIds()).toEqual(["a"]);
    expect(c1.getShapes()).toHaveLength(1);
    expect(c2.canUndo()).toBe(true);
    expect(c2.getShapes()).toHaveLength(2);

    // zoom page 2 only
    h.rerender({ scales: [1.5, 3] });
    await nextFrames();
    expect(c2.getScale()).toBe(3);
    expect(c1.getScale()).toBe(1.5);
    expect(c1.getSelectedIds()).toEqual(["a"]);
    expect(c2.canUndo()).toBe(true);

    // each page undoes its own history only
    expect(c2.undo()).toBe(true);
    expect(c2.getShapes()).toHaveLength(1);
    expect(c1.getShapes()).toHaveLength(1);
    expect(c1.canUndo()).toBe(false);
  });
});

/**
 * A page with a text layer of one positioned span (as pdf.js makes), at the
 * scale: the marker (text-highlight tool) reads the selection of it.
 */
function TextPage(props: {
  scale: number;
  controllerRef: React.MutableRefObject<PageAnnotationController | null>;
}): React.ReactElement {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  const { scale } = props;
  return (
    <div
      style={{
        position: "relative",
        width: Math.round(PAGE_W * scale),
        height: Math.round(PAGE_H * scale),
        background: "#fff",
      }}
    >
      <div
        ref={setLayer}
        className="textLayer"
        data-testid="text-layer"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: Math.round(PAGE_W * scale),
          height: Math.round(PAGE_H * scale),
        }}
      >
        <span
          style={{
            position: "absolute",
            left: 20 * scale,
            top: 60 * scale,
            fontSize: 20 * scale,
            fontFamily: "monospace",
            whiteSpace: "pre",
            color: "#000",
          }}
        >
          Hello zoomed world
        </span>
      </div>
      <PageAnnotationLayer
        pageWidth={PAGE_W}
        pageHeight={PAGE_H}
        scale={scale}
        tool="text-highlight"
        shapes={shapes}
        onShapesChange={setShapes}
        textLayerElement={layer}
        controllerRef={props.controllerRef}
        style_={{ position: "absolute" }}
      />
    </div>
  );
}

describe("PageAnnotationLayer: the text marker after a zoom", () => {
  /** The gesture the marker listens for: mouse-down on the text layer, a selection in it, mouse-up. */
  async function markText(host: HTMLElement): Promise<void> {
    const span = host.querySelector<HTMLElement>("[data-testid=text-layer] span")!;
    const r = span.getBoundingClientRect();
    const at = { bubbles: true, clientX: r.left + 2, clientY: r.top + r.height / 2 };
    span.dispatchEvent(new MouseEvent("mousedown", at));
    const range = document.createRange();
    range.selectNodeContents(span);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    span.dispatchEvent(new MouseEvent("mouseup", { ...at, clientX: r.right - 2 }));
    await nextFrames(4);
    selection.removeAllRanges();
  }

  const highlights = (c: PageAnnotationController): DrawShape[] =>
    c.getShapes().filter((s) => s.type === "text-highlight");

  const extent = (shape: DrawShape): { left: number; right: number } => {
    const rects = (shape as unknown as { rects: Array<{ x: number; width: number }> }).rects;
    return {
      left: Math.min(...rects.map((r) => r.x)),
      right: Math.max(...rects.map((r) => r.x + r.width)),
    };
  };

  it("marks text at the new scale, in page units, and keeps the history", async () => {
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;left:0;top:0;width:700px";
    document.body.appendChild(host);
    const root = createRoot(host);
    const ref = { current: null as PageAnnotationController | null };
    try {
      flushSync(() => root.render(<TextPage scale={1} controllerRef={ref} />));
      await nextFrames(4);
      const controller = ref.current!;
      await markText(host);
      expect(highlights(controller)).toHaveLength(1);
      const before = extent(highlights(controller)[0]!);
      expect(before.right - before.left).toBeGreaterThan(100);

      flushSync(() => root.render(<TextPage scale={2} controllerRef={ref} />));
      await nextFrames(4);
      expect(ref.current).toBe(controller);
      expect(highlights(controller)).toHaveLength(1);
      expect(controller.canUndo()).toBe(true);

      // the same text marked again at 2x: the same page units (not doubled)
      await markText(host);
      const marks = highlights(controller);
      expect(marks.length).toBeGreaterThanOrEqual(1);
      const all = marks.map(extent);
      const left = Math.min(...all.map((e) => e.left));
      const right = Math.max(...all.map((e) => e.right));
      expect(left).toBeCloseTo(before.left, 0);
      expect(right).toBeGreaterThan(before.right - 3);
      expect(right).toBeLessThan(before.right + 3);

      // the history is the marker's own steps: undo takes them back one by one
      expect(controller.undo()).toBe(true);
      expect(controller.canUndo()).toBe(true);
    } finally {
      root.unmount();
      host.remove();
    }
  });
});
