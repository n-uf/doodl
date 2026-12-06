# @n-uf/doodl-react-pdf

## Unreleased

- New: the Text tool works on a PDF page. `PdfAnnotationPage` and `PdfAnnotationViewer` take `textStyle` and `onTextStyleChange`, named and behaving as on `<Doodl>` (new text takes the style; only the fields that changed are sent, so a value set through the page's controller survives a change of another field). With the Text tool a click on a page opens the inline editor of `@n-uf/doodl-react` at the click point, scaled with the page; Enter commits one text shape to that page's layer, a double-click on placed text edits it, Escape cancels. Before, the tool fell back to the browser's `prompt()`. A page that goes away with an editor open (a page change, scroll virtualisation) commits what is typed first. A read-only page opens no editor, and the page's text layer, the marker and find overlays are unchanged. Each page has its own text style: in the viewer's single mode a page change remounts the page, so pass `textStyle` to keep it. On a touch screen or with a pen the editor opens on a tap (on its click, at the touch point, with focus), not at the start of a swipe: scrolling the page with a finger opens nothing and does not raise the keyboard; a move of more than 8 px, a long press, a cancelled touch or a second finger does not open it either. The mouse opens it on press.
- Fix: `usePdfAnnotations().getAllShapesFlat()` was one render stale (it read a ref that an effect updated after the render). It, `getPageAnnotations` and `exportAnnotations` now derive from the render's state, and change identity when the annotations change (the flat list is memoised).
- Fix: `PdfAnnotationPage` and the viewer's scroll column position with inline styles instead of Tailwind classes, so the annotation layer sits exactly over the page without Tailwind. `PdfAnnotationPage` sets `data-doodl-page` on its wrapper.
- Change: the text-layer stylesheet (pdfjs-5 font scaling, invisible glyphs, selection colours) moved here from `@n-uf/doodl-react`, as `@n-uf/doodl-react-pdf/styles/text-layer.css`. It is scoped to `[data-doodl-page]`, so another `.textLayer` on the page keeps its own styles, and the `components` entry imports it (the published build keeps a side-effect import of that subpath, and `sideEffects` lists the entry and the CSS). Only where CSS imports from packages are not handled (Node SSR with no CSS loader) import it yourself.
- New `UsePdfFindOptions.accept`: `usePdfFind` passes it to every page's `findTextInTextLayerDetailed` (see the find option `accept` in the changelog of `@n-uf/doodl`). Read when a search runs, like `getTextLayer`: a new function is used from the next search on and does not start one (`refresh()` does). Left out, nothing changes.

## 26.11.1 — 2026-11-13

- No changes of its own; follows `@n-uf/doodl` 26.11.1. `usePdfFind` gets the improved text search (normalisation, no duplicate overlapping matches).

## 26.11.0 — 2026-11-07

- Annotation sync no longer logs to the console.
- The first release published from CI: npmjs through trusted publishing, with provenance, and GitHub Packages. All four doodl packages share the version.

## 26.7.0

- Initial extract from `pdf-n-uf` workspace (`@n-uf/doodl-react-pdf`) into standalone `@n-uf/doodl-react-pdf`.
