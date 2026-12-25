"use client";

/**
 * `PdfAnnotationPage` of `@n-uf/doodl-react-pdf/components`: the page of `./pdf-annotation-page-core`, and the two
 * stylesheets of its text layer.
 *
 * @deprecated The implicit CSS loading (these two imports, not the component) ends in 28.1.0. Import the page from
 * `@n-uf/doodl-react-pdf/unstyled` instead, and the stylesheets yourself, in this order:
 * `react-pdf/dist/Page/TextLayer.css`, `@n-uf/doodl-react-pdf/styles.css`.
 */

// Side-effect: transparent, page-sized text layer for find/selection.
import "react-pdf/dist/Page/TextLayer.css";
// Side-effect: font scaling for the text layer (pdfjs 5 and 6), scoped to [data-doodl-page].
import "../styles/text-layer.css";

export { PdfAnnotationPage, type PdfAnnotationPageProps } from "./pdf-annotation-page-core";
