import { describe, expect, it } from "vitest";
import type { FreehandShape, LineShape, Point, PolygonShape, ToolPointerEvent } from "../contracts";
import { HIGHLIGHT_STYLE } from "../kernel/styles";
import { drawingShapes } from "../shapes/presets/drawing-shapes";
import { drawingTools } from "../shapes/presets/drawing-tools";
import { standardShapes } from "../shapes/presets/standard-shapes";
import { standardTools } from "../shapes/presets/standard-tools";
import { createRect } from "../shapes/rect";
import { NO_KEYS, press, toolOn } from "../shapes/__tests__/harness";

const keys = (more: Partial<typeof NO_KEYS>) => ({ modifiers: { ...NO_KEYS, ...more } });
/** A press at the first point, moves, and a release at the last. */
function drag(on: ReturnType<typeof toolOn>, points: readonly (readonly [number, number])[], more: Partial<ToolPointerEvent> = {}): void {
  const [first, ...rest] = points.map(([x, y]) => press(x, y, more));
  const gesture = on.begin(first!);
  for (const event of rest) gesture.move!(event);
  expect(gesture.up(rest.at(-1) ?? first!)).toBe("done");
}

describe("the presets", () => {
  it("hold what they say, each once", () => {
    expect(drawingShapes.map(({ type }) => type)).toEqual(["rect", "ellipse", "line", "freehand"]);
    expect(drawingTools.map(({ id }) => id)).toEqual(["rect", "ellipse", "line", "arrow", "freehand", "highlighter"]);
    expect(standardShapes.map(({ type }) => type)).toEqual(["rect", "ellipse", "line", "freehand", "polygon", "text", "text-markup"]);
    expect(standardTools.map(({ id }) => id)).toEqual(["rect", "ellipse", "line", "arrow", "freehand", "highlighter", "polygon", "text", "eraser"]);
    expect(new Set(standardTools.map(({ shortcut }) => shortcut)).size).toBe(standardTools.length);
    const types = new Set<string | undefined>([...standardShapes.map(({ type }) => type), undefined]);
    for (const { shapeType } of standardTools) expect(types.has(shapeType)).toBe(true);
  });
});

describe("the selection after drawing", () => {
  it("is the drawn shape, except for the two that draw ink", () => {
    const selecting = standardTools.filter((tool) => "adjustsSelection" in tool && tool.adjustsSelection).map(({ id }) => id);
    expect(selecting).toEqual(["rect", "ellipse", "line", "arrow", "polygon", "text"]);
  });

  it("is left to the view: a tool selects nothing by itself, so nobody hears of it twice", () => {
    const on = toolOn("rect", [], { commit: () => true });
    drag(on, [[0, 0], [50, 50]]);
    expect(on.doc.getSelection().ids).toEqual([]);
  });
});

describe("rect and ellipse tools", () => {
  it("draw a box in any direction, show it on the way, and select it", () => {
    const on = toolOn("rect");
    drag(on, [[50, 40], [30, 30], [10, 20]]);
    const [shape] = on.shapes();
    expect(shape).toMatchObject({ type: "rect", x: 10, y: 20, width: 40, height: 20, style: on.ctx.style });
    expect(on.previews[0]).toMatchObject({ kind: "draw", shapes: [{ id: shape!.id, x: 30, width: 20 }] });
    expect(on.previews.at(-1)).toBeNull();
    expect(on.changes).toEqual(["user: Draw rectangle"]);
    expect(on.doc.getSelection().ids).toEqual([shape!.id]);
  });

  it("draw a square with Shift and from the middle with Alt", () => {
    const made = (id: string, more: Partial<typeof NO_KEYS>) => {
      const on = toolOn(id);
      drag(on, [[50, 50], [30, 60]], keys(more));
      return on.shapes()[0];
    };
    expect(made("rect", { shift: true })).toMatchObject({ x: 30, y: 50, width: 20, height: 20 });
    expect(made("rect", { alt: true })).toMatchObject({ x: 30, y: 40, width: 40, height: 20 });
    expect(made("ellipse", { shift: true, alt: true })).toMatchObject({ type: "ellipse", cx: 50, cy: 50, rx: 20, ry: 20 });
  });

  it("make nothing of a click, by the size on the screen", () => {
    const small = (scale: number) => {
      const on = toolOn("rect", [], { scale });
      drag(on, [[0, 0], [1, 1]]);
      return on.shapes().length;
    };
    expect([small(1), small(4)]).toEqual([0, 1]);
  });

  it("leave nothing behind when they are cancelled or refused", () => {
    const on = toolOn("ellipse");
    const gesture = on.begin(press(0, 0));
    gesture.move!(press(50, 50));
    gesture.cancel();
    expect(on.previews.at(-1)).toBeNull();
    expect(on.shapes()).toEqual([]);
    const refused = toolOn("rect", [], { commit: () => false });
    drag(refused, [[0, 0], [50, 50]]);
    expect(refused.doc.getSelection().ids).toEqual([]);
  });
});

describe("line and arrow tools", () => {
  it("draw from the press to the release, in steps of 15 degrees with Shift", () => {
    const on = toolOn("line");
    drag(on, [[0, 0], [30, 40]]);
    expect(on.shapes()[0]).toMatchObject({ type: "line", start: { x: 0, y: 0 }, end: { x: 30, y: 40 } });
    expect(on.shapes()[0]).not.toHaveProperty("endHead");
    const arrow = toolOn("arrow");
    drag(arrow, [[0, 0], [50, 2]], keys({ shift: true }));
    const { end, endHead } = arrow.shapes()[0] as LineShape;
    expect(endHead).toBe("arrow");
    expect(end.y).toBeCloseTo(0);
    expect(arrow.changes).toEqual(["user: Draw arrow"]);
    const click = toolOn("line");
    drag(click, [[0, 0], [1, 0]]);
    expect(click.shapes()).toEqual([]);
  });
});

describe("freehand and highlighter tools", () => {
  const ink = (id: string, points: readonly (readonly [number, number])[], more: Partial<ToolPointerEvent> = {}): FreehandShape | undefined => {
    const on = toolOn(id);
    drag(on, points, more);
    return on.shapes()[0] as FreehandShape | undefined;
  };

  it("leave out points the line does without, and a click", () => {
    expect(ink("freehand", [[0, 0], [10, 0.2], [20, 0], [20, 30]])!.points).toEqual([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 30 }]);
    expect(ink("freehand", [[0, 0], [1, 1]])).toBeUndefined();
    expect(ink("freehand", [[0, 0], [10, 0]])).toMatchObject({ closed: false });
  });

  it("keep all points the browser saw, and a pen's pressure with two decimals", () => {
    const on = toolOn("freehand");
    const pen = { pointerType: "pen" } as const;
    const gesture = on.begin(press(0, 0, { ...pen, pressure: 0.2 }));
    const at = (x: number, y: number, pressure: number) => ({ point: { x, y }, pressure });
    gesture.move!(press(30, 0, { ...pen, pressure: 0.777, coalesced: [at(10, 20, 0.4), at(20, -20, 0.6), at(30, 0, 0.777)] }));
    expect(on.previews.at(-1)!.shapes![0]).toMatchObject({ pressures: [0.2, 0.4, 0.6, 0.78] });
    // the pen is lifted: no pressure any more
    gesture.up(press(40, 20, { ...pen, pressure: 0 }));
    expect(on.shapes()[0]).toMatchObject({
      points: [{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 20, y: -20 }, { x: 30, y: 0 }, { x: 40, y: 20 }],
      pressures: [0.2, 0.4, 0.6, 0.78, 0.78],
    });
  });

  it("keep a change of pressure on a straight line", () => {
    const on = toolOn("freehand");
    const pen = { pointerType: "pen" } as const;
    const gesture = on.begin(press(0, 0, { ...pen, pressure: 0.1 }));
    for (let i = 1; i <= 20; i++) gesture.move!(press(i * 5, 0, { ...pen, pressure: 0.1 + 0.8 * Math.sin((i / 20) * Math.PI) }));
    gesture.up(press(100, 0, pen));
    const { points, pressures } = on.shapes()[0] as FreehandShape;
    expect(pressures).toHaveLength(points.length);
    expect(points.length).toBeLessThan(21);
    expect(Math.max(...pressures!)).toBeGreaterThan(0.8);
  });

  it("have no pressure for a mouse", () => {
    expect(ink("freehand", [[0, 0], [10, 20], [20, 0]])).not.toHaveProperty("pressures");
  });

  it("fill what the marker goes around", () => {
    const shape = ink("highlighter", [[0, 0], [50, 0], [50, 50], [0, 50]])!;
    expect(shape).toMatchObject({ type: "freehand", closed: true, style: HIGHLIGHT_STYLE });
    expect(ink("highlighter", [[0, 0], [50, 0]])).toBeUndefined();
  });
});

describe("polygon tool", () => {
  const start = (more?: Parameters<typeof toolOn>[2]) => {
    const on = toolOn("polygon", [], more);
    const gesture = on.begin(press(0, 0));
    const results = [gesture.up(press(0, 0))];
    const click = (x: number, y: number, clickCount = 1): "done" | "open" => {
      gesture.move!(press(x, y));
      gesture.down!(press(x, y, { clickCount }));
      const result = gesture.up(press(x, y, { clickCount }));
      results.push(result);
      return result;
    };
    const shown = (): readonly Point[] => (on.previews.at(-1)!.shapes![0] as PolygonShape).points;
    return { ...on, gesture, click, results, shown };
  };
  const TRIANGLE: readonly Point[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];

  it("takes a point with each press, and closes on the first", () => {
    const { click, results, shapes, changes, previews, doc } = start();
    click(100, 0);
    click(100, 100);
    click(5, 5);
    expect(results).toEqual(["open", "open", "open", "done"]);
    expect(shapes()).toMatchObject([{ type: "polygon", points: TRIANGLE }]);
    expect(changes).toEqual(["user: Draw polygon"]);
    expect(previews.at(-1)).toBeNull();
    expect(doc.getSelection().ids).toHaveLength(1);
  });

  it("closes with a double click, which adds no second point", () => {
    const { click, shapes } = start();
    click(100, 0);
    click(100, 100);
    expect(click(100, 100, 2)).toBe("done");
    expect(shapes()).toMatchObject([{ points: TRIANGLE }]);
    const few = start();
    few.click(100, 0);
    expect(few.click(100, 0, 2)).toBe("done");
    expect(few.shapes()).toEqual([]);
    expect(few.previews.at(-1)).toBeNull();
  });

  it("shows the side to the pointer, and the whole polygon near its first point", () => {
    const { click, gesture, shown } = start();
    gesture.move!(press(60, 10));
    expect(shown()).toEqual([{ x: 0, y: 0 }, { x: 60, y: 10 }]);
    click(100, 0);
    click(100, 100);
    gesture.move!(press(3, 4));
    expect(shown()).toEqual(TRIANGLE);
  });

  it("measures the way to its first point on the screen", () => {
    const { click } = start({ scale: 10 });
    click(100, 0);
    click(100, 100);
    expect(click(5, 5)).toBe("open");
    expect(click(1, 1)).toBe("done");
  });

  it("takes back its last point with undo, and is cancelled at the first", () => {
    const { click, gesture, shown, shapes, previews } = start();
    click(100, 0);
    click(100, 100);
    expect(gesture.takeBack!()).toBe(true);
    expect(shown().slice(0, 2)).toEqual(TRIANGLE.slice(0, 2));
    expect(gesture.takeBack!()).toBe(true);
    expect(gesture.takeBack!()).toBe(false);
    gesture.cancel();
    expect(previews.at(-1)).toBeNull();
    expect(shapes()).toEqual([]);
  });
});

describe("text tool", () => {
  it("asks for an editor where it was clicked", () => {
    const on = toolOn("text");
    const gesture = on.begin(press(30, 40));
    expect(on.edited).toEqual([]);
    expect(gesture.up(press(31, 40))).toBe("done");
    expect(on.edited).toEqual([{ x: 30, y: 40 }]);
    const cancelled = toolOn("text");
    cancelled.begin(press(1, 1)).cancel();
    expect(cancelled.edited).toEqual([]);
  });
});

describe("eraser tool", () => {
  const box = (id: string, x: number, more = {}) => createRect({ id, x, y: 0, width: 10, height: 10, style: { fill: "#f00" }, ...more });

  it("hides what it sweeps over, and deletes it in one step at the end", () => {
    const on = toolOn("eraser", [box("a", 0), box("b", 100), box("c", 200), box("d", 300)]);
    const gesture = on.begin(press(5, 5));
    expect(on.previews.at(-1)).toEqual({ kind: "draw", hidesIds: ["a"] });
    // fast: the pointer is seen left and right of b, never on it
    gesture.move!(press(150, 5));
    gesture.move!(press(205, 5));
    expect(on.previews.at(-1)).toEqual({ kind: "draw", hidesIds: ["a", "b", "c"] });
    expect(on.shapes()).toHaveLength(4);
    expect(gesture.up(press(205, 5))).toBe("done");
    expect(on.shapes().map(({ id }) => id)).toEqual(["d"]);
    expect(on.changes).toEqual(["user: Erase"]);
    expect(on.previews.at(-1)).toBeNull();
  });

  it("goes by all points of an event", () => {
    const on = toolOn("eraser", [box("a", 0, { y: 100 })]);
    const gesture = on.begin(press(-50, 0));
    gesture.move!(press(50, 0, { coalesced: [{ point: { x: 5, y: 105 }, pressure: 0.5 }, { point: { x: 50, y: 0 }, pressure: 0.5 }] }));
    gesture.up(press(50, 0));
    expect(on.shapes()).toEqual([]);
  });

  it("leaves what is locked, hidden, or cannot be deleted", () => {
    const kept = [box("a", 0, { locked: true }), box("b", 0, { hidden: true }), box("c", 0, { behavior: "pinned" }), box("d", 0, { behavior: "backdrop" })];
    const on = toolOn("eraser", [...kept, box("e", 0, { behavior: "staged" })]);
    drag(on, [[5, 5], [6, 5]]);
    expect(new Set(on.shapes().map(({ id }) => id))).toEqual(new Set(["a", "b", "c", "d"]));
  });

  it("changes nothing when it is cancelled or meets nothing", () => {
    const on = toolOn("eraser", [box("a", 0)]);
    const gesture = on.begin(press(5, 5));
    gesture.cancel();
    expect(on.previews.at(-1)).toBeNull();
    drag(on, [[50, 50], [60, 60]]);
    expect(on.shapes()).toHaveLength(1);
    expect(on.changes).toEqual([]);
  });

  it("is as wide on the screen at every scale", () => {
    const left = (scale: number): number => {
      const on = toolOn("eraser", [box("a", 0)], { scale });
      drag(on, [[14, 5], [14, 6]]);
      return on.shapes().length;
    };
    expect([left(1), left(4)]).toEqual([0, 1]);
  });
});
