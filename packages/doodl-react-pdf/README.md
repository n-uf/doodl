# @n-uf/doodl-react-pdf

PDF annotation components and hooks for React.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-react-pdf is young and still changing. Its API and the saved-annotation JSON (of
> `@n-uf/doodl/state`, from `usePdfAnnotations`) are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved annotations that need converting. Pin an exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl-react-pdf/CHANGELOG.md) before you upgrade.

## Install

```bash
pnpm add @n-uf/doodl-react-pdf @n-uf/doodl @n-uf/doodl-react react react-dom react-pdf@11.1.0 pdfjs-dist@6.5.438
```

Two pairs are supported: `react-pdf` 11 with `pdfjs-dist` 6 (11.1.0 with 6.5.438, as in the command above, is the pair
to start with), and `react-pdf` 10 with `pdfjs-dist` 5 (10.5.0 with 5.4.296).

The peer ranges also accept versions inside a security advisory (`pdfjs-dist` 5.6.83 up to 6.2.107): stay out of that
range. Install the same `pdfjs-dist` that your `react-pdf` pins (with pnpm, an `overrides` entry keeps one copy), as the
worker version has to match the API version.

Import browser-only components via dynamic import to avoid SSR issues.

## Annotate a PDF

```tsx
import { usePdfAnnotations, usePdfFind } from "@n-uf/doodl-react-pdf";

// client-only: import it dynamically where you render on a server
import { PdfAnnotationViewer } from "@n-uf/doodl-react-pdf/components";

export function Contract() {
  const { doc, annotations, exportAnnotations, importAnnotations } = usePdfAnnotations();
  return <PdfAnnotationViewer source="/contract.pdf" scale={1.5} viewMode="scroll" doc={doc} keyboard tool="text-highlight" />;
}
```

- One `DoodlDocument` holds the annotations of the whole PDF. A page has the id `pdfPageId(number)`, and an undo of
  its own. A page that is scrolled or turned away keeps both.
- With a `doc`, `keyboard` is off unless you set it, so that several views of one document do not each answer a key.
  Pass `keyboard` to one viewer. Or, if a popover or a toolbar of yours belongs to it, call `useDocumentKeyboard` (of
  `@n-uf/doodl-react`) once instead, on a wrapper that holds the viewer and that popover or toolbar.
- `exportAnnotations()` gives JSON of the format of `@n-uf/doodl/state`; `importAnnotations(json)` reads it, and what
  26.x saved. `parsePdfAnnotations` reads both without a component.
- To keep the shapes yourself, pass `annotations` (a map by page number) and `onAnnotationsChange` instead of `doc`.
- `PdfAnnotationPage` is one page, for a list or a viewer of your own. Give every page the same `doc`.
- The text tools are `text-highlight`, `text-underline`, `text-strikeout`, `text-squiggly` and `text-erase`. With
  `selectionMode="host"` a selection waits for `onPendingSelection` to commit or cancel it, and with
  `interceptErase` erasing does too. With `textTouch` a finger marks and erases text, and two fingers scroll and zoom;
  without it a finger scrolls.
- Highlights are crisp boxes. A `renderConfig` of `{ markupRenderer: organicMarker() }`, made once outside the
  component, paints them with a wavy marker.

## Find

`usePdfFind({ doc, pages, getTextLayer, getScale })` searches the text layers of the pages you name and shows the
matches on the pages of `doc`, on top of the annotations and never among them. `accept(text, start, end)` drops a
candidate before anything of it is measured. `<FindBar find={find} />` is a bar for it. Scroll to `find.activeMatch`
when `find.locateToken` changes; the match flashes by itself.

## Adjusting a mark you just drew

`PdfAnnotationViewer` and `PdfAnnotationPage` take `selectionAdjustingTools`, the core's
option of the same name (see `@n-uf/doodl-react`): the drawing tools with which a press on
the selected mark or its handles moves or resizes it instead of drawing. The default is all but the freehand and the
highlighter; `<PdfAnnotationViewer selectionAdjustingTools={[]} />` makes every tool always draw. Every page takes it,
and a change is applied in place.

## Cursors

Every tool has a cursor of its own, over the page and over its words. `cursors` on
`PdfAnnotationViewer` and `PdfAnnotationPage` replaces them (see `@n-uf/doodl-react`);
`cursors={false}` is the browser's own.

## Styles

`PdfAnnotationPage` needs no Tailwind: the annotation layer is placed with
inline styles, over the page it annotates. The `components` entry also imports
`@n-uf/doodl-react-pdf/styles/text-layer.css` (font scaling for the text
layer), scoped to the `data-doodl-page` wrapper `PdfAnnotationPage` renders, so
other `.textLayer` elements on your page keep their own styles. The import is in
the published build (a side-effect import of that subpath, resolved through the
package's `exports`), so a bundler that handles CSS (Next.js, Vite, webpack with
a CSS loader) picks it up with no step from you.

Where CSS imports from `node_modules` are not handled, or to order the stylesheets
yourself, import the page and the viewer from `@n-uf/doodl-react-pdf/unstyled`. It
imports no CSS. Import both stylesheets of the text layer once, in this order:

```tsx
import "react-pdf/dist/Page/TextLayer.css";
import "@n-uf/doodl-react-pdf/styles.css";
import { configureDefaultPdfWorker, PdfAnnotationViewer } from "@n-uf/doodl-react-pdf/unstyled";
```

`styles.css` is the same file as `styles/text-layer.css`, and does not contain
react-pdf's. Without react-pdf's the words are not placed over the page, so they show
and cannot be marked. `/unstyled` has `PdfAnnotationPage`, `PdfAnnotationViewer`,
`PdfDocument`, `pdfjs` and the worker helpers; `FindBar` and `PdfZoomControls` are in
`/components`. Like `/components` it is for the browser only, as pdf.js needs a page:
where you render on a server, import it dynamically.

`/components` loads the two stylesheets by itself in every 27.x release. That ends in
28.1.0: import them yourself from then on.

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

## Browser support

The latest Chrome, Edge, Firefox and Safari, as for `react-pdf` and pdf.js.

Without polyfills the floor is Safari and iOS 26.2. `pdfjs-dist` 6.5.438 (the
non-legacy build, which `react-pdf` 11.1 installs and the doodl studio uses)
calls newer JavaScript built-ins without checking that they exist. On an older
browser a PDF then fails to open. The table was read from the installed 6.5.438
build (`build/pdf.mjs` and `build/pdf.worker.mjs`), and each row was tried by
deleting that one built-in by hand, in the page and in the worker, and opening
the four sample PDFs of the doodl studio (render, text layer, annotations) in
Chrome 158 with no polyfill. It has not been run against 5.x:
`pdfjs-dist` 5.7.284 also called `Uint8Array.fromBase64` and `toBase64` and
iterated a `ReadableStream` with `for await` on the paths a page takes, and
6.5.438 does not, so the 5.x floor can be higher than this one; `react-pdf`
10.4 on its own installs `pdfjs-dist` 5.4.296, which has not been checked. The
first Safari version with each built-in (from MDN's compatibility data, 8.1.13,
checked 2026-12-12; iOS has the same version numbers):

| Built-in                                                                | First Safari | Missing, on its own |
| ----------------------------------------------------------------------- | ------------ | ------------------- |
| `Promise.withResolvers`                                                 | 17.4         | no PDF opens |
| `Iterator` (the global of the iterator helpers; both files read `Iterator.prototype` when they load) | 18.4 | no PDF opens: a ReferenceError as pdf.js loads |
| `URL.parse` (link and base URLs)                                        | 18.0         | the sample PDFs open (not reached by them) |
| `Response.prototype.bytes` (fetching CMaps, fonts and wasm; compressed streams) | 18.0 | the sample PDFs open (not reached by them) |
| `Promise.try`                                                           | 18.2         | no PDF opens |
| `Uint8Array.prototype.toHex` (the worker's fingerprint of every document) | 18.2       | no PDF opens |
| `Map` and `WeakMap` `getOrInsert`, `getOrInsertComputed`                | 26.2         | no PDF opens |
| `Math.sumPrecise` (rebuilding a font; XFA layout)                       | 26.2         | the sample PDFs open, but the console warns `Math.sumPrecise is not a function` where pdf.js rebuilds a font, so that text may be drawn in another font |

pdf.js also uses built-ins that it checks for itself (`Float16Array`,
`ImageDecoder`, `Iterator.prototype.join`) or reaches only for forms, annotation
editing, a custom range transport or a font it cannot load through the font
API (`Uint8Array.fromBase64` and `toBase64`, `Blob.prototype.bytes`, `for await`
over a `ReadableStream`, iterator helpers such as `.values().some()`). They are
not in the table: deleted one at a time, the sample PDFs still open, render and
give their text. Neither are built-ins that Safari 17.4 already has
(`AbortSignal.any`, `ArrayBuffer.prototype.transferToFixedLength`).

An app that must run on an older Safari needs two things:

1. Polyfill these built-ins on the page, each only where it is missing, before
   pdf.js loads. Never replace a native one. Safari before 18.4 has no global
   `Iterator`, so that one has to be defined too, with the real iterator
   prototype as its `prototype` (pdf.js adds `join` there itself, and calls the
   helpers `some`, `find`, `filter` and `toArray` on a few paths: forms, XFA,
   some colour spaces). pdf.js 6 throws while its file is evaluated, not at
   first use, so this must run before pdf.js is imported, on the page and in the
   worker.
2. Do the same in the pdf.js worker. A worker is a separate global, so the
   page's polyfills do not reach it. Point `GlobalWorkerOptions.workerSrc` at a
   small blob module that installs the polyfills and then imports the real
   worker. In the sketch below one self-contained function serves both: it runs
   on the page and is sent to the worker as source text.

```ts
import { pdfjs, pdfWorkerCdnUrl } from "@n-uf/doodl-react-pdf/components";

// Yours: installs each missing built-in on `globalThis`, using nothing outside
// its own body (it is sent to the worker as text).
function installPolyfills(): void {
  /* ... */
}

installPolyfills(); // the page: run before pdf.js is first used

const source =
  `(${installPolyfills.toString()})();\n` +
  // pdf.js's main-thread fallback imports `workerSrc` and reads this export
  `export const { WorkerMessageHandler } = await import(${JSON.stringify(pdfWorkerCdnUrl())});`;

pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
  new Blob([source], { type: "text/javascript" }),
);
```

`configureDefaultPdfWorker()` leaves a `blob:` `workerSrc` as it is, so call it
before or after, or not at all. If your site sets a Content Security Policy, it
must allow `worker-src blob:`. To keep current browsers on the plain CDN worker,
build the blob only when a built-in is missing (`typeof Promise.try !==
"function"` and so on).

The doodl studio runs this setup (`apps/web/lib/pdf-polyfills.ts`). An
earlier run with `pdfjs-dist` 5.7.284 was in Safari on iOS 17.5. With 6.5.438 it was tried in
Chrome, with the missing built-ins deleted by hand in the page and in the
worker, and in Safari on an iPhone 15 Pro simulator with iOS 17.5, not a
device, running the production studio with its polyfills: a PDF opens and
draws, a finger drag with Rectangle makes a mark, and the text under it is read.
Not tried there: marking text by finger, find, desktop Safari and a real phone.
Older versions have not been checked.

### The legacy build

`pdfjs-dist` 6.5.438 also ships a `legacy` build (`pdfjs-dist/legacy/build/pdf.mjs`
and `pdf.worker.mjs`). Read in the installed files, it carries its own copies of
`Iterator` and its helpers, `Promise.try`, `URL.parse`, the `Uint8Array` base64
and hex methods, `Blob` and `Response` `bytes`, the `Map` and `WeakMap` methods and
`Math.sumPrecise`, so every row of the table above is covered. It still calls
`Promise.withResolvers`, `AbortSignal.any` and
`ArrayBuffer.prototype.transferToFixedLength` (Safari 17.4), which are not
polyfilled in it. pdf.js's FAQ lists Safari 18 and newer as supported for the
legacy build, so on its own it is not known to reach older versions.

`react-pdf` 10.4 and 11.1 have no option for it: they import the bare `pdfjs-dist`. To use
the legacy build, alias `pdfjs-dist` to `pdfjs-dist/legacy/build/pdf.mjs` in
your bundler, and set `GlobalWorkerOptions.workerSrc` yourself to the matching
legacy worker. `@n-uf/doodl-react-pdf` takes `pdfjs` from `react-pdf`, so it
uses the aliased build. `pdfWorkerCdnUrl()` and `configureDefaultPdfWorker()`
build the URL of the standard worker (`build/pdf.worker.min.mjs`), so they do
not give you the legacy one. We have not tried this setup.

### Safari text selection

Safari reads only `-webkit-user-select` until it supports unprefixed
`user-select` (macOS Safari 27.3 per MDN, checked 2026-12-07; MDN lists only the
prefixed property for iOS). From 26.12.0 the text
marker sets `-webkit-user-select: text` on its container while it is enabled,
and puts back the value the container had before when it is disabled. A host
needs to do nothing.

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
