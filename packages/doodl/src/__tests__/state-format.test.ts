// @vitest-environment jsdom
/**
 * The doodl.state format: envelope, legacy files, the newer-version refusal,
 * repair, and what a loaded state does to the instance. Fixtures live in
 * `__fixtures__/formats/doodl.state/`, one per version ever written.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import {
  migrateShapes,
  readState,
  readStateJSON,
  validateShapes,
} from "../drivers/state-format";
import {
  deserializeFromObject,
  isValidState,
  repairState,
  serializeState,
  StateError,
} from "../drivers/state-driver";
import type { DrawShape } from "../shapes";
import { registerBuiltinShapes } from "../shapes/register-builtins";
import { createRectShape } from "../shapes/rect/types";
import { SHAPE_VERSION } from "../types/state";

function fixtureText(name: string): string {
  // Not `new URL(..., import.meta.url)`: jsdom replaces the global URL.
  const here = path.dirname(fileURLToPath(import.meta.url));
  return readFileSync(
    path.resolve(here, "../../__fixtures__/formats/doodl.state", `${name}.json`),
    "utf8"
  );
}

function fixture(name: string): { shapes: DrawShape[] } & Record<string, unknown> {
  return JSON.parse(fixtureText(name)) as { shapes: DrawShape[] } & Record<string, unknown>;
}

function fakeContext(): CanvasRenderingContext2D {
  const fns = new Map<string, unknown>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "getTransform") return () => ({ a: 1, d: 1 });
        if (prop === "measureText") return () => ({ width: 0 });
        if (!fns.has(prop)) fns.set(prop, () => undefined);
        return fns.get(prop);
      },
      set: () => true,
    }
  ) as unknown as CanvasRenderingContext2D;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext = (() => fakeContext()) as unknown as typeof canvas.getContext;
  document.body.appendChild(canvas);
  return canvas;
}

const instances: Doodl[] = [];

function create(
  options: ConstructorParameters<typeof Doodl>[1] = {},
  size = { width: 400, height: 300 }
): Doodl {
  const doodl = new Doodl(createCanvas(size.width, size.height), options);
  instances.push(doodl);
  return doodl;
}

beforeEach(() => {
  registerBuiltinShapes();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

afterEach(() => {
  for (const d of instances.splice(0)) d.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function captureError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("format fixtures: every version ever written reads to the latest", () => {
  test("v1 (the envelope written today) loads unchanged", () => {
    const file = fixture("v1");
    const result = readStateJSON(fixtureText("v1"));
    expect(result.version).toBe(1);
    expect(result.dropped).toBe(0);
    expect(result.state.format).toBe("doodl.state");
    expect(result.state.shapeVersion).toBe(SHAPE_VERSION);
    expect(result.state.shapes).toEqual(file.shapes);
    expect(result.state.metadata).toEqual(file.metadata);
  });

  test("v1-legacy (saved before the envelope: version and shapes, no format) loads identically", () => {
    const file = fixture("v1-legacy");
    const doodl = create();
    const result = doodl.importJSON(fixtureText("v1-legacy"));
    expect(result).toEqual({ version: 1, dropped: 0 });
    expect(doodl.getAllShapes()).toEqual(file.shapes);
  });

  test("v1-bare-shapes ({ shapes } with no version: the studio memo and doodl-go state pane) loads", () => {
    const file = fixture("v1-bare-shapes");
    expect(file.version).toBeUndefined();
    const doodl = create();
    const result = doodl.importJSON(fixtureText("v1-bare-shapes"));
    expect(result).toEqual({ version: 1, dropped: 0 });
    expect(doodl.getAllShapes()).toEqual(file.shapes);
  });

  test("a bare { shapes } object with version 1 loads too", () => {
    const { state, version } = readState({ version: 1, shapes: [] });
    expect(version).toBe(1);
    expect(state.shapes).toEqual([]);
  });

  test("an old file written back out comes out as doodl.state with the envelope first", () => {
    const doodl = create();
    doodl.importJSON(fixtureText("v1-legacy"));
    const out = JSON.parse(doodl.exportJSON()) as Record<string, unknown>;
    expect(Object.keys(out).slice(0, 3)).toEqual(["format", "version", "shapeVersion"]);
    expect(out.format).toBe("doodl.state");
    expect(out.version).toBe(1);
    expect(out.shapeVersion).toBe(SHAPE_VERSION);
    expect(out.shapes).toEqual(fixture("v1-legacy").shapes);
  });

  test("a written file reads back to the same shapes", () => {
    const first = create();
    first.importJSON(fixtureText("v1"));
    const second = create();
    expect(second.importJSON(first.exportJSON())).toEqual({ version: 1, dropped: 0 });
    expect(second.getAllShapes()).toEqual(first.getAllShapes());
  });

  test("unknown top-level fields are kept by the reader", () => {
    const { state } = readState({ format: "doodl.state", version: 1, shapes: [], note: "keep" });
    expect((state as unknown as { note: string }).note).toBe("keep");
  });
});

describe("a file from a newer doodl is refused", () => {
  const cases: Array<[string, unknown]> = [
    ["version 99 in the envelope", { format: "doodl.state", version: 99, shapes: [] }],
    ["version 99 without a format (legacy)", { version: 99, shapes: [] }],
    ["shapeVersion 99", { format: "doodl.state", version: 1, shapeVersion: 99, shapes: [] }],
  ];

  for (const [name, file] of cases) {
    test(`${name} throws a StateError that says so`, () => {
      const error = captureError(() => create().importJSON(JSON.stringify(file)));
      expect(error).toBeInstanceOf(StateError);
      expect((error as StateError).message).toMatch(/made by a newer doodl/);
      expect((error as StateError).message).toMatch(/Update @n-uf\/doodl/);
    });
  }

  test("the instance keeps its shapes when the import is refused", () => {
    const doodl = create();
    doodl.importJSON(fixtureText("v1-legacy"));
    const before = doodl.getAllShapes();
    expect(() => doodl.importJSON(JSON.stringify({ version: 99, shapes: [] }))).toThrow(StateError);
    expect(doodl.getAllShapes()).toEqual(before);
  });

  test("setState, initialState and deserializeFromObject refuse it too", () => {
    const file = { format: "doodl.state", version: 99, shapes: [] } as unknown as Parameters<Doodl["setState"]>[0];
    expect(() => create().setState(file)).toThrow(/newer doodl/);
    expect(() => create({ initialState: file })).toThrow(/newer doodl/);
    expect(() => deserializeFromObject(file)).toThrow(/newer doodl/);
  });

  test("migrateShapes refuses a shapeVersion above SHAPE_VERSION", () => {
    expect(() => migrateShapes([], SHAPE_VERSION + 1)).toThrow(/made by a newer doodl/);
  });
});

describe("files that are not drawings", () => {
  test("text that is not JSON", () => {
    const error = captureError(() => create().importJSON("{nope"));
    expect(error).toBeInstanceOf(StateError);
    expect((error as StateError).message).toBe("Invalid JSON");
  });

  test.each([
    ["an array", "[]"],
    ["null", "null"],
    ["a number", "3"],
    ["no shapes array", '{"version":1}'],
    ["shapes that is not an array", '{"shapes":{}}'],
    ["a zero version", '{"version":0,"shapes":[]}'],
    ["a fractional version", '{"version":1.5,"shapes":[]}'],
    ["a string version", '{"version":"1","shapes":[]}'],
    ["a bad shapeVersion", '{"shapeVersion":0,"shapes":[]}'],
    ["another format", '{"format":"doodl.notes","version":1,"shapes":[]}'],
  ])("%s throws a StateError", (_name, json) => {
    expect(captureError(() => create().importJSON(json))).toBeInstanceOf(StateError);
  });

  test("a malformed metadata block is dropped, not an error", () => {
    const { state } = readState({ shapes: [], metadata: { createdAt: 5 } });
    expect(state.metadata).toBeUndefined();
  });
});

describe("repair: invalid shapes are dropped and counted", () => {
  const good = (id: string) => ({ ...createRectShape(1, 2, 3, 4), id });

  test("one invalid shape among three gives dropped: 1", () => {
    const doodl = create();
    const file = {
      shapes: [good("a"), { id: "b", type: "rect", x: "left" }, good("c")],
    };
    const result = doodl.importJSON(JSON.stringify(file));
    expect(result.dropped).toBe(1);
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a", "c"]);
  });

  test("a shape of an unregistered type, a non-object and one with a non-string id are dropped", () => {
    const { shapes, dropped } = validateShapes([
      good("a"),
      { id: "x", type: "no-such-shape", style: {} },
      null,
      "text",
      { ...good("b"), id: 7 },
    ]);
    expect(shapes.map((s) => s.id)).toEqual(["a"]);
    expect(dropped).toBe(4);
  });

  test("validateShapes keeps unknown fields and the order", () => {
    const shape = { ...good("a"), extra: { keep: true } };
    const result = validateShapes([good("z"), shape]);
    expect(result.shapes[1]).toBe(shape);
    expect(result.shapes.map((s) => s.id)).toEqual(["z", "a"]);
  });

  test("validateShapes rejects a value that is not a list", () => {
    expect(() => validateShapes({})).toThrow(StateError);
  });

  test("setState and initialState drop invalid shapes with a console warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const state = {
      version: 1,
      shapes: [good("a"), { id: "bad", type: "rect" }],
    } as Parameters<Doodl["setState"]>[0];
    const viaSet = create();
    viaSet.setState(state);
    const viaOption = create({ initialState: state });
    expect(viaSet.getAllShapes().map((s) => s.id)).toEqual(["a"]);
    expect(viaOption.getAllShapes().map((s) => s.id)).toEqual(["a"]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  test("deserializeFromObject stays strict about an invalid shape", () => {
    expect(() =>
      deserializeFromObject({ version: 1, shapes: [{ id: "bad", type: "rect" }] })
    ).toThrow(/Invalid drawing state structure/);
  });
});

describe("migrateShapes", () => {
  test("at the current version it returns the same shapes", () => {
    const shapes = fixture("v1").shapes;
    const out = migrateShapes(shapes, SHAPE_VERSION);
    expect(out).toEqual(shapes);
    expect(out).not.toBe(shapes);
  });

  test.each([0, -1, 1.5, Number.NaN])("a version of %s is not a version", (v) => {
    expect(() => migrateShapes([], v)).toThrow(StateError);
  });
});

describe("persisted shapes only", () => {
  const ephemeral = (): DrawShape => ({
    ...createRectShape(5, 5, 10, 10),
    id: "find-match:1:0:0",
    behavior: "backdrop",
  });

  test("an ephemeral shape is not in exportJSON or getState", () => {
    const doodl = create();
    doodl.setShapes([createRectShape(1, 2, 3, 4), ephemeral()]);
    expect(doodl.getAllShapes()).toHaveLength(2);
    const exported = JSON.parse(doodl.exportJSON()) as { shapes: DrawShape[] };
    expect(exported.shapes).toHaveLength(1);
    expect(exported.shapes.some((s) => s.id === "find-match:1:0:0")).toBe(false);
    expect(doodl.getState().shapes).toHaveLength(1);
  });

  test("the stateChange payload leaves it out too", () => {
    const doodl = create();
    const seen: number[] = [];
    doodl.on("stateChange", (state) => seen.push(state.shapes.length));
    doodl.setShapes([createRectShape(1, 2, 3, 4), ephemeral()]);
    expect(seen).toEqual([1]);
  });
});

describe("loading never rewrites geometry", () => {
  // Shapes lie beyond a 50 x 40 canvas.
  const big = [
    { ...createRectShape(10, 10, 300, 200), id: "big" },
    { ...createRectShape(400, 300, 50, 50), id: "away" },
  ];
  const file = { format: "doodl.state", version: 1, shapeVersion: 1, shapes: big };
  const small = { width: 50, height: 40 };

  test("importJSON leaves coordinates unchanged on a smaller canvas", () => {
    const doodl = create({}, small);
    expect(doodl.getBoundsPolicy()).toBe("constrain");
    doodl.importJSON(JSON.stringify(file));
    expect(doodl.getAllShapes()).toEqual(big);
  });

  test("setState leaves them unchanged", () => {
    const doodl = create({}, small);
    doodl.setState(file as Parameters<Doodl["setState"]>[0]);
    expect(doodl.getAllShapes()).toEqual(big);
  });

  test("initialState leaves them unchanged", () => {
    const doodl = create({ initialState: file as Parameters<Doodl["setState"]>[0] }, small);
    expect(doodl.getAllShapes()).toEqual(big);
  });

  test("a loaded file survives being saved again", () => {
    const doodl = create({}, small);
    doodl.importJSON(JSON.stringify(file));
    expect((JSON.parse(doodl.exportJSON()) as { shapes: unknown[] }).shapes).toEqual(big);
  });

  test("setShapes called directly still applies the bounds policy", () => {
    const doodl = create({}, small);
    doodl.setShapes(big);
    expect(doodl.getAllShapes()).not.toEqual(big);
  });

  // RULED (flips at stage 6; section 14 event order, section 8.1 setShapes): a load fires shapesChange, then
  // stateChange, then selectionChange only if the ordered list of selected ids differs. Loading a new file keeps no
  // selection (the ids differ), so with something selected it fires; with nothing selected it does not. A load that
  // is structurally equal to what is there fires nothing (section 15 item 2).
  test.fails("RULED (flips at stage 6): loading notifies shapesChange, stateChange, then selectionChange when the selection changed", () => {
    const doodl = create({}, small);
    doodl.addShape({ id: "old", type: "rect", x: 1, y: 1, width: 5, height: 5, style: {} } as never);
    doodl.select(["old"]);
    const events: string[] = [];
    doodl.on("shapesChange", () => events.push("shapes"));
    doodl.on("selectionChange", () => events.push("selection"));
    doodl.on("stateChange", () => events.push("state"));
    doodl.importJSON(JSON.stringify(file));
    expect(events).toEqual(["shapes", "state", "selection"]);
    events.length = 0;
    doodl.importJSON(JSON.stringify(file)); // the same file again: nothing changed
    expect(events).toEqual([]);
    // and into an instance with nothing selected, a different file: shapes and state, no selection
    doodl.setShapes([]);
    events.length = 0;
    doodl.importJSON(JSON.stringify(file));
    expect(events).toEqual(["shapes", "state"]);
  });

  // TODAY. Retires at stage 6 (the event order and the selectionChange on every load).
  test("TODAY (retires at stage 6): loading notifies like setShapes (shapesChange, selectionChange, stateChange)", () => {
    const doodl = create({}, small);
    const events: string[] = [];
    doodl.on("shapesChange", () => events.push("shapes"));
    doodl.on("selectionChange", () => events.push("selection"));
    doodl.on("stateChange", () => events.push("state"));
    doodl.importJSON(JSON.stringify(file));
    expect(events).toEqual(["shapes", "selection", "state"]);
  });
});

describe("serializeState writes the envelope", () => {
  test("format, version and shapeVersion come first", () => {
    const out = JSON.parse(serializeState({ version: 1, shapes: [] })) as Record<string, unknown>;
    expect(Object.keys(out).slice(0, 3)).toEqual(["format", "version", "shapeVersion"]);
    expect(out.format).toBe("doodl.state");
  });
});

describe("a newer file is recognised before its structure is judged", () => {
  test("a version 2 document with no shapes array says newer, not 'expected a shapes array'", () => {
    const file = '{"format":"doodl.state","version":2,"shapeVersion":2,"pages":[]}';
    const error = captureError(() => create().importJSON(file));
    expect(error).toBeInstanceOf(StateError);
    expect((error as StateError).message).toMatch(/made by a newer doodl/);
  });

  test.each([
    ["shapeVersion alone", '{"format":"doodl.state","version":1,"shapeVersion":2,"pages":[]}'],
    ["a version with a bad shapes field", '{"format":"doodl.state","version":2,"shapes":"x"}'],
  ])("%s", (_name, file) => {
    expect((captureError(() => readStateJSON(file)) as StateError).message).toMatch(
      /made by a newer doodl/
    );
  });

  test("without a format, an object with no shapes array is simply not a drawing", () => {
    const error = captureError(() => readStateJSON('{"version":3,"pages":[]}'));
    expect(error).toBeInstanceOf(StateError);
    expect((error as StateError).message).toMatch(/shapes array/);
  });

  test("a bad version is still an error when the document is the right format", () => {
    expect(captureError(() => readStateJSON('{"format":"doodl.state","version":0}'))).toBeInstanceOf(
      StateError
    );
  });
});

describe("repairState, serializeState and isValidState follow the version rules", () => {
  const good = (id: string) => ({ ...createRectShape(1, 2, 3, 4), id });
  const newerState = { version: 2, shapes: [] } as unknown as Parameters<typeof serializeState>[0];
  const newerShapes = { version: 1, shapeVersion: 2, shapes: [] } as unknown as Parameters<
    typeof serializeState
  >[0];

  test("repairState rethrows the newer-version error", () => {
    expect(() => repairState(newerState)).toThrow(/made by a newer doodl/);
    expect(() => repairState(newerShapes)).toThrow(/made by a newer doodl/);
    expect(captureError(() => repairState(newerState))).toBeInstanceOf(StateError);
  });

  test("repairState still repairs what is merely damaged", () => {
    const repaired = repairState({
      version: "x",
      shapes: [good("a"), { id: "bad", type: "rect" }],
      metadata: { createdAt: "2026-01-01T00:00:00.000Z" },
    });
    expect(repaired.format).toBe("doodl.state");
    expect(repaired.version).toBe(1);
    expect(repaired.shapeVersion).toBe(SHAPE_VERSION);
    expect(repaired.shapes.map((s) => s.id)).toEqual(["a"]);
    expect(repaired.metadata?.createdAt).toBe("2026-01-01T00:00:00.000Z");
    expect(repairState(null).shapes).toEqual([]);
    expect(repairState({}).shapes).toEqual([]);
  });

  test("serializeState refuses a state made by a newer doodl", () => {
    expect(() => serializeState(newerShapes)).toThrow(/made by a newer doodl/);
    expect(() => serializeState(newerState)).toThrow(/made by a newer doodl/);
    expect(captureError(() => serializeState(newerShapes))).toBeInstanceOf(StateError);
  });

  test("isValidState is false for a newer version or shapeVersion", () => {
    expect(isValidState({ version: 1, shapes: [good("a")] })).toBe(true);
    expect(isValidState({ version: 1, shapeVersion: 1, shapes: [] })).toBe(true);
    expect(isValidState(newerState)).toBe(false);
    expect(isValidState(newerShapes)).toBe(false);
    expect(isValidState({ version: 1, shapeVersion: "x", shapes: [] })).toBe(false);
  });
});

describe("hand-built shapes the old importJSON drew still load", () => {
  const style = { stroke: "#000", strokeWidth: 1 };
  const cases: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
    [
      "a freehand without closed",
      { id: "f", type: "freehand", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], style },
      { closed: false },
    ],
    [
      "a text without fontSize and fontFamily",
      { id: "t", type: "text", text: "hi", x: 5, y: 6, style },
      { fontSize: 16, fontFamily: "sans-serif" },
    ],
    [
      "a text highlight without text",
      { id: "h", type: "text-highlight", rects: [{ x: 1, y: 2, width: 3, height: 4 }], style },
      { text: "" },
    ],
  ];

  test.each(cases)("%s loads with dropped: 0 and its geometry untouched", (_name, shape, filled) => {
    const doodl = create();
    const result = doodl.importJSON(JSON.stringify({ shapes: [shape] }));
    expect(result.dropped).toBe(0);
    expect(doodl.getAllShapes()).toEqual([{ ...shape, ...filled }]);
  });

  test("a shape without an id gets a generated one", () => {
    const doodl = create();
    const shape = { type: "rect", x: 1, y: 2, width: 3, height: 4, style };
    const withEmpty = { ...shape, id: "" };
    const result = doodl.importJSON(JSON.stringify({ shapes: [shape, withEmpty] }));
    expect(result.dropped).toBe(0);
    const [a, b] = doodl.getAllShapes();
    expect(a?.id).toMatch(/^shape-/);
    expect(b?.id).toMatch(/^shape-/);
    expect(a?.id).not.toBe(b?.id);
    expect(a).toMatchObject(shape);
  });

  test("geometry is never invented: a rect without x is still dropped", () => {
    const result = create().importJSON(
      JSON.stringify({ shapes: [{ id: "r", type: "rect", y: 2, width: 3, height: 4, style }] })
    );
    expect(result.dropped).toBe(1);
  });

  test("the same holds through setState, initialState and validateShapes", () => {
    const [, shape] = cases[0] as (typeof cases)[number];
    const state = { version: 1, shapes: [shape] } as unknown as Parameters<Doodl["setState"]>[0];
    const viaSet = create();
    viaSet.setState(state);
    expect(viaSet.getAllShapes()[0]).toMatchObject({ closed: false });
    expect(create({ initialState: state }).getAllShapes()[0]).toMatchObject({ closed: false });
    expect(validateShapes([shape]).dropped).toBe(0);
  });

  test("importJSON warns when it drops shapes, and not when it drops none", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    create().importJSON('{"shapes":[{"id":"bad","type":"rect"}]}');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/1 invalid shape dropped/);
    warn.mockClear();
    create().importJSON(fixtureText("v1"));
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("initialState stays lenient", () => {
  const rect = { ...createRectShape(1, 2, 3, 4), id: "a" };
  const initial = (state: unknown) =>
    create({ initialState: state as Parameters<Doodl["setState"]>[0] });

  test.each([
    ["no shapes", {}],
    ["empty shapes", { shapes: [] }],
    ["shapes that is not a list", { shapes: "nope" }],
    ["a null shapes", { shapes: null }],
  ])("%s gives an empty canvas", (_name, state) => {
    expect(initial(state).getAllShapes()).toEqual([]);
  });

  test.each([
    ["a non-numeric version", { version: "x", shapes: [rect] }],
    ["version 0", { version: 0, shapes: [rect] }],
    ["a fractional version", { version: 1.5, shapes: [rect] }],
    ["a bad shapeVersion", { version: 1, shapeVersion: "x", shapes: [rect] }],
    ["an unknown format", { format: "other", shapes: [rect] }],
  ])("%s is read as version 1", (_name, state) => {
    expect(initial(state).getAllShapes()).toEqual([rect]);
  });

  test("only a newer version or shapeVersion throws", () => {
    expect(() => initial({ version: 2, shapes: [rect] })).toThrow(/made by a newer doodl/);
    expect(() => initial({ version: 1, shapeVersion: 2, shapes: [rect] })).toThrow(
      /made by a newer doodl/
    );
    expect(() => initial({ version: 2 })).toThrow(StateError);
  });

  test("the strict entry points still reject the same states", () => {
    expect(() => create().importJSON('{"version":0,"shapes":[]}')).toThrow(StateError);
    expect(() => create().importJSON("{}")).toThrow(StateError);
  });
});

describe("a load replaces only persisted shapes", () => {
  const backdrop = (id: string): DrawShape => ({
    ...createRectShape(5, 5, 10, 10),
    id,
    behavior: "backdrop",
  });

  test("importJSON(exportJSON()) keeps backdrop and search shapes", () => {
    const doodl = create();
    doodl.setShapes([createRectShape(1, 2, 3, 4), backdrop("find-match:1:0:0"), backdrop("bg")]);
    const before = doodl.getAllShapes();
    doodl.importJSON(doodl.exportJSON());
    expect(doodl.getAllShapes().map((s) => s.id).sort()).toEqual(before.map((s) => s.id).sort());
    expect(doodl.getAllShapes().filter((s) => s.behavior === "backdrop")).toHaveLength(2);
  });

  test("setState keeps them too, and replaces the persisted ones", () => {
    const doodl = create();
    const old = { ...createRectShape(1, 2, 3, 4), id: "old" };
    const fresh = { ...createRectShape(9, 9, 3, 4), id: "fresh" };
    doodl.setShapes([old, backdrop("find-match:1:0:0")]);
    doodl.setState({ version: 1, shapes: [fresh] });
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["fresh", "find-match:1:0:0"]);
    expect(doodl.getShapes().map((s) => s.id)).toEqual(["fresh"]);
  });

  test("a loaded shape wins over a temporary one with the same id", () => {
    const doodl = create();
    doodl.setShapes([backdrop("same")]);
    doodl.importJSON(JSON.stringify({ shapes: [{ ...createRectShape(1, 2, 3, 4), id: "same" }] }));
    expect(doodl.getAllShapes()).toHaveLength(1);
    expect(doodl.getAllShapes()[0]?.behavior).toBeUndefined();
  });

  test("setShapes still replaces everything", () => {
    const doodl = create();
    doodl.setShapes([backdrop("bg")]);
    doodl.setShapes([]);
    expect(doodl.getAllShapes()).toEqual([]);
  });
});
