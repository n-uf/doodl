// @vitest-environment jsdom
/** The studio's state: what is the host's, what is its own, and what stays in the documents. */
import type { AnnotationShape } from "@n-uf/doodl-react";
import { createRect, organicMarker } from "@n-uf/doodl/shapes";
import { act, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getContainerTier, normalizeScaledDelta, useContainerTier } from "../container-tier";
import { useJsonDraft } from "../json-draft";
import { getDefaultToolStyle } from "../palette";
import { DEFAULT_MARKER_SETTINGS, StudioProvider, useStudioContext, useStudioController } from "../studio-controller";
import type { StudioController, StudioImportResult, StudioOptions } from "../types";
import { createPages, fakePdfMode, renderHook } from "./harness";

const rect = (id: string): AnnotationShape => createRect({ id, x: 1, y: 1, width: 9, height: 9 });
const file = (pages: Record<string, readonly string[]>): string =>
  JSON.stringify({ format: "doodl.state", version: 2, pages: Object.entries(pages).map(([id, ids]) => ({ id, shapes: ids.map(rect) })) });
const start = (options: StudioOptions = {}) => renderHook((given: StudioOptions) => useStudioController(given), options);

afterEach(() => vi.restoreAllMocks());

describe("useStudioController", () => {
  it("keeps both documents, and one tool with its own style in both", () => {
    const pdf = fakePdfMode();
    const hook = start({ pdf });
    const { doc, getDocument } = hook.now;
    expect([hook.now.mode, hook.now.modes, hook.now.tool]).toEqual(["pdf", ["pdf", "text"], "select"]);
    act(() => hook.now.setTool("arrow"));
    act(() => void hook.now.setToolStyle("arrow", { stroke: "#123456" }));
    act(() => void hook.now.setToolStyle("rect", { strokeWidth: 7 }));
    act(() => hook.now.setMode("text"));
    // A new `pdfMode()` with every render is the same part
    hook.render({ pdf: { ...pdf } });
    expect(hook.now.doc).toBe(getDocument("text"));
    expect(hook.now.getDocument("pdf")).toBe(doc);
    expect(hook.now.tool).toBe("arrow");
    expect(hook.now.doc.getSnapshot().style.stroke).toBe("#123456");
    act(() => hook.now.setTool("rect"));
    expect(doc.getSnapshot()).toMatchObject({ tool: "rect", style: { ...getDefaultToolStyle("rect"), strokeWidth: 7 } });
    expect(hook.now.setToolStyle("eraser", { stroke: "#fff" })).toBe(false);
    hook.unmount();
  });

  it("asks the host for what is the host's, and tells it of the rest", () => {
    const on = { onModeChange: vi.fn(), onToolChange: vi.fn(), onThemeChange: vi.fn(), onMarginsOpenChange: vi.fn() };
    const hook = start({ ...on, pdf: fakePdfMode(), tool: "rect", mode: "text" });
    act(() => {
      hook.now.setTool("line");
      hook.now.setMode("pdf");
      hook.now.setTheme("dark");
      hook.now.setTheme("dark");
      hook.now.setMarginsOpen(false);
    });
    expect([hook.now.tool, hook.now.mode, hook.now.theme, hook.now.marginsOpen]).toEqual(["rect", "text", "dark", false]);
    expect(Object.values(on).map((call) => call.mock.calls)).toEqual([[["pdf"]], [["line"]], [["dark"]], [[false]]]);
    hook.render({ ...on, pdf: fakePdfMode(), tool: "line", mode: "text" });
    expect(hook.now.doc.getSnapshot().tool).toBe("line");
    hook.unmount();
  });

  it("has the text mode alone without a PDF part", () => {
    const hook = start({ defaultMode: "pdf", defaultTool: "text" });
    expect([hook.now.mode, hook.now.modes, hook.now.getDocument("pdf"), hook.now.marginsOpen]).toEqual(["text", ["text"], null, null]);
    expect(hook.now.doc.getSnapshot().textStyle.fontSize).toBe(13);
    expect(hook.now.importJSON(file({ 1: [] }), { mode: "pdf" })).toMatchObject({ ok: false });
    hook.unmount();
  });

  it("shows the host's document, or begins with a saved drawing on its one sheet", () => {
    const textDocument = createPages(["main"]);
    textDocument.setTool("ellipse");
    const hosted = start({ textDocument });
    expect([hosted.now.doc, hosted.now.tool]).toEqual([textDocument, "ellipse"]);
    hosted.unmount();
    const saved = start({ defaultTextState: file({ a: ["x"], b: ["y"] }) });
    expect(saved.now.doc.getPageSnapshot("main").map(({ id }) => id)).toEqual(["x", "y"]);
    expect(saved.now.history.canUndo).toBe(false);
    saved.unmount();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = start({ defaultTextState: "{" });
    expect(broken.now.doc.getPageSnapshot("main")).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    broken.unmount();
  });

  it("paints with the marker it is given, whose look can be set, unless the host paints", () => {
    const markerRenderer = vi.fn((settings: StudioController["markerSettings"]) => ({ markupRenderer: organicMarker(settings) }));
    const hook = start({ markerRenderer });
    const { renderConfig, doc } = hook.now;
    expect(hook.now.showMarkerControls).toBe(true);
    expect(markerRenderer.mock.calls).toEqual([[DEFAULT_MARKER_SETTINGS]]);
    expect(renderConfig).toBe(markerRenderer.mock.results[0]!.value);
    expect(doc.renderConfig).toBe(renderConfig);
    act(() => hook.now.setMarkerSettings({ endTaper: 1 }));
    expect(hook.now.markerSettings).toEqual({ ...DEFAULT_MARKER_SETTINGS, endTaper: 1 });
    expect(markerRenderer).toHaveBeenLastCalledWith(hook.now.markerSettings);
    expect(hook.now.renderConfig).toBe(markerRenderer.mock.results[1]!.value);
    expect(doc.renderConfig).toBe(hook.now.renderConfig);
    act(() => hook.now.resetMarker());
    expect(hook.now.markerSettings).toEqual(DEFAULT_MARKER_SETTINGS);
    expect(markerRenderer).toHaveBeenCalledTimes(3);
    expect(markerRenderer).toHaveBeenLastCalledWith(DEFAULT_MARKER_SETTINGS);
    hook.unmount();

    markerRenderer.mockClear();
    const own = {};
    const hosted = start({ renderConfig: own, markerRenderer });
    act(() => hosted.now.setMarkerSettings({ endTaper: 1 }));
    expect([hosted.now.showMarkerControls, hosted.now.renderConfig === own, hosted.now.doc.renderConfig]).toEqual([false, true, {}]);
    expect(markerRenderer).not.toHaveBeenCalled();
    hosted.unmount();
  });

  it("paints crisp without a marker", () => {
    const hook = start();
    expect([hook.now.renderConfig, hook.now.doc.renderConfig, hook.now.showMarkerControls]).toEqual([{}, {}, true]);
    hook.unmount();
  });

  it("imports for a person with undo, and for the host without", () => {
    const onDocumentChange = vi.fn();
    const hook = start({ pdf: fakePdfMode(), onDocumentChange });
    act(() => void hook.now.importJSON(file({ 1: ["a"], 2: ["b"] })));
    expect(hook.now.history.canUndo).toBe(false);
    act(() => void hook.now.importJSON(file({ 3: ["c"] }), { recordHistory: true }));
    expect(hook.now.history.undoLabel).toBe("Import");
    expect(onDocumentChange).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "pdf", transaction: expect.objectContaining({ pageIds: expect.arrayContaining(["1", "2", "3"]) }) }));
    act(() => void hook.now.undo());
    expect(JSON.parse(hook.now.exportJSON()).pages.map(({ shapes }: { shapes: unknown[] }) => shapes.length)).toEqual([1, 1, 0]);
    hook.render({ pdf: fakePdfMode(), readOnly: true });
    hook.unmount();

    const fixed = start({ readOnly: true });
    expect(fixed.now.importJSON(file({ main: ["a"] }), { recordHistory: true })).toMatchObject({ ok: false });
    expect(fixed.now.importJSON(file({ main: ["a"] }))).toEqual({ ok: true, dropped: 0 });
    expect(fixed.now.clear()).toBe(false);
    fixed.unmount();
  });

  it("clears what a person may delete, and leaves what is not saved to an import", () => {
    const hook = start();
    const { doc } = hook.now;
    const add = (id: string, extra: Partial<AnnotationShape>): void => void doc.transact("Load", (tx) => tx.add("main", { ...rect(id), ...extra } as AnnotationShape), { recordHistory: false });
    add("mark", {});
    add("locked", { locked: true });
    add("pinned", { behavior: "pinned" });
    add("hit", { behavior: "backdrop" });
    act(() => void hook.now.clear());
    expect(doc.getPageSnapshot("main").map(({ id }) => id).sort()).toEqual(["hit", "locked", "pinned"]);
    act(() => void hook.now.importJSON(file({ main: ["new"] })));
    expect(doc.getPageSnapshot("main").map(({ id }) => id).sort()).toEqual(["hit", "new"]);
    hook.unmount();
  });

  it("turns to a mark, and says when it is not there", () => {
    const hook = start({ pdf: fakePdfMode() });
    act(() => void hook.now.importJSON(file({ 2: ["b"] })));
    let found: boolean[] = [];
    act(() => void (found = [hook.now.locate("b"), hook.now.locate("b", "1"), hook.now.locate("gone")]));
    expect(found).toEqual([true, false, false]);
    expect(hook.now.doc.getSnapshot()).toMatchObject({ activePageId: "2", selection: { ids: ["b"] } });
    hook.unmount();
  });

  it("is one object until something of it changes, and does not render for a shape", () => {
    const hook = start();
    const controller = hook.now;
    hook.render({});
    expect(hook.now).toBe(controller);
    act(() => void controller.doc.transact("Draw", (tx) => tx.add("main", rect("a")), { recordHistory: false }));
    expect(hook.now).toBe(controller);
    hook.unmount();
  });

  it("works on a server, in strict mode, and through its provider", () => {
    const seen: string[] = [];
    const Inside = (): null => {
      seen.push(useStudioContext().tool);
      return null;
    };
    const App = () => createElement(StudioProvider, { controller: useStudioController({ defaultTool: "line", pdf: fakePdfMode() }) }, createElement(Inside));
    renderToString(createElement(App));
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(StrictMode, null, createElement(App))));
    act(() => root.unmount());
    expect(new Set(seen)).toEqual(new Set(["line"]));
    expect(() => renderToString(createElement(Inside))).toThrow("StudioProvider");
  });
});

describe("useJsonDraft", () => {
  it("follows the document until somebody types, and then only on import or revert", () => {
    let result: StudioImportResult = { ok: false, error: "No JSON", dropped: 0 };
    const onImport = vi.fn(() => result);
    const hook = renderHook(({ json }: { json: string }) => useJsonDraft(json, onImport), { json: "1" });
    hook.render({ json: "2" });
    expect(hook.now).toMatchObject({ draft: "2", isDirty: false, error: null });
    act(() => hook.now.setDraft("mine"));
    hook.render({ json: "3" });
    act(() => void hook.now.commit());
    expect(hook.now).toMatchObject({ draft: "mine", isDirty: true, error: "No JSON" });
    result = { ok: true, dropped: 0 };
    act(() => void hook.now.commit());
    expect(onImport).toHaveBeenLastCalledWith("mine");
    expect(hook.now).toMatchObject({ draft: "3", isDirty: false, error: null });
    act(() => hook.now.setDraft("again"));
    act(() => hook.now.revert());
    expect(hook.now).toMatchObject({ draft: "3", isDirty: false });
    act(() => hook.now.setDraft("3"));
    expect(hook.now.isDirty).toBe(false);
    hook.unmount();
  });
});

describe("the studio's own size", () => {
  it("has the steps of the five target sizes, a breakpoint being above itself", () => {
    const at = (width: number, height: number): string => Object.values(getContainerTier(width, height)).join(" ");
    expect([at(1440, 900), at(1024, 768), at(720, 520), at(390, 844), at(844, 390)]).toEqual(["xl tall", "md tall", "sm regular", "xs tall", "sm short"]);
    expect([at(1320, 680), at(1180, 440), at(860, 439), at(560, 1), at(559, 1)]).toEqual(["xl tall", "lg regular", "md short", "sm short", "xs short"]);
  });

  it("is read from the observed content box, and stays while the studio is hidden", () => {
    let observe: (entries: unknown[]) => void = () => {};
    vi.stubGlobal("ResizeObserver", class { constructor(run: typeof observe) { observe = run; } observe() {} disconnect() {} });
    const element = document.createElement("div");
    const ref = { current: element };
    const hook = renderHook(() => useContainerTier(ref), {});
    const size = (inlineSize: number, blockSize: number): void => act(() => observe([{ contentBoxSize: [{ inlineSize, blockSize }] }]));
    size(390, 844);
    expect(hook.now).toEqual({ width: "xs", height: "tall" });
    const tier = hook.now;
    size(400, 800);
    size(0, 0);
    expect(hook.now).toBe(tier);
    hook.unmount();
    vi.unstubAllGlobals();
  });

  it("measures a drag in its own pixels where it is shown smaller", () => {
    const element = document.createElement("div");
    Object.defineProperties(element, { offsetWidth: { value: 400 }, offsetHeight: { value: 200 } });
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 50));
    expect(normalizeScaledDelta(element, 10, 10)).toEqual({ dx: 20, dy: 40 });
    expect(normalizeScaledDelta(document.createElement("div"), 10, 10)).toEqual({ dx: 10, dy: 10 });
  });
});
