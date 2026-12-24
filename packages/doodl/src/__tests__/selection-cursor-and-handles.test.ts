// @vitest-environment jsdom
/**
 * The cursor and the handles say what a press would do (council round 7, stage S2):
 * the handles are drawn, and a handle's or a mark's own cursor is shown, only where a press there adjusts the selection. Under Select, under a drawing tool of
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
import { createDoodl } from "../doodl";
import { SelectController } from "../shapes/select/controller";
import { getHandlePositions } from "../shapes/select/selection-ui";
import { createTextHighlightShape } from "../shapes/text-highlight";
import { getToolColor, getToolCursor } from "../tools";
import { DEFAULT_SHAPE_STYLE, TOOL_CONFIGS, type DrawShape, type DrawTool } from "../types";
import { fakeContext } from "./facade-parity/harness";
import { click, createCanvas, down, drag, hover, move, rect, up, useViewRig } from "./page-view-harness";

useViewRig();

type At = [number, number];
const HANDLE: At = [100, 70];
const BODY: At = [70, 50];
const PAPER: At = [10, 10];
const DEFAULT: readonly DrawTool[] = ["rect", "ellipse", "polygon", "text"];
const TOOLS = Object.keys(TOOL_CONFIGS) as DrawTool[];
/** A tool's cursor in the colour of the style these documents have, the default one. */
const own = (tool: DrawTool): string => getToolCursor(tool, getToolColor(tool, DEFAULT_SHAPE_STYLE));
const SELECT = own("select");
const RECT = own("rect");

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

interface Paper {
  canvas: HTMLCanvasElement;
  /** Paint a frame when one is asked for; what the page then shows of its selection. */
  shown(): { handles: number; frames: number };
  /** Where the handles `shown()` counted are. */
  handlesAt(): At[];
}
interface Page extends Paper {
  view: PageView;
}

/** A canvas of 200 x 100 that records the selection painted on it. */
function createPaper(): Paper {
  let handles: At[] = [];
  let outlines = 0;
  let dash: number[] = [];
  const base = fakeContext() as unknown as Record<string, unknown>;
  const context = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "clearRect") {
          return () => {
            handles = [];
            outlines = 0;
          };
        }
        if (prop === "setLineDash") return (d: number[]) => (dash = d);
        if (prop === "strokeRect") {
          return (x: number, y: number, w: number, h: number) => {
            if (dash.length > 0) outlines++;
            else if (w === HANDLE_SIZE && h === HANDLE_SIZE) handles.push([x, y]);
          };
        }
        return base[prop];
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
  return {
    canvas: createCanvas(200, 100, document.body, context),
    shown: () => {
      paint();
      return { handles: handles.length, frames: outlines };
    },
    handlesAt: () => handles,
  };
}

function addPage(doc: AnnotationDocument, page: string): Page {
  const paper = createPaper();
  const view = createPageView(doc, page, paper.canvas, { getText: () => null });
  views.push(view);
  return { view, ...paper };
}

/** The cursor after the pointer moved to `at`. */
const cursorAt = (canvas: HTMLCanvasElement, at: At): string => {
  hover(canvas, ...at);
  return canvas.style.cursor;
};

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

  it("a selected text highlight: none under the text-selection tools, all under Select", () => {
    // its painter builds a path, which jsdom has no class for
    vi.stubGlobal("Path2D", function () {
      return new Proxy({}, { get: () => () => undefined });
    });
    const highlight = createTextHighlightShape([{ x: 40, y: 30, width: 60, height: 12 }], "word");
    for (const tool of ["text-highlight", "text-unhighlight", "select"] as const) {
      const { shown } = mount(tool, {}, { ...highlight, id: "a" });
      expect(shown(), tool).toEqual(tool === "select" ? FRAME_AND_HANDLES : FRAME_ONLY);
    }
  });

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
    expect(all()).toEqual(Array(2).fill([FRAME_ONLY, RECT]));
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

  describe("several marks on a page: the frame around them has the handles", () => {
    const B = rect("b", 130, 10, 40, 40); // with "a": (40, 10) to (170, 70)
    const THREE_FRAMES = { handles: 8, frames: 3 };
    const two = (tool: DrawTool, second: DrawShape = B): ReturnType<typeof mount> => {
      const page = mount(tool);
      page.doc.setPageShapes("p", [markA(), second]);
      page.doc.select(["a", "b"]);
      return page;
    };
    const handlesOf = (x: number, y: number, width: number, height: number): At[] =>
      [...getHandlePositions({ x, y, width, height }, 1).values()].map((p): At => [p.x, p.y]);

    for (const tool of ["select", "rect"] as const) {
      it(`${tool}: its own handles only, and they follow a resize from one of them`, () => {
        const { doc, canvas, shown, handlesAt } = two(tool);
        expect(shown()).toEqual(THREE_FRAMES);
        expect(handlesAt()).toEqual(handlesOf(40, 10, 130, 60));
        expect(cursorAt(canvas, [170, 70])).toBe("nwse-resize");
        expect(cursorAt(canvas, [100, 30])).toBe("move"); // a's own corner is just the mark now
        down(canvas, 170, 70);
        move(196, 82); // a fifth larger
        expect(shown()).toEqual(THREE_FRAMES);
        expect(handlesAt()).toEqual(handlesOf(40, 10, 156, 72));
        up(196, 82);
        expect(doc.getPageShapes("p")).toHaveLength(2);
        expect(doc.getPageShapes("p")[0]).toMatchObject({ x: 40, width: 72, height: 48 });
      });
    }

    it("none with a mark among them that cannot be edited, nor with Pen", () => {
      expect(two("select", { ...B, behavior: FIXED } as DrawShape).shown()).toEqual({ handles: 0, frames: 2 });
      expect(two("freehand").shown()).toEqual({ handles: 0, frames: 2 });
    });

    it("one mark left has its own again, and so has the only one on its page", () => {
      const { doc, shown } = two("select");
      expect(shown()).toEqual(THREE_FRAMES);
      doc.select(["a"]);
      expect(shown()).toEqual(FRAME_AND_HANDLES);
      doc.setPageShapes("q", [rect("c", 40, 30, 60, 40)]);
      const other = addPage(doc, "q");
      doc.select(["a", "c"]);
      expect([shown(), other.shown()]).toEqual([FRAME_AND_HANDLES, FRAME_AND_HANDLES]);
    });

    it("createDoodl shows the same", () => {
      const { canvas, shown } = createPaper();
      const doodl = createDoodl(canvas);
      doodl.setShapes([markA(), B]);
      doodl.select(["a", "b"]);
      expect(shown()).toEqual(THREE_FRAMES);
      doodl.destroy();
    });
  });

  it("a mark that cannot be edited and a read-only document are as before", () => {
    expect(mount("rect", {}, markA({ behavior: FIXED })).shown()).toEqual(FRAME_ONLY);
    const { doc, shown } = mount("rect");
    doc.setReadOnly(true);
    expect(shown()).toEqual({ handles: 0, frames: 0 });
  });
});

describe("the cursor says what a press would do", () => {
  for (const tool of TOOLS) {
    const adjusts = tool === "select" || DEFAULT.includes(tool);
    it(`${tool}: ${adjusts ? "the handle's, move on the selected mark, else its own" : "its own everywhere"}`, () => {
      const { canvas } = mount(tool);
      // Every tool has its own from the start, Select too
      const free = own(tool);
      expect(canvas.style.cursor).toBe(free);
      expect(cursorAt(canvas, PAPER)).toBe(free);
      expect(cursorAt(canvas, HANDLE)).toBe(adjusts ? "nwse-resize" : free);
      expect(cursorAt(canvas, [100, 30])).toBe(adjusts ? "nesw-resize" : free);
      expect(cursorAt(canvas, [70, 30])).toBe(adjusts ? "ns-resize" : free);
      expect(cursorAt(canvas, [40, 50])).toBe(adjusts ? "ew-resize" : free);
      expect(cursorAt(canvas, BODY)).toBe(adjusts ? "move" : free);
      expect(cursorAt(canvas, PAPER)).toBe(free);
    });
  }

  it("a mark that is not selected, or cannot be edited, has the tool's cursor", () => {
    const { doc, canvas } = mount("rect");
    doc.setPageShapes("p", [markA(), rect("b", 130, 30, 40, 40)]);
    expect(cursorAt(canvas, [150, 50])).toBe(RECT);
    const fixed = mount("rect", {}, markA({ behavior: FIXED }));
    expect(cursorAt(fixed.canvas, BODY)).toBe(RECT);
    expect(cursorAt(fixed.canvas, HANDLE)).toBe(RECT);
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
      expect(canvas.style.cursor).toBe(own(tool));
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
      expect(canvas.style.cursor).toBe(RECT);
      doc.undo();
      expect(canvas.style.cursor).toBe("move");
    });

    it("the mark can no longer be edited", () => {
      const { doc, canvas } = resting();
      doc.setPageShapes("p", [markA({ behavior: FIXED })]);
      expect(canvas.style.cursor).toBe(RECT);
    });

    it("the mark is gone", () => {
      const { doc, canvas } = resting();
      doc.setPageShapes("p", []);
      expect(canvas.style.cursor).toBe(RECT);
    });

    it("a new scale: the pointer stays where it is on the canvas", () => {
      const { view, canvas } = resting(HANDLE);
      view.setScale(0.5); // the mark now ends at (50, 35)
      expect(canvas.style.cursor).toBe(RECT);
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
      expect(canvas.style.cursor).toBe(RECT);
    });
  });

  it("a pointer that was never here is over nothing", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    doc.setPageShapes("p", [rect("a", 0, 0, 60, 40)]);
    const { canvas } = addPage(doc, "p");
    doc.select(["a"]);
    expect(canvas.style.cursor).toBe(RECT);
  });

  it("destroy gives the canvas its own cursor back", () => {
    for (const before of ["", "help"]) {
      const doc = createAnnotationDocument();
      doc.setPageShapes("p", [markA()]);
      doc.select(["a"]);
      const { canvas } = createPaper();
      canvas.style.cursor = before;
      const view = createPageView(doc, "p", canvas);
      expect(cursorAt(canvas, HANDLE)).toBe("nwse-resize");
      expect(cursorAt(canvas, PAPER)).toBe(before || SELECT);
      cursorAt(canvas, HANDLE);
      view.destroy();
      expect(canvas.style.cursor).toBe(before);
      view.setScale(2);
      expect(canvas.style.cursor).toBe(before);
    }
  });

  it("destroy leaves a cursor alone that the host set after the view wrote one", () => {
    const { view, canvas } = mount("rect");
    expect(cursorAt(canvas, HANDLE)).toBe("nwse-resize");
    canvas.style.cursor = "wait";
    view.destroy();
    expect(canvas.style.cursor).toBe("wait");
  });

  it("destroy takes back a cursor the browser reads back in other words (Pen's)", () => {
    const { doc, canvas, view } = mount("select");
    // as Chromium does with a url(): what is read is not what was written
    let css = "help";
    Object.defineProperty(canvas.style, "cursor", {
      get: () => css,
      set: (value: string) => (css = value.startsWith("url(") ? `${value} /* read back */` : value),
    });
    doc.setTool("freehand");
    expect(css).toMatch(/^url\(.*read back/);
    view.destroy();
    expect(css).toBe("help");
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
    expect(canvas.style.cursor).toBe(RECT); // (120, 90) is bare paper again
  });

  it("the tool's while it draws, and the handle's under the pointer once the shape is there", () => {
    const { doc, canvas } = mount("rect");
    hover(canvas, 110, 10);
    down(canvas, 110, 10);
    move(70, 50); // over the selected mark
    expect(canvas.style.cursor).toBe(RECT);
    move(160, 60);
    up(160, 60);
    expect(doc.getPageShapes("p")).toHaveLength(2);
    expect(canvas.style.cursor).toBe("nwse-resize");
  });

  it("the tool's everywhere while a polygon is open, and with []", () => {
    const { canvas } = mount("polygon");
    click(canvas, ...PAPER);
    expect(cursorAt(canvas, HANDLE)).toBe(own("polygon"));
    expect(cursorAt(canvas, BODY)).toBe(own("polygon"));
    const none = mount("rect", { selectionAdjustingTools: [] });
    expect(cursorAt(none.canvas, HANDLE)).toBe(RECT);
    expect(cursorAt(none.canvas, BODY)).toBe(RECT);
  });

  it("follows the setter, a deselect and read-only with the pointer at rest", () => {
    const { doc, canvas } = mount("rect");
    expect(cursorAt(canvas, BODY)).toBe("move");
    doc.setSelectionAdjustingTools([]);
    expect(canvas.style.cursor).toBe(RECT);
    doc.setSelectionAdjustingTools(["rect"]);
    expect(canvas.style.cursor).toBe("move");
    doc.clearSelection();
    expect(canvas.style.cursor).toBe(RECT);
    doc.select(["a"]);
    expect(canvas.style.cursor).toBe("move");
    doc.setReadOnly(true); // no tool is at work: the canvas's own
    expect(canvas.style.cursor).toBe("");
    expect(cursorAt(canvas, HANDLE)).toBe("");
    doc.setReadOnly(false);
    expect(canvas.style.cursor).toBe("nwse-resize");
    expect(cursorAt(canvas, PAPER)).toBe(RECT);
  });

  it("a tool change writes the new tool's cursor, whatever is under the pointer", () => {
    const { doc, canvas } = mount("select");
    expect(cursorAt(canvas, BODY)).toBe("move");
    doc.setTool("rect");
    expect(canvas.style.cursor).toBe(RECT);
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
    expect(cursorAt(canvas, HANDLE)).toBe(SELECT);
    expect(cursorAt(canvas, BODY)).toBe(SELECT);
  });

  it("a cursor the host set under Select stays, over the selected mark too", () => {
    const { doc, canvas } = mount("select");
    canvas.style.cursor = "grab";
    expect(cursorAt(canvas, PAPER)).toBe("grab");
    expect(cursorAt(canvas, BODY)).toBe("grab");
    doc.setTool("select"); // the same tool: no change
    expect(cursorAt(canvas, HANDLE)).toBe("grab");
  });

  describe("a host with cursors of its own", () => {
    /** The host writes the canvas's cursor at every move, before the view hears of it, as doodl-notes does. */
    const writing = (canvas: HTMLCanvasElement, cursorFor: (at: At) => string): (() => void) => {
      const onMove = (e: MouseEvent): void => {
        canvas.style.cursor = cursorFor([e.clientX, e.clientY]);
      };
      window.addEventListener("mousemove", onMove, true);
      return () => window.removeEventListener("mousemove", onMove, true);
    };

    it("that writes one at every move: it stays over paper, marks and handles, and through a drag", () => {
      const { doc, canvas } = mount("rect");
      doc.setTool("select"); // the view gives the canvas the arrow
      const stop = writing(canvas, ([x, y]) =>
        x === HANDLE[0] && y === HANDLE[1] ? "nwse-resize" : x > 20 ? "move" : "cell"
      );
      try {
        // from a handle the view knows too to paper where it would show the arrow
        expect(cursorAt(canvas, HANDLE)).toBe("nwse-resize");
        expect(cursorAt(canvas, PAPER)).toBe("cell");
        expect(cursorAt(canvas, BODY)).toBe("move");
        // further than the mark reaches, by the host's own rule
        expect(cursorAt(canvas, [150, 90])).toBe("move");
        expect(cursorAt(canvas, PAPER)).toBe("cell");
        hover(canvas, ...BODY);
        canvas.style.cursor = "all-scroll";
        down(canvas, ...BODY);
        expect(canvas.style.cursor).toBe("all-scroll");
        up(...BODY);
      } finally {
        stop();
      }
      // With the host's own on the canvas and the pointer at rest, a redraw leaves it too
      canvas.style.cursor = "wait";
      doc.clearSelection();
      expect(canvas.style.cursor).toBe("wait");
    });

    it("that writes one from the start, with Select: the one it had during a press is not the canvas's own", () => {
      const { canvas } = mount("select");
      const stop = writing(canvas, ([x]) => (x > 20 ? "move" : "default"));
      try {
        expect(cursorAt(canvas, BODY)).toBe("move");
        canvas.style.cursor = "grabbing"; // the host's, as the press begins
        down(canvas, ...BODY);
        up(...BODY);
        expect(canvas.style.cursor).toBe("grabbing"); // and the host's to take away
        expect(cursorAt(canvas, BODY)).toBe("move");
        expect(cursorAt(canvas, [150, 90])).toBe("move");
        expect(cursorAt(canvas, PAPER)).toBe("default");
      } finally {
        stop();
      }
    });

    it("that sets one over the view's: it stays until the host clears it, or a tool change", () => {
      const { doc, canvas } = mount("rect");
      expect(cursorAt(canvas, HANDLE)).toBe("nwse-resize");
      canvas.style.cursor = "wait";
      expect(cursorAt(canvas, PAPER)).toBe("wait");
      expect(cursorAt(canvas, BODY)).toBe("wait");
      canvas.style.cursor = "";
      expect(cursorAt(canvas, BODY)).toBe("move");
      expect(cursorAt(canvas, PAPER)).toBe(RECT);
      canvas.style.cursor = "wait";
      doc.setTool("ellipse");
      expect(canvas.style.cursor).toBe(own("ellipse"));
      expect(cursorAt(canvas, BODY)).toBe("move");
    });

    it("that puts the view's own back after one of its own: the view goes on", () => {
      const { canvas } = mount("rect");
      const before = cursorAt(canvas, BODY);
      canvas.style.cursor = "wait";
      hover(canvas, ...PAPER);
      canvas.style.cursor = before;
      expect(cursorAt(canvas, PAPER)).toBe(RECT);
    });

    it("that clears the one it had before the view: it does not come back", () => {
      const { doc } = mount("select");
      const { canvas } = createPaper();
      canvas.style.cursor = "help";
      const view = createPageView(doc, "p", canvas);
      expect(cursorAt(canvas, PAPER)).toBe("help");
      expect(cursorAt(canvas, BODY)).toBe("move");
      canvas.style.cursor = "";
      expect(cursorAt(canvas, PAPER)).toBe("");
      expect(cursorAt(canvas, BODY)).toBe("move");
      view.destroy();
      expect(canvas.style.cursor).toBe("");
    });

    // (An element around the canvas: `tool-cursor.browser.test.tsx` of doodl-react, as jsdom inherits no cursor.)
    it("in a style sheet: under Select it shows from the start, and again when the pointer leaves the mark", () => {
      const sheet = document.createElement("style");
      sheet.textContent = "canvas { cursor: grab }";
      document.body.append(sheet);
      const { doc, canvas } = mount("select");
      expect(canvas.style.cursor).toBe("");
      expect(cursorAt(canvas, BODY)).toBe("move");
      expect(cursorAt(canvas, PAPER)).toBe(""); // nothing of the canvas's own over the host's
      expect(cursorAt(canvas, HANDLE)).toBe("nwse-resize");
      doc.clearSelection();
      expect(canvas.style.cursor).toBe("");
      doc.setTool("rect"); // a tool change still writes over it
      expect(canvas.style.cursor).toBe(RECT);
    });

    it("that mounts the canvas late, or another in its place: the new one starts from its own", () => {
      const { doc, view, canvas } = mount("rect");
      expect(cursorAt(canvas, BODY)).toBe("move");
      canvas.style.cursor = "wait"; // what the host did to the old canvas is not the new one's
      view.destroy();
      const late = addPage(doc, "p");
      expect(late.canvas.style.cursor).toBe(RECT);
      expect(cursorAt(late.canvas, HANDLE)).toBe("nwse-resize");
      expect(cursorAt(late.canvas, PAPER)).toBe(RECT);
      expect(canvas.style.cursor).toBe("wait");
    });
  });

  it("each page by its own selection", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    doc.setPageShapes("1", [markA()]);
    doc.select(["a"]);
    const one = addPage(doc, "1");
    const two = addPage(doc, "2");
    expect(cursorAt(one.canvas, HANDLE)).toBe("nwse-resize");
    expect(cursorAt(two.canvas, HANDLE)).toBe(RECT);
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
