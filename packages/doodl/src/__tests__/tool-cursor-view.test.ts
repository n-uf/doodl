// @vitest-environment jsdom
/**
 * The tool's cursor on the canvas and on the text layer: it follows the colour in use, a host's own
 * choice wins, and what was there comes back. (The cursors that say what a press would do are in
 * `selection-cursor-and-handles.test.ts`.)
 */

import { afterEach, describe, expect, it } from "vitest";
import { createDoodl, type DoodlOptions } from "../doodl";
import { createSelectionDriver } from "../drivers";
import { getToolCursor, TOOL_CONFIGS, type DrawTool } from "../tools";
import { createCanvas, down, hover, move, rect, up, useViewRig } from "./page-view-harness";

useViewRig();

const live: { destroy(): void }[] = [];
afterEach(() => {
  for (const each of live.splice(0)) each.destroy();
});

function make(options: DoodlOptions = {}, before?: (canvas: HTMLCanvasElement) => void) {
  const canvas = createCanvas(200, 100);
  before?.(canvas);
  const doodl = createDoodl(canvas, options);
  live.push(doodl);
  return { canvas, doodl };
}

describe("the colour in use", () => {
  it("a new stroke colour is on the cursor at once, with the pointer at rest", () => {
    const { canvas, doodl } = make({ initialTool: "rect", initialStyle: { stroke: "red", fill: "none" } });
    expect(canvas.style.cursor).toBe(getToolCursor("rect", "red"));
    doodl.setStyle({ stroke: "green" });
    expect(canvas.style.cursor).toBe(getToolCursor("rect", "green"));
    doodl.setTool("freehand");
    expect(canvas.style.cursor).toBe(getToolCursor("freehand", "green"));
  });

  it("Text follows the text's colour, and the fill without one", () => {
    const { canvas, doodl } = make({ initialTool: "text", initialStyle: { stroke: "red", fill: "gold" } });
    expect(canvas.style.cursor).toBe(getToolCursor("text", "gold"));
    doodl.setTextStyle({ color: "navy" });
    expect(canvas.style.cursor).toBe(getToolCursor("text", "navy"));
    doodl.setTextStyle({ color: undefined });
    expect(canvas.style.cursor).toBe(getToolCursor("text", "gold"));
  });

  it("the markers and Select do not change with it", () => {
    for (const tool of ["select", "highlight", "text-highlight", "text-unhighlight"] as const) {
      const { canvas, doodl } = make({ initialTool: tool });
      const before = canvas.style.cursor;
      expect(before).toBe(getToolCursor(tool));
      doodl.setStyle({ stroke: "green", fill: "green" });
      expect(canvas.style.cursor, tool).toBe(before);
    }
  });

  it("what a press would do stays on the canvas while the colour changes, and the new colour is there after", () => {
    const { canvas, doodl } = make({ initialTool: "rect" });
    doodl.setShapes([rect("a", 40, 30, 60, 40)]);
    doodl.select(["a"]);
    hover(canvas, 70, 50);
    down(canvas, 70, 50);
    doodl.setStyle({ stroke: "green" });
    expect(canvas.style.cursor).toBe("grabbing");
    move(75, 50);
    up(75, 50);
    expect(canvas.style.cursor).toBe("move");
    hover(canvas, 10, 10);
    expect(canvas.style.cursor).toBe(getToolCursor("rect", "green"));
  });

  it("a cursor the host set on the canvas stays when the colour changes", () => {
    const { canvas, doodl } = make({ initialTool: "rect" });
    canvas.style.cursor = "wait";
    doodl.setStyle({ stroke: "green" });
    expect(canvas.style.cursor).toBe("wait");
    canvas.style.cursor = "";
    hover(canvas, 10, 10);
    expect(canvas.style.cursor).toBe(getToolCursor("rect", "green"));
  });
});

describe("a colour that is none, from a prop or a saved file", () => {
  /** What a browser makes of the image in a cursor: the markup, parsed. */
  const parse = (cursor: string): Document => {
    const url = /^url\("data:image\/svg\+xml,([^"]*)"\) \d+ \d+, \w+$/.exec(cursor);
    expect(url, cursor).not.toBeNull();
    return new DOMParser().parseFromString(decodeURIComponent(url![1]!), "image/svg+xml");
  };
  const outline = (doc: Document): string[] =>
    [...doc.querySelectorAll("*")].map((el) => `${el.localName} ${el.getAttributeNames().join(" ")}`);

  it("adds nothing to the image, which stays the tool's own in the default ink", () => {
    const own = getToolCursor("rect", undefined);
    for (const hostile of [
      `red'/><image href='https://example.com/x.png' width='32' height='32`,
      `red' onload='alert(1)`,
      `red'><script>alert(1)</script><path d='`,
      `red"), url(https://example.com/x.png`,
      `red</path><text>x</text>`,
      `&lt;b&gt;`,
      `$&$'$\``,
      "\ud800",
      "red;stroke:blue",
      "url(https://example.com/x.svg#a)",
    ]) {
      const cursor = getToolCursor("rect", hostile);
      const doc = parse(cursor);
      expect(doc.querySelector("parsererror"), hostile).toBeNull();
      expect(outline(doc), hostile).toEqual(outline(parse(own)));
      expect(cursor, hostile).toBe(own);
    }
  });

  it("does not stop the canvas from following the style", () => {
    const { canvas, doodl } = make({ initialTool: "rect" });
    doodl.setStyle({ stroke: `red' onload='alert(1)` });
    expect(canvas.style.cursor).toBe(getToolCursor("rect"));
    doodl.setStyle({ stroke: "green" });
    expect(canvas.style.cursor).toBe(getToolCursor("rect", "green"));
  });
});

describe("a value the browser refuses", () => {
  /** jsdom takes any value; a browser ignores the one it cannot read, and keeps the last. */
  const picky = (element: HTMLElement): void => {
    let css = element.style.cursor;
    Object.defineProperty(element.style, "cursor", {
      get: () => css,
      set: (value: string) => {
        if (value !== "no such cursor") css = value;
      },
    });
  };

  it("leaves no cursor of the view's standing on the canvas", () => {
    const { canvas, doodl } = make({ cursors: { rect: "no such cursor" } }, picky);
    doodl.setTool("ellipse");
    doodl.setTool("rect");
    expect(canvas.style.cursor).toBe("");
    doodl.setShapes([rect("a", 40, 30, 60, 40)]);
    doodl.select(["a"]);
    hover(canvas, 100, 70);
    expect(canvas.style.cursor).toBe("nwse-resize");
    hover(canvas, 10, 10);
    expect(canvas.style.cursor).toBe("");
  });

  it("nor on the text layer", () => {
    const textLayer = document.createElement("div");
    document.body.append(textLayer);
    picky(textLayer);
    const { doodl } = make({ textLayer, cursors: { "text-unhighlight": "no such cursor" } });
    doodl.setTool("text-highlight");
    doodl.setTool("text-unhighlight");
    expect(textLayer.style.cursor).toBe("");
  });
});

describe("a host's own cursors (the `cursors` option)", () => {
  it("replace doodl's for the tools they name", () => {
    const { canvas, doodl } = make({ initialTool: "rect", cursors: { rect: "cell", select: "default" } });
    expect(canvas.style.cursor).toBe("cell");
    doodl.setStyle({ stroke: "green" });
    expect(canvas.style.cursor).toBe("cell");
    doodl.setTool("select");
    expect(canvas.style.cursor).toBe("default");
    doodl.setTool("ellipse");
    expect(canvas.style.cursor).toBe(getToolCursor("ellipse", "green"));
  });

  it("`false`: the browser's own, no picture at all", () => {
    const { canvas, doodl } = make({ cursors: false });
    expect(canvas.style.cursor).toBe("default");
    for (const tool of Object.keys(TOOL_CONFIGS) as DrawTool[]) {
      doodl.setTool(tool);
      expect(canvas.style.cursor, tool).toMatch(/^(default|crosshair|text)$/);
    }
  });
});

describe("Select from the start", () => {
  it("has doodl's arrow, and gives it back with destroy", () => {
    const { canvas, doodl } = make();
    expect(canvas.style.cursor).toBe(getToolCursor("select"));
    doodl.destroy();
    expect(canvas.style.cursor).toBe("");
  });

  it("leaves the cursor a host gave the canvas", () => {
    const { canvas } = make({}, (el) => (el.style.cursor = "help"));
    expect(canvas.style.cursor).toBe("help");
  });

  it("not on a read-only drawing, until it can be edited", () => {
    const { canvas, doodl } = make({ readOnly: true });
    expect(canvas.style.cursor).toBe("");
    doodl.setReadOnly(false);
    expect(canvas.style.cursor).toBe(getToolCursor("select"));
  });

  it("a drawing that is switched to read-only shows no tool's cursor either, but the host's", () => {
    for (const own of ["", "help"]) {
      const { canvas, doodl } = make({ initialTool: "rect" }, (el) => (el.style.cursor = own));
      expect(canvas.style.cursor).toBe(getToolCursor("rect", doodl.getStyle().stroke));
      doodl.setReadOnly(true);
      expect(canvas.style.cursor).toBe(own);
      doodl.setStyle({ stroke: "green" });
      hover(canvas, 10, 10);
      expect(canvas.style.cursor).toBe(own);
      doodl.setReadOnly(false); // with Select, which read-only chose
      expect(canvas.style.cursor).toBe(own || getToolCursor("select"));
    }
  });

  it("a cursor the host sets while it is read-only stays", () => {
    const { canvas, doodl } = make();
    doodl.setReadOnly(true);
    canvas.style.cursor = "wait";
    doodl.setReadOnly(false);
    expect(canvas.style.cursor).toBe("wait");
  });
});

describe("the text layer", () => {
  const layered = (options: DoodlOptions = {}, own = "") => {
    const textLayer = document.createElement("div");
    textLayer.style.cursor = own;
    document.body.append(textLayer);
    return { textLayer, ...make({ textLayer, ...options }) };
  };

  it("has the marker's cursor and the eraser's while their tool is on, and its own back after", () => {
    for (const own of ["", "help"]) {
      const { textLayer, doodl } = layered({}, own);
      expect(textLayer.style.cursor).toBe(own);
      doodl.setTool("text-highlight");
      expect(textLayer.style.cursor).toBe(getToolCursor("text-highlight"));
      doodl.setTool("text-unhighlight");
      expect(textLayer.style.cursor).toBe(getToolCursor("text-unhighlight"));
      doodl.setTool("rect");
      expect(textLayer.style.cursor).toBe(own);
      doodl.setTool("text-highlight");
      doodl.destroy();
      expect(textLayer.style.cursor).toBe(own);
    }
  });

  it("has the host's choice", () => {
    const { textLayer } = layered({ initialTool: "text-highlight", cursors: { "text-highlight": "copy" } });
    expect(textLayer.style.cursor).toBe("copy");
  });

  it("one the host set meanwhile stays", () => {
    const { textLayer, doodl } = layered({ initialTool: "text-highlight" });
    textLayer.style.cursor = "wait";
    doodl.setTool("select");
    expect(textLayer.style.cursor).toBe("wait");
  });

  it("a selection driver of its own shows the browser's text cursor until it is given another", () => {
    const { textLayer, canvas } = layered({}, "help");
    const driver = createSelectionDriver(canvas, textLayer, { onSelectionEnd: () => undefined });
    live.push(driver);
    driver.enable();
    expect(textLayer.style.cursor).toBe("text");
    driver.setCursor("copy");
    expect(textLayer.style.cursor).toBe("copy");
    driver.disable();
    expect(textLayer.style.cursor).toBe("help");
    driver.setCursor("text"); // not enabled: nothing to show yet
    expect(textLayer.style.cursor).toBe("help");
  });
});
