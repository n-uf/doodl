/**
 * A PDF page's canvas is `Math.round(page * scale)` CSS pixels, so the engine's
 * bounds limit (`round(page * scale) / scale`) can be up to `0.5 / scale` page
 * units short of the page. Loading stored shapes must never move one (an A4
 * page is 595.276 wide and 841.89 high), and drawing and editing must still
 * keep marks on the page.
 *
 * Real Chromium; the page layer is mounted as a consumer mounts it (controlled
 * `shapes`, `onShapesChange` written back to host state).
 */

import { userEvent } from "@vitest/browser/context";
import {
  createRectShape,
  registerBuiltinShapes,
  type Doodl as DoodlInstance,
  type DrawShape,
} from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const PAGE_W = 595.276;
const PAGE_H = 841.89;

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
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

/** What the shape says about its place, nothing else. */
const placeOf = (shape: DrawShape | undefined): RectLike => {
  const { x, y, width, height } = rectOf(shape);
  return { x, y, width, height };
};

/** A mark whose right edge is the page's right edge. */
const rightEdgeRect = (): DrawShape =>
  createRectShape(PAGE_W - 120, 100, 120, 80) as DrawShape;
/** A mark whose bottom edge is the page's bottom edge. */
const bottomEdgeRect = (): DrawShape =>
  createRectShape(60, PAGE_H - 70, 90, 70) as DrawShape;
/** A mark that fills the corner of the page. */
const cornerRect = (): DrawShape =>
  createRectShape(PAGE_W - 40, PAGE_H - 40, 40, 40) as DrawShape;

/** The engine inside a controller (a test peeks; the public API has no handle). */
const engineOf = (controller: PageAnnotationController): DoodlInstance =>
  (controller as unknown as { _doodl: DoodlInstance })._doodl;

interface Harness {
  controllerRef: React.MutableRefObject<PageAnnotationController | null>;
  saved: DrawShape[][];
  host: HTMLDivElement;
  root: Root;
  canvas(): HTMLCanvasElement;
  rerender(next: { scale?: number; tool?: "rect" | "select" }): void;
}

let harness: Harness | null = null;

function Page(props: {
  scale: number;
  tool: "rect" | "select";
  initial: DrawShape[];
  controllerRef: React.MutableRefObject<PageAnnotationController | null>;
  saved: DrawShape[][];
}): React.ReactElement {
  const { scale, tool, initial, controllerRef, saved } = props;
  const [shapes, setShapes] = useState<DrawShape[]>(initial);
  return (
    <div
      style={{
        position: "relative",
        width: Math.round(PAGE_W * scale),
        height: Math.round(PAGE_H * scale),
      }}
    >
      <PageAnnotationLayer
        pageWidth={PAGE_W}
        pageHeight={PAGE_H}
        scale={scale}
        tool={tool}
        shapes={shapes}
        controllerRef={controllerRef}
        onShapesChange={(next) => {
          saved.push(next);
          setShapes(next);
        }}
      />
    </div>
  );
}

async function mountPage(
  scale: number,
  initial: DrawShape[],
  tool: "rect" | "select" = "rect",
): Promise<Harness> {
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0";
  document.body.appendChild(host);
  const root = createRoot(host);
  const controllerRef: Harness["controllerRef"] = { current: null };
  const saved: DrawShape[][] = [];
  let state = { scale, tool };
  const render = (): void =>
    flushSync(() =>
      root.render(
        <Page
          scale={state.scale}
          tool={state.tool}
          initial={initial}
          controllerRef={controllerRef}
          saved={saved}
        />,
      ),
    );
  render();
  await until(() => controllerRef.current && engineOf(controllerRef.current));
  await until(() => controllerRef.current?.getTool() === tool);
  await nextFrames();
  harness = {
    controllerRef,
    saved,
    host,
    root,
    canvas: () => {
      const canvas = host.querySelector("canvas");
      if (!canvas) throw new Error("no canvas");
      return canvas;
    },
    rerender: (next) => {
      state = { ...state, ...next };
      render();
    },
  };
  return harness;
}

type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2];

async function drag(
  h: Harness,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const canvas = h.canvas();
  await userEvent.dragAndDrop(canvas, canvas, {
    sourcePosition: { ...from },
    targetPosition: { ...to },
  } as PositionedDrag);
  await nextFrames();
}

beforeEach(() => {
  setDpr(1);
});

afterEach(() => {
  harness?.root.unmount();
  harness?.host.remove();
  harness = null;
  if (realDpr) Object.defineProperty(window, "devicePixelRatio", realDpr);
});

describe("a stored shape at the page edge", () => {
  for (const dpr of [1, 2]) {
    // 1.25 is a second scale where the limit falls short of A4's width (744 / 1.25 = 595.2)
    for (const scale of [1, 1.25, 1.5]) {
      it(`keeps its geometry after attach and after a write-back (scale ${scale}, DPR ${dpr})`, async () => {
        setDpr(dpr);
        const initial = [rightEdgeRect(), bottomEdgeRect(), cornerRect()];
        const before = initial.map(placeOf);
        const h = await mountPage(scale, initial);
        const controller = h.controllerRef.current!;
        const engine = engineOf(controller);

        // the canvas is the rounded size; at scale 1 its limit (595) is inside the page
        expect(h.canvas().style.width).toBe(`${Math.round(PAGE_W * scale)}px`);
        if (scale === 1) {
          expect(Math.round(PAGE_W * scale) / scale).toBeLessThan(PAGE_W);
        }

        // attach and sync: the engine holds what was stored
        expect(engine.getShapes().map(placeOf)).toEqual(before);
        expect(controller.getShapes().map(placeOf)).toEqual(before);
        // loading is not a change
        expect(h.saved).toHaveLength(0);

        // an edit that writes the whole list back: draw another mark
        await drag(h, { x: 20 * scale, y: 20 * scale }, { x: 90 * scale, y: 60 * scale });
        expect(h.saved.length).toBeGreaterThan(0);
        const last = h.saved[h.saved.length - 1]!;
        expect(last).toHaveLength(initial.length + 1);
        expect(last.slice(0, initial.length).map(placeOf)).toEqual(before);
        expect(engine.getShapes().slice(0, initial.length).map(placeOf)).toEqual(
          before,
        );

        // a zoom re-syncs the stored shapes: still unchanged
        h.rerender({ scale: scale * 2 });
        await until(() => controller.getScale() === scale * 2);
        await nextFrames();
        expect(engine.getShapes().slice(0, initial.length).map(placeOf)).toEqual(
          before,
        );
      });
    }
  }

  it("keeps its geometry when the host sets it through the controller", async () => {
    const h = await mountPage(1, []);
    const controller = h.controllerRef.current!;
    const stored = [rightEdgeRect(), bottomEdgeRect()];
    const before = stored.map(placeOf);
    controller.setShapes(stored);
    controller.addShape(cornerRect());
    expect(engineOf(controller).getShapes().slice(0, 2).map(placeOf)).toEqual(
      before,
    );
    expect(controller.getShapes().slice(0, 2).map(placeOf)).toEqual(before);
    // the policy is back on after loading
    expect(engineOf(controller).getBoundsPolicy()).toBe("constrain");
  });
});

describe("drawing and editing stay on the page", () => {
  // Scale 1 only: the browser's 800x900 viewport has no room for the page edge
  // at 1.5 and a pointer past the viewport is not delivered. DPR 1 only until
  // the core limits the bounds policy to the logical size at DPR above 1
  // (`core-bounds-dpr`); today it is twice as wide at DPR 2.
  for (const dpr of [1]) {
    for (const scale of [1]) {
      it(`a mark drawn past the page edge ends inside the page (scale ${scale}, DPR ${dpr})`, async () => {
        setDpr(dpr);
        const h = await mountPage(scale, []);
        const limitX = Math.round(PAGE_W * scale) / scale;
        const limitY = Math.round(PAGE_H * scale) / scale;

        await drag(
          h,
          { x: 400 * scale, y: 700 * scale },
          { x: 780 * scale, y: 890 * scale },
        );

        const shapes = h.controllerRef.current!.getShapes();
        expect(shapes).toHaveLength(1);
        const r = rectOf(shapes[0]);
        expect(r.x + r.width).toBeLessThanOrEqual(limitX + 1e-6);
        expect(r.y + r.height).toBeLessThanOrEqual(limitY + 1e-6);
        expect(r.x + r.width).toBeGreaterThan(PAGE_W - 1);
        expect(r.y + r.height).toBeGreaterThan(PAGE_H - 1);
      });

      it(`a mark dragged past the page edge is moved back onto the page (scale ${scale}, DPR ${dpr})`, async () => {
        setDpr(dpr);
        const h = await mountPage(scale, [], "rect");
        await drag(
          h,
          { x: 100 * scale, y: 100 * scale },
          { x: 180 * scale, y: 150 * scale },
        );
        h.rerender({ tool: "select" });
        await until(() => h.controllerRef.current?.getTool() === "select");
        await nextFrames();
        expect(h.controllerRef.current!.getSelectedIds()).toHaveLength(1);

        const limitX = Math.round(PAGE_W * scale) / scale;
        // grab the mark in its middle and pull it far to the right
        await drag(
          h,
          { x: 140 * scale, y: 125 * scale },
          { x: 785 * scale, y: 125 * scale },
        );

        const shapes = h.controllerRef.current!.getShapes();
        expect(shapes).toHaveLength(1);
        const r = rectOf(shapes[0]);
        expect(r.x + r.width).toBeLessThanOrEqual(limitX + 1e-6);
        expect(r.x + r.width).toBeGreaterThan(PAGE_W - 1);
      });
    }
  }
});
