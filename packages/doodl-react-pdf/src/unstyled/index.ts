/**
 * The page and the viewer without a stylesheet: nothing here imports CSS, so it loads where a bundler does not handle
 * CSS from packages. Import the two stylesheets of the text layer yourself, once, in this order:
 *
 * @example
 * ```tsx
 * import "react-pdf/dist/Page/TextLayer.css";
 * import "@n-uf/doodl-react-pdf/styles.css";
 * import { PdfAnnotationViewer } from "@n-uf/doodl-react-pdf/unstyled";
 * ```
 */

export { PdfAnnotationPage, type PdfAnnotationPageProps } from "../components/pdf-annotation-page-core";
export {
  PdfAnnotationViewer,
  type PdfAnnotationViewerHandle,
  type PdfAnnotationViewerProps,
} from "../components/pdf-annotation-viewer-core";

// Of the same react-pdf as the page above, so that they share its React context
export { Document as PdfDocument, pdfjs } from "react-pdf";

export {
  configureDefaultPdfWorker,
  pdfWorkerCdnUrl,
  type ConfigureDefaultPdfWorkerOptions,
} from "../components/pdf-worker";
