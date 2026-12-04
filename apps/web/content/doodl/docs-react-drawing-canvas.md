# Page copy: docs/react-drawing-canvas

- url: `/docs/react-drawing-canvas`
- main keyword: react drawing canvas (variants in body: react canvas draw, react drawing canvas library, react drawing component)
- do not use: "canvas smooth lines" (n-uf.com article's), "canvas annotation" (Canvas LMS)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-04), FAQPage
- title: React drawing canvas: freehand, shapes, undo [44]
- description: A React drawing canvas in one component: freehand, rectangles, ellipses, polygons and text, undo and redo, JSON export. Compared with two others. [145]
- h1: React drawing canvas: freehand, shapes and undo

> Demo slot above the fold: a bare `<Doodl />` canvas with the snippet's buttons, or the studio with its style bar and undo and redo visible. Snippet directly under the demo.

## Intro

A React drawing canvas with doodl is the `<Doodl />` component from `@n-uf/doodl-react`: a canvas element with freehand, rectangle, ellipse, polygon and text tools, a style, undo and redo, and JSON export. It is a drawing component for marking things up, not a whiteboard, and it takes mouse input only in 26.11.1.

## Key takeaways

- `<Doodl width height />` gives you a canvas with nine tool ids, undo and redo, and a ref API (`setTool`, `setStyle`, `undo`, `redo`, `exportJSON`).
- The drawing is a list of shapes you can select, move, resize and delete, saved as JSON.
- 26.11.1 takes mouse input only, so there is no touch drawing.
- doodl 26.11.1 has no image export; drawings save as JSON.
- For a plain pen with touch input and PNG or SVG export, react-sketch-canvas fits better. The table below has dated facts.

## A drawing canvas in React

```bash
pnpm add @n-uf/doodl @n-uf/doodl-react react react-dom
```

```tsx
import { useEffect, useRef, useState } from "react";
import { Doodl, type DoodlRef } from "@n-uf/doodl-react";
import type { DrawShape } from "@n-uf/doodl";

export function Board() {
  const ref = useRef<DoodlRef>(null);
  const [shapes, setShapes] = useState<DrawShape[]>([]);

  // 26.11.1 leaves the canvas buffer at 300x150, so size it on the instance. The ref
  // holds the instance only after the first state change: nudge one, then retry.
  useEffect(() => {
    let frame = 0;
    const size = () => {
      const doodl = ref.current?.doodl;
      if (doodl) return doodl.setDimensions(800, 500);
      ref.current?.setStyle({});
      frame = requestAnimationFrame(size);
    };
    size();
    return () => cancelAnimationFrame(frame);
  }, []);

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

`width` and `height` set the size of the canvas box in pixels. In 26.11.1 they don't size the drawing buffer, so the effect calls `setDimensions` on the instance. Without React, the same thing is `createDoodl(canvasElement)` from `@n-uf/doodl`, followed by `setDimensions`.

## Tools and style

The tool ids are `select`, `rect`, `ellipse`, `polygon`, `freehand`, `highlight`, `text`, `text-highlight` and `text-unhighlight`. The studio on the home page labels them SELECT, RECT, ELLIPSE, POLY, DRAW, TEXT, MARK and ERASE, on the keys V, R, O, P, F, T, M and U. The core's `highlight` tool (H) is a freehand highlighter.

`setStyle` takes a partial style: `fill`, `fillOpacity`, `stroke`, `strokeWidth`, `strokeOpacity`, `strokeDash`, `blendMode` and a few more. The style applies to the next shape you draw. To restyle a shape that exists, call `updateShape(id, ...)` on `ref.current.doodl`, which is `null` until the first state change, so check it first.

## Undo, redo and selection

Undo history keeps 50 steps by default. `undo()`, `redo()`, `clear()` and `deleteSelected()` are on the ref, and `onHistoryChange` tells you when the buttons should enable. The select tool shows handles to resize a shape, and drags to move it.

## Save and load

`exportJSON()` returns the whole drawing as a JSON string, and the core's `deserializeState` plus `setState` loads it back with validation. [Save a canvas drawing as JSON](/docs/drawing-json-format) shows the document and a round trip. The format is not final.

## How doodl compares with other React drawing components

Facts below come from each project's own npm page or GitHub README, `checked: 2026-12-04`. Weekly downloads are npm's last-week figures for 26 November to 2 December 2026, and include CI and mirror installs.

| | doodl (`@n-uf/doodl-react`) | react-sketch-canvas | react-canvas-draw |
|---|---|---|---|
| Draws with | canvas element | SVG | canvas element |
| Tools | select, rect, ellipse, polygon, freehand, text | pen and eraser | brush |
| Input | mouse (touch drawing not supported in the core) | mouse, touch and graphic tablets (README) | not stated in the README read |
| Undo and redo | yes | yes | yes |
| Save and export | JSON (`exportJSON`); no image export | PNG or JPEG data URL, SVG, paths you can reload | save data string, data URL |
| Licence | PolyForm Perimeter 1.0.1 (source-available) | MIT | MIT |
| Weekly downloads (2 Dec 2026) | 34 | 62,093 | 44,916 |
| Latest npm release | 26.11.1, 13 Nov 2026 | 8.0.0, 27 May 2026 | 1.2.1, 8 Nov 2021 |
| Stability | README: API and JSON not final | not stated | repository archived on GitHub |
| checked | 2026-12-04 | 2026-12-04 | 2026-12-04 |

When not to choose doodl:

- You need touch or pen drawing. react-sketch-canvas says it accepts them; doodl 26.11.1 does not draw on touch.
- You need a PNG or SVG of the drawing. react-sketch-canvas exports both.
- You want a stable API. doodl's README says its API is not final and recommends Excalidraw for a stable canvas.
- You are building a product that competes with doodl. The PolyForm Perimeter licence forbids it.

When doodl fits: you want shapes and text you can select and resize as well as a pen, one JSON document for the result, and the same library to mark up PDFs later.

## FAQ

**Q: How do I add a drawing canvas to a React app?**
A (49 words): Install `@n-uf/doodl` and `@n-uf/doodl-react`, then render `<Doodl width={800} height={500} />` with a ref, and call `setDimensions(800, 500)` on its instance, because 26.11.1 doesn't size the canvas buffer itself. The ref also has `setTool`, `setStyle`, `undo`, `redo` and `exportJSON`. It needs React 19, and touch drawing is not supported yet.

**Q: Does the doodl canvas work on touch screens?**
A (53 words): Not for drawing in 26.11.1. `createDoodl` and `<Doodl />` don't draw on touch out of the box. If you need touch or pen input today, react-sketch-canvas says it accepts mouse, touch and graphic tablets, which makes it the safer choice for phones and tablets. Try it on a real device before you commit.

**Q: How many undo steps does it keep?**
A (48 words): Fifty by default. When the limit is reached, the oldest step drops off. `onHistoryChange` reports whether undo and redo are available, so you can enable and disable your buttons. Clearing the canvas and deleting the selected shapes are history steps too, so a mistaken clear can be undone.

**Q: Can I export the drawing as an image?**
A (47 words): No. doodl 26.11.1 has no image export; drawings save as JSON. That JSON is a list of shapes with coordinates and styles, which doodl loads back onto the canvas. If you need a PNG or SVG file of the drawing, react-sketch-canvas has `exportImage` and `exportSvg` built in.

## CTA

Install the two packages and pin the version. The API is not final.

```bash
pnpm add @n-uf/doodl@26.11.1 @n-uf/doodl-react@26.11.1 react react-dom
```

## Related

- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [doodl documentation](/docs)

updated: 2026-12-04
