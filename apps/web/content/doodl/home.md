# Page copy: home

- url: `/`
- main keyword: react annotation library (variants allowed only here: react pdf annotation library)
- jsonld: WebSite, SoftwareSourceCode, Organization `https://n-uf.com/#org`, FAQPage
- title: React annotation library: draw, mark and export JSON [52]
- description: doodl is a React annotation library: draw shapes and highlight text on a canvas, PDF pages or HTML, and save the marks as JSON. Source-available. [145]
- h1: A React annotation library for drawing, highlights and JSON

> Demo slot: the studio (PDF mode with the sample PDF, TEXT mode with the sample memo) sits above this text. Everything below ships as server HTML.

## Intro

doodl is a React annotation library with a vanilla TypeScript core. You draw shapes and highlight text on a canvas, on PDF pages or on plain HTML text, and you get the marks back as a JSON document to store wherever you like. It is source-available under PolyForm Perimeter 1.0.1. The API and the JSON format are not final yet, so pin an exact version.

## Key takeaways

- Tools: rectangle, ellipse, polygon, freehand, text, and text highlighting over PDF.js text layers or plain HTML.
- Marks are saved as JSON. doodl never writes them into the PDF file.
- The core (`@n-uf/doodl`) has no dependencies. The React packages need React 19, and the PDF ones also need `react-pdf` and `pdfjs-dist`.
- doodl is young. Its README says so up front and points to Excalidraw if you need a stable canvas.

## What doodl draws and marks

The ready-made studio has eight tools, one key each:

- Select (V): move, resize and delete marks.
- Rectangle (R), ellipse (O), polygon (P) and freehand (F).
- Text (T): type a label onto the canvas.
- Text marker (M): select text to highlight it.
- Text eraser (U): drag over highlighted text to remove all or part of the highlight.

The core has one more, a freehand highlighter on H. Undo history holds 50 steps by default, and the style bar sets fill, stroke, width, opacity and dash. Each mark you draw becomes a shape in a list. That list is what you export.

## Annotate PDFs in React

`@n-uf/doodl-react-pdf` renders a PDF with `react-pdf` and puts a doodl canvas over each page. Marks are stored per page in the page's own units, so zooming doesn't change the saved data.

- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text): selection, the words under a mark, saving highlights.
- [Annotate a PDF in React](/docs/react-pdf-annotation): shapes, text, tool and style props, loading saved marks.

## Draw on a canvas in React

`<Doodl width={800} height={500} />` from `@n-uf/doodl-react` is a canvas with the drawing tools, undo and redo, and JSON export. Its ref gives you `setTool`, `setStyle`, `undo`, `redo` and `exportJSON`. In 26.11.1 the canvas buffer isn't sized from `width` and `height`, so the example also calls `setDimensions` on the instance. The [React drawing canvas](/docs/react-drawing-canvas) guide has a short example and a dated table against react-sketch-canvas and react-canvas-draw.

## Highlight text on a plain HTML page

Since 26.11.0 the text highlight tool also works on plain HTML, not only on PDF text layers. Pass `withTextLayer` and your own markup as `textLayerContent` to `<Doodl />`, then pick the `text-highlight` tool. The studio's TEXT mode is built this way, and [Highlight text in a PDF in React](/docs/react-pdf-highlight-text) has the snippet.

## Save and load drawings as JSON

`exportJSON()` returns a `DrawingState`: a `version` number, the list of shapes and some metadata. Keep the string in a database column, `localStorage` or a file, and load it back with `setState(deserializeState(json))`. [Save a canvas drawing as JSON](/docs/drawing-json-format) walks through a real document and a round trip. The format can still change, and a new release may ask you to convert old files.

## Packages

- `@n-uf/doodl`: the core. Shapes, rendering, hit-testing, transforms, history and JSON. No dependencies.
- `@n-uf/doodl-react`: the `<Doodl />` component, the `useDoodl` hook and the page annotation layer. Needs React 19.
- `@n-uf/doodl-react-pdf`: `PdfAnnotationViewer`, `usePdfAnnotations` and a PDF.js worker helper. Needs `react-pdf` 10 and `pdfjs-dist` 5.
- `@n-uf/doodl-go`: the ready-made UI with toolbar, style bar, and PDF and TEXT modes. It runs the studio on this page.

All four share one version, currently 26.11.1. Versions are dates (year.month.release), not semantic versions.

## Install

```bash
pnpm add @n-uf/doodl @n-uf/doodl-react react react-dom
```

For PDFs and the ready-made UI:

```bash
pnpm add @n-uf/doodl-react-pdf @n-uf/doodl-go react-pdf pdfjs-dist
```

Core only, no framework:

```ts
import { createDoodl } from "@n-uf/doodl";

const canvas = document.querySelector<HTMLCanvasElement>("#board")!;
const doodl = createDoodl(canvas, { initialTool: "freehand" });
doodl.setDimensions(800, 500);
```

## How doodl compares

doodl is one of several ways to annotate PDFs in React, and it doesn't fit every job. For a stable drawing canvas, the doodl README itself recommends Excalidraw. If you need the marks written into the PDF file, or touch drawing, look at the other libraries in [React PDF annotation libraries compared](/compare/react-pdf-annotation-libraries), which also says when not to pick doodl.

## FAQ

**Q: How do I annotate a PDF in React?**
A (47 words): Install `@n-uf/doodl-react-pdf` with `react-pdf` and `pdfjs-dist`, call `configureDefaultPdfWorker()` once, then render `PdfAnnotationViewer` with a `tool` prop such as `rect` or `text-highlight`. The `usePdfAnnotations` hook keeps the marks per page and exports them as JSON. In Next.js, import the viewer dynamically so it runs only in the browser.

**Q: Does doodl work without React?**
A (47 words): Yes, for drawing. `@n-uf/doodl` is the vanilla core with no dependencies: `createDoodl(canvas)` gives you the tools, selection, undo and JSON export on a plain canvas element. The PDF components need React, `react-pdf` and `pdfjs-dist` today. Using the core with plain PDF.js, without React, is not documented yet.

**Q: How are drawings saved?**
A (48 words): As JSON. In the core, `exportJSON()` returns a `DrawingState` document with a `version` field and a list of shapes. For PDFs, `usePdfAnnotations` exports the same shapes grouped by page. You store the string yourself. The format is not final, so a new release may need saved drawings converted.

**Q: Which tools does doodl have?**
A (54 words): The studio has select (V), rectangle (R), ellipse (O), polygon (P), freehand (F), text (T), text marker (M) and text eraser (U). The core adds a freehand highlighter (H). Marks can be moved, resized and deleted, and undo and redo keep 50 steps by default. The style covers fill, stroke, width, opacity and dash.

**Q: How stable is doodl?**
A (52 words): Not stable yet. The README says the API and the saved-drawing JSON are not final. Versions are dates (YY.M.R), not semantic versions, so any release can break things, including saved drawings. Pin an exact version and read the CHANGELOG before you upgrade. For a stable drawing canvas, the README itself recommends Excalidraw.

**Q: Is doodl open source?**
A (57 words): No. doodl is source-available under PolyForm Perimeter 1.0.1. You may use it for any purpose, including inside your own products, and you may change and distribute it with the licence text and notices. You may not provide a product that competes with doodl. The licence counts marketing a substitute for doodl as competing, even a free library.

**Q: Does doodl write annotations into the PDF?**
A (51 words): No. Marks are shapes stored as JSON in page coordinates and drawn over the rendered page, so the PDF file stays untouched. `@n-uf/doodl-react-pdf` only reads and renders the PDF, and no doodl package edits or exports one. If you need the marks inside the file, use another tool for that step.

## CTA

Install `@n-uf/doodl` from npm, pin the exact version, and start with the [documentation](/docs). Source and issues are on [GitHub](https://github.com/n-uf/doodl).

```bash
pnpm add @n-uf/doodl@26.11.1
```

## Related

- [doodl documentation](/docs)
- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)
- [React drawing canvas](/docs/react-drawing-canvas)
- [React PDF annotation libraries compared](/compare/react-pdf-annotation-libraries)

updated: 2026-12-04
