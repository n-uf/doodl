// @vitest-environment jsdom
/**
 * What a frame repaints: the box around what changed since the last one, the whole canvas when the
 * change is large or cannot be seen by comparing, nothing when nothing changed. That the pixels are
 * then right is checked on a real canvas (`doodl-react/src/__browser__/partial-repaint.browser.test.ts`).
 */

import { beforeEach, describe, expect, test, vi } from "vitest";
import type { DoodlOptions } from "../doodl";
import { createDoodl, type Doodl } from "../doodl";
import { RenderDriver } from "../drivers/render-driver";
import type { DrawShape } from "../types";
import { createCanvas, down, fakeContext, move, up, useRig } from "./facade-parity/harness";

useRig();

let frames: FrameRequestCallback[];

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
});

type Box = [x: number, y: number, width: number, height: number];

/** A canvas that records what each frame clears, and the rects it draws there. */
function createPaper(width = 400, height = 300) {
  let painted: "all" | Box | null = null;
  let path: Box[] = [];
  let clipped: Box | null = null;
  let drawn = 0;
  const base = fakeContext() as unknown as Record<string, unknown>;
  const context = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "beginPath") return () => (path = []);
        if (prop === "rect") return (...box: Box) => path.push(box);
        if (prop === "clip") {
          return () => {
            expect(path).toHaveLength(1);
            clipped = path[0]!;
          };
        }
        if (prop === "clearRect") {
          return () => {
            painted = clipped ?? "all";
            clipped = null;
            drawn = 0;
          };
        }
        if (prop === "stroke") return () => drawn++;
        return base[prop];
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
  return {
    canvas: createCanvas(width, height, document.body, context),
    /** Runs the frames asked for: what was cleared ("all", a box in buffer pixels, or null: nothing) */
    frame: (): "all" | Box | null => {
      painted = null;
      for (const run of frames.splice(0)) run(0);
      return painted;
    },
    /** Strokes of the last frame that painted: one a mark (none is selected) */
    drawn: () => drawn,
  };
}

const mark = (id: string, x: number, y: number, extra: Record<string, unknown> = {}): DrawShape =>
  ({
    id,
    type: "rect",
    x,
    y,
    width: 20,
    height: 10,
    style: { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 1 },
    ...extra,
  }) as unknown as DrawShape;

function setUp(shapes: DrawShape[], options: DoodlOptions = {}): { doodl: Doodl } & ReturnType<typeof createPaper> {
  const paper = createPaper();
  const doodl = createDoodl(paper.canvas, options);
  doodl.setShapes(shapes);
  expect(paper.frame()).toBe("all");
  return { doodl, ...paper };
}

/** Does `region` hold the box, with at least `by` to spare, and not `most` or more? */
function expectAround(region: "all" | Box | null, [x, y, w, h]: Box, by: number, most: number): void {
  expect(region).toBeInstanceOf(Array);
  const [rx, ry, rw, rh] = region as Box;
  expect((region as Box).every(Number.isInteger)).toBe(true);
  for (const room of [x - rx, y - ry, rx + rw - x - w, ry + rh - y - h]) {
    expect(room).toBeGreaterThanOrEqual(by);
    expect(room).toBeLessThan(most);
  }
}

describe("createDoodl repaints what changed", () => {
  test("an update: the mark's old place and its new one", () => {
    const { doodl, frame, drawn } = setUp([mark("a", 100, 100), mark("b", 300, 250)]);
    doodl.updateShape("a", { x: 130.5 } as Partial<DrawShape>);
    expectAround(frame(), [100, 100, 50.5, 10], 5, 30);
    expect(drawn()).toBe(1);
    doodl.undo();
    expectAround(frame(), [100, 100, 50.5, 10], 5, 30);
  });

  test("a mark that comes or goes, and one that changes places with another", () => {
    const { doodl, frame, drawn } = setUp([mark("a", 100, 100), mark("b", 105, 105), mark("c", 300, 250)]);
    doodl.addShape(mark("d", 200, 50));
    expectAround(frame(), [200, 50, 20, 10], 5, 30);
    doodl.removeShape("d");
    expectAround(frame(), [200, 50, 20, 10], 5, 30);
    expect(drawn()).toBe(0);
  });

  test("a drag: where the mark was and is, with its handles; a drawing: the preview", () => {
    const { doodl, canvas, frame } = setUp([mark("a", 100, 100, { width: 60, height: 50 })]);
    doodl.select(["a"]);
    expectAround(frame(), [100, 100, 60, 50], 5, 30);
    down(canvas, 130, 125);
    frame();
    move(160, 135);
    expectAround(frame(), [100, 100, 90, 60], 5, 30);
    up(160, 135);
    doodl.setTool("rect");
    frame();
    down(canvas, 250, 200);
    frame();
    move(280, 220);
    frame();
    move(290, 230);
    expectAround(frame(), [250, 200, 40, 30], 5, 35);
    up(290, 230);
  });

  test("several selected marks: the frame around them all", () => {
    const { doodl, frame } = setUp([mark("a", 100, 100), mark("b", 200, 150), mark("c", 10, 250)]);
    doodl.select(["a", "b"]);
    expectAround(frame(), [100, 100, 120, 60], 5, 30);
    doodl.updateShape("a", { x: 90 } as Partial<DrawShape>);
    expectAround(frame(), [90, 100, 130, 60], 5, 30);
  });

  test("nothing changed, nothing painted: a hover, the same selection, an undo of nothing", () => {
    const { doodl, canvas, frame } = setUp([mark("a", 100, 100)]);
    canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: 110, clientY: 105, bubbles: true }));
    expect(frame()).toBeNull();
    doodl.select([]);
    doodl.undo();
    expect(frame()).toBeNull();
  });

  test("the region is in the buffer's own pixels", () => {
    vi.stubGlobal("devicePixelRatio", 1.5);
    const { doodl, frame } = setUp([mark("a", 20, 20)], { scale: 2 });
    doodl.updateShape("a", { y: 21 } as Partial<DrawShape>);
    expectAround(frame(), [60, 60, 60, 33], 15, 80);
  });

  test("a neighbour whose thick stroke alone reaches the region is painted there", () => {
    const thick = { stroke: "#000", strokeWidth: 60 };
    const { doodl, frame, drawn } = setUp([mark("a", 100, 100), mark("b", 160, 100, { style: thick })]);
    doodl.updateShape("a", { x: 99 } as Partial<DrawShape>);
    const region = frame() as Box;
    expect(region[0] + region[2]).toBeLessThan(160);
    expect(drawn()).toBe(2);
  });
});

describe("createDoodl repaints the whole canvas", () => {
  test("for render(), a scale, a background, a stroke floor, readOnly, new text widths", () => {
    const { doodl, frame } = setUp([mark("a", 100, 100)]);
    const changes: Array<() => void> = [
      () => doodl.render(),
      () => doodl.setScale(1.5),
      () => doodl.setBackgroundColor("#eee"),
      () => doodl.setMinStrokePx(2),
      () => doodl.setReadOnly(true),
      () => doodl.remeasureText(),
      () => doodl.setDimensions(300, 300),
    ];
    for (const change of changes) {
      change();
      expect(frame()).toBe("all");
    }
  });

  test("for a tool under which the selection's handles go", () => {
    const { doodl, frame } = setUp([mark("a", 10, 10), mark("b", 100, 100)]);
    doodl.select(["a", "b"]);
    frame();
    doodl.setTool("freehand");
    expect(frame()).toBe("all");
  });

  test("when much changes, or a mark half the canvas in size", () => {
    const many = Array.from({ length: 150 }, (_, i) => mark(`m${i}`, 100 + (i % 10), 100));
    const { doodl, frame } = setUp([...many, mark("wide", 10, 10, { width: 350, height: 250 })]);
    doodl.updateShapes(many.slice(0, 20).map((s) => ({ id: s.id, updates: { y: 101 } as Partial<DrawShape> })));
    expect(frame()).toBeInstanceOf(Array);
    doodl.updateShapes(many.map((s) => ({ id: s.id, updates: { y: 102 } as Partial<DrawShape> })));
    expect(frame()).toBe("all");
    doodl.updateShape("wide", { x: 12 } as Partial<DrawShape>);
    expect(frame()).toBe("all");
  });

  test("while a ping plays, and once after it", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    const { doodl, frame } = setUp([mark("a", 100, 100)]);
    doodl.ping("a", { duration: 100 });
    expect(frame()).toBe("all");
    now.mockReturnValue(50);
    expect(frame()).toBe("all");
    now.mockReturnValue(101);
    expect(frame()).toBe("all");
    expect(frame()).toBeNull();
    doodl.updateShape("a", { x: 110 } as Partial<DrawShape>);
    expect(frame()).toBeInstanceOf(Array);
  });

  test("at every change with useDirtyRects: false", () => {
    const { doodl, frame } = setUp([mark("a", 100, 100)], { performanceConfig: { useDirtyRects: false } });
    doodl.updateShape("a", { x: 130 } as Partial<DrawShape>);
    expect(frame()).toBe("all");
  });

  test("after the browser gave a lost canvas back, until destroy", () => {
    const { doodl, canvas, frame } = setUp([mark("a", 100, 100)]);
    canvas.dispatchEvent(new Event("contextrestored"));
    expect(frame()).toBe("all");
    doodl.destroy();
    frames = []; // the one it took back
    canvas.dispatchEvent(new Event("contextrestored"));
    expect(frames).toHaveLength(0);
  });

  test("after a frame that a painter broke off", () => {
    const { doodl, frame } = setUp([mark("a", 100, 100)]);
    doodl.ping("a", { type: "no such animation" });
    doodl.setEnablePing(false);
    frame();
    const view = doodl as unknown as { _view: { _paintCommonFrame: () => void } };
    const paint = vi.spyOn(view._view, "_paintCommonFrame").mockImplementation(() => {
      throw new Error("broken");
    });
    doodl.updateShape("a", { x: 130 } as Partial<DrawShape>);
    expect(frame).toThrow("broken");
    paint.mockRestore();
    doodl.updateShape("a", { x: 131 } as Partial<DrawShape>);
    expect(frame()).toBe("all");
  });
});

describe("a RenderDriver of the host's own", () => {
  test("repaints what the host marks, all when it marks nothing, also a shape changed in place", () => {
    const paper = createPaper();
    const a = mark("a", 100, 100) as DrawShape & { x: number };
    const far = mark("far", 300, 250);
    const driver = new RenderDriver(paper.canvas, {
      getShapes: () => [a, far],
      getSelectedIds: () => new Set(),
      getPreviewShape: () => null,
    });
    expect(paper.frame()).toBe("all");
    driver.markShapeDirty(a);
    a.x = 150;
    driver.markShapeDirty(a);
    expectAround(paper.frame(), [100, 100, 70, 10], 5, 30);
    expect(paper.drawn()).toBe(1);
    driver.markBoundsDirty({ x: 10, y: 10, width: 30, height: 30 }, 2);
    expect(paper.frame()).toEqual([8, 8, 34, 34]);
    a.x = 15;
    driver.markBoundsDirty({ x: 10, y: 10, width: 30, height: 30 });
    expect(paper.frame()).toBeInstanceOf(Array);
    expect(paper.drawn()).toBe(0);
    driver.requestRender();
    expect(paper.frame()).toBe("all");
    driver.setUseDirtyRects(false);
    driver.markShapeDirty(a);
    expect(paper.frame()).toBe("all");
    driver.destroy();
  });
});
