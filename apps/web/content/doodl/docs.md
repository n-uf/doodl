# Page copy: docs (hub)

- url: `/docs`
- main keyword: doodl documentation
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-25), FAQPage
- title: doodl documentation: React annotation and drawing guides [56]
- description: The doodl documentation: install it, draw on a React canvas, highlight text on PDF pages, annotate images and save the marks as JSON. [133]
- h1: doodl documentation

## Intro

The doodl documentation covers four npm packages for drawing and annotating in the browser: how to install them, draw on a React canvas, mark up PDF pages and images, and save the result as JSON. Everything here is for version 27.1.1, published on 25 December 2026. The API is not final.

## Key takeaways

- 27.1.0 is version 2 of doodl: a new engine with a new API. Code written for 26.x has to be changed, and [the upgrade guide](/docs/upgrade-from-26) lists what. Drawings saved with 26.x open.
- Four packages share one version: the core, React bindings, React with PDF, and a ready-made UI.
- The quickstart below gets a canvas on screen and saved in three steps.
- Pin an exact version. Versions are dates, and any release may break things.
- The licence is PolyForm Perimeter 1.0.1: source-available, not open source.

## Quickstart in three steps

**1. Install.**

```bash
pnpm add @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react react-dom
```

The React components place everything with inline styles, so a canvas needs no Tailwind and no stylesheet.

**2. Mount a canvas.** `<DoodlCanvas />` is a canvas with the tools, undo, keys and an editor for text. A mouse, a finger or a pen draws on it.

```tsx
import { useRef } from "react";
import { DoodlCanvas, type DoodlCanvasRef } from "@n-uf/doodl-react";

export function Board() {
  const drawing = useRef<DoodlCanvasRef>(null);

  return (
    <>
      <button onClick={() => drawing.current?.doc.setTool("arrow")}>Arrow</button>
      <DoodlCanvas
        ref={drawing}
        width={800}
        height={500}
        initialTool="freehand"
        style={{ outline: "1px solid #d4d4d8" }} // an empty canvas is transparent and has no edge
      />
    </>
  );
}
```

`drawing.current.doc` is the drawing itself: its shapes, tool, styles, selection and undo. Without `width` and `height` the canvas fills its parent and follows it, so give the parent a size.

**3. Save the drawing.** `exportJSON()` returns the drawing as a JSON string, and `importJSON()` puts it back.

```ts
import type { DoodlCanvasRef } from "@n-uf/doodl-react";

export function save(drawing: DoodlCanvasRef): void {
  localStorage.setItem("drawing", drawing.exportJSON());
}

export function open(drawing: DoodlCanvasRef): void {
  const json = localStorage.getItem("drawing");
  if (json) drawing.importJSON(json);
}
```

For PDFs, add `@n-uf/doodl-react-pdf` with `react-pdf` 11.1.0 and `pdfjs-dist` 6.5.438, and follow the PDF guides below.

## Guides

- [Upgrade from 26.x](/docs/upgrade-from-26): old name to new name for each package, and what compiles but behaves differently.
- [React drawing canvas](/docs/react-drawing-canvas): the `<DoodlCanvas />` component, tools, style, undo and redo, export as SVG or PNG, with a table against react-sketch-canvas and react-canvas-draw.
- [Annotate a PDF in React](/docs/react-pdf-annotation): shapes, arrows, freehand lines and text over PDF pages, with load and save.
- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text): highlight, underline or strike out text, read the words back, save the marks. Also covers plain HTML text.
- [Annotate an image in React](/docs/react-image-annotation): marks that stay on the same spot at any size, and boxes for COCO, Pascal VOC, YOLO and W3C.
- [Save a canvas drawing as JSON](/docs/drawing-json-format): the saved document, field by field, and a round trip.
- [React PDF annotation libraries compared](/compare/react-pdf-annotation-libraries): doodl next to react-pdf-highlighter, EmbedPDF and the commercial SDKs, with dates on every row.

## Packages

| Package | What it is | Needs |
|---|---|---|
| `@n-uf/doodl` | Vanilla core: shapes, documents, views, undo, text marking, export, JSON | nothing |
| `@n-uf/doodl-react` | `<DoodlCanvas />`, `<ImageAnnotation />`, `<PageAnnotationLayer />` and hooks | React 19 |
| `@n-uf/doodl-react-pdf` | `PdfAnnotationViewer`, `usePdfAnnotations`, find, worker helper | React 19, `react-pdf` 11 with `pdfjs-dist` 6, or 10 with 5 |
| `@n-uf/doodl-go` | Ready-made UI with toolbar, style bar, PDF and TEXT modes | the other three; `react-pdf` and `pdfjs-dist` are optional peers |

The core has ten entries, and a bundle holds only what you import: `@n-uf/doodl` (schema, document, view, select tool), `/shapes`, `/render`, `/models`, `/text-layer`, `/history`, `/keyboard`, `/effects`, `/export` and `/state`. In `@n-uf/doodl-react-pdf`, components come from `/components` and hooks from `/hooks`.

### Size of the core

From the README of 27.1.1: gzip (level 9) of a minified bundle of the ES module build, without React and the React packages.

| What you import | Size |
|---|---|
| `createRenderer`, `rectPainter` (showing one shape) | 2.0 kB |
| `createRenderer`, `standardPainters` (showing all shapes) | 5.1 kB |
| `createSchema`, `rectShape` | 3.4 kB |
| `createSchema`, `paintShapes`, `standardShapes` (painting only) | 9.1 kB |
| `createModelSchema`, `createDocument`, `drawingModels` (a document of models) | 9.4 kB |
| `createSchema`, `createDocument`, `drawingShapes` (no view) | 11.2 kB |
| `createSchema`, `createDocument`, `mountView`, `selectTool`, `drawingShapes`, `drawingTools` | 21.7 kB |
| `createDoodl`, `selectTool`, the standard shapes and tools, `organicMarker`, history, keyboard, text layer, effects and state | 37.0 kB |

[React drawing canvas](/docs/react-drawing-canvas) shows how to put the 21.7 kB version together.

## Versions and the changelog

Version numbers are dates (YY.M.R), not semantic versions, so any release can change the API or the JSON format. Read the [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl/CHANGELOG.md) before you upgrade.

New in 27.1.0:

- One `DoodlDocument` holds the shapes, selection, tool and undo of one or many pages, and any number of canvases show it.
- New tools: line, arrow, eraser, and underline, strikeout and squiggly on text.
- `toSVG` and `toCanvasBlob` export the drawing as an SVG or a picture file.
- Highlights are crisp boxes. The wavy marker of 26.x is an option, `organicMarker()`.
- With a text tool a finger scrolls the page, unless you ask for marking by touch.

## Stability and licence

doodl is young and still changing. Its API and the saved-drawing JSON are not final. The README recommends [Excalidraw](https://github.com/excalidraw/excalidraw) if you need a stable drawing canvas. doodl is licensed under [PolyForm Perimeter 1.0.1](https://github.com/n-uf/doodl/blob/main/LICENSE): you can use it for any purpose, including in your own products, except providing a product that competes with doodl.

## FAQ

**Q: Where do I start with doodl?**
A (48 words): Start with the three-step quickstart above: install `@n-uf/doodl` and `@n-uf/doodl-react`, mount `<DoodlCanvas />`, and call `exportJSON()`. For PDFs, read the guide on highlighting text in a PDF in React next, then the one on annotating with shapes. If you have 26.x code, start with the upgrade guide instead.

**Q: Which doodl package do I install?**
A (43 words): For a canvas or images in React, install `@n-uf/doodl` and `@n-uf/doodl-react`. For PDFs, add `@n-uf/doodl-react-pdf` with `react-pdf` and `pdfjs-dist`. Without React, install only `@n-uf/doodl`. Add `@n-uf/doodl-go` if you want the ready-made toolbar and style bar. Give all of them the same version number.

**Q: Which React version does doodl need?**
A (41 words): React 19. Every React package lists `react` and `react-dom` `^19` as peer dependencies. The PDF package also needs `react-pdf` and `pdfjs-dist`: install 11.1.0 and 6.5.438, the pair doodl is tested with. The vanilla core needs no framework and has no dependencies.

**Q: Where do I report a bug or read the source?**
A (48 words): The source is on GitHub at n-uf/doodl, and issues go to the repository's issue tracker. Each package ships a CHANGELOG with the changes, fixes and additions of every release. Put the exact version number (for example 27.1.1) in a report, since any release can change how doodl behaves.

## CTA

Install with an exact version and work through the quickstart. Source and issues: [github.com/n-uf/doodl](https://github.com/n-uf/doodl).

```bash
pnpm add @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react react-dom
```

## Related

- [Upgrade doodl from 26.x to 27](/docs/upgrade-from-26)
- [React drawing canvas](/docs/react-drawing-canvas)
- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- Further reading: [Annotate a web page with JavaScript](/blog/annotate-a-web-page-with-javascript)

updated: 2026-12-25
