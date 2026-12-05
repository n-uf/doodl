# @n-uf/doodl-react

React bindings for `@n-uf/doodl`.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-react is young and still changing. Its API and the saved-drawing JSON (the `DrawingState` of
> `@n-uf/doodl` and the per-page `SerializedPageAnnotations`) are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved drawings that need converting. Pin an exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl-react/CHANGELOG.md) before you upgrade. If you
> need a stable drawing canvas, use [Excalidraw](https://github.com/excalidraw/excalidraw).

## Install

```bash
pnpm add @n-uf/doodl-react @n-uf/doodl react react-dom
```

## Sizing

`<Doodl width={800} height={500} />` sizes the canvas buffer to 800×500 CSS pixels
times the device pixel ratio, at mount and whenever the props change. Leave them
out and the component fills its parent (give the parent a size): a
`ResizeObserver` keeps the buffer at the parent's size. Calling
`ref.current.doodl.setDimensions(w, h)` yourself wins and stops the auto-sizing.

The component positions everything with inline styles, so it needs no Tailwind
and no stylesheet. `ref.current.doodl` is the live instance from the parent's
first `useEffect` on.

## Annotate an image

`<ImageAnnotation>` draws marks (rectangles, ellipses, freehand, text) over an `<img>`. Give it the image and keep the shapes in your state:

```tsx
import { useState } from "react";
import type { DrawShape, DrawTool } from "@n-uf/doodl";
import { ImageAnnotation } from "@n-uf/doodl-react";

export function Photo({ tool }: { tool: DrawTool }) {
  const [shapes, setShapes] = useState<DrawShape[]>([]); // load a saved file here
  return (
    <ImageAnnotation
      src="/photo.jpg"
      alt="The kitchen, seen from the door"
      shapes={shapes}
      onShapesChange={setShapes} // save these, e.g. JSON.stringify(shapes)
      tool={tool} // "rect", "ellipse", "freehand", "text", "select", ...
    />
  );
}
```

**Coordinates are image pixels**, the image's natural size (`naturalWidth` × `naturalHeight`),
not screen pixels. The component fits the image to its container (`width` defaults to
`"100%"`, the height follows the aspect ratio) and redraws the marks when the container
is resized, when `zoom` changes (a multiplier on the fitted size, for hosts that zoom;
the image then overflows its box, so scroll it) and at any device pixel ratio, so a mark
stays on the same image pixel. A saved file is therefore independent of the display size:
shapes drawn on a phone load correctly on a 4K screen. Sizes in a shape's style (stroke
width, font size) are image pixels as well.

`alt` is required. Until the image has loaded only the image is shown; if it fails, the
`alt` text is shown, no layer is mounted and `onError` is called (`onLoad` gets the
natural size). `readOnly` makes it selection-only, `enabled={false}` shows the plain
image, and `controllerRef` gives the page controller (undo, redo, `setTool`, ...) as on
`PageAnnotationLayer`, which this is built on. Limits: the image is a plain `<img>` filling its
box (no `object-fit`; an EXIF-rotated photo is oriented by the browser and its natural
size is the oriented one), and a CSS `transform` on an ancestor is not tested: zoom with
`zoom`.

## Toolbar items

`toToolItems()` maps doodl's annotation tool definitions to generic toolbar items
(`ToolItemLike`, a structural twin of the `ToolItem` used by generic toolbar kits),
with a default stroke icon for each tool (`DRAW_TOOL_ICONS`). `isDrawTool()`
narrows a toolbar id back to a doodl `DrawTool`.

```tsx
import { ToolToolbar } from "@n-uf/harbuz";
import { isDrawTool, toToolItems } from "@n-uf/doodl-react/tool-items";

<ToolToolbar items={toToolItems()} activeId={tool} onChange={(id) => isDrawTool(id) && setTool(id)} />
```

`ToolToolbar` comes from `@n-uf/harbuz`; doodl does not depend on it (or on any
toolbar kit), the item shapes simply match. Any toolbar that renders
`{ id, label, icon, tooltip, shortcut, group }` items works.

Options: `toToolItems(defs?, { only, shortcuts, icons })`. `defs` defaults to
`ANNOTATION_TOOL_DEFINITIONS`, which is a subset of doodl's tools (select,
text highlight, text unhighlight, rectangle, freehand; ellipse, polygon,
highlight and text are left out, pass your own `defs` to show them);
`only` keeps a subset (definition order);
`shortcuts` and `icons` override per tool; `icons: false` drops icons. Icons are
render props `({ active, size }) => ReactNode` on a 24×24 viewBox drawn with
`currentColor`; the highlighter icon fills in while active.

Tooltips are `"<description> (<KEY>)"`, for example "Freehand drawing (F)", or
just the description when a `shortcuts` override removes the key. A definition
without a description gets no `tooltip`, so the toolbar's default "Label (K)"
applies.

`@n-uf/doodl-react/tool-items` is a client module (its build carries
`"use client"`, like the rest of doodl-react): call `toToolItems()` in client
components.

The adapter is also exported from the package root. `useAnnotationShortcuts` and
`getToolTooltip` are deprecated in favor of the generic toolbar's
`useToolShortcuts` and `formatToolTooltip` (from `@n-uf/angiospermae`).
`useAnnotationShortcuts` keeps its original, weaker ignore rules (Ctrl/Cmd/Alt
combos and input/textarea only).

## Shortcuts

Shortcut keys follow `TOOL_CONFIGS` in `@n-uf/doodl`: V select, R rectangle,
O ellipse, P polygon, F freehand, H highlight, T text, M text highlight,
U text unhighlight.
