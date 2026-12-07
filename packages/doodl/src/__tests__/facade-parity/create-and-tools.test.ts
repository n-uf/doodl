// @vitest-environment jsdom
/**
 * Facade parity, part 1: creating an instance, its defaults and options, tool
 * switching, the style, readOnly, destroy.
 *
 * Pins what `createDoodl` does on develop today, through the public API only
 * (n-uf/doodl#95, stage 0). Stage 6 runs this file against the new facade.
 * Touch and `touch-action`, `keyboard: false` and `boundsPolicy` are pinned by
 * existing files; the DPR cap, `minStrokePx` and the hit tolerance by
 * `render-and-hit.test.ts`: see README.md in this directory.
 */

import { describe, expect, test, vi } from "vitest";
import { DEFAULT_TEXT_TOOL_STYLE } from "../../shapes/text/types";
import { TOOL_CONFIGS, type DrawTool } from "../../tools";
import { DEFAULT_SHAPE_STYLE, HIGHLIGHT_STYLE } from "../../types/style";
import { createCanvas, dblclick, down, drag, hover, make, makeDoodl, move, tap, up, useRig, lastShape } from "./harness";

useRig();

describe("createDoodl", () => {
  test("returns an instance with the whole public surface on the canvas, with nothing on it and nothing fired", () => {
    const { doodl, log } = make();
    // (what a caller can rely on: the methods, not the class it came from)
    for (const method of ["on", "off", "destroy", "setTool", "setShapes", "addShape", "undo", "redo", "exportJSON", "importJSON", "render"] as const) {
      expect(typeof doodl[method], method).toBe("function");
    }
    expect(doodl.getShapes()).toEqual([]);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(log.events).toEqual([]);
  });

  test("the defaults", () => {
    const { doodl, canvas } = make();
    expect(doodl.getTool()).toBe("select");
    expect(doodl.getStyle()).toEqual(DEFAULT_SHAPE_STYLE);
    expect(doodl.getTextStyle()).toEqual(DEFAULT_TEXT_TOOL_STYLE);
    expect(doodl.getDimensions()).toEqual({ width: 400, height: 300 });
    expect(doodl.isReadOnly()).toBe(false);
    expect(doodl.getBoundsPolicy()).toBe("constrain");
    expect(doodl.canUndo()).toBe(false);
    expect(doodl.canRedo()).toBe(false);
    expect(doodl.isPingEnabled()).toBe(true);
    expect(doodl.getDefaultActivationAnimation()).toBe("ping");
    expect(doodl.hasTextLayer()).toBe(false);
    expect(doodl.getTextLayer()).toBeNull();
    // Select leaves the host's cursor alone; the page scrolls under a finger
    expect(canvas.style.cursor).toBe("");
    expect(canvas.style.touchAction).toBe("pan-x pan-y pinch-zoom");
  });

  test("an initial tool other than Select gets its cursor and touch-action at once", () => {
    const { canvas } = make({ initialTool: "rect" });
    expect(canvas.style.cursor).toBe("crosshair");
    expect(canvas.style.touchAction).toBe("none");
  });

  test("initialStyle, initialTextStyle, enablePing, defaultActivationAnimation and boundsPolicy are read", () => {
    const { doodl } = make({
      initialStyle: { stroke: "#123456", strokeWidth: 7 },
      initialTextStyle: { fontSize: 30 },
      enablePing: false,
      defaultActivationAnimation: "pulse",
      boundsPolicy: "reject",
    });
    expect(doodl.getStyle()).toEqual({ stroke: "#123456", strokeWidth: 7 });
    expect(doodl.getTextStyle()).toEqual({ ...DEFAULT_TEXT_TOOL_STYLE, fontSize: 30 });
    expect(doodl.isPingEnabled()).toBe(false);
    expect(doodl.getDefaultActivationAnimation()).toBe("pulse");
    expect(doodl.getBoundsPolicy()).toBe("reject");
  });

  test("initialState loads like importJSON: shapes as stored, no undo step", () => {
    const { doodl } = make({
      initialState: {
        version: 1,
        shapes: [{ id: "r1", type: "rect", x: 10, y: 10, width: 50, height: 50, style: {} } as never],
      },
    });
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["r1"]);
    expect(doodl.canUndo()).toBe(false);
  });

  test("readOnly at creation locks the tool to Select, whatever initialTool says", () => {
    const { doodl, canvas } = make({ readOnly: true, initialTool: "rect" });
    expect(doodl.isReadOnly()).toBe(true);
    expect(doodl.getTool()).toBe("select");
    drag(canvas, [50, 50], [150, 120]);
    expect(doodl.getAllShapes()).toEqual([]);
  });

  test("a canvas can be wrapped more than once: two instances on two canvases are independent", () => {
    const a = make({ initialTool: "rect" });
    const b = make({ initialTool: "rect" });
    drag(a.canvas, [10, 10], [60, 60]);
    expect(a.doodl.getShapes()).toHaveLength(1);
    expect(b.doodl.getShapes()).toHaveLength(0);
  });

  test("the factory takes a canvas and the options", () => {
    const canvas = createCanvas();
    const doodl = makeDoodl(canvas, { initialTool: "ellipse" });
    expect(doodl.getTool()).toBe("ellipse");
  });
});

describe("tool switching", () => {
  test("setTool fires toolChange once per change and nothing else; the same tool fires nothing", () => {
    const { doodl, log } = make();
    doodl.setTool("rect");
    doodl.setTool("rect");
    doodl.setTool("select");
    expect(log.events).toEqual([
      { name: "toolChange", tool: "rect" },
      { name: "toolChange", tool: "select" },
    ]);
    expect(doodl.getTool()).toBe("select");
  });

  test("the canvas cursor follows the tool", () => {
    const { doodl, canvas } = make();
    const expected: Record<DrawTool, string> = {
      select: "default",
      rect: "crosshair",
      ellipse: "crosshair",
      polygon: "crosshair",
      freehand: TOOL_CONFIGS.freehand.cursor,
      highlight: "crosshair",
      text: "text",
      "text-highlight": "text",
      "text-unhighlight": "text",
    };
    for (const tool of Object.keys(expected) as DrawTool[]) {
      doodl.setTool(tool === "select" ? "rect" : "select"); // never the same twice in a row
      doodl.setTool(tool);
      expect(canvas.style.cursor, tool).toBe(expected[tool]);
    }
    // the freehand cursor is the pen ring, not the crosshair
    expect(TOOL_CONFIGS.freehand.cursor).toContain("svg");
  });

  test("touch-action follows the tool: Select scrolls, every other tool takes the touch", () => {
    const { doodl, canvas } = make();
    for (const tool of ["rect", "ellipse", "polygon", "freehand", "highlight", "text", "text-highlight", "text-unhighlight"] as const) {
      doodl.setTool(tool);
      expect(canvas.style.touchAction, tool).toBe("none");
    }
    doodl.setTool("select");
    expect(canvas.style.touchAction).toBe("pan-x pan-y pinch-zoom");
  });

  test("a tool change cancels a rectangle being drawn: the release makes nothing", () => {
    const { doodl, canvas, log } = make({ initialTool: "rect" });
    down(canvas, 20, 20);
    move(80, 80);
    doodl.setTool("ellipse");
    log.clear();
    up(80, 80);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(log.events).toEqual([]);
    expect(doodl.canUndo()).toBe(false);
  });

  test("a tool change drops a polygon under way: the next polygon starts from its first click", () => {
    const { doodl, canvas } = make({ initialTool: "polygon" });
    tap(canvas, 50, 50);
    tap(canvas, 150, 50);
    doodl.setTool("rect");
    doodl.setTool("polygon");
    tap(canvas, 200, 200);
    tap(canvas, 250, 200);
    tap(canvas, 250, 250);
    dblclick(canvas, 250, 250);
    const polygons = doodl.getShapes();
    expect(polygons).toHaveLength(1);
    expect((polygons[0] as unknown as { points: unknown[] }).points).toHaveLength(3);
  });

  test("readOnly keeps the tool on Select: setTool does nothing and fires nothing", () => {
    const { doodl, log } = make({ readOnly: true });
    doodl.setTool("rect");
    expect(doodl.getTool()).toBe("select");
    expect(log.events).toEqual([]);
  });

  test("setReadOnly(true) in a drawing tool switches to Select (toolChange) and back leaves it there", () => {
    const { doodl, log } = make({ initialTool: "rect" });
    doodl.setReadOnly(true);
    expect(doodl.getTool()).toBe("select");
    expect(log.events).toEqual([{ name: "toolChange", tool: "select" }]);
    doodl.setReadOnly(false);
    expect(doodl.getTool()).toBe("select");
    expect(doodl.isReadOnly()).toBe(false);
  });
});

describe("style", () => {
  test("setStyle merges, fires styleChange on every call, and is used by the next shape only", () => {
    const { doodl, canvas, log } = make({ initialTool: "rect" });
    drag(canvas, [10, 10], [60, 60]);
    const first = lastShape(doodl).style;
    log.clear();

    doodl.setStyle({ stroke: "#ff0000" });
    doodl.setStyle({ stroke: "#ff0000" });
    expect(log.names()).toEqual(["styleChange", "styleChange"]);
    expect(doodl.getStyle()).toEqual({ ...DEFAULT_SHAPE_STYLE, stroke: "#ff0000" });

    // what is already drawn keeps its style; the next shape takes the new one
    expect(lastShape(doodl).style).toEqual(first);
    drag(canvas, [100, 100], [160, 160]);
    expect(lastShape(doodl).style).toEqual({ ...DEFAULT_SHAPE_STYLE, stroke: "#ff0000" });
  });

  test("getStyle returns a copy", () => {
    const { doodl } = make();
    doodl.getStyle().stroke = "#000000";
    expect(doodl.getStyle()).toEqual(DEFAULT_SHAPE_STYLE);
  });

  test("the highlight tool draws with its own style, whatever setStyle says", () => {
    const { doodl, canvas } = make({ initialTool: "highlight" });
    doodl.setStyle({ stroke: "#ff0000", fill: "#00ff00" });
    drag(canvas, [20, 20], [120, 60]);
    expect(lastShape(doodl).style).toEqual(HIGHLIGHT_STYLE);
  });
});

describe("destroy", () => {
  test("after destroy the mouse and the keys do nothing and no event fires; the API still answers", () => {
    const { doodl, canvas, log } = make({ initialTool: "rect" });
    doodl.destroy();
    drag(canvas, [50, 50], [100, 100]);
    expect(doodl.getAllShapes()).toEqual([]);
    expect(log.events).toEqual([]);
    // the listeners were dropped with it: the model still works, silently
    doodl.addShape({ id: "z", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["z"]);
    expect(log.events).toEqual([]);
  });

  test("destroy twice is harmless, and clears the touch-action it set", () => {
    const { doodl, canvas } = make({ initialTool: "rect" });
    expect(canvas.style.touchAction).toBe("none");
    doodl.destroy();
    expect(() => doodl.destroy()).not.toThrow();
    expect(canvas.style.touchAction).toBe("");
  });

  test("hover and double-click after destroy are inert too", () => {
    const { doodl, canvas } = make({ initialTool: "polygon" });
    doodl.destroy();
    hover(canvas, 10, 10);
    dblclick(canvas, 10, 10);
    expect(doodl.getAllShapes()).toEqual([]);
  });
});

test("a prompt-less text tool makes no text (jsdom has no prompt: the tool asks for it and gets nothing)", () => {
  vi.stubGlobal("prompt", () => null);
  const { doodl, canvas } = make({ initialTool: "text" });
  tap(canvas, 60, 70);
  expect(doodl.getAllShapes()).toEqual([]);
});
