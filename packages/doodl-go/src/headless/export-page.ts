import type { DoodlDocument, PageId } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";
import { toCanvasBlob, toSVG } from "@n-uf/doodl/export";

/**
 * The marks of a page (default: the active one) as a file. What is under them, a PDF's page for instance, is not in it.
 * `scale` is the pixels per page unit of a PNG (default 2: sharp on a fine screen and in print).
 */
export async function exportPage(
  doc: DoodlDocument<AnnotationShape>,
  format: "svg" | "png",
  { pageId, scale = 2 }: { readonly pageId?: PageId; readonly scale?: number } = {}
): Promise<Blob> {
  const target = { doc, pageId };
  return format === "svg" ? new Blob([toSVG(target, doc.schema)], { type: "image/svg+xml" }) : toCanvasBlob(target, doc.schema, { scale });
}

/** Has the browser save a file. */
export function downloadBlob(blob: Blob, filename: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  // (the browser has not read it yet when `click` returns)
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
