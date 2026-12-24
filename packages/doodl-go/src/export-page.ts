import type { DoodlDocument, PageId } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";
import { toCanvasBlob, toSVG } from "@n-uf/doodl/export";

/** Pixels per page unit of a PNG: sharp on a fine screen and in print. */
const PNG_SCALE = 2;

/** The marks of a page (default: the active one) as a file. What is under them, a PDF's page for instance, is not in it. */
export async function exportPage(doc: DoodlDocument<AnnotationShape>, format: "svg" | "png", pageId?: PageId): Promise<Blob> {
  const target = { doc, pageId };
  return format === "svg"
    ? new Blob([toSVG(target, doc.schema)], { type: "image/svg+xml" })
    : toCanvasBlob(target, doc.schema, { scale: PNG_SCALE });
}

/** Has the browser save a file. */
export function download(blob: Blob, name: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // (the browser has not read it yet when `click` returns)
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
