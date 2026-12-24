// @vitest-environment jsdom
/** The studio over its documents. `react-pdf` is a stand-in: a page is a box with a text layer. */
import type { DoodlDocument } from "@n-uf/doodl";
import { createRect, type RectShape } from "@n-uf/doodl/shapes";
import type { AnnotationShape } from "@n-uf/doodl-react";
import React, { act, createRef, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoodleGo, type DoodleGoProps, type DoodleGoRef } from "../doodle-go";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-pdf", () => ({
  pdfjs: { version: "0", GlobalWorkerOptions: {} },
  Document: ({ children, onLoadSuccess }: { children: React.ReactNode; onLoadSuccess: (pdf: { numPages: number }) => void }) => {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => onLoadSuccess({ numPages: 2 }), []);
    return <div>{children}</div>;
  },
  Page: ({ pageNumber, onRenderSuccess }: { pageNumber: number; onRenderSuccess: (page: object) => void }) => {
    useEffect(() => {
      onRenderSuccess({ width: 600, height: 800, originalWidth: 600, originalHeight: 800 });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
      <div className="react-pdf__Page" data-page-number={pageNumber}>
        <div className="react-pdf__Page__textContent" />
      </div>
    );
  },
}));

let host: HTMLDivElement;
let root: Root;
const go = createRef<DoodleGoRef>();
const render = async (props: DoodleGoProps = {}): Promise<void> => {
  await act(async () => root.render(<DoodleGo ref={go} {...props} />));
};
const doc = (): DoodlDocument<AnnotationShape> => go.current!.getDocument();
const shapesOn = (page: string) => doc().getPageSnapshot(page);
const button = (name: string): HTMLButtonElement => [...host.querySelectorAll("button")].find((one) => one.textContent!.trim() === name || one.title.startsWith(name))!;
const press = (name: string): void => act(() => button(name).click());
const key = (name: string, init: KeyboardEventInit = {}): void =>
  act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init })));
const drawOn = (canvas: Element, [x0, y0]: [number, number], [x1, y1]: [number, number]): void => {
  for (const [type, x, y] of [["pointerdown", x0, y0], ["pointermove", x1, y1], ["pointerup", x1, y1]] as const) {
    act(() => void canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y })));
  }
};
const canvases = () => host.querySelectorAll("canvas");
const rect = (id: string, x = 100): RectShape => createRect({ id, x, y: 100, width: 60, height: 20 });

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return new Proxy({ canvas: this } as Record<string, unknown>, { get: (target, name: string) => (name in target ? target[name] : name === "write" ? undefined : () => ({ width: 1 })) }) as never;
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("DoodleGo", () => {
  it("paints highlights with the marker by default, and as its host says otherwise", async () => {
    await render();
    const byDefault = doc().renderConfig.markupRenderer;
    expect(byDefault).toBeTypeOf("function");
    act(() => go.current!.setMode("pdf"));
    expect(doc().renderConfig.markupRenderer).toBe(byDefault);
    const markupRenderer = vi.fn();
    await render({ renderConfig: { markupRenderer } });
    expect(doc().renderConfig.markupRenderer).toBe(markupRenderer);
    await render({ renderConfig: {} });
    expect(doc().renderConfig).toEqual({});
  });

  it("changes the marker's look with its panel, which a host's own renderer has not", async () => {
    await render();
    press("MARK");
    const before = doc().renderConfig.markupRenderer;
    const wave = [...host.querySelectorAll("label")].find((label) => label.textContent!.startsWith("WAVE"))!.querySelector("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(wave, "4");
      wave.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(doc().renderConfig.markupRenderer).not.toBe(before);
    await render({ renderConfig: {} });
    expect(host.textContent).not.toContain("MARKER FX");
  });

  it("draws an arrow, tells the host, and undoes it", async () => {
    const onShapesChange = vi.fn();
    await render({ onShapesChange });
    press("ARROW");
    drawOn(canvases()[0]!, [100, 100], [200, 160]);
    expect(onShapesChange).toHaveBeenCalledTimes(1);
    expect(shapesOn("main")).toMatchObject([{ type: "line", endHead: "arrow" }]);
    expect(button("← UNDO").disabled).toBe(false);
    press("← UNDO");
    expect(shapesOn("main")).toHaveLength(0);
    key("z", { ctrlKey: true, shiftKey: true });
    expect(shapesOn("main")).toHaveLength(1);
  });

  it("has a tool for each kind of text markup, in the style the studio shows", async () => {
    await render();
    for (const [name, tool] of [["UNDERLINE", "text-underline"], ["STRIKE OUT", "text-strikeout"], ["SQUIGGLY", "text-squiggly"], ["MARK", "text-highlight"]] as const) {
      press(name);
      const { tool: active, style } = doc().getSnapshot();
      expect(active).toBe(tool);
      expect(style.fill === "none").toBe(tool !== "text-highlight");
      expect(doc().tools.find(({ id }) => id === tool)!.styleOverride).toBeUndefined();
    }
    act(() => go.current!.setStyle({ fill: "#ff00ff" }));
    press("RECT");
    press("MARK");
    expect(doc().getSnapshot().style.fill).toBe("#ff00ff");
  });

  it("arranges and turns the selection, each as a step of undo", async () => {
    await render();
    expect(button("Bring to front").disabled).toBe(true);
    act(() => {
      doc().transact("Add", (tx) => {
        tx.add("main", rect("a"));
        tx.add("main", rect("b", 300));
      });
      doc().select(["a"]);
    });
    press("Bring to front");
    expect(shapesOn("main").map(({ id }) => id)).toEqual(["b", "a"]);
    press("Turn right");
    expect(doc().getShape("a")).toMatchObject({ x: 100, y: 100, rotation: Math.PI / 2 });
    press("← UNDO");
    press("← UNDO");
    expect(shapesOn("main")).toEqual([rect("a"), rect("b", 300)]);
  });

  it("clears as one step, and keeps each mode's drawing", async () => {
    await render();
    act(() => void doc().transact("Add", (tx) => tx.add("main", rect("a"))));
    act(() => go.current!.setMode("pdf"));
    await act(async () => {});
    expect(host.textContent).toContain("000 OBJECTS");
    act(() => go.current!.setMode("text"));
    expect(host.textContent).toContain("001 OBJECTS");
    press("CLEAR");
    expect(shapesOn("main")).toHaveLength(0);
    press("← UNDO");
    expect(shapesOn("main")).toHaveLength(1);
  });

  it("goes round through JSON, and refuses what is no drawing", async () => {
    await render();
    act(() => void doc().transact("Add", (tx) => tx.add("main", rect("a"))));
    const json = go.current!.exportJSON();
    expect(host.querySelector("textarea")!.value).toBe(json);
    act(() => go.current!.clear());
    act(() => expect(go.current!.importJSON(json)).toBe(true));
    expect(shapesOn("main")).toEqual([rect("a")]);
    act(() => expect(go.current!.importJSON("{")).toBe(false));
    expect(shapesOn("main")).toHaveLength(1);
  });

  it("exports the marks of a page as SVG", async () => {
    await render();
    act(() => void doc().transact("Add", (tx) => tx.add("main", rect("a"))));
    const blob = await go.current!.exportPage("svg");
    expect(blob.type).toBe("image/svg+xml");
    const svg = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blob);
    });
    // (the canvas's least size, as jsdom has no layout)
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 400 320"/);
    expect(svg).toContain("M100 100L160 100");
  });
});

describe("DoodleGo in PDF mode", () => {
  const renderPdf = async (props: DoodleGoProps = {}): Promise<void> => {
    await render({ initialMode: "pdf", initialPdfSource: "/a.pdf", ...props });
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(canvases().length).toBeGreaterThan(0);
    });
  };

  it("has one document for all pages, with an undo for each", async () => {
    await renderPdf({ initialTool: "rect" });
    expect(canvases()).toHaveLength(2);
    drawOn(canvases()[0]!, [10, 10], [60, 60]);
    drawOn(canvases()[1]!, [10, 10], [60, 60]);
    expect([...go.current!.getAllAnnotations().keys()]).toEqual([1, 2]);
    act(() => doc().setActivePage("1"));
    press("← UNDO");
    expect([shapesOn("1").length, shapesOn("2").length]).toEqual([0, 1]);
  });

  it("shows one page at a time, and undoes on the page that is shown", async () => {
    await renderPdf({ initialTool: "rect" });
    press("Single page view");
    await act(async () => {});
    expect(canvases()).toHaveLength(1);
    drawOn(canvases()[0]!, [10, 10], [60, 60]);
    key("Escape");
    press("Next page");
    await act(async () => {});
    expect(go.current!.getCurrentPage()).toBe(2);
    expect(button("← UNDO").disabled).toBe(true);
    key("ArrowLeft");
    await act(async () => {});
    expect(go.current!.getCurrentPage()).toBe(1);
    press("← UNDO");
    expect(shapesOn("1")).toHaveLength(0);
  });
});
