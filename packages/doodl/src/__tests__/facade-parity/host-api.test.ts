// @vitest-environment jsdom
/**
 * Facade parity, part 5: what a host does through the API: `setShapes`,
 * `updateShapes`, `addShape`, `getShapes` and `getAllShapes`, the behaviour
 * presets, the text a shape captures from a text layer, and readOnly.
 *
 * `updateShapes` as ONE undo step, with the selection kept, no
 * `selectionChange`, one `shapesChange`, the bounds policy, and mid-drag
 * settling are pinned in full by `doodl-update-shapes.test.ts`; this file adds
 * only how it reads host text. `setShapes` and the bounds policy are in
 * `doodl-bounds.test.ts`. The rules the ruling changed (n-uf/doodl#95, section
 * 8.1) are listed in RULED.md.
 */

import { describe, expect, test, vi } from "vitest";
import type { DrawShape } from "../../shapes";
import { addTwoRects, drag, lastShape, make, mountTextLayer, shape, useRig } from "./harness";

useRig();

const rect = (id: string, x = 10, extra: Record<string, unknown> = {}): never =>
  ({ id, type: "rect", x, y: 10, width: 20, height: 20, style: {}, ...extra }) as never;
const ids = (doodl: ReturnType<typeof make>["doodl"]): string[] => doodl.getAllShapes().map((s) => s.id);

describe("setShapes", () => {
  // (section 8.1 "setShapes and the selection", 8.2 item 2): the selection of marks that still exist is kept, and
  // selectionChange fires only if the ordered list of selected ids differs. A sync that is structurally equal to
  // what is there fires nothing (section 15 item 2).
  test("setShapes keeps the selection of marks that survive, and drops the rest", () => {
    const { doodl, log } = make();
    addTwoRects(doodl);
    doodl.select(["a"]);
    log.clear();
    doodl.setShapes(doodl.getAllShapes());
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(log.events).toEqual([]); // the same shapes: nothing changed, nothing fires
    log.clear();
    doodl.setShapes([rect("a"), rect("c", 100)]);
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    doodl.setShapes([rect("c", 100)]);
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(log.events.filter((e) => e.name === "selectionChange")).toEqual([{ name: "selectionChange", ids: [] }]);
  });

  test("it makes no undo step and leaves the history as it was", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    doodl.setShapes([rect("x")]);
    expect(doodl.canUndo()).toBe(false);
    expect(ids(doodl)).toEqual(["x"]);
  });

  test("it replaces the shapes that are not persisted as well; setState and importJSON keep them", () => {
    const { doodl } = make();
    doodl.addShape(rect("bd", 10, { behavior: "backdrop" }));
    doodl.addShape(rect("a"));
    doodl.setShapes([rect("x")]);
    expect(ids(doodl)).toEqual(["x"]);

    doodl.addShape(rect("bd", 10, { behavior: "backdrop" }));
    doodl.setState({ version: 1, shapes: [rect("y")] });
    expect(ids(doodl)).toEqual(["y", "bd"]);
  });

  test("it applies the bounds policy, a shape at a time (constrain moves it, reject drops it with a warning)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const constrain = make({ boundsPolicy: "constrain" });
    constrain.doodl.setShapes([rect("out", 390)]);
    expect(shape(constrain.doodl, "out").x).toBe(380);

    const reject = make({ boundsPolicy: "reject" });
    reject.doodl.setShapes([rect("in", 10), rect("out", 390)]);
    expect(ids(reject.doodl)).toEqual(["in"]);
    expect(warn).toHaveBeenCalled();
  });

  test("it works on a read-only instance (readOnly gates the person, not the host)", () => {
    const { doodl } = make({ readOnly: true });
    doodl.setShapes([rect("a")]);
    doodl.addShape(rect("b", 100));
    doodl.updateShape("a", { x: 50 } as never);
    expect(ids(doodl)).toEqual(["a", "b"]);
    expect(shape(doodl, "a").x).toBe(50);
  });
});

describe("addShape", () => {
  test("it adds one shape, as one step, without selecting it", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("a"));
    expect(ids(doodl)).toEqual(["a"]);
    expect(doodl.getSelectedIds()).toEqual([]);
    expect(log.names()).toEqual(["shapesChange", "stateChange", "historyChange"]);
    expect(doodl.undo()).toBe(true);
    expect(ids(doodl)).toEqual([]);
  });

  test("a shape with no id, or an empty one, gets a generated id; the caller's object is not changed", () => {
    const { doodl } = make();
    const noId = { type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} };
    doodl.addShape(noId as never);
    doodl.addShape({ ...noId, id: "" } as never);
    const [first, second] = ids(doodl);
    expect(first).toMatch(/^shape-\d+-[a-z0-9]{6}$/);
    expect(second).toMatch(/^shape-\d+-[a-z0-9]{6}$/);
    expect(first).not.toBe(second);
    expect("id" in noId).toBe(false);
  });

  test("it applies the bounds policy (constrain moves it back, reject refuses it with a warning)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const constrain = make();
    constrain.doodl.addShape(rect("out", 390));
    expect(shape(constrain.doodl, "out").x).toBe(380);
    const reject = make({ boundsPolicy: "reject" });
    reject.doodl.addShape(rect("out", 390));
    expect(ids(reject.doodl)).toEqual([]);
    expect(reject.doodl.canUndo()).toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  // (RULED.md, stage 6a): one mark per id, so a second addShape of an id replaces that shape in place (one step).
  test("the same id twice: the second shape replaces the first", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.addShape(rect("a", 100));
    expect(ids(doodl)).toEqual(["a"]);
    expect(shape(doodl, "a").x).toBe(100);
  });
});

// 26.11.1 could save two shapes with one id (`addShape` with a taken id added a second one). Nothing drawn is lost:
// the first keeps the id, the later ones get a new one that the same list always gives.
describe("a list with the same id twice", () => {
  const twice = (): DrawShape[] => [rect("a", 10), rect("b", 50), rect("a", 90), rect("a", 130)];
  const file = (shapes: DrawShape[]): string => JSON.stringify({ format: "doodl.state", version: 1, shapes });
  const at = (doodl: ReturnType<typeof make>["doodl"]): unknown =>
    doodl.getShapes().map((s) => [s.id, (s as unknown as { x: number }).x]);
  const ALL = [["a", 10], ["b", 50], ["a-2", 90], ["a-3", 130]];

  const loads: Record<string, (doodl: ReturnType<typeof make>["doodl"], shapes: DrawShape[]) => unknown> = {
    setShapes: (doodl, shapes) => doodl.setShapes(shapes),
    setState: (doodl, shapes) => doodl.setState({ shapes } as never),
    importJSON: (doodl, shapes) => expect(doodl.importJSON(file(shapes)).dropped).toBe(0),
  };

  test.each(Object.entries(loads))("%s keeps every shape, warns once, and the same list again changes nothing", (_n, load) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { doodl, log } = make();
    const list = twice();
    load(doodl, list);
    expect(at(doodl)).toEqual(ALL);
    expect(list.map((s) => s.id)).toEqual(["a", "b", "a", "a"]); // the host's own shapes are left alone
    expect(warn.mock.calls).toEqual([["[Doodl] new ids for 2 shape(s) that shared the id of another"]]);

    doodl.select(["a-2"]);
    expect(doodl.getSelectedIds()).toEqual(["a-2"]);
    log.clear();
    load(doodl, twice());
    expect(at(doodl)).toEqual(ALL);
    expect(doodl.getSelectedIds()).toEqual(["a-2"]);
    expect(log.events).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("a new id is never one the list has", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { doodl } = make();
    doodl.setShapes([rect("a", 10), rect("a", 20), rect("a-2", 30), rect("a-2", 40), rect("a", 50)]);
    expect(ids(doodl)).toEqual(["a", "a-3", "a-2", "a-2-2", "a-4"]);
  });

  test("saved and loaded again, the new ids are the shapes' own: the same drawing, no warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const first = make().doodl;
    first.importJSON(file(twice()));
    warn.mockClear();
    const second = make().doodl;
    expect(second.importJSON(first.exportJSON())).toMatchObject({ dropped: 0 });
    expect(second.getShapes()).toEqual(first.getShapes());
    expect(warn).not.toHaveBeenCalled();
  });

  test("each is a shape of its own: moved, deleted and undone by its new id; a pageId stays the host's", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { doodl } = make();
    doodl.setShapes([rect("a", 10, { pageId: "p1" }), rect("a", 90, { pageId: "p2" })]);
    expect(doodl.getShapes().map((s) => s.pageId)).toEqual(["p1", "p2"]);
    doodl.updateShape("a-2", { x: 100 } as never);
    expect(at(doodl)).toEqual([["a", 10], ["a-2", 100]]);
    doodl.select(["a-2"]);
    doodl.deleteSelected();
    expect(ids(doodl)).toEqual(["a"]);
    doodl.undo();
    doodl.undo();
    expect(at(doodl)).toEqual([["a", 10], ["a-2", 90]]);
  });

  test("a temporary shape that stays through a load keeps its id, whatever the new ones are", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { doodl } = make();
    doodl.setShapes([rect("a-2", 200, { behavior: "backdrop" })]);
    doodl.importJSON(file([rect("a", 10), rect("a", 90)]));
    expect(doodl.getAllShapes().map((s) => [s.id, s.behavior])).toEqual([
      ["a", undefined],
      ["a-3", undefined],
      ["a-2", "backdrop"],
    ]);
  });
});

describe("text a host gives, and text a layer gives", () => {
  const LAYER_TEXT = "hello brave new world";
  const wide = (id: string, extra: Record<string, unknown> = {}): never =>
    ({ id, type: "rect", x: 0, y: 0, width: 400, height: 20, style: {}, ...extra }) as never;

  test("no text layer: a host's text on a shape is kept, by addShape, setShapes and updateShapes", () => {
    const { doodl } = make();
    doodl.addShape(wide("a", { text: "mine" }));
    expect(shape(doodl, "a").text).toBe("mine");
    doodl.setShapes([wide("b", { text: "mine too" })]);
    expect(shape(doodl, "b").text).toBe("mine too");
    doodl.updateShape("b", { width: 100 } as never);
    expect(shape(doodl, "b").text).toBe("mine too");
  });

  // (the union rule, section 8.1 "Host text on addShape", 8.2 item 4)
  test("with a text layer, addShape keeps a rect's non-empty host text, and reads the layer only for an empty or missing one", () => {
    const { doodl } = make({ textLayer: mountTextLayer(LAYER_TEXT) });
    doodl.addShape(wide("a", { text: "mine" }));
    expect(shape(doodl, "a").text).toBe("mine");
    // a blank zone: the host's text is still kept
    doodl.addShape({ id: "blank", type: "rect", x: 0, y: 100, width: 100, height: 20, text: "mine", style: {} } as never);
    expect(shape(doodl, "blank").text).toBe("mine");
    // empty or missing: read from the layer
    doodl.addShape(wide("empty", { text: "" }));
    expect(shape(doodl, "empty").text).toBe(LAYER_TEXT);
    doodl.addShape(wide("none"));
    expect(shape(doodl, "none").text).toBe(LAYER_TEXT);
  });

  test("with a text layer, setShapes keeps a host's text as it is (it reads nothing); updateShapes reads it again", () => {
    const { doodl } = make({ textLayer: mountTextLayer(LAYER_TEXT) });
    doodl.setShapes([wide("a", { text: "mine" })]);
    expect(shape(doodl, "a").text).toBe("mine");
    doodl.updateShapes([{ id: "a", updates: { width: 60 } as never }]);
    expect(shape(doodl, "a").text).toBe("hello");
  });

  test("a text highlight keeps its text, with or without a text layer: the layer is not read for it on addShape", () => {
    for (const textLayer of [undefined, mountTextLayer(LAYER_TEXT)]) {
      const { doodl } = make(textLayer ? { textLayer } : {});
      doodl.addShape({
        id: "h",
        type: "text-highlight",
        rects: [{ x: 0, y: 0, width: 50, height: 20 }],
        text: "host text",
        style: {},
      } as never);
      expect(shape(doodl, "h").text).toBe("host text");
    }
  });

  test("a region is never read from the layer: its text stays what the host set", () => {
    const { doodl } = make({ textLayer: mountTextLayer(LAYER_TEXT) });
    doodl.addShape({ id: "g", type: "region", rects: [{ x: 0, y: 0, width: 50, height: 20 }], text: "host", style: {} } as never);
    expect(shape(doodl, "g").text).toBe("host");
  });

  test("hasTextLayer, getTextLayer, setTextLayer and clearTextLayer follow the layer", () => {
    const layer = mountTextLayer(LAYER_TEXT);
    const { doodl } = make();
    expect(doodl.hasTextLayer()).toBe(false);
    doodl.setTextLayer(layer);
    expect(doodl.hasTextLayer()).toBe(true);
    expect(doodl.getTextLayer()).toBe(layer);
    doodl.addShape(wide("a"));
    expect(shape(doodl, "a").text).toBe(LAYER_TEXT);
    doodl.clearTextLayer();
    expect(doodl.hasTextLayer()).toBe(false);
    doodl.addShape(wide("b", { text: "mine" }));
    expect(shape(doodl, "b").text).toBe("mine");
  });

  test("a rect drawn with the mouse over a text layer gets the words under it (area marks keep whole words)", () => {
    const { doodl, canvas } = make({ initialTool: "rect", textLayer: mountTextLayer(LAYER_TEXT) });
    canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 0, clientY: 2, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 100, clientY: 18 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 100, clientY: 18 }));
    expect(lastShape(doodl).text).toBe("hello brave");
  });
});

describe("what a host reads back", () => {
  test("getShapes is the persisted shapes, getAllShapes everything; both are copies of the list", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.addShape(rect("bd", 100, { behavior: "backdrop" }));
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["a"]);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a", "bd"]);
    doodl.getAllShapes().pop();
    doodl.getShapes().pop();
    expect(ids(doodl)).toEqual(["a", "bd"]);
  });

  test("shapesChange carries every shape; stateChange carries the persisted ones as a doodl.state", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("bd", 100, { behavior: "backdrop" }));
    doodl.addShape(rect("a"));
    const states: unknown[] = [];
    doodl.on("stateChange", (s) => states.push(s));
    doodl.addShape(rect("b", 200));
    expect(log.events.filter((e) => e.name === "shapesChange").at(-1)).toEqual({ name: "shapesChange", ids: ["bd", "a", "b"] });
    expect(log.events.filter((e) => e.name === "stateChange").at(-1)).toEqual({ name: "stateChange", ids: ["a", "b"] });
    expect(states[0]).toMatchObject({ format: "doodl.state", version: 1, shapeVersion: 1 });
  });

  test("off stops a listener; on is a set, so the same function twice is one listener", () => {
    const { doodl } = make();
    const seen: string[] = [];
    const listener = (): void => {
      seen.push("x");
    };
    doodl.on("shapesChange", listener);
    doodl.on("shapesChange", listener);
    doodl.addShape(rect("a"));
    expect(seen).toEqual(["x"]);
    doodl.off("shapesChange", listener);
    doodl.addShape(rect("b", 100));
    expect(seen).toEqual(["x"]);
  });
});

describe("behaviour presets", () => {
  test("setShapesByBehavior replaces only the shapes of that preset and stamps it; it is no step and fires shapesChange and stateChange", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("a"));
    doodl.addShape(rect("old", 100, { behavior: "backdrop" }));
    doodl.select(["a"]);
    doodl.clearHistory();
    log.clear();
    doodl.setShapesByBehavior("backdrop", [rect("new", 200)]);
    expect(ids(doodl)).toEqual(["a", "new"]);
    expect(shape(doodl, "new").behavior).toBe("backdrop");
    expect(doodl.getSelectedIds()).toEqual(["a"]);
    expect(log.names()).toEqual(["shapesChange", "stateChange"]);
    expect(doodl.canUndo()).toBe(false);
  });

  test("clearShapesByBehavior is setShapesByBehavior with none", () => {
    const { doodl } = make();
    doodl.addShape(rect("a"));
    doodl.setShapesByBehavior("backdrop", [rect("new", 200)]);
    doodl.clearShapesByBehavior("backdrop");
    expect(ids(doodl)).toEqual(["a"]);
  });
});

describe("a host's pageId", () => {
  const pageIdOf = (doodl: ReturnType<typeof make>["doodl"]): unknown => doodl.getAllShapes()[0]?.pageId;

  test("comes back as the host last set it, through setShapes and updateShape", () => {
    const { doodl } = make();
    doodl.setShapes([rect("a", 10, { pageId: "p1" })]);
    expect(pageIdOf(doodl)).toBe("p1");
    doodl.setShapes([rect("a")]);
    expect(pageIdOf(doodl)).toBeUndefined();
    doodl.setShapes([rect("a", 10, { pageId: "p2" })]);
    expect(pageIdOf(doodl)).toBe("p2");
    doodl.updateShape("a", { pageId: "p3" } as never);
    expect(pageIdOf(doodl)).toBe("p3");
    expect(doodl.getShapes()[0]?.pageId).toBe("p3");
    expect(doodl.getState().shapes[0]?.pageId).toBe("p3");
  });

  test("it keeps its place among the shape's fields, so a file loaded and saved again is the same text", () => {
    const { doodl } = make();
    const shapes = [{ pageId: "p1", ...(rect("a") as object), note: "n" }, { ...(rect("b", 100) as object), pageId: "p2", note: "n" }];
    doodl.importJSON(JSON.stringify({ shapes }));
    expect(JSON.stringify(doodl.getState().shapes)).toBe(JSON.stringify(shapes));
    doodl.updateShape("a", { pageId: undefined } as never);
    expect(Object.keys(doodl.getShapes()[0]!)).not.toContain("pageId");
  });

  test("an update of the pageId alone is a change of the shape: a step, shapesChange and stateChange; undo puts it back", () => {
    const { doodl, log } = make();
    doodl.setShapes([rect("a", 10, { pageId: "p1" })]);
    log.clear();
    doodl.updateShape("a", { pageId: "p2" } as never);
    expect(log.count("shapesChange")).toBe(1);
    expect(log.count("stateChange")).toBe(1);
    expect(doodl.canUndo()).toBe(true);
    doodl.undo();
    expect(pageIdOf(doodl)).toBe("p1");
    doodl.redo();
    expect(pageIdOf(doodl)).toBe("p2");
  });

  test("an update to the same pageId changes nothing", () => {
    const { doodl, log } = make();
    doodl.setShapes([rect("a", 10, { pageId: "p1" })]);
    log.clear();
    doodl.updateShape("a", { pageId: "p1" } as never);
    expect(log.events).toEqual([]);
    expect(doodl.canUndo()).toBe(false);
  });

  test("a removed shape takes its pageId with it: a shape added again with that id has none", () => {
    const { doodl } = make();
    doodl.setShapes([rect("a", 10, { pageId: "p1" })]);
    doodl.removeShape("a");
    doodl.addShape(rect("a"));
    expect(pageIdOf(doodl)).toBeUndefined();
  });
});

describe("what getAllShapes gives", () => {
  test("while nothing changes, the same shape objects", () => {
    const { doodl } = make();
    addTwoRects(doodl);
    const first = doodl.getAllShapes();
    const second = doodl.getAllShapes();
    expect(second).not.toBe(first);
    second.forEach((s, i) => expect(s).toBe(first[i]));
  });

  test("a shape the host set or loaded comes back as the host's own object until it changes", () => {
    const { doodl } = make();
    const list: Array<Record<string, unknown>> = [rect("a", 50, { pageId: "p7" }), rect("b", 150)];
    for (const load of [() => doodl.setShapes(list as never), () =>doodl.setState({ shapes: list } as never)]) {
      doodl.clearAll();
      load();
      doodl.getAllShapes().forEach((s, i) => expect(s).toBe(list[i]));
      doodl.updateShape("a", { x: 60 } as never);
      expect(doodl.getAllShapes()[0]).not.toBe(list[0]);
      expect(doodl.getAllShapes()[1]).toBe(list[1]);
      expect(list[0]).toMatchObject({ x: 50, pageId: "p7" });
      doodl.undo();
      expect(doodl.getAllShapes()[0]).toBe(list[0]);
    }
  });

  test("a change of one shape leaves the others the same objects: after an update, on every move of a drag, after its undo", () => {
    const { doodl, canvas } = make();
    addTwoRects(doodl);
    const [a, b] = doodl.getAllShapes();
    doodl.updateShape("a", { x: 60 } as never);
    expect(doodl.getAllShapes()[0]).not.toBe(a);
    expect(doodl.getAllShapes()[1]).toBe(b);

    const seen: Array<ReturnType<typeof doodl.getAllShapes>> = [];
    doodl.on("shapesChange", (shapes) => seen.push(shapes));
    doodl.select(["a"]);
    drag(canvas, [61, 80], [71, 90]);
    doodl.undo();
    expect(seen.length).toBeGreaterThan(2);
    for (const shapes of seen) expect(shapes[1]).toBe(b);
    // each state of the dragged one is an object of its own
    expect(new Set(seen.map((shapes) => shapes[0])).size).toBeGreaterThan(2);
  });
});
