// @vitest-environment jsdom
/**
 * `createCoreDoodl` and its parts. What needs a real page (pixels, touch, the text layer) is in
 * doodl-react's `__browser__/core-doodl.browser.test.ts`, and what a bundle holds in
 * `core-bundle.test.ts`.
 */

import { afterEach, describe, expect, it } from "vitest";
import { createCoreDoodl, type CoreDoodl, type CoreDoodlOptions } from "../core-doodl";
import { createDoodl, type DoodlOptions } from "../doodl";
import { keyboardInput, textHighlighter, touchInput } from "../parts";
import type { DrawShape } from "../types";
import { drag, installCanvasStubs, key, mountDoodl } from "./doodl-harness";

let open: { doodl: CoreDoodl; canvas: HTMLCanvasElement }[] = [];

function mount(options?: CoreDoodlOptions): { doodl: CoreDoodl; canvas: HTMLCanvasElement } {
  installCanvasStubs();
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 100;
  document.body.appendChild(canvas);
  const made = { doodl: createCoreDoodl(canvas, options), canvas };
  open.push(made);
  return made;
}

afterEach(() => {
  for (const { doodl, canvas } of open) {
    doodl.destroy();
    canvas.remove();
  }
  open = [];
});

const ids = (doodl: CoreDoodl): string[] => doodl.getShapes().map((s) => s.id);
const highlight = (id: string, x: number): DrawShape =>
  ({
    id,
    type: "text-highlight",
    rects: [{ x, y: 10, width: 60, height: 12 }],
    text: id,
    style: { fill: "#ff0", fillOpacity: 0.4 },
  }) as DrawShape;

describe("createCoreDoodl without parts", () => {
  it("draws, selects, moves and undoes with the mouse", () => {
    const { doodl, canvas } = mount({ initialTool: "rect", initialStyle: { fill: "#f00" } });
    drag(canvas, [10, 10], [50, 40]);
    expect(doodl.getShapes()).toMatchObject([{ type: "rect", x: 10, y: 10, width: 40, height: 30 }]);
    doodl.setTool("select");
    drag(canvas, [30, 25], [50, 35]);
    expect(doodl.getShapes()).toMatchObject([{ x: 30, y: 20 }]);
    expect([doodl.undo(), doodl.undo()]).toEqual([true, true]);
    expect(doodl.getShapes()).toEqual([]);
  });
});

describe("addShape of a highlight that overlaps another", () => {
  it("without the highlighter both stay, as they were given", () => {
    const { doodl } = mount();
    const given = [highlight("a", 10), highlight("b", 40)];
    for (const shape of given) doodl.addShape(shape);
    expect(doodl.getShapes()).toEqual(given);
  });

  it("with the highlighter they become one", () => {
    const { doodl } = mount({ parts: [textHighlighter()] });
    doodl.addShape(highlight("a", 10));
    doodl.addShape(highlight("b", 40));
    expect(doodl.getShapes()).toMatchObject([{ rects: [{ x: 10, y: 10, width: 90, height: 12 }] }]);
  });

  it("with mergeHighlights off they stay", () => {
    const { doodl } = mount({ parts: [textHighlighter({ mergeHighlights: false })] });
    doodl.addShape(highlight("a", 10));
    doodl.addShape(highlight("b", 40));
    expect(ids(doodl)).toEqual(["a", "b"]);
  });
});

/** Options as a host in JavaScript may pass them */
const untyped = (options: Record<string, unknown>): CoreDoodlOptions => options as CoreDoodlOptions;
const state = { format: "doodl.state", version: 2, shapes: [] };

describe("a part that is missing", () => {
  const needs = (tool: string): string =>
    `The "${tool}" tool needs a part: createCoreDoodl(canvas, { parts: [textHighlighter()] })`;

  it.each(["text-highlight", "text-unhighlight"] as const)(
    'setTool("%s") throws, the tool stays and nothing fires',
    (tool) => {
      const { doodl, canvas } = mount({
        initialTool: "polygon",
        parts: [keyboardInput(), touchInput()],
      });
      const fired: string[] = [];
      doodl.on("toolChange", (t) => fired.push(t));
      // a polygon under way stays too: nothing was changed
      drag(canvas, [10, 10], [10, 10]);
      expect(doodl.canUndo()).toBe(true);

      expect(() => doodl.setTool(tool)).toThrow(new Error(needs(tool)));
      expect([doodl.getTool(), fired, doodl.canUndo()]).toEqual(["polygon", [], true]);

      doodl.setReadOnly(true);
      expect(() => doodl.setTool(tool)).toThrow(new Error(needs(tool)));
    }
  );

  it.each(["text-highlight", "text-unhighlight"] as const)("initialTool %s throws", (initialTool) => {
    expect(() => mount({ initialTool })).toThrow(new Error(needs(initialTool)));
    expect(mount({ initialTool, parts: [textHighlighter()] }).doodl.getTool()).toBe(initialTool);
  });

  it.each([
    ["keyboard", true, "keyboardInput"],
    ["touch", true, "touchInput"],
    ["mergeHighlights", true, "textHighlighter"],
    ["selectionOptions", { minSelectionLength: 2 }, "textHighlighter"],
  ])("the option %s throws, also next to the part", (option, value, part) => {
    const error = new Error(`createCoreDoodl has no "${option}" option. Add the ${part}() part.`);
    expect(() => mount(untyped({ [option]: value }))).toThrow(error);
    const parts = [keyboardInput(), touchInput(), textHighlighter()];
    expect(() => mount(untyped({ [option]: value, parts }))).toThrow(error);
    // nothing was asked for, so nothing is missing
    for (const off of [false, undefined]) {
      expect(() => mount(untyped({ [option]: off }))).not.toThrow();
    }
  });

  it("the option initialState throws and says how to open a drawing", () => {
    expect(() => mount(untyped({ initialState: state }))).toThrow(
      new Error(
        'createCoreDoodl has no "initialState" option. Call importJSONInto(doodl, JSON.stringify(state)) after creating it.'
      )
    );
  });

  it("setState and importJSON are not there", () => {
    const { doodl } = mount();
    expect("setState" in doodl).toBe(false);
    expect("importJSON" in doodl).toBe(false);
  });

  it("a text layer without the highlighter is no mistake", () => {
    const textLayer = document.createElement("div");
    expect(mount({ textLayer }).doodl.getTextLayer()).toBe(textLayer);
  });

  it("a call that throws leaves nothing on the canvas", () => {
    const canvas = document.createElement("canvas");
    expect(() => createCoreDoodl(canvas, untyped({ touch: true }))).toThrow();
    expect(canvas.getAttribute("style")).toBeNull();
  });

  it("createDoodl throws none of these", () => {
    const { doodl, destroy } = mountDoodl({
      initialTool: "text-highlight",
      keyboard: true,
      touch: true,
      mergeHighlights: true,
      selectionOptions: { minSelectionLength: 2 },
      initialState: { shapes: [] } as never,
    });
    doodl.setTool("text-unhighlight");
    expect(doodl.getTool()).toBe("text-unhighlight");
    destroy();
  });
});

describe("the same part twice in one list", () => {
  it.each([
    ["keyboardInput", keyboardInput],
    ["touchInput", touchInput],
    ["textHighlighter", textHighlighter],
  ] as const)("%s throws", (name, part) => {
    const error = new Error(`createCoreDoodl was given ${name}() more than once. Give each part once.`);
    expect(() => mount({ parts: [part(), part()] })).toThrow(error);
    const one = part();
    expect(() => mount({ parts: [one, keyboardInput === part ? touchInput() : keyboardInput(), one] })).toThrow(error);
  });
});

describe("what is not a part, from a host in JavaScript", () => {
  const notAPart = (given: string): Error =>
    new Error(
      `createCoreDoodl was given ${given} in "parts", not a part. Make each part with keyboardInput(), touchInput() or textHighlighter().`
    );

  it.each([
    ["keyboardInput", keyboardInput],
    ["touchInput", touchInput],
    ["textHighlighter", textHighlighter],
  ] as const)("%s without the call says to call it", (name, maker) => {
    expect(() => mount(untyped({ parts: [maker] }))).toThrow(
      new Error(`createCoreDoodl was given ${name}, not a part. Write ${name}() with the brackets.`)
    );
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["an object", {}],
    ["an object", { touchInput: true }],
    ["an object", { touchInput: () => undefined, keyboardInput: () => undefined }],
    ["an object", { mouse: () => undefined }],
    ["a list", [touchInput()]],
    ["a function", () => undefined],
    ['"touch"', "touch"],
    ["7", 7],
    ["false", false],
  ])("%s is named, with what to write", (given, value) => {
    expect(() => mount(untyped({ parts: [touchInput(), value] }))).toThrow(notAPart(given));
  });

  it.each([null, {}, touchInput(), "touchInput()", 1])("parts that is not a list (%s) throws", (parts) => {
    expect(() => mount(untyped({ parts }))).toThrow(
      new Error(`createCoreDoodl's "parts" option is a list, such as parts: [touchInput()].`)
    );
  });

  it("an empty list, or none, is no mistake", () => {
    expect(() => mount({ parts: [] })).not.toThrow();
    expect(() => mount(untyped({ parts: undefined }))).not.toThrow();
  });
});

describe("types", () => {
  // Checked by the type checker (`pnpm typecheck`), never run
  const check = (canvas: HTMLCanvasElement, full: DoodlOptions): void => {
    // @ts-expect-error: keyboard is a part
    createCoreDoodl(canvas, { keyboard: true });
    // @ts-expect-error: keyboard is a part, and off is how it is without it
    createCoreDoodl(canvas, { keyboard: false });
    // @ts-expect-error: touch is a part
    createCoreDoodl(canvas, { touch: true });
    // @ts-expect-error: touch is a part, and off is how it is without it
    createCoreDoodl(canvas, { touch: false });
    // @ts-expect-error: an option of textHighlighter()
    createCoreDoodl(canvas, { mergeHighlights: false });
    // @ts-expect-error: an option of textHighlighter()
    createCoreDoodl(canvas, { selectionOptions: {} });
    // @ts-expect-error: importJSONInto opens a drawing
    createCoreDoodl(canvas, { initialState: { version: 2, shapes: [] } });

    // The same through a variable, where TypeScript does not look for unknown names
    const keyboard = { scale: 2, keyboard: true };
    // @ts-expect-error: keyboard is a part
    createCoreDoodl(canvas, keyboard);
    const touch = { scale: 2, touch: true };
    // @ts-expect-error: touch is a part
    createCoreDoodl(canvas, touch);
    const merge = { scale: 2, mergeHighlights: true };
    // @ts-expect-error: an option of textHighlighter()
    createCoreDoodl(canvas, merge);
    const selection = { scale: 2, selectionOptions: {} };
    // @ts-expect-error: an option of textHighlighter()
    createCoreDoodl(canvas, selection);
    const initial = { scale: 2, initialState: { shapes: [] } };
    // @ts-expect-error: importJSONInto opens a drawing
    createCoreDoodl(canvas, initial);
    // @ts-expect-error: the options of createDoodl, whole
    createCoreDoodl(canvas, full);

    const core = createCoreDoodl(canvas, { scale: 2, parts: [touchInput()] });
    // @ts-expect-error: a core doodl has no reader of saved drawings
    core.setState({ version: 2, shapes: [] });
    // @ts-expect-error: a core doodl has no reader of saved drawings
    core.importJSON("{}");
    // @ts-expect-error: a part is made by a call
    createCoreDoodl(canvas, { parts: [touchInput] });
    // @ts-expect-error: only this package makes parts
    createCoreDoodl(canvas, { parts: [{}] });

    // a complete doodl goes where a core one is expected
    const anyDoodl: CoreDoodl = createDoodl(canvas, full);
    void anyDoodl;
  };

  it("are checked by the type checker", () => expect(check).toBeTypeOf("function"));
});

describe("one list of parts for several doodls", () => {
  it("each works on its own drawing", () => {
    const parts = [keyboardInput(), touchInput(), textHighlighter()];
    const [one, two] = [mount({ parts }), mount({ parts })];
    one.doodl.addShape(highlight("a", 10));
    two.doodl.addShape(highlight("b", 40));
    expect([ids(one.doodl), ids(two.doodl)]).toEqual([["a"], ["b"]]);

    // the keys too: the first is gone, and the second still answers
    one.doodl.destroy();
    expect(key(two.canvas, "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect([ids(one.doodl), ids(two.doodl)]).toEqual([["a"], []]);
  });
});
