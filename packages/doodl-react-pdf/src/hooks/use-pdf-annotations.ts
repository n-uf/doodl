"use client";

/**
 * The annotations of a PDF: one `DoodlDocument` with a page for each PDF page, and what it says by page number.
 */

import type { DoodlDocument, PageSnapshot } from "@n-uf/doodl";
import { createAnnotationDocument, setPageShapes, useDocument, type AnnotationDocumentOptions, type AnnotationShape } from "@n-uf/doodl-react";
import { serializeState } from "@n-uf/doodl/state";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parsePdfAnnotations, pdfPageId, pdfPageNumber } from "../pdf-document";
import type { PdfPageShapes, UsePdfAnnotationsReturn } from "../types";

export interface UsePdfAnnotationsOptions extends Omit<AnnotationDocumentOptions, "pages"> {
  /**
   * Annotations to begin with. Where they come later (they are loaded), the first ones that are there are
   * taken, once.
   */
  readonly initialAnnotations?: PdfPageShapes;
}

/** Puts shapes on a page, which may not have been shown yet. */
function setShapes(doc: DoodlDocument<AnnotationShape>, page: number, shapes: PageSnapshot<AnnotationShape>, origin?: string): void {
  const pageId = pdfPageId(page);
  if (!doc.pageIds.includes(pageId)) doc.setPage(pageId);
  setPageShapes(doc, pageId, shapes, origin === undefined ? undefined : { origin });
}

/**
 * The annotations of a PDF, in a document of their own with an undo for each page
 * (`history: { mode: "per-page" }`; another `history` changes that). The options are read once.
 *
 * ```tsx
 * const { doc, annotations, exportAnnotations } = usePdfAnnotations();
 * return <PdfAnnotationViewer source="/contract.pdf" scale={1.5} doc={doc} tool="text-highlight" />;
 * ```
 */
export function usePdfAnnotations({
  initialAnnotations,
  history = { mode: "per-page" },
  ...options
}: UsePdfAnnotationsOptions = {}): UsePdfAnnotationsReturn {
  const [doc] = useState(() =>
    createAnnotationDocument({
      ...options,
      history,
      // (a document has a page from the start, so that something is active)
      pages: initialAnnotations?.size
        ? [...initialAnnotations].map(([page, shapes]) => ({ id: pdfPageId(page), shapes }))
        : [{ id: pdfPageId(1) }],
    })
  );

  const isLoaded = useRef(!!initialAnnotations?.size);
  useEffect(() => {
    if (isLoaded.current || !initialAnnotations?.size) return;
    isLoaded.current = true;
    for (const [page, shapes] of initialAnnotations) setShapes(doc, page, shapes);
  }, [doc, initialAnnotations]);

  const { pages } = useDocument(doc);
  const annotations = useMemo((): PdfPageShapes => {
    const byNumber = [...pages].flatMap(([pageId, shapes]) => {
      const page = pdfPageNumber(pageId);
      return page !== null && shapes.length ? [[page, shapes] as const] : [];
    });
    return new Map(byNumber.sort(([a], [b]) => a - b));
  }, [pages]);

  const setPageAnnotations = useCallback<UsePdfAnnotationsReturn["setPageAnnotations"]>((page, shapes) => setShapes(doc, page, shapes), [doc]);
  const getPageAnnotations = useCallback<UsePdfAnnotationsReturn["getPageAnnotations"]>((page) => annotations.get(page) ?? [], [annotations]);
  const getAllShapesFlat = useCallback(() => [...annotations.values()].flat(), [annotations]);

  const clearAllAnnotations = useCallback(() => {
    doc.transact("Clear", (tx) => {
      for (const pageId of doc.pageIds) for (const { id } of doc.getPageSnapshot(pageId)) tx.remove(id);
    });
  }, [doc]);

  // (it reads the document, and is a new function when the annotations are others: an effect can save with it)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const exportAnnotations = useCallback(() => JSON.stringify(serializeState(doc)), [doc, annotations]);

  const importAnnotations = useCallback(
    (json: string): boolean => {
      try {
        const { state } = parsePdfAnnotations(json);
        // (shapes of a drawing that is no PDF's would be in the document, on a page that no one sees)
        const pages = state.pages.filter(({ id, shapes }) => {
          if (pdfPageNumber(id) !== null) return true;
          if (shapes.length) throw new Error(`doodl: "${id}" is no page of a PDF`);
          return false;
        });
        const saved = new Map(pages.map(({ id, shapes }) => [id, shapes]));
        for (const { id, size } of pages) if (!doc.pageIds.includes(id)) doc.setPage(id, size);
        for (const pageId of doc.pageIds) setPageShapes(doc, pageId, saved.get(pageId) ?? [], { origin: "host" });
        doc.clearHistory();
        return true;
      } catch (error) {
        console.warn("[usePdfAnnotations] These are no saved annotations:", error);
        return false;
      }
    },
    [doc]
  );

  return {
    doc,
    annotations,
    setPageAnnotations,
    getPageAnnotations,
    clearAllAnnotations,
    getAllShapesFlat,
    exportAnnotations,
    importAnnotations,
  };
}
