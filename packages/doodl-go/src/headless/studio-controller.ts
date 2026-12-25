/**
 * The studio without its looks: two documents that live as long as it does, and all that its controls do to them.
 *
 * Shapes, selection, the tool, the styles and the undo are the documents' own and are read from them. What is kept here is
 * what a document has no place for: the mode, the panels, the marker's look, and the style each tool was used with last.
 */
import { resolveBehavior, type DocumentTransaction, type PageId, type RenderConfig, type ShapeId, type TextStyle } from "@n-uf/doodl";
import { annotationSchema, createAnnotationDocument, type AnnotationShape, type AnnotationToolId } from "@n-uf/doodl-react";
import { parseState, serializeState, type SerializedDocument } from "@n-uf/doodl/state";
import { createContext, createElement, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { applyArrangeAction } from "./arrange";
import { exportPage } from "./export-page";
import { getDefaultToolStyle } from "./palette";
import { changeToolStyle } from "./tool-properties";
import type { DoodleGoMode, StudioController, StudioDocument, StudioDocumentInit, StudioImportResult, StudioMarginsTab, StudioOptions, StudioPalettePreset, StudioPdfAdapter, StudioPdfSlice, StudioTheme, ToolStylePreset } from "./types";

/** The core marker's own look, for the six settings that have a slider. */
export const DEFAULT_MARKER_SETTINGS: StudioController["markerSettings"] = {
  waveAmplitude: 1.5,
  edgeSegments: 8,
  endTaper: 0.3,
  capsuleRatio: 0.4,
  glowOpacity: 0.3,
  mainOpacity: 0.8,
};

/** Notes in the margin are by hand. */
const FOLIO_TEXT: Partial<TextStyle> = { fontFamily: '"Bradley Hand","Segoe Print",cursive', fontSize: 13 };

const getPreset = (tool: AnnotationToolId, palette: StudioPalettePreset): ToolStylePreset => ({
  style: getDefaultToolStyle(tool, palette),
  textStyle: tool === "text" && palette === "folio" ? FOLIO_TEXT : {},
});

/** A value of the host's while it gives one, else our own. The host hears of each change that is asked for. */
function useOwnOr<T>(given: T | undefined, initial: T, onChange: ((value: T) => void) | undefined): [T, (value: T) => void] {
  const [own, setOwn] = useState(initial);
  const value = given === undefined ? own : given;
  const latest = useRef({ value, onChange });
  useLayoutEffect(() => {
    latest.current = { value, onChange };
  });
  const set = useCallback((next: T) => {
    if (Object.is(next, latest.current.value)) return;
    latest.current.value = next;
    setOwn(next);
    latest.current.onChange?.(next);
  }, []);
  return [value, set];
}

/** The text mode has one sheet, so all pages of a saved drawing go on it, unless the host's document has more. */
function readPages(doc: StudioDocument, json: unknown, parse: StudioPdfAdapter["parseState"]): { readonly pages: SerializedDocument<AnnotationShape>["pages"]; readonly dropped: number } {
  const { state, dropped } = parse ? parse(json as string) : parseState(json, annotationSchema);
  const [sheet, ...others] = doc.pageIds;
  const isSheet = !parse && sheet !== undefined && !others.length;
  return { pages: isSheet ? [{ id: sheet, shapes: state.pages.flatMap(({ shapes }) => shapes) }] : state.pages, dropped: dropped.length };
}

function createTextDocument(init: StudioDocumentInit, saved: StudioOptions["defaultTextState"]): StudioDocument {
  const doc = createAnnotationDocument({ ...init, history: { mode: "per-page" }, toolColors: "document" });
  if (saved !== undefined) {
    try {
      for (const { id, shapes } of readPages(doc, saved, undefined).pages) doc.transact("Load", (tx) => shapes.forEach((shape) => tx.add(id, shape)), { recordHistory: false });
    } catch (error) {
      console.warn("[doodl-go] `defaultTextState` is no saved drawing:", error);
    }
  }
  return doc;
}

type Transaction = DocumentTransaction<AnnotationShape>;

/** Takes away what a person may delete, on the active page or on all, as one step of undo. `null`: nothing, or not allowed. */
function clearPages(doc: StudioDocument, scope: "page" | "document"): Transaction | null {
  const pageIds = scope === "page" ? [doc.getSnapshot().activePageId] : doc.pageIds;
  const ids = pageIds.flatMap((pageId) => doc.getPageSnapshot(pageId).filter((shape) => !shape.locked && resolveBehavior(shape.behavior).deletable).map(({ id }) => id));
  return doc.transact("Clear", (tx) => ids.forEach((id) => tx.remove(id)), { origin: "user", recordHistory: true });
}

/**
 * Makes the document hold the pages of a saved one: also those it has and the saved one does not are emptied. Shapes that
 * are never saved (search hits, a suggestion) stay. With `recordHistory` it is a person's change and one step of undo; else
 * it is the host's, also of a read-only document, and the undo of the pages it changed ends here.
 */
function replacePages(doc: StudioDocument, pages: SerializedDocument<AnnotationShape>["pages"], recordHistory: boolean): Transaction | null {
  for (const { id, size } of pages) if (!doc.pageIds.includes(id)) doc.setPage(id, size);
  const target = new Map<ShapeId, PageId>(pages.flatMap(({ id: pageId, shapes }) => shapes.map(({ id }) => [id, pageId] as const)));
  const transaction = doc.transact(
    "Import",
    (tx) => {
      // (first all that goes: a shape may come back on another page)
      for (const pageId of doc.pageIds) {
        for (const { id, behavior } of doc.getPageSnapshot(pageId)) {
          if (target.has(id) ? target.get(id) !== pageId : resolveBehavior(behavior).persisted) tx.remove(id);
        }
      }
      for (const { id: pageId, shapes } of pages) {
        for (const shape of shapes) tx.add(pageId, shape);
        tx.reorder(shapes.map(({ id }) => id), null);
      }
      // (the document itself takes what is gone out of the selection)
    },
    { origin: recordHistory ? "user" : "host", recordHistory }
  );
  // An older step would bring back what was replaced. (One that is on another page too goes as a whole, with what is under it.)
  if (!recordHistory) transaction?.pageIds.forEach((pageId) => doc.clearHistory(pageId));
  return transaction;
}

/**
 * A step a person has just made from the active page on other pages alone (they cleared the document, or imported one). The
 * undo of the active page does not have it, so until something else happens the studio's undo and redo go to where it is.
 */
interface RoutedStep {
  /** It is in the undo of each of its pages, so the first will do. */
  readonly step: Transaction;
  /** The page it was made from. On another one the undo is that page's own again. */
  readonly activePageId: PageId;
  /** What can be done with it now. */
  readonly mode: "undo" | "redo";
}

/** What the undo of its page says, while the step is still the next one there and the reader has not gone to another page. */
function readRouted(doc: StudioDocument, routed: RoutedStep | undefined): StudioController["history"] | null {
  if (routed?.activePageId !== doc.getSnapshot().activePageId) return null;
  const there = doc.historyState(routed.step.pageIds[0]);
  // (without a step there the label is `null`)
  return (routed.mode === "undo" ? there.undoLabel : there.redoLabel) === routed.step.label ? there : null;
}

export function useStudioController(options: StudioOptions = {}): StudioController {
  const { pdf: pdfMode, palettePreset = "folio", renderConfig: givenRenderConfig, markerRenderer, readOnly, textDocument } = options;
  const adapter = pdfMode?.adapter;
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  // --- The documents ----------------------------------------------------------

  const [own] = useState(() => {
    const tool = options.tool ?? options.defaultTool ?? "select";
    const init: StudioDocumentInit = { tool, ...getPreset(tool, palettePreset) };
    const pdfDocs = new Map<StudioPdfAdapter, StudioDocument>();
    let textDoc: StudioDocument | undefined;
    return {
      /** What was changed in a tool's style, by tool. */
      toolStyles: new Map<AnnotationToolId, ToolStylePreset>(),
      /** The step off the active page that undo or redo goes to, by document. */
      routedStep: new Map<StudioDocument, RoutedStep>(),
      getTextDoc: () => (textDoc ??= createTextDocument(init, options.defaultTextState)),
      getPdfDoc(one: StudioPdfAdapter) {
        if (!pdfDocs.has(one)) pdfDocs.set(one, one.createDocument(init));
        return pdfDocs.get(one)!;
      },
    };
  });
  const textDoc = textDocument ?? own.getTextDoc();
  const pdfDoc = adapter ? own.getPdfDoc(adapter) : null;

  const { modes = pdfDoc ? (["pdf", "text"] as const) : (["text"] as const) } = options;
  const [wantedMode, setMode] = useOwnOr<DoodleGoMode>(options.mode, options.defaultMode ?? (adapter ? "pdf" : "text"), options.onModeChange);
  const mode = pdfDoc ? wantedMode : "text";
  const doc = mode === "pdf" ? pdfDoc! : textDoc;

  const [theme, setTheme] = useOwnOr<StudioTheme>(options.theme, options.defaultTheme ?? "system", options.onThemeChange);
  const [textTouch, setTextTouch] = useOwnOr(options.textTouch, options.defaultTextTouch ?? false, options.onTextTouchChange);
  const [toolRailExpanded, setToolRailExpanded] = useOwnOr(options.toolRailExpanded, options.defaultToolRailExpanded ?? false, options.onToolRailExpandedChange);
  const [marginsOpen, setMarginsOpen] = useOwnOr<boolean | null>(options.marginsOpen, options.defaultMarginsOpen ?? null, options.onMarginsOpenChange as (isOpen: boolean | null) => void);
  const [marginsTab, setMarginsTab] = useOwnOr<StudioMarginsTab>(options.marginsTab, options.defaultMarginsTab ?? "margins", options.onMarginsTabChange);
  const [pdf, setPdfSlice] = useState<StudioPdfSlice | null>(null);

  // --- Tools and their styles ---------------------------------------------------

  const getTool = (): AnnotationToolId => (doc.getSnapshot().tool ?? "select") as AnnotationToolId;
  const tool = useSyncExternalStore(doc.subscribe, getTool, getTool);
  const [styleVersion, onStyled] = useReducer((count: number) => count + 1, 0);
  const getToolStyle = useCallback(
    (one: AnnotationToolId) => {
      void styleVersion;
      return own.toolStyles.get(one) ?? getPreset(one, palettePreset);
    },
    [own, palettePreset, styleVersion]
  );
  /** Both documents have one tool, so it is the same after a change of the mode. */
  const applyTool = useCallback(
    (next: AnnotationToolId) => {
      const { style, textStyle } = own.toolStyles.get(next) ?? getPreset(next, palettePreset);
      for (const one of pdfDoc ? [textDoc, pdfDoc] : [textDoc]) {
        // (the same tool again would cancel a gesture that is under way)
        if (one.getSnapshot().tool !== next) one.setTool(next);
        one.setStyle(style);
        one.setTextStyle(textStyle);
      }
    },
    [own, palettePreset, textDoc, pdfDoc]
  );
  const givenTool = options.tool;
  const isStarted = useRef(false);
  useLayoutEffect(() => {
    // A document that comes later takes the tool that is there; at first the host's document is asked, if its host is not.
    const start = isStarted.current ? undefined : latest.current.defaultTool;
    isStarted.current = true;
    applyTool(givenTool ?? start ?? ((textDoc.getSnapshot().tool ?? "select") as AnnotationToolId));
  }, [applyTool, givenTool, textDoc]);
  const setTool = useCallback(
    (next: AnnotationToolId) => {
      const { tool: given, onToolChange } = latest.current;
      if (next === (given ?? textDoc.getSnapshot().tool)) return;
      if (given === undefined) applyTool(next);
      onToolChange?.(next);
    },
    [applyTool, textDoc]
  );
  const setToolStyle = useCallback<StudioController["setToolStyle"]>(
    (one, patch) => {
      const next = changeToolStyle(one, own.toolStyles.get(one) ?? getPreset(one, palettePreset), patch);
      if (!next) return false;
      own.toolStyles.set(one, next);
      if (textDoc.getSnapshot().tool === one) applyTool(one);
      onStyled();
      return true;
    },
    [own, palettePreset, textDoc, applyTool]
  );

  // --- What the host sets on the documents ------------------------------------------

  const [markerSettings, setMarker] = useState(DEFAULT_MARKER_SETTINGS);
  const renderConfig = useMemo<RenderConfig>(() => givenRenderConfig ?? (markerRenderer ? markerRenderer(markerSettings) : {}), [givenRenderConfig, markerRenderer, markerSettings]);
  useLayoutEffect(() => {
    for (const one of [textDoc, pdfDoc]) {
      one?.setRenderConfig(renderConfig);
      if (readOnly !== undefined) one?.setReadOnly(readOnly);
    }
  }, [textDoc, pdfDoc, renderConfig, readOnly]);

  // --- Undo of what was changed on other pages than the active one --------------------

  const [, onRouted] = useReducer((count: number) => count + 1, 0);
  /** The routed step is being played: what the document tells of it is no news. */
  const inRoutedTravel = useRef(false);
  const { routedStep } = own;
  const setRouted = useCallback(
    (one: StudioDocument, next?: RoutedStep) => {
      if (next ? routedStep.set(one, next) : routedStep.delete(one)) onRouted();
    },
    [routedStep]
  );
  useEffect(() => {
    const listen = (one: StudioDocument | null, of: DoodleGoMode): (() => void)[] =>
      one
        ? [
            one.on("change", (transaction) => {
              const { origin, pageIds } = transaction;
              // (after somebody else's undo on one of its pages another step is the next one there, perhaps of the same name)
              const isOfIts = !inRoutedTravel.current && routedStep.get(one)?.step.pageIds.some((id) => pageIds.includes(id));
              if (isOfIts || (origin !== "undo" && origin !== "redo")) setRouted(one);
              latest.current.onDocumentChange?.({ mode: of, doc: one, transaction });
            }),
            one.on("pagesChange", ({ activePageId }) => {
              if (routedStep.get(one)?.activePageId !== activePageId) setRouted(one);
            }),
          ]
        : [];
    const ends = [...listen(textDoc, "text"), ...listen(pdfDoc, "pdf")];
    return () => ends.forEach((end) => end());
  }, [routedStep, setRouted, textDoc, pdfDoc]);

  const getHistory = (): StudioController["history"] => doc.getSnapshot().history;
  const ownHistory = useSyncExternalStore(doc.subscribe, getHistory, getHistory);
  const routedNow = routedStep.get(doc);
  const there = readRouted(doc, routedNow);
  const isUndoRouted = routedNow?.mode === "undo";
  const history = useMemo(
    (): StudioController["history"] =>
      !there
        ? ownHistory
        : isUndoRouted
          ? { ...ownHistory, canUndo: true, undoLabel: there.undoLabel, undoPageIds: there.undoPageIds }
          : { ...ownHistory, canRedo: true, redoLabel: there.redoLabel, redoPageIds: there.redoPageIds },
    [ownHistory, there, isUndoRouted]
  );

  // --- What the controls do -----------------------------------------------------

  const actions = useMemo(() => {
    const getDocument = (of: DoodleGoMode = mode): StudioDocument | null => (of === "pdf" ? pdfDoc : textDoc);
    /** After a change of many pages. (The document has told of it by now, which ended the one before.) */
    const route = (one: StudioDocument, step: Transaction | null): void => {
      const { activePageId } = one.getSnapshot();
      if (step?.recordHistory && !step.pageIds.includes(activePageId)) setRouted(one, { step, activePageId, mode: "undo" });
    };
    const travel = (direction: "undo" | "redo"): boolean => {
      const routed = routedStep.get(doc);
      const before = readRouted(doc, routed);
      if (!routed || !before || routed.mode !== direction) {
        const isDone = doc[direction]();
        // (the page's own undo goes on from here)
        if (isDone) setRouted(doc);
        return isDone;
      }
      const [page] = routed.step.pageIds;
      inRoutedTravel.current = true;
      let isDone: boolean;
      try {
        isDone = doc[direction](page);
      } finally {
        inRoutedTravel.current = false;
      }
      // (a drawing under way takes back its own last point first, and the step stays where it is)
      if (doc.historyState(page) !== before && routedStep.get(doc) === routed) setRouted(doc, { ...routed, mode: direction === "undo" ? "redo" : "undo" });
      return isDone;
    };
    return {
      doc,
      getDocument,
      undo: () => travel("undo"),
      redo: () => travel("redo"),
      arrange: (action) => applyArrangeAction(doc, action),
      clear(scope = "page") {
        const transaction = clearPages(doc, scope);
        route(doc, transaction);
        return transaction !== null;
      },
      locate(id, pageId) {
        const page = doc.getPageOf(id);
        if (page === undefined || (pageId !== undefined && pageId !== page)) return false;
        doc.setActivePage(page);
        return doc.locate(id, { ping: { type: "locateFlash" } }) !== null;
      },
      exportJSON: (of) => JSON.stringify(serializeState(getDocument(of) ?? doc), null, 2),
      importJSON(json, { mode: of = mode, recordHistory = false } = {}): StudioImportResult {
        try {
          const target = getDocument(of);
          if (!target) throw new Error("There is no PDF mode here");
          if (recordHistory && target.getSnapshot().readOnly) throw new Error("This drawing cannot be changed");
          const { pages, dropped } = readPages(target, json, of === "pdf" ? (adapter?.parseState ?? ((text) => parseState(text, annotationSchema))) : undefined);
          route(target, replacePages(target, pages, recordHistory));
          return { ok: true, dropped };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error), dropped: 0 };
        }
      },
      exportPage: (format, how) => exportPage(doc, format, how),
      setMarkerSettings: (changes) => setMarker((was) => ({ ...was, ...changes })),
      resetMarker: () => setMarker(DEFAULT_MARKER_SETTINGS),
    } satisfies Partial<StudioController>;
  }, [mode, doc, textDoc, pdfDoc, adapter, routedStep, setRouted]);

  // (a list in the JSX is another one with every render)
  const modesKey = modes.join();
  return useMemo(
    () => ({
      ...actions,
      mode,
      modes: modesKey.split(",") as DoodleGoMode[],
      setMode,
      theme,
      setTheme,
      textTouch,
      setTextTouch,
      toolRailExpanded,
      setToolRailExpanded,
      marginsOpen,
      setMarginsOpen,
      marginsTab,
      setMarginsTab,
      tool,
      setTool,
      palettePreset,
      getToolStyle,
      setToolStyle,
      renderConfig,
      showMarkerControls: !givenRenderConfig,
      markerSettings,
      history,
      pdf,
      setPdfSlice,
    }),
    [actions, mode, modesKey, setMode, theme, setTheme, textTouch, setTextTouch, toolRailExpanded, setToolRailExpanded, marginsOpen, setMarginsOpen, marginsTab, setMarginsTab, tool, setTool, palettePreset, getToolStyle, setToolStyle, renderConfig, givenRenderConfig, markerSettings, history, pdf]
  );
}

// ---------------------------------------------------------------------------
// For the blocks
// ---------------------------------------------------------------------------

const StudioContext = createContext<StudioController | null>(null);

/** Gives the blocks below it one studio. */
export const StudioProvider = ({ controller, children }: { readonly controller: StudioController; readonly children?: ReactNode }): ReactElement =>
  createElement(StudioContext, { value: controller }, children);

/** The studio of the nearest `<StudioProvider>`. Throws without one. */
export function useStudioContext(): StudioController {
  const controller = useContext(StudioContext);
  if (!controller) throw new Error("useStudioContext needs a <StudioProvider> above it");
  return controller;
}
