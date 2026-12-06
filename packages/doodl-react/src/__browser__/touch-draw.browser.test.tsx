/**
 * Touch and pen drawing on `<Doodl>` and on `PageAnnotationLayer` (real
 * Chromium, real input), inside a scrollable box like a page on a phone.
 *
 * A finger drag with a drawing tool draws one shape and does not scroll. With
 * Select, a drag on empty page space scrolls the box (no shape, no selection),
 * a drag on the selected shape moves it, and a drag that starts on an
 * unselected shape scrolls (it does not select). A touch the browser cancels
 * leaves no shape and no undo step; a second finger draws nothing.
 *
 * The touches are CDP `Input.dispatchTouchEvent`s with touch emulation on, so
 * the pointer events are the browser's own (`pointerType` "touch"); the pen is
 * `Input.dispatchMouseEvent` with `pointerType: "pen"`.
 */

/// <reference types="@vitest/browser/providers/playwright" />

import { cdp } from "@vitest/browser/context";
import { registerBuiltinShapes, type DrawShape } from "@n-uf/doodl";
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Doodl } from "../doodl";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const W = 600;
const H = 400;
/** The visible height of the scrolling box: the content is taller */
const BOX = 300;

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 60));
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${BOX}px;overflow:auto`;
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

type Cdp = ReturnType<typeof cdp>;
let session: Cdp;

beforeAll(async () => {
  session = cdp();
  await session.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 2,
  });
});
afterAll(async () => {
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

interface Pt {
  x: number;
  y: number;
}

/** Canvas-relative (x, y) to the main frame's viewport (the test runs in an iframe) */
function toViewport(x: number, y: number): Pt {
  const r = canvas().getBoundingClientRect();
  const frame = window.frameElement?.getBoundingClientRect();
  const k = frame ? frame.width / window.innerWidth : 1;
  return {
    x: (frame?.left ?? 0) + (r.left + x) * k,
    y: (frame?.top ?? 0) + (r.top + y) * k,
  };
}

type TouchType = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

const touch = (type: TouchType, points: (Pt & { id: number })[]): Promise<unknown> =>
  session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" || type === "touchCancel" ? [] : points,
  });

/**
 * One finger from `a` to `b` (canvas coordinates at the time of the call), in
 * `steps` moves, then lifted (or cancelled).
 */
async function swipe(
  a: [number, number],
  b: [number, number],
  { steps = 10, end = "touchEnd" as TouchType } = {}
): Promise<void> {
  const from = toViewport(...a);
  const to = toViewport(...b);
  await touch("touchStart", [{ ...from, id: 1 }]);
  for (let i = 1; i <= steps; i++) {
    await touch("touchMove", [
      {
        x: from.x + ((to.x - from.x) * i) / steps,
        y: from.y + ((to.y - from.y) * i) / steps,
        id: 1,
      },
    ]);
    await new Promise((r) => setTimeout(r, 16));
  }
  await touch(end, []);
  await nextFrames(3);
}

const tapAt = (x: number, y: number): Promise<void> => swipe([x, y], [x, y], { steps: 0 });

/** A pen stroke from `a` to `b` (Chromium's pen: pointerType "pen") */
async function penStroke(a: [number, number], b: [number, number]): Promise<void> {
  const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", p: Pt, buttons: number) =>
    session.send("Input.dispatchMouseEvent", {
      type,
      x: p.x,
      y: p.y,
      pointerType: "pen",
      ...(type === "mouseMoved" ? null : { button: "left", clickCount: 1 }),
      buttons,
    });
  const from = toViewport(...a);
  const to = toViewport(...b);
  await send("mouseMoved", from, 0);
  await send("mousePressed", from, 1);
  for (let i = 1; i <= 8; i++) {
    await send(
      "mouseMoved",
      {
        x: from.x + ((to.x - from.x) * i) / 8,
        y: from.y + ((to.y - from.y) * i) / 8,
      },
      1
    );
  }
  await send("mouseReleased", to, 0);
  await nextFrames(3);
}

// ---------------------------------------------------------------------------
// The hosts
// ---------------------------------------------------------------------------

type Tool = "select" | "rect" | "ellipse" | "freehand";

interface Seen {
  shapes: DrawShape[];
  selected: string[];
  canUndo: boolean;
}

const seen: Seen = { shapes: [], selected: [], canUndo: false };

interface Host {
  name: string;
  mount: (tool: Tool, shapes?: DrawShape[]) => Promise<void>;
}

const INNER = { height: H + 900, position: "relative" as const, width: W };

function LayerHarness({ tool, shapes: initial }: { tool: Tool; shapes: DrawShape[] }) {
  const [shapes, setShapes] = useState<DrawShape[]>(initial);
  seen.shapes = shapes;
  return (
    <div style={INNER}>
      <div style={{ position: "relative", width: W, height: H }}>
        <PageAnnotationLayer
          pageWidth={W}
          pageHeight={H}
          scale={1}
          tool={tool}
          shapes={shapes}
          onShapesChange={setShapes}
          onHistoryChange={(h) => (seen.canUndo = h.canUndo)}
        />
      </div>
    </div>
  );
}

const hosts: Host[] = [
  {
    name: "<Doodl>",
    mount: async (tool, shapes = []) => {
      flushSync(() =>
        root.render(
          <div style={INNER}>
            <Doodl
              width={W}
              height={H}
              initialTool={tool}
              initialShapes={shapes}
              onShapesChange={(s) => (seen.shapes = s)}
              onSelectionChange={(ids) => (seen.selected = ids)}
              onHistoryChange={(h) => (seen.canUndo = h.canUndo)}
            />
          </div>
        )
      );
      seen.shapes = shapes;
      await nextFrames(4);
    },
  },
  {
    name: "PageAnnotationLayer",
    mount: async (tool, shapes = []) => {
      flushSync(() => root.render(<LayerHarness tool={tool} shapes={shapes} />));
      await nextFrames(4);
    },
  },
];

beforeEach(() => {
  seen.shapes = [];
  seen.selected = [];
  seen.canUndo = false;
});

const RECT: DrawShape = {
  id: "r1",
  type: "rect",
  x: 50,
  y: 50,
  width: 100,
  height: 80,
  style: { fill: "#4f46e5", fillOpacity: 0.4, stroke: "#4f46e5", strokeWidth: 2, strokeOpacity: 1 },
} as unknown as DrawShape;

const rectOf = (): { x: number; y: number; width: number; height: number } =>
  seen.shapes.find((s) => s.id === "r1") as unknown as {
    x: number;
    y: number;
    width: number;
    height: number;
  };

describe.each(hosts)("Touch and pen: $name", (h) => {
  describe("drawing tools", () => {
    for (const tool of ["rect", "ellipse", "freehand"] as const) {
      it(`a finger drag with ${tool} draws one shape and the box does not scroll`, async () => {
        await h.mount(tool);
        expect(canvas().style.touchAction).toBe("none");
        await swipe([60, 60], [260, 240]);
        expect(seen.shapes).toHaveLength(1);
        expect(seen.shapes[0]!.type).toBe(tool);
        expect(host.scrollTop).toBe(0);
        expect(seen.canUndo).toBe(true);
      });
    }

    it("a rectangle drawn by touch has the dragged size", async () => {
      await h.mount("rect");
      await swipe([60, 60], [260, 240]);
      const r = seen.shapes[0] as unknown as { x: number; y: number; width: number; height: number };
      expect(r.x).toBeCloseTo(60, 0);
      expect(r.y).toBeCloseTo(60, 0);
      expect(r.width).toBeCloseTo(200, 0);
      expect(r.height).toBeCloseTo(180, 0);
    });

    it("a pen draws one rectangle (the browser's mouse events after it add none)", async () => {
      await h.mount("rect");
      await penStroke([60, 60], [260, 240]);
      expect(seen.shapes).toHaveLength(1);
      expect(seen.shapes[0]!.type).toBe("rect");
    });

    it("a pen draws a freehand stroke", async () => {
      await h.mount("freehand");
      await penStroke([60, 60], [260, 240]);
      expect(seen.shapes).toHaveLength(1);
      expect(seen.shapes[0]!.type).toBe("freehand");
    });

    it("a touch the browser cancels mid-draw leaves no shape and no undo step", async () => {
      await h.mount("rect");
      await swipe([60, 60], [260, 240], { steps: 5, end: "touchCancel" });
      expect(seen.shapes).toHaveLength(0);
      expect(seen.canUndo).toBe(false);
      // and the next drag is a fresh one
      await swipe([60, 60], [160, 140]);
      expect(seen.shapes).toHaveLength(1);
    });

    it("a second finger makes no shape and leaves no half shape", async () => {
      await h.mount("rect");
      const a = toViewport(60, 60);
      const b = toViewport(400, 200);
      await touch("touchStart", [{ ...a, id: 1 }]);
      await touch("touchStart", [{ ...a, id: 1 }, { ...b, id: 2 }]);
      for (let i = 1; i <= 6; i++) {
        await touch("touchMove", [
          { ...toViewport(60 + i * 20, 60 + i * 15), id: 1 },
          { ...toViewport(400 + i * 10, 200 + i * 10), id: 2 },
        ]);
        await new Promise((r) => setTimeout(r, 16));
      }
      await touch("touchEnd", []);
      await nextFrames(3);
      expect(seen.shapes).toHaveLength(1);
      const r = seen.shapes[0] as unknown as { x: number; y: number; width: number; height: number };
      // the first finger's rectangle, from its press to where it lifted
      expect(r.x).toBeCloseTo(60, 0);
      expect(r.y).toBeCloseTo(60, 0);
      expect(r.width).toBeCloseTo(120, 0);
      expect(r.height).toBeCloseTo(90, 0);
    });
  });

  describe("Select", () => {
    it("lets the page scroll and zoom (touch-action)", async () => {
      await h.mount("select", [RECT]);
      expect(canvas().style.touchAction).toBe("pan-x pan-y pinch-zoom");
    });

    it("a finger drag on empty page space scrolls the box: no shape, no selection, no change", async () => {
      await h.mount("select", [RECT]);
      await swipe([450, 260], [450, 60]);
      expect(host.scrollTop).toBeGreaterThan(60);
      expect(seen.shapes).toHaveLength(1);
      expect(rectOf()).toMatchObject({ x: 50, y: 50 });
      expect(seen.selected).toEqual([]);
      expect(seen.canUndo).toBe(false);
    });

    it("a drag that starts on an unselected shape scrolls and does not select it", async () => {
      await h.mount("select", [RECT]);
      await swipe([100, 100], [100, 5]);
      expect(host.scrollTop).toBeGreaterThan(40);
      expect(rectOf()).toMatchObject({ x: 50, y: 50 });
      expect(seen.selected).toEqual([]);
    });

    it("a tap on a shape selects it, and the next drag on it moves it without scrolling", async () => {
      await h.mount("select", [RECT]);
      await tapAt(100, 90);
      if (h.name === "<Doodl>") expect(seen.selected).toEqual(["r1"]);

      await swipe([100, 90], [160, 140]);
      expect(host.scrollTop).toBe(0);
      expect(rectOf().x).toBeCloseTo(110, 0);
      expect(rectOf().y).toBeCloseTo(100, 0);
      expect(seen.canUndo).toBe(true);
    });

    it("a drag on a resize handle of the selection resizes it", async () => {
      await h.mount("select", [RECT]);
      await tapAt(100, 90);
      // bottom-right corner of the selection
      await swipe([150, 130], [200, 170]);
      expect(host.scrollTop).toBe(0);
      expect(rectOf().width).toBeCloseTo(150, 0);
      expect(rectOf().height).toBeCloseTo(120, 0);
    });

    it("a touch the browser cancels mid-move puts the shape back, with no undo step", async () => {
      await h.mount("select", [RECT]);
      await tapAt(100, 90);
      await swipe([100, 90], [160, 140], { steps: 5, end: "touchCancel" });
      expect(rectOf()).toMatchObject({ x: 50, y: 50 });
      expect(seen.canUndo).toBe(false);
      if (h.name === "<Doodl>") expect(seen.selected).toEqual(["r1"]);
    });
  });
});
