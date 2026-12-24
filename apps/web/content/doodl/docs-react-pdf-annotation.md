# Page copy: docs/react-pdf-annotation

- url: `/docs/react-pdf-annotation`
- main keyword: react pdf annotation (variants in body: react pdf annotation layer, pdf annotation react js, pdf annotation javascript, pdf.js annotation)
- do not use: "viewer annotation(s)" as a phrase in prose (kavun's keyword). Component names in code are fine.
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-23), FAQPage
- title: React PDF annotation: shapes, highlights and JSON [49]
- description: React PDF annotation with doodl: draw rectangles, ellipses, polygons and freehand lines over PDF pages, highlight text and save the marks as JSON. [146]
- h1: React PDF annotation: shapes, highlights and JSON

> Demo slot above the fold: studio in PDF mode with rect, ellipse, polygon, freehand and MARK tools (the text tool has an inline editor on PDF pages since 26.12.0), and a JSON panel showing the export. Snippet directly under the demo.

## Intro

This page is for version 26.12.1. Version 27.1.0 has a new API; see the changelog of each package until this page is updated.

React PDF annotation with doodl means drawing rectangles, ellipses, polygons, freehand lines and highlights over a page that react-pdf renders, and keeping the marks as JSON, one list per page. It's PDF annotation in JavaScript with the marks kept outside the PDF file, so saving and reloading them is up to you.

## Key takeaways

- `PdfAnnotationViewer` takes a `tool`, a `style` and per-page `annotations`; `usePdfAnnotations` holds the state and exports it as JSON.
- Tools: select, rect, ellipse, polygon, freehand, text, text-highlight.
- Marks are an overlay saved as JSON in page units (PDF points). doodl never modifies the PDF file.
- Needs React 19, and `react-pdf` 10 with `pdfjs-dist` 5 or `react-pdf` 11 with `pdfjs-dist` 6. The API and the JSON are not final.

## Set up

```bash
pnpm add @n-uf/doodl-react-pdf@26.12.1 @n-uf/doodl@26.12.1 @n-uf/doodl-react@26.12.1 react react-dom react-pdf@10 pdfjs-dist@5.4.296
```

From 26.12.0, doodl works with two pairs: `react-pdf` 10 with `pdfjs-dist` 5, and `react-pdf` 11 with `pdfjs-dist` 6. The command above installs the first pair with `pdfjs-dist` 5.4.296, the version `react-pdf` 10 pins. For the second pair, install `react-pdf@11` and `pdfjs-dist` 6.2.108 or newer, the same version your `react-pdf` pins. Versions of pdf.js from 5.6.83 up to 6.2.107 have a security advisory: a crafted PDF could run JavaScript where scripting is enabled, which `react-pdf` does not enable. Keep one `pdfjs-dist` copy, because the worker version has to match.

Call `configureDefaultPdfWorker()` once before the first render. It sets PDF.js's worker to a version-pinned file on jsDelivr, unless you already set one. Import the components with a dynamic import in a server-rendered app, since they run only in the browser.

## Pick a tool and a style

The viewer is controlled: you hold the tool and style in state and pass them in.

```tsx
import { useState } from "react";
import { PdfAnnotationViewer } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";
import type { DrawTool, ShapeStyle } from "@n-uf/doodl";

const TOOLS: DrawTool[] = ["select", "rect", "ellipse", "polygon", "freehand", "text", "text-highlight"];

export function Annotator() {
  const { annotations, setPageAnnotations, exportAnnotations } = usePdfAnnotations();
  const [tool, setTool] = useState<DrawTool>("rect");
  const [style, setStyle] = useState<ShapeStyle>({ stroke: "#e11d48", strokeWidth: 2 });

  return (
    <>
      {TOOLS.map((t) => (
        <button key={t} onClick={() => setTool(t)}>{t}</button>
      ))}
      <button onClick={() => setStyle({ stroke: "#2563eb", strokeWidth: 3 })}>Blue</button>
      <button onClick={() => console.log(exportAnnotations())}>Export</button>
      <PdfAnnotationViewer
        source="/your-file.pdf" // your PDF's URL
        scale={1}
        tool={tool}
        style={style}
        annotations={annotations}
        onAnnotationsChange={setPageAnnotations}
      />
    </>
  );
}
```

`viewMode` is `"single"` (one page and navigation) or `"scroll"` (all pages). `readOnly` turns drawing and editing off while selection still works, which suits a review screen. `annotationsEnabled={false}` turns the annotation layer off.

## What each tool makes

| Tool | Key | Shape in the JSON | Notes |
|---|---|---|---|
| select | V | none | move, resize and delete marks |
| rect | R | `rect` | stores the words under it |
| ellipse | O | `ellipse` | stores the words under it |
| polygon | P | `polygon` | click points, close the shape |
| freehand | F | `freehand` | stores the words under it |
| text | T | `text` | a click opens an inline editor; Enter commits, Escape cancels; set the font with `textStyle` |
| text-highlight | M | `text-highlight` | stores `rects` and the selected text |

"Stores the words under it" means that, with a text layer attached, the shape's `text` field holds the whole words the mark covers. [Highlight text in a PDF in React](/docs/react-pdf-highlight-text) explains the rules.

doodl draws the marks. The interface around the page, such as a toolbar and a list of marks, is yours to build. n-uf's kavun guide shows one way to lay out [the panels](https://n-uf.com/kavun/react-pdf-viewer-annotations/).

## Load and save the marks

`exportAnnotations()` returns a JSON string and `importAnnotations(json)` replaces the current marks with it:

```tsx
localStorage.setItem("marks", exportAnnotations());

const ok = importAnnotations(localStorage.getItem("marks") ?? "");
// false (with a console warning) when the document is not `version: 1` with a `pages` array
```

The document groups shapes by 1-based page number, and pages with no marks are left out:

```json
{
  "version": 1,
  "pages": [
    { "pageNumber": 1, "shapes": [{ "id": "shape-1796379073331-t87ujh", "type": "rect", "x": 40, "y": 60, "width": 200, "height": 80, "style": { "stroke": "#e11d48", "strokeWidth": 2 } }] }
  ]
}
```

Coordinates are in the page's native units, so a saved mark lands in the same place at any zoom. [Save a canvas drawing as JSON](/docs/drawing-json-format) covers the shape fields and what happens when a release changes them.

## How this relates to the PDF.js annotation layer

PDF.js has its own annotation layer for things already inside the PDF, such as links and form fields. doodl's marks are separate: a canvas drawn over each page, with its own shapes and its own JSON. They do not read or edit the annotations stored in the PDF.

## Limits

- doodl does not write marks into the PDF file. A marked-up document is the original PDF plus your JSON, so if you need an annotated PDF to send to someone, another tool has to do that step.
- A finger or a pen draws like the mouse, but only the primary pointer: a second finger draws nothing. With a drawing tool the page does not scroll under the finger. With Select it does, except over a selected mark or its handles.
- The viewer places its drawing canvas over each page with inline styles, so it needs no Tailwind. Before 26.12.0 it used the Tailwind classes `relative`, `absolute` and `inset-0`, and an app without Tailwind had to define them.
- The saved JSON may change between releases. Pin an exact version.

## FAQ

**Q: How do I add annotations to a PDF in React?**
A (56 words): Install `@n-uf/doodl-react-pdf`, `react-pdf` 10 and `pdfjs-dist` 5.4.296, call `configureDefaultPdfWorker()`, and render `PdfAnnotationViewer` with `tool`, `style`, `annotations` and `onAnnotationsChange`. Keep the tool and style in your component's state. Hold the marks with `usePdfAnnotations`, and save them with `exportAnnotations()`. The marks live in your JSON, not in the PDF file, and the viewer redraws them from that JSON.

**Q: Which annotation shapes does doodl support?**
A (53 words): Rectangle, ellipse, polygon, freehand lines, text notes and text highlights. You can select, move, resize and delete them. Style options include fill, stroke, width, opacity and dash. There are no arrows, stamps, signatures or comments in 26.12.1, and no built-in sticky notes. Undo and redo run through the controller ref, in single-page mode.

**Q: Where are the annotations stored?**
A (54 words): Wherever you put them. doodl gives you a JSON string per document, grouped by page, and does not store anything itself. Keep it in a database, `localStorage` or a file next to the PDF. The marks are not written into the PDF file, so a viewer that ignores your JSON shows the plain PDF.

**Q: Can I make the annotations read-only?**
A (43 words): Yes. Pass `readOnly` to `PdfAnnotationViewer`. Drawing, editing, dragging and resizing are disabled, but selecting a mark still works, so a reviewer can click a mark to see it. Load the saved marks with `importAnnotations` first. To turn the annotation layer off, set `annotationsEnabled={false}`.

## CTA

Install the PDF packages and pin the exact version.

```bash
pnpm add @n-uf/doodl-react-pdf@26.12.1 @n-uf/doodl@26.12.1 @n-uf/doodl-react@26.12.1 react-pdf@10 pdfjs-dist@5.4.296
```

## Related

- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [React PDF annotation libraries compared](/compare/react-pdf-annotation-libraries)

updated: 2026-12-23
