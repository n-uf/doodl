# Page copy: docs (hub)

- url: `/docs`
- main keyword: doodl documentation
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-23), FAQPage
- title: doodl documentation: React annotation and drawing guides [56]
- description: The doodl documentation: install it, draw on a React canvas, highlight text on PDF pages, annotate with shapes and save marks as JSON. For 26.12.1. [147]
- h1: doodl documentation

## Intro

This page is for version 26.12.1. Version 27.1.0 has a new API; see the changelog of each package until this page is updated.

The doodl documentation covers four npm packages for drawing and annotating in the browser: how to install them, draw on a React canvas, mark up PDF pages and save the result as JSON. Everything here was checked against `@n-uf/doodl` 26.12.1, published on 23 December 2026. The API is not final.

## Key takeaways

- Four packages share one version (26.12.1): the core, React bindings, React with PDF, and a ready-made UI.
- The quickstart below gets a canvas on screen and saved in three steps. The guides take it from there.
- Pin an exact version. Versions are dates, and any release may break things, including saved drawings.
- The licence is PolyForm Perimeter 1.0.1: source-available, not open source.

## Quickstart in three steps

**1. Install.**

```bash
pnpm add @n-uf/doodl@26.12.1 @n-uf/doodl-react@26.12.1 react react-dom
```

The React components place their canvases with inline styles, so they need no Tailwind. Releases before 26.12.0 used the Tailwind classes `relative`, `absolute` and `inset-0`, which an app without Tailwind had to define.

**2. Mount a canvas.** `<Doodl />` renders a canvas with the tools attached. Drawing starts on a mouse press or when a finger or a pen touches the canvas.

```tsx
import { useRef } from "react";
import { Doodl, type DoodlRef } from "@n-uf/doodl-react";

export function Board() {
  // width and height size the canvas box and its drawing buffer
  const ref = useRef<DoodlRef>(null);
  return <Doodl ref={ref} width={800} height={500} initialTool="freehand" />;
}
```

Without `width` and `height` the canvas fills its parent and follows its size.

**3. Save the drawing.** `exportJSON()` returns a JSON string with a `version` field and a list of shapes.

```tsx
const json = ref.current?.exportJSON();
localStorage.setItem("drawing", json ?? "");
```

For PDFs, add `@n-uf/doodl-react-pdf` with `react-pdf` 10 and `pdfjs-dist` 5.4.296 (or `react-pdf` 11 with `pdfjs-dist` 6.2.108 or newer), and follow the PDF guides below.

## Guides

- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text): select text, mark it, read the words back, save the highlights. Also covers plain HTML text.
- [Annotate a PDF in React](/docs/react-pdf-annotation): rectangles, ellipses, polygons, freehand lines and highlights over PDF pages, with load and save.
- [React drawing canvas](/docs/react-drawing-canvas): the `<Doodl />` component, tools, style, undo and redo, with a table against react-sketch-canvas and react-canvas-draw.
- [Save a canvas drawing as JSON](/docs/drawing-json-format): the `DrawingState` document, field by field, and a round trip.
- [React PDF annotation libraries compared](/compare/react-pdf-annotation-libraries): doodl next to react-pdf-highlighter, EmbedPDF and the commercial SDKs, with dates on every row.

## Packages

| Package | What it is | Needs |
|---|---|---|
| `@n-uf/doodl` | Vanilla core: shapes, rendering, hit-testing, history, JSON | nothing |
| `@n-uf/doodl-react` | `<Doodl />`, `useDoodl`, page annotation layer | React 19 |
| `@n-uf/doodl-react-pdf` | `PdfAnnotationViewer`, `usePdfAnnotations`, worker helper | React 19, `react-pdf` 10 with `pdfjs-dist` 5, or `react-pdf` 11 with `pdfjs-dist` 6 |
| `@n-uf/doodl-go` | Ready-made UI with toolbar, style bar, PDF and TEXT modes | the PDF packages; `react-pdf` and `pdfjs-dist` are optional peers |

`@n-uf/doodl-react-pdf` and `@n-uf/doodl-go` expose their parts through subpaths: components from `@n-uf/doodl-react-pdf/components`, hooks from `@n-uf/doodl-react-pdf/hooks`.

## Versions and the changelog

Versions follow the calendar (YY.M.R): 26.12.0 is the first release of December 2026, after the last one of November. They are not semantic versions, so a release can change the API or the JSON format. Read the [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl/CHANGELOG.md) before you upgrade.

What changed recently:

- 26.12.1: the text marker and its eraser now work on titles and other large type on PDF pages, and on ordinary text once the page is zoomed in. A click on a freehand stroke follows the curve you see, not straight lines between its points. `hitTestFreehandStroke` follows the curve too: if you call it yourself for a path of straight lines, pass `"linear"` as its new last argument.
- 26.12.0: `createDoodl` runs on a new engine, so undo and redo, the order of events and the selection behave differently in places (the changelog lists each under "Change"). A bundle with `createDoodl` and the built-in shapes is 45.1 kB gzip, up from 27.6 kB. A finger or a pen draws, and marks text on PDF pages. `createCoreDoodl` takes only the parts you add (`keyboardInput`, `touchInput`, `textHighlighter`) and `importJSONInto` opens saved drawings; without parts it is 37.0 kB gzip. The React packages forward more options to the core, and `react-pdf` 11 with `pdfjs-dist` 6 works next to 10 with 5. Breaking in `@n-uf/doodl-react-pdf`: `FindMatchRef.startIndex` is now required.
- 26.11.1: area marks (rectangle, ellipse, polygon, freehand) take whole words instead of cutting text at their edge; text search normalises ligatures, non-breaking spaces and soft hyphens, and no longer reports overlapping matches twice.
- 26.11.0: text highlight works on plain HTML text. First release published from CI with provenance.

## Stability and licence

doodl is young and still changing. Its API and the saved-drawing JSON are not final. The README recommends [Excalidraw](https://github.com/excalidraw/excalidraw) if you need a stable drawing canvas. doodl is licensed under [PolyForm Perimeter 1.0.1](https://github.com/n-uf/doodl/blob/main/LICENSE): you can use it for any purpose, including in your own products, except providing a product that competes with doodl.

## FAQ

**Q: Where do I start with doodl?**
A (43 words): Start with the three-step quickstart above: install `@n-uf/doodl` and `@n-uf/doodl-react`, mount `<Doodl />`, and call `exportJSON()`. For PDFs, read the guide on highlighting text in a PDF in React next, then the one on annotating with shapes. Both add `@n-uf/doodl-react-pdf`, `react-pdf` and `pdfjs-dist`.

**Q: Which doodl package do I install?**
A (53 words): For a canvas in React, install `@n-uf/doodl` and `@n-uf/doodl-react`. For PDFs, add `@n-uf/doodl-react-pdf` with `react-pdf` 10 and `pdfjs-dist` 5.4.296, or `react-pdf` 11 with `pdfjs-dist` 6. Without React, install only `@n-uf/doodl`. Add `@n-uf/doodl-go` only if you want the ready-made toolbar and style bar. All four packages share one version number, so install matching versions.

**Q: Which React version does doodl need?**
A (55 words): React 19. Every React package lists `react` and `react-dom` `^19` as peer dependencies. The PDF packages also list `react-pdf` `^10 || ^11` and `pdfjs-dist` `^5 || ^6`: use 10 with 5 or 11 with 6. The vanilla core needs no framework and has no dependencies, so it works wherever you can get a canvas element.

**Q: Where do I report a bug or read the source?**
A (46 words): The source is on GitHub at n-uf/doodl, and issues go to the repository's issue tracker. Each package ships a CHANGELOG that lists behaviour changes first. Because doodl is young, include the exact version number (for example 26.12.0) in a report, since any release can change behaviour.

## CTA

Install with an exact version and work through the quickstart. Source and issues: [github.com/n-uf/doodl](https://github.com/n-uf/doodl).

```bash
pnpm add @n-uf/doodl@26.12.1 @n-uf/doodl-react@26.12.1 react react-dom
```

## Related

- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)
- [React drawing canvas](/docs/react-drawing-canvas)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- Further reading: [Annotate a web page with JavaScript](/blog/annotate-a-web-page-with-javascript)

updated: 2026-12-23
