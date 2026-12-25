// @vitest-environment jsdom
/** The studio's bar, rail, strip and sheet over a real controller. jsdom has no layout: boxes are given where they count. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createLine, createRect, createText, createTextMarkup } from "@n-uf/doodl/shapes";
import type { AnnotationShape } from "@n-uf/doodl-react";
import { act, createRef, useLayoutEffect, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePdfMode } from "../../headless/__tests__/harness";
import { FOLIO_TOOL_SECTIONS } from "../../headless/palette";
import { StudioProvider, useStudioController } from "../../headless/studio-controller";
import { restyleSelection } from "../../headless/tool-properties";
import type { StudioController, StudioOptions, StudioPdfSlice } from "../../headless/types";
import { ArrangeControls } from "../arrange-controls";
import { PropertyStrip } from "../property-strip";
import { StudioBar, type StudioBarProps } from "../studio-bar";
import { TextDesk, type TextDeskProps } from "../text-desk";
import { ToolRail } from "../tool-rail";

let host: HTMLDivElement;
let root: Root;
let studio: StudioController;

type Shell = { readonly current: HTMLDivElement | null };
function Studio({ options, children }: { readonly options: StudioOptions; readonly children: (controller: StudioController, shellRef: Shell) => ReactNode }) {
  const controller = useStudioController(options);
  const shellRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    studio = controller;
  });
  return (
    <StudioProvider controller={controller}>
      <div className="dg-root" ref={shellRef}>
        {children(controller, shellRef)}
      </div>
    </StudioProvider>
  );
}
const render = (children: (controller: StudioController, shellRef: Shell) => ReactNode, options: StudioOptions = {}): void =>
  act(() => root.render(<Studio options={options}>{children}</Studio>));

const all = <T extends HTMLElement = HTMLButtonElement>(selector: string): T[] => [...host.querySelectorAll<T>(selector)];
const one = <T extends HTMLElement = HTMLButtonElement>(selector: string): T => {
  const [found, ...others] = all<T>(selector);
  if (!found || others.length) throw new Error(`${others.length + Number(!!found)} elements for ${selector}`);
  return found;
};
const named = <T extends HTMLElement = HTMLButtonElement>(name: string, inside = ""): T => one<T>(`${inside} [aria-label="${name}"]`);
const press = (element: HTMLElement): void => act(() => element.click());
const enter = (element: HTMLInputElement | HTMLSelectElement, value: string): void =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element) as object, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
const isOff = (element: HTMLElement): boolean => element.getAttribute("aria-disabled") === "true";
const add = (...shapes: AnnotationShape[]): void =>
  act(() => void studio.doc.transact("Add", (tx) => shapes.forEach((shape) => tx.add(studio.doc.pageIds[0]!, shape))));
const select = (...ids: string[]): void => act(() => void studio.doc.select(ids));
const rect = (id: string, x = 100): AnnotationShape => createRect({ id, x, y: 100, width: 60, height: 20, style: { fill: "none", stroke: "#2b5fa8", strokeWidth: 2 } });
const markup = (id: string): AnnotationShape => createTextMarkup({ id, kind: "highlight", text: "Every page", rects: [{ x: 10, y: 10, width: 50, height: 12 }], style: { fill: "#f5c82e", fillOpacity: 0.75 } });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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

describe("ArrangeControls", () => {
  const NAMES = ["Bring to front", "Bring forward", "Send backward", "Send to back", "Rotate left", "Rotate right"];

  it("has six buttons that arrange the selection, with a controller or that of the provider", () => {
    for (const isGiven of [true, false]) {
      render((controller) => <ArrangeControls controller={isGiven ? controller : undefined} />);
      expect(all(".dg-arrange > .dg-btn.dg-btn-icon").map((button) => button.getAttribute("aria-label"))).toEqual(NAMES);
      expect(all(".dg-arrange > button").every(isOff)).toBe(true);
    }
    add(rect("a"), rect("b", 300));
    select("a");
    expect(all(".dg-arrange > button").some(isOff)).toBe(false);
    press(named("Bring to front"));
    expect(studio.doc.getPageSnapshot("main").map(({ id }) => id)).toEqual(["b", "a"]);
    press(named("Rotate right"));
    expect(studio.doc.getShape("a")).toMatchObject({ rotation: Math.PI / 2 });
  });

  it("does nothing while it is disabled or the document is read-only", () => {
    const onArrange = vi.fn();
    render((controller) => <ArrangeControls controller={controller} onArrange={onArrange} disabled={false} />, { readOnly: true });
    expect(all(".dg-arrange > button").every(isOff)).toBe(true);
    press(named("Send to back"));
    act(() => root.render(<ArrangeControls onArrange={onArrange} disabled />));
    press(named("Send to back"));
    expect(onArrange).not.toHaveBeenCalled();
    act(() => root.render(<ArrangeControls onArrange={onArrange} />));
    press(named("Send to back"));
    expect(onArrange.mock.calls).toEqual([["sendToBack"]]);
  });
});

describe("ToolRail", () => {
  const tool = (name: string): HTMLButtonElement => one(`.dg-tool[aria-label="${name}"]`);
  const order = (): (string | undefined)[] => all(".dg-tool-section[role=group] > .dg-tool").map((button) => button.getAttribute("aria-label")!);
  const inkOf = (name: string): string => tool(name).style.getPropertyValue("--dg-tool-ink");

  it("has all fifteen tools in both modes, markup first for a PDF and shapes first for a drawing", () => {
    render((controller) => <ToolRail controller={controller} />, { pdf: fakePdfMode() });
    const inPdf = order();
    expect(new Set(inPdf).size).toBe(15);
    expect(inPdf.slice(0, 3)).toEqual(["Select", "Highlight", "Underline"]);
    const sections = all<HTMLElement>(".dg-tool-section");
    act(() => studio.setMode("text"));
    expect(order().slice(0, 3)).toEqual(["Select", "Rectangle", "Ellipse"]);
    expect([...order()].sort()).toEqual([...inPdf].sort());
    // (the same elements at other places, so they can slide)
    expect(new Set(all<HTMLElement>(".dg-tool-section"))).toEqual(new Set(sections));
    expect(all(".dg-tool-section[role=group]")).toHaveLength(FOLIO_TOOL_SECTIONS.text.length);
  });

  it("sets the tool, and shows its key and the ink it draws in", () => {
    render((controller) => <ToolRail controller={controller} />);
    expect(tool("Select").getAttribute("aria-pressed")).toBe("true");
    press(tool("Arrow"));
    expect(studio.tool).toBe("arrow");
    expect(all('.dg-tool[aria-pressed="true"]')).toEqual([tool("Arrow")]);
    expect(tool("Arrow").querySelector("kbd.dg-tool-key")!.textContent).toBe("A");
    expect(tool("Squiggly").querySelector("kbd")).toBeNull();
    for (const [name, id, paint] of [["Highlight", "text-highlight", "fill"], ["Highlighter", "highlighter", "fill"], ["Text", "text", "fill"], ["Pencil", "freehand", "stroke"], ["Rectangle", "rect", "stroke"], ["Squiggly", "text-squiggly", "stroke"]] as const) {
      expect(inkOf(name), name).toBe(studio.getToolStyle(id).style[paint]);
    }
    for (const name of ["Select", "Eraser", "Unmark"]) expect(inkOf(name), name).toBe("");
    act(() => void studio.setToolStyle("arrow", { stroke: "#176650" }));
    expect(inkOf("Arrow")).toBe("#176650");
  });

  it("has a switch for marking by touch, and one for its width", () => {
    render((controller) => <ToolRail controller={controller} />);
    const touch = one(".dg-tool-section.dg-touch-only > .dg-tool");
    expect(touch.getAttribute("aria-pressed")).toBe("false");
    press(touch);
    expect([studio.textTouch, touch.getAttribute("aria-pressed")]).toEqual([true, "true"]);
    const toggle = one(".dg-tool.dg-hide-md.dg-hide-low.dg-hide-coarse");
    expect([toggle.getAttribute("aria-expanded"), toggle.getAttribute("aria-label")]).toEqual(["false", "Expand tools"]);
    press(toggle);
    expect([studio.toolRailExpanded, toggle.getAttribute("aria-expanded"), toggle.getAttribute("aria-label")]).toEqual([true, "true", "Collapse tools"]);
  });

  it("slides its sections to their new places, unless motion is reduced", () => {
    const animate = vi.fn();
    const proto = HTMLElement.prototype as { animate?: unknown };
    proto.animate = animate;
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      return [...(this.parentElement?.children ?? [])].indexOf(this) * 100;
    });
    try {
      render((controller) => <ToolRail controller={controller} />, { pdf: fakePdfMode() });
      expect(animate).not.toHaveBeenCalled();
      act(() => studio.setMode("text"));
      // (markup and shapes changed places, and the others stayed)
      expect(animate.mock.calls.map(([[from]]) => (from as { transform: string }).transform).sort()).toEqual(["translateY(-200px)", "translateY(200px)"]);
      vi.stubGlobal("matchMedia", () => ({ matches: true }));
      act(() => studio.setMode("pdf"));
      expect(animate).toHaveBeenCalledTimes(2);
    } finally {
      delete proto.animate;
    }
  });
});

describe("PropertyStrip", () => {
  const strip = (options?: StudioOptions): void => render((controller, shellRef) => <PropertyStrip controller={controller} shellRef={shellRef} endSlot={<i className="dg-end" />} />, options);
  const context = (): string => one<HTMLElement>(".dg-context").textContent!;

  it("sets what the tool draws next, and with a selection the marks alone", () => {
    strip({ defaultTool: "rect" });
    expect(context()).toBe("Rectangle");
    press(named("Rubric", '.dg-strip [aria-label="Stroke"]'));
    expect(studio.getToolStyle("rect").style.stroke).toBe("#b3322b");
    add(rect("a"), rect("b", 300));
    select("a");
    expect(context()).toBe("1 mark");
    select("a", "b");
    expect(context()).toBe("2 marks");
    expect(all(".dg-strip .dg-arrange")).toHaveLength(1);
    press(named("Verdigris", '.dg-strip [aria-label="Stroke"]'));
    expect(["a", "b"].map((id) => studio.doc.getShape(id)!.style.stroke)).toEqual(["#176650", "#176650"]);
    expect(studio.getToolStyle("rect").style.stroke).toBe("#b3322b");
    act(() => void studio.undo());
    expect(studio.doc.getShape("b")!.style.stroke).toBe("#2b5fa8");
    expect(all(".dg-strip > .dg-end")).toHaveLength(1);
  });

  it("shows the controls the tool has", () => {
    strip({ defaultTool: "select" });
    expect(all(".dg-strip > .dg-group")).toHaveLength(0);
    act(() => studio.setTool("text-highlight"));
    expect(all('.dg-strip [aria-label="Fill"] .dg-swatches > .dg-swatch').map((swatch) => swatch.title)).toEqual(["Marigold", "Rose", "Leaf", "Sky", "Apricot", "Chalk"]);
    expect(all(".dg-strip .dg-dot-none")).toHaveLength(0);
    act(() => studio.setTool("freehand"));
    expect(all('.dg-strip [aria-label="Fill"], .dg-strip [aria-label="Fill opacity"]')).toHaveLength(0);
    expect(one('.dg-strip [aria-label="Stroke"]').querySelectorAll(".dg-swatches > .dg-swatch")).toHaveLength(6);
    act(() => studio.setTool("text"));
    enter(one<HTMLSelectElement>(".dg-strip select.dg-field"), "system-ui,sans-serif");
    const size = one<HTMLInputElement>('.dg-strip input[type="number"].dg-field');
    expect([size.min, size.max]).toEqual(["10", "48"]);
    enter(size, "2");
    expect(studio.getToolStyle("text").textStyle.fontSize).toBe(13);
    enter(size, "24");
    expect(studio.getToolStyle("text").textStyle).toMatchObject({ fontFamily: "system-ui,sans-serif", fontSize: 24 });
  });

  it("does not take away the last colour of a closed shape", () => {
    strip({ defaultTool: "ellipse" });
    const noFill = (): HTMLButtonElement => named("No fill", ".dg-strip");
    const noStroke = (): HTMLButtonElement => named("No stroke", ".dg-strip");
    // (an ellipse begins without a fill)
    expect([noFill().getAttribute("aria-pressed"), isOff(noFill()), isOff(noStroke())]).toEqual(["true", false, true]);
    const { stroke } = studio.getToolStyle("ellipse").style;
    press(noStroke());
    expect(studio.getToolStyle("ellipse").style.stroke).toBe(stroke);
    press(named("Violet", '.dg-strip [aria-label="Fill"]'));
    expect(isOff(noStroke())).toBe(false);
    press(noStroke());
    expect(studio.getToolStyle("ellipse").style).toMatchObject({ fill: "#6a4a9c", stroke: "none" });
    expect(isOff(noFill())).toBe(true);
    press(noFill());
    expect(studio.getToolStyle("ellipse").style.fill).toBe("#6a4a9c");
  });

  it("makes one step of undo of a slider that is dragged", () => {
    strip();
    add(rect("a"));
    select("a");
    const width = named<HTMLInputElement>("Stroke width");
    expect([width.min, width.max, width.step, width.className]).toEqual(["1", "12", "0.5", "dg-range"]);
    for (const value of ["4", "6.5", "8"]) enter(width, value);
    expect(studio.doc.getShape("a")!.style.strokeWidth).toBe(8);
    expect(width.nextElementSibling!.textContent).toBe("8px");
    act(() => void studio.undo());
    expect(studio.doc.getShape("a")!.style.strokeWidth).toBe(2);
    select("a");
    press(named("Sepia", '.dg-strip [aria-label="Fill"]'));
    for (const value of ["0.3", "0.5"]) enter(named<HTMLInputElement>("Fill opacity"), value);
    expect(named("Fill opacity").nextElementSibling!.textContent).toBe("50%");
    act(() => void studio.undo());
    expect(studio.doc.getShape("a")!.style).toMatchObject({ fill: "#7a5230" });
    expect(studio.doc.getShape("a")!.style.fillOpacity).not.toBe(0.3);
  });

  describe("a gesture is one step of undo", () => {
    const pointer = (target: EventTarget, type: string, pointerId = 1): void => act(() => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId })));
    const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
    const undo = (): boolean => {
      let isDone = false;
      act(() => void (isDone = studio.undo()));
      return isDone;
    };
    const styleOf = (id = "a") => studio.doc.getShape(id)!.style;
    const start = (): void => {
      strip();
      act(() => void studio.doc.transact("Load", (tx) => tx.add("main", rect("a")), { recordHistory: false }));
      select("a");
    };
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("however long the pointer rests", () => {
      start();
      const width = named<HTMLInputElement>("Stroke width");
      pointer(width, "pointerdown");
      enter(width, "4");
      pass(1500);
      enter(width, "6");
      pass(1500);
      enter(width, "9");
      pointer(width, "pointerup");
      expect(styleOf().strokeWidth).toBe(9);
      expect(undo()).toBe(true);
      expect(styleOf().strokeWidth).toBe(2);
      expect(undo()).toBe(false);
      act(() => void studio.redo());
      expect(styleOf().strokeWidth).toBe(9);
    });

    it.each([
      ["on the control", (width: HTMLElement) => pointer(width, "pointerup")],
      ["beside it", () => pointer(document.body, "pointerup")],
      ["by the browser", () => pointer(document.body, "pointercancel")],
    ])("and the next one is another, however soon it comes: ended %s", (_where, release) => {
      start();
      const width = named<HTMLInputElement>("Stroke width");
      for (const values of [["4", "5"], ["7", "8"]]) {
        pointer(width, "pointerdown");
        for (const value of values) enter(width, value);
        release(width);
        pass(100);
      }
      expect(undo()).toBe(true);
      expect(styleOf().strokeWidth).toBe(5);
      expect(undo()).toBe(true);
      expect(styleOf().strokeWidth).toBe(2);
      expect(undo()).toBe(false);
    });

    it("which another finger does not end, and a change by somebody else does", () => {
      start();
      const opacity = (): HTMLInputElement => named<HTMLInputElement>("Fill opacity");
      pointer(opacity(), "pointerdown");
      enter(opacity(), "0.5");
      pointer(document.body, "pointerup", 2);
      pass(1500);
      enter(opacity(), "0.6");
      act(() => void studio.doc.transact("Move", (tx) => tx.update("a", { x: 5 } as Partial<AnnotationShape>), { origin: "user" }));
      pass(1500);
      enter(opacity(), "0.7");
      expect([undo(), styleOf().fillOpacity]).toEqual([true, 0.6]);
      expect([undo(), undo(), undo()]).toEqual([true, true, false]);
      expect(styleOf()).toEqual(rect("a").style);
    });

    it("for a colour of one's own and a font size too, until the field is left", () => {
      start();
      const color = named<HTMLInputElement>("Custom stroke color");
      const visit = (field: HTMLInputElement, ...values: string[]): void => {
        act(() => field.focus());
        for (const value of values) {
          enter(field, value);
          pass(1000);
        }
        act(() => field.blur());
      };
      visit(color, "#111111", "#222222");
      visit(color, "#333333", "#444444");
      expect([undo(), styleOf().stroke, undo(), styleOf().stroke, undo()]).toEqual([true, "#222222", true, "#2b5fa8", false]);

      act(() => void studio.doc.transact("Load", (tx) => tx.add("main", createText({ id: "t", x: 1, y: 1, text: "Note", fontSize: 12, fontFamily: "serif" })), { recordHistory: false }));
      select("t");
      const size = (): HTMLInputElement => named<HTMLInputElement>("Font size");
      // (what is too large is put right when the field is left, in the same step)
      visit(size(), "14", "20", "99");
      expect(studio.doc.getShape("t")).toMatchObject({ fontSize: 48 });
      visit(size(), "30");
      expect(undo()).toBe(true);
      expect(studio.doc.getShape("t")).toMatchObject({ fontSize: 48 });
      expect(undo()).toBe(true);
      expect(studio.doc.getShape("t")).toMatchObject({ fontSize: 12 });
    });

    it("and is none in a document that became read-only under it", () => {
      start();
      const width = named<HTMLInputElement>("Stroke width");
      pointer(width, "pointerdown");
      enter(width, "4");
      act(() => studio.doc.setReadOnly(true));
      expect(restyleSelection(studio.doc, { strokeWidth: 9 }, "strokeWidth")).toBe(false);
      expect(styleOf().strokeWidth).toBe(4);
    });
  });

  it("opens the colours from the well, and closes them with the tool", () => {
    strip({ defaultTool: "rect" });
    const popover = one<HTMLDivElement>('.dg-popover[aria-label="Stroke color"]');
    expect(popover.dataset.dgOpen).toBe("false");
    press(named("Stroke color", ".dg-strip"));
    expect(popover.dataset.dgOpen).toBe("true");
    expect(popover.querySelectorAll(".dg-swatch-grid > .dg-swatch")).toHaveLength(7);
    enter(popover.querySelector<HTMLInputElement>('input[type="color"].dg-color')!, "#123456");
    expect(studio.getToolStyle("rect").style.stroke).toBe("#123456");
    act(() => studio.setTool("select"));
    expect(popover.dataset.dgOpen).toBe("false");
    act(() => studio.setTool("rect"));
    expect(popover.dataset.dgOpen).toBe("false");
  });

  it("arranges from the strip, or from one button where there is no room for six", () => {
    strip();
    const popover = one<HTMLDivElement>('.dg-popover[aria-label="Arrange"]');
    expect(all('.dg-strip [aria-label="Arrange"]')).toHaveLength(0);
    add(rect("a"), rect("b", 300));
    select("a");
    const group = (inside: string): string => one<HTMLElement>(inside).closest<HTMLElement>(".dg-group")!.className;
    expect([group(".dg-strip .dg-arrange"), group('.dg-strip button[aria-label="Arrange"]')]).toEqual(["dg-group dg-hide-md dg-hide-short", "dg-group dg-only-md"]);
    press(one('.dg-strip button[aria-label="Arrange"]'));
    expect(popover.dataset.dgOpen).toBe("true");
    press(named("Bring to front", '.dg-popover[aria-label="Arrange"]'));
    expect(studio.doc.getSnapshot().pages.get("main")!.map(({ id }) => id)).toEqual(["b", "a"]);
    // (one presses these more than once)
    expect(popover.dataset.dgOpen).toBe("true");
    act(() => studio.doc.clearSelection({ origin: "user" }));
    expect(popover.dataset.dgOpen).toBe("false");
  });

  it("closes the compact Arrange popover when the shell resizes out of the compact tier", () => {
    const observers: Array<(entries: unknown[]) => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: (entries: unknown[]) => void) {
          observers.push(cb);
        }
        observe() {}
        disconnect() {}
      }
    );
    strip();
    add(rect("a"));
    select("a");
    const popover = one<HTMLDivElement>('.dg-popover[aria-label="Arrange"]');
    press(one('.dg-strip button[aria-label="Arrange"]'));
    expect(popover.dataset.dgOpen).toBe("true");
    const notify = (inlineSize: number, blockSize: number): void =>
      act(() => observers.forEach((cb) => cb([{ contentBoxSize: [{ inlineSize, blockSize }] }])));
    // Still compact (narrow or short): stays open
    notify(720, 600);
    expect(popover.dataset.dgOpen).toBe("true");
    notify(960, 400);
    expect(popover.dataset.dgOpen).toBe("true");
    // Wide and regular height: inline Arrange controls appear, so the compact popover closes
    notify(900, 600);
    expect(popover.dataset.dgOpen).toBe("false");
  });

  it("sets the marker's look, unless the host paints the highlights", () => {
    const markerButton = (): HTMLButtonElement | undefined => all(".dg-strip .dg-btn").find((button) => button.textContent === "Marker look");
    const options: StudioOptions = { defaultTool: "text-highlight" };
    strip(options);
    press(markerButton()!);
    expect(markerButton()!.getAttribute("aria-expanded")).toBe("true");
    const look = one<HTMLElement>(".dg-marker-look");
    expect(look.closest<HTMLElement>(".dg-popover")!.dataset.dgOpen).toBe("true");
    enter(look.querySelector("input")!, "4");
    expect(studio.markerSettings.waveAmplitude).toBe(4);
    press(look.querySelector("button")!);
    expect(studio.markerSettings.waveAmplitude).toBe(1.5);
    strip({ ...options, renderConfig: {} });
    expect(studio.showMarkerControls).toBe(false);
    expect(markerButton()).toBeUndefined();
    expect(all(".dg-marker-look")).toHaveLength(0);
  });
});

describe("StudioBar", () => {
  const bar = (props: Partial<StudioBarProps> = {}, options?: StudioOptions): void =>
    render((controller, shellRef) => <StudioBar controller={controller} shellRef={shellRef} isMarginsOpen={controller.marginsOpen ?? false} markCount={7} {...props} />, options);
  const item = (label: string): HTMLButtonElement => {
    const found = all('.dg-popover[data-dg-open="true"] .dg-menu-item').filter((button) => button.textContent === label);
    expect(found, label).toHaveLength(1);
    return found[0]!;
  };
  const slice = (changes: Partial<StudioPdfSlice> = {}): StudioPdfSlice => ({
    source: "/a.pdf",
    status: "ready",
    error: null,
    page: 1,
    pageCount: 3,
    viewMode: "scroll",
    scale: 1.25,
    fitMode: "width",
    isFitActive: true,
    find: { isOpen: false, query: "", matchCount: 0, activeMatch: 0, matchCase: false },
    load: vi.fn(),
    openPicker: vi.fn(),
    goToPage: vi.fn(),
    setViewMode: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    resetZoom: vi.fn(),
    cycleFit: vi.fn(),
    setFindOpen: vi.fn(),
    ...changes,
  });

  it("switches the mode, where there is more than one", () => {
    bar();
    const onModeChange = vi.fn();
    expect(one<HTMLElement>(".dg-title").textContent).toBe("Untitled");
    expect(all(".dg-bar .dg-seg")).toHaveLength(0);
    bar({ titleSlot: <b className="dg-own">Mine</b>, pdfControls: <i className="dg-pages" /> }, { mode: "pdf", pdf: fakePdfMode(), onModeChange });
    expect([all(".dg-title").length, one(".dg-own").textContent]).toEqual([0, "Mine"]);
    expect(all(".dg-bar-center > .dg-pages")).toHaveLength(1);
    press(all(".dg-bar .dg-seg-item").find((button) => button.textContent === "Text")!);
    expect(onModeChange.mock.calls).toEqual([["text"]]);
    bar({ pdfControls: <i className="dg-pages" /> }, { mode: "text", pdf: fakePdfMode() });
    expect(all(".dg-bar-center > .dg-pages")).toHaveLength(0);
  });

  it("leaves the controls of a PDF to the menu where there is no room for them", () => {
    bar({ pdfControls: <i className="dg-pages" /> }, { mode: "pdf", pdf: fakePdfMode() });
    const center = one<HTMLElement>(".dg-bar-center");
    expect(["dg-hide-md", "dg-hide-short"].filter((name) => !center.classList.contains(name))).toEqual([]);
    // (that the end stays at the right without the centre is a rule of styles.css)
    expect(one<HTMLElement>(".dg-bar-end").hasAttribute("style")).toBe(false);
    act(() => studio.setPdfSlice(slice()));
    expect(all<HTMLElement>('.dg-menu [role="group"]').map((group) => group.getAttribute("aria-label"))).toEqual(["Page", "View", "Zoom", "Fit"]);
  });

  it("has Open PDF before the history, so that nothing after it moves with the mode", () => {
    const names = (): string[] => [...one<HTMLElement>(".dg-bar-end").children].map((child) => child.getAttribute("aria-label") ?? child.textContent!);
    bar({}, { pdf: fakePdfMode() });
    act(() => studio.setPdfSlice(slice()));
    const inPdf = names();
    expect(inPdf.slice(0, 3)).toEqual(["Find", "Open PDF", "History"]);
    act(() => {
      studio.setMode("text");
      studio.setPdfSlice(null);
    });
    expect(names()).toEqual(inPdf.slice(2));
  });

  it("opens no other PDF while it is read-only, from the bar or the menu", () => {
    const pdf = slice();
    const openPdf = (): HTMLButtonElement[] => [...all(".dg-bar-end > .dg-btn"), ...all(".dg-menu-item")].filter((button) => button.textContent === "Open PDF");
    bar({}, { pdf: fakePdfMode(), readOnly: true });
    act(() => studio.setPdfSlice(pdf));
    expect(openPdf().map((button) => button.getAttribute("aria-disabled"))).toEqual(["true", "true"]);
    openPdf().forEach(press);
    expect(pdf.openPicker).not.toHaveBeenCalled();
    bar({}, { pdf: fakePdfMode(), readOnly: false });
    expect(openPdf().some(isOff)).toBe(false);
    openPdf().forEach(press);
    expect(pdf.openPicker).toHaveBeenCalledTimes(2);
  });

  it("undoes and redoes, and does neither to a read-only document", () => {
    bar();
    expect([isOff(named("Undo")), isOff(named("Redo"))]).toEqual([true, true]);
    add(rect("a"));
    press(named("Undo"));
    expect(studio.doc.getShape("a")).toBeFalsy();
    press(named("Redo"));
    expect(studio.doc.getShape("a")).toBeTruthy();
    add(rect("b"));
    act(() => void studio.undo());
    bar({}, { readOnly: true });
    expect(studio.history).toMatchObject({ canUndo: true, canRedo: true });
    expect([isOff(named("Undo")), isOff(named("Redo"))]).toEqual([true, true]);
    const clear = all(".dg-bar .dg-btn").find((button) => button.textContent === "Clear")!;
    expect(isOff(clear)).toBe(true);
    for (const button of [named("Undo"), named("Redo"), clear]) press(button);
    expect(studio.doc.getPageSnapshot("main").map(({ id }) => id)).toEqual(["a"]);
  });

  it("goes round the themes, and toggles the margins with their count", () => {
    bar({}, { defaultTheme: "light" });
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      press(one('.dg-bar [aria-label^="Theme"]'));
      seen.push(studio.theme);
    }
    expect(seen).toEqual(["dark", "system", "light"]);
    const margins = one(".dg-bar .dg-btn-outline");
    expect([margins.getAttribute("aria-pressed"), margins.querySelector(".dg-count")!.textContent]).toEqual(["false", "7"]);
    press(margins);
    expect([studio.marginsOpen, margins.getAttribute("aria-pressed")]).toEqual([true, "true"]);
  });

  it("exports, and says how it went", async () => {
    const onNotify = vi.fn();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }));
    bar({ onNotify });
    const trigger = all(".dg-bar .dg-btn").find((button) => button.textContent === "Export")!;
    const openExport = (): void => {
      act(() => trigger.focus());
      press(trigger);
    };
    openExport();
    expect(document.activeElement).toBe(item("Copy JSON"));
    await act(async () => item("Copy JSON").click());
    expect(writeText).toHaveBeenCalledWith(studio.exportJSON());
    expect(onNotify).toHaveBeenLastCalledWith("JSON copied");
    expect([trigger.getAttribute("aria-expanded"), document.activeElement]).toEqual(["false", trigger]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    writeText.mockRejectedValueOnce(new Error("denied"));
    openExport();
    await act(async () => item("Copy JSON").click());
    expect(onNotify).toHaveBeenLastCalledWith("Could not copy the JSON", "error");
  });

  it("has the rest in a menu, the host's items last", () => {
    const onSelect = vi.fn();
    const pdf = slice();
    bar({ overflowMenuItems: [{ id: "share", label: "Share", onSelect }, { id: "off", label: "Off", isDisabled: true, onSelect }] }, { pdf: fakePdfMode() });
    act(() => studio.setPdfSlice(pdf));
    press(named("Find", ".dg-bar"));
    expect(pdf.setFindOpen).toHaveBeenCalledWith(true);
    const more = named("More", ".dg-bar");
    // (a host's items are nowhere else, so the button does not go on a wide studio)
    expect(more.className).toBe("dg-btn dg-btn-icon");
    press(more);
    const menu = one<HTMLElement>('.dg-popover[role="menu"][data-dg-open="true"]');
    const labels = [...menu.querySelectorAll(".dg-menu-item")].map((button) => button.textContent);
    expect(labels).toEqual(["Open PDF", "Copy JSON", "Download JSON", "Export SVG", "Export PNG", "Theme: system", "Clear", "Share", "Off"]);
    expect([...menu.querySelectorAll(".dg-menu-line")].map((line) => line.firstElementChild!.textContent)).toEqual(["Page 1 / 3", "View", "Zoom", "Fit"]);
    expect(isOff(named("Previous page"))).toBe(true);
    press(named("Previous page"));
    press(named("Next page"));
    expect(vi.mocked(pdf.goToPage).mock.calls).toEqual([[2]]);
    press(item("Off"));
    expect(onSelect).not.toHaveBeenCalled();
    const key = (name: string): void => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })));
    key("End");
    expect(document.activeElement).toBe(item("Off"));
    key("ArrowUp");
    expect(document.activeElement).toBe(item("Share"));
    press(item("Share"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(menu.dataset.dgOpen).toBe("false");
    bar({}, { pdf: fakePdfMode() });
    expect(named("More", ".dg-bar").className).toBe("dg-btn dg-btn-icon dg-only-lg");
  });
});

describe("TextDesk", () => {
  const desk = (props: Partial<TextDeskProps> = {}, options?: StudioOptions): void => render((controller) => <TextDesk controller={controller} {...props} />, options);
  const sheet = (): HTMLElement => one<HTMLElement>(".dg-paper.dg-sheet");
  const size = (): string[] => [sheet().style.width, sheet().style.minHeight];
  const corner = (name: string): HTMLButtonElement => one(`button.dg-corner[data-dg-corner="${name}"]`);
  const point = (target: Element, type: string, x: number, y: number, init: PointerEventInit = {}): boolean => {
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, clientX: x, clientY: y, ...init });
    act(() => void target.dispatchEvent(event));
    return !event.defaultPrevented;
  };
  /** The canvas comes once its box has a size. */
  const withLayout = (): void => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(680);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(840);
  };

  it("shows its own page of text, or the host's, under one canvas", () => {
    withLayout();
    const scrollRef = createRef<HTMLDivElement>();
    desk({ scrollRef });
    expect(scrollRef.current).toBe(one(".dg-desk > .dg-scroll"));
    expect(scrollRef.current!.dataset.dgOpen).toBe("true");
    expect(one(".dg-scroll > .dg-sheet-frame > .dg-paper.dg-sheet h2").textContent).toBe("Notes in the Margin");
    expect(all("canvas")).toHaveLength(1);
    expect(size()).toEqual(["680px", "840px"]);
    desk({ scrollRef, textContent: <p id="own">Mine</p>, isOpen: false, locatePulse: { key: 1, x: 10, y: 20, width: 30, height: 40 } });
    expect([one("#own").textContent, all("h2").length, one<HTMLElement>("#own").className]).toEqual(["Mine", 0, ""]);
    expect(scrollRef.current!.dataset.dgOpen).toBe("false");
    expect(one<HTMLElement>(".dg-sheet > .dg-locate").style).toMatchObject({ left: "10px", top: "20px", width: "30px", height: "40px" });
  });

  it("is sized by the arrow keys on a corner, forty at a time and between its limits", () => {
    desk();
    expect(all(".dg-corner").map((button) => button.dataset.dgCorner)).toEqual(["nw", "ne", "sw", "se"]);
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    const key = (name: string, on: string, init: KeyboardEventInit = {}): void =>
      act(() => void corner(on).dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init })));
    key("ArrowRight", "se");
    key("ArrowDown", "se", { shiftKey: true });
    expect(size()).toEqual(["720px", "920px"]);
    // (the corner goes where the arrow points)
    key("ArrowRight", "nw");
    key("ArrowDown", "nw");
    expect(size()).toEqual(["680px", "880px"]);
    for (let i = 0; i < 40; i++) key("ArrowLeft", "se", { shiftKey: true });
    for (let i = 0; i < 40; i++) key("ArrowDown", "se", { shiftKey: true });
    expect(size()).toEqual(["320px", "2400px"]);
    expect(heard).not.toHaveBeenCalled();
    window.removeEventListener("keydown", heard);
  });

  it("is sized by a drag, in its own pixels also where the page is scaled", () => {
    desk();
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(680);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(840);
    vi.spyOn(sheet(), "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 340, 420));
    const se = corner("se");
    const capture = vi.fn();
    se.setPointerCapture = capture;
    point(se, "pointerdown", 100, 100);
    expect(capture).toHaveBeenCalledWith(1);
    point(se, "pointermove", 105, 105);
    expect(size()).toEqual(["680px", "840px"]);
    point(se, "pointermove", 140, 80, { pointerId: 2 });
    expect(size()).toEqual(["680px", "840px"]);
    // (half the size: 41 pixels of the screen are 82 of the sheet)
    point(se, "pointermove", 141, 80);
    expect(size()).toEqual(["760px", "800px"]);
    point(se, "pointermove", 100, 80);
    expect(size()).toEqual(["680px", "800px"]);
    point(se, "pointerup", 100, 80);
    point(se, "pointermove", 300, 300);
    expect(size()).toEqual(["680px", "800px"]);
    point(corner("nw"), "pointerdown", 100, 100);
    point(corner("nw"), "pointermove", 80, 100);
    expect(size()).toEqual(["720px", "800px"]);
  });

  it("leaves a press beside the marks to the host's text, with the select tool and nothing selected", () => {
    withLayout();
    const onClick = vi.fn();
    const text = <button id="own" onClick={onClick}>Buy</button>;
    desk({ textContent: text });
    add(rect("a"));
    const layer = one<HTMLElement>("[data-doodl-layer]");
    const isPassing = (): boolean => layer.hasAttribute("inert");
    expect(isPassing()).toBe(true);
    // A mark under the pointer is the canvas's.
    point(one("#own"), "pointermove", 130, 100);
    expect(isPassing()).toBe(false);
    point(one("#own"), "pointermove", 400, 400);
    expect(isPassing()).toBe(true);
    // A finger has not moved before it presses: on the text it is the text's, and on a mark the canvas's.
    expect(point(one("#own"), "pointerdown", 400, 400, { pointerType: "touch" })).toBe(true);
    expect(isPassing()).toBe(true);
    expect(point(one("#own"), "pointerdown", 130, 100)).toBe(false);
    point(one("canvas"), "pointerup", 130, 100);
    expect(studio.doc.getSelection().ids).toEqual(["a"]);
    expect(isPassing()).toBe(false);
    act(() => void studio.doc.clearSelection());
    expect(isPassing()).toBe(true);
    act(() => studio.setTool("rect"));
    expect(isPassing()).toBe(false);
    act(() => studio.setTool("select"));
    expect(isPassing()).toBe(true);
    desk({ textContent: text, textPointerPassThrough: "never" });
    expect(isPassing()).toBe(false);
    desk({});
    expect(isPassing()).toBe(false);
  });
});

describe("what the blocks are made of", () => {
  const FILES = ["arrange-controls", "tool-rail", "property-strip", "studio-bar", "text-desk"];
  const sources = FILES.map((name) => ({ name, code: readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", `${name}.tsx`), "utf8") }));

  it("imports no PDF package and no stylesheet", () => {
    for (const { name, code } of sources) {
      expect(code.startsWith('"use client";'), name).toBe(true);
      const imports = [...code.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"']+)["']/g)].map(([, from]) => from!);
      expect(imports.length, name).toBeGreaterThan(2);
      for (const from of imports) expect(from, name).not.toMatch(/\.css$|pdf/i);
    }
  });

  it("has none of what the studio must not do in a host's page", () => {
    for (const { name, code } of sources) expect(code, name).not.toMatch(/position:\s*["']?fixed|outline:\s*["']?(?:none|0)|100d?vh|\balert\(|transitionend|\sdisabled=\{(?!disabled|readOnly \|\|)/);
  });

  it("gives every element of its own a dg- class", () => {
    render(
      (controller, shellRef) => (
        <>
          <StudioBar controller={controller} shellRef={shellRef} isMarginsOpen markCount={0} />
          <PropertyStrip controller={controller} shellRef={shellRef} />
          <ToolRail controller={controller} />
          <TextDesk controller={controller} />
        </>
      ),
      { defaultTool: "text", pdf: fakePdfMode(), defaultMode: "text" }
    );
    add(rect("a"), markup("m"), createLine({ id: "l", start: { x: 0, y: 0 }, end: { x: 9, y: 9 } }));
    select("a", "m", "l");
    const bare = all<HTMLElement>(".dg-root *").filter((element) => !/(^|\s)dg-/.test(element.getAttribute("class") ?? "") && !element.closest("svg, select, [style*='position: relative']:not([class])"));
    expect(bare.map((element) => element.outerHTML.slice(0, 80))).toEqual([]);
    expect(all("button").every((button) => button.type === "button" && !button.disabled)).toBe(true);
  });
});
