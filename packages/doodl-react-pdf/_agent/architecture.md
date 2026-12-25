# doodl-react-pdf architecture

`react-pdf` pages under the layers of `@n-uf/doodl-react`: one `DoodlDocument` for a PDF, with a page for each PDF page. See [_agent/architecture.md](../../../_agent/architecture.md) for repo-wide tiers, canonical v2.x terms, and invariants.

```mermaid
flowchart TD
  usePdfAnnotations --> doc[(DoodlDocument)]
  PdfAnnotationViewer --> PdfAnnotationPage
  PdfAnnotationPage --> Page["react-pdf Page: canvas and text layer"]
  PdfAnnotationPage --> PageAnnotationLayer --> doc
  usePdfFind --> index["createTextLayerIndex, findTextInLayerDetailed"]
  usePdfFind -- ephemeral entries --> doc
  PdfZoomControls --> usePdfViewportScale
```

## Files

| File | What it owns |
|---|---|
| `pdf-document.ts` | page ids (`pdfPageId`: the number as text) and reading saved annotations, also those of 26.x |
| `hooks/use-pdf-annotations.ts` | the document of a PDF, and what it says by page number |
| `hooks/use-pdf-find.ts` | search over the mounted text layers, the active match, and its highlights |
| `hooks/use-pdf-text-layer.ts` | finding react-pdf's text layer element |
| `hooks/use-pdf-viewport-scale.ts`, `fit-scale.ts`, `use-cycling-fit-mode.ts` | zoom and fit |
| `components/pdf-annotation-page-core.tsx` | one page: react-pdf's, and the layer over it |
| `components/pdf-annotation-viewer-core.tsx` | the document's pages, one at a time or all |
| `components/pdf-annotation-page.tsx`, `pdf-annotation-viewer.tsx` | the same two for `/components`, with the stylesheets (until 28.1.0) |
| `unstyled/index.ts` | the `/unstyled` entry: the page, the viewer and the worker helpers, without CSS |
| `utils/annotation-display.ts` | re-exports of `@n-uf/doodl-react`'s labels, icons and order |
| `components/find-bar.tsx`, `pdf-zoom-controls.tsx` | optional controls |

## Rules

- **The main entry is SSR-safe.** What imports `react-pdf` is only in `/components` and `/unstyled`.
- **CSS comes in by `/components` only (until `28.1.0`).** No `-core` module imports a stylesheet, nor what it imports
  (`unstyled-bundle.test.ts`). The two wrappers with the stylesheets are in `sideEffects`, so no bundler drops them.
  Consumers using `@n-uf/doodl-react-pdf/unstyled` must import `react-pdf/dist/Page/TextLayer.css` first and
  `@n-uf/doodl-react-pdf/styles.css` (alias of `./styles/text-layer.css`) second so the scoped overrides win.
- **One document.** The viewer hands its document to every page, and binds the keys, settings and events once.
  A page that is not mounted keeps its shapes and its undo.
- **An undo for each page.** `usePdfAnnotations` and the viewer's own document use `history: { mode: "per-page" }`, and in
  single mode the page that is shown is the active one.
- **Search hits are not annotations.** With a `doc` they are ephemeral entries of the actor `pdf-find`: in no
  transaction, no undo and no file. `getShapesForPage` is for a host that shows them itself. The active one flashes by
  `doc.effects.pingBounds`, which the document keeps with its start time, so a page that is mounted by the jump shows it.
- **`accept` is asked first.** `usePdfFind` hands it to the core, which asks it before it joins or measures a match.
- **The text-layer stylesheet** (`src/styles/text-layer.css`, exported as `./styles.css`) is scoped to
  `[data-doodl-page]`, the wrapper `PdfAnnotationPage` renders. Its `--font-height` `font-size` rule is gated to
  `span[style*="--font-height"]` so `react-pdf@10` + `pdfjs-dist@5.4.296` (which writes inline `font-size`/`transform`
  without setting `--font-height`, while `react-pdf`'s CSS defaults `--font-height: 0`) keeps its real glyph sizes;
  the `transform` rule also lists `.markedContent span:not(.markedContent)` to win on tagged PDFs against
  `--min-font-size` scaling.
