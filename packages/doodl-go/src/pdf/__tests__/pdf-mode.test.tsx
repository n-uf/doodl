// @vitest-environment jsdom
/** The PDF part inside a studio. `react-pdf` is a stand-in: a document of three pages, each with one line of text. */
import { createRect, type RectShape } from "@n-uf/doodl/shapes";
import { serializeState } from "@n-uf/doodl/state";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React, { act, createRef, StrictMode, useEffect, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMarkTextCache } from "../../headless/mark-index";
import { StudioProvider, useStudioController } from "../../headless/studio-controller";
import type { StudioController, StudioDocument, StudioImportResult, StudioOptions } from "../../headless/types";
import * as entry from "../index";
import { pdfMode, type PdfDocumentLike, type PdfModeDeskProps } from "../index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  mode: "load" as "load" | "fail" | "wait",
  options: { workerSrc: "pdf.worker.mjs" } as { workerSrc?: string },
  /** What `getPage` waits for */
  gate: Promise.resolve(),
}));
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: fake.options }));
vi.mock("react-pdf", () => ({
  pdfjs: { version: "0", GlobalWorkerOptions: fake.options },
  Document: ({ children, file, onLoadSuccess, onLoadError }: { children: React.ReactNode; file: unknown; onLoadSuccess: (pdf: PdfDocumentLike) => void; onLoadError: (error: Error) => void }) => {
    useEffect(() => {
      if (fake.mode === "fail") onLoadError(new Error("Invalid PDF structure"));
      if (fake.mode !== "load") return;
      onLoadSuccess({
        numPages: 3,
        getPage: async (n) => {
          await fake.gate;
          return {
            getViewport: () => ({ height: 800 }),
            getTextContent: async () => ({ items: [{ str: `${String(file)} ${n}`, transform: [10, 0, 0, 10, 0, 690], width: 100, height: 10 }] }),
          };
        },
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [file]);
    return <div>{children}</div>;
  },
  Page: ({ pageNumber, scale, onRenderSuccess }: { pageNumber: number; scale: number; onRenderSuccess: (page: object) => void }) => {
    useEffect(() => {
      onRenderSuccess({ width: 600 * scale, height: 800 * scale, originalWidth: 600, originalHeight: 800 });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scale]);
    return (
      <div className="react-pdf__Page">
        <div className="react-pdf__Page__textContent">
          <span>needle {pageNumber}</span>
        </div>
      </div>
    );
  },
}));

let host: HTMLDivElement;
let root: Root;
let studio: StudioController;
const scrollTo = vi.fn();

const Studio = ({ options, ...desk }: PdfModeDeskProps & { options?: Partial<StudioOptions> }) => {
  const { adapter, ...given } = pdfMode({ worker: "/w.mjs", initialViewMode: desk.initialViewMode });
  const controller = useStudioController({ pdf: { adapter, ...given }, ...options });
  useLayoutEffect(() => {
    studio = controller;
  });
  const Desk: React.ComponentType<PdfModeDeskProps> = adapter.Desk;
  const Controls = adapter.Controls!;
  return (
    <StudioProvider controller={controller}>
      <Controls />
      {controller.mode === "pdf" && <Desk {...given} {...desk} />}
    </StudioProvider>
  );
};
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
/** Lets react-pdf, which comes with the first source, arrive */
const settle = () => act(() => vi.dynamicImportSettled());
/** Renders, and lets the text layers come (a frame later) */
const render = async (element: React.ReactElement): Promise<void> => {
  await act(async () => root.render(element));
  await settle();
  await wait(40);
};
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => host.querySelector<T>(selector)!;
const $$ = (selector: string): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(selector)];
const press = async (name: string): Promise<void> => {
  await act(async () => $(`[aria-label="${name}"]`).click());
  await wait(40);
};
const type = (input: HTMLInputElement, value: string): void =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const papers = () => $$(".dg-paper").map((paper) => paper.dataset.dgPageNumber);
const slice = () => studio.pdf!;
const doc = (): StudioDocument => studio.getDocument("pdf")!;
/** A box over the line of text of a page */
const rect = (id: string): RectShape => createRect({ id, x: 0, y: 90, width: 200, height: 30 });
const mark = (pageId: string, id: string) => act(() => void doc().transact("Add", (tx) => tx.add(pageId, rect(id))));

const importJSON = (json: string, recordHistory = false): StudioImportResult => {
  let result: StudioImportResult | undefined;
  act(() => void (result = studio.importJSON(json, { mode: "pdf", recordHistory })));
  return result!;
};

/** Pages are 1000 apart; a line of text is 100 from the top of its page */
const boxOf = (element: Element): DOMRect => {
  const page = Number(element.closest<HTMLElement>("[data-dg-page-number]")?.dataset.dgPageNumber ?? 1);
  const y = (page - 1) * 1000 + (element.matches("span") ? 100 : 0);
  return { x: 0, y, left: 0, top: y, width: 80, height: 20, right: 80, bottom: y + 20 } as DOMRect;
};
/** What the boxes measure in their own pixels: `ratio` times what is on the screen */
const layOut = (ratio: number): void => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(80 * ratio);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20 * ratio);
};

beforeEach(() => {
  fake.mode = "load";
  fake.gate = Promise.resolve();
  fake.options.workerSrc = "pdf.worker.mjs";
  scrollTo.mockClear();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Element.prototype.scrollTo = scrollTo as never;
  Range.prototype.getClientRects = function (this: Range) {
    return [boxOf(this.startContainer.parentElement!)] as unknown as DOMRectList;
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return boxOf(this);
  });
  layOut(1);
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
  delete (document as Partial<Document>).elementFromPoint;
});

describe("pdfMode", () => {
  const { adapter } = pdfMode();

  it("has one adapter for the whole page, whatever it is called with", () => {
    expect(pdfMode({ worker: "/a.mjs" }).adapter).toBe(pdfMode({ worker: "/b.mjs" }).adapter);
    expect(pdfMode({ worker: "/a.mjs" })).toEqual({ adapter, worker: { type: "url", src: "/a.mjs" } });
    expect(pdfMode().worker).toEqual({ type: "cdn" });
    expect(pdfMode({ initialViewMode: "single", initialFitMode: "page" })).toMatchObject({ initialViewMode: "single", initialFitMode: "page" });
  });

  it("makes a document of PDF pages, with an undo for each", () => {
    const made = adapter.createDocument({ tool: "rect", style: { stroke: "#123456" } });
    expect(made.pageIds).toEqual(["1"]);
    expect(made.getSnapshot()).toMatchObject({ tool: "rect", style: { stroke: "#123456" } });
    made.setPage("2");
    made.transact("Add", (tx) => tx.add("1", rect("a")));
    expect(made.historyState("1").canUndo).toBe(true);
    expect(made.historyState("2").canUndo).toBe(false);
  });

  it("reads saved annotations of this version and of 26.x", () => {
    const made = adapter.createDocument({ tool: "select", style: {} });
    made.setPage("2");
    made.transact("Add", (tx) => tx.add("2", rect("new")));
    const now = adapter.parseState!(JSON.stringify(serializeState(made)));
    expect(now.state.pages.find(({ id }) => id === "2")!.shapes).toMatchObject([{ id: "new" }]);
    const old = adapter.parseState!(JSON.stringify({ version: 1, pages: [{ pageNumber: 2, shapes: [rect("old")] }] }));
    expect(old.dropped).toEqual([]);
    expect(old.state.pages.find(({ id }) => id === "2")!.shapes).toMatchObject([{ id: "old" }]);
    expect(() => adapter.parseState!("{}")).toThrow();
  });

  it("takes no drawing of the text mode for annotations of a PDF, and changes nothing for one", async () => {
    await render(<Studio source="a.pdf" />);
    mark("2", "kept");
    act(() => void studio.getDocument("text")!.transact("Add", (tx) => tx.add("main", rect("drawn"))));
    const text = studio.exportJSON("text");
    expect((JSON.parse(text) as { pages: { id: string }[] }).pages.map(({ id }) => id)).toEqual(["main"]);
    const before = doc().getSnapshot();
    for (const recordHistory of [false, true]) {
      expect(importJSON(text, recordHistory)).toEqual({ ok: false, dropped: 0, error: expect.stringContaining('Invalid PDF page id "main"') });
    }
    expect(doc().pageIds).toEqual(["1", "2", "3"]);
    expect(doc().getSnapshot()).toBe(before);
    expect(doc().getPageSnapshot("2")).toMatchObject([{ id: "kept" }]);
    expect(importJSON(studio.exportJSON("pdf"))).toEqual({ ok: true, dropped: 0 });
  });
});

describe("a document and its files", () => {
  const cache = () => getMarkTextCache(doc());
  const known = () => cache().read(rect("on-2"), "2").textSource;
  const marks = () => doc().pageIds.map((pageId) => doc().getPageSnapshot(pageId).map(({ id }) => id));
  /** Two marks, a page that is turned to, and a text that was read */
  const work = async (): Promise<void> => {
    await render(<Studio source="a.pdf" />);
    mark("1", "on-1");
    mark("2", "on-2");
    act(() => slice().goToPage(2));
    act(() => cache().write(rect("on-2"), "2", "of a.pdf"));
    expect(doc().canUndo("2")).toBe(true);
  };
  const expectNothingOfIt = (): void => {
    expect(marks().flat()).toEqual([]);
    expect(known()).toBe("pending");
    expect(slice().page).toBe(1);
    for (const pageId of doc().pageIds) expect(doc().historyState(pageId)).toMatchObject({ canUndo: false, canRedo: false });
    act(() => void studio.undo());
    expect(marks().flat()).toEqual([]);
  };

  it("keeps all of its work while the text mode is there", async () => {
    await work();
    act(() => studio.setMode("text"));
    await render(<Studio source="a.pdf" />);
    act(() => studio.setMode("pdf"));
    await settle();
    expect(slice()).toMatchObject({ status: "ready", page: 2 });
    expect(marks()).toEqual([["on-1"], ["on-2"], []]);
    expect(known()).toBe("text-layer");
    act(() => void studio.undo());
    expect(marks()).toEqual([["on-1"], [], []]);
  });

  it("begins anew with another file, also in a read-only studio", async () => {
    await work();
    fake.mode = "wait";
    await render(<Studio source="b.pdf" options={{ readOnly: true }} />);
    // (before the other one is open: it may have fewer pages)
    expect(doc().pageIds).toEqual(["1"]);
    expectNothingOfIt();
    await render(<Studio source="b.pdf" />);
    mark("1", "on-b");
    await render(<Studio source="b.pdf" />);
    expect(marks()).toEqual([["on-b"]]);
  });

  it("begins anew with another file after none was open", async () => {
    await work();
    await render(<Studio source={null} />);
    expect(marks()).toEqual([["on-1"], ["on-2"], []]);
    await render(<Studio source="b.pdf" />);
    expect(doc().pageIds).toEqual(["1", "2", "3"]);
    expectNothingOfIt();
  });

  it("begins anew with a file that is opened from the text mode", async () => {
    await work();
    act(() => studio.setMode("text"));
    await render(<Studio source="b.pdf" />);
    expect(marks()).toEqual([["on-1"], ["on-2"], []]);
    act(() => studio.setMode("pdf"));
    await settle();
    expect(slice().status).toBe("ready");
    expectNothingOfIt();
  });

  it("has its marks back with the same file after none was open", async () => {
    await work();
    await render(<Studio source={null} />);
    await render(<Studio source="a.pdf" />);
    expect(marks()).toEqual([["on-1"], ["on-2"], []]);
  });

  it("keeps what was imported before its first file", async () => {
    await render(<StrictMode><Studio source={null} /></StrictMode>);
    expect(importJSON(JSON.stringify({ version: 1, pages: [{ pageNumber: 2, shapes: [rect("saved")] }] }))).toEqual({ ok: true, dropped: 0 });
    await render(<StrictMode><Studio source="a.pdf" /></StrictMode>);
    expect(marks()).toEqual([[], ["saved"], []]);
  });
});

describe("the desk and its controls", () => {
  it("say what is open, from nothing to a failure, and are silent once they are gone", async () => {
    const onSourceChange = vi.fn();
    const fileInputRef = createRef<HTMLInputElement>();
    await render(<Studio onSourceChange={onSourceChange} fileInputRef={fileInputRef} />);
    expect(slice()).toMatchObject({ source: null, status: "empty", page: 1, pageCount: 0, viewMode: "scroll" });
    expect($("[aria-label='Next page']").getAttribute("aria-disabled")).toBe("true");
    expect(fake.options.workerSrc).toBe("pdf.worker.mjs");
    const picked = vi.spyOn(fileInputRef.current!, "click").mockImplementation(() => {});
    slice().openPicker();
    expect(picked).toHaveBeenCalledTimes(1);

    fake.mode = "wait";
    act(() => slice().load("a.pdf"));
    expect(onSourceChange).toHaveBeenCalledExactlyOnceWith("a.pdf");
    expect(slice()).toMatchObject({ source: "a.pdf", status: "loading" });
    await settle();
    expect(slice()).toMatchObject({ source: "a.pdf", status: "loading" });
    expect(fake.options.workerSrc).toBe("/w.mjs");
    fake.mode = "fail";
    act(() => slice().load("b.pdf"));
    await settle();
    expect(slice()).toMatchObject({ status: "error", error: "Invalid PDF structure" });
    fake.mode = "load";
    act(() => $(".dg-state .dg-btn-solid").click());
    await settle();
    expect(slice()).toMatchObject({ status: "ready", error: null, pageCount: 3 });
    act(() => studio.setMode("text"));
    expect(studio.pdf).toBeNull();
    expect(host.innerHTML).toBe("");
  });

  it("shows the host's source, and asks for another", async () => {
    const onSourceChange = vi.fn();
    await render(<Studio source="a.pdf" onSourceChange={onSourceChange} />);
    act(() => slice().load("b.pdf"));
    expect(onSourceChange).toHaveBeenCalledExactlyOnceWith("b.pdf");
    expect(slice().source).toBe("a.pdf");
    await render(<Studio source="b.pdf" />);
    expect(slice()).toMatchObject({ source: "b.pdf", status: "ready" });
  });

  it("publish a new slice for a change alone", async () => {
    await render(<StrictMode><Studio defaultSource="a.pdf" /></StrictMode>);
    const before = slice();
    expect(before.status).toBe("ready");
    await render(<StrictMode><Studio defaultSource="a.pdf" /></StrictMode>);
    expect(slice()).toBe(before);
  });

  it("keep the desk a direct child, with the find bar in it", async () => {
    const scrollRef = createRef<HTMLDivElement>();
    await render(<Studio defaultSource="a.pdf" scrollRef={scrollRef} />);
    expect($(".dg-desk").parentElement).toBe(host);
    expect($(".dg-desk > .dg-find")).not.toBeNull();
    expect(scrollRef.current).toBe($(".dg-scroll"));
  });

  it("go to a page: turn to it, or scroll to it", async () => {
    await render(<Studio defaultSource="a.pdf" />);
    expect(papers()).toEqual(["1", "2", "3"]);
    await press("Next page");
    expect(slice().page).toBe(2);
    expect(doc().getSnapshot().activePageId).toBe("2");
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 976, behavior: "smooth" }));
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    act(() => slice().goToPage(99));
    expect(slice().page).toBe(3);
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 1976, behavior: "auto" }));

    await press("Single page");
    expect(slice().viewMode).toBe("single");
    expect(papers()).toEqual(["3"]);
    await press("Previous page");
    expect(papers()).toEqual(["2"]);
    expect(doc().getSnapshot().activePageId).toBe("2");
    await press("Scroll pages");
    expect(papers()).toEqual(["1", "2", "3"]);
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 976 }));
  });

  it("follow the document to a mark, and the reader's own scrolling", async () => {
    await render(<Studio defaultSource="a.pdf" initialViewMode="single" />);
    expect(papers()).toEqual(["1"]);
    mark("3", "far");
    act(() => void studio.locate("far"));
    expect(papers()).toEqual(["3"]);
    await press("Scroll pages");
    document.elementFromPoint = () => $('[data-dg-page-number="2"] span');
    act(() => void $(".dg-scroll").dispatchEvent(new Event("scroll")));
    await wait(130);
    expect(slice().page).toBe(2);
  });

  it("scroll as far as is meant, and look at their middle, where something around them is scaled by half", async () => {
    // (on the screen the boxes are as they were; in their own pixels they are twice that)
    layOut(2);
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(160);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(40);
    await render(<Studio defaultSource="a.pdf" />);
    act(() => slice().resetZoom());
    act(() => slice().goToPage(2));
    // 1000 on the screen are 2000 here
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 2000 - 24 }));
    await render(<Studio defaultSource="a.pdf" locatePulse={{ pageNumber: 3, bounds: { x: 0, y: 300, width: 10, height: 20 }, token: 1 }} />);
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 4000 + 310 - 20, left: 5 - 80 }));

    const elementFromPoint = vi.fn(() => $('[data-dg-page-number="3"] span'));
    document.elementFromPoint = elementFromPoint;
    act(() => void $(".dg-scroll").dispatchEvent(new Event("scroll")));
    await wait(130);
    expect(elementFromPoint).toHaveBeenCalledExactlyOnceWith(40, 10);
    expect(slice().page).toBe(3);
  });

  it("scroll to a located place, again for a new token", async () => {
    const locatePulse = { pageNumber: 2, bounds: { x: 0, y: 300, width: 10, height: 20 }, token: 1 };
    await render(<Studio defaultSource="a.pdf" />);
    await render(<Studio defaultSource="a.pdf" locatePulse={locatePulse} />);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1310, left: 5, behavior: "smooth" });
    expect($('[data-dg-page-number="2"] > .dg-locate')).not.toBeNull();
    scrollTo.mockClear();
    await render(<Studio defaultSource="a.pdf" locatePulse={{ ...locatePulse }} />);
    expect(scrollTo).not.toHaveBeenCalled();
    await render(<Studio defaultSource="a.pdf" locatePulse={{ ...locatePulse, token: 2 }} />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("open at a fit, zoom, and go through the fits", async () => {
    const sized = (name: "clientWidth" | "clientHeight", size: number) =>
      vi.spyOn(Element.prototype, name, "get").mockImplementation(function (this: Element) {
        return this.matches(".dg-scroll") ? size : 0;
      });
    sized("clientWidth", 956);
    sized("clientHeight", 890);
    await render(<Studio defaultSource="a.pdf" />);
    expect(slice()).toMatchObject({ scale: 1.5, fitMode: "width", isFitActive: true });
    await press("Zoom in");
    expect(slice()).toMatchObject({ scale: 1.75, isFitActive: false });
    await press("Zoom out");
    await press("Zoom out");
    expect(slice().scale).toBe(1.25);
    act(() => slice().resetZoom());
    expect($(".dg-zoom-value").textContent).toBe("100%");
    await act(async () => $(".dg-fit").click());
    expect(slice()).toMatchObject({ scale: 1, fitMode: "height", isFitActive: true });
    expect($(".dg-fit").dataset.dgOn).toBe("true");
  });

  it("find words on the pages, and forget them with the bar", async () => {
    await render(<Studio defaultSource="a.pdf" />);
    const isOpen = () => $(".dg-find").dataset.dgOpen;
    expect(isOpen()).toBe("false");
    act(() => slice().setFindOpen(true));
    expect(isOpen()).toBe("true");
    const input = $<HTMLInputElement>(".dg-find-input");
    expect(document.activeElement).toBe(input);
    type(input, "needle");
    const enter = () => act(() => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    enter();
    expect(slice().find).toEqual({ isOpen: true, query: "needle", matchCount: 3, activeMatch: 1, matchCase: false });
    enter();
    expect($(".dg-find-count").textContent).toBe("2/3");
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 1110, behavior: "smooth" }));
    await press("Match case");
    expect(slice().find.matchCase).toBe(true);
    await press("Close find");
    expect(isOpen()).toBe("false");
    expect(slice().find).toMatchObject({ isOpen: false, query: "", matchCount: 0, activeMatch: 0 });
    expect(document.activeElement).toBe($(".dg-scroll"));
  });

  it("tell of the text layers by page id", async () => {
    const onTextLayerChange = vi.fn();
    await render(<Studio defaultSource="a.pdf" initialViewMode="single" onTextLayerChange={onTextLayerChange} />);
    expect(onTextLayerChange).toHaveBeenLastCalledWith("1", $(".react-pdf__Page__textContent"));
    act(() => slice().goToPage(2));
    expect(onTextLayerChange).toHaveBeenCalledWith("1", null);
  });

  it("offer no other file in a read-only studio", async () => {
    await render(<Studio />);
    expect($$(".dg-desk input[type=file]")).toHaveLength(1);
    await render(<Studio options={{ readOnly: true }} />);
    expect($$(".dg-desk input[type=file]")).toHaveLength(0);
  });
});

describe("the text of marks", () => {
  const { hydrateMarkText } = pdfMode().adapter;
  const read = (pageId = "3", signal = new AbortController().signal, of = doc()) => hydrateMarkText!(of, pageId, [rect("m")], signal);

  it("is read from the open PDF, for a page that is not on screen", async () => {
    fake.mode = "wait";
    await render(<Studio source="a.pdf" initialViewMode="single" />);
    expect(await read()).toBeNull();
    fake.mode = "load";
    await render(<Studio source="b.pdf" initialViewMode="single" />);
    expect(papers()).toEqual(["1"]);
    expect(await read()).toEqual(new Map([["m", "b.pdf 3"]]));
    expect(await read("main")).toBeNull();
    expect(await read("3", AbortSignal.abort())).toBeNull();
    const pdfDoc = doc();
    act(() => studio.setMode("text"));
    expect(await read("3", undefined, pdfDoc)).toBeNull();
  });

  it("is unknown still where the page could not be read, and empty where there is none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render(<Studio source="a.pdf" initialViewMode="single" />);
    fake.gate = Promise.reject(new Error("a broken page"));
    fake.gate.catch(() => {});
    expect(await read()).toBeNull();
    fake.gate = Promise.resolve();
    expect(await read()).toEqual(new Map([["m", "a.pdf 3"]]));
    const beside = createRect({ id: "m", x: 0, y: 500, width: 10, height: 10 });
    expect(await hydrateMarkText!(doc(), "3", [beside], new AbortController().signal)).toEqual(new Map([["m", ""]]));
  });

  it("is each studio's own", async () => {
    await render(<><Studio source="a.pdf" /></>);
    const one = doc();
    await render(<><Studio source="a.pdf" /><Studio source="b.pdf" /></>);
    expect(doc()).not.toBe(one);
    expect([await read("2", undefined, one), await read("2")]).toEqual([new Map([["m", "a.pdf 2"]]), new Map([["m", "b.pdf 2"]])]);
  });

  it("goes with its file, and stays when the desk comes back with the same one", async () => {
    await render(<Studio source="a.pdf" />);
    const cache = getMarkTextCache(doc());
    const known = () => cache.read(rect("m"), "2").textSource;
    cache.write(rect("m"), "2", "of a.pdf");
    act(() => slice().goToPage(2));
    act(() => studio.setMode("text"));
    act(() => studio.setMode("pdf"));
    await wait(40);
    expect(known()).toBe("text-layer");
    expect(slice().page).toBe(2);

    // (a read that the other file overtakes says that it knows nothing)
    let open = (): void => {};
    fake.gate = new Promise((resolve) => (open = resolve));
    const late = read();
    await render(<Studio source="b.pdf" />);
    expect(known()).toBe("pending");
    expect(slice().page).toBe(1);
    open();
    expect(await late).toBeNull();
  });
});

describe("the entry", () => {
  const PACKAGES = `${resolve(import.meta.dirname, "../../../..")}/`;
  const source = (name: string) => readFileSync(`${PACKAGES}doodl-go/src/pdf/${name}`, "utf8");

  it("imports no stylesheet, and nothing that imports one", () => {
    for (const name of ["index.ts", "pdf-mode.tsx"]) {
      const from = [...source(name).matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map(([, one]) => one!);
      expect(from.length, name).toBeGreaterThan(5);
      expect(from.filter((one) => /\/components$|\.css$/.test(one)), name).toEqual([]);
    }
  });

  it("does nothing when it is imported", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    vi.stubGlobal("Worker", spy);
    vi.resetModules();
    await import("../index");
    expect(spy).not.toHaveBeenCalled();
    expect(fake.options).toEqual({ workerSrc: "pdf.worker.mjs" });
  });

  it("has no name of its own that a sibling package has too", () => {
    const own = new Set<string>();
    const again = new Set<string>();
    for (const [, isType, names, from] of source("index.ts").matchAll(/^export (type )?\{([^}]+)\} from "([^"]+)"/gm)) {
      for (const name of names!.split(",").map((one) => one.replace(/^\s*type\s/, "").trim())) if (name) (isType && from!.startsWith("@n-uf/") ? again : own).add(name);
    }
    for (const name of Object.keys(entry)) expect(own).toContain(name);
    expect([...again].sort()).toEqual(["PageDimensions", "PageRenderResult", "PdfFitMode", "PdfSource", "PdfViewMode"]);
    for (const sibling of ["doodl", "doodl-react", "doodl-react-pdf", "doodl-notes", "doodl-notes-live"]) {
      const taken = [...readFileSync(`${PACKAGES}${sibling}/api.txt`, "utf8").matchAll(/^(?:value|type) (\w+)/gm)].map(([, name]) => name!);
      expect(taken.length).toBeGreaterThan(0);
      expect(taken.filter((name) => own.has(name)), sibling).toEqual([]);
      if (sibling === "doodl-react-pdf") for (const name of again) expect(taken).toContain(name);
    }
  });
});
