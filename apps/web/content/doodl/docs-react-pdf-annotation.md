# Page copy: docs/react-pdf-annotation

- url: `/docs/react-pdf-annotation`
- main keyword: react pdf annotation (variants in body: react pdf annotation layer, pdf annotation react js, pdf annotation javascript, pdf.js annotation)
- do not use: "viewer annotation(s)" as a phrase in prose (kavun's keyword). Component names in code are fine.
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-25), FAQPage
- title: React PDF annotation: shapes, highlights and JSON [49]
- description: React PDF annotation with doodl: draw shapes, arrows and freehand lines over PDF pages, mark text, add notes, and save the marks as JSON. [137]
- h1: React PDF annotation: shapes, highlights and JSON

> Demo slot above the fold: studio in PDF mode with rect, ellipse, arrow, freehand, text and MARK tools, and a JSON panel showing the export. Snippet directly under the demo.

## Intro

React PDF annotation with doodl means drawing rectangles, ellipses, polygons, arrows, freehand lines, text and highlights over a page that react-pdf renders, and keeping the marks as JSON. It's PDF annotation in JavaScript with the marks kept outside the PDF file, so saving and reloading them is up to you.

## Key takeaways

- `usePdfAnnotations` makes one document, `doc`, for the annotations of the whole PDF. `PdfAnnotationViewer` shows it over the pages.
- 15 tools: select, shapes, line, arrow, freehand, highlighter, text, eraser, and four kinds of text markup with an eraser of their own.
- Each page has its own undo. A page you turn or scroll away keeps its marks and its undo.
- Marks are saved as JSON in page units (PDF points). doodl never modifies the PDF file.
- Needs React 19, and `react-pdf` 11 with `pdfjs-dist` 6, or `react-pdf` 10 with `pdfjs-dist` 5. The API and the JSON are not final.

## Set up

```bash
pnpm add @n-uf/doodl-react-pdf@27.1.1 @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react react-dom react-pdf@11.1.0 pdfjs-dist@6.5.438
```

The command installs `react-pdf` 11.1.0 with `pdfjs-dist` 6.5.438, the pair to start with. Without polyfills this `pdfjs-dist` needs Safari or iOS 26.2 or newer. Keep one `pdfjs-dist` copy, because the worker version has to match. To build your app, this pair needs Node 22.13 or newer.

From doodl 27.1.1, `react-pdf` 10 works too. With 27.1.0 and `react-pdf` 10, text marks took the wrong words or didn't appear. We tried 10.5.0 with `pdfjs-dist` 5.4.296 and 11.1.0 with 6.5.438 in Chrome on 25 December 2026. Highlights landed on the words with both, except where `pdfjs-dist` 5.4.296 got its own text layer wrong: at some mixes of type size, zoom and screen, one line of it comes out three times too wide, with or without doodl.

Call `configureDefaultPdfWorker()` once before the first render. It sets PDF.js's worker to a version-pinned file on jsDelivr, unless you already set one. Import the components with a dynamic import in a server-rendered app, since they run only in the browser.

## Annotate a PDF: the whole component

```tsx
import { useDocument } from "@n-uf/doodl-react";
import { PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker();

export function Annotator() {
  const { doc, exportAnnotations, importAnnotations } = usePdfAnnotations({
    tool: "rect",
    style: { stroke: "#e11d48", strokeWidth: 2, fill: "none" },
  });
  const { tool, style, history } = useDocument(doc);

  const save = () => localStorage.setItem("marks", exportAnnotations());
  const load = () => {
    if (!importAnnotations(localStorage.getItem("marks") ?? "")) console.warn("Not a file of annotations");
  };

  return (
    <>
      {doc.tools.map(({ id, label }) => (
        <button key={id} aria-pressed={id === tool} onClick={() => doc.setTool(id)}>{label}</button>
      ))}
      <button onClick={() => doc.setStyle({ ...style, stroke: "#2563eb" })}>Blue</button>
      <button disabled={!history.canUndo} onClick={() => doc.undo()}>Undo</button>
      <button disabled={!history.canRedo} onClick={() => doc.redo()}>Redo</button>
      <button onClick={save}>Save</button>
      <button onClick={load}>Load</button>
      <PdfAnnotationViewer
        source="/your-file.pdf" // your PDF's URL, or a File
        scale={1.25}
        doc={doc}
        keyboard
      />
    </>
  );
}
```

`doc` holds the shapes, the selection, the tool, the styles and the undo. `useDocument(doc)` reads them for the toolbar. Three things to know:

- `keyboard` turns on undo, redo, Delete, Escape and the arrow keys. With a `doc` of your own the viewer leaves them off, because a document can have several viewers.
- `doc.setStyle` replaces the whole style, so spread the current one.
- Highlights keep their own yellow. To give them the drawing style instead, pass `toolColors: "document"` to `usePdfAnnotations`.

If you'd rather hold the tool and the style in your own state, pass them as `tool` and `style`: each is set on the document when the prop changes.

`viewMode` is `"single"` (one page, the default) or `"scroll"` (all pages). A single page is turned with the keys: PageUp, PageDown, Home, End and, when no mark is selected, the left and right arrow. The viewer has no page buttons. Build your own with `currentPage` and `onPageChange`, or call `prevPage()`, `nextPage()` and `goToPage(n)` on its ref. `readOnly` turns drawing and editing off while selection still works, which suits a review screen. `annotationsEnabled={false}` turns the annotations off.

## What each tool makes

| Tool | Key | Shape in the JSON | Notes |
|---|---|---|---|
| `select` | V | none | moves, resizes, turns and deletes marks |
| `rect`, `ellipse` | R, O | `rect`, `ellipse` | |
| `line`, `arrow` | L, A | `line` | an arrow is a line with `endHead: "arrow"`; drag its middle to bend it |
| `polygon` | P | `polygon` | a point with each press; the first point or a double click closes it |
| `freehand`, `highlighter` | F, H | `freehand` | a pen's pressure is kept |
| `text` | T | `text` | a click opens an editor on the page; Enter commits, Shift+Enter starts a line, Escape cancels |
| `eraser` | E | none | deletes the marks it sweeps over |
| `text-highlight` | M | `text-markup` | stores the marked words; `text-underline`, `text-strikeout` and `text-squiggly` do too, and have no key |
| `text-erase` | U | none | takes text markup off, all of it or a part |

The keys are the ones doodl suggests for a toolbar. The studio, `@n-uf/doodl-go`, has them wired; in your own toolbar you bind them.

[Highlight text in a PDF in React](/docs/react-pdf-highlight-text) covers the text tools, and how to read the words under a rectangle.

doodl draws the marks. The interface around the page, such as a toolbar and a list of marks, is yours to build. n-uf's kavun guide shows one way to lay out [the panels](https://n-uf.com/kavun/react-pdf-viewer-annotations/).

## List the marks and jump to one

`annotations` from `usePdfAnnotations` is a map of page number to shapes, current on every render. `doc.locate` selects a mark and plays a short animation on it. The list below is empty until you load a saved file with `importAnnotations`, or give `usePdfAnnotations` your `initialAnnotations`:

```tsx
import { useState } from "react";
import { getAnnotationDisplayInfo, getAnnotationType } from "@n-uf/doodl-react-pdf";
import { PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker(); // once in your app

export function Review() {
  const { doc, annotations } = usePdfAnnotations();
  const [page, setPage] = useState(1);

  return (
    <>
      <ul>
        {[...annotations].flatMap(([number, shapes]) =>
          shapes.map((shape) => (
            <li key={shape.id}>
              <button
                onClick={() => {
                  setPage(number);
                  doc.locate(shape.id, { ping: true });
                }}
              >
                Page {number}: {getAnnotationDisplayInfo(getAnnotationType(shape)).label} {shape.text}
              </button>
            </li>
          )),
        )}
      </ul>
      <PdfAnnotationViewer
        source="/your-file.pdf"
        scale={1}
        doc={doc}
        readOnly
        currentPage={page}
        onPageChange={setPage}
      />
    </>
  );
}
```

## Load and save the marks

`exportAnnotations()` returns a JSON string and `importAnnotations(json)` replaces the current marks with it. It returns `false`, and changes nothing, for text that is no saved file or for a file with shapes on something other than a PDF page. Undo begins anew after a load. The document has one entry per page, and its id is the page number, from 1:

```json
{
  "format": "doodl.state",
  "version": 2,
  "pages": [
    {
      "id": "1",
      "size": { "width": 595, "height": 842 },
      "shapes": [
        { "id": "0my1qb6q90000m2euz77b", "type": "rect", "x": 40, "y": 60, "width": 200, "height": 80, "style": { "stroke": "#e11d48", "strokeWidth": 2, "fill": "none" } }
      ]
    }
  ]
}
```

Coordinates are in the page's native units, so a saved mark lands in the same place at any zoom. Files saved with 26.x open too. To save as the user works, listen to the document: `doc.on("change", …)` fires once for each finished step. `importAnnotations` fires it as well, once for each page it changes, so set a flag while you load and don't save then. [Save a canvas drawing as JSON](/docs/drawing-json-format) covers the shape fields.

If your app already keeps the shapes, pass `annotations` (a map by page number) and `onAnnotationsChange` instead of `doc`. What you pass in is not reported back, and undo does not take it away.

## A list or a viewer of your own

`PdfAnnotationPage` is one page with its annotations. Give every page the same `doc`:

```tsx
import { Suspense, useState } from "react";
import { PdfAnnotationPage, PdfDocument, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker(); // once in your app

export function TwoPages() {
  const { doc } = usePdfAnnotations({ tool: "arrow" });
  const [pages, setPages] = useState(0);

  return (
    <Suspense fallback={<p>Loading the PDF</p>}>
      <PdfDocument file="/your-file.pdf" onLoadSuccess={({ numPages }) => setPages(numPages)}>
        {pages >= 1 && <PdfAnnotationPage pageNumber={1} scale={1} doc={doc} />}
        {pages >= 2 && <PdfAnnotationPage pageNumber={2} scale={1} doc={doc} />}
      </PdfDocument>
    </Suspense>
  );
}
```

`PdfDocument` is the `Document` of `react-pdf`. It suspends while it loads, which is what `<Suspense>` is for, and sends a failure to the nearest Error Boundary, so put one around it. Or pass `suspense={false}` there to keep its `loading` and `error` props. `PdfAnnotationViewer` takes care of this for you.

For the keys, call `useDocumentKeyboard(doc, getRoot)` from `@n-uf/doodl-react` once, with a function that returns the element around the pages.

## How this relates to the PDF.js annotation layer

PDF.js has its own annotation layer for things already inside the PDF, such as links and form fields. doodl's marks are separate: a canvas drawn over each page, with its own shapes and its own JSON. They do not read or edit the annotations stored in the PDF.

## Limits

- doodl does not write marks into the PDF file. A marked-up document is the original PDF plus your JSON, so if you need an annotated PDF to send to someone, another tool has to do that step. `toSVG` and `toCanvasBlob` export the marks of a page, without the page under them.
- A finger or a pen draws like the mouse. With a drawing tool one finger draws and two zoom; with Select the page scrolls under a finger, except when the drag starts on the selection. With a text tool a finger scrolls, unless you set `textTouch`.
- Safari and iOS before 26.2 don't open a PDF without polyfills. The [README](https://github.com/n-uf/doodl/blob/main/packages/doodl-react-pdf/README.md) lists what is missing there and how to add it.
- The saved JSON may change between releases. Pin an exact version.

## FAQ

**Q: How do I add annotations to a PDF in React?**
A (44 words): Install `@n-uf/doodl-react-pdf`, `react-pdf` 11.1.0 and `pdfjs-dist` 6.5.438, and call `configureDefaultPdfWorker()` once. Take `doc` from `usePdfAnnotations()` and give it to `PdfAnnotationViewer` with your PDF's URL. Choose tools with `doc.setTool`, and save the marks with `exportAnnotations()`. They live in your JSON, not in the PDF file.

**Q: Which annotation shapes does doodl support?**
A (53 words): Rectangle, ellipse, line, arrow, polygon, freehand lines, a highlighter, text notes, and highlight, underline, strikeout and squiggly on the page's text. You can select, move, resize and delete them, and undo each step. There are no stamps, signatures or comment threads in 27.1.1. You can add a shape of your own with `defineShape`.

**Q: Where are the annotations stored?**
A (54 words): Wherever you put them. doodl gives you one JSON string per document, grouped by page, and does not store anything itself. Keep it in a database, `localStorage` or a file next to the PDF. The marks are not written into the PDF file, so a viewer that ignores your JSON shows the plain PDF.

**Q: Can I make the annotations read-only?**
A (44 words): Yes. Pass `readOnly` to `PdfAnnotationViewer`. Drawing, editing, dragging and resizing are off, but selecting a mark still works, so a reviewer can click a mark to see it. Load the saved marks with `importAnnotations` first. To show the PDF without any marks, set `annotationsEnabled={false}`.

## CTA

Install the PDF packages and pin the exact version.

```bash
pnpm add @n-uf/doodl-react-pdf@27.1.1 @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react-pdf@11.1.0 pdfjs-dist@6.5.438
```

## Related

- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [Annotate an image in React](/docs/react-image-annotation)
- [React PDF annotation libraries compared](/compare/react-pdf-annotation-libraries)

updated: 2026-12-25
