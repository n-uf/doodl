/**
 * `PageAnnotationController.updateShape` and `updateShapes` on a mounted
 * `PageAnnotationLayer` (real Chromium): several marks restyled as ONE undo
 * step, with the selection kept and `shapesChange` fired once. Also the same
 * through the core instance that `<Doodl>`'s ref gives (`updateShapes`).
 */

import {
  DEFAULT_SHAPE_STYLE,
  registerBuiltinShapes,
  type DrawShape,
  type TextShape,
  createTextShape,
  DEFAULT_TEXT_STYLE,
} from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:600px;height:400px";
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

type Rect = DrawShape & { x: number; y: number; width: number; height: number };

const rect = (id: string, x: number): Rect =>
  ({
    id,
    type: "rect",
    x,
    y: 40,
    width: 50,
    height: 40,
    style: { ...DEFAULT_SHAPE_STYLE, fill: "#0000ff" },
  }) as unknown as Rect;

/** `DrawShape` has no geometry fields: a patch of `x` is passed through this */
const p = (o: object): Partial<DrawShape> => o as Partial<DrawShape>;

const fillOf = (s: DrawShape | undefined): string | undefined => s?.style.fill;

// ---------------------------------------------------------------------------
// PageAnnotationLayer
// ---------------------------------------------------------------------------

const seen = {
  shapes: [] as DrawShape[],
  controller: null as PageAnnotationController | null,
};

function LayerHarness(props: { initial: DrawShape[] }): React.ReactElement {
  const [shapes, setShapes] = useState<DrawShape[]>(props.initial);
  seen.shapes = shapes;
  return (
    <div style={{ position: "relative", width: 600, height: 400 }}>
      <PageAnnotationLayer
        pageWidth={400}
        pageHeight={200}
        scale={1}
        tool="select"
        shapes={shapes}
        onShapesChange={setShapes}
        controllerRef={{
          get current() {
            return seen.controller;
          },
          set current(c) {
            seen.controller = c;
          },
        }}
      />
    </div>
  );
}

async function mountLayer(initial: DrawShape[]): Promise<PageAnnotationController> {
  seen.shapes = [];
  seen.controller = null;
  flushSync(() => root.render(<LayerHarness initial={initial} />));
  await nextFrames(4);
  return seen.controller!;
}

describe("PageAnnotationController.updateShapes on a PDF page", () => {
  it("restyles three marks as one undo step, keeps the selection, fires shapesChange once", async () => {
    const c = await mountLayer([rect("a", 10), rect("b", 100), rect("c", 200)]);
    c.select(["a", "b"]);
    expect(c.getSelectedIds().sort()).toStrictEqual(["a", "b"]);
    expect(c.canUndo()).toBe(false);

    const onShapes = vi.fn();
    const onSelection = vi.fn();
    c.on("shapesChange", onShapes);
    c.on("selectionChange", onSelection);

    const red = { ...DEFAULT_SHAPE_STYLE, fill: "#ff0000" };
    c.updateShapes(["a", "b", "c"].map((id) => ({ id, updates: { style: red } })));
    await nextFrames(2);

    expect(onShapes).toHaveBeenCalledTimes(1);
    expect(onSelection).not.toHaveBeenCalled();
    expect(c.getSelectedIds().sort()).toStrictEqual(["a", "b"]);
    expect(c.getShapes().map(fillOf)).toStrictEqual(["#ff0000", "#ff0000", "#ff0000"]);
    // the host got it too
    expect(seen.shapes.map(fillOf)).toStrictEqual(["#ff0000", "#ff0000", "#ff0000"]);

    // one undo restores all three, and there was only one step
    expect(c.canUndo()).toBe(true);
    expect(c.undo()).toBe(true);
    expect(c.getShapes().map(fillOf)).toStrictEqual(["#0000ff", "#0000ff", "#0000ff"]);
    expect(c.canUndo()).toBe(false);
    expect(c.canRedo()).toBe(true);
    c.redo();
    expect(c.getShapes().map(fillOf)).toStrictEqual(["#ff0000", "#ff0000", "#ff0000"]);
  });

  it("updateShape: one step, selection kept, the page's shapes follow", async () => {
    const c = await mountLayer([rect("a", 10), rect("b", 100)]);
    c.select(["b"]);
    c.updateShape("b", p({ x: 150 }));
    await nextFrames(2);
    expect(c.getSelectedIds()).toStrictEqual(["b"]);
    expect((c.getShapes()[1] as Rect).x).toBe(150);
    expect((seen.shapes[1] as Rect).x).toBe(150);
    c.undo();
    expect((c.getShapes()[1] as Rect).x).toBe(100);
    expect(c.canUndo()).toBe(false);
  });

  it("the bounds policy applies to an edit that moves a mark off the page", async () => {
    const c = await mountLayer([rect("a", 10)]);
    c.updateShape("a", p({ x: 800 })); // 50 wide on a 400 wide page
    await nextFrames(2);
    expect((c.getShapes()[0] as Rect).x).toBe(350);
    c.undo();
    expect((c.getShapes()[0] as Rect).x).toBe(10);
  });

  it("an edit that only restyles leaves a mark past the edge where it is", async () => {
    // (a stored mark may sit past the edge: loading never applies the policy)
    const c = await mountLayer([rect("a", 380)]); // reaches x = 430 on a 400 page
    c.updateShape("a", { style: { ...DEFAULT_SHAPE_STYLE, fill: "#ff0000" } });
    await nextFrames(2);
    expect((c.getShapes()[0] as Rect).x).toBe(380);
    expect(fillOf(c.getShapes()[0])).toBe("#ff0000");
  });

  it("an unknown id, or a patch that changes nothing, is no step and fires nothing", async () => {
    const c = await mountLayer([rect("a", 10)]);
    const onShapes = vi.fn();
    c.on("shapesChange", onShapes);
    c.updateShapes([
      { id: "nope", updates: p({ x: 5 }) },
      { id: "a", updates: p({ x: 10 }) },
    ]);
    await nextFrames(2);
    expect(onShapes).not.toHaveBeenCalled();
    expect(c.canUndo()).toBe(false);
  });

  it("a text restyled together with a mark: one step", async () => {
    const text: TextShape = {
      ...createTextShape("hello", 20, 120, {
        fontSize: 20,
        fontFamily: "monospace",
        style: { ...DEFAULT_TEXT_STYLE, fill: "#000000" },
      }),
      id: "t",
    };
    const c = await mountLayer([rect("a", 10), text]);
    c.updateShapes([
      { id: "a", updates: { style: { ...DEFAULT_SHAPE_STYLE, fill: "#00ff00" } } },
      { id: "t", updates: p({ fontSize: 26 }) },
    ]);
    await nextFrames(2);
    expect((c.getShapes()[1] as TextShape).fontSize).toBe(26);
    c.undo();
    expect((c.getShapes()[1] as TextShape).fontSize).toBe(20);
    expect(fillOf(c.getShapes()[0])).toBe("#0000ff");
    expect(c.canUndo()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// <Doodl>: the core instance on its ref
// ---------------------------------------------------------------------------

describe("<Doodl>: updateShapes on the instance its ref gives", () => {
  it("three marks, one undo step, selection kept", async () => {
    const ref = React.createRef<DoodlRef>();
    flushSync(() =>
      root.render(
        <Doodl
          ref={ref}
          width={400}
          height={200}
          initialTool="select"
          initialShapes={[rect("a", 10), rect("b", 100), rect("c", 200)]}
        />
      )
    );
    await nextFrames(4);
    const d = ref.current!.doodl!;
    d.select(["a", "c"]);
    const red = { ...DEFAULT_SHAPE_STYLE, fill: "#ff0000" };
    d.updateShapes(["a", "b", "c"].map((id) => ({ id, updates: { style: red } })));
    await nextFrames(2);
    expect(d.getSelectedIds().sort()).toStrictEqual(["a", "c"]);
    expect(d.getShapes().map(fillOf)).toStrictEqual(["#ff0000", "#ff0000", "#ff0000"]);
    d.undo();
    expect(d.getShapes().map(fillOf)).toStrictEqual(["#0000ff", "#0000ff", "#0000ff"]);
    expect(d.canUndo()).toBe(false);
  });
});
