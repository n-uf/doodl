// @vitest-environment jsdom
/**
 * All eight subpaths together, through their entries, as a host uses them. No part of doodl is replaced by another
 * one: what stands in is only what jsdom has not, a canvas that paints, frames, `Path2D` and the layout of text.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LineShape, OrientedBox, PageViewOptions, Point, PolygonShape, TextMarkupShape, TextMeasurer, TextShape } from "../contracts";
import { effectsPlugin } from "../entries/effects";
import { toSVG } from "../entries/export";
import { createHistory } from "../entries/history";
import { createDoodl, createSchema, selectTool } from "../entries/index";
import { bindKeyboard } from "../entries/keyboard";
import { createText, organicMarker, standardShapes, standardTools } from "../entries/shapes";
import { migrateV1State, parseState, serializeState } from "../entries/state";
import { bindTextLayer, findTextInLayer, textEraseTool, textMarkupTool } from "../entries/text-layer";
import { FakePath, halfWide, oneOfEach, type StandardShape } from "../shapes/__tests__/harness";
import { callsOn, click, createCanvas, drag, installBrowser, pendingFrames, runFrame, send } from "../view/__tests__/harness";
import { listHandles } from "../view/handles";
import { CHAR, installLayout, LINE, ORIGIN, pdfLines } from "./fixtures/text-layer/layout";

const PAGE = "main";
const TEXT = ["Reading is mostly a matter", "of finding the three or four"];
/** As the canvas of these tests measures, and so the view. */
const measure: TextMeasurer = halfWide;
const schema = createSchema(standardShapes);

type At = readonly [x: number, y: number];
const at = ({ x, y }: Point): At => [x, y];

function studio(initialShapes: readonly StandardShape[] = [], options: Omit<PageViewOptions, "pageId" | "readOnly"> = {}) {
  const doodl = createDoodl(createCanvas(), {
    shapes: standardShapes,
    tools: [selectTool(), ...standardTools, textMarkupTool(), textEraseTool({ snap: "char" })],
    history: createHistory(),
    plugins: [effectsPlugin()],
    renderConfig: { markupRenderer: organicMarker() },
    initialShapes,
    ...options,
  });
  const { doc, view } = doodl;
  const layer = pdfLines(TEXT);
  const text = bindTextLayer(view, layer);
  const unbindKeys = bindKeyboard(doc, document);
  const heard: string[] = [];
  doc.on("change", ({ label, origin }) => heard.push(`${origin}: ${label}`));
  doc.on("selectionChange", ({ ids }) => heard.push(`selected ${ids.length}`));
  runFrame();
  const press = (key: string, init: KeyboardEventInit = {}): boolean => !document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  endings.push(() => {
    unbindKeys();
    text.destroy();
    doodl.destroy();
  });
  return {
    ...doodl,
    canvas: view.canvas,
    layer,
    text,
    heard,
    press,
    shapes: () => doc.getPageSnapshot(PAGE),
    selected: () => doc.getSelection().ids,
    shape: <TShape extends StandardShape>(id: string) => doc.getShape(id) as TShape,
    boxOf: (id: string): OrientedBox => schema.getDef(doc.getShape(id)!.type)!.getOBB(doc.getShape(id)!, measure),
  };
}
type Studio = ReturnType<typeof studio>;

/** A mouse that goes from point to point with its button down. */
function trace(canvas: HTMLElement, points: readonly At[]): void {
  const last = points.at(-1)!;
  send(canvas, "pointerdown", ...points[0]!);
  for (const point of points.slice(1)) send(canvas, "pointermove", ...point);
  send(canvas, "pointerup", ...last);
}

/** Selects a stretch of the layer's text with the mouse, as a browser does it, up to the frame that takes it. */
function selectText({ layer, text, view }: Studio, words: string): void {
  const index = text.getIndex();
  const start = index.text.indexOf(words);
  const end = start + words.length;
  if (start < 0) throw new Error(`no "${words}"`);
  const nodeOf = (offset: number): [Text, number] => {
    const found = index.nodes.find(({ node, start: from }) => offset <= from + node.length)!;
    return [found.node, offset - found.start];
  };
  const [first] = index.getRects(start, start + 1);
  const [last] = index.getRects(end - 1, end);
  const from = view.toClient({ x: first!.x, y: first!.y + LINE / 2 });
  const to = view.toClient({ x: last!.x + last!.width, y: last!.y + LINE / 2 });
  send(layer, "pointerdown", from.x, from.y);
  document.getSelection()!.setBaseAndExtent(...nodeOf(start), ...nodeOf(end));
  document.dispatchEvent(new Event("selectionchange"));
  send(layer, "pointermove", to.x, to.y);
  send(layer, "pointerup", to.x, to.y);
  runFrame();
}

const endings: (() => void)[] = [];
beforeAll(installLayout);
beforeEach(() => {
  installBrowser();
  vi.stubGlobal("Path2D", FakePath);
});
afterEach(() => {
  for (const end of endings.splice(0)) end();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.getSelection()!.removeAllRanges();
  document.body.replaceChildren();
});

// =============================================================================

describe("drawing", () => {
  /** Draws with one tool, and tells what the document said of it. */
  const draw = (rig: Studio, tool: string, make: () => void): readonly string[] => {
    rig.doc.setTool(tool);
    rig.heard.length = 0;
    make();
    runFrame();
    return [...rig.heard];
  };

  it("makes all seven shapes, and selects what it drew once, but for ink", () => {
    const rig = studio([], { onEditText: (target) => "point" in target && edited.push(target.point) });
    const edited: Point[] = [];
    const { canvas, doc } = rig;
    expect(draw(rig, "rect", () => drag(canvas, [100, 100], [160, 140]))).toEqual(["user: Draw rectangle", "selected 1"]);
    // (each starts where nothing is selected, or it would move the selection)
    expect(draw(rig, "ellipse", () => drag(canvas, [200, 100], [260, 140]))).toEqual(["user: Draw ellipse", "selected 1"]);
    expect(draw(rig, "line", () => drag(canvas, [300, 100], [360, 140]))).toEqual(["user: Draw line", "selected 1"]);
    expect(draw(rig, "arrow", () => drag(canvas, [400, 100], [460, 140]))).toEqual(["user: Draw arrow", "selected 1"]);
    const polygon = draw(rig, "polygon", () => {
      for (const [x, y] of [[500, 100], [560, 100], [560, 160], [500, 100]] as const) click(canvas, x, y);
    });
    expect(polygon).toEqual(["user: Draw polygon", "selected 1"]);
    const [last] = rig.selected();
    expect(rig.shape(last!).type).toBe("polygon");

    // ink goes on, and leaves the selection as it was
    expect(draw(rig, "freehand", () => trace(canvas, [[100, 300], [130, 340], [160, 300]]))).toEqual(["user: Draw"]);
    expect(draw(rig, "highlighter", () => trace(canvas, [[200, 300], [260, 300], [260, 340], [200, 340]]))).toEqual(["user: Highlight"]);
    expect(rig.selected()).toEqual([last]);

    draw(rig, "text", () => click(canvas, 300, 300));
    expect(edited).toEqual([{ x: 300, y: 300 }]);
    doc.transact("Add text", (tx) => tx.add(PAGE, createText({ ...edited[0]!, text: "a note", fontSize: 16, fontFamily: "Arial" })), { origin: "user" });
    draw(rig, "text-highlight", () => selectText(rig, "mostly"));

    expect(rig.shapes().map(({ type }) => type)).toEqual(["rect", "ellipse", "line", "line", "polygon", "freehand", "freehand", "text", "text-markup"]);
    expect(new Set(rig.shapes().map(({ type }) => type)).size).toBe(7);
    expect(rig.shapes().every((shape) => schema.validate(shape))).toBe(true);

    // each is one step, and undo brings the selection back with it
    const all = rig.shapes();
    for (let i = 0; i < all.length; i++) expect(rig.press("z", { ctrlKey: true })).toBe(true);
    expect(rig.shapes()).toEqual([]);
    expect(rig.selected()).toEqual([]);
    expect(rig.press("z", { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(rig.selected()).toEqual([all[0]!.id]);
    for (let i = 1; i < all.length; i++) rig.press("y", { ctrlKey: true });
    expect(rig.shapes()).toEqual(all);
  });
});

describe("the select tool on every shape", () => {
  /** One of each, 300 to the right and down, so that there is room around it. */
  const placed = (): readonly StandardShape[] => oneOfEach().map((shape) => schema.transform(shape, { kind: "translate", dx: 300, dy: 300 }, measure));
  const near = (actual: Partial<OrientedBox>, expected: Partial<OrientedBox>): void => {
    for (const [key, value] of Object.entries(expected)) expect(actual[key as keyof OrientedBox], key).toBeCloseTo(value, 5);
  };
  const handle = (box: OrientedBox, name: string): Point => listHandles(box).find((one) => one.name === name)!.point;

  it.each(["rect", "ellipse", "freehand", "polygon", "text"] as const)("selects, turns and resizes a %s", (type) => {
    const shape = placed().find((one) => one.type === type)!;
    const rig = studio([shape]);
    const { canvas } = rig;
    const { id } = shape;
    const before = rig.boxOf(id);
    click(canvas, before.cx, before.cy);
    expect(rig.selected()).toEqual([id]);

    // a quarter of a turn: from above the middle to the right of it
    drag(canvas, at(handle(before, "rotate")), [before.cx + 200, before.cy]);
    const turned = rig.boxOf(id);
    // (a path has no angle of its own: its points are turned, and its box is around them)
    if (type === "freehand" || type === "polygon") expect(turned.width).not.toBeCloseTo(before.width, 1);
    else near(turned, { ...before, rotation: Math.PI / 2 });
    expect(rig.press("z", { ctrlKey: true })).toBe(true);
    expect(rig.shape(id)).toEqual(shape);

    const corner = handle(before, "se");
    drag(canvas, at(corner), [corner.x + 40, corner.y + 20]);
    const resized = rig.boxOf(id);
    near(resized, { cx: before.cx + 20, width: before.width + 40, rotation: 0 });
    // (a text gets the height its lines need, and letters that are never squeezed)
    if (type === "text") expect(resized.height).toBeGreaterThan(before.height);
    else near(resized, { cy: before.cy + 10, height: before.height + 20 });
    expect(schema.validate(rig.shape(id))).toBe(true);
    expect(rig.heard.filter((entry) => entry.startsWith("user"))).toEqual(["user: Rotate", "user: Resize"]);
  });

  it("selects a line, and turns and resizes it with a rect", () => {
    const [rect, , line] = placed() as [StandardShape, StandardShape, LineShape];
    const moved = schema.transform(line, { kind: "translate", dx: 200, dy: 0 }, measure);
    const rig = studio([rect, moved]);
    const { canvas } = rig;
    // alone it has its own handles, and no box
    click(canvas, 511, 319);
    expect(rig.selected()).toEqual([line.id]);
    drag(canvas, at(moved.end), [600, 400]);
    expect(rig.shape<LineShape>(line.id).end).toEqual({ x: 600, y: 400 });
    rig.press("z", { ctrlKey: true });

    rig.press("a", { ctrlKey: true });
    expect(rig.selected()).toHaveLength(2);
    const [a, b] = [rig.boxOf(rect.id), rig.boxOf(line.id)];
    const x = a.cx - a.width / 2;
    const y = Math.min(a.cy - a.height / 2, b.cy - b.height / 2);
    const right = b.cx + b.width / 2;
    const bottom = Math.max(a.cy + a.height / 2, b.cy + b.height / 2);
    const frame: OrientedBox = { cx: (x + right) / 2, cy: (y + bottom) / 2, width: right - x, height: bottom - y, rotation: 0 };
    drag(canvas, [right, bottom], [right + frame.width, bottom + frame.height]);
    near(rig.boxOf(line.id), { width: b.width * 2, height: b.height * 2 });
    near(rig.boxOf(rect.id), { cx: x + a.width, width: a.width * 2 });
    rig.press("z", { ctrlKey: true });
    drag(canvas, at(handle(frame, "rotate")), [frame.cx + 200, frame.cy]);
    const { start } = rig.shape<LineShape>(line.id);
    near({ cx: start.x, cy: start.y }, { cx: frame.cx - (moved.start.y - frame.cy), cy: frame.cy + (moved.start.x - frame.cx) });
    near(rig.boxOf(rect.id), { rotation: Math.PI / 2, width: a.width });
  });

  it("selects and moves a text markup, which has no handles and stays upright", () => {
    const markup = placed().find((one): one is TextMarkupShape => one.type === "text-markup")!;
    const rig = studio([markup]);
    const before = rig.boxOf(markup.id);
    click(rig.canvas, 320, 327);
    expect(rig.selected()).toEqual([markup.id]);
    // where the handles would be is only the page
    const corner = { x: before.cx + before.width / 2 + 7, y: before.cy + before.height / 2 + 7 };
    drag(rig.canvas, at(corner), [corner.x + 40, corner.y + 40]);
    expect(rig.shape(markup.id)).toEqual(markup);
    drag(rig.canvas, [320, 327], [340, 337]);
    near(rig.boxOf(markup.id), { ...before, cx: before.cx + 20, cy: before.cy + 10 });
    // a host can turn and resize it all the same
    rig.doc.transact("Turn", (tx) => tx.update(markup.id, (shape) => schema.transform(shape, { kind: "rotate", origin: { x: 0, y: 0 }, deltaRad: Math.PI / 2 }, measure)));
    near(rig.boxOf(markup.id), { cx: -(before.cy + 10), cy: before.cx + 20, width: before.width, height: before.height, rotation: 0 });
    const box = { cx: 500, cy: 500, width: 2 * before.width, height: before.height, rotation: 0 };
    rig.doc.transact("Resize", (tx) => tx.update(markup.id, (shape) => schema.transform(shape, { kind: "resizeOBB", box, flipX: false, flipY: false }, measure)));
    near(rig.boxOf(markup.id), box);
  });
});

describe("a shape's own handles", () => {
  const TRIANGLE: readonly Point[] = [{ x: 200, y: 200 }, { x: 400, y: 200 }, { x: 300, y: 400 }];

  it("a drag of a polygon's m0 adds one vertex, however often the pointer moves", () => {
    const rig = studio([{ id: "p", type: "polygon", style: { fill: "#f00", stroke: "#000" }, points: TRIANGLE }]);
    const { canvas, doc } = rig;
    click(canvas, 300, 260, {}, 2);
    send(canvas, "pointerdown", 300, 200);
    for (let i = 1; i <= 5; i++) {
      const to = { x: 300 + i * 4, y: 200 - i * 20 };
      send(canvas, "pointermove", to.x, to.y);
      const { points } = doc.ephemeral.get("local", PAGE)!.shapes![0] as PolygonShape;
      expect(points).toEqual([TRIANGLE[0], to, ...TRIANGLE.slice(1)]);
      // the document knows nothing of it yet
      expect(rig.shape<PolygonShape>("p").points).toBe(TRIANGLE);
    }
    send(canvas, "pointerup", 320, 100);
    const { points } = rig.shape<PolygonShape>("p");
    expect(points).toHaveLength(TRIANGLE.length + 1);
    expect(points[1]).toEqual({ x: 320, y: 100 });
    expect(rig.heard.filter((entry) => entry.startsWith("user"))).toEqual(["user: Edit points"]);
    // the new vertex is one now, and is moved
    drag(canvas, [320, 100], [300, 120]);
    expect(rig.shape<PolygonShape>("p").points).toEqual([TRIANGLE[0], { x: 300, y: 120 }, ...TRIANGLE.slice(1)]);
    rig.press("z", { ctrlKey: true });
    rig.press("z", { ctrlKey: true });
    expect(rig.shape<PolygonShape>("p").points).toEqual(TRIANGLE);
  });

  it("a line bends by its middle, and a double click there makes it straight", () => {
    const rig = studio();
    const { canvas, doc } = rig;
    doc.setTool("line");
    drag(canvas, [200, 200], [400, 200]);
    const [id] = rig.selected();
    // (with the line tool still: the drawn line is selected, so the press takes its handle)
    trace(canvas, [[300, 200], [300, 220], [300, 240], [300, 260]]);
    expect(rig.shapes()).toHaveLength(1);
    // the curve goes through the pointer
    expect(rig.shape<LineShape>(id!)).toMatchObject({ start: { x: 200, y: 200 }, end: { x: 400, y: 200 }, control: { x: 300, y: 320 } });
    expect(toSVG({ doc }, schema)).toContain("Q300 320 400 200");
    click(canvas, 300, 260, {}, 2);
    expect(rig.shape<LineShape>(id!)).not.toHaveProperty("control");
    expect(rig.shapes()).toHaveLength(1);
  });
});

describe("text from a version 1 file", () => {
  const V1 = {
    format: "doodl.state",
    version: 1,
    shapes: [{ id: "t", type: "text", x: 400, y: 300, text: "one two three four", fontSize: 20, fontFamily: "Arial", maxWidth: 100, rotation: 90, style: { fill: "#000000" } }],
  };

  it("wraps at its width, and is turned about its own x and y there and back", () => {
    const { pages } = migrateV1State(V1);
    const [text] = pages[0]!.shapes as [TextShape];
    expect(text).toMatchObject({ x: 400, y: 300, maxWidth: 100, rotation: Math.PI / 2 });
    const rig = studio([text]);
    const painted = callsOn(rig.canvas).flatMap(({ name, args }) => (name === "fillText" ? [args] : []));
    expect(painted.map(([line]) => line)).toEqual(["one two", "three four"]);
    // (three arguments: the letters are never squeezed)
    expect(painted.every((args) => args.length === 3 && measure.measureWidth(args[0] as string, "20px Arial") <= 100)).toBe(true);

    // a quarter of a turn clockwise about (400, 300): what went right goes down, and the lines go to the left
    const box = rig.boxOf("t");
    expect(box).toMatchObject({ width: 100, height: 50, rotation: Math.PI / 2 });
    // (the middle of the two lines is 22.5 below the top of the first one's letters)
    expect([box.cx, box.cy].map((value) => Number(value.toFixed(6)))).toEqual([400 - 22.5, 300 + 50]);

    rig.doc.transact("Turn back", (tx) => tx.update("t", (shape) => schema.transform(shape, { kind: "rotate", origin: { x: 400, y: 300 }, deltaRad: -Math.PI / 2 }, measure)));
    expect(rig.shape<TextShape>("t")).toMatchObject({ x: 400, y: 300, rotation: 0, maxWidth: 100 });
    rig.press("z", { ctrlKey: true });
    // (made by the host, and a step all the same)
    expect(rig.shape("t")).toEqual(text);

    const saved = JSON.stringify(serializeState(rig.doc));
    const { state, sourceVersion, dropped } = parseState(saved, schema);
    expect([sourceVersion, dropped]).toEqual([2, []]);
    expect(state.pages[0]!.shapes).toEqual([text]);
    expect(parseState(JSON.stringify(V1), schema).state.pages).toEqual(pages);
  });
});

describe("the text layer on a real view", () => {
  const markups = (rig: Studio): readonly TextMarkupShape[] => rig.shapes().filter((shape): shape is TextMarkupShape => shape.type === "text-markup");
  /** The boxes of characters of a line, in page units: the layer is a little off the canvas. */
  const line = (from: number, to: number, row = 0) => ({ x: ORIGIN.x + from * CHAR, y: ORIGIN.y + row * LINE, width: (to - from) * CHAR, height: LINE });

  it("marks, erases a part, and undoes both", () => {
    const rig = studio();
    rig.doc.setTool("text-highlight");
    rig.heard.length = 0;
    selectText(rig, "is mostly a matter");
    const [marked] = markups(rig);
    expect(marked).toMatchObject({ kind: "highlight", text: "is mostly a matter", rects: [line(8, 26)] });
    // (a mark on text is no drawn shape: the selection stays as it was)
    expect(rig.heard).toEqual(["user: Mark text"]);
    // the marker of the document's render config paints it: three layers
    callsOn(rig.canvas).length = 0;
    runFrame();
    expect(callsOn(rig.canvas).filter(({ name, args }) => name === "fill" && args[0] instanceof FakePath)).toHaveLength(3);

    rig.doc.setTool("text-erase");
    selectText(rig, "mostly");
    expect(markups(rig).map(({ text }) => text)).toEqual(["is", "a matter"]);
    const [first, second] = markups(rig);
    expect(first!.id).toBe(marked!.id);
    // ids of the kernel, which sort by when they were made
    expect(second!.id).toMatch(/^[\da-z]{21}$/);
    expect(second!.id > first!.id).toBe(true);
    rig.press("z", { ctrlKey: true });
    expect(markups(rig)).toEqual([marked]);
    rig.press("z", { ctrlKey: true });
    expect(markups(rig)).toEqual([]);
  });

  it("does nothing in a view that only shows, though the document can be changed, until it can be again", () => {
    const rig = studio();
    const { canvas, doc, view } = rig;
    doc.setTool("text-highlight");
    selectText(rig, "is mostly a matter");
    const before = rig.shapes();
    expect(canvas.style.pointerEvents).toBe("none");

    view.setOptions({ readOnly: true });
    expect(doc.getSnapshot().readOnly).toBe(false);
    selectText(rig, "Reading");
    doc.setTool("text-erase");
    selectText(rig, "mostly");
    expect(rig.shapes()).toBe(before);
    expect(doc.getEphemeralSnapshot(PAGE)).toEqual([]);
    // the canvas has its pointer, so that a click still selects
    expect(canvas.style.pointerEvents).toBe("");
    click(canvas, ORIGIN.x + 12 * CHAR, ORIGIN.y + LINE / 2);
    expect(rig.selected()).toEqual([before[0]!.id]);

    view.setOptions({ readOnly: false });
    expect(canvas.style.pointerEvents).toBe("none");
    selectText(rig, "mostly");
    expect(markups(rig).map(({ text }) => text)).toEqual(["is", "a matter"]);
  });

  it("asks the behavior of a mark whether it can be changed", () => {
    const rig = studio();
    rig.doc.setTool("text-highlight");
    selectText(rig, "mostly");
    const [{ id }] = markups(rig) as [TextMarkupShape];
    for (const [behavior, isChanged] of [["pinned", false], ["staged", false], ["interactive", true]] as const) {
      rig.doc.transact("Behave", (tx) => tx.update(id, { behavior }));
      rig.doc.setTool("text-erase");
      selectText(rig, "most");
      expect(markups(rig)[0]!.text, behavior).toBe(isChanged ? "ly" : "mostly");
    }
  });

  it("finds the text it can mark", () => {
    const rig = studio();
    expect(findTextInLayer(rig.text.getIndex(), "MOSTLY")).toMatchObject([{ text: "mostly", rects: [line(11, 17)] }]);
  });
});

describe("the cursor over the text", () => {
  it("follows the style and the view's options, without the pointer leaving the layer", () => {
    const rig = studio();
    const { doc, view, canvas, layer } = rig;
    layer.style.cursor = "help";
    doc.setTool("text-erase");
    doc.setTool("text-highlight");
    const drawn = canvas.style.cursor;
    expect(drawn).not.toBe("");
    expect(layer.style.cursor).toBe(drawn);
    view.setOptions({ cursors: { "text-highlight": "cell" } });
    expect(layer.style.cursor).toBe("cell");
    view.setOptions({ cursors: undefined });
    expect(layer.style.cursor).toBe(drawn);
    // what the host sets meanwhile stays until the tool's cursor is another one
    layer.style.cursor = "wait";
    doc.setStyle({ stroke: "#123456" });
    expect(layer.style.cursor).toBe("wait");
    doc.setTool("select");
    expect(layer.style.cursor).toBe("wait");
  });
});

describe("effects", () => {
  it("wake a view that rests, run in it, and leave nothing behind", async () => {
    const rig = studio([{ id: "r", type: "rect", x: 100, y: 100, width: 50, height: 50, style: { fill: "#f00" } }]);
    while (pendingFrames()) runFrame();
    const heard = vi.fn();
    const changed = vi.fn();
    rig.doc.subscribeEphemeral(heard);
    rig.doc.subscribe(changed);
    rig.doc.effects!.ping("r", PAGE, { duration: 30 });
    expect(pendingFrames()).toBe(1);
    callsOn(rig.canvas).length = 0;
    runFrame();
    const strokes = callsOn(rig.canvas).filter(({ name }) => name === "stroke");
    expect(strokes.length).toBeGreaterThan(0);
    // it runs: the next frame is asked for
    expect(pendingFrames()).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 40));
    runFrame();
    expect(pendingFrames()).toBe(0);
    // one that is taken away has its last frame painted over, and a view that is gone hears nothing
    rig.doc.effects!.ping("r", PAGE);
    runFrame();
    runFrame();
    rig.doc.effects!.clear();
    runFrame();
    expect(pendingFrames()).toBe(0);
    rig.view.destroy();
    rig.doc.effects!.ping("r", PAGE);
    expect(pendingFrames()).toBe(0);
    // who listens to the ephemeral store, to send it to others for instance, is told of nobody
    expect(heard).not.toHaveBeenCalled();
    expect(rig.doc.getEphemeralSnapshot()).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("export and save", () => {
  it("writes all seven shapes as one SVG that is well formed", () => {
    const shapes = oneOfEach();
    const rig = studio(shapes);
    const svg = toSVG({ doc: rig.doc }, schema, { measure, backgroundColor: "#ffffff" });
    const { documentElement: root } = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(root.querySelector("parsererror")).toBeNull();
    expect(root.tagName).toBe("svg");
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    // each shape alone gives something, and the whole has all of it, the highlight by the document's marker
    const markupRenderer = organicMarker();
    for (const shape of shapes) {
      const alone = toSVG([shape], schema, { measure, markupRenderer }).replace(/^<svg[^>]*>|<\/svg>$/g, "");
      expect(alone.length, shape.type).toBeGreaterThan(20);
      expect(svg, shape.type).toContain(alone);
    }
    // (the letters filled, and then their stroke)
    expect([...root.querySelectorAll("text")].map(({ textContent }) => textContent)).toEqual(["two words", "and more", "two words", "and more"]);
  });

  it("a saved drawing opens as it was", () => {
    const rig = studio(oneOfEach());
    const saved = JSON.stringify(serializeState(rig.doc, { metadata: { title: "mine" } }));
    const { state, dropped } = parseState(saved, schema);
    expect(dropped).toEqual([]);
    expect(state.metadata).toEqual({ title: "mine" });
    const again = studio(state.pages[0]!.shapes);
    expect(again.shapes()).toEqual(rig.shapes());
    expect(JSON.stringify(serializeState(again.doc, { metadata: { title: "mine" } }))).toBe(saved);
  });
});

describe("the sources", () => {
  it("have no part left that Stage 0 only put there as a stand-in", () => {
    const src = path.resolve(import.meta.dirname, "..");
    // (in two words here, or this file would be one that has it)
    const mark = ["v2", "stub"].join(" ");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(60);
    expect(files.filter((file) => readFileSync(path.join(src, file), "utf8").includes(mark))).toEqual([]);
  });
});
