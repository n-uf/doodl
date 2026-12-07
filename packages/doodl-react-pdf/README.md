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

## Styles

`PdfAnnotationPage` needs no Tailwind: the annotation layer is placed with
inline styles, over the page it annotates. The `components` entry also imports
`@n-uf/doodl-react-pdf/styles/text-layer.css` (pdfjs-5 font scaling for the text
layer), scoped to the `data-doodl-page` wrapper `PdfAnnotationPage` renders, so
other `.textLayer` elements on your page keep their own styles. The import is in
the published build (a side-effect import of that subpath, resolved through the
package's `exports`), so a bundler that handles CSS (Next.js, Vite, webpack with
a CSS loader) picks it up with no step from you. Where CSS imports from
`node_modules` are not handled (a plain Node SSR build with no CSS loader), import
that file in your own entry instead.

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

Without polyfills the floor is Safari and iOS 27. `pdfjs-dist` 5.7.284 (the
non-legacy build, which the doodl studio uses through a package override) calls
newer JavaScript built-ins without checking that they exist. On an older browser
a PDF then fails to open, or its text layer stays empty. `react-pdf` 10.4 on its
own installs `pdfjs-dist` 5.4.296, which has not been checked. The first Safari
version with each built-in (from MDN's compatibility data, checked 2026-12-07;
iOS has the same version numbers):

| Built-in                                                                | First Safari |
| ----------------------------------------------------------------------- | ------------ |
| `Promise.withResolvers`                                                 | 17.4         |
| `URL.parse`                                                             | 18.0         |
| `Blob.prototype.bytes`, `Response.prototype.bytes`                      | 18.0         |
| `Promise.try`                                                           | 18.2         |
| `Uint8Array.fromBase64`, `toBase64`, `toHex`                            | 18.2         |
| `Map` and `WeakMap` `getOrInsert`, `getOrInsertComputed`; `Math.sumPrecise` | 26.2     |
| `ReadableStream` async iteration (`values()`, `Symbol.asyncIterator`)   | 27           |

pdf.js also uses built-ins that it checks for itself (`Float16Array`,
`ImageDecoder`) or reaches only for forms, annotation editing or a custom range
transport (iterator helpers). They are not in the table, and neither are
built-ins that Safari 17.4 already has (`AbortSignal.any`,
`ArrayBuffer.prototype.transferToFixedLength`, `Set.prototype.intersection`).

An app that must run on an older Safari needs two things:

1. Polyfill these built-ins on the page, each only where it is missing, before
   pdf.js loads. Never replace a native one.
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

The doodl studio runs this setup on iOS 17.5 Safari. Older versions have not
been checked.

### The legacy build

`pdfjs-dist` 5.7 also ships a `legacy` build (`pdfjs-dist/legacy/build/pdf.mjs`
and `pdf.worker.mjs`) that carries its own copies of most of these built-ins:
`Promise.withResolvers`, `Promise.try`, `URL.parse`, the `Uint8Array` base64 and
hex methods, `Blob` and `Response` `bytes`, the `Map` and `WeakMap` methods and
`Math.sumPrecise`. It does not cover one, so you still polyfill it on the page
and in the worker: `ReadableStream` async iteration (the page reads text with
`for await`, so without it the text layer stays empty). pdf.js's FAQ lists
Safari 18 and newer as supported for the legacy build, so on its own it is not
known to reach older versions.

`react-pdf` 10.4 has no option for it: it imports the bare `pdfjs-dist`. To use
the legacy build, alias `pdfjs-dist` to `pdfjs-dist/legacy/build/pdf.mjs` in
your bundler, and set `GlobalWorkerOptions.workerSrc` yourself to the matching
legacy worker. `@n-uf/doodl-react-pdf` takes `pdfjs` from `react-pdf`, so it
uses the aliased build. `pdfWorkerCdnUrl()` and `configureDefaultPdfWorker()`
build the URL of the standard worker (`build/pdf.worker.min.mjs`), so they do
not give you the legacy one. We have not tried this setup.

### Safari text selection

Safari reads only `-webkit-user-select` until it supports unprefixed
`user-select` (macOS Safari 27.3 per MDN, checked 2026-12-07; MDN lists only the
prefixed property for iOS). In the next release the text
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
