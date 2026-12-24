# Page copy: docs/react-drawing-canvas

- url: `/docs/react-drawing-canvas`
- main keyword: react drawing canvas (variants in body: react canvas draw, react drawing canvas library, react drawing component)
- do not use: "canvas smooth lines" (n-uf.com article's), "canvas annotation" (Canvas LMS)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-23), FAQPage
- title: React drawing canvas: freehand, shapes, undo [44]
- description: A React drawing canvas in one component: freehand, rectangles, ellipses, polygons and text, undo and redo, JSON export. Compared with two others. [145]
- h1: React drawing canvas: freehand, shapes and undo

> Demo slot above the fold: a bare `<Doodl />` canvas with the snippet's buttons, or the studio with its style bar and undo and redo visible. Snippet directly under the demo.

## Intro

This page is for version 26.12.1. Version 27.1.0 has a new API; see the changelog of each package until this page is updated.

A React drawing canvas with doodl is the `<Doodl />` component from `@n-uf/doodl-react`: a canvas element with freehand, rectangle, ellipse, polygon and text tools, a style, undo and redo, and JSON export. It is a drawing component for marking things up, not a whiteboard, and a mouse, a finger or a pen draws on it.

## Key takeaways

- `<Doodl width height />` gives you a canvas with nine tool ids, undo and redo, and a ref API (`setTool`, `setStyle`, `undo`, `redo`, `exportJSON`).
- The drawing is a list of shapes you can select, move, resize and delete, saved as JSON.
- A mouse, a finger or a pen draws since 26.12.0. Only the primary pointer counts, so a second finger draws nothing.
- doodl 26.12.1 has no image export; drawings save as JSON.
- For a plain pen with PNG or SVG export, react-sketch-canvas fits better. The table below has dated facts.

## A drawing canvas in React

```bash
pnpm add @n-uf/doodl@26.12.1 @n-uf/doodl-react@26.12.1 react react-dom
```

```tsx
import { useRef, useState } from "react";
import { Doodl, type DoodlRef } from "@n-uf/doodl-react";
import type { DrawShape } from "@n-uf/doodl";

export function Board() {
  const ref = useRef<DoodlRef>(null);
  const [shapes, setShapes] = useState<DrawShape[]>([]);

  return (
    <div>
      <button onClick={() => ref.current?.setTool("freehand")}>Pen</button>
      <button onClick={() => ref.current?.setTool("rect")}>Rectangle</button>
      <button onClick={() => ref.current?.setStyle({ stroke: "#2563eb", strokeWidth: 4 })}>Blue</button>
      <button onClick={() => ref.current?.undo()}>Undo</button>
      <button onClick={() => ref.current?.redo()}>Redo</button>
      <Doodl
        ref={ref}
        width={800}
        height={500}
        initialTool="freehand"
        onShapesChange={setShapes}
      />
      <p>{shapes.length} shapes</p>
      <button onClick={() => localStorage.setItem("drawing", ref.current?.exportJSON() ?? "")}>Save</button>
    </div>
  );
}
```

`width` and `height` set the size of the canvas box in pixels, and, times the device pixel ratio, the size of the drawing buffer, at mount and whenever they change. Without them the component fills its parent and a resize observer keeps the buffer at the parent's size. Without React, the same thing is `createDoodl(canvasElement)` from `@n-uf/doodl`, followed by `setDimensions`.

## Tools and style

The tool ids are `select`, `rect`, `ellipse`, `polygon`, `freehand`, `highlight`, `text`, `text-highlight` and `text-unhighlight`. The studio on the home page labels them SELECT, RECT, ELLIPSE, POLY, DRAW, TEXT, MARK and ERASE, on the keys V, R, O, P, F, T, M and U. The core's `highlight` tool (H) is a freehand highlighter.

`setStyle` takes a partial style: `fill`, `fillOpacity`, `stroke`, `strokeWidth`, `strokeOpacity`, `strokeDash`, `blendMode` and a few more. The style applies to the next shape you draw. To restyle shapes that exist, call `updateShapes([{ id, updates }])` on `ref.current.doodl`: several shapes change as one undo step and the selection stays. `ref.current.doodl` is the core instance, and it is there from the parent's first `useEffect`.

## Undo, redo and selection

Undo history keeps 50 steps by default. `undo()`, `redo()`, `clear()` and `deleteSelected()` are on the ref, and `onHistoryChange` tells you when the buttons should enable. The select tool shows handles to resize a shape, and drags to move it.

## Save and load

`exportJSON()` returns the whole drawing as a JSON string, and the core's `deserializeState` plus `setState` loads it back with validation. [Save a canvas drawing as JSON](/docs/drawing-json-format) shows the document and a round trip. The format is not final.

## How doodl compares with other React drawing components

Facts below come from each project's own npm page or GitHub README, `checked: 2026-12-04`; doodl's, except its downloads, were checked again on 2026-12-23. Weekly downloads are npm's last-week figures for 26 November to 2 December 2026, and include CI and mirror installs.

| | doodl (`@n-uf/doodl-react`) | react-sketch-canvas | react-canvas-draw |
|---|---|---|---|
| Draws with | canvas element | SVG | canvas element |
| Tools | select, rect, ellipse, polygon, freehand, text | pen and eraser | brush |
| Input | mouse, finger and pen (26.12.0 changelog) | mouse, touch and graphic tablets (README) | not stated in the README read |
| Undo and redo | yes | yes | yes |
| Save and export | JSON (`exportJSON`); no image export | PNG or JPEG data URL, SVG, paths you can reload | save data string, data URL |
| Licence | PolyForm Perimeter 1.0.1 (source-available) | MIT | MIT |
| Weekly downloads (2 Dec 2026) | 34 | 62,093 | 44,916 |
| Latest release | 26.12.1, 23 Dec 2026 (changelog) | 8.0.0, 27 May 2026 | 1.2.1, 8 Nov 2021 |
| Stability | README: API and JSON not final | not stated | repository archived on GitHub |
| checked | 2026-12-04 (downloads), 2026-12-23 (rest) | 2026-12-04 | 2026-12-04 |

When not to choose doodl:

- You need a PNG or SVG of the drawing. react-sketch-canvas exports both.
- You want a stable API. doodl's README says its API is not final and recommends Excalidraw for a stable canvas.
- You are building a product that competes with doodl. The PolyForm Perimeter licence forbids it.

When doodl fits: you want shapes and text you can select and resize as well as a pen, one JSON document for the result, and the same library to mark up PDFs later.

## FAQ

**Q: How do I add a drawing canvas to a React app?**
A (47 words): Install `@n-uf/doodl` and `@n-uf/doodl-react`, then render `<Doodl width={800} height={500} />` with a ref. The props size the canvas and its drawing buffer. The ref also has `setTool`, `setStyle`, `undo`, `redo` and `exportJSON`. It needs React 19, and a finger or a pen draws as the mouse does.

**Q: Does the doodl canvas work on touch screens?**
A (53 words): Yes, since 26.12.0. A finger or a pen draws rectangles, ellipses, polygons, freehand lines and highlights as the mouse does, and moves and resizes a selection. Only the primary pointer counts, so a second finger draws nothing. With a drawing tool the page does not scroll under the finger; with Select it does.

**Q: How many undo steps does it keep?**
A (48 words): Fifty by default. When the limit is reached, the oldest step drops off. `onHistoryChange` reports whether undo and redo are available, so you can enable and disable your buttons. Clearing the canvas and deleting the selected shapes are history steps too, so a mistaken clear can be undone.

**Q: Can I export the drawing as an image?**
A (47 words): No. doodl 26.12.1 has no image export; drawings save as JSON. That JSON is a list of shapes with coordinates and styles, which doodl loads back onto the canvas. If you need a PNG or SVG file of the drawing, react-sketch-canvas has `exportImage` and `exportSvg` built in.

## CTA

Install the two packages and pin the version. The API is not final.

```bash
pnpm add @n-uf/doodl@26.12.1 @n-uf/doodl-react@26.12.1 react react-dom
```

## Related

- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [doodl documentation](/docs)

updated: 2026-12-23
