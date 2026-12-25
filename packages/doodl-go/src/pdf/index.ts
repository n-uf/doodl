/**
 * @n-uf/doodl-go/pdf
 *
 * The PDF part of the studio, and its pieces for a layout of your own. Importing it sets up nothing: the pdf.js worker
 * starts with the first PDF. The styles are in a stylesheet of their own.
 */

export { pdfMode, type PdfModeDeskProps, type PdfModeOptions } from "./pdf-mode";
export { PdfDesk, type PdfDeskProps } from "./pdf-desk";
export { PdfControls, type PdfControlsProps } from "./pdf-controls";
export { PdfFindBar, type PdfFindBarProps } from "./pdf-find-bar";
export {
  ensurePdfWorker,
  isHostWorkerConfigured,
  normalizePdfWorkerOption,
  type PdfWorkerOption,
  type PdfWorkerResult,
  type PdfWorkerStrategy,
} from "./worker";
export {
  extractTextFromPdfContent,
  hydrateUnmountedPdfPages,
  type HydratePageRequest,
  type HydratePageResult,
  type HydratePdfPagesOptions,
  type PdfDocumentLike,
  type PdfPageLike,
  type PdfTextItemLike,
  type PdfViewportLike,
} from "./pdf-hydrate";
export type { PageDimensions, PageRenderResult, PdfFitMode, PdfSource, PdfViewMode } from "@n-uf/doodl-react-pdf";
