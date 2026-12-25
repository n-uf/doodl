"use client";

/**
 * The PDF on the desk: opening one, its worker, loading and errors, and its pages with their annotations.
 * Nothing of react-pdf or pdf.js is loaded before there is a `source`.
 */

import type { Bounds, DoodlDocument, PageView } from "@n-uf/doodl";
import { PageAnnotationLayer, type AnnotationShape, type PageAnnotationLayerProps } from "@n-uf/doodl-react";
import {
  PDF_TEXT_LAYER_SELECTOR,
  pdfPageId,
  type PageDimensions,
  type PageRenderResult,
  type PdfSource,
  type PdfViewMode,
} from "@n-uf/doodl-react-pdf";
import React, { Component, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { PdfDocumentLike } from "./pdf-hydrate";
import { OpenFileIcon } from "./pdf-icons";
import { ensurePdfWorker, loadReactPdf, type PdfWorkerOption, type ReactPdfModule } from "./worker";

/**
 * react-pdf 11 suspends while a PDF loads and throws its failure; this desk shows both itself, as with react-pdf 10,
 * whose props do not have `suspense` (hence spread).
 */
const DOCUMENT_OWN_LOADING = { suspense: false };

/** What pdf.js calls the reason for a second question (`PasswordResponses.INCORRECT_PASSWORD`) */
const INCORRECT_PASSWORD = 2;

const messageOf = (reason: unknown): string => (reason instanceof Error ? reason.message : String(reason));

/** What every page's layer takes from the desk. Tool, style and events are the document's own. */
type PdfLayerProps = Pick<
  PageAnnotationLayerProps<AnnotationShape>,
  "renderConfig" | "mergeHighlights" | "readOnly" | "selectionMode" | "interceptErase" | "onPendingSelection" | "touch" | "textTouch" | "cursors"
>;

export interface PdfDeskProps extends PdfLayerProps {
  /** The document of the annotations; page `n` of the PDF is its page `pdfPageId(n)` */
  doc: DoodlDocument<AnnotationShape>;
  /** URL or file. `null`: the empty state. */
  source: PdfSource;
  scale: number;
  /** `"single"` (default): `currentPage` alone. `"scroll"`: all pages, one under another. */
  viewMode?: PdfViewMode;
  /** From 1 (default 1) */
  currentPage?: number;
  /** Where the pdf.js worker comes from (default: a CDN, unless the host has set one up) */
  worker?: PdfWorkerOption;
  /** In place of the empty state */
  emptySlot?: React.ReactNode;
  /** What floats over the desk and does not scroll: the `PdfFindBar`, say */
  children?: React.ReactNode;
  /** A file was chosen: make it the `source` */
  onSelectFile?: (file: File) => void;
  /** The PDF is open and `doc` has its pages */
  onPdfLoad?: (numPages: number, pdf: PdfDocumentLike) => void;
  onPdfError?: (message: string) => void;
  /** The size of a page at scale 1, once it is rendered */
  onDimensionsChange?: (dimensions: PageDimensions, pageNumber: number) => void;
  /** The text layer of a page, and `null` when it goes */
  onTextLayerChange?: (pageNumber: number, element: HTMLElement | null) => void;
  /** Frames a place on a page for a moment, in page units; a new `token` does it again */
  locatePulse?: { pageNumber: number; bounds: Bounds; token: number } | null;
  /** The element that scrolls; it is there in every state */
  scrollRef?: React.Ref<HTMLDivElement>;
  /** The file input, for a host's own "open" button (`null` when `readOnly`) */
  fileInputRef?: React.Ref<HTMLInputElement | null>;
  /** The view of the page (single mode only) */
  viewRef?: React.Ref<PageView<AnnotationShape>>;
}

/** The latest value, for effects that are not to run again for it. */
function useLatest<T>(value: T): React.RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** What throws in here is the desk's error state, not the end of the host's tree. */
class PdfDocumentErrorBoundary extends Component<{ onError: (error: unknown) => void; children: React.ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(error: unknown): void {
    this.props.onError(error);
  }
  override render(): React.ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

interface PdfPasswordPrompt {
  callback: (password: string | null) => void;
  reason: number;
}

/** It stays until the PDF is open, so a wrong password changes its words and nothing else. */
function PdfPasswordForm({ prompt, onCancel }: { prompt: PdfPasswordPrompt; onCancel: () => void }): React.ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const textId = useId();
  // (asked again: the wrong one is there to be typed over)
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [prompt]);
  const isWrong = prompt.reason === INCORRECT_PASSWORD;
  return (
    <form
      className="dg-state"
      role="region"
      aria-label="PDF password"
      onSubmit={(e) => {
        e.preventDefault();
        prompt.callback(input.current!.value);
      }}
    >
      <p id={textId} className="dg-state-title" role={isWrong ? "alert" : undefined}>
        {isWrong ? "Incorrect password. Try again." : "Enter the password to open this PDF."}
      </p>
      <input ref={input} type="password" className="dg-field" aria-label="PDF password" aria-describedby={textId} aria-invalid={isWrong} autoComplete="off" autoFocus />
      <div className="dg-row">
        <button type="submit" className="dg-btn dg-btn-solid">
          Unlock
        </button>
        <button type="button" className="dg-btn dg-btn-outline" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

interface PdfDeskPageProps extends PdfLayerProps, Pick<PdfDeskProps, "doc" | "scale" | "locatePulse" | "onTextLayerChange" | "viewRef"> {
  PageComponent: ReactPdfModule["Page"];
  pageNumber: number;
  /** The size to hold until the page has its own */
  expected: PageDimensions | null;
  onSize: (dimensions: PageDimensions, pageNumber: number) => void;
}

function PdfDeskPage({ PageComponent, pageNumber, expected, onSize, doc, scale, locatePulse, onTextLayerChange, viewRef, ...layer }: PdfDeskPageProps): React.ReactElement {
  const paperRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<PageDimensions | null>(null);
  const [textLayerEl, setTextLayerEl] = useState<HTMLElement | null>(null);

  // The text layer is there a frame after the page is, and is another one at another scale.
  const frame = useRef(0);
  const captureTextLayer = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setTextLayerEl(paperRef.current?.querySelector<HTMLElement>(PDF_TEXT_LAYER_SELECTOR) ?? null));
  }, []);
  useEffect(() => {
    captureTextLayer();
    return () => cancelAnimationFrame(frame.current);
  }, [captureTextLayer, scale]);

  const notify = useLatest(onTextLayerChange);
  useEffect(() => {
    if (!textLayerEl) return;
    const tell = (element: HTMLElement | null): void => notify.current?.(pageNumber, element);
    tell(textLayerEl);
    return () => tell(null);
  }, [notify, pageNumber, textLayerEl]);

  const size = dims ?? expected;
  const pulse = locatePulse?.pageNumber === pageNumber ? locatePulse : null;
  return (
    <div className="dg-pdf-page">
      <div
        ref={paperRef}
        className="dg-paper"
        data-doodl-page=""
        data-dg-page-number={pageNumber}
        // (held at its size, so nothing jumps while pdf.js paints)
        style={{ position: "relative", minWidth: size ? size.width * scale : undefined, minHeight: size ? size.height * scale : undefined }}
      >
        <PageComponent
          pageNumber={pageNumber}
          scale={scale}
          renderTextLayer
          renderAnnotationLayer={false}
          loading={null}
          onRenderSuccess={({ originalWidth: width, originalHeight: height }: PageRenderResult) => {
            setDims({ width, height });
            onSize({ width, height }, pageNumber);
            captureTextLayer();
          }}
        />
        {dims && (
          <PageAnnotationLayer
            {...layer}
            doc={doc}
            pageId={pdfPageId(pageNumber)}
            pageWidth={dims.width}
            pageHeight={dims.height}
            scale={scale}
            textLayerElement={textLayerEl}
            viewRef={viewRef}
          />
        )}
        {pulse && (
          <div
            key={pulse.token}
            className="dg-locate"
            aria-hidden="true"
            style={{ left: pulse.bounds.x * scale, top: pulse.bounds.y * scale, width: pulse.bounds.width * scale, height: pulse.bounds.height * scale }}
          />
        )}
      </div>
      <div className="dg-pdf-page-number">Page {pageNumber}</div>
    </div>
  );
}

export function PdfDesk({
  doc,
  source,
  scale,
  viewMode = "single",
  currentPage = 1,
  worker,
  emptySlot,
  children,
  onSelectFile,
  onPdfLoad,
  onPdfError,
  onDimensionsChange,
  onTextLayerChange,
  locatePulse,
  scrollRef,
  fileInputRef,
  viewRef,
  ...layer
}: PdfDeskProps): React.ReactElement {
  const { readOnly } = layer;
  // (a strategy written in the JSX is another object with every render)
  const workerKey = JSON.stringify(worker);
  const fresh = {
    source,
    workerKey,
    attempt: 0,
    reactPdf: null as ReactPdfModule | null,
    workerReady: false,
    error: null as string | null,
    passwordPrompt: null as PdfPasswordPrompt | null,
    numPages: 0,
  };
  /** One opening of one PDF. Another source or worker begins anew, and takes down what the last one showed. */
  const [run, setRun] = useState(fresh);
  if (run.source !== source || run.workerKey !== workerKey) setRun(fresh);
  const [expected, setExpected] = useState<PageDimensions | null>(null);
  const { attempt, reactPdf, workerReady, error, passwordPrompt, numPages } = run;
  const DocumentComponent = reactPdf?.Document;
  const fail = (reason: unknown): void => setRun((now) => ({ ...now, error: messageOf(reason), passwordPrompt: null }));

  const latest = useLatest({ worker, onPdfError });
  useEffect(() => {
    if (source == null) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    const open = async (): Promise<void> => {
      try {
        const loaded = await loadReactPdf();
        if (cancelled) return;
        const result = await ensurePdfWorker(latest.current.worker);
        if (result.ready) cleanup = result.cleanup;
        // (closed while it was set up)
        if (cancelled) return cleanup?.();
        setRun((now) => ({ ...now, reactPdf: loaded, workerReady: result.ready, error: result.ready ? null : result.error }));
      } catch (reason) {
        if (!cancelled) setRun((now) => ({ ...now, error: messageOf(reason) }));
      }
    };
    void open();
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [source, workerKey, attempt, latest]);
  useEffect(() => {
    if (error !== null) latest.current.onPdfError?.(error);
  }, [error, latest]);

  const input = useRef<HTMLInputElement>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- (the input comes and goes with `readOnly`)
  useImperativeHandle<HTMLInputElement | null, HTMLInputElement | null>(fileInputRef, () => input.current, [readOnly]);
  const openButton = (label: string, look: string) =>
    !readOnly && (
      <button type="button" className={`dg-btn ${look}`} onClick={() => input.current?.click()}>
        <OpenFileIcon />
        {label}
      </button>
    );

  const page = Math.max(1, Math.min(currentPage, numPages));
  const pageNumbers = viewMode === "single" ? [page] : Array.from({ length: numPages }, (_, i) => i + 1);

  return (
    <div className="dg-desk">
      <div
        ref={scrollRef}
        className="dg-scroll"
        data-dg-open={numPages > 0 && error === null ? "true" : "false"}
        role="region"
        aria-label="PDF pages"
        tabIndex={0}
      >
        {source != null && DocumentComponent && workerReady && error === null && (
          <PdfDocumentErrorBoundary onError={fail}>
            <DocumentComponent
              file={source}
              loading={null}
              error={null}
              onSourceError={fail}
              onLoadError={fail}
              // (without it react-pdf asks with `window.prompt`. pdf.js asks once more after a cancel, and may do so for
              // an opening that is over: neither is a question any more)
              onPassword={(callback, reason) =>
                setRun((now) =>
                  now.error === null && now.source === source && now.workerKey === workerKey && now.attempt === attempt ? { ...now, passwordPrompt: { callback, reason }, error: null } : now
                )
              }
              onLoadSuccess={(pdf) => {
                // (in order, and before any is shown)
                for (let p = 1; p <= pdf.numPages; p++) {
                  if (!doc.pageIds.includes(pdfPageId(p))) doc.setPage(pdfPageId(p));
                }
                setExpected(null);
                setRun((now) => ({ ...now, numPages: pdf.numPages, passwordPrompt: null }));
                onPdfLoad?.(pdf.numPages, pdf);
              }}
              {...DOCUMENT_OWN_LOADING}
            >
              {numPages > 0 && (
                <div className="dg-pdf-pages" data-dg-view={viewMode}>
                  {pageNumbers.map((pageNumber) => (
                    <PdfDeskPage
                      key={pageNumber}
                      {...layer}
                      PageComponent={reactPdf.Page}
                      doc={doc}
                      pageNumber={pageNumber}
                      scale={scale}
                      expected={expected}
                      onSize={(dimensions, of) => {
                        setExpected((known) => known ?? dimensions);
                        onDimensionsChange?.(dimensions, of);
                      }}
                      locatePulse={locatePulse}
                      onTextLayerChange={onTextLayerChange}
                      viewRef={viewMode === "single" ? viewRef : undefined}
                    />
                  ))}
                </div>
              )}
            </DocumentComponent>
          </PdfDocumentErrorBoundary>
        )}
      </div>
      {!readOnly && (
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          className="dg-file"
          aria-label="PDF file"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            // (so that the same file can be chosen again)
            e.target.value = "";
            if (file) onSelectFile?.(file);
          }}
        />
      )}
      {source == null ? (
        (emptySlot ?? (
          <div className="dg-state">
            <p className="dg-state-title">No PDF open</p>
            <p className="dg-state-text">Open one to read it, mark its text and draw on its pages.</p>
            {openButton("Open PDF", "dg-btn-solid")}
          </div>
        ))
      ) : error !== null ? (
        <div className="dg-state" role="alert">
          <p className="dg-state-title">This PDF could not be opened</p>
          <p className="dg-state-text">{error}</p>
          <button type="button" className="dg-btn dg-btn-solid" onClick={() => setRun({ ...fresh, attempt: attempt + 1 })}>
            Retry
          </button>
          {openButton("Open another PDF", "dg-btn-outline")}
        </div>
      ) : passwordPrompt ? (
        <PdfPasswordForm
          prompt={passwordPrompt}
          onCancel={() => {
            setRun((now) => ({ ...now, passwordPrompt: null, error: "Password required to open this PDF." }));
            passwordPrompt.callback(null);
          }}
        />
      ) : (
        numPages === 0 && (
          <div className="dg-state" role="status">
            <p className="dg-state-text">Opening the PDF…</p>
            <div className="dg-progress" aria-hidden="true" />
          </div>
        )
      )}
      {children}
    </div>
  );
}
