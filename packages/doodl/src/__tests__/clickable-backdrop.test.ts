// @vitest-environment jsdom
/**
 * Clickable backdrop marks: `ShapeBehavior.clickable`, glass-mode hit testing,
 * selectable-first priority, overlapping z-order priority, 4 px drag threshold,
 * release-off-shape suppression, draw-tool suppression, readOnly support,
 * multi-page duplicate backdrop ids, non-participation in selection/history,
 * and hover pointer cursor lifecycle.
 */

import { afterEach, describe, expect, it } from "vitest";
import { createAnnotationDocument } from "../document/annotation-document";
import type { ShapeClickEvent } from "../document/types";
import { createPageView, type PageView } from "../page-view";
import {
  filterClickableShapes,
  getShapeBounds,
  hitTestShape,
  isShapeClickable,
} from "../shapes/common/dispatch";
import type { PolygonShape } from "../shapes/polygon/types";
import type { RectShape } from "../shapes/rect/types";
import {
  extendBehavior,
  isClickable,
  isSelectable,
  SHAPE_BEHAVIORS,
  type ShapeBehavior,
  type ShapeBehaviorValue,
} from "../types/behavior";
import {
  click,
  drag,
  installCanvasStubs,
  mountDoodl,
  pointer,
  type Mounted,
} from "./doodl-harness";

const CLEANUP: (() => void)[] = [];

afterEach(() => {
  while (CLEANUP.length > 0) {
    CLEANUP.pop()?.();
  }
});

const FILL_STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };
const NO_PAINT_STYLE = { stroke: "none", strokeWidth: 0, fill: "none" };
const CLICKABLE_BACKDROP = extendBehavior("backdrop", { clickable: true });

function makeRect(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  opts: {
    behavior?: ShapeBehaviorValue;
    style?: RectShape["style"];
  } = {}
): RectShape {
  return {
    id,
    type: "rect",
    x,
    y,
    width,
    height,
    style: opts.style ?? FILL_STYLE,
    ...(opts.behavior !== undefined ? { behavior: opts.behavior } : {}),
  };
}

function mountMountedDoodl(
  options?: Parameters<typeof mountDoodl>[0],
  width = 240,
  height = 160
): Mounted {
  const m = mountDoodl(options, width, height);
  CLEANUP.push(() => m.destroy());
  return m;
}

function mountPageCanvas(
  doc: ReturnType<typeof createAnnotationDocument>,
  pageId: string | number,
  width = 240,
  height = 160,
  scale = 1
): { canvas: HTMLCanvasElement; view: PageView } {
  installCanvasStubs();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  document.body.appendChild(canvas);
  const view = createPageView(doc, pageId, canvas, { scale });
  CLEANUP.push(() => {
    view.destroy();
    canvas.remove();
  });
  return { canvas, view };
}

function dispatchPointerCancel(target: EventTarget, x: number, y: number): void {
  const e = new MouseEvent("pointercancel", {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
  });
  Object.defineProperties(e, {
    pointerId: { value: 1 },
    isPrimary: { value: true },
    pointerType: { value: "mouse" },
  });
  target.dispatchEvent(e);
}

describe("ShapeBehavior.clickable and hitTestShape glass mode", () => {
  it("defaults to false across all presets and undefined behavior", () => {
    expect(isClickable(undefined)).toBe(false);
    for (const preset of Object.keys(SHAPE_BEHAVIORS) as (keyof typeof SHAPE_BEHAVIORS)[]) {
      expect(isClickable(preset), preset).toBe(false);
      expect(isClickable(SHAPE_BEHAVIORS[preset]), preset).toBe(false);
    }
  });

  it("supports extendBehavior('backdrop', { clickable: true }) while keeping backdrop non-selectable", () => {
    const behavior = extendBehavior("backdrop", { clickable: true });
    expect(isClickable(behavior)).toBe(true);
    expect(isSelectable(behavior)).toBe(false);
    expect(behavior.persisted).toBe(false);
    expect(behavior.editable).toBe(false);
    expect(behavior.tracked).toBe(false);
    expect(behavior.deletable).toBe(false);
    expect(behavior.styleMode).toBe("glass");

    // Existing custom ShapeBehavior literals without `clickable` compile and resolve to false
    const legacyCustom: ShapeBehavior = {
      persisted: false,
      selectable: false,
      editable: false,
      tracked: false,
      deletable: false,
      zOrder: 5,
      styleMode: "normal",
    };
    expect(isClickable(legacyCustom)).toBe(false);

    const a = makeRect("a", 0, 0, 20, 20, { behavior });
    const b = makeRect("b", 0, 0, 20, 20, { behavior: "backdrop" });
    expect(isShapeClickable(a)).toBe(true);
    expect(isShapeClickable(b)).toBe(false);
    expect(filterClickableShapes([a, b]).map((s) => s.id)).toEqual(["a"]);
  });

  it("hitTestShape hits the interior of glass-mode shapes even with fill: 'none' and stroke: 'none'", () => {
    const glassBackdrop = makeRect("glass", 10, 10, 40, 30, {
      behavior: CLICKABLE_BACKDROP,
      style: NO_PAINT_STYLE,
    });
    expect(hitTestShape({ x: 30, y: 25 }, glassBackdrop)).toEqual({
      hit: true,
      onFill: true,
      onStroke: false,
    });
    expect(hitTestShape({ x: 0, y: 0 }, glassBackdrop).hit).toBe(false);
    expect(hitTestShape({ x: 5, y: 5 }, glassBackdrop, 0).hit).toBe(false);

    // Normal mode with fill/stroke "none" remains unhittable
    const invisibleNormal = makeRect("norm", 10, 10, 40, 30, {
      behavior: extendBehavior("backdrop", { clickable: true, styleMode: "normal" }),
      style: NO_PAINT_STYLE,
    });
    expect(hitTestShape({ x: 30, y: 25 }, invisibleNormal).hit).toBe(false);
  });

  it("does not add a 5-unit outer stroke tolerance halo to strokeWidth: 0 glass backdrops", () => {
    const glassUnstroked = makeRect("glass-no-stroke", 10, 10, 40, 30, {
      behavior: CLICKABLE_BACKDROP,
      style: NO_PAINT_STYLE,
    });

    // Interior and exact edges hit via glass fillOverride
    expect(hitTestShape({ x: 30, y: 25 }, glassUnstroked)).toEqual({
      hit: true,
      onFill: true,
      onStroke: false,
    });
    expect(hitTestShape({ x: 10, y: 10 }, glassUnstroked).hit).toBe(true);
    expect(hitTestShape({ x: 50, y: 40 }, glassUnstroked).hit).toBe(true);

    // 2 to 4 page units outside all four sides must miss under default tolerance (5)
    for (const offset of [2, 3, 4]) {
      expect(hitTestShape({ x: 10 - offset, y: 25 }, glassUnstroked).hit).toBe(false);
      expect(hitTestShape({ x: 50 + offset, y: 25 }, glassUnstroked).hit).toBe(false);
      expect(hitTestShape({ x: 30, y: 10 - offset }, glassUnstroked).hit).toBe(false);
      expect(hitTestShape({ x: 30, y: 40 + offset }, glassUnstroked).hit).toBe(false);
    }

    // Even if stroke color is non-"none", strokeWidth: 0 must not produce an outer halo
    const glassZeroWidthColor = makeRect("glass-zero-width", 10, 10, 40, 30, {
      behavior: CLICKABLE_BACKDROP,
      style: { stroke: "#000", strokeWidth: 0, fill: "none" },
    });
    expect(hitTestShape({ x: 30, y: 25 }, glassZeroWidthColor).hit).toBe(true);
    expect(hitTestShape({ x: 52, y: 25 }, glassZeroWidthColor).hit).toBe(false);
    expect(hitTestShape({ x: 54, y: 25 }, glassZeroWidthColor).hit).toBe(false);

    // Positive control: a stroked glass backdrop (strokeWidth > 0) still hits within stroke tolerance
    const glassStroked = makeRect("glass-stroked", 10, 10, 40, 30, {
      behavior: CLICKABLE_BACKDROP,
      style: { stroke: "none", strokeWidth: 2, fill: "none" },
    });
    expect(hitTestShape({ x: 53, y: 25 }, glassStroked)).toEqual({
      hit: true,
      onFill: false,
      onStroke: true,
    });
  });
});

describe("clickable backdrop hit priority and click lifecycle", () => {
  it("emits shapeClick for a plain click on a clickable glass backdrop with fill/stroke none", () => {
    const m = mountMountedDoodl();
    const events: ShapeClickEvent[] = [];
    m.doodl.on("shapeClick", (e) => events.push(e));
    const mark = makeRect("bg-1", 20, 20, 60, 40, {
      behavior: CLICKABLE_BACKDROP,
      style: NO_PAINT_STYLE,
    });
    m.doodl.setShapes([mark]);

    click(m.canvas, 45, 35);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      id: "bg-1",
      pageId: "main",
      point: { x: 45, y: 35 },
      bounds: getShapeBounds(mark),
      modifiers: { shift: false, ctrl: false, alt: false },
    });
    expect(events[0]!.shape.id).toBe("bg-1");
    expect(events[0]!.shape.pageId).toBe("main");
  });

  it("never emits shapeClick for non-clickable backdrop shapes", () => {
    const m = mountMountedDoodl();
    const events: ShapeClickEvent[] = [];
    m.doodl.on("shapeClick", (e) => events.push(e));
    m.doodl.setShapes([makeRect("bg-plain", 20, 20, 60, 40, { behavior: "backdrop" })]);

    click(m.canvas, 45, 35);
    expect(events).toHaveLength(0);
  });

  it("gives selectable marks priority over clickable backdrops even when clickable has higher zOrder", () => {
    const m = mountMountedDoodl();
    const events: ShapeClickEvent[] = [];
    m.doodl.on("shapeClick", (e) => events.push(e));
    const selectable = makeRect("sel", 20, 20, 60, 40, {
      behavior: extendBehavior("interactive", { zOrder: 10 }),
    });
    const highZBackdrop = makeRect("bg-high", 20, 20, 60, 40, {
      behavior: extendBehavior("backdrop", { clickable: true, zOrder: 500 }),
    });
    m.doodl.setShapes([selectable, highZBackdrop]);

    click(m.canvas, 40, 35);

    expect(events).toHaveLength(0);
    expect(m.doodl.getSelectedIds()).toEqual(["sel"]);
  });

  it("picks the visually topmost clickable backdrop by zOrder (and array order on ties)", () => {
    const m = mountMountedDoodl();
    const events: ShapeClickEvent[] = [];
    m.doodl.on("shapeClick", (e) => events.push(e));

    const higherZ = makeRect("bg-z50", 20, 20, 60, 40, {
      behavior: extendBehavior("backdrop", { clickable: true, zOrder: 50 }),
    });
    const lowerZ = makeRect("bg-z10", 20, 20, 60, 40, {
      behavior: extendBehavior("backdrop", { clickable: true, zOrder: 10 }),
    });
    // Even though lowerZ is later in the array, higherZ paints on top and must win
    m.doodl.setShapes([higherZ, lowerZ]);

    click(m.canvas, 40, 35);
    expect(events.map((e) => e.id)).toEqual(["bg-z50"]);

    // Equal zOrder: later in array paints on top and wins
    events.length = 0;
    const first = makeRect("bg-first", 20, 20, 60, 40, { behavior: CLICKABLE_BACKDROP });
    const second = makeRect("bg-second", 20, 20, 60, 40, { behavior: CLICKABLE_BACKDROP });
    m.doodl.setShapes([first, second]);

    click(m.canvas, 40, 35);
    expect(events.map((e) => e.id)).toEqual(["bg-second"]);
  });

  it("enforces the 4 px CSS drag threshold (<= 4 px fires, > 4 px suppressed even if returning)", () => {
    const m = mountMountedDoodl();
    const events: ShapeClickEvent[] = [];
    m.doodl.on("shapeClick", (e) => events.push(e));
    m.doodl.setShapes([makeRect("bg", 10, 10, 120, 80, { behavior: CLICKABLE_BACKDROP })]);

    // Tiny press jitter <= 4 px (3, 2 -> hypot ~3.61) fires
    pointer(m.canvas, "down", 40, 40);
    pointer(m.canvas, "move", 43, 42);
    pointer(m.canvas, "up", 43, 42);
    expect(events).toHaveLength(1);

    // Exact 4 px movement fires
    pointer(m.canvas, "down", 40, 40);
    pointer(m.canvas, "move", 44, 40);
    pointer(m.canvas, "up", 44, 40);
    expect(events).toHaveLength(2);

    // > 4 px drag suppressed
    drag(m.canvas, [40, 40], [45, 40], {}, 2);
    expect(events).toHaveLength(2);

    // > 4 px move away then back to origin before pointerup is still suppressed (latched)
    pointer(m.canvas, "down", 40, 40);
    pointer(m.canvas, "move", 60, 40);
    pointer(m.canvas, "move", 40, 40);
    pointer(m.canvas, "up", 40, 40);
    expect(events).toHaveLength(2);

    // Direct pointerup > 4 px without intermediate move is also suppressed
    pointer(m.canvas, "down", 40, 40);
    pointer(m.canvas, "up", 45, 40);
    expect(events).toHaveLength(2);
  });

  it("suppresses shapeClick when pointer releases off-shape, onto a selectable mark, or onto another clickable backdrop", () => {
    const m = mountMountedDoodl();
    const events: ShapeClickEvent[] = [];
    m.doodl.on("shapeClick", (e) => events.push(e));
    m.doodl.setShapes([
      makeRect("bg", 20, 20, 20, 20, {
        behavior: CLICKABLE_BACKDROP,
        style: NO_PAINT_STYLE,
      }),
      makeRect("sel", 41, 20, 20, 20, {
        style: { stroke: "none", strokeWidth: 0, fill: "#ff0" },
      }),
    ]);

    // Positive control: pointerdown/up at (39, 30) genuinely arms & fires on bg (not hitting sel)
    click(m.canvas, 39, 30);
    expect(events.map((e) => e.id)).toEqual(["bg"]);
    expect(m.doodl.getSelectedIds()).toEqual([]);
    events.length = 0;

    // Release 1.5 px off right edge of bg into empty gap at x=40.5 (beyond bg's hit boundary, within 4 px drag threshold)
    pointer(m.canvas, "down", 39, 30);
    pointer(m.canvas, "up", 40.5, 30);
    expect(events).toHaveLength(0);

    // Release 3 px right onto selectable shape (within 4 px drag threshold; down armed bg, up hits sel)
    pointer(m.canvas, "down", 39, 30);
    pointer(m.canvas, "up", 42, 30);
    expect(events).toHaveLength(0);
    expect(m.doodl.getSelectedIds()).toEqual([]);

    // Release off-shape far beyond bg's top edge (within 4 px drag threshold, onto empty canvas)
    pointer(m.canvas, "down", 30, 21);
    pointer(m.canvas, "up", 30, 18);
    expect(events).toHaveLength(0);

    // Release onto a second overlapping clickable backdrop with higher zOrder (within 4 px drag threshold)
    const bgLower = makeRect("bg-lower", 20, 60, 40, 30, {
      behavior: extendBehavior("backdrop", { clickable: true, zOrder: 10 }),
      style: NO_PAINT_STYLE,
    });
    const bgUpper = makeRect("bg-upper", 40, 60, 40, 30, {
      behavior: extendBehavior("backdrop", { clickable: true, zOrder: 20 }),
      style: NO_PAINT_STYLE,
    });
    m.doodl.setShapes([bgLower, bgUpper]);

    // Positive controls for both halves
    click(m.canvas, 39, 75);
    click(m.canvas, 41, 75);
    expect(events.map((e) => e.id)).toEqual(["bg-lower", "bg-upper"]);
    events.length = 0;

    // Press on bg-lower (x=39), release 2 px right onto overlapping bg-upper (x=41) -> suppressed
    pointer(m.canvas, "down", 39, 75);
    pointer(m.canvas, "up", 41, 75);
    expect(events).toHaveLength(0);

    // Press on bg-upper (x=41), release 2 px left onto bg-lower (x=39) -> suppressed
    pointer(m.canvas, "down", 41, 75);
    pointer(m.canvas, "up", 39, 75);
    expect(events).toHaveLength(0);
  });

  it("suppresses shapeClick when modifier keys are held, or on resize handle / vertex-edit exit / cancel", () => {
    const m = mountMountedDoodl();
    const events: ShapeClickEvent[] = [];
    m.doodl.on("shapeClick", (e) => events.push(e));

    const bg = makeRect("bg", 10, 10, 120, 80, { behavior: CLICKABLE_BACKDROP });
    const sel = makeRect("sel", 10, 10, 40, 40, {
      style: { stroke: "none", strokeWidth: 0, fill: "#ff0", fillOpacity: 0.3 },
    });
    m.doodl.setShapes([bg, sel]);

    // Modifier clicks suppressed
    click(m.canvas, 90, 50, { shift: true });
    click(m.canvas, 90, 50, { ctrl: true });
    click(m.canvas, 90, 50, { alt: true });
    expect(events).toHaveLength(0);

    // Resize handle on selected shape (right edge x=50, handle extends to x=58) wins over bg
    m.doodl.select(["sel"]);
    click(m.canvas, 54, 30);
    expect(events).toHaveLength(0);

    // Mid-press pointercancel suppresses click
    pointer(m.canvas, "down", 90, 50);
    dispatchPointerCancel(window, 90, 50);
    pointer(m.canvas, "up", 90, 50);
    expect(events).toHaveLength(0);

    // Mid-press tool change suppresses click
    pointer(m.canvas, "down", 90, 50);
    m.doodl.setTool("rect");
    pointer(m.canvas, "up", 90, 50);
    expect(events).toHaveLength(0);

    // Exiting polygon vertex-edit mode onto a clickable backdrop suppresses shapeClick
    m.doodl.setTool("select");
    const poly: PolygonShape = {
      id: "poly",
      type: "polygon",
      points: [
        { x: 10, y: 10 },
        { x: 50, y: 10 },
        { x: 30, y: 40 },
      ],
      style: FILL_STYLE,
    };
    m.doodl.setShapes([bg, poly]);
    m.canvas.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true, clientX: 30, clientY: 20 })
    );
    // Click outside polygon onto bg exits vertex edit without firing shapeClick
    click(m.canvas, 90, 50);
    expect(events).toHaveLength(0);
    // Subsequent plain click on bg now fires normally
    click(m.canvas, 90, 50);
    expect(events).toHaveLength(1);
  });

  it("never fires shapeClick for drawing tools (rect, highlight, text-highlight, etc.)", () => {
    const m = mountMountedDoodl();
    const events: ShapeClickEvent[] = [];
    m.doodl.on("shapeClick", (e) => events.push(e));
    m.doodl.setShapes([makeRect("bg", 10, 10, 120, 80, { behavior: CLICKABLE_BACKDROP })]);

    for (const tool of ["rect", "ellipse", "freehand", "highlight", "text", "text-highlight"] as const) {
      m.doodl.setTool(tool);
      click(m.canvas, 50, 40);
    }
    expect(events).toHaveLength(0);
  });

  it("fires shapeClick in readOnly mode even if document.tool was a draw tool", () => {
    const doc = createAnnotationDocument({
      tool: "text-highlight",
      readOnly: true,
    });
    const { canvas } = mountPageCanvas(doc, "1");
    const events: ShapeClickEvent[] = [];
    doc.on("shapeClick", (e) => events.push(e));
    doc.setPageShapes("1", [makeRect("bg", 20, 20, 60, 40, { behavior: CLICKABLE_BACKDROP })]);

    click(canvas, 45, 35);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: "bg", pageId: "1" });
  });

  it("reports exact pageId, shape, and bounds for duplicate backdrop IDs across pages", () => {
    const doc = createAnnotationDocument();
    const p1 = mountPageCanvas(doc, 1, 200, 150, 2);
    const p2 = mountPageCanvas(doc, 2, 200, 150, 1);

    const p1Mark = makeRect("shared-id", 10, 10, 30, 20, { behavior: CLICKABLE_BACKDROP });
    const p2Mark = makeRect("shared-id", 40, 50, 60, 30, { behavior: CLICKABLE_BACKDROP });
    doc.setPageShapes(1, [p1Mark]);
    doc.setPageShapes(2, [p2Mark]);

    const events: ShapeClickEvent[] = [];
    doc.on("shapeClick", (e) => events.push(e));

    // Page 1 has scale=2, so page point (20, 15) is CSS (40, 30)
    click(p1.canvas, 40, 30);
    // Page 2 has scale=1, so page point (60, 60) is CSS (60, 60)
    click(p2.canvas, 60, 60);

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      id: "shared-id",
      pageId: "1",
      point: { x: 20, y: 15 },
      bounds: { x: 10, y: 10, width: 30, height: 20 },
    });
    expect(events[0]!.shape.pageId).toBe("1");

    expect(events[1]).toMatchObject({
      id: "shared-id",
      pageId: "2",
      point: { x: 60, y: 60 },
      bounds: { x: 40, y: 50, width: 60, height: 30 },
    });
    expect(events[1]!.shape.pageId).toBe("2");
  });

  it("never puts clickable backdrop marks into selection, selectAll, deleteSelected, or undo history", () => {
    const m = mountMountedDoodl();
    const bg = makeRect("bg", 20, 20, 60, 40, { behavior: CLICKABLE_BACKDROP });
    const sel = makeRect("sel", 120, 20, 40, 40);
    m.doodl.setShapes([bg, sel]);

    click(m.canvas, 40, 35);
    expect(m.doodl.getSelectedIds()).toEqual([]);
    expect(m.doodl.canUndo()).toBe(false);

    // Direct select() rejects clickable backdrop
    m.doodl.select(["bg"]);
    expect(m.doodl.getSelectedIds()).toEqual([]);

    // selectAll() selects only selectable marks, never clickable backdrops
    m.doodl.selectAll();
    expect(m.doodl.getSelectedIds()).toEqual(["sel"]);

    // deleteSelected() removes only sel, keeping bg intact
    m.doodl.deleteSelected();
    expect(m.doodl.getAllShapes().map((s) => s.id)).toEqual(["bg"]);
    expect(m.doodl.getShapes()).toEqual([]);
  });
});

describe("hover pointer cursor for clickable backdrops", () => {
  it("shows pointer on clickable backdrop and resets on mouseleave, selectable hover, resize handle, tool change, and destroy", () => {
    const m = mountMountedDoodl();
    const bg = makeRect("bg", 10, 10, 140, 80, { behavior: CLICKABLE_BACKDROP });
    const plainBg = makeRect("plain", 160, 10, 40, 40, { behavior: "backdrop" });
    const sel = makeRect("sel", 10, 10, 40, 40, {
      style: { stroke: "none", strokeWidth: 0, fill: "#ff0", fillOpacity: 0.3 },
    });
    m.doodl.setShapes([bg, plainBg, sel]);

    expect(m.canvas.style.cursor).toBe("default");

    // Hover non-clickable backdrop stays default
    pointer(m.canvas, "move", 180, 30);
    expect(m.canvas.style.cursor).toBe("default");

    // Hover clickable backdrop switches to pointer
    pointer(m.canvas, "move", 90, 50);
    expect(m.canvas.style.cursor).toBe("pointer");

    // Hover onto overlapping selectable mark resets to default
    pointer(m.canvas, "move", 25, 25);
    expect(m.canvas.style.cursor).toBe("default");

    // Hover back onto clickable backdrop -> pointer
    pointer(m.canvas, "move", 90, 50);
    expect(m.canvas.style.cursor).toBe("pointer");

    // Hover onto selected shape's resize handle (right edge x=50, handle extends to x=58) resets to default
    m.doodl.select(["sel"]);
    pointer(m.canvas, "move", 54, 30);
    expect(m.canvas.style.cursor).toBe("default");

    // Back onto clickable backdrop, then mouseleave resets cursor
    pointer(m.canvas, "move", 90, 50);
    expect(m.canvas.style.cursor).toBe("pointer");
    m.canvas.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
    expect(m.canvas.style.cursor).toBe("default");

    // Hover clickable backdrop then switch to rect tool -> crosshair
    pointer(m.canvas, "move", 90, 50);
    expect(m.canvas.style.cursor).toBe("pointer");
    m.doodl.setTool("rect");
    expect(m.canvas.style.cursor).toBe("crosshair");
    // Hovering in rect tool does not flip cursor to pointer
    pointer(m.canvas, "move", 90, 50);
    expect(m.canvas.style.cursor).toBe("crosshair");

    // Switch back to select, hover -> pointer, then destroy resets cursor
    m.doodl.setTool("select");
    pointer(m.canvas, "move", 90, 50);
    expect(m.canvas.style.cursor).toBe("pointer");
    m.doodl.destroy();
    expect(m.canvas.style.cursor).toBe("default");
  });
});
