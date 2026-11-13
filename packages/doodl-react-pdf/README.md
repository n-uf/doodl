# @n-uf/doodl-react-pdf

PDF annotation components and hooks for React.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-react-pdf is young and still changing. Its API and the saved-annotation JSON (the per-page
> `SerializedPageAnnotations` from `usePdfAnnotations`) are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved annotations that need converting. Pin an exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl-react-pdf/CHANGELOG.md) before you upgrade.

## Install

```bash
pnpm add @n-uf/doodl-react-pdf @n-uf/doodl @n-uf/doodl-react react react-dom react-pdf pdfjs-dist
```

Import browser-only components via dynamic import to avoid SSR issues.

## PDF.js worker (CDN)

`react-pdf` needs `pdfjs.GlobalWorkerOptions.workerSrc` set to a worker whose
version matches `pdfjs-dist`. Bundler `?url` worker imports are brittle, so use
the shared helper (version-pinned jsDelivr CDN) instead of hand-rolling the URL:

```ts
import { configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";

configureDefaultPdfWorker(); // idempotent; call once before rendering a PDF
```

It only sets `workerSrc` when unset or still on react-pdf/pdf.js placeholders
like `pdf.worker.mjs` (pass `{ force: true }` to override a real URL, or
`{ version }` to pin a specific build). `pdfWorkerCdnUrl(version?)` returns the
URL without mutating global state.

## One document for all pages

`PdfAnnotationViewer` owns one annotation document for all its pages (a
`@n-uf/doodl` `AnnotationDocument`), in `single` and `scroll` view alike. That gives
a multi-page PDF:

- **one selection**: selecting a mark on page 2 deselects the one on page 1; clicking
  empty paper or the gap between pages deselects; Delete removes exactly what is
  highlighted;
- **one undo history**: Ctrl/Cmd+Z undoes your last step wherever it was, one step per
  keypress, and zooming keeps it (so does leaving a page in `single` view). In `single`
  view an undo that changed another page shows that page; in `scroll` view it scrolls
  that page into view;
- **one keyboard**: keys act while focus is inside the viewer (a click on a page puts it
  there), never while you type in an input. Arrow keys nudge the selected marks (1 unit,
  Shift 10); with nothing selected they keep turning pages in `single` view.

The viewer creates the document itself. To read selection and history (a toolbar's Undo
button, "3 marks selected") create it yourself and pass it in:

```tsx
import { useAnnotationDocument, useDocumentHistory, useDocumentSelection } from "@n-uf/doodl-react";

function Annotator({ source, scale }) {
  const doc = useAnnotationDocument({ tool: "rect" });
  const { canUndo } = useDocumentHistory(doc);
  const { ids } = useDocumentSelection(doc);

  return (
    <>
      <button disabled={!canUndo} onClick={() => doc.undo()}>Undo</button>
      <span>{ids.length} selected</span>
      <PdfAnnotationViewer source={source} scale={scale} viewMode="scroll" document={doc} />
    </>
  );
}
```

With `document`, `tool`, `style` and `readOnly` are applied to it only when given. Without
it, `ref.current.getDocument()` returns the viewer's own. `onSelectionChange` and
`onHistoryChange` report for the whole document; `onAnnotationsChange(page, shapes)` also
fires for undo/redo on a page that is not mounted. `controllerRef` still exposes the
controller of the shown page in `single` view; its undo/redo act on the document.

`PdfAnnotationPage` takes `pageId` (default: the page number) and joins the document of
the nearest `AnnotationDocumentProvider`; without a provider it keeps a private document,
as before.

## Tailwind v4: `@source` class tokens

Exported chrome tokens (`PDF_ZOOM_PERCENT_BUTTON_CLASS`, `PDF_ZOOM_STEP_BUTTON_CLASS`,
`PDF_FIT_CYCLE_BUTTON_CLASS`, `FIND_BAR_*`) are string constants. Tailwind only
emits utilities it sees in scanned files — **importing a constant does not
prevent purge**.

In the host app CSS:

```css
@import "tailwindcss";
@source "../node_modules/@n-uf/doodl-react-pdf/src/**/*.{ts,tsx}";
/* or, for published installs that ship only dist: */
@source "../node_modules/@n-uf/doodl-react-pdf/dist/**/*.{js,mjs,cjs}";
```

Without `@source`, fixed widths (`w-[7ch]`, `size-6`, …) never apply and
toolbar controls stay content-sized.

**Prefer the purge-proof `style` tokens** when hosting under a foreign Tailwind
app: `PDF_ZOOM_PERCENT_BUTTON_STYLE`, `PDF_ZOOM_STEP_BUTTON_STYLE`,
`PDF_FIT_CYCLE_BUTTON_STYLE`, `FIND_BAR_MATCH_COUNT_STYLE`. These set
`width` / `fontVariantNumeric: "tabular-nums"` / monospace inline so ##% vs
###% cannot jump even if utilities are purged.
