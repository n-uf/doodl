# Page copy: home

- url: `/`
- main keyword: react annotation library (variants allowed only here: react pdf annotation library)
- jsonld: WebSite, SoftwareSourceCode, Organization `https://n-uf.com/#org`, FAQPage
- title: React annotation library: draw, mark, save JSON | doodl [55]
- description: doodl is a React annotation library: draw shapes and mark text on a canvas, PDF pages, images or HTML, and save it all as JSON. Source-available. [145]
- h1: A React annotation library for drawing, highlights and JSON

> Demo slot: the studio (PDF mode with the sample PDF, TEXT mode with the sample memo) sits above this text. Everything below ships as server HTML.

## Intro

doodl is a React annotation library with a vanilla TypeScript core. You draw shapes and mark text on a canvas, on PDF pages, on images or on plain HTML text, and you get the marks back as a JSON document to store wherever you like. It is source-available under PolyForm Perimeter 1.0.1. The API and the JSON format are not final yet, so pin an exact version.

## Key takeaways

- Tools to draw with: rectangle, ellipse, polygon, line, arrow, freehand, a freehand highlighter, text and an eraser. Tools for text on a PDF page or in plain HTML: highlight, underline, strikeout, squiggly, and one that takes them off.
- A mouse, a finger or a pen draws. Marking text by finger is a switch, because a finger also scrolls.
- Marks are saved as JSON, and a drawing exports as SVG or PNG. doodl never writes marks into the PDF file.
- A marked passage keeps its words, and one function reads the words under a box. It needs a text layer, so a scanned page gives no text.
- The core (`@n-uf/doodl`) has no dependencies, and a bundle holds only the parts you import. The React packages need React 19, and the PDF ones also need `react-pdf` and `pdfjs-dist`.
- 27.1.0 is a new engine with a new API. Coming from 26.x? [What to change, name by name](/docs/upgrade-from-26).
- doodl is young. Its README says so up front and points to Excalidraw if you need a stable canvas.

## What doodl draws and marks

The studio on this site has fifteen tools. Most have a key:

- Select (V): move, resize, turn and delete marks.
- Rectangle (R), ellipse (O), polygon (P), line (L) and arrow (A).
- Freehand (F) and a freehand highlighter (H).
- Text (T): type a label onto the canvas.
- Shape eraser (E): sweep over marks to delete them.
- Text marker (M), underline, strikeout and squiggly: select text to mark it.
- Text unmark (U): drag over marked text to take off all or part of the mark.

Undo holds 100 steps by default, and on a PDF each page has its own. The style bar sets fill, fill opacity, stroke and stroke width. Each mark you draw becomes a shape in a list. That list is what you export. The studio on this site also shows the text under a mark you draw or select, with its page number, and a Copy button puts that text on the clipboard.

## Annotate PDFs in React

`@n-uf/doodl-react-pdf` renders a PDF with `react-pdf` and puts a doodl canvas over each page. One document holds the marks of all pages, in the page's own units, so zooming doesn't change the saved data.

- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text): selection, underline and strikeout, the words under a mark, find.
- [Annotate a PDF in React](/docs/react-pdf-annotation): shapes, a toolbar, undo, loading saved marks.

## Draw on a canvas in React

`<DoodlCanvas width={800} height={500} />` from `@n-uf/doodl-react` is a canvas with the drawing tools, undo and redo, and an editor for text. Its ref gives you `doc`, the drawing with every call that changes it, and `exportJSON` and `importJSON`. The [React drawing canvas](/docs/react-drawing-canvas) guide has a toolbar, export as SVG and PNG, and a dated table against react-sketch-canvas and react-canvas-draw.

## Annotate images

`<ImageAnnotation src alt />` draws marks over an `<img>` and stores them in a space of their own, so they stay on the same spot at any size. `toBoxes` exports them for COCO, Pascal VOC, YOLO and W3C. See [React image annotation](/docs/react-image-annotation).

## Highlight text on a plain HTML page

The text tools also work on plain HTML, not only on PDF text layers. Pass `withTextLayer` and your own markup as `textLayerContent` to `<DoodlCanvas />`, then pick the `text-highlight` tool. The studio's TEXT mode works on HTML too, and [Highlight text in a PDF in React](/docs/react-pdf-highlight-text) has the snippet.

## Save and load drawings as JSON

`exportJSON()` returns the drawing as a string: a format name, a `version` number and a list of pages with their shapes. Keep it in a database column, `localStorage` or a file, and load it back with `importJSON(json)`. [Save a canvas drawing as JSON](/docs/drawing-json-format) walks through a real document and a round trip. Files of 26.x open in 27.1.0. The format can still change.

## Packages

- `@n-uf/doodl`: the core. Shapes, documents, views, undo, text marking, export and JSON, each an entry of its own. No dependencies.
- `@n-uf/doodl-react`: `<DoodlCanvas />`, `<ImageAnnotation />`, a layer for pages, and hooks. Needs React 19.
- `@n-uf/doodl-react-pdf`: `PdfAnnotationViewer`, `usePdfAnnotations`, find and a PDF.js worker helper. Needs React 19, and `react-pdf` 11 with `pdfjs-dist` 6, or 10 with 5.
- `@n-uf/doodl-go`: the ready-made UI with toolbar, style bar, and PDF and TEXT modes. It runs the studio on this page.

All four share one version, currently 27.1.1. Versions are dates (year.month.release), not semantic versions.

## Install

```bash
pnpm add @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react react-dom
```

For PDFs and the ready-made UI:

```bash
pnpm add @n-uf/doodl-react-pdf@27.1.1 @n-uf/doodl-go@27.1.1 react-pdf@11.1.0 pdfjs-dist@6.5.438
```

Core only, no framework:

```ts
import { createDoodl, selectTool } from "@n-uf/doodl";
import { createHistory } from "@n-uf/doodl/history";
import { bindKeyboard } from "@n-uf/doodl/keyboard";
import { drawingShapes, drawingTools } from "@n-uf/doodl/shapes";

const canvas = document.querySelector<HTMLCanvasElement>("#board")!;
const { doc, view } = createDoodl(canvas, {
  shapes: drawingShapes,
  tools: [selectTool(), ...drawingTools],
  tool: "freehand",
  history: createHistory(),
});
view.resize({ width: 800, height: 500 });
bindKeyboard(doc, window); // undo, redo, Delete, Escape, arrows, select all
doc.on("change", () => console.log(doc.getPageSnapshot("main")));
```

## How doodl compares

doodl is one of several ways to annotate PDFs in React, and it doesn't fit every job. For a stable drawing canvas, the doodl README itself recommends Excalidraw. If you need the marks written into the PDF file, look at the other libraries in [React PDF annotation libraries compared](/compare/react-pdf-annotation-libraries), which also says when not to pick doodl.

## FAQ

**Q: How do I annotate a PDF in React?**
A (49 words): Install `@n-uf/doodl-react-pdf` with `react-pdf` 11.1.0 and `pdfjs-dist` 6.5.438, and call `configureDefaultPdfWorker()` once. Then render `PdfAnnotationViewer` with the `doc` of `usePdfAnnotations` and a tool such as `rect` or `text-highlight`. The hook also exports the marks as JSON. In Next.js, import the viewer dynamically so it runs only in the browser.

**Q: Does doodl work without React?**
A (52 words): Yes, for drawing and for marking HTML text. `@n-uf/doodl` is the vanilla core with no dependencies: `createDoodl(canvas, { shapes, tools })` gives you a document and its view on a plain canvas element. The PDF components need React, `react-pdf` and `pdfjs-dist`. There is no guide yet for the core with plain PDF.js.

**Q: How are drawings saved?**
A (56 words): As JSON. A saved document has a `version` field and a list of pages, each with its shapes. A canvas has one page, a PDF one for each of its pages, and both use the same format. You store the string yourself. 27.1.0 converts files of 26.x when it reads them. The format is not final.

**Q: Is doodl open source?**
A (57 words): No. doodl is source-available under PolyForm Perimeter 1.0.1. You may use it for any purpose, including inside your own products, and you may change and distribute it with the licence text and notices. You may not provide a product that competes with doodl. The licence counts marketing a substitute for doodl as competing, even a free library.

**Q: Does doodl write annotations into the PDF?**
A (51 words): No. Marks are shapes stored as JSON in page coordinates and drawn over the rendered page, so the PDF file stays untouched. `@n-uf/doodl-react-pdf` only reads and renders the PDF, and no doodl package edits or exports one. If you need the marks inside the file, use another tool for that step.

## CTA

Install `@n-uf/doodl` from npm, pin the exact version, and start with the [documentation](/docs). Source and issues are on [GitHub](https://github.com/n-uf/doodl).

See it in use: [doodl-notes, a website annotation tool](https://doodl-notes.n-uf.com/) built on doodl.

```bash
pnpm add @n-uf/doodl@27.1.1
```

## Related

- [doodl documentation](/docs)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [React drawing canvas](/docs/react-drawing-canvas)
- [React image annotation](/docs/react-image-annotation)
- [React PDF annotation libraries compared](/compare/react-pdf-annotation-libraries)

updated: 2026-12-25
