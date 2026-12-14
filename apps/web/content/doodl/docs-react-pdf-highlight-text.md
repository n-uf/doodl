# Page copy: docs/react-pdf-highlight-text

- url: `/docs/react-pdf-highlight-text`
- main keyword: react pdf highlight text (variants in body: react pdf highlight, highlight selected text react)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-12), FAQPage
- title: React PDF highlight text: select, mark, export [46]
- description: Highlight text in a PDF in React with doodl: select with a mouse, finger or pen, read the marked words back, erase, and save the highlights as JSON. [149]
- h1: React PDF highlight text: select, mark, export

> Demo slot above the fold: studio in PDF mode on the sample PDF, tools MARK (text-highlight) and ERASE (text-unhighlight), with a live list of the words under each mark next to it. Snippet goes directly under the demo.

## Intro

For React PDF highlight text, doodl gives you `PdfAnnotationViewer` from `@n-uf/doodl-react-pdf`: set `tool="text-highlight"`, select text with a mouse, a finger or a pen, and read the highlights back as JSON. Each highlight keeps its rectangles and the text it covers. They're saved per page in the page's own units, so zooming doesn't move them.

## Key takeaways

- Set `tool="text-highlight"` and select text: the viewer stores a `text-highlight` shape with `rects` and the highlighted `text`.
- Area marks (rectangle, ellipse, polygon, freehand) over text store the whole words under them in `shape.text` (26.11.1).
- Highlights are an overlay kept as JSON. doodl never modifies the PDF file.
- Text highlight needs a text layer, so a PDF that is only scanned images has nothing to select.

## Highlight selected text in a PDF

Install the PDF packages and call `configureDefaultPdfWorker()` once before you render. It points PDF.js at a version-pinned worker on the jsDelivr CDN, which means your page fetches from jsDelivr. To host the worker yourself, set `pdfjs.GlobalWorkerOptions.workerSrc` before the helper runs; it leaves a value you set alone.

```bash
pnpm add @n-uf/doodl-react-pdf @n-uf/doodl @n-uf/doodl-react react react-dom react-pdf@10 pdfjs-dist@5.4.296
```

doodl 26.12.0 works with two pairs: `react-pdf` 10 with `pdfjs-dist` 5, and `react-pdf` 11 with `pdfjs-dist` 6. The command above installs the first pair with `pdfjs-dist` 5.4.296, the version `react-pdf` 10 pins. For the second pair, install `react-pdf@11` with the `pdfjs-dist` it pins, 6.2.108 or newer (versions from 5.6.83 up to 6.2.107 have a pdf.js security advisory). Keep one `pdfjs-dist` copy, because the worker version has to match.

```tsx
import { PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker();

export function Highlights() {
  const { annotations, setPageAnnotations, exportAnnotations } = usePdfAnnotations();
  // annotations is state (a Map of page number to shapes), so this list is current on every render
  const quotes = [...annotations.values()]
    .flat()
    .filter((shape) => shape.type === "text-highlight")
    .map((shape) => shape.text);

  return (
    <>
      <PdfAnnotationViewer
        source="/your-file.pdf" // your PDF's URL
        scale={1.25}
        viewMode="scroll"
        tool="text-highlight"
        annotations={annotations}
        onAnnotationsChange={setPageAnnotations}
      />
      <ul>{quotes.map((q, i) => <li key={i}>{q}</li>)}</ul>
      <button onClick={() => localStorage.setItem("highlights", exportAnnotations())}>Save</button>
    </>
  );
}
```

`source` takes a URL or a `File`. The viewer renders the text layer by default (`renderTextLayer` is `true`), which text highlighting requires. In Next.js, import this component with `next/dynamic` and `ssr: false`: the PDF components are browser-only.

## What a highlight stores

A text highlight is a shape with a list of rectangles, one per line it spans, and the text it covers. Overlapping highlights are merged by default (`mergeHighlights`). This is one page of the saved JSON:

```json
{
  "version": 1,
  "pages": [
    {
      "pageNumber": 1,
      "shapes": [
        {
          "id": "shape-1796379073331-e1yyr7",
          "type": "text-highlight",
          "rects": [{ "x": 72, "y": 120, "width": 96, "height": 14 }],
          "text": "SOFTWARE DEVELOPMENT",
          "style": {
            "fill": "#FFEB3B",
            "fillOpacity": 0.4,
            "stroke": "none",
            "strokeWidth": 0,
            "blendMode": "multiply"
          }
        }
      ]
    }
  ]
}
```

Coordinates are in the page's native units (PDF points at 72 DPI), not screen pixels. `importAnnotations(json)` puts them back and returns `false` if the document is not `version: 1` with a `pages` array.

## Get the highlighted words back

For a text highlight, `shape.text` is the selected string. For the area tools (rectangle, ellipse, polygon, freehand), doodl stores the words under the mark in the same `text` field when a text layer is attached. Since 26.11.1 those marks take whole words:

- A word is taken whole when at least half of its width lies inside the mark. Otherwise it is left out. "FTWARE DEVELOPMENT" became "SOFTWARE DEVELOPMENT".
- If no word qualifies, the mark takes the words it touches on the one line it covers, provided it covers at least half the line height or its centre is on the line. A mark that only grazes a line takes nothing.
- Leading and trailing spaces and punctuation such as `: ; , . ! ?`, dashes and bullets are trimmed. A single leading `-`, `−` or `.` before a digit or letter stays, so "−1,250.00" and ".NET" survive.
- Rotated and slanted text reads in text order.

Text highlights keep character-precise extraction: select half a word and you get half a word.

If you want the text without writing code, the doodl studio does the same read for you: draw or select a mark on a PDF page and the "Text under the selection" card shows the words under it, with a Copy button.

## Mark text with a finger or a pen

Since 26.12.0 a finger or a pen drag across the text makes the same highlight a mouse drag makes, and the eraser works the same way. Only the primary pointer counts, so a second finger does nothing. While a text tool is active the text layer takes the touch, so the drag does not scroll the page; with Select or any other tool the page scrolls over the text as before. On a PDF page the mark keeps the last character of a line, even a narrow one such as a full stop.

## Erase part of a highlight

The `text-unhighlight` tool (ERASE in the studio, key U) is a highlighter in reverse. Drag over highlighted text and the highlight goes away under your drag: a fully covered highlight is deleted, a partly covered one is trimmed, and erasing the middle of one splits it in two. Undo brings it back.

## Find text and highlight it

`usePdfFind` and `findTextInTextLayer` search the rendered text layer. Both normalise the layer text and your query the same way: ligatures, non-breaking spaces, runs of whitespace, soft hyphens and zero-width joiners no longer cause a miss. Word mode uses Unicode letters, so "Whit" does not match inside "Whitéman". Matches come back with rectangles you can turn into highlights.

## Highlight selected text on a plain HTML page

The same tool works without a PDF. Since 26.11.0, `<Doodl />` from `@n-uf/doodl-react` accepts your own markup as the text layer:

```tsx
import { useEffect, useRef } from "react";
import { Doodl, type DoodlRef } from "@n-uf/doodl-react";

export function Memo() {
  const ref = useRef<DoodlRef>(null);

  // 26.11.1 leaves the canvas buffer at 300x150, so size it on the instance. The ref
  // holds the instance only after the first state change: nudge one, then retry.
  useEffect(() => {
    let frame = 0;
    const size = () => {
      const doodl = ref.current?.doodl;
      if (doodl) return doodl.setDimensions(640, 360);
      ref.current?.setStyle({});
      frame = requestAnimationFrame(size);
    };
    size();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <Doodl
      ref={ref}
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

The studio's TEXT mode is built this way. For PDF-style text layers doodl checks each selection against the text spans (`validateAgainstSpans: "auto"`, detected per gesture); on plain HTML it skips that check.

## Limits

- Highlights are shapes drawn over the page and saved as JSON. doodl does not write them into the PDF file: `@n-uf/doodl-react-pdf` only reads and renders it.
- A PDF with no text layer (a scan without OCR) has no text to select.
- The saved JSON is not final. A new release may need old files converted: pin an exact version.
- Using the core with plain PDF.js, without React, is not documented yet.

## FAQ

**Q: How do I highlight selected text in React?**
A (46 words): Render `PdfAnnotationViewer` with `tool="text-highlight"` for a PDF, or `<Doodl withTextLayer />` with your own content for plain HTML. Select text with a mouse, a finger or a pen and doodl stores a highlight with the covered text and its rectangles. Read them from `onAnnotationsChange` or `onShapesChange`, and export them as JSON.

**Q: Can I get the highlighted text as a string?**
A (49 words): Yes. A text highlight stores the selected string in its `text` field. Rectangle, ellipse, polygon and freehand marks store the whole words under them in the same field when a text layer is attached. Read it with `getAllShapesFlat()` from `usePdfAnnotations`, or from the shapes passed to your change callback.

**Q: Do highlights survive zoom and page resize?**
A (49 words): Yes. Highlights are stored in the page's native units, PDF points at 72 DPI, and the viewer converts them to screen pixels at the current scale. Changing `scale` redraws them in place, and the saved JSON does not change. Only a new release of doodl can change the format.

**Q: Does it work on scanned PDFs?**
A (51 words): Only if the scan has a text layer. Text highlighting selects text from PDF.js's text layer, so an image-only scan offers nothing to select. Run OCR first and the highlight tool works on the recognised text. The area tools (rectangle, ellipse) still draw on a scan, but they store no words.

## CTA

Install the PDF packages and pin the version. The API is not final.

```bash
pnpm add @n-uf/doodl-react-pdf@26.12.0 @n-uf/doodl@26.12.0 @n-uf/doodl-react@26.12.0 react-pdf@10 pdfjs-dist@5.4.296
```

## Related

- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [doodl documentation](/docs)

updated: 2026-12-12
