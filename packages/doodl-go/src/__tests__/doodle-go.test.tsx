// @vitest-environment jsdom
/** The studio as a whole. jsdom has no layout, so sizes are given; `react-pdf` is a stand-in with three pages. */
import { createRect } from "@n-uf/doodl/shapes";
import type { AnnotationShape } from "@n-uf/doodl-react";
import React, { act, createRef, StrictMode, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoodleGo, useStudioContext, type DoodleGoProps, type DoodleGoRef, type StudioPdfSource } from "../../index";
import { MarginRail } from "../blocks";
import { DEFAULT_MARKER_SETTINGS } from "../headless/studio-controller";
import { pdfMode, type PdfDocumentLike } from "../pdf";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pdfjs = vi.hoisted(() => ({ options: {} as { workerSrc?: string }, opened: [] as unknown[], reads: [] as number[] }));
vi.mock("react-pdf", () => ({
  pdfjs: { version: "0", GlobalWorkerOptions: pdfjs.options },
  Document: ({ children, file, onLoadSuccess }: { children: React.ReactNode; file: unknown; onLoadSuccess: (pdf: PdfDocumentLike) => void }) => {
    useEffect(() => {
      pdfjs.opened.push(file);
      onLoadSuccess({
        numPages: 3,
        getPage: async (page) => {
          pdfjs.reads.push(page);
          return { getViewport: () => ({ height: 800 }), getTextContent: async () => ({ items: [{ str: `Line of ${page}`, transform: [10, 0, 0, 10, 0, 690], width: 100, height: 10 }] }) };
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
let studio: React.RefObject<DoodleGoRef | null>;
/** The size of every element: it is the shell's that counts. */
let size = { width: 1400, height: 900 };
const observers = new Set<{ run: ResizeObserverCallback; targets: Set<Element> }>();
const scrollTo = vi.fn<(this: Element, to: ScrollToOptions) => void>();

const wait = (ms = 40): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
/** Renders, and lets the text layers and their marks come. */
const show = async (props: DoodleGoProps = {}): Promise<void> => {
  await act(async () => root.render(<DoodleGo ref={studio} {...props} />));
  await wait();
};
const api = (): DoodleGoRef => studio.current!;
const all = <T extends HTMLElement = HTMLElement>(selector: string): T[] => [...host.querySelectorAll<T>(selector)];
const one = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const [found, ...others] = all<T>(selector);
  if (!found || others.length) throw new Error(`${others.length + Number(!!found)} elements for ${selector}`);
  return found;
};
const named = (name: string): HTMLButtonElement => one<HTMLButtonElement>(`button[aria-label="${name}"]`);
const text = (label: string, inside = ""): HTMLButtonElement => {
  const found = all<HTMLButtonElement>(`${inside} button`).find(({ textContent }) => textContent === label);
  if (!found) throw new Error(`No button "${label}"`);
  return found;
};
const click = async (element: HTMLElement): Promise<void> => {
  await act(async () => element.click());
  await wait(20);
};
const key = (name: string, target: Element = document.activeElement!): boolean => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, composed: true });
  act(() => void target.dispatchEvent(event));
  return event.defaultPrevented;
};
const resize = (width: number, height = 800): void => {
  size = { width, height };
  act(() =>
    observers.forEach(({ run, targets }) =>
      targets.forEach((target) => run([{ target, contentBoxSize: [{ inlineSize: width, blockSize: height }] } as unknown as ResizeObserverEntry], {} as ResizeObserver))
    )
  );
};
const grid = (): DOMStringMap => one(".dg-grid").dataset;
const rect = (id: string, y = 40): AnnotationShape => createRect({ id, x: 20, y, width: 60, height: 20, style: { fill: "none", stroke: "#2b5fa8" } });
const add = async (id: string, pageId = api().controller.doc.pageIds[0]!, y?: number): Promise<void> => {
  act(() => void api().controller.doc.transact("Draw", (tx) => tx.add(pageId, rect(id, y)), { origin: "user" }));
  await wait();
};
const cards = (): (string | undefined)[] => all(".dg-card").map(({ dataset }) => dataset.dgMarkId);
const modes = (): (string | null)[] => all('[aria-label="Mode"] [aria-pressed="true"]').map(({ textContent }) => textContent);

beforeEach(() => {
  size = { width: 1400, height: 900 };
  studio = createRef<DoodleGoRef>();
  pdfjs.opened.length = pdfjs.reads.length = 0;
  delete pdfjs.options.workerSrc;
  observers.clear();
  scrollTo.mockReset();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly own;
      constructor(run: ResizeObserverCallback) {
        observers.add((this.own = { run, targets: new Set<Element>() }));
      }
      observe(target: Element) {
        // (all but the shell are left as they were)
        if (target.classList.contains("dg-shell")) this.own.targets.add(target);
      }
      disconnect() {
        observers.delete(this.own);
      }
    }
  );
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  for (const [name, side] of [["clientWidth", "width"], ["offsetWidth", "width"], ["clientHeight", "height"], ["offsetHeight", "height"]] as const) {
    vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(() => size[side]);
  }
  Element.prototype.scrollTo = scrollTo as never;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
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

describe("<DoodleGo /> by itself", () => {
  it("is a text studio, in the two boxes and the grid of the stylesheet", async () => {
    await show({ title: "Lease", className: "mine", style: { color: "red" }, fill: true, defaultTheme: "dark" });
    const box = one(".dg-root");
    expect([box.className, box.style.color, box.dataset.dgTheme, box.dataset.dgFill]).toEqual(["dg-root mine", "red", "dark", "true"]);
    expect([...box.children].map(({ className }) => className)).toEqual(["dg-shell"]);
    expect([...one(".dg-shell").children].map(({ className }) => className)).toEqual(["dg-grid"]);
    const regions = [...one(".dg-grid").children].map(({ classList }) => (classList.contains("dg-float") ? classList[1] : classList[0]));
    expect(regions.filter((name) => name !== "dg-popover")).toEqual(["dg-bar", "dg-strip", "dg-tools", "dg-desk", "dg-resizer", "dg-margins", "dg-peek", "dg-leader", "dg-toast"]);
    expect(one(".dg-title").textContent).toBe("Lease");
    expect(all('[aria-label="Mode"]')).toEqual([]);
    expect(api().getDocument()).toBe(api().getDocument("text"));
    expect(api().getDocument("pdf")).toBeNull();
    // What is of a PDF does nothing, and breaks nothing
    act(() => {
      api().loadPdf("/a.pdf");
      api().openPdfPicker();
      api().goToPage(2);
      api().focus("find");
    });
    expect(api().controller.mode).toBe("text");
    await show();
    expect([one(".dg-root").className, one(".dg-root").dataset.dgFill]).toEqual(["dg-root", undefined]);
  });

  it("renders on a server and in strict mode", async () => {
    expect(renderToString(<DoodleGo pdf={pdfMode()} />)).toContain("dg-shell");
    await act(async () => root.render(<StrictMode><DoodleGo ref={studio} /></StrictMode>));
    await add("a");
    expect(cards()).toEqual(["a"]);
  });

  it("paints highlights with one marker, whose look is the person's, unless the host paints", async () => {
    await show();
    const { renderConfig } = api().controller;
    expect(renderConfig.markupRenderer).toBeTypeOf("function");
    await show({ title: "Another render" });
    expect(api().controller.renderConfig).toBe(renderConfig);
    act(() => api().controller.setMarkerSettings({ endTaper: 1 }));
    expect(api().controller.renderConfig).not.toBe(renderConfig);
    act(() => api().controller.resetMarker());
    expect(api().controller.markerSettings).toEqual(DEFAULT_MARKER_SETTINGS);
    const own = {};
    await show({ renderConfig: own });
    expect([api().controller.renderConfig === own, api().controller.showMarkerControls]).toEqual([true, false]);
    const markerRenderer = () => own;
    await show({ markerRenderer });
    expect(api().controller.renderConfig).toBe(own);
  });

  it("gives the sheet the host's text and touch settings", async () => {
    const onTextTouchChange = vi.fn();
    await show({ textContent: <a href="#x">Host link</a>, textTouch: true, onTextTouchChange });
    expect(one(".dg-paper .dg-sheet a").textContent).toBe("Host link");
    expect(named("Mark text by touch").getAttribute("aria-pressed")).toBe("true");
    await click(named("Mark text by touch"));
    expect(onTextTouchChange).toHaveBeenCalledExactlyOnceWith(false);
    // With the select tool and nothing selected the canvas is out of the way of the link
    expect(all(".dg-paper [inert]")).toHaveLength(1);
    await show({ textContent: <a href="#x">Host link</a>, textPointerPassThrough: "never" });
    expect(all(".dg-paper [inert]")).toHaveLength(0);
  });

  it("changes nothing while it is read-only", async () => {
    await show({ readOnly: true });
    expect(api().importJSON(JSON.stringify({ format: "doodl.state", version: 2, pages: [{ id: "main", shapes: [rect("a")] }] }))).toEqual({ ok: true, dropped: 0 });
    await wait();
    act(() => void api().controller.doc.select(["a"]));
    expect(key("Delete", one(".dg-scroll"))).toBe(false);
    expect([api().clear(), api().undo(), cards()]).toEqual([false, false, ["a"]]);
    expect(named("Undo").getAttribute("aria-disabled")).toBe("true");
  });
});

describe("with a PDF part", () => {
  it("has both modes, and keeps the file a person opened when they change", async () => {
    const onPdfSourceChange = vi.fn();
    const props = (): DoodleGoProps => ({ pdf: pdfMode({ worker: "/w.mjs", initialViewMode: "single" }), onPdfSourceChange });
    await show(props());
    expect([modes(), one(".dg-state-title").textContent, pdfjs.options.workerSrc]).toEqual([["PDF"], "No PDF open", undefined]);
    const file = new File(["%PDF"], "mine.pdf");
    const input = one<HTMLInputElement>("input.dg-file");
    Object.defineProperty(input, "files", { value: [file] });
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await wait();
    expect(onPdfSourceChange).toHaveBeenCalledExactlyOnceWith(file);
    // The rest of `pdfMode()` has come to the desk
    expect([pdfjs.options.workerSrc, api().controller.pdf!.viewMode]).toEqual(["/w.mjs", "single"]);
    expect(one('.dg-bar [aria-label="Pages"]').textContent).toContain("of 3");
    await add("p1", "1");
    await click(text("Text"));
    expect([modes(), all(".dg-sheet-frame").length, api().controller.pdf, cards()]).toEqual([["Text"], 1, null, []]);
    await show(props());
    await click(text("PDF"));
    expect(pdfjs.opened).toEqual([file, file]);
    expect([api().controller.pdf!.source, cards()]).toEqual([file, ["p1"]]);
  });

  it("asks a host that holds the file", async () => {
    const onPdfSourceChange = vi.fn<(source: StudioPdfSource) => void>();
    const pdf = pdfMode({ worker: "/w.mjs" });
    await show({ pdf, pdfSource: null, onPdfSourceChange });
    act(() => api().loadPdf("/b.pdf"));
    await wait();
    expect([onPdfSourceChange.mock.calls, api().controller.pdf!.status]).toEqual([[["/b.pdf"]], "empty"]);
    await show({ pdf, pdfSource: "/b.pdf", onPdfSourceChange });
    expect(api().controller.pdf).toMatchObject({ status: "ready", source: "/b.pdf" });
  });

  it("does from the ref what its controls do", async () => {
    const onDocumentChange = vi.fn();
    await show({ pdf: pdfMode({ worker: "/w.mjs", initialViewMode: "single" }), defaultMode: "text", onDocumentChange });
    const kept = api();
    const picker = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    act(() => kept.openPdfPicker());
    expect(picker).toHaveBeenCalledOnce();
    act(() => kept.openPdfPicker());
    expect([picker.mock.calls.length, kept.controller.mode]).toEqual([2, "pdf"]);
    act(() => kept.controller.setMode("text"));
    act(() => kept.loadPdf("/a.pdf"));
    await wait();
    // The object a host got at first is the studio of now
    expect(studio.current).toBe(kept);
    expect([kept.controller.mode, kept.controller.pdf!.status, kept.getDocument()]).toEqual(["pdf", "ready", kept.getDocument("pdf")]);
    act(() => kept.goToPage(3));
    expect(kept.controller.pdf!.page).toBe(3);

    await add("c", "3");
    expect(onDocumentChange).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "pdf" }));
    act(() => void kept.undo());
    expect(kept.getDocument()!.getShape("c")).toBeUndefined();
    act(() => void kept.redo());
    const saved = kept.exportJSON();
    act(() => void kept.clear());
    expect(kept.getDocument()!.getShape("c")).toBeUndefined();
    act(() => void kept.importJSON(saved));
    expect(kept.getDocument()!.getShape("c")).toBeDefined();
    expect((await kept.exportPage("svg")).type).toBe("image/svg+xml");
    expect(JSON.parse(kept.exportJSON("text")).pages[0].shapes).toEqual([]);

    act(() => kept.focus("find"));
    await wait();
    expect(document.activeElement).toBe(one(".dg-find-input"));
    act(() => kept.focus());
    expect(document.activeElement).toBe(one('[aria-label="PDF pages"]'));
    act(() => {
      kept.controller.setMarginsTab("data");
      kept.controller.setMarginsOpen(false);
    });
    act(() => kept.focus("margins"));
    expect(document.activeElement).toBe(one('[aria-label="Search marks"]'));
    expect(grid().dgMargins).toBe("open");
  });

  it("frames a mark that is located, from the ref and from its card, for a moment", async () => {
    await show({ pdf: pdfMode({ worker: "/w.mjs", initialViewMode: "single" }), defaultPdfSource: "/a.pdf" });
    await add("far", "2");
    let found: boolean[] = [];
    act(() => void (found = [api().locate("gone"), api().locate("far", "1"), api().locate("far")]));
    await wait();
    expect([found, api().controller.pdf!.page]).toEqual([[false, false, true], 2]);
    const frame = one('[data-dg-page-number="2"] .dg-locate');
    expect(frame.style.width).toBe(`${60 * api().controller.pdf!.scale}px`);
    await click(text("Text"));
    expect(all(".dg-locate")).toEqual([]);
    await add("near", "main", 100);
    vi.useFakeTimers();
    act(() => one('[data-dg-mark-id="near"] [aria-label="Locate"]').click());
    const { left, top, width, height } = one(".dg-paper .dg-locate").style;
    expect([left, top, width, height]).toEqual(["20px", "100px", "60px", "20px"]);
    act(() => void vi.advanceTimersByTime(2000));
    vi.useRealTimers();
    expect(all(".dg-locate")).toEqual([]);
  });

  it("reads the words under a mark from the page, and from the file where the page is not on screen", async () => {
    await show({ pdf: pdfMode({ worker: "/w.mjs", initialViewMode: "single" }), defaultPdfSource: "/a.pdf" });
    act(() => void api().controller.doc.transact("Draw", (tx) => tx.add("3", createRect({ id: "far", x: 0, y: 90, width: 300, height: 30 }))));
    await wait(80);
    expect(pdfjs.reads).toContain(3);
    expect(one('[data-dg-mark-id="far"] .dg-quote').textContent).toBe("Line of 3");
  });
});

describe("the margins", () => {
  it("are open where there is room for them, until somebody says", async () => {
    await show();
    const seen = [1400, 1200, 860, 859, 390].map((width) => (resize(width), [one(".dg-shell").dataset.dgTier, grid().dgMargins].join()));
    expect(seen).toEqual(["xl,open", "lg,open", "md,open", "sm,closed", "xs,closed"]);
    await click(named("Margins, 0"));
    expect([grid().dgMargins, api().controller.marginsOpen]).toEqual(["open", true]);
    await show({ marginsOpen: false });
    resize(1400);
    expect(grid().dgMargins).toBe("closed");
  });

  it("give the focus back to their button when they close with it, and take none otherwise", async () => {
    await show();
    await add("a");
    act(() => one('[data-dg-mark-id="a"]').focus());
    await click(named("Close margins"));
    expect(document.activeElement).toBe(named("Margins, 1"));
    await click(named("Margins, 1"));
    act(() => one(".dg-scroll").focus());
    act(() => api().controller.setMarginsOpen(false));
    expect(document.activeElement).toBe(one(".dg-scroll"));
  });

  it("scroll to the card of a mark that is selected, and nothing else does", async () => {
    await show();
    await add("a");
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = this.dataset.dgMarkId ? 1000 : 0;
      return { left: 0, top, width: size.width, height: this.dataset.dgMarkId ? 80 : size.height } as DOMRect;
    });
    scrollTo.mockClear();
    act(() => void api().controller.doc.select(["a"]));
    expect(scrollTo.mock.contexts).toEqual([one(".dg-stream")]);
    expect(scrollTo.mock.calls).toEqual([[{ top: 1000 + 80 - 900 + 8, behavior: "smooth" }]]);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    act(() => void api().controller.doc.clearSelection());
    act(() => void api().controller.doc.select(["a"]));
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "auto" }));
  });

  it("are as wide as they are dragged", async () => {
    await show();
    const width = (): string => one(".dg-grid").style.getPropertyValue("--dg-margins-size");
    expect(width()).toBe("356px");
    act(() => one(".dg-resizer").focus());
    key("Home");
    expect(width()).toBe("260px");
    const pointer = (type: string): void => act(() => void one(".dg-resizer").dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 })));
    pointer("pointerdown");
    expect(grid().dgResizing).toBe("true");
    pointer("pointerup");
    expect(grid().dgResizing).toBeUndefined();
  });

  it("have a line to the selected mark, beside the page only", async () => {
    await show();
    await add("a");
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const inMargins = !!this.closest(".dg-margins");
      return { left: inMargins ? 1000 : 0, top: 0, width: inMargins ? 400 : this.matches(".dg-scroll") ? 1000 : size.width, height: size.height } as DOMRect;
    });
    const leader = one(".dg-leader") as unknown as SVGElement;
    expect(leader.dataset.dgOpen).toBe("false");
    act(() => void api().controller.doc.select(["a"]));
    await wait();
    expect(leader.dataset.dgOpen).toBe("true");
    // From the right edge of the mark
    expect(leader.querySelector("path")!.getAttribute("d")).toMatch(/^M 80 50 H/);
    act(() => api().controller.setMarginsTab("data"));
    await wait();
    expect(leader.dataset.dgOpen).toBe("false");
  });
});

describe("keys", () => {
  it("are the studio's: tools, undo, Delete, and none of them twice", async () => {
    await show();
    await add("a");
    const desk = one(".dg-scroll");
    expect(key("r", desk)).toBe(true);
    expect(api().controller.tool).toBe("rect");
    act(() => void api().controller.doc.select(["a"]));
    key("ArrowRight", desk);
    expect(api().controller.doc.getShape("a")).toMatchObject({ x: 21 });
    key("Delete", desk);
    expect(cards()).toEqual([]);
  });

  it("closes with Escape what lies on top: the find bar, the margins over the page, then the selection", async () => {
    await show({ pdf: pdfMode({ worker: "/w.mjs" }), defaultPdfSource: "/a.pdf" });
    await add("a", "1");
    resize(700);
    act(() => {
      api().controller.doc.select(["a"]);
      api().controller.setMarginsOpen(true);
      api().controller.pdf!.setFindOpen(true);
    });
    await wait();
    const desk = one('[aria-label="PDF pages"]');
    const state = () => [api().controller.pdf!.find.isOpen, grid().dgMargins, api().controller.doc.getSelection().ids.length];
    expect(state()).toEqual([true, "open", 1]);
    const seen = [1, 2, 3].map(() => (key("Escape", desk), state()));
    expect(seen).toEqual([[false, "open", 1], [false, "closed", 1], [false, "closed", 0]]);
    expect(key("Escape", desk)).toBe(false);
    // Beside the page they are no layer over it
    resize(1400);
    act(() => api().controller.setMarginsOpen(true));
    expect([key("Escape", desk), grid().dgMargins]).toEqual([false, "open"]);
  });

  it("closes with Escape the popover of the studio it is pressed in, and of no other", async () => {
    await act(async () =>
      root.render(
        <>
          <div id="a">
            <DoodleGo defaultTool="rect" />
          </div>
          <div id="b">
            <DoodleGo defaultTool="rect" />
          </div>
        </>
      )
    );
    await wait();
    const isOpen = (id: string): boolean => one(`#${id} .dg-popover[aria-label="Stroke color"]`).dataset.dgOpen === "true";
    const well = (id: string): HTMLButtonElement => one<HTMLButtonElement>(`#${id} .dg-strip .dg-well[aria-label="Stroke color"]`);
    await click(well("a"));
    expect([isOpen("a"), isOpen("b")]).toEqual([true, false]);
    // (nothing is open in the other one, so there the key is the host's)
    expect(key("Escape", one("#b .dg-scroll"))).toBe(false);
    expect(isOpen("a")).toBe(true);
    await click(well("b"));
    expect([isOpen("a"), isOpen("b")]).toEqual([true, true]);
    expect(key("Escape", one("#b .dg-scroll"))).toBe(true);
    expect([isOpen("a"), isOpen("b")]).toEqual([true, false]);
    expect(key("Escape", one('#a .dg-popover[aria-label="Stroke color"] input'))).toBe(true);
    expect([isOpen("a"), isOpen("b")]).toEqual([false, false]);
  });
});

describe("what a host adds", () => {
  it("has a place in each part, and the studio in its hands", async () => {
    const onSelect = vi.fn();
    const Mode = (): React.ReactElement => <i>{useStudioContext().mode}</i>;
    await show({
      pdf: pdfMode(),
      title: "Not this",
      slots: {
        title: <b>Mine</b>,
        topbarStart: <Mode />,
        topbarEnd: ({ tier }) => <u>{tier.width}</u>,
        overflowMenuItems: ({ controller }) => [{ id: "share", label: `Share ${controller.mode}`, onSelect }],
        propertyStripEnd: <s>strip</s>,
        extraTabs: [{ id: "saved", label: "Saved", render: ({ controller }) => <p className="saved">{controller.marginsTab}</p> }],
        empty: ({ controller }) => <button onClick={() => controller.pdf!.load("/sample.pdf")}>Try a sample</button>,
        renderNote: ({ id }) => <em>note {id}</em>,
        renderActions: ({ id }, { controller }) => <button onClick={() => controller.doc.select([id])}>Assign</button>,
      },
    });
    expect([one(".dg-bar b").textContent, one(".dg-bar i").textContent, one(".dg-bar u").textContent, one(".dg-strip s").textContent]).toEqual(["Mine", "pdf", "xl", "strip"]);
    expect(all(".dg-title")).toEqual([]);
    await click(named("More"));
    await click(text("Share pdf"));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(all(".dg-state")).toEqual([]);
    await click(text("Try a sample"));
    expect(api().controller.pdf!.source).toBe("/sample.pdf");
    await add("a", "1");
    expect(one(".dg-card-note").textContent).toBe("note a");
    await click(text("Assign"));
    expect(api().controller.doc.getSelection().ids).toEqual(["a"]);
    await click(text("Saved"));
    expect(one(".saved").textContent).toBe("saved");
  });

  it("can have margins of its own, or none", async () => {
    await show({ slots: { margins: <aside className="dg-margins">Own</aside> } });
    expect([one(".dg-margins").textContent, all(".dg-resizer").length, grid().dgMargins]).toEqual(["Own", 0, "open"]);
    await show({ slots: { margins: null } });
    expect([all(".dg-margins, .dg-peek, .dg-bar [title='Margins']").length, grid().dgMargins]).toEqual([0, "closed"]);
    expect(MarginRail).toBeTypeOf("function");
  });

  it("hears in a toast what came of an export", async () => {
    await show();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }));
    const copy = async (): Promise<void> => {
      await click(text("Export", ".dg-bar"));
      await click(text("Copy JSON", '[aria-label="Export"]'));
    };
    const toast = one(".dg-toast");
    expect(toast.dataset.dgOpen).toBe("false");
    await copy();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(api().exportJSON());
    expect([toast.dataset.dgOpen, toast.dataset.dgTone, toast.getAttribute("role"), toast.querySelector("span")!.textContent]).toEqual(["true", "success", "status", "JSON copied"]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    writeText.mockRejectedValueOnce(new Error("denied"));
    await copy();
    expect([toast.dataset.dgTone, toast.getAttribute("role")]).toEqual(["error", "alert"]);
    await click(named("Dismiss notification"));
    expect(toast.dataset.dgOpen).toBe("false");
  });
});
