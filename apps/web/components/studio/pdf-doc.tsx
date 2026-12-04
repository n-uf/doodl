"use client";

/**
 * The PDF surface: real pages through react-pdf, one annotation layer per page. Single view shows one
 * page; scroll view lists every page but only mounts the ones near the viewport (a 122-page file stays light).
 */

import { createTextShape, DEFAULT_TEXT_STYLE } from "@n-uf/doodl";
import { TextEditor } from "@n-uf/doodl-react";
import type { PdfAnnotationPageProps } from "@n-uf/doodl-react-pdf";
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { StudioApi } from "./types";
import type { StudioInternal } from "./use-studio";

const PdfDocument = lazy(() => import("@n-uf/doodl-react-pdf/components").then((m) => ({ default: m.PdfDocument })));
const PdfAnnotationPage = lazy(() =>
  import("@n-uf/doodl-react-pdf/components").then((m) => ({ default: m.PdfAnnotationPage })),
) as React.LazyExoticComponent<React.ComponentType<PdfAnnotationPageProps>>;

if (typeof window !== "undefined") {
  // pdf.js worker from the version-pinned CDN, set once (shared helper of doodl-react-pdf)
  void import("@n-uf/doodl-react-pdf/components").then((m) => m.configureDefaultPdfWorker());
}

function Note({ children }: { children: React.ReactNode }): React.ReactElement {
  return <div className="pdfnote">{children}</div>;
}

interface PageProps {
  n: number;
  api: StudioApi;
  internal: StudioInternal;
  /** Mount immediately (single view, first pages); otherwise when near the viewport */
  eager: boolean;
}

function PdfPage({ n, api, internal, eager }: PageProps): React.ReactElement {
  const { pdfDims, pdfScale, annotations, getOverlayShapes, getPageRef, deskRef, onPageHistory } = internal;
  const [near, setNear] = useState(eager);
  const ref = useRef<HTMLDivElement | null>(null);
  const vis = eager || near;

  useEffect(() => {
    if (eager) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    const io = new IntersectionObserver((es) => setNear(es.some((e) => e.isIntersecting)), {
      root: deskRef.current,
      rootMargin: "1800px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [eager, deskRef]);

  // a page that unmounts must not leave its (destroyed) controller in the registry
  useEffect(() => {
    const r = getPageRef(n);
    return () => {
      r.current = null;
      onPageHistory(n, { canUndo: false, canRedo: false });
    };
  }, [n, getPageRef, onPageHistory]);

  // The PDF page layer has no note editor of its own (the Text tool does nothing on a page), so with the Text tool the
  // studio puts a plain layer over the page: a click opens the library's inline editor there, Enter adds the note in
  // the page's coordinates, Esc drops it. STOPGAP until PdfAnnotationPage takes the editor over.
  // The editor stays until it commits or cancels itself (Enter, Esc, or blur, which commits what was typed): picking
  // another tool with a note half typed must keep the words, so the tool does not close it.
  const [note, setNote] = useState<{ x: number; y: number } | null>(null);
  // where the press began: the editor opens when it ends in about the same place, so a swipe that scrolls the page
  // (touch) never opens one
  const press = useRef<{ x: number; y: number; id: number } | null>(null);
  const commitNote = (text: string) => {
    const at = note;
    setNote(null);
    if (!at) return;
    const fill = api.style.fill && api.style.fill !== "none" ? api.style.fill : DEFAULT_TEXT_STYLE.fill;
    getPageRef(n).current?.addShape(
      createTextShape(text, at.x, at.y, {
        fontSize: api.textStyle.size,
        fontFamily: api.textStyle.family,
        style: { ...DEFAULT_TEXT_STYLE, fill },
      }),
    );
  };

  const own = annotations.get(n);
  const overlay = getOverlayShapes(n);
  const shapes = useMemo(() => [...(own ?? []), ...overlay], [own, overlay]);
  const w = (pdfDims?.width ?? 612) * pdfScale;
  const h = (pdfDims?.height ?? 792) * pdfScale;

  return (
    <div className="pcont" data-n={n} data-of={api.pdf.pageCount} data-pn={n} ref={ref} style={{ width: w, minHeight: h }}>
      {vis && (
        <Suspense fallback={null}>
          <PdfAnnotationPage
            pageNumber={n}
            scale={pdfScale}
            tool={api.tool}
            style={api.style}
            shapes={shapes}
            mergeHighlights={internal.mergeHighlights}
            onShapesChange={(s) => internal.onPageShapes(n, s)}
            onHistoryChange={(hh) => internal.onPageHistory(n, hh)}
            onDimensionsChange={n === 1 || !pdfDims ? internal.onPdfDims : undefined}
            onTextLayerChange={internal.onTextLayer}
            controllerRef={getPageRef(n)}
          />
        </Suspense>
      )}
      {vis && api.tool === "text" && !note && (
        <div
          className="pnote-hit"
          data-testid="pdf-note-hit"
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            press.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          }}
          onPointerCancel={() => {
            press.current = null; // the browser took the gesture (a touch scroll)
          }}
          onPointerLeave={() => {
            press.current = null; // released outside the page: not a tap
          }}
          onPointerUp={(e) => {
            const p = press.current;
            press.current = null;
            if (!p || p.id !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) return;
            const r = e.currentTarget.getBoundingClientRect();
            setNote({ x: (e.clientX - r.left) / pdfScale, y: (e.clientY - r.top) / pdfScale });
          }}
        />
      )}
      {vis && note && (
        <TextEditor
          position={note}
          style={api.style}
          fontSize={api.textStyle.size}
          fontFamily={api.textStyle.family}
          scale={pdfScale}
          zIndex={40}
          onCommit={commitNote}
          onCancel={() => setNote(null)}
        />
      )}
    </div>
  );
}

export function PdfDoc({ api, internal }: { api: StudioApi; internal: StudioInternal }): React.ReactElement {
  const { pdf } = api;
  const pages = useMemo(() => Array.from({ length: pdf.pageCount }, (_, i) => i + 1), [pdf.pageCount]);
  return (
    <article className="doc" id="pdf" hidden={api.doc !== "pdf"}>
      {internal.pdfMounted && (
        <Suspense fallback={<Note>Loading PDF…</Note>}>
          <PdfDocument
            key={internal.pdfFileKey}
            file={internal.pdfSource}
            onLoadSuccess={({ numPages }: { numPages: number }) => internal.onPdfLoad(numPages)}
            loading={<Note>Loading PDF…</Note>}
            error={<Note>Could not open this PDF.</Note>}
          >
            <div className="pages" style={{ "--z": pdf.scale } as CSSProperties}>
              {pdf.view === "single" ? (
                <PdfPage key={pdf.page} n={pdf.page} api={api} internal={internal} eager />
              ) : (
                pages.map((n) => <PdfPage key={n} n={n} api={api} internal={internal} eager={n <= 2} />)
              )}
            </div>
          </PdfDocument>
        </Suspense>
      )}
    </article>
  );
}
