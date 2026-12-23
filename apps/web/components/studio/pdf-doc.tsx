"use client";

/**
 * The PDF surface: real pages through react-pdf, one annotation layer per page. Single view shows one
 * page; scroll view lists every page but only mounts the ones near the viewport (a 122-page file stays light).
 */

import "@/lib/pdf-polyfills-install"; // the built-ins older Safari lacks, installed before pdf.js is first used
import type { PdfAnnotationPageProps } from "@n-uf/doodl-react-pdf";
import { configurePdfWorker } from "@/lib/pdf-runtime";
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { StudioApi } from "./types";
import type { StudioInternal } from "./use-studio";

const PdfDocument = lazy(() => import("@n-uf/doodl-react-pdf/components").then((m) => ({ default: m.PdfDocument })));
const PdfAnnotationPage = lazy(() =>
  import("@n-uf/doodl-react-pdf/components").then((m) => ({ default: m.PdfAnnotationPage })),
) as React.LazyExoticComponent<React.ComponentType<PdfAnnotationPageProps>>;

if (typeof window !== "undefined") {
  // the pdf.js worker from the version-pinned CDN (with the built-ins where the browser lacks them), set once
  void import("@n-uf/doodl-react-pdf/components").then((m) => configurePdfWorker(m));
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
      setNear(true);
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
            // the Text tool's editor is the library's; the picker's font and size are its text style for the next note
            textStyle={{ fontFamily: api.textStyle.family, fontSize: api.textStyle.size }}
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
            suspense={false}
            loading={<Note>Loading PDF…</Note>}
            error={<Note>Could not open this PDF.</Note>}
          >
            {/* a new key makes the pages afresh: the only way to drop their undo history */}
            <div className="pages" key={internal.pdfMarksKey} style={{ "--z": pdf.scale } as CSSProperties}>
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
