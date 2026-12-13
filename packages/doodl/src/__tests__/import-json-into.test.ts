// @vitest-environment jsdom
/**
 * `importJSONInto(doodl, text)` on a core doodl does what `doodl.importJSON(text)` does on a
 * complete one. Every file here is opened in both, next to a saved and a temporary shape that are
 * already there, and everything a host can see is compared: the answer or the error, the shapes,
 * the events, the history and the console. What `importJSON` does is checked in
 * `state-format.test.ts`, `facade-parity/golden-state.test.ts` and `doodl-bounds.test.ts`.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCoreDoodl, type CoreDoodl } from "../core-doodl";
import { importJSONInto } from "../doodl";
import { StateError } from "../drivers/state-format";
import type { DrawShape } from "../types";
import { mountDoodl } from "./doodl-harness";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../__fixtures__");
const files = ["formats/doodl.state", "golden/doodl.state"].flatMap((dir) =>
  readdirSync(path.join(fixtures, dir), { recursive: true })
    .map(String)
    .filter((name) => name.endsWith(".json"))
    .map((name): [string, string] => [
      `${dir}/${name}`,
      readFileSync(path.join(fixtures, dir, name), "utf8"),
    ])
);

const rect = (id: string, x = 10): object => ({
  id,
  type: "rect",
  x,
  y: 10,
  width: 40,
  height: 30,
  style: { fill: "#f00" },
});
const made: [string, unknown][] = [
  ["an empty drawing", { shapes: [] }],
  ["one bad shape among good ones", { shapes: [rect("a"), { id: "bad", type: "rect" }, rect("b")] }],
  ["nothing but bad shapes", { shapes: [{ id: "bad", type: "rect" }, null, 7] }],
  ["malformed metadata", { version: 1, shapes: [rect("a")], metadata: { createdAt: 5 } }],
  ["a shape far off the page", { shapes: [rect("a", 180), rect("b", 900)] }],
  ["two shapes with one id", { shapes: [rect("a"), rect("a", 90)] }],
  ["a shape with the id of the temporary one", { shapes: [rect("temporary", 60)] }],
  ["the shapes that are there", { shapes: [rect("old")] }],
  ["shapes without an id", { shapes: [{ ...rect("x"), id: undefined }] }],
  ["a file from a newer version", { version: 99, shapes: [rect("a")] }],
  ["shapes from a newer version", { version: 1, shapeVersion: 99, shapes: [rect("a")] }],
  ["another format", { format: "other", version: 1, shapes: [] }],
  ["no drawing: an empty object", {}],
  ["no drawing: a list", []],
  ["no drawing: a number", 7],
  ["no drawing: null", null],
  ["version 0", { version: 0, shapes: [] }],
];
const texts: [string, string][] = [
  ...files,
  ...made.map(([name, file]): [string, string] => [name, JSON.stringify(file)]),
  ["text that is not JSON", "{nope"],
  ["no text", ""],
];

let closing: (() => void)[] = [];
beforeEach(() => vi.spyOn(Math, "random").mockReturnValue(0.5)); // (the ids the reader makes)
afterEach(() => {
  for (const close of closing) close();
  closing = [];
  vi.restoreAllMocks();
});

const complete = (): CoreDoodl & { importJSON(text: string): unknown } => {
  const { doodl, destroy } = mountDoodl();
  closing.push(destroy);
  return doodl;
};
const core = (): CoreDoodl => {
  complete(); // (installs the canvas stubs)
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 100;
  const doodl = createCoreDoodl(canvas);
  closing.push(() => doodl.destroy());
  return doodl;
};

/** Everything a host sees when it opens `text` in this doodl */
function watch<T extends CoreDoodl>(doodl: T, open: (doodl: T) => unknown): Record<string, unknown> {
  doodl.addShape(rect("old") as DrawShape);
  doodl.setShapesByBehavior("backdrop", [rect("temporary", 20) as DrawShape]);
  doodl.select(["old"]);
  const events: string[] = [];
  for (const name of ["shapesChange", "stateChange", "selectionChange", "historyChange"] as const) {
    doodl.on(name, () => events.push(name));
  }
  const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  let answer: unknown;
  let error: unknown;
  try {
    answer = open(doodl);
  } catch (thrown) {
    error = thrown;
  }
  const seen = {
    answer,
    error: error && [(error as Error).constructor.name, (error as Error).message],
    shapes: structuredClone(doodl.getAllShapes()),
    selected: doodl.getSelectedIds(),
    undo: doodl.canUndo(),
    events,
    warned: warned.mock.calls.map((call) => [...call]),
  };
  warned.mockRestore();
  return seen;
}

describe("importJSONInto on a core doodl, as importJSON on a complete one", () => {
  it("there are files to open, the one of 26.11.1 among them", () => {
    expect(files.length).toBeGreaterThan(3);
    expect(files.some(([name]) => name.includes("26.11.1"))).toBe(true);
  });

  it.each(texts)("%s", (_name, text) => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1);
    const expected = watch(complete(), (doodl) => doodl.importJSON(text));
    expect(watch(core(), (doodl) => importJSONInto(doodl, text))).toEqual(expected);
    now.mockRestore();
  });

  it("one bad shape is left out and said, the rest opens, and a temporary shape stays", () => {
    const seen = watch(core(), (doodl) =>
      importJSONInto(doodl, JSON.stringify({ shapes: [rect("a"), { id: "bad", type: "rect" }] }))
    );
    expect(seen).toMatchObject({
      answer: { version: 1, dropped: 1 },
      shapes: [{ id: "a" }, { id: "temporary" }],
    });
    expect(seen.warned).toHaveLength(1);
  });

  it("a shape partly off the page opens where it was saved, whatever the bounds policy", () => {
    const doodl = core();
    expect(doodl.getBoundsPolicy()).toBe("constrain");
    importJSONInto(doodl, JSON.stringify({ shapes: [rect("a", 180)] }));
    expect(doodl.getShapes()).toMatchObject([{ x: 180 }]);
  });

  it("opens what a core doodl saved", () => {
    const [one, two] = [core(), core()];
    one.addShape(rect("a", 60) as DrawShape);
    one.addShape(rect("b", 90) as DrawShape);
    expect(importJSONInto(two, one.exportJSON())).toEqual({ version: 1, dropped: 0 });
    expect(two.getShapes()).toEqual(one.getShapes());
  });

  it("a newer file is refused, and the drawing stays", () => {
    const doodl = core();
    doodl.addShape(rect("old") as DrawShape);
    const open = (): unknown => importJSONInto(doodl, JSON.stringify({ version: 99, shapes: [] }));
    expect(open).toThrow(StateError);
    expect(open).toThrow(/newer doodl/);
    expect(doodl.getShapes()).toMatchObject([{ id: "old" }]);
  });

  it("opens a drawing in a complete doodl too", () => {
    const doodl = complete();
    importJSONInto(doodl, JSON.stringify({ shapes: [rect("a")] }));
    expect(doodl.getShapes()).toMatchObject([{ id: "a" }]);
  });
});
