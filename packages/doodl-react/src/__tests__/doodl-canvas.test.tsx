/** `<DoodlCanvas>`: its ref, its size and its keys. */
import { DEFAULT_STYLE, extendBehavior, type PageView } from "@n-uf/doodl";
import { createLine, createRect } from "@n-uf/doodl/shapes";
import React, { createRef } from "react";
import { act } from "react";
import { createPortal } from "react-dom";
import { describe, expect, it, vi } from "vitest";
import { createAnnotationDocument, type AnnotationShape } from "../annotation-document";
import { DoodlDocumentProvider, useDoodlDocument, usePageShapes } from "../document-context";
import { DoodlCanvas, type DoodlCanvasProps, type DoodlCanvasRef } from "../doodl-canvas";
import { canvasIn, click, drag, press, send, setUpPage } from "./harness";

const { host, render } = setUpPage();
const rect = (id: string): AnnotationShape => createRect({ id, x: 10, y: 10, width: 40, height: 40 });

describe("<DoodlCanvas>", () => {
  it("has its document and its canvas in the ref from the first effect on", () => {
    const ref = createRef<DoodlCanvasRef>();
    render(<DoodlCanvas ref={ref} width={300} height={200} initialShapes={[rect("a")]} initialTool="arrow" />);
    const { doc, canvas, view } = ref.current!;
    expect(canvas).toBe(canvasIn(host()));
    expect(view!.doc).toBe(doc);
    expect(doc.getSnapshot().tool).toBe("arrow");
    drag(canvas!, [100, 100], [200, 150]);
    expect(doc.getPageSnapshot("main")).toMatchObject([{ id: "a" }, { type: "line", endHead: "arrow", start: { x: 100, y: 100 }, end: { x: 200, y: 150 } }]);
  });

  it("tells of what changes", () => {
    const calls = { onShapesChange: vi.fn(), onSelectionChange: vi.fn(), onToolChange: vi.fn(), onStyleChange: vi.fn(), onTextStyleChange: vi.fn(), onHistoryChange: vi.fn() };
    const ref = createRef<DoodlCanvasRef>();
    render(<DoodlCanvas ref={ref} width={300} height={200} {...calls} />);
    act(() => {
      const { doc } = ref.current!;
      doc.setTool("rect");
      doc.setStyle({ fill: "#0f0" });
      doc.setTextStyle({ fontSize: 40 });
    });
    drag(canvasIn(host()), [10, 10], [60, 60]);
    expect(calls.onToolChange).toHaveBeenCalledWith("rect");
    expect(calls.onStyleChange).toHaveBeenCalledWith({ fill: "#0f0" });
    expect(calls.onTextStyleChange.mock.calls[0]![0]).toMatchObject({ fontSize: 40 });
    expect(calls.onShapesChange).toHaveBeenCalledTimes(1);
    expect(calls.onSelectionChange.mock.calls[0]![0]).toHaveLength(1);
    expect(calls.onHistoryChange).toHaveBeenCalledWith(expect.objectContaining({ canUndo: true }));
  });

  it("says who changed the selection, and what it is by page", () => {
    const ref = createRef<DoodlCanvasRef>();
    const told: unknown[] = [];
    render(
      <DoodlCanvas ref={ref} width={300} height={200} initialShapes={[rect("a")]} onSelectionChange={(ids, { origin, byPage }) => told.push([ids, origin, [...byPage]])} />
    );
    act(() => void ref.current!.doc.select(["a"]));
    press("Escape");
    click(canvasIn(host()), 30, 30);
    expect(told).toEqual([
      [["a"], "host", [["main", ["a"]]]],
      [[], "user", []],
      [["a"], "user", [["main", ["a"]]]],
    ]);
  });

  it("tells of a click on a shape that can be clicked", () => {
    const onShapeClick = vi.fn();
    const mark = { ...rect("a"), behavior: extendBehavior("interactive", { clickable: true }) };
    render(<DoodlCanvas width={300} height={200} initialShapes={[mark]} onShapeClick={onShapeClick} />);
    click(canvasIn(host()), 30, 30);
    expect(onShapeClick.mock.calls).toMatchObject([[{ id: "a", pageId: "main", point: { x: 30, y: 30 } }]]);
  });

  it("clears the selection by a click on the empty space it is told of", () => {
    const ref = createRef<DoodlCanvasRef>();
    render(<DoodlCanvas ref={ref} width={300} height={200} initialShapes={[rect("a")]} keyboard={{ gapArea: "[data-doodl-layer]" }} />);
    act(() => void ref.current!.doc.select(["a"]));
    const layer = host().querySelector("[data-doodl-layer]")!;
    for (const type of ["pointerdown", "pointerup"]) send(layer, type, 5, 5);
    expect(ref.current!.doc.getSelection().ids).toEqual([]);
  });

  it("shows a document of the host's", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    render(<DoodlCanvas doc={doc} width={300} height={200} />);
    drag(canvasIn(host()), [10, 10], [60, 60]);
    expect(doc.getPageSnapshot("main")).toHaveLength(1);
  });

  it("shows the document of the provider above it, unless it is given one", () => {
    const provided = createAnnotationDocument({ tool: "rect" });
    const given = createAnnotationDocument();
    const [a, b] = [createRef<DoodlCanvasRef>(), createRef<DoodlCanvasRef>()];
    const Count = () => <p>{usePageShapes(useDoodlDocument(), "main").length}</p>;
    render(
      <DoodlDocumentProvider doc={provided}>
        <DoodlCanvas ref={a} width={300} height={200} initialTool="arrow" initialShapes={[rect("not taken")]} />
        <DoodlCanvas ref={b} doc={given} width={300} height={200} />
        <Count />
      </DoodlDocumentProvider>
    );
    expect(a.current!.doc).toBe(provided);
    expect(a.current!.view!.doc).toBe(provided);
    expect(b.current!.doc).toBe(given);
    expect(provided.getSnapshot().tool).toBe("rect");
    drag(canvasIn(host()), [10, 10], [60, 60]);
    expect(provided.getPageSnapshot("main")).toMatchObject([{ type: "rect", x: 10, y: 10 }]);
    expect(host().querySelector("p")!.textContent).toBe("1");
  });

  it("draws with the highlighter in the colours toolColors says, else by whether it begins with a style", () => {
    const style = { stroke: "#123456" };
    const drawn = (props: DoodlCanvasProps): string | undefined => {
      const ref = createRef<DoodlCanvasRef>();
      render(<DoodlCanvas key={JSON.stringify(props)} ref={ref} width={300} height={200} initialTool="highlighter" {...props} />);
      drag(canvasIn(host()), [10, 10], [90, 60]);
      return ref.current!.doc.getPageSnapshot("main")[0]!.style.stroke;
    };
    expect(drawn({ initialStyle: style })).toBe("#123456");
    const own = drawn({ initialStyle: style, toolColors: "tool" });
    expect(own).not.toBe("#123456");
    expect(drawn({})).toBe(own);
    expect(drawn({ toolColors: "document" })).toBe(DEFAULT_STYLE.stroke);
  });

  it("gives a finger its text layer only with textTouch", () => {
    const touchAction = (): string => host().querySelector<HTMLElement>(".words")!.style.getPropertyValue("touch-action");
    const Words = (props: DoodlCanvasProps) => <DoodlCanvas width={300} height={200} initialTool="text-highlight" withTextLayer textLayerClassName="words" textLayerContent="Some words" {...props} />;
    render(<Words />);
    expect(touchAction()).toBe("");
    render(<Words textTouch />);
    expect(touchAction()).toBe("pinch-zoom");
  });

  it("fills its parent, and follows it", () => {
    let size = { width: 320, height: 240 };
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => size.width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => size.height);
    const observed: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(call: () => void) {
          observed.push(call);
        }
        observe() {}
        disconnect() {}
      }
    );
    const viewRef = createRef<PageView<AnnotationShape>>();
    render(<DoodlCanvas viewRef={viewRef} />);
    expect(canvasIn(host()).style.width).toBe("320px");
    const { current: view } = viewRef;
    size = { width: 500, height: 100 };
    act(() => observed.forEach((call) => call()));
    expect([canvasIn(host()).style.width, canvasIn(host()).style.height]).toEqual(["500px", "100px"]);
    // (hidden: it stays as it was)
    size = { width: 0, height: 0 };
    act(() => observed.forEach((call) => call()));
    expect(canvasIn(host()).style.width).toBe("500px");
    expect(viewRef.current).toBe(view);
    vi.unstubAllGlobals();
  });
});

describe("saving", () => {
  it("exports, and imports its own files and those of 26.x", () => {
    const ref = createRef<DoodlCanvasRef>();
    const onShapesChange = vi.fn();
    const line = createLine({ id: "l", start: { x: 0, y: 0 }, end: { x: 9, y: 9 } });
    render(<DoodlCanvas ref={ref} width={300} height={200} initialShapes={[line]} onShapesChange={onShapesChange} />);
    const { exportJSON, importJSON, doc } = ref.current!;
    const saved = exportJSON();
    const old = { format: "doodl.state", version: 1, shapes: [{ ...rect("r"), rotation: 90 }, { type: "nonsense" }] };
    act(() => expect(importJSON(JSON.stringify(old))).toEqual({ version: 1, dropped: 1 }));
    expect(doc.getPageSnapshot("main")).toMatchObject([{ id: "r", rotation: Math.PI / 2 }]);
    expect(onShapesChange).toHaveBeenCalledTimes(1);
    expect(doc.canUndo()).toBe(false);
    act(() => expect(importJSON(saved)).toEqual({ version: 2, dropped: 0 }));
    expect(doc.getPageSnapshot("main")).toEqual([line]);
  });

  it("changes nothing for a file it does not take", () => {
    const ref = createRef<DoodlCanvasRef>();
    render(<DoodlCanvas ref={ref} width={300} height={200} initialShapes={[rect("a")]} />);
    const { importJSON, doc } = ref.current!;
    const before = doc.getSnapshot();
    for (const json of ["{", "[]x", JSON.stringify({ version: 99, pages: [] })]) expect(() => importJSON(json)).toThrow();
    expect(doc.getSnapshot()).toBe(before);
  });
});

describe("keys", () => {
  const Two = ({ a, b }: Record<"a" | "b", React.Ref<DoodlCanvasRef>>) => (
    <>
      <DoodlCanvas ref={a} width={300} height={200} initialTool="rect" />
      <DoodlCanvas ref={b} width={300} height={200} initialTool="rect" />
      <input />
    </>
  );

  it("go to the drawing that was pressed last, and not to a field", () => {
    const [a, b] = [createRef<DoodlCanvasRef>(), createRef<DoodlCanvasRef>()];
    render(<Two a={a} b={b} />);
    const countOf = (ref: React.RefObject<DoodlCanvasRef | null>): number => ref.current!.doc.getPageSnapshot("main").length;
    drag(canvasIn(host(), 0), [10, 10], [60, 60]);
    drag(canvasIn(host(), 1), [10, 10], [60, 60]);
    expect(press("Delete", {}, host().querySelector("input")!).defaultPrevented).toBe(false);
    expect([countOf(a), countOf(b)]).toEqual([1, 1]);
    expect(press("Delete").defaultPrevented).toBe(true);
    expect([countOf(a), countOf(b)]).toEqual([1, 0]);
    press("z", { ctrlKey: true });
    expect([countOf(a), countOf(b)]).toEqual([1, 1]);
  });

  describe("with the focus elsewhere", () => {
    const Page = ({ a, b }: Record<"a" | "b", React.Ref<DoodlCanvasRef>>) => (
      <main tabIndex={-1}>
        <button>Tool</button>
        <DoodlCanvas ref={a} width={300} height={200} initialTool="polygon" />
        <DoodlCanvas ref={b} width={300} height={200} initialTool="polygon" />
        <input />
      </main>
    );
    const refs = { a: createRef<DoodlCanvasRef>(), b: createRef<DoodlCanvasRef>() };
    const docOf = (name: "a" | "b") => refs[name].current!.doc;
    const at = (selector: string): Element => host().querySelector(selector)!;

    // (A browser gives it to the nearest element around the canvas that can have it: `<main tabindex="-1">`, for a skip link.)
    it.each(["main", "button"])("Escape takes a half-drawn polygon away on <%s>, and further clicks begin a new one", (selector) => {
      render(<Page {...refs} />);
      const canvas = canvasIn(host());
      for (const [x, y] of [[40, 40], [160, 40]] as const) click(canvas, x, y);
      expect(docOf("a").hasGesture).toBe(true);
      expect(press("Escape", {}, at("input")).defaultPrevented).toBe(false);
      expect(docOf("a").hasGesture).toBe(true);
      expect(press("Escape", {}, at(selector)).defaultPrevented).toBe(true);
      expect([docOf("a").hasGesture, docOf("a").getEphemeralSnapshot("main")]).toEqual([false, []]);
      // A third corner and a click on the first would finish it, if it were still there.
      click(canvas, 100, 90);
      click(canvas, 40, 40);
      expect(docOf("a").getPageSnapshot("main")).toEqual([]);
    });

    it("an element around the drawings is as good as none: the one pressed last hears its keys, and a button's stay its own", () => {
      render(<Page {...refs} />);
      for (const name of ["a", "b"] as const) act(() => docOf(name).setTool("rect"));
      drag(canvasIn(host(), 0), [10, 10], [60, 60]);
      drag(canvasIn(host(), 1), [10, 10], [60, 60]);
      const counts = (): number[] => [docOf("a"), docOf("b")].map((doc) => doc.getPageSnapshot("main").length);
      expect(press("Delete", {}, at("button")).defaultPrevented).toBe(false);
      expect(press("Escape", {}, at("button")).defaultPrevented).toBe(false);
      expect(counts()).toEqual([1, 1]);
      expect(press("Delete", {}, at("main")).defaultPrevented).toBe(true);
      expect(counts()).toEqual([1, 0]);
    });
  });

  it("of the page are heard by a drawing in a shadow root too", () => {
    const ref = createRef<DoodlCanvasRef>();
    const inside = document.createElement("div");
    host().append(inside);
    const shadow = inside.attachShadow({ mode: "open" });
    render(createPortal(<DoodlCanvas ref={ref} width={300} height={200} initialTool="rect" />, shadow));
    drag(canvasIn(shadow), [10, 10], [60, 60]);
    expect(press("Delete").defaultPrevented).toBe(true);
    expect(ref.current!.doc.getPageSnapshot("main")).toEqual([]);
    inside.remove();
  });

  it("leave Ctrl+A to the page, and are off with keyboard={false}", () => {
    const ref = createRef<DoodlCanvasRef>();
    render(<DoodlCanvas ref={ref} width={300} height={200} initialShapes={[rect("a")]} />);
    expect(press("a", { ctrlKey: true }).defaultPrevented).toBe(false);
    act(() => ref.current!.doc.select(["a"]));
    render(<DoodlCanvas ref={ref} width={300} height={200} keyboard={false} />);
    expect(press("Delete").defaultPrevented).toBe(false);
    expect(ref.current!.doc.getPageSnapshot("main")).toHaveLength(1);
  });
});
