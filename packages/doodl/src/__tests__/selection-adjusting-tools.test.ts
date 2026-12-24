// @vitest-environment jsdom
/**
 * `selectionAdjustingTools` (council round 7; accepted by the owner 2026-12-07), on the new engine only.
 *
 * With a listed drawing tool active, a press on the selection's handles or on a selected,
 * editable mark is Select's own gesture (resize or move) and the tool stays active; a press
 * anywhere else draws. With any other drawing tool every press draws. Routing is the page
 * view's, so most cases run on a document and a view; the option, the getter and setter, the
 * events and Escape run on `createDoodl`.
 *
 * The page is 200 x 100. "a" (selected unless a test says otherwise) is 60 x 40 at (40, 30):
 * its bottom-right handle is at (100, 70), its body is filled, so (70, 50) is on it.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnnotationDocument, type AnnotationDocument } from "../document/annotation-document";
import type { AnnotationDocumentOptions } from "../document/types";
import { createDoodl, type Doodl, type DoodlOptions } from "../doodl";
import type { PageViewOptions } from "../page-view";
import { getToolCursor, type CanvasDrawTool } from "../tools";
import type { DrawShape, DrawTool } from "../types";
import {
  addView,
  click,
  createCanvas,
  down,
  drag,
  hover,
  mountView,
  move,
  pointerEvent,
  rect,
  touchDrag,
  up,
  useViewRig,
  type ViewRig,
} from "./page-view-harness";

useViewRig();

const ALL: readonly CanvasDrawTool[] = ["rect", "ellipse", "polygon", "freehand", "highlight", "text"];
const DEFAULT: readonly CanvasDrawTool[] = ["rect", "ellipse", "polygon", "text"];

type At = [number, number];
const HANDLE: At = [100, 70];
const BODY: At = [70, 50];
const PAPER: At = [10, 10];

const A = { x: 40, y: 30, width: 60, height: 40 };
const markA = (extra: Record<string, unknown> = {}): DrawShape => rect("a", A.x, A.y, A.width, A.height, extra);

const FIXED = {
  persisted: true,
  selectable: true,
  editable: false,
  tracked: true,
  deletable: true,
  zOrder: 100,
  styleMode: "normal",
};

/** The list is the document's, the rest is the view's. */
type Options = PageViewOptions & Pick<AnnotationDocumentOptions, "selectionAdjustingTools">;

/** A view with the marks `marks`, "a" selected, then `tool` active. */
function mount(
  tool: DrawTool,
  { selectionAdjustingTools, ...view }: Options = {},
  marks: DrawShape[] = [markA()],
  selected: string[] = ["a"]
): ViewRig {
  const rig = mountView({
    doc: { selectionAdjustingTools },
    view: { getText: () => "new", ...view },
  });
  rig.doc.setPageShapes("p", marks);
  rig.doc.select(selected);
  rig.doc.setTool(tool);
  return rig;
}

const mark = (doc: AnnotationDocument, id = "a", page = "p"): Record<string, unknown> =>
  doc.getPageShapes(page).find((s) => s.id === id) as unknown as Record<string, unknown>;

/** The press drew: a new mark, or a polygon opened by its first click. */
const drew = (doc: AnnotationDocument, before: number): boolean =>
  doc.getPageShapes("p").length > before || doc.gesture?.multiClick === true;

describe("which press adjusts and which draws", () => {
  for (const tool of ALL) {
    for (const [name, list] of [
      ["listed", [tool]],
      ["not listed", ALL.filter((t) => t !== tool)],
      ["[]", []],
    ] as const) {
      const adjusts = name === "listed";
      const options = { selectionAdjustingTools: list };

      it(`${tool}, ${name}: a press on a handle ${adjusts ? "resizes" : "draws"}`, () => {
        const { doc, canvas } = mount(tool, options);
        drag(canvas, HANDLE, [120, 90]);
        expect(mark(doc)).toMatchObject(adjusts ? { ...A, width: 80, height: 60 } : A);
        expect(drew(doc, 1)).toBe(!adjusts);
        expect(doc.tool).toBe(tool);
      });

      it(`${tool}, ${name}: a press on the selected mark ${adjusts ? "moves it" : "draws"}`, () => {
        const { doc, canvas } = mount(tool, options);
        drag(canvas, BODY, [90, 60]);
        expect(mark(doc)).toMatchObject(adjusts ? { ...A, x: 60, y: 40 } : A);
        expect(drew(doc, 1)).toBe(!adjusts);
        expect(doc.tool).toBe(tool);
      });

      it(`${tool}, ${name}: a press on bare paper draws`, () => {
        const { doc, canvas } = mount(tool, options);
        drag(canvas, PAPER, [30, 24]);
        expect(mark(doc)).toMatchObject(A);
        expect(drew(doc, 1)).toBe(true);
      });

      it(`${tool}, ${name}: a press on a mark that is not selected draws and selects nothing at the press`, () => {
        const { doc, canvas } = mount(tool, options, [markA(), rect("b", 130, 30, 40, 40)]);
        const onB: At = [150, 50];
        down(canvas, ...onB);
        expect(doc.getSelection().ids).not.toContain("b");
        move(158, 52);
        move(165, 60);
        up(165, 60);
        expect(mark(doc, "b")).toMatchObject({ x: 130, y: 30, width: 40, height: 40 });
        expect(drew(doc, 2)).toBe(true);
      });

      it(`${tool}, ${name}: a press on a selected mark that cannot be edited draws`, () => {
        for (const at of [BODY, HANDLE]) {
          const { doc, canvas } = mount(tool, options, [markA({ behavior: FIXED })]);
          drag(canvas, at, [at[0] + 20, at[1] + 10]);
          expect(mark(doc)).toMatchObject(A);
          expect(drew(doc, 1)).toBe(true);
        }
      });
    }
  }

  it("by default Rect, Oval, Polygon and Text adjust; Pen and Highlight draw", () => {
    expect(mountView().doc.selectionAdjustingTools).toEqual(DEFAULT);
    for (const tool of ALL) {
      const { doc, canvas } = mount(tool);
      drag(canvas, HANDLE, [120, 90]);
      expect(drew(doc, 1), tool).toBe(!DEFAULT.includes(tool));
    }
  });

  it("draw a rect, then drag its handle and its body with the Rect tool still active (the owner's report)", () => {
    const { doc, canvas } = mountView({ doc: { tool: "rect", style: rect("s", 0, 0, 1, 1).style } });
    drag(canvas, [40, 30], [100, 70]);
    const id = doc.getPageShapes("p")[0]!.id;
    expect(doc.getSelection().ids).toEqual([id]);
    drag(canvas, HANDLE, [120, 80]);
    expect(mark(doc, id)).toMatchObject({ x: 40, y: 30, width: 80, height: 50 });
    drag(canvas, BODY, [80, 55]);
    expect(mark(doc, id)).toMatchObject({ x: 50, y: 35, width: 80, height: 50 });
    expect(doc.getPageShapes("p")).toHaveLength(1);
    drag(canvas, [5, 5], [25, 20]);
    expect(doc.getPageShapes("p")).toHaveLength(2);
  });

  it("a Pen stroke that starts on the last stroke draws (crossing a t)", () => {
    const { doc, canvas } = mountView({ doc: { tool: "freehand" } });
    drag(canvas, [60, 20], [60, 80]);
    const stem = doc.getPageShapes("p")[0]!;
    expect(doc.getSelection().ids).toEqual([stem.id]);
    drag(canvas, [60, 40], [90, 40]);
    expect(doc.getPageShapes("p")).toHaveLength(2);
    expect(doc.getPageShapes("p")[0]).toEqual(stem);
  });

  it("several selected marks: a press on one moves them all, and on the frame's handle resizes them all", () => {
    const { doc, canvas } = mount("rect", {}, [markA(), rect("b", 130, 30, 40, 40)], ["a", "b"]);
    drag(canvas, BODY, [75, 55]);
    expect(mark(doc, "a")).toMatchObject({ x: 45, y: 35 });
    expect(mark(doc, "b")).toMatchObject({ x: 135, y: 35 });
    drag(canvas, [175, 75], [185, 85]);
    expect(mark(doc, "a")["width"]).toBeGreaterThan(60);
    expect(mark(doc, "b")["width"]).toBeGreaterThan(40);
    expect(doc.getPageShapes("p")).toHaveLength(2);
  });

  it("a selected mark that lies under one that is not selected: the press draws", () => {
    const { doc, canvas } = mount("rect", {}, [markA(), rect("top", 60, 40, 30, 20)]);
    drag(canvas, BODY, [120, 90]);
    expect(mark(doc)).toMatchObject(A);
    expect(doc.getPageShapes("p")).toHaveLength(3);
  });

  it("an adjusting press with Text never asks for a text", () => {
    const getText = vi.fn(() => "new");
    const { doc, canvas } = mount("text", { getText });
    drag(canvas, BODY, [80, 55]);
    drag(canvas, [110, 75], [120, 80]);
    expect(getText).not.toHaveBeenCalled();
    expect(doc.getPageShapes("p")).toHaveLength(1);
    click(canvas, ...PAPER);
    expect(getText).toHaveBeenCalledTimes(1);
  });

  it("the text-selection tools adjust nothing", () => {
    for (const tool of ["text-highlight", "text-unhighlight"] as const) {
      const { doc, canvas } = mount(tool);
      drag(canvas, HANDLE, [120, 90]);
      drag(canvas, BODY, [80, 55]);
      expect(mark(doc)).toMatchObject(A);
      expect(doc.getPageShapes("p")).toHaveLength(1);
    }
  });

  it("the Select tool is as before with any list: two presses, and no list turns its handles off", () => {
    const { doc, canvas } = mount("select", { selectionAdjustingTools: [] });
    drag(canvas, HANDLE, [120, 90]);
    expect(mark(doc)).toMatchObject({ ...A, width: 80, height: 60 });
    doc.clearSelection();
    drag(canvas, BODY, [80, 55]);
    expect(mark(doc)).toMatchObject({ x: 40, y: 30 }); // the first press only selects
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("read-only: nothing is adjusted or drawn, whatever the list", () => {
    const { doc, canvas } = mount("rect", { selectionAdjustingTools: ALL });
    doc.setReadOnly(true);
    drag(canvas, HANDLE, [120, 90]);
    drag(canvas, BODY, [80, 55]);
    expect(doc.getPageShapes("p")).toHaveLength(1);
    expect(mark(doc)).toMatchObject(A);
  });
});

describe("the adjusting press keeps its gesture", () => {
  it("one undo step per adjustment; a click that does not move makes none", () => {
    const { doc, canvas } = mount("rect");
    doc.clearHistory();
    click(canvas, ...BODY);
    click(canvas, ...HANDLE);
    expect(doc.canUndo()).toBe(false);
    drag(canvas, HANDLE, [120, 90], 8);
    drag(canvas, BODY, [75, 55], 8);
    expect(doc.undo()).toBe(true);
    expect(mark(doc)).toMatchObject({ ...A, width: 80, height: 60 });
    expect(doc.undo()).toBe(true);
    expect(mark(doc)).toMatchObject(A);
    expect(doc.canUndo()).toBe(false);
  });

  it("Shift never toggles the selection; on a handle it keeps the proportions", () => {
    const { doc, canvas } = mount("rect");
    const changed = vi.fn();
    doc.on("selectionChange", changed);
    drag(canvas, BODY, [80, 55], 4, { shiftKey: true });
    expect(mark(doc)).toMatchObject({ x: 50, y: 35 });
    drag(canvas, [110, 75], [140, 76], 4, { shiftKey: true });
    const { width, height } = mark(doc) as { width: number; height: number };
    expect(width).toBeGreaterThan(60);
    expect(width / height).toBeCloseTo(60 / 40);
    expect(changed).not.toHaveBeenCalled();
  });

  it("a setTool during it drops the adjustment, and the release does nothing", () => {
    const { doc, canvas } = mount("rect");
    down(canvas, ...HANDLE);
    move(120, 90);
    doc.setTool("ellipse");
    move(130, 95);
    up(130, 95);
    expect(doc.getPageShapes("p")).toHaveLength(1);
    expect(mark(doc)).toMatchObject(A);
    expect(doc.gesture).toBeNull();
  });

  it("read-only turned on during it puts the mark back; turned off, the tool adjusts again", () => {
    const { doc, canvas } = mount("rect");
    doc.clearHistory();
    down(canvas, ...HANDLE);
    move(120, 90);
    doc.setReadOnly(true);
    expect(doc.gesture).toBeNull();
    expect(mark(doc)).toMatchObject(A);
    expect(canvas.style.cursor).toBe("");
    move(130, 95);
    doc.setReadOnly(false); // the same press goes on, and does nothing
    expect(canvas.style.cursor).toBe(getToolCursor("rect", doc.style.stroke));
    move(140, 95);
    up(140, 95);
    expect(doc.getPageShapes("p")).toHaveLength(1);
    expect(mark(doc)).toMatchObject(A);
    expect(doc.canUndo()).toBe(false);
    drag(canvas, HANDLE, [120, 90]);
    expect(mark(doc)).toMatchObject({ ...A, width: 80, height: 60 });
  });

  it("destroying the view during it puts the mark back and frees the document", () => {
    const { doc, view, canvas } = mount("rect");
    doc.clearHistory();
    down(canvas, ...HANDLE);
    move(120, 90);
    view.destroy();
    expect(doc.gesture).toBeNull();
    expect(canvas.style.cursor).toBe("");
    move(130, 95);
    up(130, 95);
    expect(mark(doc)).toMatchObject(A);
    expect(doc.getPageShapes("p")).toHaveLength(1);
    expect(doc.canUndo()).toBe(false);
    const next = addView(doc, "p");
    drag(next.canvas, HANDLE, [120, 90]);
    expect(mark(doc)).toMatchObject({ ...A, width: 80, height: 60 });
  });

  it("a new list during it leaves it alone; the next press follows the new list", () => {
    const { doc, canvas } = mount("rect");
    down(canvas, ...HANDLE);
    move(110, 80);
    doc.setSelectionAdjustingTools([]);
    move(120, 90);
    up(120, 90);
    expect(mark(doc)).toMatchObject({ ...A, width: 80, height: 60 });
    expect(doc.getPageShapes("p")).toHaveLength(1);
    drag(canvas, [120, 90], [140, 98]);
    expect(mark(doc)).toMatchObject({ ...A, width: 80, height: 60 });
    expect(doc.getPageShapes("p")).toHaveLength(2);
  });

  it("a host change that settles it: the drag goes on, as with Select", () => {
    const { doc, canvas } = mount("rect");
    down(canvas, ...BODY);
    move(80, 50);
    doc.setPageShapes("p", [markA({ y: 20 })]);
    move(90, 50);
    up(90, 50);
    expect(doc.getPageShapes("p")).toHaveLength(1);
    expect(mark(doc)).toMatchObject({ x: 50, y: 20 });
  });

  it("an open polygon takes its clicks on the handles and on the selected mark, and closes", () => {
    const { doc, canvas } = mount("polygon");
    const points: At[] = [PAPER, HANDLE, BODY, [10, 80]];
    for (const p of points) {
      hover(canvas, ...p);
      click(canvas, ...p);
    }
    expect(mark(doc)).toMatchObject(A);
    expect(doc.gesture?.multiClick).toBe(true);
    hover(canvas, ...PAPER);
    click(canvas, ...PAPER);
    expect(doc.gesture).toBeNull();
    expect(doc.getPageShapes("p")).toHaveLength(2);
    expect(doc.getPageShapes("p")[1]).toMatchObject({
      type: "polygon",
      points: points.map(([x, y]) => ({ x, y })),
    });
  });

  it("switching from vertex editing to a listed tool ends it: presses off the polygon draw", () => {
    const polygon = {
      id: "poly",
      type: "polygon",
      points: [{ x: 40, y: 30 }, { x: 100, y: 30 }, { x: 100, y: 70 }, { x: 40, y: 70 }],
      style: markA().style,
    } as DrawShape;
    const { doc, canvas } = mount("select", {}, [polygon], ["poly"]);
    canvas.dispatchEvent(new MouseEvent("dblclick", { clientX: 70, clientY: 50, bubbles: true }));
    doc.setTool("rect");
    drag(canvas, PAPER, [30, 24]);
    expect(doc.getPageShapes("p")).toHaveLength(2);
  });
});

describe("touch", () => {
  it("with Rect a finger on the handle resizes, on the selected mark moves, elsewhere draws", () => {
    const { doc, canvas } = mount("rect");
    touchDrag(canvas, HANDLE, [120, 90]);
    expect(mark(doc)).toMatchObject({ ...A, width: 80, height: 60 });
    touchDrag(canvas, BODY, [80, 55]);
    expect(mark(doc)).toMatchObject({ x: 50, y: 35, width: 80, height: 60 });
    expect(doc.getPageShapes("p")).toHaveLength(1);
    touchDrag(canvas, PAPER, [30, 24]);
    expect(doc.getPageShapes("p")).toHaveLength(2);
    expect(canvas.style.touchAction).toBe("none");
  });

  it("the browser cancelling an adjusting finger puts the mark back", () => {
    const { doc, canvas } = mount("rect");
    canvas.dispatchEvent(pointerEvent("pointerdown", ...HANDLE));
    window.dispatchEvent(pointerEvent("pointermove", 120, 90));
    window.dispatchEvent(pointerEvent("pointercancel", 120, 90));
    expect(doc.gesture).toBeNull();
    expect(mark(doc)).toMatchObject(A);
    expect(doc.getPageShapes("p")).toHaveLength(1);
  });
});

describe("several pages", () => {
  function threePages(): { doc: AnnotationDocument; canvases: HTMLCanvasElement[] } {
    const doc = createAnnotationDocument();
    const canvases = ["1", "2", "3"].map((page) => addView(doc, page).canvas);
    doc.setPageShapes("1", [markA()]);
    doc.setPageShapes("2", [rect("b", A.x, A.y, A.width, A.height)]);
    doc.select(["a", "b"]);
    doc.setTool("rect");
    return { doc, canvases };
  }

  it("a press on page 2's handle resizes page 2's marks only; the selection stays", () => {
    const { doc, canvases } = threePages();
    drag(canvases[1]!, HANDLE, [120, 90]);
    expect(mark(doc, "b", "2")).toMatchObject({ ...A, width: 80, height: 60 });
    expect(mark(doc, "a", "1")).toMatchObject(A);
    expect(doc.getSelection().ids).toEqual(["a", "b"]);
  });

  it("where page 3 has no selection, the same point draws there and replaces the selection", () => {
    const { doc, canvases } = threePages();
    drag(canvases[2]!, HANDLE, [120, 90]);
    const drawn = doc.getPageShapes("3");
    expect(drawn).toHaveLength(1);
    expect(doc.getSelection().ids).toEqual([drawn[0]!.id]);
    expect(mark(doc, "a", "1")).toMatchObject(A);
    expect(mark(doc, "b", "2")).toMatchObject(A);
  });

  it("they follow one list, the document's: set once, also for a page mounted later", () => {
    const { doc, canvases } = threePages();
    doc.setSelectionAdjustingTools([]);
    drag(canvases[1]!, HANDLE, [120, 90]);
    expect(doc.getPageShapes("2")).toHaveLength(2);
    doc.setPageShapes("4", [rect("d", A.x, A.y, A.width, A.height)]);
    const { canvas } = addView(doc, "4");
    doc.select(["d"]);
    drag(canvas, HANDLE, [120, 90]);
    expect(doc.getPageShapes("4")).toHaveLength(2);
    expect(mark(doc, "d", "4")).toMatchObject(A);
  });

  it("while page 1's gesture runs, a press on page 2's handle or mark starts nothing at all", () => {
    const { doc, canvases } = threePages();
    doc.setActivePage("1");
    const held = doc.beginGesture("1", { kind: "move" })!;
    for (const at of [HANDLE, BODY]) {
      drag(canvases[1]!, at, [120, 90]);
      expect(held.active).toBe(true);
      expect(doc.activePageId).toBe("1");
      expect(doc.getSelection().ids).toEqual(["a", "b"]);
      expect(mark(doc, "b", "2")).toMatchObject(A);
      expect(doc.getPageShapes("2")).toHaveLength(1);
    }
    held.cancel();
    drag(canvases[1]!, HANDLE, [120, 90]);
    expect(mark(doc, "b", "2")).toMatchObject({ ...A, width: 80, height: 60 });
  });

  it("with a polygon open on page 1, a press on page 2's handle is the polygon tool's", () => {
    const { doc, canvases } = threePages();
    doc.setTool("polygon");
    click(canvases[0]!, ...PAPER);
    drag(canvases[1]!, HANDLE, [120, 90]);
    expect(mark(doc, "b", "2")).toMatchObject(A);
    expect(doc.gesture).toMatchObject({ pageId: "2", multiClick: true });
  });
});

describe("the facade", () => {
  const made: Doodl[] = [];
  afterEach(() => {
    for (const d of made.splice(0)) d.destroy();
  });

  function facade(options: DoodlOptions = {}): { doodl: Doodl; canvas: HTMLCanvasElement } {
    const canvas = createCanvas(200, 100);
    const doodl = createDoodl(canvas, { initialTool: "rect", ...options });
    made.push(doodl);
    doodl.setShapes([markA()]);
    doodl.select(["a"]);
    return { doodl, canvas };
  }

  it("what is set is copied in and out, and only the six canvas drawing tools are kept", () => {
    // as a JS host may write it
    const list = ["text-highlight", "select", "pen", "freehand", "rect"] as unknown as CanvasDrawTool[];
    const { doodl } = facade({ selectionAdjustingTools: list });
    expect(doodl.getSelectionAdjustingTools()).toEqual(["freehand", "rect"]);
    const set: CanvasDrawTool[] = ["text-unhighlight" as CanvasDrawTool, ...ALL];
    doodl.setSelectionAdjustingTools(set);
    set.length = 0;
    expect(doodl.getSelectionAdjustingTools()).toEqual(ALL);
    (doodl.getSelectionAdjustingTools() as CanvasDrawTool[]).length = 0;
    expect(doodl.getSelectionAdjustingTools()).toEqual(ALL);
  });

  it("the list a document hands out can't be changed, for it or for another document", () => {
    const doc = createAnnotationDocument();
    const push = (): number => (doc.selectionAdjustingTools as CanvasDrawTool[]).push("freehand");
    expect(push).toThrow(TypeError);
    expect(createAnnotationDocument().selectionAdjustingTools).toEqual(DEFAULT);
    doc.setSelectionAdjustingTools(["rect"]);
    expect(push).toThrow(TypeError);
    expect(doc.selectionAdjustingTools).toEqual(["rect"]);
  });

  it("the option, the getter and the setter; the host's array is copied", () => {
    const list: CanvasDrawTool[] = ["freehand"];
    const { doodl, canvas } = facade({ selectionAdjustingTools: list });
    list.push("rect");
    expect(doodl.getSelectionAdjustingTools()).toEqual(["freehand"]);
    drag(canvas, HANDLE, [120, 90]);
    expect(doodl.getAllShapes()).toHaveLength(2);
    doodl.select(["a"]);
    doodl.setSelectionAdjustingTools(["rect"]);
    expect(doodl.getSelectionAdjustingTools()).toEqual(["rect"]);
    drag(canvas, [40, 30], [30, 20]);
    expect(doodl.getAllShapes()).toHaveLength(2);
    expect(doodl.getAllShapes()[0]).toMatchObject({ x: 30, y: 20, width: 70, height: 50 });
    expect(facade().doodl.getSelectionAdjustingTools()).toEqual(DEFAULT);
  });

  it("an adjustment fires no toolChange and no selectionChange, and one stateChange", () => {
    const { doodl, canvas } = facade();
    const tool = vi.fn();
    const selection = vi.fn();
    const state = vi.fn();
    doodl.on("toolChange", tool);
    doodl.on("selectionChange", selection);
    doodl.on("stateChange", state);
    drag(canvas, HANDLE, [120, 90]);
    expect(doodl.getTool()).toBe("rect");
    expect(tool).not.toHaveBeenCalled();
    expect(selection).not.toHaveBeenCalled();
    expect(state).toHaveBeenCalledTimes(1);
    doodl.setSelectionAdjustingTools([]);
    expect(tool).not.toHaveBeenCalled();
    expect(state).toHaveBeenCalledTimes(1);
  });

  it("Escape during it puts the mark back; the tool and the selection stay", () => {
    const { doodl, canvas } = facade();
    down(canvas, ...HANDLE);
    move(120, 90);
    expect(doodl.getAllShapes()[0]).toMatchObject({ width: 80 });
    canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(doodl.getAllShapes()[0]).toMatchObject(A);
    up(120, 90);
    expect(doodl.getAllShapes()).toHaveLength(1);
    expect(doodl.getTool()).toBe("rect");
    expect(doodl.getSelectedIds()).toEqual(["a"]);
  });

  it("what onBeforePress changes is what the press sees", () => {
    const { doodl, canvas } = facade({
      onBeforePress: (e) => {
        if (e.altKey) doodl.deselectAll();
      },
    });
    drag(canvas, BODY, [80, 55], 4, { altKey: true });
    expect(doodl.getAllShapes()).toHaveLength(2);
    expect(doodl.getAllShapes()[0]).toMatchObject(A);
  });
});
