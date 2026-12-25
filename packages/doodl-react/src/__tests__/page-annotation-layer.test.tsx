/** The layer: whose document it shows, what it tells the host, and what stays while pages come and go. */
import { createDocument, extendBehavior, type DoodlDocument, type PageView } from "@n-uf/doodl";
import { createHistory } from "@n-uf/doodl/history";
import { createRect, createText, createTextMarkup, organicMarker, type TextShape } from "@n-uf/doodl/shapes";
import React, { createRef, StrictMode, useState } from "react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { annotationSchema, createAnnotationDocument, createAnnotationTools, type AnnotationShape } from "../annotation-document";
import { annotationCanvasPool } from "../canvas-pool";
import { DoodlDocumentProvider } from "../document-context";
import { PageAnnotationLayer, type PageAnnotationLayerProps } from "../page-annotation-layer";
import { canvasIn, click, drag, editorIn, press, send, setUpPage, type } from "./harness";

const { host, render, unmount } = setUpPage();
const rect = (id: string, x = 10, y = 10): AnnotationShape => createRect({ id, x, y, width: 40, height: 40 });

type Doc = DoodlDocument<AnnotationShape>;
const Layer = (props: Partial<PageAnnotationLayerProps>) => <PageAnnotationLayer pageWidth={600} pageHeight={800} scale={1} {...props} />;
const canvas = (i = 0) => canvasIn(host(), i);

describe("a layer with a document of its own", () => {
  it("draws, in page units at any scale, and tells the host", () => {
    const onShapesChange = vi.fn();
    render(<Layer scale={2} tool="rect" onShapesChange={onShapesChange} />);
    drag(canvas(), [100, 100], [200, 300]);
    expect(onShapesChange).toHaveBeenCalledTimes(1);
    expect(onShapesChange.mock.calls[0]![0]).toMatchObject([{ type: "rect", x: 50, y: 50, width: 50, height: 100 }]);
  });

  it("shows a host's shapes, and does not report them back", () => {
    const onShapesChange = vi.fn();
    const docRef = createRef<Doc>();
    render(<Layer docRef={docRef} shapes={[rect("a")]} onShapesChange={onShapesChange} />);
    render(<Layer docRef={docRef} shapes={[rect("b"), rect("c")]} onShapesChange={onShapesChange} />);
    expect(docRef.current!.getPageSnapshot("main").map(({ id }) => id)).toEqual(["b", "c"]);
    expect(docRef.current!.canUndo()).toBe(false);
    expect(onShapesChange).not.toHaveBeenCalled();
  });

  it("keeps a host's shapes out of the undo of a document made with plain createHistory()", () => {
    const doc = createDocument({ schema: annotationSchema, tools: createAnnotationTools(), tool: "rect", history: createHistory() });
    const onShapesChange = vi.fn();
    render(<Layer doc={doc} shapes={[rect("a")]} onShapesChange={onShapesChange} />);
    render(<Layer doc={doc} shapes={[rect("a", 200)]} onShapesChange={onShapesChange} />);
    expect(doc.canUndo()).toBe(false);
    expect(onShapesChange).not.toHaveBeenCalled();
    drag(canvas(), [300, 300], [400, 400]);
    expect(onShapesChange).toHaveBeenCalledTimes(1);
    act(() => void doc.undo());
    expect(doc.getPageSnapshot("main")).toMatchObject([{ id: "a", x: 200 }]);
    expect(doc.canUndo()).toBe(false);
  });

  it("goes round with a host that keeps the shapes: undo and redo work through it", () => {
    const docRef = createRef<Doc>();
    const seen: number[] = [];
    const Host = () => {
      const [shapes, setShapes] = useState<readonly AnnotationShape[]>([rect("old", 300, 300)]);
      seen.push(shapes.length);
      return <Layer docRef={docRef} tool="ellipse" shapes={shapes} onShapesChange={(next) => setShapes(next.map((shape) => ({ ...shape })))} />;
    };
    render(<Host />);
    drag(canvas(), [10, 10], [60, 60]);
    expect(seen.at(-1)).toBe(2);
    press("z", { ctrlKey: true });
    expect(seen.at(-1)).toBe(1);
    expect(docRef.current!.canUndo()).toBe(false);
    press("z", { ctrlKey: true, shiftKey: true });
    expect(seen.at(-1)).toBe(2);
  });

  it("keeps the document, the selection, the undo and the view over a zoom", () => {
    const docRef = createRef<Doc>();
    const viewRef = createRef<PageView<AnnotationShape>>();
    render(<Layer docRef={docRef} viewRef={viewRef} tool="rect" />);
    drag(canvas(), [10, 10], [60, 60]);
    const { current: doc } = docRef;
    const { current: view } = viewRef;
    render(<Layer docRef={docRef} viewRef={viewRef} tool="rect" scale={2.5} />);
    expect(docRef.current).toBe(doc);
    expect(viewRef.current).toBe(view);
    expect(view!.transform.scale).toBe(2.5);
    expect(canvas().style.width).toBe("1500px");
    expect(doc!.getSelection().ids).toHaveLength(1);
    expect(doc!.canUndo()).toBe(true);
  });

  it("takes a change of an option without a new view, and an equal one written in the JSX not at all", () => {
    const viewRef = createRef<PageView<AnnotationShape>>();
    render(<Layer viewRef={viewRef} selectionAdjustingTools={["rect"]} cursors={{ rect: "cell" }} tool="rect" />);
    const view = viewRef.current!;
    const setOptions = vi.spyOn(view, "setOptions");
    render(<Layer viewRef={viewRef} selectionAdjustingTools={["rect"]} cursors={{ rect: "cell" }} tool="rect" />);
    expect(setOptions).not.toHaveBeenCalled();
    render(<Layer viewRef={viewRef} readOnly tool="rect" />);
    expect(viewRef.current).toBe(view);
    expect(view.readOnly).toBe(true);
  });

  it("draws no more on a read-only layer", () => {
    const onShapesChange = vi.fn();
    render(<Layer readOnly tool="rect" onShapesChange={onShapesChange} />);
    drag(canvas(), [10, 10], [60, 60]);
    expect(onShapesChange).not.toHaveBeenCalled();
  });

  it("caps the pixel ratio of the canvas together with a new size", () => {
    vi.stubGlobal("devicePixelRatio", 2);
    const sizes: number[] = [];
    render(<Layer usePool={false} />);
    const element = canvas();
    const set = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "width")!;
    Object.defineProperty(element, "width", { configurable: true, get: () => set.get!.call(element), set: (value: number) => (sizes.push(value), set.set!.call(element, value)) });
    render(<Layer usePool={false} scale={10} maxDevicePixelRatio={0.5} />);
    expect(sizes).toEqual([3000]);
    vi.unstubAllGlobals();
  });

  it("caps a pooled canvas from the start: it never has the full pixel ratio, not for a moment", () => {
    vi.stubGlobal("devicePixelRatio", 3);
    const heights: number[] = [];
    const { set } = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "height")!;
    vi.spyOn(HTMLCanvasElement.prototype, "height", "set").mockImplementation(function (this: HTMLCanvasElement, value) {
      heights.push(value);
      set!.call(this, value);
    });
    render(<Layer pageHeight={8000} maxDevicePixelRatio={1.5} />);
    expect(canvas().height).toBe(12000);
    expect(new Set(heights)).toEqual(new Set([12000]));
    vi.unstubAllGlobals();
  });

  it("lays a style over the default one, and a text style field by field", () => {
    const docRef = createRef<Doc>();
    render(<Layer docRef={docRef} style={{ stroke: "#f00" }} textStyle={{ fontSize: 30 }} />);
    expect(docRef.current!.getSnapshot().style).toMatchObject({ stroke: "#f00", strokeWidth: 2 });
    act(() => docRef.current!.setTextStyle({ fontFamily: "serif" }));
    render(<Layer docRef={docRef} style={{ stroke: "#f00" }} textStyle={{ fontSize: 31 }} />);
    expect(docRef.current!.getSnapshot().textStyle).toMatchObject({ fontSize: 31, fontFamily: "serif" });
  });

  it("works in StrictMode", () => {
    const onShapesChange = vi.fn();
    render(
      <StrictMode>
        <Layer tool="line" onShapesChange={onShapesChange} />
      </StrictMode>
    );
    expect(host().querySelectorAll("canvas")).toHaveLength(1);
    drag(canvas(), [10, 10], [60, 60]);
    expect(onShapesChange).toHaveBeenCalledTimes(1);
    press("z", { metaKey: true });
    expect(onShapesChange).toHaveBeenCalledTimes(2);
  });

  it("paints highlights crisp unless it is given a renderer", () => {
    const docRef = createRef<Doc>();
    render(<Layer docRef={docRef} />);
    expect(docRef.current!.renderConfig).toEqual({});
    const markupRenderer = organicMarker();
    render(<Layer docRef={docRef} renderConfig={{ markupRenderer }} />);
    expect(docRef.current!.renderConfig.markupRenderer).toBe(markupRenderer);
  });
});

describe("layers of one document", () => {
  const Pages = ({ doc, pages }: { doc: Doc; pages: readonly string[] }) => (
    <DoodlDocumentProvider doc={doc}>
      {pages.map((pageId) => (
        <Layer key={pageId} pageId={pageId} />
      ))}
    </DoodlDocumentProvider>
  );

  it("adds its pages, and draws on the page that is pressed", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    render(<Pages doc={doc} pages={["1", "2"]} />);
    expect(doc.getPageSize("2")).toEqual({ width: 600, height: 800 });
    drag(canvas(1), [10, 10], [60, 60]);
    expect([doc.getPageSnapshot("1").length, doc.getPageSnapshot("2").length]).toEqual([0, 1]);
    expect(doc.getSnapshot().activePageId).toBe("2");
  });

  it("keeps the shapes, the selection and the undo of a page that goes and comes back", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    render(<Pages doc={doc} pages={["1", "2"]} />);
    drag(canvas(0), [10, 10], [60, 60]);
    render(<Pages doc={doc} pages={["2"]} />);
    expect(doc.getPageSnapshot("1")).toHaveLength(1);
    render(<Pages doc={doc} pages={["1", "2"]} />);
    expect(doc.getSelection().byPage.get("1")).toHaveLength(1);
    act(() => void doc.undo());
    expect(doc.getPageSnapshot("1")).toHaveLength(0);
  });

  it("gives its canvas back to the pool", () => {
    const inUse = annotationCanvasPool.getStats().inUse;
    const doc = createAnnotationDocument();
    render(<Pages doc={doc} pages={["1", "2"]} />);
    expect(annotationCanvasPool.getStats().inUse).toBe(inUse + 2);
    render(<Pages doc={doc} pages={["1"]} />);
    expect(annotationCanvasPool.getStats().inUse).toBe(inUse + 1);
    unmount();
    expect(annotationCanvasPool.getStats().inUse).toBe(inUse);
  });

  it("each tells of the clicks on its own page, also when nothing can be changed there", () => {
    const badge = (id: string): AnnotationShape => ({ ...rect(id), behavior: extendBehavior("backdrop", { clickable: true }) });
    const doc = createAnnotationDocument({ pages: [{ id: "1", shapes: [badge("a")] }, { id: "2", shapes: [badge("b"), rect("c", 200, 200)] }] });
    const clicked: string[] = [];
    const pages = (readOnly: boolean) => (
      <DoodlDocumentProvider doc={doc}>
        {["1", "2"].map((pageId) => (
          <Layer key={pageId} pageId={pageId} readOnly={readOnly} onShapeClick={({ id, pageId: of, shape }) => clicked.push(`${pageId}: ${id} on ${of}, ${shape.type}`)} />
        ))}
      </DoodlDocumentProvider>
    );
    for (const readOnly of [false, true]) {
      render(pages(readOnly));
      click(canvas(0), 30, 30);
      click(canvas(1), 30, 30);
      click(canvas(1), 220, 220);
      expect(clicked.splice(0)).toEqual(["1: a on 1, rect", "2: b on 2, rect"]);
    }
    send(canvas(1), "pointermove", 30, 30, { buttons: 0 });
    expect(canvas(1).style.cursor).toBe("pointer");
  });

  it("leaves the keys to the host, who has one document and several layers", () => {
    const doc = createAnnotationDocument({ tool: "rect" });
    render(<Pages doc={doc} pages={["1"]} />);
    drag(canvas(), [10, 10], [60, 60]);
    expect(press("z", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(doc.getPageSnapshot("1")).toHaveLength(1);
  });
});

describe("text on a page", () => {
  const text = (fields: Partial<TextShape> = {}): TextShape => createText({ id: "t", x: 100, y: 100, text: "one two", fontSize: 20, fontFamily: "serif", ...fields });

  it("is typed where the text tool clicks, over several lines, and is one step", () => {
    const docRef = createRef<Doc>();
    render(<Layer docRef={docRef} tool="text" textStyle={{ fontSize: 20 }} scale={2} />);
    click(canvas(), 200, 100);
    type(editorIn(host())!, "first\nsecond");
    press("Enter", {}, editorIn(host())!);
    const doc = docRef.current!;
    expect(doc.getPageSnapshot("main")).toMatchObject([{ type: "text", text: "first\nsecond", x: 100, y: 50, fontSize: 20 }]);
    expect(editorIn(host())).toBeNull();
    act(() => void doc.undo());
    expect(doc.getPageSnapshot("main")).toHaveLength(0);
    expect(doc.canUndo()).toBe(false);
  });

  it("opens on a text by a double click, hides it meanwhile, and keeps the id", () => {
    const docRef = createRef<Doc>();
    const onShapesChange = vi.fn();
    render(<Layer docRef={docRef} shapes={[text()]} onShapesChange={onShapesChange} />);
    const doc = docRef.current!;
    click(canvas(), 110, 110, 2);
    const editor = editorIn(host())!;
    expect(editor.textContent).toBe("one two");
    expect(doc.getEphemeralSnapshot("main").flatMap(({ hidesIds = [] }) => hidesIds)).toEqual(["t"]);
    expect(doc.getPageSnapshot("main")).toHaveLength(1);
    type(editor, "three");
    press("Enter", {}, editor);
    expect(onShapesChange).toHaveBeenCalledTimes(1);
    expect(doc.getShape("t")).toMatchObject({ text: "three", fontFamily: "serif" });
    expect(doc.getEphemeralSnapshot("main")).toEqual([]);
    expect(doc.getSelection().ids).toEqual(["t"]);
  });

  it("changes nothing on Escape, or for the same words", () => {
    const docRef = createRef<Doc>();
    render(<Layer docRef={docRef} shapes={[text()]} />);
    const before = docRef.current!.getShape("t");
    for (const key of ["Escape", "Enter"]) {
      click(canvas(), 110, 110, 2);
      if (key === "Escape") type(editorIn(host())!, "lost");
      press(key, {}, editorIn(host())!);
      expect(editorIn(host())).toBeNull();
      expect(docRef.current!.getShape("t")).toBe(before);
      expect(docRef.current!.canUndo()).toBe(false);
    }
  });

  it("commits with a press beside the editor, which opens no other one", () => {
    const docRef = createRef<Doc>();
    render(<Layer docRef={docRef} tool="text" />);
    click(canvas(), 50, 50);
    type(editorIn(host())!, "kept");
    click(canvas(), 300, 300);
    expect(editorIn(host())).toBeNull();
    expect(docRef.current!.getPageSnapshot("main")).toMatchObject([{ text: "kept" }]);
    click(canvas(), 300, 400);
    expect(editorIn(host())).not.toBeNull();
  });

  it("commits what is typed when the page is taken away", () => {
    const onShapesChange = vi.fn();
    render(<Layer tool="text" onShapesChange={onShapesChange} />);
    click(canvas(), 50, 50);
    type(editorIn(host())!, "in a hurry");
    unmount();
    expect(onShapesChange).toHaveBeenCalledTimes(1);
    expect(onShapesChange.mock.calls[0]![0]).toMatchObject([{ text: "in a hurry" }]);
  });

  it("is held on the page", () => {
    const docRef = createRef<Doc>();
    render(<Layer docRef={docRef} tool="text" textStyle={{ fontSize: 20 }} />);
    click(canvas(), 590, 100);
    type(editorIn(host())!, "0123456789");
    press("Enter", {}, editorIn(host())!);
    const doc = docRef.current!;
    const [shape] = doc.getPageSnapshot("main");
    expect((shape as TextShape).x).toBeLessThanOrEqual(500);
  });

  it("does not open on text that cannot be changed", () => {
    render(<Layer shapes={[text({ behavior: "anchored" })]} />);
    click(canvas(), 110, 110, 2);
    expect(editorIn(host())).toBeNull();
  });
});

describe("the text layer", () => {
  const TextLayer = (props: Partial<PageAnnotationLayerProps>) => {
    const [element, setElement] = useState<HTMLElement | null>(null);
    return (
      <div>
        <div ref={setElement} data-words="">
          Some words
        </div>
        <Layer textLayerElement={element} {...props} />
      </div>
    );
  };

  it("takes the pointer while a text tool is on, and gives it back", () => {
    render(<TextLayer tool="text-underline" />);
    expect(canvas().style.pointerEvents).toBe("none");
    expect(host().querySelector<HTMLElement>("[data-words]")!.style.userSelect).toBe("text");
    render(<TextLayer tool="rect" />);
    expect(canvas().style.pointerEvents).toBe("auto");
  });

  it("marks what is selected at once, or asks the host", () => {
    Range.prototype.getClientRects = () => [{ left: 0, top: 0, width: 50, height: 10, right: 50, bottom: 10, x: 0, y: 0 }] as unknown as DOMRectList;
    const select = (): void => {
      const words = host().querySelector("[data-words]")!;
      send(words, "pointerdown", 1, 5);
      getSelection()!.selectAllChildren(words);
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => frames.push(frame));
      send(words, "pointerup", 1, 5);
      act(() => frames.forEach((frame) => frame(0)));
      vi.mocked(window.requestAnimationFrame).mockRestore();
    };
    const docRef = createRef<Doc>();
    render(<TextLayer docRef={docRef} tool="text-strikeout" />);
    select();
    const doc = docRef.current!;
    expect(doc.getPageSnapshot("main")).toMatchObject([{ type: "text-markup", kind: "strikeout", text: "Some words" }]);

    const onPendingSelection = vi.fn();
    act(() => void doc.undo());
    render(<TextLayer docRef={docRef} tool="text-highlight" selectionMode="host" onPendingSelection={onPendingSelection} />);
    select();
    expect(doc.getPageSnapshot("main")).toHaveLength(0);
    act(() => void onPendingSelection.mock.calls[0]![0].commit({ meta: { note: 1 } }));
    expect(doc.getPageSnapshot("main")).toMatchObject([{ kind: "highlight", meta: { note: 1 } }]);
    delete (Range.prototype as Partial<Range>).getClientRects;
  });

  it("lets a finger mark text only with textTouch", () => {
    // (each letter of a node is 10 px wide)
    Range.prototype.getClientRects = function (this: Range) {
      return [{ left: this.startOffset * 10, top: 0, width: (this.endOffset - this.startOffset) * 10, height: 20 }] as unknown as DOMRectList;
    };
    const swipe = (): string => {
      const words = host().querySelector("[data-words]")!;
      const finger = { pointerType: "touch", pointerId: 5 };
      send(words, "pointerdown", 2, 10, finger);
      send(words, "pointermove", 38, 10, finger);
      const text = getSelection()!.toString();
      send(words, "pointercancel", 38, 10, finger);
      return text;
    };
    render(<TextLayer tool="text-highlight" />);
    expect(swipe()).toBe("");
    render(<TextLayer tool="text-highlight" textTouch />);
    expect(swipe()).toBe("Some");
    // (the canvas's own option says nothing of the text)
    render(<TextLayer tool="text-highlight" touch />);
    expect(swipe()).toBe("");
    delete (Range.prototype as Partial<Range>).getClientRects;
  });

  it("joins no highlights if told so", () => {
    const a = createTextMarkup({ kind: "highlight", rects: [], text: "a" });
    render(<TextLayer mergeHighlights={false} shapes={[a]} tool="text-highlight" />);
    expect(canvas().style.pointerEvents).toBe("none");
  });
});
