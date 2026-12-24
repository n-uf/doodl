# doodl-react-pdf architecture

`react-pdf` pages under the layers of `@n-uf/doodl-react`: one `DoodlDocument` for a PDF, with a page for each PDF page.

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
| `components/pdf-annotation-page.tsx` | one page: react-pdf's, and the layer over it |
| `components/pdf-annotation-viewer.tsx` | the document's pages, one at a time or all |
| `components/find-bar.tsx`, `pdf-zoom-controls.tsx` | optional controls |

## Rules

- **The main entry is SSR-safe.** What imports `react-pdf` is only in `/components`.
- **One document.** The viewer hands its document to every page, and binds the keys, settings and events once.
  A page that is not mounted keeps its shapes and its undo.
- **An undo for each page.** `usePdfAnnotations` and the viewer's own document use `history: { mode: "per-page" }`, and in
  single mode the page that is shown is the active one.
- **Search hits are not annotations.** With a `doc` they are ephemeral entries of the actor `pdf-find`: in no
  transaction, no undo and no file. `getShapesForPage` is for a host that shows them itself. The active one flashes by
  `doc.effects.pingBounds`, which the document keeps with its start time, so a page that is mounted by the jump shows it.
- **`accept` is asked first.** `usePdfFind` hands it to the core, which asks it before it joins or measures a match.
- **The text-layer stylesheet** is scoped to `[data-doodl-page]`, the wrapper `PdfAnnotationPage` renders.
