/**
 * Two pages sharing one document (page-aware rework, S0 repro and S3 bindings).
 *
 * The fixture wires two `PageAnnotationLayer`s the way pdf-n-uf will: one
 * `AnnotationDocumentProvider` around the page column and the document root on
 * the element that contains the pages. A1-A5 are the bugs of the old
 * one-engine-per-page design (selection, Delete, Ctrl+Z, zoom, move + undo); the
 * document fixes them, so their assertions run plainly. The checks after them are
 * the design's browser checks: undo order across pages, zoom keeps undo and
 * selection, unmount then undo, keys ignored outside the root, a drag from page 1
 * into page 2 clamped to page 1, and the layer without a provider.
 *
 * Input is real pointer and keyboard input through Vitest browser's
 * `userEvent` (Playwright). Assertions go through the public API: the
 * controller getters, the document, and `onShapesChange` notifications.
 */

import { userEvent } from "@vitest/browser/context";
import type { DrawShape, DrawTool, ShapesChangeMeta } from "@n-uf/doodl";
import React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AnnotationDocumentProvider,
  useAnnotationDocument,
  useAnnotationDocumentRoot,
} from "../document-annotation";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";
import {
  mountTwoPageFixture,
  type MountedFixture,
  type PageNumber,
} from "./two-page-fixture";

interface Point {
  x: number;
  y: number;
}

interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Vitest's userEvent forwards the options to Playwright, whose `position` and
// `sourcePosition`/`targetPosition` are offsets inside the element. The
// public types of these options are empty, hence the casts. Vitest rescales
// the position objects it is given in place (iframe scale), so every call must
// pass fresh copies, never the shared constants below.
type PositionedClick = Parameters<typeof userEvent.click>[1] & {
  position: Point;
};
type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2] & {
  sourcePosition: Point;
  targetPosition: Point;
};

const fixture: { current: MountedFixture | null } = { current: null };

function fx(): MountedFixture {
  if (!fixture.current) throw new Error("fixture is not mounted");
  return fixture.current;
}

/** Let React effects and pending canvas work settle. */
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 30));

/** Drag with the current tool on one page, in page units (scale 1). */
async function drag(page: PageNumber, from: Point, to: Point): Promise<void> {
  const canvas = fx().canvas(page);
  await userEvent.dragAndDrop(canvas, canvas, {
    sourcePosition: { x: from.x, y: from.y },
    targetPosition: { x: to.x, y: to.y },
  } as PositionedDrag);
  await settle();
}

async function click(page: PageNumber, at: Point): Promise<void> {
  await userEvent.click(fx().canvas(page), {
    position: { x: at.x, y: at.y },
  } as PositionedClick);
  await settle();
}

/** Draw a rect with the rect tool; the engine selects the new mark. */
async function drawRect(
  page: PageNumber,
  from: Point,
  to: Point,
): Promise<void> {
  await drag(page, from, to);
}

async function pressDelete(): Promise<void> {
  await userEvent.keyboard("{Delete}");
  await settle();
}

async function pressUndo(): Promise<void> {
  await userEvent.keyboard("{Control>}z{/Control}");
  await settle();
}

async function pressRedo(): Promise<void> {
  await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  await settle();
}

const shapesOf = (page: PageNumber): DrawShape[] =>
  fx().controller(page).getShapes();
const selectedOf = (page: PageNumber): string[] =>
  fx().controller(page).getSelectedIds();
const rectOf = (page: PageNumber): RectLike =>
  shapesOf(page)[0] as unknown as RectLike;

const RECT_1 = { from: { x: 30, y: 30 }, to: { x: 130, y: 100 } };
const RECT_2 = { from: { x: 50, y: 60 }, to: { x: 200, y: 150 } };
const inside = (r: { from: Point; to: Point }): Point => ({
  x: (r.from.x + r.to.x) / 2,
  y: (r.from.y + r.to.y) / 2,
});

beforeEach(async () => {
  fixture.current = await mountTwoPageFixture({ scale: 1, tool: "rect" });
});

afterEach(() => {
  fixture.current?.unmount();
  fixture.current = null;
});

describe("harness sanity (must pass today)", () => {
  it("draws a rect on page 1 in page units and leaves page 2 empty", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);

    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(0);
    const rect = rectOf(1);
    expect(rect.x).toBeCloseTo(30, 0);
    expect(rect.y).toBeCloseTo(30, 0);
    expect(rect.width).toBeCloseTo(100, 0);
    expect(rect.height).toBeCloseTo(70, 0);
    // the host hears about it through onShapesChange
    const last = fx()
      .log.filter((e) => e.page === 1)
      .at(-1);
    expect(last?.shapes).toHaveLength(1);
  });

  it("draws on the page that was dragged, not the other one", async () => {
    await drawRect(2, RECT_2.from, RECT_2.to);

    expect(shapesOf(1)).toHaveLength(0);
    expect(shapesOf(2)).toHaveLength(1);
  });

  it("selects a page 2 mark by click and moves it by a drag with the select tool", async () => {
    await drawRect(2, RECT_2.from, RECT_2.to);
    await fx().update({ tool: "select" });
    await click(2, inside(RECT_2));
    expect(selectedOf(2)).toHaveLength(1);

    const before = { ...rectOf(2) };
    const mid = inside(RECT_2);
    await drag(2, mid, { x: mid.x + 50, y: mid.y + 20 });

    expect(shapesOf(2)).toHaveLength(1);
    expect(shapesOf(1)).toHaveLength(0);
    expect(rectOf(2).x).toBeCloseTo(before.x + 50, 0);
    expect(rectOf(2).y).toBeCloseTo(before.y + 20, 0);
  });

  it("moves an already-selected mark by a drag with no click first", async () => {
    // The path A5 uses: the new mark is selected by drawing it.
    await drawRect(1, RECT_1.from, RECT_1.to);
    await fx().update({ tool: "select" });
    expect(selectedOf(1)).toHaveLength(1);

    const before = { ...rectOf(1) };
    const mid = inside(RECT_1);
    await drag(1, mid, { x: mid.x + 50, y: mid.y + 20 });

    expect(shapesOf(1)).toHaveLength(1);
    expect(rectOf(1).x).toBeCloseTo(before.x + 50, 0);
    expect(rectOf(1).y).toBeCloseTo(before.y + 20, 0);
  });

  it("keeps the shape after a zoom to 1.5 and draws on page 2 in page units", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    const before = { ...rectOf(1) };

    await fx().update({ scale: 1.5 });

    expect(shapesOf(1)).toHaveLength(1);
    expect(rectOf(1).x).toBeCloseTo(before.x, 0);
    expect(rectOf(1).width).toBeCloseTo(before.width, 0);
    // pointer offsets are CSS pixels, 1.5 per page unit
    const css = (p: Point): Point => ({ x: p.x * 1.5, y: p.y * 1.5 });
    await drawRect(2, css(RECT_2.from), css(RECT_2.to));

    expect(shapesOf(2)).toHaveLength(1);
    const rect = rectOf(2);
    expect(rect.x).toBeCloseTo(RECT_2.from.x, 0);
    expect(rect.y).toBeCloseTo(RECT_2.from.y, 0);
    expect(rect.width).toBeCloseTo(RECT_2.to.x - RECT_2.from.x, 0);
    expect(rect.height).toBeCloseTo(RECT_2.to.y - RECT_2.from.y, 0);
  });

  it("Delete on a single page removes the selected mark", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await pressDelete();

    expect(shapesOf(1)).toHaveLength(0);
  });

  it("Ctrl+Z on a single page undoes the one step", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await pressUndo();

    expect(shapesOf(1)).toHaveLength(0);
  });
});

describe("two pages sharing one document: the old per-page-engine bugs", () => {
  // A1: selection used to be per page engine, so both marks stayed selected.
  it("A1: drawing a rect on each page leaves exactly one mark selected", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await drawRect(2, RECT_2.from, RECT_2.to);

    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(1);
    expect(selectedOf(2)).toHaveLength(1);
    expect(selectedOf(1)).toEqual([]);
    expect(selectedOf(1).length + selectedOf(2).length).toBe(1);
  });

  // A2: every engine used to handle Delete from window.
  it("A2: Delete with the page 2 mark selected removes only that mark", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await drawRect(2, RECT_2.from, RECT_2.to);
    await fx().update({ tool: "select" });
    await click(2, inside(RECT_2));
    expect(selectedOf(2)).toHaveLength(1);

    await pressDelete();

    expect(shapesOf(2)).toHaveLength(0);
    expect(shapesOf(1)).toHaveLength(1);
  });

  // A3: every engine used to have its own history and listen to Ctrl+Z on window.
  it("A3: one Ctrl+Z undoes one step, not one per page", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await drawRect(2, RECT_2.from, RECT_2.to);
    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(1);

    await pressUndo();

    // The latest step (the page 2 rect) is undone, the page 1 rect stays.
    expect(shapesOf(2)).toHaveLength(0);
    expect(shapesOf(1)).toHaveLength(1);
  });

  // A4: a scale change used to re-attach the engine (new Doodl instance), which
  // dropped its history and its selection.
  it("A4: a scale (zoom) change keeps undo history and selection", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    expect(fx().controller(1).canUndo()).toBe(true);
    expect(selectedOf(1)).toHaveLength(1);

    await fx().update({ scale: 1.5 });

    expect(shapesOf(1)).toHaveLength(1);
    expect(fx().controller(1).canUndo()).toBe(true);
    expect(selectedOf(1)).toHaveLength(1);
  });

  // A5: a move was not a history step, so undo popped the draw step instead.
  it("A5: a move then Ctrl+Z moves the mark back instead of removing it", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await fx().update({ tool: "select" });
    const original = { ...rectOf(1) };
    const mid = inside(RECT_1);
    await drag(1, mid, { x: mid.x + 50, y: mid.y + 20 });
    expect(rectOf(1).x).toBeCloseTo(original.x + 50, 0);
    expect(rectOf(1).y).toBeCloseTo(original.y + 20, 0);

    await pressUndo();

    expect(shapesOf(1)).toHaveLength(1);
    expect(rectOf(1).x).toBeCloseTo(original.x, 0);
    expect(rectOf(1).y).toBeCloseTo(original.y, 0);
  });
});

describe("two pages sharing one document: the design's browser checks", () => {
  it("a press on a page moves focus into the document root", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);

    expect(document.activeElement).toBe(fx().root());
  });

  it("clicking a mark selects only it, clicking the gap clears the selection", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await drawRect(2, RECT_2.from, RECT_2.to);
    await fx().update({ tool: "select" });

    await click(1, inside(RECT_1));
    expect(selectedOf(1)).toHaveLength(1);
    expect(selectedOf(2)).toEqual([]);
    expect(fx().doc.getSelection().ids).toHaveLength(1);

    // the padding of the root is the gap outside every page
    await userEvent.click(fx().root(), { position: { x: 5, y: 5 } } as PositionedClick);
    await settle();
    expect(fx().doc.getSelection().ids).toHaveLength(0);
  });

  it("Shift-select a mark on each page, Delete removes both, one Ctrl+Z restores both", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await drawRect(2, RECT_2.from, RECT_2.to);
    await fx().update({ tool: "select" });
    await click(1, inside(RECT_1));
    const c2 = fx().canvas(2);
    await userEvent.keyboard("{Shift>}");
    await userEvent.click(c2, { position: { ...inside(RECT_2) } } as PositionedClick);
    await userEvent.keyboard("{/Shift}");
    await settle();
    expect(fx().doc.getSelection().ids).toHaveLength(2);

    await pressDelete();
    expect(shapesOf(1)).toHaveLength(0);
    expect(shapesOf(2)).toHaveLength(0);

    await pressUndo();
    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(1);
  });

  it("undo order across pages: move, then the page 2 rect, then the page 1 rect, one step per key", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    await drawRect(2, RECT_2.from, RECT_2.to);
    const original = { ...rectOf(1) };
    await fx().update({ tool: "select" });
    const mid = inside(RECT_1);
    await drag(1, mid, { x: mid.x + 40, y: mid.y + 10 });
    expect(rectOf(1).x).toBeCloseTo(original.x + 40, 0);

    // 1st undo reverts the move only
    await pressUndo();
    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(1);
    expect(rectOf(1).x).toBeCloseTo(original.x, 0);

    // 2nd undo removes the page 2 rect
    await pressUndo();
    expect(shapesOf(2)).toHaveLength(0);
    expect(shapesOf(1)).toHaveLength(1);

    // 3rd undo removes the page 1 rect
    await pressUndo();
    expect(shapesOf(1)).toHaveLength(0);
    expect(fx().doc.canUndo()).toBe(false);

    // and redo walks back in the same order, one step per key
    await pressRedo();
    expect(shapesOf(1)).toHaveLength(1);
    expect(shapesOf(2)).toHaveLength(0);
    await pressRedo();
    expect(shapesOf(2)).toHaveLength(1);
  });

  it("zoom resizes the page view in place: same canvas, buffer follows the size, undo and selection survive", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    const canvasBefore = fx().canvas(1);
    const viewsBefore = fx().doc.viewCount("1");

    await fx().update({ scale: 1.5 });

    expect(fx().canvas(1)).toBe(canvasBefore);
    expect(fx().doc.viewCount("1")).toBe(viewsBefore);
    const dpr = window.devicePixelRatio || 1;
    expect(canvasBefore.width).toBe(Math.round(450 * dpr));
    expect(canvasBefore.height).toBe(Math.round(300 * dpr));
    expect(selectedOf(1)).toHaveLength(1);

    await pressUndo();
    expect(shapesOf(1)).toHaveLength(0);
  });

  it("unmount page 1, Ctrl+Z: the document undoes it, the host hears page 1, remount shows it", async () => {
    await drawRect(2, RECT_2.from, RECT_2.to);
    await drawRect(1, RECT_1.from, RECT_1.to);
    expect(fx().doc.getPageShapes("1")).toHaveLength(1);

    await fx().update({ page1: false });
    expect(fx().doc.viewCount("1")).toBe(0);
    fx().root().focus();
    const heard = fx().log.length;

    await pressUndo();

    expect(fx().doc.getPageShapes("1")).toHaveLength(0);
    expect(fx().doc.getPageShapes("2")).toHaveLength(1);
    const events = fx().log.slice(heard);
    expect(events.map((e) => e.page)).toEqual([1]);
    expect(events[0]?.meta.origin).toBe("undo");
    expect(events[0]?.shapes).toHaveLength(0);

    await fx().update({ page1: true });
    expect(shapesOf(1)).toHaveLength(0);
    expect(fx().doc.viewCount("1")).toBe(1);

    // the remounted page takes part again
    fx().root().focus();
    await pressRedo();
    expect(shapesOf(1)).toHaveLength(1);
  });

  it("keys are ignored while an input outside the root has focus", async () => {
    await drawRect(1, RECT_1.from, RECT_1.to);
    expect(selectedOf(1)).toHaveLength(1);

    await userEvent.click(fx().outsideInput());
    expect(document.activeElement).toBe(fx().outsideInput());
    await userEvent.keyboard("{Backspace}{Delete}");
    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();

    expect(shapesOf(1)).toHaveLength(1);
    expect(fx().doc.canUndo()).toBe(true);
    // clicking outside the root keeps the selection (a toolbar can act on it)
    expect(selectedOf(1)).toHaveLength(1);
  });

  it("a drag-draw from page 1 into page 2 is clamped to page 1, also at devicePixelRatio 2", async () => {
    fixture.current?.unmount();
    fixture.current = null;
    Object.defineProperty(window, "devicePixelRatio", {
      value: 2,
      configurable: true,
    });
    try {
      fixture.current = await mountTwoPageFixture({ scale: 1, tool: "rect" });
      expect(fx().canvas(1).width).toBe(PAGE_PX_AT_DPR_2.width);

      const c1 = fx().canvas(1);
      const c2 = fx().canvas(2);
      await userEvent.dragAndDrop(c1, c2, {
        sourcePosition: { x: 100, y: 100 },
        targetPosition: { x: 250, y: 60 },
      } as PositionedDrag);
      await settle();

      expect(shapesOf(2)).toHaveLength(0);
      expect(shapesOf(1)).toHaveLength(1);
      const rect = rectOf(1);
      expect(rect.x).toBeCloseTo(100, 0);
      expect(rect.y).toBeCloseTo(100, 0);
      expect(rect.width).toBeCloseTo(150, 0);
      // ends at the bottom edge of page 1 (200 page units), not at 400
      expect(rect.y + rect.height).toBeCloseTo(200, 0);
    } finally {
      delete (window as { devicePixelRatio?: number }).devicePixelRatio;
    }
  });
});

const PAGE_PX_AT_DPR_2 = { width: 600, height: 400 };

interface LayerHarness {
  controller: { current: PageAnnotationController | null };
  changes: { shapes: DrawShape[]; meta?: ShapesChangeMeta }[];
  update(next: { scale?: number; tool?: DrawTool }): Promise<void>;
  canvas(): HTMLCanvasElement;
  unmount(): void;
}

/** One layer, with or without a provider, reporting through the layer's own `onShapesChange`. */
async function mountLayer(options: {
  provider: boolean;
  tool: DrawTool;
}): Promise<LayerHarness> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const controller: LayerHarness["controller"] = { current: null };
  const changes: LayerHarness["changes"] = [];
  let state = { scale: 1, tool: options.tool };

  function Layer(props: { scale: number; tool: DrawTool }): React.ReactElement {
    return (
      <div
        style={{
          position: "relative",
          width: Math.round(300 * props.scale),
          height: Math.round(200 * props.scale),
        }}
      >
        <PageAnnotationLayer
          pageId={options.provider ? 1 : undefined}
          pageWidth={300}
          pageHeight={200}
          scale={props.scale}
          tool={props.tool}
          controllerRef={controller}
          style_={{ position: "absolute" }}
          onShapesChange={(shapes, meta) => changes.push({ shapes, meta })}
        />
      </div>
    );
  }

  function WithProvider(props: { scale: number; tool: DrawTool }): React.ReactElement {
    const doc = useAnnotationDocument();
    const rootRef = useAnnotationDocumentRoot(doc);
    return (
      <AnnotationDocumentProvider document={doc}>
        <div ref={rootRef} style={{ padding: 20, width: "fit-content" }}>
          <Layer {...props} />
        </div>
      </AnnotationDocumentProvider>
    );
  }

  const render = (): void => {
    root.render(
      options.provider ? <WithProvider {...state} /> : <Layer {...state} />,
    );
  };
  const canvas = (): HTMLCanvasElement => {
    const c = host.querySelector("canvas");
    if (!c) throw new Error("no canvas");
    return c;
  };
  const ready = async (): Promise<void> => {
    const deadline = Date.now() + 5000;
    while (
      !(
        controller.current &&
        host.querySelector("canvas") &&
        controller.current.getTool() === state.tool &&
        controller.current.getScale() === state.scale
      )
    ) {
      if (Date.now() > deadline) throw new Error("layer: timed out waiting");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  render();
  await ready();
  return {
    controller,
    changes,
    canvas,
    update: async (next) => {
      state = { ...state, ...next };
      render();
      await ready();
      await new Promise((resolve) => setTimeout(resolve, 50));
    },
    unmount: () => {
      root.unmount();
      host.remove();
    },
  };
}

describe("a layer on its own", () => {
  let layer: LayerHarness | null = null;
  afterEach(() => {
    layer?.unmount();
    layer = null;
  });

  async function drawOn(l: LayerHarness, from: Point, to: Point): Promise<void> {
    await userEvent.dragAndDrop(l.canvas(), l.canvas(), {
      sourcePosition: { x: from.x, y: from.y },
      targetPosition: { x: to.x, y: to.y },
    } as PositionedDrag);
    await settle();
  }

  it("inside a provider, onShapesChange fires once per commit and carries the transaction id", async () => {
    layer = await mountLayer({ provider: true, tool: "rect" });
    await drawOn(layer, RECT_1.from, RECT_1.to);

    // one commit, one call (no calls for the pointer moves of the drag)
    expect(layer.changes).toHaveLength(1);
    const meta = layer.changes[0]?.meta;
    expect(meta?.origin).toBe("user");
    expect(typeof meta?.transactionId).toBe("number");

    await layer.update({ tool: "select" });
    const mid = inside(RECT_1);
    await drawOn(layer, mid, { x: mid.x + 30, y: mid.y + 10 });
    expect(layer.changes).toHaveLength(2);
    expect(layer.changes[1]?.meta?.transactionId).not.toBe(meta?.transactionId);
  });

  it("without a provider it keeps a private one-page document: window keys, zoom keeps history", async () => {
    layer = await mountLayer({ provider: false, tool: "rect" });
    const c = layer.controller.current as PageAnnotationController;
    await drawOn(layer, RECT_1.from, RECT_1.to);
    expect(c.getShapes()).toHaveLength(1);
    expect(c.getSelectedIds()).toHaveLength(1);
    const canvas = layer.canvas();

    await layer.update({ scale: 1.5 });
    expect(layer.canvas()).toBe(canvas);
    expect(c.canUndo()).toBe(true);
    expect(c.getSelectedIds()).toHaveLength(1);

    // keys on window, nothing focused
    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();
    expect(c.getShapes()).toHaveLength(0);
  });
});
