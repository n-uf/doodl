# Page copy: docs/react-pdf-highlight-text

- url: `/docs/react-pdf-highlight-text`
- main keyword: react pdf highlight text (variants in body: react pdf highlight, highlight selected text react)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-25), FAQPage
- title: React PDF highlight text: select, mark, export [46]
- description: Highlight text in a PDF in React with doodl: select it, highlight, underline or strike it out, read the words back, erase, and save as JSON. [140]
- h1: React PDF highlight text: select, mark, export

> Demo slot above the fold: studio in PDF mode on the sample PDF, tools MARK (`text-highlight`), UNDERLINE, STRIKE OUT, SQUIGGLY and UNMARK (`text-erase`), with a live list of the marked words next to it. Snippet goes directly under the demo.

## Intro

doodl does React PDF highlight text with one component, `PdfAnnotationViewer` from `@n-uf/doodl-react-pdf`. Set `tool="text-highlight"`, select text with a mouse or a pen, and read the highlights back as JSON. Underline, strikeout and squiggly work the same way. Each mark keeps its rectangles and the text it covers. They're saved per page in the page's own units, so zooming doesn't move them.

## Key takeaways

- Set `tool="text-highlight"` and select text: the page gets a `text-markup` shape with `kind: "highlight"`, its `rects` and the marked `text`.
- `text-underline`, `text-strikeout` and `text-squiggly` are tools too, and `text-erase` takes any of them off again.
- A finger scrolls the page. Set `textTouch` to mark text by finger.
- For the words under a rectangle or another shape, call `extractTextInShape`.
- Marks are an overlay kept as JSON. doodl never modifies the PDF file.
- Marking text needs a text layer, so a PDF that is only scanned images has nothing to select.

## Highlight selected text in a PDF

Install the PDF packages and call `configureDefaultPdfWorker()` once before you render. It points PDF.js at a version-pinned worker on the jsDelivr CDN, which means your page fetches from jsDelivr. To host the worker yourself, set `pdfjs.GlobalWorkerOptions.workerSrc` before the helper runs; it leaves a value you set alone.

```bash
pnpm add @n-uf/doodl-react-pdf@27.1.1 @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react react-dom react-pdf@11.1.0 pdfjs-dist@6.5.438
```

The command installs `react-pdf` 11.1.0 with `pdfjs-dist` 6.5.438, the pair to start with. Without polyfills this `pdfjs-dist` needs Safari or iOS 26.2 or newer. Keep one `pdfjs-dist` copy, because the worker version has to match. To build your app, this pair needs Node 22.13 or newer.

From doodl 27.1.1, `react-pdf` 10 works too. With 27.1.0 and `react-pdf` 10, text marks took the wrong words or didn't appear. We tried 10.5.0 with `pdfjs-dist` 5.4.296 and 11.1.0 with 6.5.438 in Chrome on 25 December 2026. Highlights landed on the words with both, except where `pdfjs-dist` 5.4.296 got its own text layer wrong: at some mixes of type size, zoom and screen, one line of it comes out three times too wide, with or without doodl.

```tsx
import { PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker();

export function Highlights() {
  // doc holds the marks of the whole PDF; getAllShapesFlat is current on every render
  const { doc, getAllShapesFlat, exportAnnotations } = usePdfAnnotations();
  const highlights = getAllShapesFlat().filter(
    (shape) => shape.type === "text-markup" && shape.kind === "highlight",
  );

  return (
    <>
      <PdfAnnotationViewer
        source="/your-file.pdf" // your PDF's URL
        scale={1.25}
        viewMode="scroll"
        tool="text-highlight"
        doc={doc}
        keyboard // undo, redo, Delete, Escape
      />
      <ul>{highlights.map((shape) => <li key={shape.id}>{shape.text}</li>)}</ul>
      <button onClick={() => localStorage.setItem("highlights", exportAnnotations())}>Save</button>
    </>
  );
}
```

`source` takes a URL or a `File`. The viewer renders the text layer by default (`renderTextLayer` is `true`), which marking text requires. In Next.js, import this component with `next/dynamic` and `ssr: false`: the PDF components are browser-only.

## Underline, strikeout and squiggly

The four kinds of text markup are four tools. Change the `tool` prop, or call `doc.setTool`:

| Tool | `kind` of the shape | Drawn as |
|---|---|---|
| `text-highlight` | `highlight` | a yellow box over the words |
| `text-underline` | `underline` | a line under them |
| `text-strikeout` | `strikeout` | a line through them |
| `text-squiggly` | `squiggly` | a wavy line under them |

Highlights are crisp boxes. For strokes that look drawn with a marker, as doodl's highlights did up to 26.x, give the viewer a `renderConfig`. Make it once, outside the component:

```tsx
import { organicMarker } from "@n-uf/doodl/shapes";
import { PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";

configureDefaultPdfWorker(); // once in your app

const MARKER = { markupRenderer: organicMarker() };

export function MarkerViewer() {
  return <PdfAnnotationViewer source="/your-file.pdf" scale={1.25} tool="text-highlight" renderConfig={MARKER} />;
}
```

## What a highlight stores

A text markup is a shape with a list of rectangles, one per line it spans, and the text it covers. A new mark is joined with those of its kind it touches (`mergeHighlights`, on by default). This is a highlight in the saved JSON:

```json
{
  "id": "0my1qb6q90003h5hwv064",
  "type": "text-markup",
  "kind": "highlight",
  "rects": [{ "x": 72, "y": 120, "width": 96, "height": 14 }],
  "text": "SOFTWARE DEVELOPMENT",
  "anchor": { "startOffset": 41, "endOffset": 61 },
  "style": {
    "fill": "#FFEB3B",
    "fillOpacity": 0.3,
    "stroke": "none",
    "strokeWidth": 0,
    "blendMode": "multiply"
  }
}
```

Coordinates are in the page's native units (PDF points at 72 DPI), not screen pixels. `anchor` is where the words are in the text of the page's text layer, as character offsets. `importAnnotations(json)` puts a saved file back and returns `false` if the text is no saved file of PDF annotations. Files from 26.x, with the older type `text-highlight`, open too. [Save a canvas drawing as JSON](/docs/drawing-json-format) shows the whole document.

## Ask before a mark is made

By default a selection becomes a mark at once. With `selectionMode="host"` it waits for you, for a popover with a note or a choice of kinds. `onPendingSelection` gets the selection, with `commit` and `cancel`:

```tsx
import { useRef, useState } from "react";
import type { PendingTextSelection } from "@n-uf/doodl/text-layer";
import { useDocumentKeyboard } from "@n-uf/doodl-react";
import { PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker(); // once in your app

export function HighlightWithNote() {
  const { doc } = usePdfAnnotations();
  const rootRef = useRef<HTMLDivElement>(null);
  useDocumentKeyboard(doc, () => rootRef.current); // undo, redo, Delete, Escape
  const [pending, setPending] = useState<PendingTextSelection | null>(null);
  const [note, setNote] = useState("");

  const finish = () => {
    setPending(null);
    setNote("");
  };

  return (
    <div ref={rootRef}>
      <PdfAnnotationViewer
        source="/your-file.pdf"
        scale={1.25}
        tool="text-highlight"
        doc={doc}
        selectionMode="host"
        onPendingSelection={setPending}
      />
      {pending && (
        <div>
          <q>{pending.text}</q>
          <input value={note} onChange={(event) => setNote(event.target.value)} aria-label="Note" />
          <button onClick={() => { pending.commit({ meta: { note } }); finish(); }}>Highlight</button>
          <button onClick={() => { pending.commit({ kind: "underline", meta: { note } }); finish(); }}>Underline</button>
          <button onClick={() => { pending.cancel(); finish(); }}>Cancel</button>
        </div>
      )}
    </div>
  );
}
```

The keys are attached to the element around the viewer and the popover, so Ctrl+Z also works right after a press on a popover button. Leave `keyboard` off the viewer here: a document needs its keys bound only once. The sample shows the popover below the PDF; in your app, place it where the reader is looking.

`meta` is your own data on the shape, and it is saved with it. With `interceptErase` erasing waits for you too.

## Get the words back

For a text markup, `shape.text` is the marked string: select half a word and you get half a word. Rectangles, ellipses, polygons and freehand marks don't store the words under them. Ask for them when you need them, while the page is on screen:

```ts
import { createTextLayerIndex, extractTextInShape } from "@n-uf/doodl/text-layer";
import { annotationSchema, type AnnotationShape } from "@n-uf/doodl-react";
import { getAnnotationTextLayerForPage } from "@n-uf/doodl-react-pdf";

export function textUnder(shape: AnnotationShape, page: number, scale: number): string {
  const layer = getAnnotationTextLayerForPage(page);
  if (!layer) return ""; // the page is not rendered
  const index = createTextLayerIndex(layer, { scale, measureGaps: true });
  return extractTextInShape(index, shape, annotationSchema, { snap: "word" });
}
```

`scale` is the viewer's. `measureGaps` reads a visible gap as a space, which keeps the cells of a table apart. With `snap: "word"` a mark takes whole words:

- A word is taken whole when at least half of its width lies inside the mark. Otherwise it is left out. A mark that starts inside a word gives "SOFTWARE DEVELOPMENT", not "FTWARE DEVELOPMENT".
- If no word qualifies, the mark takes the words it touches on the one line it covers, provided it covers at least half the line height or its center is on the line. A mark that only grazes a line takes nothing.
- Leading and trailing spaces and punctuation such as `: ; , . ! ?`, dashes and bullets are trimmed. A single leading `-`, `−` or `.` before a digit or letter stays, so "−1,250.00" and ".NET" survive.

Without `snap` you get each character whose center is inside. For a plain box instead of a shape there is `extractTextInBounds`.

If you want the text without writing code, the studio on this site does the same read for you: draw or select a mark on a PDF page and the "Text under the mark" card shows the words under it, with a Copy button.

## Mark text with a finger or a pen

A mouse and a pen mark text by dragging over it. A finger scrolls the page. Set `textTouch` on the viewer, and with a text tool one finger marks and erases while two scroll and zoom. Offer it as a switch if people read and mark on the same screen.

## Erase part of a highlight

The `text-erase` tool (UNMARK in the studio, key U) is the marker in reverse. Drag over marked text and the mark goes away under your drag: a fully covered one is deleted, a partly covered one is trimmed, and erasing the middle of one splits it in two. A partly erased word goes as a whole. Undo brings it back.

## Find text in the PDF

`usePdfFind` searches the text layers of the pages you name. Give it the `doc`, and the matches show on the pages, on top of the marks but not among them: they are in no saved file and no undo.

```tsx
import { useState } from "react";
import { getAnnotationTextLayerForPage } from "@n-uf/doodl-react-pdf";
import { FindBar, PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations, usePdfFind } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker(); // once in your app

const SCALE = 1.25;

export function Searchable() {
  const { doc } = usePdfAnnotations();
  const [pages, setPages] = useState<number[]>([]);
  const find = usePdfFind({
    doc,
    pages,
    getTextLayer: (page) => getAnnotationTextLayerForPage(page),
    getScale: () => SCALE,
  });

  return (
    <>
      <FindBar find={find} />
      <PdfAnnotationViewer
        source="/your-file.pdf"
        scale={SCALE}
        viewMode="scroll"
        doc={doc}
        keyboard
        onPdfLoad={(count) => setPages(Array.from({ length: count }, (_, i) => i + 1))}
      />
    </>
  );
}
```

`FindBar` is styled with Tailwind classes: without Tailwind it works, but as plain, unstyled controls. With Tailwind 4, let it scan the package, or the classes are missing: `@source "../node_modules/@n-uf/doodl-react-pdf/dist/**/*.{js,mjs,cjs}";` in your CSS file. For a bar of your own, use `find.query`, `find.setQuery`, `find.next` and `find.prev`.

The active match flashes. Scrolling to it is yours: watch `find.locateToken` and scroll to `find.activeMatch`. The text and your query are normalized the same way, so ligatures, non-breaking spaces, runs of whitespace, soft hyphens and zero-width joiners don't cause a miss. Whole-word search uses Unicode letters, so "Whit" does not match inside "Whitéman". For a rule of your own, pass `accept(text, start, end)`.

## Highlight selected text on a plain HTML page

The same tools work without a PDF. `<DoodlCanvas />` from `@n-uf/doodl-react` accepts your own markup as the text layer:

```tsx
import { DoodlCanvas } from "@n-uf/doodl-react";

export function Memo() {
  return (
    <DoodlCanvas
      width={640}
      height={360}
      initialTool="text-highlight"
      withTextLayer
      textLayerContent={<p>The supplier shall deliver the software within 30 days.</p>}
      onShapesChange={(shapes) => console.log(shapes)}
    />
  );
}
```

The studio's TEXT mode marks plain HTML in the same way. Without React, `bindTextLayer(view, element)` from `@n-uf/doodl/text-layer` ties a text element to a view; [Annotate a web page with JavaScript](/blog/annotate-a-web-page-with-javascript) has that example.

## Limits

- Highlights are shapes drawn over the page and saved as JSON. doodl does not write them into the PDF file: `@n-uf/doodl-react-pdf` only reads and renders it.
- A PDF with no text layer (a scan without OCR) has no text to select.
- The words under a shape can be read only while the page's text layer is in the DOM.
- The saved JSON is not final. A new release may need old files converted: pin an exact version.
- There is no guide yet for the core with plain PDF.js, without React.

## FAQ

**Q: How do I highlight selected text in React?**
A (49 words): Render `PdfAnnotationViewer` with `tool="text-highlight"` for a PDF, or `<DoodlCanvas withTextLayer />` with your own content for plain HTML. Select text with a mouse or a pen and doodl stores a highlight with the covered text and its rectangles. Read them from `usePdfAnnotations` or `onShapesChange`, and export them as JSON.

**Q: Can I get the highlighted text as a string?**
A (50 words): Yes. A highlight, underline, strikeout or squiggly stores the marked string in its `text` field. Read it with `getAllShapesFlat()` from `usePdfAnnotations`, or from the shapes passed to your change callback. Rectangles and other shapes don't store words: call `extractTextInShape` with the page's text layer to get the words under one.

**Q: Do highlights survive zoom and page resize?**
A (55 words): Yes. Highlights are stored in the page's native units, PDF points at 72 DPI, and the viewer converts them to screen pixels at the current scale. Changing `scale` redraws them in place, keeps the selection and the undo, and does not change the saved JSON. Only a new release of doodl can change the format.

**Q: Does it work on scanned PDFs?**
A (54 words): Only if the scan has a text layer. Text markup selects text from PDF.js's text layer, so an image-only scan offers nothing to select. Run OCR first and the highlight tool works on the recognized text. Rectangles, ellipses and the freehand highlighter still draw on a scan, but there are no words to read.

## CTA

Install the PDF packages and pin the version. The API is not final.

```bash
pnpm add @n-uf/doodl-react-pdf@27.1.1 @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react-pdf@11.1.0 pdfjs-dist@6.5.438
```

## Related

- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [Upgrade doodl from 26.x to 27](/docs/upgrade-from-26)
- [doodl documentation](/docs)

updated: 2026-12-25
