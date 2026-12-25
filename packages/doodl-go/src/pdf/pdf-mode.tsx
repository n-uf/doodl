"use client";

/**
 * The PDF part of the studio. The adapter is one object for the whole page, so a `pdfMode()` in the JSX mounts nothing
 * anew. It keeps no state: what a studio has open is kept by its document.
 */

import { getBoxBounds, type Bounds, type PageId, type ShapeId } from "@n-uf/doodl";
import { annotationSchema, createAnnotationDocument } from "@n-uf/doodl-react";
import { parsePdfAnnotations, pdfPageId, pdfPageNumber, type PageDimensions, type PdfFitMode, type PdfSource, type PdfViewMode } from "@n-uf/doodl-react-pdf";
import { useCyclingFitMode, usePdfFind, usePdfViewportScale } from "@n-uf/doodl-react-pdf/hooks";
import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { normalizeScaledDelta } from "../headless/container-tier";
import { getMarkTextCache } from "../headless/mark-index";
import { useStudioContext } from "../headless/studio-controller";
import type { PdfModeHandle, StudioDocument, StudioPdfAdapter, StudioPdfSlice } from "../headless/types";
import { PdfControls } from "./pdf-controls";
import { PdfDesk } from "./pdf-desk";
import { PdfFindBar } from "./pdf-find-bar";
import { hydrateUnmountedPdfPages, type PdfDocumentLike } from "./pdf-hydrate";
import { normalizePdfWorkerOption, type PdfWorkerOption } from "./worker";

export interface PdfModeOptions {
  /** Where the pdf.js worker comes from (default `"cdn"`) */
  readonly worker?: PdfWorkerOption;
  /** Default `"scroll"` */
  readonly initialViewMode?: PdfViewMode;
  /** The fit a PDF opens with (default `"width"`) */
  readonly initialFitMode?: PdfFitMode;
}

/** All of a `pdfMode()` but its adapter goes to the desk too: `<adapter.Desk {...rest} />`. */
export interface PdfModeDeskProps extends PdfModeOptions {
  /** The host's own source; `null` is none. Left out: the desk keeps it. */
  readonly source?: PdfSource;
  readonly defaultSource?: PdfSource;
  readonly onSourceChange?: (source: PdfSource) => void;
  /** Joins a new text markup with those it touches (default `true`) */
  readonly mergeHighlights?: boolean;
  readonly emptySlot?: ReactNode;
  readonly scrollRef?: Ref<HTMLDivElement>;
  readonly fileInputRef?: Ref<HTMLInputElement | null>;
  /** The text layer of a page, and `null` when it goes */
  readonly onTextLayerChange?: (pageId: PageId, element: HTMLElement | null) => void;
  /** Shows and frames a place on a page, in page units; a new `token` does it again */
  readonly locatePulse?: { readonly pageNumber: number; readonly bounds: Bounds; readonly token: number } | null;
}

/** The PDF that is open over a document, while its desk is there */
const pdfByDoc = new WeakMap<StudioDocument, PdfDocumentLike>();
/** The file a document's marks are on. It outlasts a desk that is closed: the next file is another one still. */
const loadedSourceByDoc = new WeakMap<StudioDocument, Exclude<PdfSource, null>>();
/** The source a desk had last: one that comes back with it keeps the texts that were read, and the page */
const lastSourceByDoc = new WeakMap<StudioDocument, PdfSource>();

/** Takes away all that was of another file: marks, texts, pages and undo. The host's own step, also of a read-only document. */
function resetPdfDocument(doc: StudioDocument): void {
  getMarkTextCache(doc).clear();
  pdfByDoc.delete(doc);
  doc.transact(
    "Reset",
    (tx) => {
      for (const pageId of doc.pageIds) for (const shape of doc.getPageSnapshot(pageId)) tx.remove(shape.id);
    },
    { origin: "host", recordHistory: false }
  );
  const first = pdfPageId(1);
  if (!doc.pageIds.includes(first)) doc.setPage(first);
  doc.setActivePage(first);
  for (const pageId of [...doc.pageIds]) if (pageId !== first) doc.removePage(pageId);
  doc.clearHistory();
}

/** Scrolls the desk, and nothing around it, to the top of a page or to a place in the middle. A page that is not there is none. */
function reveal(box: HTMLElement | null, page: number, scale: number, bounds?: Bounds, isInstant = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches): void {
  const paper = box?.querySelector(`[data-dg-page-number="${page}"]`)?.getBoundingClientRect();
  if (!box || !paper) return;
  const desk = box.getBoundingClientRect();
  // (a box scrolls in its own pixels, also where something around the studio is scaled by a CSS transform)
  const { dx, dy } = normalizeScaledDelta(box, paper.left - desk.left, paper.top - desk.top);
  box.scrollTo?.({
    top: box.scrollTop + dy + (bounds ? (bounds.y + bounds.height / 2) * scale - box.clientHeight / 2 : -24),
    left: bounds && box.scrollLeft + dx + (bounds.x + bounds.width / 2) * scale - box.clientWidth / 2,
    behavior: isInstant ? "auto" : "smooth",
  });
}

function PdfModeDesk(props: PdfModeDeskProps): React.ReactElement {
  const { source: given, defaultSource = null, onSourceChange: _, initialViewMode = "scroll", initialFitMode, scrollRef, fileInputRef, onTextLayerChange, ...desk } = props;
  const { locatePulse } = desk;
  const { doc: shown, getDocument, setPdfSlice, textTouch } = useStudioContext();
  const doc = getDocument("pdf") ?? shown;
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  const [own, setOwn] = useState(defaultSource);
  const source = given === undefined ? own : given;
  const load = useCallback((next: PdfSource) => {
    setOwn(next);
    latest.current.onSourceChange?.(next);
  }, []);
  const fresh = { source, pageCount: 0, error: null as string | null, size: null as PageDimensions | null };
  const [run, setRun] = useState(fresh);
  if (run.source !== source) setRun(fresh);
  const { pageCount, error, size } = run;

  // The page is the document's active one: what turns that (a mark that is located, say) turns the desk.
  const getPage = (): number => pdfPageNumber(doc.getSnapshot().activePageId) ?? 1;
  const page = useSyncExternalStore(doc.subscribe, getPage, getPage);
  const isReadOnly = (): boolean => doc.getSnapshot().readOnly;
  const readOnly = useSyncExternalStore(doc.subscribe, isReadOnly, isReadOnly);
  const [viewMode, setViewMode] = useState(initialViewMode);
  const isSingle = viewMode === "single";

  useLayoutEffect(() => {
    if (source !== null) {
      const loaded = loadedSourceByDoc.get(doc);
      if (loaded !== undefined && loaded !== source) resetPdfDocument(doc);
      else if (lastSourceByDoc.get(doc) !== source) {
        getMarkTextCache(doc).clear();
        doc.setActivePage(pdfPageId(1));
      }
      loadedSourceByDoc.set(doc, source);
    }
    lastSourceByDoc.set(doc, source);
    return () => void pdfByDoc.delete(doc);
  }, [doc, source]);

  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(scrollRef, () => box.current!, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- (the input comes and goes with `readOnly`)
  useImperativeHandle<HTMLInputElement | null, HTMLInputElement | null>(fileInputRef, () => input.current, [readOnly]);

  // (what is around a page on the desk: its margins and its number)
  const viewport = usePdfViewportScale({ pageSize: size, containerRef: box, padding: { width: 56, height: 90 } });
  const { scale, zoomIn, zoomOut, resetZoom } = viewport;
  const { mode: fitMode, isActive: isFitActive, cycleFit } = useCyclingFitMode(viewport, { initialMode: initialFitMode, applyInitialFit: true });

  const [layers] = useState(() => new Map<number, HTMLElement>());
  const [isFindOpen, setIsFindOpen] = useState(false);
  const find = usePdfFind({
    doc,
    pages: isSingle && pageCount ? [page] : Array.from({ length: pageCount }, (_, i) => i + 1),
    getTextLayer: (one) => layers.get(one) ?? null,
    getScale: () => scale,
  });
  const { query, matches, activeIndex, activeMatch, caseSensitive, clear } = find;
  const setFindOpen = useCallback(
    (isOpen: boolean) => {
      setIsFindOpen(isOpen);
      if (!isOpen) clear();
    },
    [clear]
  );

  // --- What is in view ----------------------------------------------------------

  // (a press on a page makes it the active one too: that is the view's)
  useEffect(() => {
    const desk = box.current!;
    let timer: ReturnType<typeof setTimeout>;
    const onScroll = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { left, top, width, height } = desk.getBoundingClientRect();
        const paper = document.elementFromPoint(left + width / 2, top + height / 2)?.closest<HTMLElement>("[data-dg-page-number]");
        if (paper) doc.setActivePage(paper.dataset.dgPageNumber!);
      }, 100);
    };
    desk.addEventListener("scroll", onScroll);
    return () => {
      clearTimeout(timer);
      desk.removeEventListener("scroll", onScroll);
    };
  }, [doc]);
  /* eslint-disable react-hooks/exhaustive-deps -- (each for its own event, not for a new zoom or page) */
  useEffect(() => reveal(box.current, page, scale, undefined, true), [viewMode, pageCount, isSingle && page]);
  useEffect(() => {
    if (activeMatch) reveal(box.current, activeMatch.page, scale, find.getShapesForPage(activeMatch.page).find(({ id }) => id === activeMatch.shapeId));
  }, [find.locateToken]);
  useEffect(() => {
    if (locatePulse) reveal(box.current, locatePulse.pageNumber, scale, locatePulse.bounds);
  }, [locatePulse?.token]);
  /* eslint-enable react-hooks/exhaustive-deps */

  // --- What the studio knows of it ------------------------------------------------

  const matchCount = matches.length;
  const slice = useMemo<StudioPdfSlice>(
    () => ({
      source,
      status: source == null ? "empty" : error !== null ? "error" : pageCount ? "ready" : "loading",
      error,
      page,
      pageCount,
      viewMode,
      scale,
      fitMode,
      isFitActive,
      find: { isOpen: isFindOpen, query, matchCount, activeMatch: activeIndex + 1, matchCase: caseSensitive },
      load,
      openPicker: () => input.current?.click(),
      goToPage(to) {
        const next = Math.max(1, Math.min(to, pageCount));
        doc.setActivePage(pdfPageId(next));
        reveal(box.current, next, scale);
      },
      setViewMode,
      zoomIn,
      zoomOut,
      resetZoom,
      cycleFit,
      setFindOpen,
    }),
    [doc, source, error, page, pageCount, viewMode, scale, fitMode, isFitActive, isFindOpen, query, matchCount, activeIndex, caseSensitive, load, zoomIn, zoomOut, resetZoom, cycleFit, setFindOpen]
  );
  useEffect(() => {
    setPdfSlice(slice);
    return () => setPdfSlice(null);
  }, [setPdfSlice, slice]);

  return (
    <PdfDesk
      {...desk}
      doc={doc}
      source={source}
      scale={scale}
      viewMode={viewMode}
      currentPage={page}
      textTouch={textTouch}
      readOnly={readOnly}
      scrollRef={box}
      fileInputRef={input}
      onSelectFile={load}
      onPdfLoad={(count, pdf) => {
        pdfByDoc.set(doc, pdf);
        setRun((now) => ({ ...now, pageCount: count, error: null }));
      }}
      onPdfError={(message) => setRun((now) => ({ ...now, error: message }))}
      // (a fit is for the page that is shown; of all pages, for the first that was)
      onDimensionsChange={(next) => setRun((now) => (now.size && (!isSingle || (now.size.width === next.width && now.size.height === next.height)) ? now : { ...now, size: next }))}
      onTextLayerChange={(one, element) => {
        if (element) {
          layers.set(one, element);
          find.refresh();
        } else layers.delete(one);
        onTextLayerChange?.(pdfPageId(one), element);
      }}
    >
      <PdfFindBar
        {...find}
        open={isFindOpen}
        onQueryChange={find.setQuery}
        totalMatches={matchCount}
        onCaseSensitiveChange={find.setCaseSensitive}
        // (Enter on a query that still waits runs it, and lands on its first match)
        onNext={() => find.flush() || find.next()}
        onPrev={find.prev}
        onClose={() => {
          setFindOpen(false);
          box.current?.focus();
        }}
      />
    </PdfDesk>
  );
}

function PdfModeControls(): React.ReactElement | null {
  const { pdf } = useStudioContext();
  return (
    pdf && (
      <PdfControls
        {...pdf}
        currentPage={pdf.page}
        numPages={pdf.pageCount}
        onPageChange={pdf.goToPage}
        onViewModeChange={pdf.setViewMode}
        onZoomIn={pdf.zoomIn}
        onZoomOut={pdf.zoomOut}
        onZoomReset={pdf.resetZoom}
        fitActive={pdf.isFitActive}
        onFitCycle={pdf.cycleFit}
        disabled={pdf.status !== "ready"}
      />
    )
  );
}

const STUDIO_PDF_ADAPTER: StudioPdfAdapter = {
  createDocument: (init) => createAnnotationDocument({ ...init, history: { mode: "per-page" }, pages: [{ id: pdfPageId(1) }], toolColors: "document" }),
  parseState(json) {
    const result = parsePdfAnnotations(json);
    // (before anything is changed: a drawing of the text mode has no place on a PDF)
    for (const { id } of result.state.pages) {
      if (pdfPageNumber(id) === null) throw new Error(`Invalid PDF page id "${id}": PDF annotations require positive integer page numbers.`);
    }
    return result;
  },
  Desk: PdfModeDesk,
  Controls: PdfModeControls,
  async hydrateMarkText(doc, pageId, shapes, signal) {
    const pdf = pdfByDoc.get(doc);
    const pageNumber = pdfPageNumber(pageId);
    if (!pdf || pageNumber == null) return null;
    const texts = new Map<ShapeId, string>();
    let hydrated = false;
    await hydrateUnmountedPdfPages({
      pdf,
      pages: [{ pageNumber, shapes: shapes.map((shape) => ({ id: shape.id, bounds: getBoxBounds(annotationSchema.getDef(shape.type)!.getOBB(shape)) })) }],
      concurrency: 2,
      signal,
      onPageHydrated: ({ textByShapeId }) => {
        hydrated = true;
        shapes.forEach(({ id }) => texts.set(id, textByShapeId[id] ?? ""));
      },
    });
    // (a page that could not be read says nothing of its marks, and one that was closed meanwhile is not what is open now)
    return hydrated && !signal.aborted && pdfByDoc.get(doc) === pdf ? texts : null;
  },
};

/** The PDF part for `useStudioController({ pdf })`. A new call with every render is fine: the `adapter` stays the same. */
export function pdfMode({ worker, ...initial }: PdfModeOptions = {}): PdfModeHandle {
  return { ...initial, adapter: STUDIO_PDF_ADAPTER, worker: normalizePdfWorkerOption(worker) };
}
