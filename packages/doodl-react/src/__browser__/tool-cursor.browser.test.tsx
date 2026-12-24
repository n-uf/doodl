/**
 * The pointer each tool shows over `<Doodl>` and `PageAnnotationLayer` (real Chromium): what the browser computes for
 * the element that is on top, not what the config says. Every tool has doodl's own cursor (the core's `getToolCursor`)
 * in the colour in use: on the canvas, on the text layer for the marker and its eraser, on the overlay of the Text tool.
 */

import { createRectShape, getToolColor, getToolCursor,registerBuiltinShapes, TOOL_CONFIGS, type DrawTool } from "@n-uf/doodl";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const STYLE = { stroke: "#e5484d", fill: "#3e63dd" };
const TOOLS = Object.keys(TOOL_CONFIGS) as DrawTool[];

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
};

let host: HTMLDivElement;
let root: Root;
const doodlRef = React.createRef<DoodlRef>();

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:400px;height:300px";
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const show = async (element: React.ReactElement): Promise<void> => {
  flushSync(() => root.render(element));
  await nextFrames();
};
const mount = (props: React.ComponentProps<typeof Doodl> = {}): Promise<void> =>
  show(<Doodl ref={doodlRef} width={400} height={300} initialStyle={STYLE} {...props} />);

/** The cursor the pointer has at a point of the page. */
const cursorAt = (x: number, y: number): string => getComputedStyle(document.elementFromPoint(x, y)!).cursor;

/** A cursor as the browser reads it back. */
const asRead = (cursor: string): string => {
  const probe = document.createElement("i");
  probe.style.cursor = cursor;
  return probe.style.cursor;
};
const own = (tool: DrawTool, style: { stroke: string; fill: string } = STYLE): string =>
  asRead(getToolCursor(tool, getToolColor(tool, style)));

describe("the cursor of each tool on <Doodl>", () => {
  it.each(TOOLS)("%s: its own, over the drawing and over the words of the text layer", async (tool) => {
    await mount({ withTextLayer: true, textLayerContent: <p style={{ margin: 0, font: "40px serif" }}>Words to mark</p> });
    doodlRef.current!.setTool(tool);
    await nextFrames();
    expect(own(tool)).toMatch(/^url\("data:image\/svg\+xml,.*"\) \d+ \d+, (default|crosshair|text)$/);
    expect(cursorAt(60, 20)).toBe(own(tool)); // on a word
    expect(cursorAt(300, 250)).toBe(own(tool)); // on nothing
  });

  it("Select has its arrow from the start, and so has any tool chosen at creation", async () => {
    await mount();
    expect(cursorAt(200, 150)).toBe(own("select"));
    await show(<p />);
    await mount({ initialTool: "freehand" });
    expect(cursorAt(200, 150)).toBe(own("freehand"));
  });

  it("a new colour is on it at once, on the canvas and on the overlay of the Text tool", async () => {
    await mount({ initialTool: "rect" });
    doodlRef.current!.setStyle({ stroke: "#30a46c", fill: "#ffc53d" });
    expect(cursorAt(200, 150)).toBe(own("rect", { stroke: "#30a46c", fill: "#ffc53d" }));
    doodlRef.current!.setTool("text");
    await nextFrames();
    expect(cursorAt(200, 150)).toBe(asRead(getToolCursor("text", "#ffc53d")));
    doodlRef.current!.setTextStyle({ color: "#8e4ec6" });
    await nextFrames();
    expect(cursorAt(200, 150)).toBe(asRead(getToolCursor("text", "#8e4ec6")));
  });

  it("the `cursors` prop replaces them, on the canvas, the text layer and the Text tool's overlay", async () => {
    await mount({
      withTextLayer: true,
      cursors: { rect: "cell", text: "copy", "text-highlight": "help" },
    });
    for (const [tool, cursor] of [["rect", "cell"], ["text", "copy"], ["text-highlight", "help"], ["ellipse", own("ellipse")]] as const) {
      doodlRef.current!.setTool(tool);
      await nextFrames();
      expect(cursorAt(200, 150), tool).toBe(cursor);
    }
  });

  it("`cursors={false}`: the browser's own", async () => {
    await mount({ withTextLayer: true, cursors: false });
    expect(cursorAt(200, 150)).toBe("default");
    for (const [tool, cursor] of [["rect", "crosshair"], ["text", "text"], ["text-highlight", "text"]] as const) {
      doodlRef.current!.setTool(tool);
      await nextFrames();
      expect(cursorAt(200, 150), tool).toBe(cursor);
    }
  });

  it("a value the browser refuses leaves none of doodl's standing: not a handle's, not the last tool's", async () => {
    const refused = "url(x.png) crosshair crosshair";
    expect(asRead(refused)).toBe("");
    await mount({ withTextLayer: true, cursors: { rect: refused, "text-unhighlight": refused } });
    const { doodl, setTool } = doodlRef.current!;
    doodl!.setShapes([{ ...createRectShape(100, 100, 80, 60, STYLE), id: "a" }]);
    doodl!.select(["a"]);
    setTool("rect");
    const hover = (x: number, y: number): string => {
      const canvas = doodlRef.current!.canvas!;
      canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
      return getComputedStyle(canvas).cursor;
    };
    expect(hover(180, 160)).toBe("nwse-resize");
    expect(hover(300, 250)).toBe("auto");
    for (const tool of ["text-highlight", "text-unhighlight"] as const) {
      doodl!.setTool(tool);
      await nextFrames();
    }
    expect(doodlRef.current!.textLayer!.style.cursor).toBe("");
  });

  it("a colour with a quote in it: the browser still reads the cursor, and shows its image", async () => {
    await mount({ initialTool: "rect", initialStyle: { ...STYLE, stroke: `red'/><path d='M0 0h32v32H0z' fill='red` } });
    const cursor = cursorAt(200, 150);
    expect(cursor).toBe(asRead(getToolCursor("rect")));
    const image = new Image();
    image.src = /^url\("(.*)"\)/.exec(cursor)![1]!;
    await image.decode();
    expect(image.width).toBe(32);
  });

  it("switched to read-only shows no tool's cursor", async () => {
    await mount({ initialTool: "rect" });
    await mount({ initialTool: "rect", readOnly: true });
    expect(cursorAt(200, 150)).toBe("auto");
    await mount({ initialTool: "rect", readOnly: false });
    expect(cursorAt(200, 150)).toBe(own("select"));
  });

  it("a cursor of the page around the canvas stays under Select, until a tool is chosen", async () => {
    host.style.cursor = "grab";
    await mount();
    expect(cursorAt(200, 150)).toBe("grab");
    doodlRef.current!.setTool("rect");
    expect(cursorAt(200, 150)).toBe(own("rect"));
  });
});

describe("the cursor of each tool on PageAnnotationLayer", () => {
  const controllerRef: React.MutableRefObject<PageAnnotationController | null> = { current: null };
  const layer = (props: Partial<React.ComponentProps<typeof PageAnnotationLayer>>): Promise<void> =>
    show(<PageAnnotationLayer pageWidth={400} pageHeight={300} scale={1} style={STYLE} controllerRef={controllerRef} {...props} />);

  it("its own, in the colour of the style, whether a prop or the controller sets it", async () => {
    await layer({ tool: "rect" });
    expect(cursorAt(200, 150)).toBe(own("rect"));
    await layer({ tool: "text" });
    expect(cursorAt(200, 150)).toBe(own("text"));
    await layer({ tool: "text", style: { ...STYLE, fill: "#30a46c" } });
    expect(cursorAt(200, 150)).toBe(asRead(getToolCursor("text", "#30a46c")));
    controllerRef.current!.setTextStyle({ color: "#8e4ec6" });
    await nextFrames();
    expect(cursorAt(200, 150)).toBe(asRead(getToolCursor("text", "#8e4ec6")));
  });

  it("the `cursors` prop replaces them", async () => {
    await layer({ tool: "rect", cursors: { rect: "cell", text: "copy" } });
    expect(cursorAt(200, 150)).toBe("cell");
    await layer({ tool: "text", cursors: { rect: "cell", text: "copy" } });
    expect(cursorAt(200, 150)).toBe("copy");
  });
});
