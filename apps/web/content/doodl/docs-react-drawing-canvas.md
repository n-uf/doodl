# Page copy: docs/react-drawing-canvas

- url: `/docs/react-drawing-canvas`
- main keyword: react drawing canvas (variants in body: react canvas draw, react drawing canvas library, react drawing component)
- do not use: "canvas smooth lines" (n-uf.com article's), "canvas annotation" (Canvas LMS)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-24), FAQPage
- title: React drawing canvas: freehand, shapes, undo [44]
- description: A React drawing canvas in one component: freehand, shapes, arrows, text and an eraser, undo and redo, JSON, SVG and PNG. Compared with two others. [146]
- h1: React drawing canvas: freehand, shapes and undo

> Demo slot above the fold: a bare `<DoodlCanvas />` with the snippet's buttons, or the studio with its style bar and undo and redo visible. Snippet directly under the demo.

## Intro

A React drawing canvas with doodl is the `<DoodlCanvas />` component from `@n-uf/doodl-react`: a canvas element with freehand, rectangle, ellipse, line, arrow, polygon and text tools, an eraser, styles, undo and redo. The drawing saves as JSON and exports as SVG or PNG. It is for marking things up, not a whiteboard. You draw with a mouse, a finger or a pen.

## Key takeaways

- `<DoodlCanvas width height />` gives you a canvas with 10 tools, undo and redo. Five more mark text, once there is a text layer under the canvas. `ref.current.doc` has every call that changes it: `setTool`, `setStyle`, `undo`, `redo`, `transact`.
- The drawing is a list of shapes you can select, move, resize, turn and delete, saved as JSON.
- `toSVG` and `toCanvasBlob` turn it into an SVG file, or a PNG, WebP or JPEG.
- A mouse, a finger or a pen draws. With a drawing tool one finger draws and two zoom.
- For a small bundle, leave the component out and put the core together from its parts: 21.7 kB gzip for four shapes and their tools.

## A drawing canvas in React

```bash
pnpm add @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react react-dom
```

```tsx
import { useRef, useState } from "react";
import { DoodlCanvas, type AnnotationShape, type DoodlCanvasRef } from "@n-uf/doodl-react";

export function Board() {
  const drawing = useRef<DoodlCanvasRef>(null);
  const [shapes, setShapes] = useState<readonly AnnotationShape[]>([]);

  return (
    <div>
      <button onClick={() => drawing.current?.doc.setTool("freehand")}>Pen</button>
      <button onClick={() => drawing.current?.doc.setTool("rect")}>Rectangle</button>
      <button onClick={() => drawing.current?.doc.setTool("arrow")}>Arrow</button>
      <button onClick={() => drawing.current?.doc.undo()}>Undo</button>
      <button onClick={() => drawing.current?.doc.redo()}>Redo</button>
      <DoodlCanvas
        ref={drawing}
        width={800}
        height={500}
        initialTool="freehand"
        onShapesChange={setShapes}
      />
      <p>{shapes.length} shapes</p>
      <button onClick={() => localStorage.setItem("drawing", drawing.current?.exportJSON() ?? "")}>Save</button>
    </div>
  );
}
```

`width` and `height` are the size of the drawing in CSS pixels. Without them the component fills its parent and follows it, so the parent needs a size of its own. The box is placed with inline styles: no Tailwind, no stylesheet. An empty canvas is transparent and has no edge, so on a white page give it one, for example `style={{ outline: "1px solid #d4d4d8" }}`.

### A toolbar that knows the state

To show the active tool or gray out Undo, make the document yourself and read it with `useDocument`. The component renders again when the document changes, but not for every move of the pointer.

```tsx
import { useState } from "react";
import { createAnnotationDocument, DoodlCanvas, useDocument } from "@n-uf/doodl-react";

export function BoardWithToolbar() {
  const [doc] = useState(() => createAnnotationDocument({ tool: "freehand" }));
  const { tool, style, history, selection } = useDocument(doc);

  return (
    <div>
      {doc.tools
        .filter(({ textAction }) => !textAction) // the text tools need a text layer
        .map(({ id, label }) => (
          <button key={id} aria-pressed={id === tool} onClick={() => doc.setTool(id)}>{label}</button>
        ))}
      <button onClick={() => doc.setStyle({ ...style, stroke: "#2563eb", strokeWidth: 4 })}>Blue</button>
      <button disabled={!history.canUndo} onClick={() => doc.undo()}>Undo</button>
      <button disabled={!history.canRedo} onClick={() => doc.redo()}>Redo</button>
      <button disabled={!selection.ids.length} onClick={() => doc.deleteSelection()}>Delete</button>
      <DoodlCanvas doc={doc} width={800} height={500} />
    </div>
  );
}
```

`initialTool`, `initialStyle`, `initialShapes` and `history` are for a canvas that makes its own document. With `doc`, give them to `createAnnotationDocument`.

## Tools and style

| Tool id | Key | What it does |
|---|---|---|
| `select` | V | selects, moves, resizes and turns |
| `rect`, `ellipse` | R, O | draw a box or an ellipse |
| `line`, `arrow` | L, A | draw a line, with or without a head; its handles are the ends and the middle, for one bend |
| `polygon` | P | a point with each press; the first point or a double click closes it |
| `freehand`, `highlighter` | F, H | draw by hand, the second with a yellow marker |
| `text` | T | a click opens an editor; Enter commits, Shift+Enter starts a line, Escape cancels |
| `eraser` | E | deletes every shape it sweeps over, as one undo step |
| `text-highlight`, `text-underline`, `text-strikeout`, `text-squiggly`, `text-erase` | M for highlight, U for erase | mark the text of a page or a PDF, with a text layer |

The canvas listens for undo, redo, Delete, Escape and the arrow keys, which move the selection. The letters are suggestions for your toolbar: `ANNOTATION_TOOL_DEFINITIONS` has them with a label for each tool, and `toToolItems()` makes toolbar items with icons of them.

With Rectangle, Ellipse, Line, Arrow, Polygon or Text, what you draw is selected and the tool stays active. A press on the selection then moves or resizes it, and a press anywhere else draws. `selectionAdjustingTools={[]}` makes every press draw.

`doc.setStyle` sets the style of the next shapes: `fill`, `fillOpacity`, `stroke`, `strokeWidth`, `strokeOpacity`, `strokeDash`, `cornerRadius`, `blendMode` and more. It takes the whole style and replaces the old one, so spread the current style as the toolbar above does. To restyle shapes that exist, change them in a transaction, which is one undo step:

```ts
import type { ShapeStyle } from "@n-uf/doodl";
import type { DoodlCanvasRef } from "@n-uf/doodl-react";

export function restyleSelection({ doc }: DoodlCanvasRef, changes: ShapeStyle): void {
  doc.transact("Restyle", (tx) => {
    for (const id of doc.getSelection().ids) {
      tx.update(id, (shape) => ({ ...shape, style: { ...shape.style, ...changes } }));
    }
  });
}
```

## Undo, redo and transactions

Undo keeps 100 steps by default; `history={{ maxEntries: 20 }}` changes that and `history={false}` turns it off. A drag is one step, made on release. `tx.add`, `tx.update`, `tx.remove` and `tx.reorder` in one `doc.transact` are one step too, so clearing the canvas can be undone:

```ts
import type { DoodlCanvasRef } from "@n-uf/doodl-react";

export function clear({ doc }: DoodlCanvasRef): void {
  doc.transact("Clear", (tx) => {
    for (const { id } of doc.getPageSnapshot("main")) tx.remove(id);
  });
}
```

## Save, load and export

`exportJSON()` returns the drawing as a JSON string and `importJSON(json)` replaces the drawing with a saved one, also one of 26.x. Undo begins anew after a load. A load also calls `onShapesChange`, so if you save there, don't save while you load. [Save a canvas drawing as JSON](/docs/drawing-json-format) shows the document and a round trip. The format is not final.

For a file somebody can open without doodl, `@n-uf/doodl/export` has two functions:

```ts
import { toCanvasBlob, toSVG } from "@n-uf/doodl/export";
import type { DoodlCanvasRef } from "@n-uf/doodl-react";

export function toSvgText({ doc }: DoodlCanvasRef): string {
  return toSVG({ doc }, doc.schema, { backgroundColor: "#ffffff" });
}

export function toPng({ doc }: DoodlCanvasRef): Promise<Blob> {
  return toCanvasBlob({ doc }, doc.schema, { type: "image/png", scale: 2 });
}
```

Both export the whole page. `bounds` picks a part and `padding` adds space around it. `toCanvasBlob` also writes WebP and JPEG, with a `quality` from 0 to 1. `toSVG` needs no DOM, so it can run on a server. The file holds the shapes, not what lies under the canvas.

## The core in parts, for a small bundle

`createAnnotationDocument` comes with every shape and tool. Without React, or to ship less, make the document from what you need. `drawingShapes` is rectangle, ellipse, line and freehand:

```ts
import { createDocument, createSchema, mountView, selectTool } from "@n-uf/doodl";
import { drawingShapes, drawingTools } from "@n-uf/doodl/shapes";

const canvas = document.querySelector<HTMLCanvasElement>("#board")!;

const doc = createDocument({
  schema: createSchema(drawingShapes),
  tools: [selectTool(), ...drawingTools],
  tool: "freehand",
});
const view = mountView(doc, canvas, { pageId: "main" });
view.resize({ width: 800, height: 500 });
```

The README gives 21.7 kB gzip for this set: `createSchema`, `createDocument`, `mountView`, `selectTool`, `drawingShapes` and `drawingTools`. Undo is a part of its own, `history: createHistory()` from `@n-uf/doodl/history`, and so are the keys, `bindKeyboard(doc, window)` from `@n-uf/doodl/keyboard`. They include Ctrl+A, which selects every shape; `commands` picks the ones you want. `createDoodl(canvas, options)` is the same in one call, for one page. In React, `usePageView(doc, canvasRef, options)` mounts a view on a canvas of your own.

## How doodl compares with other React drawing components

Facts below come from each project's own npm page or GitHub README, `checked: 2026-12-04`; doodl's, except its downloads, are from the packages of 27.1.0, checked on 2026-12-24. Weekly downloads are npm's last-week figures for 26 November to 2 December 2026, and include CI and mirror installs.

| | doodl (`@n-uf/doodl-react`) | react-sketch-canvas | react-canvas-draw |
|---|---|---|---|
| Draws with | canvas element | SVG | canvas element |
| Tools | select, rect, ellipse, polygon, line, arrow, freehand, highlighter, text, eraser | pen and eraser | brush |
| Input | mouse, finger and pen (README) | mouse, touch and graphic tablets (README) | not stated in the README read |
| Undo and redo | yes | yes | yes |
| Save and export | JSON you can reload; SVG; PNG, WebP or JPEG | PNG or JPEG data URL, SVG, paths you can reload | save data string, data URL |
| Licence | PolyForm Perimeter 1.0.1 (source-available) | MIT | MIT |
| Weekly downloads (2 Dec 2026) | 34 | 62,093 | 44,916 |
| Latest release | 27.1.0, 24 Dec 2026 (changelog) | 8.0.0, 27 May 2026 | 1.2.1, 8 Nov 2021 |
| Stability | README: API and JSON not final | not stated | repository archived on GitHub |
| checked | 2026-12-04 (downloads), 2026-12-24 (rest) | 2026-12-04 | 2026-12-04 |

When not to choose doodl:

- You only need a pen and an eraser, under an MIT licence. react-sketch-canvas is that, and it exports PNG and SVG too.
- You want a stable API. doodl's README says its API is not final and recommends Excalidraw for a stable canvas.
- You are building a product that competes with doodl. The PolyForm Perimeter licence forbids it.

When doodl fits: you want shapes, arrows and text you can select and resize as well as a pen, one JSON document for the result, and the same library to mark up PDFs and images later.

## FAQ

**Q: How do I add a drawing canvas to a React app?**
A (44 words): Install `@n-uf/doodl` and `@n-uf/doodl-react`, then render `<DoodlCanvas width={800} height={500} initialTool="freehand" />` with a ref. `ref.current.doc` has `setTool`, `setStyle`, `undo` and `redo`, and the ref itself has `exportJSON` and `importJSON`. It needs React 19, and a finger or a pen draws as the mouse does.

**Q: Does the doodl canvas work on touch screens?**
A (55 words): Yes. A finger or a pen draws shapes and freehand lines as the mouse does, and moves and resizes a selection. With a drawing tool one finger draws and two zoom. With Select, or in a read-only canvas, the page scrolls under a finger, unless the drag starts on the selection. `touch={false}` turns it off.

**Q: How many undo steps does it keep?**
A (53 words): One hundred by default. When the limit is reached, the oldest step drops off. Set another number with `history={{ maxEntries: 20 }}`. `onHistoryChange` reports whether undo and redo are available, so you can enable and disable your buttons. Deleting the selection is one step, and so is everything you change in one `doc.transact`.

**Q: Can I export the drawing as an image?**
A (51 words): Yes. `toCanvasBlob` from `@n-uf/doodl/export` gives a PNG, WebP or JPEG blob at the scale you choose, and `toSVG` gives the text of an SVG file. Both hold the drawn shapes only, not a photo or a page under the canvas. To open the drawing again later, save the JSON as well.

## CTA

Install the two packages and pin the version. The API is not final.

```bash
pnpm add @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1 react react-dom
```

## Related

- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [Annotate an image in React](/docs/react-image-annotation)
- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [Upgrade doodl from 26.x to 27](/docs/upgrade-from-26)
- [doodl documentation](/docs)

updated: 2026-12-24
