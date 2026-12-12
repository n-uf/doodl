// @vitest-environment jsdom
/**
 * The cursor and the handles say what a press would do (council round 7, stage S2), on the
 * new engine only: the handles are drawn, and a handle's or a mark's own cursor is shown,
 * only where a press there adjusts the selection. Under Select, under a drawing tool of
 * `selectionAdjustingTools`, not under any other tool, not while a polygon is open.
 *
 * The page is 200 x 100; "a" is 60 x 40 at (40, 30), filled, selected unless a test says
 * otherwise. Frames are run by hand (`paint`) on a context that records the handles drawn.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HANDLE_SIZE } from "../config";
import { createAnnotationDocument, type AnnotationDocument } from "../document/annotation-document";
import type { AnnotationDocumentOptions } from "../document/types";
import { createPageView, type PageView } from "../page-view";
import { SelectController } from "../shapes/select/controller";
import { TOOL_CONFIGS, type DrawShape, type DrawTool } from "../types";
import { fakeContext } from "./facade-parity/harness";
import { click, createCanvas, down, drag, hover, move, rect, up, useViewRig } from "./page-view-harness";

useViewRig();

type At = [number, number];
const HANDLE: At = [100, 70];
const BODY: At = [70, 50];
const PAPER: At = [10, 10];
const DEFAULT: readonly DrawTool[] = ["rect", "ellipse", "polygon", "text"];
const TOOLS = Object.keys(TOOL_CONFIGS) as DrawTool[];

let frames: FrameRequestCallback[] = [];
const views: PageView[] = [];

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
});
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
});

const paint = (): void => {
  for (const frame of frames.splice(0)) frame(0);
};

interface Page {
  view: PageView;
  canvas: HTMLCanvasElement;
  /** Paint a frame when one is asked for; what the page then shows of its selection. */
  shown(): { handles: number; frames: number };
}

function addPage(doc: AnnotationDocument, page: string): Page {
  let handles = 0;
  let outlines = 0;
  let dash: number[] = [];
  const base = fakeContext() as unknown as Record<string, unknown>;
  const context = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "clearRect") return () => (handles = outlines = 0);
        if (prop === "setLineDash") return (d: number[]) => (dash = d);
        if (prop === "strokeRect") {
          return (_x: number, _y: number, w: number, h: number) => {
            if (dash.length > 0) outlines++;
            else if (w === HANDLE_SIZE && h === HANDLE_SIZE) handles++;
          };
        }
        return base[prop];
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
  const canvas = createCanvas(200, 100, document.body, context);
  const view = createPageView(doc, page, canvas, { getText: () => null });
  views.push(view);
  return {
    view,
    canvas,
    shown: () => {
      paint();
      return { handles, frames: outlines };
    },
  };
}

const markA = (extra: Record<string, unknown> = {}): DrawShape => rect("a", 40, 30, 60, 40, extra);

/** Selectable, not editable. */
const FIXED = {
  persisted: true,
  selectable: true,
  editable: false,
  tracked: true,
  deletable: true,
  zOrder: 100,
  styleMode: "normal",
};

function mount(
  tool: DrawTool,
  options: AnnotationDocumentOptions = {},
  mark: DrawShape = markA()
): Page & { doc: AnnotationDocument } {
  const doc = createAnnotationDocument({ tool, ...options });
  doc.setPageShapes("p", [mark]);
  doc.select(["a"]);
  return { doc, ...addPage(doc, "p") };
}

const FRAME_AND_HANDLES = { handles: 8, frames: 1 };
const FRAME_ONLY = { handles: 0, frames: 1 };

describe("handles show only where a press on them resizes", () => {
  for (const tool of TOOLS) {
    const handles = tool === "select" || DEFAULT.includes(tool);
    it(`${tool}: the frame ${handles ? "with" : "without"} handles, from the first frame`, () => {
      expect(mount(tool).shown()).toEqual(handles ? FRAME_AND_HANDLES : FRAME_ONLY);
    });
  }

  it("a tool change updates them", () => {
    const { doc, shown } = mount("select");
    expect(shown()).toEqual(FRAME_AND_HANDLES);
    doc.setTool("freehand");
    expect(shown()).toEqual(FRAME_ONLY);
    doc.setTool("rect");
    expect(shown()).toEqual(FRAME_AND_HANDLES);
  });

  it("the setter updates them at once, on every page", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    doc.setPageShapes("1", [markA()]);
    doc.setPageShapes("2", [rect("b", 40, 30, 60, 40)]);
    doc.select(["a", "b"]);
    const pages = [addPage(doc, "1"), addPage(doc, "2")];
    for (const { canvas } of pages) hover(canvas, ...BODY);
    const all = (): unknown[] => pages.map((p) => [p.shown(), p.canvas.style.cursor]);
    expect(all()).toEqual(Array(2).fill([FRAME_AND_HANDLES, "move"]));
    doc.setSelectionAdjustingTools([]);
    expect(all()).toEqual(Array(2).fill([FRAME_ONLY, "crosshair"]));
    doc.setSelectionAdjustingTools(["rect"]);
    expect(all()).toEqual(Array(2).fill([FRAME_AND_HANDLES, "move"]));
  });

  it("with Pen the stroke just drawn shows its frame without handles", () => {
    const doc = createAnnotationDocument({ tool: "freehand" });
    const { canvas, shown } = addPage(doc, "p");
    drag(canvas, [20, 20], [60, 80]);
    expect(doc.getSelection().ids).toHaveLength(1);
    expect(shown()).toEqual(FRAME_ONLY);
  });

  it("they stay during the adjustment", () => {
    const { canvas, shown } = mount("rect");
    down(canvas, ...HANDLE);
    move(120, 90);
    expect(shown()).toEqual(FRAME_AND_HANDLES);
    up(120, 90);
    expect(shown()).toEqual(FRAME_AND_HANDLES);
  });

  it("an open polygon takes every press, so they go until it ends, on every page", () => {
    const doc = createAnnotationDocument();
    doc.setPageShapes("1", [markA()]);
    doc.setPageShapes("2", [rect("b", 40, 30, 60, 40)]);
    doc.select(["a", "b"]);
    doc.setTool("polygon");
    const one = addPage(doc, "1");
    const two = addPage(doc, "2");
    expect([one.shown(), two.shown()]).toEqual([FRAME_AND_HANDLES, FRAME_AND_HANDLES]);
    click(one.canvas, ...PAPER);
    expect([one.shown(), two.shown()]).toEqual([FRAME_ONLY, FRAME_ONLY]);
    doc.undo(); // takes back its only point: the polygon is dropped
    expect([one.shown(), two.shown()]).toEqual([FRAME_AND_HANDLES, FRAME_AND_HANDLES]);
  });

  it("a mark that cannot be edited and a read-only document are as before", () => {
    expect(mount("rect", {}, markA({ behavior: FIXED })).shown()).toEqual(FRAME_ONLY);
    const { doc, shown } = mount("rect");
    doc.setReadOnly(true);
    expect(shown()).toEqual({ handles: 0, frames: 0 });
  });
});

describe("the cursor says what a press would do", () => {
  const cursorAt = (canvas: HTMLCanvasElement, at: At): string => {
    hover(canvas, ...at);
    return canvas.style.cursor;
  };

  for (const tool of TOOLS) {
    const adjusts = tool === "select" || DEFAULT.includes(tool);
    it(`${tool}: ${adjusts ? "the handle's, move on the selected mark, else its own" : "its own everywhere"}`, () => {
      const { canvas } = mount(tool);
      // Select never wrote one yet (the host's stays); a drawing tool has its own from the start
      const own = tool === "select" ? "" : TOOL_CONFIGS[tool].cursor;
      expect(cursorAt(canvas, PAPER)).toBe(own);
      expect(cursorAt(canvas, HANDLE)).toBe(adjusts ? "nwse-resize" : own);
      expect(cursorAt(canvas, [100, 30])).toBe(adjusts ? "nesw-resize" : own);
      expect(cursorAt(canvas, [70, 30])).toBe(adjusts ? "ns-resize" : own);
      expect(cursorAt(canvas, [40, 50])).toBe(adjusts ? "ew-resize" : own);
      expect(cursorAt(canvas, BODY)).toBe(adjusts ? "move" : own);
      expect(cursorAt(canvas, PAPER)).toBe(adjusts ? TOOL_CONFIGS[tool].cursor : own);
    });
  }

  it("a mark that is not selected, or cannot be edited, has the tool's cursor", () => {
    const { doc, canvas } = mount("rect");
    doc.setPageShapes("p", [markA(), rect("b", 130, 30, 40, 40)]);
    expect(cursorAt(canvas, [150, 50])).toBe("crosshair");
    const fixed = mount("rect", {}, markA({ behavior: FIXED }));
    expect(cursorAt(fixed.canvas, BODY)).toBe("crosshair");
    expect(cursorAt(fixed.canvas, HANDLE)).toBe("crosshair");
  });

  it("grabbing from the press to the release of a move", () => {
    for (const tool of ["select", "rect"] as const) {
      const { canvas } = mount(tool);
      hover(canvas, ...BODY);
      down(canvas, ...BODY);
      expect(canvas.style.cursor).toBe("grabbing");
      move(80, 55);
      expect(canvas.style.cursor).toBe("grabbing");
      up(80, 55);
      expect(canvas.style.cursor).toBe("move");
    }
  });

  it("the handle's own for the whole of a resize, wherever the pointer goes", () => {
    for (const tool of ["select", "rect"] as const) {
      const { canvas } = mount(tool);
      down(canvas, 100, 50);
      expect(canvas.style.cursor).toBe("ew-resize");
      move(120, 20);
      expect(canvas.style.cursor).toBe("ew-resize");
      up(120, 20);
      expect(canvas.style.cursor).toBe(TOOL_CONFIGS[tool].cursor);
    }
  });

  describe("with the pointer at rest, it follows what the host changes", () => {
    const resting = (at: At = BODY): ReturnType<typeof mount> => {
      const page = mount("rect");
      expect(cursorAt(page.canvas, at)).toBe(at === BODY ? "move" : "nwse-resize");
      return page;
    };

    it("the mark moved away, and back by an undo", () => {
      const { doc, canvas } = resting();
      doc.transact("Move", (tx) => tx.update({ ...markA(), x: 130 } as DrawShape, "p"));
      expect(canvas.style.cursor).toBe("crosshair");
      doc.undo();
      expect(canvas.style.cursor).toBe("move");
    });

    it("the mark can no longer be edited", () => {
      const { doc, canvas } = resting();
      doc.setPageShapes("p", [markA({ behavior: FIXED })]);
      expect(canvas.style.cursor).toBe("crosshair");
    });

    it("the mark is gone", () => {
      const { doc, canvas } = resting();
      doc.setPageShapes("p", []);
      expect(canvas.style.cursor).toBe("crosshair");
    });

    it("a new scale: the pointer stays where it is on the canvas", () => {
      const { view, canvas } = resting(HANDLE);
      view.setScale(0.5); // the mark now ends at (50, 35)
      expect(canvas.style.cursor).toBe("crosshair");
      view.setScale(1);
      expect(canvas.style.cursor).toBe("nwse-resize");
      view.setScale(1.2); // (100, 70) is (83, 58) on the page: in the mark
      expect(canvas.style.cursor).toBe("move");
    });

    it("a new size", () => {
      const { view, canvas } = resting();
      view.setDimensions(300, 150);
      expect(canvas.style.cursor).toBe("move");
    });

    it("the host removes the mark during its drag: the next move drops it", () => {
      const { doc, canvas } = resting();
      down(canvas, ...BODY);
      move(80, 55);
      expect(canvas.style.cursor).toBe("grabbing");
      doc.setPageShapes("p", []);
      move(90, 60);
      expect(canvas.style.cursor).toBe("crosshair");
    });
  });

  it("a pointer that was never here is over nothing", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    doc.setPageShapes("p", [rect("a", 0, 0, 60, 40)]);
    const { canvas } = addPage(doc, "p");
    doc.select(["a"]);
    expect(canvas.style.cursor).toBe("crosshair");
  });

  it("destroy gives the canvas its own cursor back", () => {
    for (const own of ["", "help"]) {
      const doc = createAnnotationDocument();
      doc.setPageShapes("p", [markA()]);
      doc.select(["a"]);
      const { view, canvas } = addPage(doc, "p");
      canvas.style.cursor = own;
      expect(cursorAt(canvas, HANDLE)).toBe("nwse-resize");
      expect(cursorAt(canvas, PAPER)).toBe("default");
      cursorAt(canvas, HANDLE);
      view.destroy();
      expect(canvas.style.cursor).toBe(own);
      view.setScale(2);
      expect(canvas.style.cursor).toBe(own);
    }
  });

  it("destroy leaves a cursor alone that the view never wrote", () => {
    const { view, canvas } = mount("select");
    canvas.style.cursor = "grab";
    view.destroy();
    expect(canvas.style.cursor).toBe("grab");
  });

  it("a cancelled adjustment lets it go", () => {
    const { view, canvas } = mount("rect");
    down(canvas, ...HANDLE);
    move(120, 90);
    view.cancel();
    expect(canvas.style.cursor).toBe("crosshair"); // (120, 90) is bare paper again
  });

  it("the tool's while it draws, and the handle's under the pointer once the shape is there", () => {
    const { doc, canvas } = mount("rect");
    hover(canvas, 110, 10);
    down(canvas, 110, 10);
    move(70, 50); // over the selected mark
    expect(canvas.style.cursor).toBe("crosshair");
    move(160, 60);
    up(160, 60);
    expect(doc.getPageShapes("p")).toHaveLength(2);
    expect(canvas.style.cursor).toBe("nwse-resize");
  });

  it("the tool's everywhere while a polygon is open, and with []", () => {
    const { canvas } = mount("polygon");
    click(canvas, ...PAPER);
    expect(cursorAt(canvas, HANDLE)).toBe("crosshair");
    expect(cursorAt(canvas, BODY)).toBe("crosshair");
    const none = mount("rect", { selectionAdjustingTools: [] });
    expect(cursorAt(none.canvas, HANDLE)).toBe("crosshair");
    expect(cursorAt(none.canvas, BODY)).toBe("crosshair");
  });

  it("follows the setter, a deselect and read-only with the pointer at rest", () => {
    const { doc, canvas } = mount("rect");
    expect(cursorAt(canvas, BODY)).toBe("move");
    doc.setSelectionAdjustingTools([]);
    expect(canvas.style.cursor).toBe("crosshair");
    doc.setSelectionAdjustingTools(["rect"]);
    expect(canvas.style.cursor).toBe("move");
    doc.clearSelection();
    expect(canvas.style.cursor).toBe("crosshair");
    doc.select(["a"]);
    expect(canvas.style.cursor).toBe("move");
    doc.setReadOnly(true);
    expect(canvas.style.cursor).toBe("crosshair");
    expect(cursorAt(canvas, HANDLE)).toBe("crosshair");
  });

  it("a tool change writes the new tool's cursor, whatever is under the pointer", () => {
    const { doc, canvas } = mount("select");
    expect(cursorAt(canvas, BODY)).toBe("move");
    doc.setTool("rect");
    expect(canvas.style.cursor).toBe("crosshair");
    expect(cursorAt(canvas, BODY)).toBe("move");
  });

  it("in vertex editing the cursor stays the tool's, as before", () => {
    const polygon = {
      id: "a",
      type: "polygon",
      points: [{ x: 40, y: 30 }, { x: 100, y: 30 }, { x: 100, y: 70 }, { x: 40, y: 70 }],
      style: markA().style,
    } as DrawShape;
    const { canvas } = mount("select", {}, polygon);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 70, clientY: 50, bubbles: true }));
    expect(cursorAt(canvas, HANDLE)).toBe("");
    expect(cursorAt(canvas, BODY)).toBe("");
  });

  it("a cursor the host set under Select stays while the view has nothing else to say", () => {
    const { canvas } = mount("select");
    canvas.style.cursor = "grab";
    expect(cursorAt(canvas, PAPER)).toBe("grab");
    expect(cursorAt(canvas, [15, 12])).toBe("grab");
  });

  it("each page by its own selection", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    doc.setPageShapes("1", [markA()]);
    doc.select(["a"]);
    const one = addPage(doc, "1");
    const two = addPage(doc, "2");
    expect(cursorAt(one.canvas, HANDLE)).toBe("nwse-resize");
    expect(cursorAt(two.canvas, HANDLE)).toBe("crosshair");
  });

  it("a hover tests nothing while nothing is selected, or the tool does not adjust", () => {
    const grabs = vi.spyOn(SelectController.prototype, "grabsPoint");
    const { doc, canvas } = mount("freehand");
    hover(canvas, ...BODY);
    doc.setTool("rect");
    doc.clearSelection();
    grabs.mockClear();
    hover(canvas, ...BODY);
    hover(canvas, ...HANDLE);
    expect(grabs).not.toHaveBeenCalled();
    doc.select(["a"]);
    hover(canvas, ...BODY);
    expect(grabs).toHaveBeenCalled();
  });
});
