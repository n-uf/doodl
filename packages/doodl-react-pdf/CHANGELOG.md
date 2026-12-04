# @n-uf/doodl-react-pdf

## Unreleased

- Fix: `usePdfAnnotations().getAllShapesFlat()` was one render stale (it read a ref that an effect updated after the render). It, `getPageAnnotations` and `exportAnnotations` now derive from the render's state, and change identity when the annotations change (the flat list is memoised).
- Fix: `PdfAnnotationPage` and the viewer's scroll column position with inline styles instead of Tailwind classes, so the annotation layer sits exactly over the page without Tailwind. `PdfAnnotationPage` sets `data-doodl-page` on its wrapper.
- Change: the text-layer stylesheet (pdfjs-5 font scaling, invisible glyphs, selection colours) moved here from `@n-uf/doodl-react`, as `@n-uf/doodl-react-pdf/styles/text-layer.css`. It is scoped to `[data-doodl-page]`, so another `.textLayer` on the page keeps its own styles, and the `components` entry imports it (the published build keeps a side-effect import of that subpath, and `sideEffects` lists the entry and the CSS). Only where CSS imports from packages are not handled (Node SSR with no CSS loader) import it yourself.

## 26.11.1 — 2026-11-13

- No changes of its own; follows `@n-uf/doodl` 26.11.1. `usePdfFind` gets the improved text search (normalisation, no duplicate overlapping matches).

## 26.11.0 — 2026-11-07

- Annotation sync no longer logs to the console.
- The first release published from CI: npmjs through trusted publishing, with provenance, and GitHub Packages. All four doodl packages share the version.

## 26.7.0

- Initial extract from `pdf-n-uf` workspace (`@n-uf/doodl-react-pdf`) into standalone `@n-uf/doodl-react-pdf`.
