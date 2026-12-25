# @n-uf/doodl-go

A ready-made studio to read, mark and draw in: text and PDF pages, with the marks beside them in the margin.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-go is young and still changing. Its components, props and styling are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> props and styles that need changes in your code. It has no file format of its own, but the drawings it shows use the
> JSON of `@n-uf/doodl` and `@n-uf/doodl-react-pdf`, which may change too. Pin an exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl-go/CHANGELOG.md) before you upgrade.

## Install

```sh
pnpm add @n-uf/doodl-go @n-uf/doodl @n-uf/doodl-react react react-dom
# for the PDF mode also
pnpm add react-pdf pdfjs-dist
```

## A studio for text

```tsx
import { DoodleGo } from "@n-uf/doodl-go";
import "@n-uf/doodl-go/styles.css";

export function Studio() {
  return <DoodleGo title="Reading notes" textContent={<p>What there is to read.</p>} />;
}
```

It is 640 pixels high (`--dg-height` changes that), or with `fill` as high as its parent. It goes by its own size, not the
window's, so it also works in a card or a side panel. Nothing of a PDF package is in this bundle.

## With PDFs

```tsx
import { useRef } from "react";
import { DoodleGo, type DoodleGoRef } from "@n-uf/doodl-go";
import { pdfMode } from "@n-uf/doodl-go/pdf";
import "@n-uf/doodl-go/styles.css";
import "@n-uf/doodl-go/pdf.css";

export function PdfStudio() {
  const studio = useRef<DoodleGoRef>(null);
  return <DoodleGo ref={studio} pdf={pdfMode({ worker: "/pdf.worker.min.mjs" })} defaultPdfSource="/contract.pdf" fill />;
}
```

`pdfMode()` may be called in the JSX. Its `worker` says where the pdf.js worker comes from; it is set up when the first
file opens, never by an import, and one you have configured yourself is left alone:

| `worker` | |
|---|---|
| `"/pdf.worker.min.mjs"` | an address: a file you serve, or Vite's `?url` |
| `{ type: "port", create: () => new PdfWorker() }` | a worker you make, for Vite's `?worker` or a strict content security policy |
| `"cdn"` (default) | the one of the installed version, from unpkg.com; `{ type: "cdn", baseUrl }` for another place |
| `"configured"` | you set `pdfjs.GlobalWorkerOptions`; nothing is ever loaded from a CDN |

## Props

Each of these is yours if you pass it, and the studio's own with its `default…`: `mode`, `theme`, `tool`, `pdfSource`,
`textTouch`, `toolRailExpanded`, `marginsOpen`, `marginsTab`. An `on…Change` tells of what a person asks for in both cases.

- `palettePreset`: `"folio"` (archival inks) or `"classic"` (doodl's blue and yellow).
- `renderConfig`: left out, highlights are painted with a marker whose look can be set; `{}` paints crisp boxes. Keep the
  object.
- `textDocument` or `defaultTextState`: the drawing of the text mode. `onDocumentChange` tells of each change of either mode.
- `textPointerPassThrough`: by default links and buttons of your `textContent` work while the select tool is idle;
  `"never"` keeps every press for the drawing.
- `slots`: a place of yours in each part, as an element or a function of `{ controller, tier }`: `title`, `topbarStart`,
  `topbarEnd`, `overflowMenuItems`, `propertyStripEnd`, `extraTabs`, `empty`, `renderNote` and `renderActions` (for each
  mark), and `margins` in place of the whole rail (`null`: none; an element of yours has the class `dg-margins`).

The ref has `controller`, `getDocument`, `loadPdf`, `openPdfPicker`, `exportJSON`, `importJSON`, `exportPage`, `undo`, `redo`,
`clear`, `locate`, `goToPage` and `focus`. It is one object for as long as the studio is there.

```ts
import type { DoodleGoRef } from "@n-uf/doodl-go";

export async function save(studio: DoodleGoRef): Promise<{ json: string; picture: Blob }> {
  return { json: studio.exportJSON(), picture: await studio.exportPage("png") };
}

export function restore(studio: DoodleGoRef, json: string): void {
  const result = studio.importJSON(json);
  if (!result.ok) console.error(result.error);
}
```

## A layout of your own

`@n-uf/doodl-go/blocks` has the parts, and `@n-uf/doodl-go/headless` the hooks under them, without any looks:

```tsx
import { useRef } from "react";
import { MarginStream, StudioProvider, TextDesk, ToolRail } from "@n-uf/doodl-go/blocks";
import { useMarkIndex, useStudioController, useStudioShortcuts } from "@n-uf/doodl-go/headless";
import "@n-uf/doodl-go/styles.css";

export function OwnStudio() {
  const root = useRef<HTMLDivElement>(null);
  const controller = useStudioController({ defaultTool: "text-highlight" });
  const index = useMarkIndex(controller.doc);
  useStudioShortcuts({ controller, getRoot: () => root.current });
  return (
    <StudioProvider controller={controller}>
      <div ref={root} className="dg-root" data-dg-theme="light">
        <ToolRail controller={controller} />
        <TextDesk controller={controller} />
        <MarginStream controller={controller} index={index} />
      </div>
    </StudioProvider>
  );
}
```

`createMarkIndex` is a plain function: it lists the marks of a document in reading order and by type, also in Node.

## Styles

| File | What for |
|---|---|
| `styles.css` | all of the studio; no other sheet is needed for the text mode |
| `pdf.css` | the PDF mode, beside `styles.css` |
| `tokens.css` | the custom properties alone (`--dg-ink`, `--dg-paper`, …), for parts you style yourself |

They are plain CSS in cascade layers, so your own rules win without `!important`. With Tailwind 4 the order of the imports
does not matter; with Tailwind 3 put its base in a layer: `@layer base { @tailwind base; }`. Scripts never import a stylesheet.

## Keys

The keys of the tools are those of `@n-uf/doodl-react`; the Keys tab of the margins lists them. They are for the studio that
has the focus or was pressed last, never for a field somebody types in. Escape closes what lies on top: a menu, the find
bar, the margins where they lie over the page, a drawing that is under way, then the selection.
