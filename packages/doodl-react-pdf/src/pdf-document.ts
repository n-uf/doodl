/**
 * The pages of a PDF in a `DoodlDocument`, and the files its annotations were saved in.
 */

import type { PageId } from "@n-uf/doodl";
import { annotationSchema, type AnnotationShape } from "@n-uf/doodl-react";
import { parseState, type ParseStateResult } from "@n-uf/doodl/state";

/** The id a PDF page has in a document: its number (from 1) as text. */
export function pdfPageId(page: number): PageId {
  return String(page);
}

/** The number of a PDF page by its id, or `null` for an id that is none. */
export function pdfPageNumber(pageId: PageId): number | null {
  const page = Number(pageId);
  return Number.isInteger(page) && page > 0 && String(page) === pageId ? page : null;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** What `usePdfAnnotations().exportAnnotations()` wrote up to 26.12: version 1, with shapes by page number. */
function isOldFile(file: unknown): file is { readonly pages: readonly unknown[] } {
  return isRecord(file) && file.version === 1 && file.format === undefined && Array.isArray(file.pages);
}

/**
 * Reads saved annotations: JSON text or an object, of this version or of 26.x. The pages are named by
 * `pdfPageId`. Throws for what is none; shapes that are not valid are left out and are in `dropped`.
 */
export function parsePdfAnnotations(input: unknown): ParseStateResult<AnnotationShape> {
  const file: unknown = typeof input === "string" ? JSON.parse(input) : input;
  if (!isOldFile(file)) return parseState(file, annotationSchema);
  // As one list of version 1 whose shapes name their page: the core knows how to read that.
  const shapes = file.pages.flatMap((page) => {
    const { pageNumber, shapes: onPage } = isRecord(page) ? page : {};
    if (typeof pageNumber !== "number" || !Array.isArray(onPage)) throw new Error("doodl: a page of the saved annotations has no number or no shapes");
    return onPage.map((shape: unknown) => (isRecord(shape) ? { ...shape, pageId: pdfPageId(pageNumber) } : shape));
  });
  return parseState({ version: 1, shapes }, annotationSchema, { pageId: pdfPageId(1) });
}
