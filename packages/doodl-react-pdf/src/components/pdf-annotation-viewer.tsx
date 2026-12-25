"use client";

/**
 * `PdfAnnotationViewer` of `@n-uf/doodl-react-pdf/components`: the viewer of `./pdf-annotation-viewer-core`, and the
 * two stylesheets of its pages' text layers. It imports them itself, as its pages come from the core.
 *
 * @deprecated The implicit CSS loading (these two imports, not the component) ends in 28.1.0. Import the viewer from
 * `@n-uf/doodl-react-pdf/unstyled` instead, and the stylesheets yourself, in this order:
 * `react-pdf/dist/Page/TextLayer.css`, `@n-uf/doodl-react-pdf/styles.css`.
 */

// Side-effect: transparent, page-sized text layer for find/selection.
import "react-pdf/dist/Page/TextLayer.css";
// Side-effect: font scaling for the text layer (pdfjs 5 and 6), scoped to [data-doodl-page].
import "../styles/text-layer.css";

export {
  PdfAnnotationViewer,
  type PdfAnnotationViewerHandle,
  type PdfAnnotationViewerProps,
} from "./pdf-annotation-viewer-core";
