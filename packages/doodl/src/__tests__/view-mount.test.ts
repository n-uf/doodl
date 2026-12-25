// @vitest-environment jsdom
/** A view's pointer, cursor, canvas and options. What the select tool does is in `view-select`. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EffectsController, ToolDef, ToolGesture, ToolPointerEvent } from "../contracts";
import { CURSORS, cursorToCss } from "../kernel/cursors";
import { VIEW_CHANGE } from "../kernel/view-signal";
import { createTestHistory } from "../kernel/__tests__/harness";
import { textMarkupTool } from "../text-layer/text-tools";
import {
  boxOf,
  callsOn,
  click,
  createCanvas,
  drag,
  hover,
  installBrowser,
  mount,
  pendingFrames,
  plate,
  plateTool,
  runFrame,
  schema,
  send,
  takePainted,
  wire,
} from "../view/__tests__/harness";
import { mountView as mountViewOn } from "../view/mount-view";
import { paintShapes } from "../view/paint-shapes";
import { selectTool } from "../view/select-tool";

beforeEach(() => installBrowser());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const touch = { pointerType: "touch", pointerId: 5 };
const secondTouch = { pointerType: "touch", pointerId: 6, isPrimary: false };

/** A tool that writes down what it is told. */
function probe(fields: Partial<ToolDef> = {}, gesture: Partial<ToolGesture> = {}) {
  const log: [string, ToolPointerEvent?][] = [];
  const tool: ToolDef = {
    id: "probe",
    label: "Probe",
    begin(_ctx, event) {
      log.push(["begin", event]);
      return {
        move: (next) => void log.push(["move", next]),
        down: (next) => void log.push(["down", next]),
        up: (next) => (log.push(["up", next]), "done"),
        cancel: () => void log.push(["cancel"]),
        ...gesture,
      };
    },
    ...fields,
  };
  return { tool, log, names: () => log.map(([name]) => name) };
}
const withTools = (...tools: ToolDef[]) => ({ doc: { tools } });

describe("the pointer", () => {
  it("is captured, and gives the tool every point the browser put together", () => {
    const { tool, log } = probe();
    const { canvas } = mount([], { scale: 2, offset: { x: 100, y: 50 }, ...withTools(tool) });
    const capture = vi.fn();
    canvas.setPointerCapture = capture;
    const pen = { pointerType: "pen", pointerId: 9, pressure: 0.25 };
    send(canvas, "pointerdown", 100, 50, pen);
    expect(capture).toHaveBeenCalledWith(9);
    send(canvas, "pointermove", 140, 70, { ...pen, coalesced: [{ clientX: 120, clientY: 60, pressure: 0.5 }, { clientX: 140, clientY: 70, pressure: 0.75 }] });
    send(canvas, "pointermove", 160, 90, { ...pen, coalesced: [{ clientX: 150, clientY: 80 }] });
    // at the release every pen says that it presses with nothing
    send(canvas, "pointerup", 160, 90, { ...pen, pressure: 0 });
    expect(log.map(([name]) => name)).toEqual(["begin", "move", "move", "up"]);
    expect(log[0]![1]).toMatchObject({ point: { x: 0, y: 0 }, pressure: 0.25, pointerType: "pen", clickCount: 1 });
    expect(log[1]![1]).toMatchObject({
      point: { x: 20, y: 10 },
      pressure: 0.75,
      coalesced: [
        { point: { x: 10, y: 5 }, pressure: 0.5 },
        { point: { x: 20, y: 10 }, pressure: 0.75 },
      ],
    });
    // the last of them is always the event's own point
    expect(log[2]![1]!.coalesced.map(({ point }) => point)).toEqual([{ x: 25, y: 15 }, { x: 30, y: 20 }]);
    expect(log[3]![1]!.pressure).toBe(0.25);
  });

  it("has the pressure 0.5 for a mouse, and Cmd for Ctrl", () => {
    const { tool, log } = probe();
    const { canvas } = mount([], withTools(tool));
    send(canvas, "pointerdown", 1, 1, { pressure: 0.9, metaKey: true, shiftKey: true });
    expect(log[0]![1]).toMatchObject({ pressure: 0.5, modifiers: { shift: true, ctrl: true, alt: false } });
  });

  it("counts clicks that follow each other in one place", () => {
    const { tool, log } = probe();
    const { canvas } = mount([], withTools(tool));
    for (const [x, at] of [[10, 1000], [11, 1200], [60, 1300], [60, 5000]] as const) {
      send(canvas, "pointerdown", x, 10, { at });
      send(canvas, "pointerup", x, 10);
    }
    expect(log.filter(([name]) => name === "begin").map(([, event]) => event!.clickCount)).toEqual([1, 2, 1, 1]);
  });

  it("does not listen to other buttons, and sees a release it was not told of", () => {
    const { tool, names } = probe();
    const { canvas } = mount([], withTools(tool));
    send(canvas, "pointerdown", 1, 1, { button: 2 });
    expect(names()).toEqual([]);
    send(canvas, "pointerdown", 1, 1);
    send(canvas, "pointermove", 5, 5, { buttons: 0 });
    expect(names()).toEqual(["begin", "up"]);
  });

  it("takes everything back when the browser takes the pointer away", () => {
    const rig = mount([]);
    rig.doc.setTool("plate");
    send(rig.canvas, "pointerdown", 10, 10, touch);
    send(rig.canvas, "pointermove", 50, 50, touch);
    expect(rig.doc.ephemeral.get("local", "p")).toBeDefined();
    send(rig.canvas, "pointercancel", 50, 50, touch);
    expect(rig.doc.ephemeral.get("local", "p")).toBeUndefined();
    expect(rig.doc.hasGesture).toBe(false);
    expect(rig.doc.getPageSnapshot("p")).toEqual([]);
  });

  it("lets go of a pointer it captured when its press is dropped, and hears the end of that once", () => {
    const { tool, names } = probe();
    const { canvas } = mount([], withTools(tool));
    canvas.setPointerCapture = vi.fn();
    // (a browser tells of it later; at once is the harder case)
    const letGo = vi.fn((id: number) => void send(canvas, "lostpointercapture", 0, 0, { pointerId: id }));
    canvas.releasePointerCapture = letGo;
    send(canvas, "pointerdown", 10, 10, touch);
    send(canvas, "pointerdown", 90, 90, secondTouch);
    expect(letGo.mock.calls).toEqual([[touch.pointerId]]);
    expect(names()).toEqual(["begin", "cancel"]);
    // a pointer that is gone: the browser throws
    letGo.mockImplementation(() => {
      throw new DOMException("no such pointer", "NotFoundError");
    });
    send(canvas, "pointerdown", 10, 10, touch);
    send(canvas, "pointercancel", 10, 10, touch);
    expect(letGo).toHaveBeenCalledTimes(2);
    expect(names()).toEqual(["begin", "cancel", "begin", "cancel"]);
    click(canvas, 10, 10, touch);
    expect(names().slice(4)).toEqual(["begin", "up"]);
  });

  it("lets a gesture go when the tool changes, and the rest of the press is nothing", () => {
    const rig = mount([]);
    rig.doc.setTool("plate");
    send(rig.canvas, "pointerdown", 10, 10);
    send(rig.canvas, "pointermove", 50, 50);
    rig.doc.setTool("select");
    expect(rig.doc.ephemeral.get("local", "p")).toBeUndefined();
    send(rig.canvas, "pointermove", 90, 90);
    send(rig.canvas, "pointerup", 90, 90);
    expect(rig.doc.getPageSnapshot("p")).toEqual([]);
  });

  it("ends the gesture of a tool that throws", () => {
    const { tool } = probe({}, { up: () => { throw new Error("broken"); } });
    const { canvas, doc } = mount([], withTools(tool));
    expect(() => click(canvas, 5, 5)).toThrow("broken");
    expect(doc.hasGesture).toBe(false);
  });
});

describe("a gesture that stays open", () => {
  const polygon = () => {
    let points = 0;
    const takeBack = vi.fn(() => --points > 0);
    const made = probe({}, { down: () => void points++, up: () => "open", takeBack });
    const begin = made.tool.begin!;
    return { ...made, takeBack, tool: { ...made.tool, begin: (...args: Parameters<typeof begin>) => ((points = 1), begin(...args)) }, points: () => points };
  };

  it("goes on with the next press, follows the pointer in between, and undo takes back its last point", () => {
    const { tool, names, takeBack, points } = polygon();
    const { canvas, doc } = mount([], { doc: { tools: [tool], history: createTestHistory() } });
    click(canvas, 10, 10);
    hover(canvas, 20, 20);
    click(canvas, 30, 30);
    expect(names()).toEqual(["begin", "move"]);
    expect(points()).toBe(2);
    expect(doc.canUndo()).toBe(true);
    expect(doc.undo()).toBe(true);
    expect(takeBack).toHaveBeenCalledOnce();
    expect(doc.hasGesture).toBe(true);
    // there is none left
    expect(doc.undo()).toBe(true);
    expect(doc.hasGesture).toBe(false);
    expect(names().at(-1)).toBe("cancel");
  });

  it("loses only the point of a finger that began to zoom", () => {
    const { tool, points } = polygon();
    const { canvas, doc } = mount([], withTools(tool));
    click(canvas, 10, 10, touch);
    send(canvas, "pointerdown", 50, 50, touch);
    expect(points()).toBe(2);
    send(canvas, "pointerdown", 90, 90, secondTouch);
    expect(points()).toBe(1);
    expect(doc.hasGesture).toBe(true);
  });
});

describe("fingers", () => {
  it("zoom the page with two: what the first one drew is gone, and nothing follows", () => {
    const rig = mount([]);
    rig.doc.setTool("plate");
    send(rig.canvas, "pointerdown", 10, 10, touch);
    send(rig.canvas, "pointermove", 50, 50, touch);
    send(rig.canvas, "pointerdown", 200, 200, secondTouch);
    expect(rig.doc.hasGesture).toBe(false);
    expect(rig.doc.ephemeral.get("local", "p")).toBeUndefined();
    send(rig.canvas, "pointermove", 90, 90, touch);
    send(rig.canvas, "pointerup", 200, 200, secondTouch);
    send(rig.canvas, "pointerup", 90, 90, touch);
    expect(rig.doc.getPageSnapshot("p")).toEqual([]);
    // the next one draws again
    drag(rig.canvas, [10, 10], [50, 50], touch);
    expect(rig.doc.getPageSnapshot("p")).toHaveLength(1);
  });

  it("do not disturb a pen", () => {
    const { tool, names } = probe();
    const { canvas } = mount([], withTools(tool));
    send(canvas, "pointerdown", 1, 1, { pointerType: "pen", pointerId: 9 });
    send(canvas, "pointerdown", 50, 50, touch);
    send(canvas, "pointerup", 2, 2, { pointerType: "pen", pointerId: 9 });
    expect(names()).toEqual(["begin", "up"]);
  });

  it("scroll the page beside the selection, and drag it on it", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    const isStopped = (): boolean => {
      const event = new Event("touchmove", { cancelable: true });
      rig.canvas.dispatchEvent(event);
      return event.defaultPrevented;
    };
    send(rig.canvas, "pointerdown", 125, 125, touch);
    expect(isStopped()).toBe(false);
    send(rig.canvas, "pointerup", 125, 200, touch);
    expect(rig.doc.getSelection().ids).toEqual([]);
    // a tap selects
    click(rig.canvas, 125, 125, touch);
    expect(rig.doc.getSelection().ids).toEqual(["a"]);
    send(rig.canvas, "pointerdown", 125, 125, touch);
    expect(isStopped()).toBe(true);
    send(rig.canvas, "pointermove", 145, 125, touch);
    send(rig.canvas, "pointerup", 145, 125, touch);
    expect(boxOf(rig.doc, "a").cx).toBe(145);
    click(rig.canvas, 600, 600, touch);
    expect(rig.doc.getSelection().ids).toEqual([]);
  });

  it("are asked of a tool that leaves some to the page, and do nothing with `touch: false`", () => {
    const { tool, names } = probe({ ownsTouch: (_ctx, { x }) => x < 100 });
    const { canvas, view } = mount([], withTools(tool));
    send(canvas, "pointerdown", 200, 10, touch);
    send(canvas, "pointercancel", 200, 10, touch);
    expect(names()).toEqual([]);
    click(canvas, 50, 10, touch);
    expect(names()).toEqual(["begin", "up"]);
    view.setOptions({ touch: false });
    click(canvas, 50, 10, touch);
    click(canvas, 50, 10, { pointerType: "pen" });
    expect(names()).toHaveLength(2);
    click(canvas, 50, 10);
    expect(names()).toHaveLength(4);
  });
});

describe("onBeforePress", () => {
  it("is heard before the press is read, and what it changes counts for it", () => {
    const onBeforePress = vi.fn();
    const rig = mount([], { scale: 2, onBeforePress });
    onBeforePress.mockImplementation(() => rig.doc.setTool("plate"));
    drag(rig.canvas, [20, 20], [100, 100]);
    expect(onBeforePress).toHaveBeenCalledOnce();
    expect(onBeforePress.mock.calls[0]![1]).toEqual({ x: 10, y: 10 });
    expect(rig.doc.getPageSnapshot("p")).toHaveLength(1);
  });

  it("hears a finger once, and one that scrolls the page not at all", () => {
    const onBeforePress = vi.fn();
    const rig = mount([plate("a", 100, 100, 50, 50)], { onBeforePress });
    send(rig.canvas, "pointerdown", 125, 125, touch);
    send(rig.canvas, "pointercancel", 125, 300, touch);
    expect(onBeforePress).not.toHaveBeenCalled();
    click(rig.canvas, 125, 125, touch);
    expect(onBeforePress).toHaveBeenCalledOnce();
    click(rig.canvas, 125, 125, touch);
    expect(onBeforePress).toHaveBeenCalledTimes(2);
  });

  it("may end the view", () => {
    const rig = mount([], { onBeforePress: () => rig.view.destroy() });
    click(rig.canvas, 10, 10);
    expect(rig.doc.hasGesture).toBe(false);
  });
});

describe("a tool that adjusts the selection", () => {
  const setup = (options = {}) => {
    const rig = mount([plate("a", 100, 100, 50, 50), plate("b", 300, 100, 50, 50)], options);
    rig.doc.setTool("plate");
    rig.doc.select(["a"]);
    return rig;
  };

  it("draws over the selection unless it is one", () => {
    const rig = setup();
    drag(rig.canvas, [125, 125], [165, 165]);
    expect(rig.doc.getPageSnapshot("p")).toHaveLength(3);
    expect(boxOf(rig.doc, "a").cx).toBe(125);
  });

  it("moves and resizes the selection, and draws everywhere else", () => {
    const rig = setup({ selectionAdjustingTools: ["plate"] });
    // (Shift takes nothing out of the selection here)
    drag(rig.canvas, [125, 125], [145, 125], { shiftKey: true });
    expect(boxOf(rig.doc, "a").cx).toBe(145);
    drag(rig.canvas, [170, 150], [190, 170]);
    expect(boxOf(rig.doc, "a")).toMatchObject({ width: 70, height: 70 });
    expect(rig.doc.getPageSnapshot("p")).toHaveLength(2);
    // another shape is no selection
    drag(rig.canvas, [325, 125], [365, 165]);
    expect(rig.doc.getPageSnapshot("p")).toHaveLength(3);
    // what was drawn is the selection now
    expect(rig.doc.getSelection().ids).toEqual(["drawn"]);
  });

  it("may say so itself, and the view may say no", () => {
    const tools = [selectTool(), { ...plateTool, adjustsSelection: true }];
    const own = setup({ doc: { tools } });
    drag(own.canvas, [125, 125], [145, 125]);
    expect(boxOf(own.doc, "a").cx).toBe(145);
    const overruled = setup({ doc: { tools }, selectionAdjustingTools: [] });
    drag(overruled.canvas, [125, 125], [145, 165]);
    expect(boxOf(overruled.doc, "a").cx).toBe(125);
  });

  it("selects what it drew with the change that adds it, and one that does not leaves the selection as it was", () => {
    const drawWith = (adjustsSelection: boolean, options = {}) => {
      const rig = mount([plate("a", 100, 100, 50, 50)], { doc: { tools: [selectTool(), { ...plateTool, adjustsSelection }] }, ...options });
      rig.doc.setTool("plate");
      rig.doc.select(["a"]);
      const heard: string[] = [];
      rig.doc.on("change", ({ selectionAfter }) => heard.push(`change ${selectionAfter.join()}`));
      rig.doc.on("selectionChange", ({ ids }) => heard.push(`selection ${ids.join()}`));
      drag(rig.canvas, [300, 300], [350, 350]);
      return heard;
    };
    expect(drawWith(true)).toEqual(["change drawn", "selection drawn"]);
    expect(drawWith(false)).toEqual(["change a"]);
    // the view decides what a press does, and may add a tool; it does not take the selection from one that draws
    expect(drawWith(false, { selectionAdjustingTools: ["plate"] })).toEqual(["change drawn", "selection drawn"]);
    expect(drawWith(true, { selectionAdjustingTools: [] })).toEqual(["change drawn", "selection drawn"]);
  });
});

describe("readOnly", () => {
  it("of the view alone is told on its canvas, once for each change", () => {
    const { doc, view, canvas } = mount([]);
    const heard = vi.fn();
    canvas.addEventListener(VIEW_CHANGE, () => heard(view.readOnly));
    view.setOptions({ readOnly: true });
    view.setOptions({ readOnly: true, maxDpr: 1 });
    view.setOptions({ readOnly: false });
    expect(heard.mock.calls).toEqual([[true], [false]]);
    // where the document is read-only the view stays so
    doc.setReadOnly(true);
    view.setOptions({ readOnly: true });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("is the view's or the document's, and shows and selects only", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    const { doc, view, canvas } = rig;
    expect(view.readOnly).toBe(false);
    view.setOptions({ readOnly: true });
    expect(view.readOnly).toBe(true);
    expect(doc.getSnapshot().readOnly).toBe(false);
    drag(canvas, [125, 125], [200, 200]);
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(boxOf(doc, "a").cx).toBe(125);
    view.setOptions({ readOnly: false });
    expect(view.readOnly).toBe(false);
    doc.setReadOnly(true);
    expect(view.readOnly).toBe(true);
  });

  it("does not draw, whatever the tool", () => {
    const { doc, canvas } = mount([], { readOnly: true });
    doc.setTool("plate");
    drag(canvas, [10, 10], [50, 50]);
    expect(doc.getPageSnapshot("p")).toEqual([]);
  });

  it("ends a gesture that is open, and takes the cursor away", () => {
    const { doc, view, canvas } = mount([]);
    doc.setTool("plate");
    send(canvas, "pointerdown", 10, 10);
    send(canvas, "pointermove", 50, 50);
    expect(canvas.style.cursor).not.toBe("");
    view.setOptions({ readOnly: true });
    expect(doc.hasGesture).toBe(false);
    expect(canvas.style.cursor).toBe("");
    view.setOptions({ readOnly: false });
    expect(canvas.style.cursor).not.toBe("");
    doc.setReadOnly(true);
    expect(canvas.style.cursor).toBe("");
  });
});

describe("the cursor", () => {
  const css = (value: string): string => {
    const probeElement = document.createElement("div");
    probeElement.style.cursor = value;
    return probeElement.style.cursor;
  };

  it("is the tool's, in the colour it draws in, before a text layer is told of the tool", () => {
    const text = textMarkupTool();
    const { doc, canvas } = mount([], withTools(selectTool(), plateTool, text));
    expect(canvas.style.cursor).toBe(css(cursorToCss(CURSORS.select)));
    expect(css(cursorToCss(CURSORS.select))).not.toBe("");
    // bindTextLayer subscribes after the view, and copies what it finds
    const seen: string[] = [];
    doc.subscribe(() => seen.push(canvas.style.cursor));
    doc.setTool(text.id);
    expect(seen).toEqual([css(cursorToCss(CURSORS["text-markup"], text.styleOverride!.fill))]);
    doc.setTool("plate");
    doc.setStyle({ stroke: "#ff0000" });
    expect(canvas.style.cursor).toBe(css(cursorToCss(CURSORS.rect, "#ff0000")));
  });

  it("is the host's by tool, or the browser's own", () => {
    const { doc, view, canvas } = mount([], { cursors: { plate: "cell" } });
    expect(canvas.style.cursor).toBe(css(cursorToCss(CURSORS.select)));
    doc.setTool("plate");
    expect(canvas.style.cursor).toBe("cell");
    view.setOptions({ cursors: false });
    expect(canvas.style.cursor).toBe("");
  });

  it("is the browser's for a tool without one, and the host gives it one", () => {
    const { doc, view, canvas } = mount([], withTools(selectTool(), { ...plateTool, cursor: undefined }));
    doc.setTool("plate");
    expect(canvas.style.cursor).toBe("");
    const heard = vi.fn();
    canvas.addEventListener(VIEW_CHANGE, heard);
    view.setOptions({ cursors: { plate: "cell" } });
    view.setOptions({ cursors: { plate: "cell" }, maxDpr: 1 });
    expect(canvas.style.cursor).toBe("cell");
    expect(heard).toHaveBeenCalledOnce();
  });

  it("goes back to what the host had, with the rest of the canvas's style", () => {
    const { doc } = mount([]);
    const canvas = createCanvas();
    canvas.style.cursor = "help";
    canvas.style.userSelect = "text";
    const before = canvas.style.cssText;
    const view = mountViewOn(doc, canvas);
    expect(canvas.style.cursor).not.toBe("help");
    view.destroy();
    expect(canvas.style.cssText).toBe(before);
  });
});

describe("painting", () => {
  it("waits for the frame, once for any number of changes, and not for those of another page", () => {
    const { doc, view, canvas } = mount([plate("a", 100, 100, 50, 50)], {
      doc: { pages: [{ id: "p", shapes: [plate("a", 100, 100, 50, 50)] }, { id: "q" }] },
    });
    takePainted(canvas);
    view.requestRender();
    doc.transact("Add", (tx) => tx.add("p", plate("b", 200, 200, 50, 50)));
    doc.select(["b"]);
    expect(takePainted(canvas)).toEqual([]);
    expect(pendingFrames()).toBe(1);
    runFrame();
    expect(takePainted(canvas)).toEqual(["a", "b"]);
    doc.transact("Add", (tx) => tx.add("q", plate("c", 200, 200, 50, 50)));
    doc.setStyle({ stroke: "red" });
    doc.ephemeral.set({ actorId: "peer:1", pageId: "q", kind: "cursor" });
    expect(pendingFrames()).toBe(0);
    view.requestRender();
    view.renderNow();
    expect(pendingFrames()).toBe(0);
    expect(takePainted(canvas)).toEqual(["a", "b"]);
  });

  it("shows what is dragged in the place of what rests, and those of others too", () => {
    const { doc, canvas } = mount([plate("a", 100, 100, 50, 50), plate("b", 200, 200, 50, 50)]);
    takePainted(canvas);
    doc.ephemeral.set({ actorId: "peer:1", pageId: "p", kind: "transform", hidesIds: ["a"], shapes: [plate("a2", 110, 100, 50, 50)] });
    runFrame();
    expect(takePainted(canvas)).toEqual(["b", "a2"]);
  });

  it("tells the effects how large the page is: as the document says, else what the canvas shows of it", () => {
    const paint = vi.fn(() => false);
    const effects = { paint } as unknown as EffectsController;
    const { doc, view } = mount([], { scale: 2, doc: { plugins: [{ name: "effects", attach: () => ({ effects }) }] } });
    const sizeNow = (): unknown => {
      view.renderNow();
      const [, pageId, , scale, size] = paint.mock.lastCall as unknown as Parameters<EffectsController["paint"]>;
      return [pageId, scale, size];
    };
    expect(sizeNow()).toEqual(["p", 2, { width: 500, height: 500 }]);
    doc.setPage("p", { width: 600, height: 800 });
    expect(sizeNow()).toEqual(["p", 2, { width: 600, height: 800 }]);
  });

  it("leaves out what is not in sight", () => {
    const { view, canvas } = mount([plate("a", 100, 100, 50, 50), plate("far", 5000, 100, 50, 50)]);
    expect(takePainted(canvas)).toEqual(["a"]);
    view.setTransform({ offset: { x: -4800, y: 0 } });
    runFrame();
    expect(takePainted(canvas)).toEqual(["far"]);
  });

  it("is sharp on a fine screen, up to `maxDpr`, and the size on the page stays", () => {
    installBrowser({ dpr: 3 });
    const { view, canvas } = mount([plate("a", 0, 0, 5, 5)], { scale: 2, offset: { x: 10, y: 20 }, backgroundColor: "white" });
    expect([canvas.width, canvas.height]).toEqual([3000, 3000]);
    expect(callsOn(canvas).find(({ name }) => name === "fillText")!.transform).toEqual([6, 0, 0, 6, 30, 60]);
    expect(callsOn(canvas).find(({ name }) => name === "fillRect")!.args).toEqual([0, 0, 3000, 3000]);
    view.setOptions({ maxDpr: 2 });
    view.resize({ width: 300, height: 200.4 });
    expect([canvas.width, canvas.height]).toEqual([600, 401]);
    expect([canvas.style.width, canvas.style.height]).toEqual(["300px", "200.4px"]);
  });

  it("gives the shapes the thinnest stroke, the scale and the document's render config", () => {
    const render = vi.spyOn(schema, "render");
    const markupRenderer = vi.fn();
    const { doc } = mount([plate("a", 0, 0, 5, 5)], { scale: 2, minStrokePx: 1.5 });
    doc.setRenderConfig({ markupRenderer });
    runFrame();
    expect(render.mock.lastCall![2]).toMatchObject({ scale: 2, dpr: 1, minStrokePx: 1.5, markupRenderer });
  });

  it("maps points to the page and back, also under a CSS transform", () => {
    const { view, canvas } = mount([], { scale: 2, offset: { x: 10, y: 20 } });
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(new DOMRect(50, 60, 500, 500));
    vi.spyOn(canvas, "offsetWidth", "get").mockReturnValue(1000);
    vi.spyOn(canvas, "offsetHeight", "get").mockReturnValue(1000);
    expect(view.toClient({ x: 100, y: 100 })).toEqual({ x: 155, y: 170 });
    expect(view.toPage({ x: 155, y: 170 })).toEqual({ x: 100, y: 100 });
    view.setTransform({ scale: 0 });
    view.setTransform({ scale: NaN });
    expect(view.transform).toEqual({ scale: 2, offset: { x: 10, y: 20 } });
  });

  it("says so when the canvas cannot be painted on", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(() => mount([])).toThrow(/2D context/);
  });
});

describe("a dense page", () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => plate(`s${i}`, (i % 30) * 30, Math.floor(i / 30) * 30, 20, 20));
  /** How many shapes were painted on the screen and beside it, and how often the painted picture was used. */
  const setup = (count: number) => {
    const images: HTMLCanvasElement[] = [];
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        constructor(width: number, height: number) {
          const image = document.createElement("canvas");
          Object.assign(image, { width, height });
          images.push(image);
          return image;
        }
      }
    );
    const rig = mount(many(count));
    const take = () => {
      runFrame();
      const pictures = callsOn(rig.canvas).filter(({ name }) => name === "drawImage").length;
      return { pictures, onScreen: takePainted(rig.canvas).length, beside: images.flatMap(takePainted).length };
    };
    take();
    return { ...rig, take };
  };

  it("paints what rests once while something is dragged", () => {
    const { canvas, take, doc } = setup(200);
    send(canvas, "pointerdown", 10, 10);
    send(canvas, "pointermove", 20, 20);
    expect(take()).toEqual({ pictures: 1, onScreen: 1, beside: 199 });
    send(canvas, "pointermove", 30, 30);
    send(canvas, "pointermove", 40, 40);
    expect(take()).toEqual({ pictures: 1, onScreen: 1, beside: 0 });
    // a change of the page by somebody else is seen
    doc.transact("Gone", (tx) => tx.remove("s100"));
    expect(take()).toEqual({ pictures: 1, onScreen: 1, beside: 198 });
    send(canvas, "pointerup", 40, 40);
    expect(take()).toEqual({ pictures: 0, onScreen: 199, beside: 0 });
  });

  it("follows the view, and draws a new shape over it", () => {
    const { canvas, take, doc, view } = setup(200);
    doc.setTool("plate");
    send(canvas, "pointerdown", 500, 500);
    send(canvas, "pointermove", 520, 520);
    expect(take()).toEqual({ pictures: 1, onScreen: 1, beside: 200 });
    view.setTransform({ scale: 1.5 });
    const { pictures, beside } = take();
    expect(pictures).toBe(1);
    expect(beside).toBeGreaterThan(100);
  });

  it("does not take the trouble for 150", () => {
    const { canvas, take } = setup(150);
    send(canvas, "pointerdown", 10, 10);
    send(canvas, "pointermove", 20, 20);
    expect(take()).toEqual({ pictures: 0, onScreen: 150, beside: 0 });
  });
});

describe("destroy", () => {
  it("cancels its own gesture, and hears nothing any more", () => {
    const { doc, view, canvas } = mount([plate("a", 100, 100, 50, 50)]);
    send(canvas, "pointerdown", 125, 125);
    send(canvas, "pointermove", 145, 125);
    const before = doc.getPageSnapshot("p");
    view.destroy();
    view.destroy();
    expect(doc.hasGesture).toBe(false);
    expect(doc.ephemeral.get("local", "p")).toBeUndefined();
    expect(doc.getPageSnapshot("p")).toBe(before);
    takePainted(canvas);
    doc.clearSelection();
    view.requestRender();
    view.renderNow();
    drag(canvas, [125, 125], [200, 200]);
    expect(pendingFrames()).toBe(0);
    expect(takePainted(canvas)).toEqual([]);
    expect(doc.getPageSnapshot("p")).toBe(before);
  });

  it("leaves no listener on the window: each it adds has a signal, which is aborted", () => {
    const add = vi.spyOn(window, "addEventListener");
    const { view } = mount([]);
    const added = add.mock.calls.map(([type, , options]) => ({ type, signal: (options as AddEventListenerOptions).signal! }));
    add.mockRestore();
    expect(added.map(({ type, signal }) => [type, signal.aborted])).toEqual([["resize", false]]);
    view.destroy();
    expect(added[0]!.signal.aborted).toBe(true);
  });
});

describe("paintShapes", () => {
  it("sets up the canvas, and leaves out what is not in the clip", () => {
    const canvas = createCanvas();
    const ctx = canvas.getContext("2d")!;
    const shapes = [plate("a", 0, 0, 10, 10), plate("far", 900, 0, 10, 10), wire("w", [0, 0], [10, 10]), { ...plate("none", 0, 0, 1, 1), hidden: true }];
    paintShapes(ctx, schema, shapes, { scale: 2, dpr: 3, offset: { x: 5, y: 6 }, clip: { x: 0, y: 0, width: 100, height: 100 } });
    const calls = callsOn(canvas).map(({ name, args }) => [name, ...args]);
    expect(calls.slice(0, 4)).toEqual([["save"], ["scale", 3, 3], ["translate", 5, 6], ["scale", 2, 2]]);
    expect(calls.at(-1)).toEqual(["restore"]);
    expect(takePainted(canvas)).toEqual(["a", "w"]);
    paintShapes(ctx, schema, shapes);
    expect(takePainted(canvas)).toEqual(["a", "far", "w"]);
  });
});
