/** The viewer and its pages over one document. `react-pdf` is a stand-in here: a page is a box with a text layer. */
import { extendBehavior, type DoodlDocument } from "@n-uf/doodl";
import { createRect } from "@n-uf/doodl/shapes";
import { createAnnotationDocument, DoodlDocumentProvider, type AnnotationShape } from "@n-uf/doodl-react";
import React, { act, createRef, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePdfAnnotations } from "../hooks/use-pdf-annotations";
import { renderUi, type RenderedUi } from "../test-utils/dom";
import { PdfAnnotationPage } from "./pdf-annotation-page";
import { PdfAnnotationViewer, type PdfAnnotationViewerProps } from "./pdf-annotation-viewer";

vi.mock("react-pdf/dist/Page/TextLayer.css", () => ({}));
vi.mock("react-pdf", () => ({
  Document: ({ children, onLoadSuccess }: { children: React.ReactNode; onLoadSuccess: (pdf: { numPages: number }) => void }) => {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => onLoadSuccess({ numPages: 3 }), []);
    return <div>{children}</div>;
  },
  Page: ({ pageNumber, scale, onRenderSuccess }: { pageNumber: number; scale: number; onRenderSuccess: (page: object) => void }) => {
    useEffect(() => {
      onRenderSuccess({ width: 600 * scale, height: 800 * scale, originalWidth: 600, originalHeight: 800 });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scale]);
    return (
      <div className="react-pdf__Page" data-page-number={pageNumber}>
        <div className="react-pdf__Page__textContent">Page {pageNumber}</div>
      </div>
    );
  },
}));

type Doc = DoodlDocument<AnnotationShape>;
const rect = (id: string): AnnotationShape => createRect({ id, x: 10, y: 10, width: 30, height: 30 });

let ui: RenderedUi | null = null;
const show = (props: Partial<PdfAnnotationViewerProps>): void => {
  const viewer = <PdfAnnotationViewer source="/a.pdf" scale={1} {...props} />;
  if (ui) ui.rerender(viewer);
  else ui = renderUi(viewer);
};
const canvases = (): HTMLCanvasElement[] => [...document.querySelectorAll("canvas")];
const draw = (canvas: HTMLCanvasElement): void => {
  for (const [type, at] of [["pointerdown", 100], ["pointermove", 150], ["pointerup", 200]] as const) {
    act(() => void canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: type === "pointerup" ? 0 : 1, clientX: at, clientY: at })));
  }
};
const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true, ...init });
  act(() => void document.body.dispatchEvent(event));
  return event;
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return new Proxy({ canvas: this } as Record<string, unknown>, { get: (target, name: string) => (name in target ? target[name] : name === "write" ? undefined : () => ({ width: 1 })) }) as never;
  });
});
afterEach(() => {
  ui?.unmount();
  ui = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PdfAnnotationViewer", () => {
  it("shows all pages of one document, in order, and tells which one changed", () => {
    const docRef = createRef<Doc>();
    const onAnnotationsChange = vi.fn();
    const onSelectionChange = vi.fn();
    show({ docRef, viewMode: "scroll", tool: "rect", onAnnotationsChange, onSelectionChange });
    expect(canvases()).toHaveLength(3);
    expect(docRef.current!.pageIds).toEqual(["1", "2", "3"]);
    draw(canvases()[1]!);
    expect(onAnnotationsChange).toHaveBeenCalledTimes(1);
    expect(onAnnotationsChange.mock.calls[0]).toMatchObject([2, [{ type: "rect", x: 100, y: 100, width: 100, height: 100 }]]);
    // (once, not once for each page)
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
  });

  it("tells once of a click on a shape that can be clicked, on any page, and a page alone does too", () => {
    const onShapeClick = vi.fn();
    const badge: AnnotationShape = { ...rect("a"), behavior: extendBehavior("backdrop", { clickable: true }) };
    const click = (canvas: HTMLCanvasElement): void => {
      for (const type of ["pointerdown", "pointerup"]) {
        act(() => void canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true, clientX: 20, clientY: 20 })));
      }
    };
    show({ viewMode: "scroll", readOnly: true, annotations: new Map([[2, [badge]]]), onShapeClick });
    click(canvases()[1]!);
    expect(onShapeClick.mock.calls).toMatchObject([[{ id: "a", pageId: "2" }]]);
    ui!.unmount();
    onShapeClick.mockClear();
    ui = renderUi(<PdfAnnotationPage pageNumber={2} scale={1} shapes={[badge]} onShapeClick={onShapeClick} />);
    click(canvases()[0]!);
    expect(onShapeClick.mock.calls).toMatchObject([[{ id: "a", pageId: "2" }]]);
  });

  it("clears the selection by a click between the pages, and takes a panel out of the keys, where it is told of them", () => {
    const docRef = createRef<Doc>();
    const onSelectionChange = vi.fn();
    const props = { docRef, className: "viewer", viewMode: "scroll" as const, annotations: new Map([[1, [rect("a")]]]), onSelectionChange };
    show({ ...props, keyboard: { gapArea: (target) => (target as Element).className === "viewer", outside: ".react-pdf__Page" } });
    act(() => void docRef.current!.select(["a"]));
    const press1 = (type: string, target: Element): void =>
      act(() => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, clientX: 5, clientY: 5 })));
    press1("pointerdown", document.querySelector(".react-pdf__Page")!);
    expect(press("Escape").defaultPrevented).toBe(false);
    for (const type of ["pointerdown", "pointerup"]) press1(type, document.querySelector(".viewer")!);
    expect(docRef.current!.getSelection().ids).toEqual([]);
    expect(onSelectionChange.mock.lastCall).toMatchObject([[], { origin: "user" }]);
  });

  it("keeps the shapes and the undo of a page while another is shown", () => {
    const docRef = createRef<Doc>();
    const onHistoryChange = vi.fn();
    show({ docRef, tool: "rect", currentPage: 1, onHistoryChange });
    draw(canvases()[0]!);
    expect(onHistoryChange).toHaveBeenLastCalledWith(expect.objectContaining({ canUndo: true }));
    show({ docRef, tool: "rect", currentPage: 2, onHistoryChange });
    expect(onHistoryChange).toHaveBeenLastCalledWith(expect.objectContaining({ canUndo: false }));
    press("z", { ctrlKey: true });
    expect(docRef.current!.getPageSnapshot("1")).toHaveLength(1);
    show({ docRef, tool: "rect", currentPage: 1, onHistoryChange });
    press("z", { ctrlKey: true });
    expect(docRef.current!.getPageSnapshot("1")).toHaveLength(0);
  });

  it("gives a finger the text of every page only with textTouch", async () => {
    // (a page's text layer is taken a frame after the page is there)
    const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    const actions = () => [...document.querySelectorAll<HTMLElement>(".react-pdf__Page__textContent")].map(({ style }) => style.getPropertyValue("touch-action"));
    show({ viewMode: "scroll", tool: "text-highlight" });
    await frame();
    expect(actions()).toEqual(["", "", ""]);
    show({ viewMode: "scroll", tool: "text-highlight", textTouch: true });
    expect(actions()).toEqual(["pinch-zoom", "pinch-zoom", "pinch-zoom"]);
    show({ viewMode: "scroll", tool: "rect", textTouch: true });
    expect(actions()).toEqual(["", "", ""]);
  });

  it("shows the annotations of a host that keeps them", () => {
    const docRef = createRef<Doc>();
    show({ docRef, viewMode: "scroll", annotations: new Map([[3, [rect("a")]]]) });
    show({ docRef, viewMode: "scroll", annotations: new Map([[1, [rect("b")]]]) });
    expect(["1", "2", "3"].map((id) => docRef.current!.getPageSnapshot(id).length)).toEqual([1, 0, 0]);
  });

  it("works on the document of usePdfAnnotations", () => {
    let annotations: ReturnType<typeof usePdfAnnotations>;
    const App = () => {
      annotations = usePdfAnnotations();
      return <PdfAnnotationViewer source="/a.pdf" scale={1} viewMode="scroll" doc={annotations.doc} tool="arrow" />;
    };
    ui = renderUi(<App />);
    draw(canvases()[2]!);
    expect(annotations!.getPageAnnotations(3)).toMatchObject([{ type: "line", endHead: "arrow" }]);
  });

  it("works on the document of a provider above it, unless it is given one, and leaves that one's keys to the host", () => {
    const create = () => createAnnotationDocument({ pages: [{ id: "1" }] });
    const [provided, given] = [create(), create()];
    const docRef = createRef<Doc>();
    const viewer = (doc?: Doc) => (
      <DoodlDocumentProvider doc={provided}>
        <PdfAnnotationViewer source="/a.pdf" scale={1} viewMode="scroll" tool="rect" docRef={docRef} doc={doc} />
      </DoodlDocumentProvider>
    );
    ui = renderUi(viewer());
    expect(docRef.current).toBe(provided);
    draw(canvases()[1]!);
    expect(provided.getPageSnapshot("2")).toMatchObject([{ type: "rect" }]);
    press("z", { ctrlKey: true });
    expect(provided.getPageSnapshot("2")).toHaveLength(1);
    ui.rerender(viewer(given));
    expect(docRef.current).toBe(given);
  });

  it("turns pages by the arrow keys, but not while they move a shape", () => {
    const docRef = createRef<Doc>();
    const onPageChange = vi.fn();
    show({ docRef, onPageChange, annotations: new Map([[1, [rect("a")]]]) });
    press("ArrowRight");
    expect(onPageChange).toHaveBeenCalledWith(2);
    act(() => docRef.current!.select(["a"]));
    press("ArrowRight");
    expect(onPageChange).toHaveBeenCalledTimes(1);
    expect(docRef.current!.getShape("a")).toMatchObject({ x: 11 });
  });

  it("ties the text tools to each page's text layer", async () => {
    show({ viewMode: "scroll", tool: "text-squiggly" });
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    expect(canvases().map(({ style }) => style.pointerEvents)).toEqual(["none", "none", "none"]);
  });
});
