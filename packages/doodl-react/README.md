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

## Touch and pen

`<Doodl>`, `PageAnnotationLayer` and `ImageAnnotation` draw with a finger or a pen as
with the mouse. With a drawing tool the canvas takes the finger (`touch-action: none`),
so the page does not scroll under a stroke. With Select, and in `readOnly`, the page
scrolls and zooms under a finger (`pan-x pan-y pinch-zoom`); a drag that starts on a
selected shape or a resize handle moves or resizes it instead. The Text tool opens its
editor on a tap. See the `@n-uf/doodl` README for the full table.

## Engine options

`<Doodl>` and `useDoodl` take every option of the core's `createDoodl` as a prop under
the same name, except the three the binding owns (`initialState` is `initialShapes`,
`textLayer` is `textLayerRef`, `initialTextStyle` is `textStyle`); a test fails if one is
accepted and not passed on. Most are read when the instance is created (at mount) and a
later change does nothing: `keyboard`, `touch`, `mergeHighlights`, `history` (`false`: no
undo history), `performanceConfig` (except `rendering.maxDevicePixelRatio`) and the other
creation options. A few follow a change on the live instance, which is not re-created:
`scale`, `readOnly`, `minStrokePx`, `enablePing`, `defaultActivationAnimation`,
`textStyle` and `selectionAdjustingTools`. `onBeforePress` is the core's press hook, taken
once by the core, so it gets a wrapper that calls the latest function you pass.

`selectionAdjustingTools` lists the drawing tools with which a press on the selected
mark or its handles moves or resizes it instead of drawing (default
`["rect", "ellipse", "polygon", "text"]`; `[]`: every tool always draws).
`PageAnnotationLayer`, `ImageAnnotation` and, in `@n-uf/doodl-react-pdf`,
`PdfAnnotationPage` and `PdfAnnotationViewer` take it under the same name. A change is
applied in place. A prop that is dropped keeps the list in use on `<Doodl>` and `useDoodl`,
and on a page or image until it is made anew (a page turn in single view, a page size change,
a new image); then the default applies.

```tsx
<Doodl selectionAdjustingTools={["rect"]} history={false} onBeforePress={(event, point) => {}} />
<ImageAnnotation src="/photo.jpg" alt="…" selectionAdjustingTools={[]} />
```

Every tool has a cursor of its own, in the colour a new mark gets (see "Cursors" in the
README of `@n-uf/doodl`). `cursors` replaces them, by tool, with any CSS `cursor` value, or
all of them with the browser's own (`false`). The same four components take it; it is read
at mount.

```tsx
<Doodl cursors={{ rect: "crosshair" }} />
<Doodl cursors={false} />
```

## Annotate an image

`<ImageAnnotation>` draws marks (rectangles, ellipses, freehand, text) over an `<img>`. Give it the image and keep the shapes in your state:

```tsx
import { useState } from "react";
import { ImageAnnotation, type DrawShape, type DrawTool } from "@n-uf/doodl-react";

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

**Coordinates are in a space of their own, not screen pixels.** By default
(`coordinateSpace="relative"`) the image is 1000 units wide and `1000 × height / width`
high, with the same scale on both axes (so circles stay circles and rotated shapes stay
true). The component fits the image to its container (`width` defaults to `"100%"`, the
height follows the aspect ratio) and redraws the marks when the container is resized, when
`zoom` changes and at any device pixel ratio, so a mark stays on the same image feature. A
saved file is therefore independent of the display size and of the file's resolution:
shapes drawn on a phone load correctly on a 4K screen, on a thumbnail, on a 2x `srcset`
rendition or after a CDN resize.

Strokes and text are in these units too, so they are ink on the picture and grow with the
image. A stroke never draws thinner than 1 CSS pixel (`minStrokePx`, default 1; 0 turns it
off), so a thin mark stays visible on a small display; this is display only, the stored widths
are not changed. `strokeScaling="screen"` gives the annotation-tool behaviour instead: new
shapes get `style.screenSpaceStroke`, so their stroke keeps its width in CSS pixels at any
size or zoom (`strokeWidth` is then in CSS pixels, and the flag is stored on each shape).
Switching back to `"image"` stores new shapes without it again. `shapeStyle` is merged over the
default style, and a later change of `shapeStyle` (or a style you set with
`controllerRef.current.setStyle`) only touches the fields it names. Changing `minStrokePx`
redraws the marks in place; the undo history and the selection are kept.
Hit tolerance and selection handles are constant on screen, so a thin mark is as easy to
select on a thumbnail as at full size.

```tsx
<ImageAnnotation src="/photo.jpg" alt="…" coordinateSpace="relative" /* the default */ />
<ImageAnnotation src="/photo.jpg" alt="…" coordinateSpace="pixels" />  // natural size of the loaded file
<ImageAnnotation src="/thumb.jpg" alt="…" coordinateSpace={{ width: 4000, height: 3000 }} /> // the original's pixels
```

- `"relative"`: 1000 × (1000 × height / width) units. Values are floats rounded to 2
  decimals when they leave the component (only for shapes that changed; the shapes you
  passed in and did not touch come back as the same objects, so zooming and resizing
  never rewrite your data).
- `"pixels"`: the natural size of the loaded file. It changes with the rendition the browser
  picks from a `srcset` and with resizes, so use it where the file is fixed.
- `{ width, height }`: an explicit reference size, for example the original's pixels while a
  thumbnail is shown. If the loaded image's aspect ratio is more than 1 % off the reference's
  (a replaced or cropped image), `onLayout` reports `aspectMismatch: true` and a development
  warning names both ratios. Nothing is stretched (one scale by width), and your stored data is
  never changed, so putting the right image back restores everything.
- The origin is the image's top-left corner; coordinates are continuous (like Canvas 2D), not
  pixel indices. A space is not a saved-file format: keep the space you chose with your data.

Sizing:
- `width` is the component's CSS width (a number of px or a CSS length, default `"100%"`).
  Where the parent shrinks to its content (inline-block, float, a table cell) the image's
  natural width is the fit.
- `maxHeight` (a number of px or a CSS length such as `"80vh"`, not a percentage) keeps a
  tall screenshot within a height as well as the width, at its aspect ratio.
- `zoom` multiplies the fitted size, for hosts that zoom. The image then overflows the
  component's box (which grows in height only), so scroll it in a container of your own.
  The shapes stay as they are.
- `onLayout({ scale, width, height, space, natural, aspectMismatch })` reports the rendered
  size (CSS pixels), the scale (CSS pixels per space unit), the space's size, the loaded
  image's natural size and the aspect check, whenever they change.
- A box that is hidden (`display: none`, an inactive tab) keeps the layer and its state:
  the last size is kept until it is shown again.

Over the image:
- `children` render inside the image's box, above the marks, for pins, tooltips and
  hotspots. Place them with `onLayout`'s `scale` (`left: x * scale`). Their container takes
  no pointer events, so drawing goes through; a child that should take clicks sets
  `pointer-events: auto` itself.
- `style` and `className` are for the outer wrapper; `shapeStyle` is the style of new shapes.

`alt` is required. Until the image has loaded only the image is shown; if it fails, the
`alt` text is shown (nothing for `alt=""`), no layer is mounted and `onError` is called
(`onLoad` gets the natural size; an SVG with no `width` and `height` has none, so its
`viewBox` is used when it can be read, else 300 × 150). `srcSet`, `sizes`, `crossOrigin`,
`referrerPolicy`, `loading` and `decoding` go to the `<img>` (an image drawn onto a canvas to
export a flattened PNG needs `crossOrigin`). The natural size is measured from the loaded
image, so resolution switching with `srcSet` works with the default space at no other cost. `readOnly` makes it selection-only, `enabled={false}`
shows the plain image, and `controllerRef` gives the page controller (undo, redo,
`setTool`, ...) as on `PageAnnotationLayer`, which this is built on.

Accessibility: the marks are canvas drawing, which assistive technology cannot read. Set
`annotationsLabel` to name the area (it becomes a `role="group"` with that `aria-label`) and
describe the marks yourself where they matter.

Limits:
- Marks belong to one picture. Use resolution switching (`srcSet` with `w` or `x`
  descriptors) freely. `<picture>` art direction (different crops) is not supported: a crop
  moves the features and no unit survives that. It is detected only when it changes the aspect
  ratio (see `aspectMismatch`); a crop with the same aspect cannot be detected. Annotate one
  source and show that source here.
- EXIF: the space is the image as displayed, with its orientation applied (the browser does
  that), so a portrait phone photo is taller than wide. If your pipeline reads raw pixels (PIL
  without `exif_transpose`, some training tools), auto-orient the files first.
- Animated images (GIF, APNG, animated WebP) show their animation and the marks belong to the
  whole image, not to a frame. Multi-page TIFF does not display in most browsers.
- A replaced image of the same aspect but other content cannot be detected; the marks are
  placed as stored.
- The image is a plain `<img>` filling its box (no `object-fit`), and a CSS `transform` on an
  ancestor is not tested: zoom with `zoom`.
- Very large canvases: browsers limit a canvas (about 16 M pixels, 16 384 px a side on Safari).
  When the stage's canvas would be over that at the device pixel ratio, its buffer uses a lower
  ratio, `min(device ratio, 16384 / width, 16384 / height, sqrt(16e6 / (width × height)))`,
  below 1 if need be, so a tall screenshot (1000 × 20000, say) still draws everywhere. Marks
  are softer, never wrong; pointer input and hit tests are in CSS pixels and do not change. A
  development warning names the ratio used.
- `controllerRef.current.getShapes()` returns the same rounded shapes `onShapesChange` emits.
  The controller's own events (`on("shapesChange")`) carry the stored values, which are not
  rounded.
- A change of size (a container resize, `zoom`) resizes the canvas in place and redraws it, as
  a PDF zoom does: the undo history, the selection, the shapes and the controller are all
  kept, and an undo after a resize restores the earlier state at the new size.

### Saving and loading image marks

`toImageDocument(shapes, layout)` writes a `doodl.state` JSON document that also records the
space the numbers are in, so the file says what it is relative to. `readImageDocument(json,
target?)` reads it back. Both are plain functions, with no component or engine involved.

```tsx
import { ImageAnnotation, readImageDocument, toImageDocument, type ImageAnnotationLayout } from "@n-uf/doodl-react";

const [layout, setLayout] = useState<ImageAnnotationLayout | null>(null);

// save: the shapes from onShapesChange and the layout from onLayout
const file = toImageDocument(shapes, layout!);

// load: into whatever space the component is in now
const { shapes: loaded, aspectMismatch } = readImageDocument(file, layout!.space);
```

The document is the usual envelope with one optional field:

```json
{ "format": "doodl.state", "version": 1, "shapeVersion": 1,
  "space": { "kind": "image", "width": 1000, "height": 666.67,
             "natural": { "width": 1200, "height": 800 } },
  "shapes": [ ]
}
```

- `natural` is the image's oriented size when it was saved (optional). The heights are
  not used to place anything: a space has one scale, by width.
- The reader is lenient. A file with no `space`, or one of a kind this release does not know
  (a development warning names it), comes back with `space: null` and its shapes untouched, to
  be used in the current component space. Invalid shapes are left out; a file from a newer
  doodl throws.
- Given a `target` (the component's `onLayout` `space`) and a saved space, the shapes are
  rescaled to it by one factor on both axes (`rescaleShapes` is the same function, exported):
  coordinates, stroke widths, dashes, corner radius, text size, but not the stroke of a
  `screenSpaceStroke` shape. So a file saved in pixels loads in the relative space, and back
  (within 0.01).
- An aspect ratio more than 1 % off the target's is returned as `aspectMismatch: true`.
  Nothing is stretched and the file is not changed.
- `getState` and `exportJSON` of the engine build a fresh envelope and do not know the space;
  use these helpers with `onShapesChange`'s shapes instead.

### Exporting to COCO, Pascal VOC, YOLO and W3C / IIIF

`toBoxes(shapes, layout, { format })` turns marks into boxes for other tools. It is a pure
function in `@n-uf/doodl-react` and costs nothing in the core. `layout` is `onLayout`'s layout as
it is (it has `space` and `natural`), or `{ space, natural? }`, or the `space` that
`readImageDocument` returns.

```ts
import { toBoxes } from "@n-uf/doodl-react";

// layout comes from onLayout (or: readImageDocument(file).space)
const { boxes, skipped } = toBoxes(shapes, layout, { format: "coco" });
```

The space is continuous and its origin is the image's top-left corner (not a pixel centre):
a box `x, y, w, h` covers `[x, x + w) × [y, y + h)`. Pixel formats scale by
`natural.width / space.width`, the same factor on both axes. Vertical values in YOLO, percent
and W3C percent are divided by the image's exact height in space units,
`space.width × natural.height / natural.width`; without `natural` they use `space.height`, which
is rounded to 2 decimals in the relative space, so pass `natural` for exact values.

| `format` | Box | Notes |
|---|---|---|
| `"coco"` | `bbox [x, y, w, h]`, `segmentation`, `area`, `iscrowd: 0` | natural pixels, 0-indexed, no `+ 1`, 2 decimals; `segmentation: false` leaves the polygon out; `area` is the clipped polygon's (the box's for an open path) |
| `"voc"` | `xmin, ymin, xmax, ymax` | 1-based inclusive integers: `xmin = round(x) + 1`, `xmax = round(x + w)`, within the image; `vocOneBased: false` drops the `+ 1` |
| `"yolo"` | `cx, cy, width, height` | centre format over the image's width and height, 6 decimals; needs no natural size |
| `"percent"` | `x, y, width, height` | percent of the image, 2 decimals (IIIF `pct:`, Label Studio); needs no natural size |
| `"w3c"` | `fragment`, `selector` | Media Fragments `xywh=pixel:x,y,w,h` (or `unit: "percent"`: `xywh=percent:`), whole numbers widened to cover the box and kept inside the image; `selector` is the Web Annotation `FragmentSelector`. A IIIF canvas takes the fragment as `#xywh=...` |

A `CocoBox` is the geometry of one mark, not a drop-in COCO annotation: your code maps its `id` and
`type` to the `image_id` and `category_id` of your own dataset.

Shapes and their boxes:
- A rect is its box, and its four corners (rotated, if it is rotated).
- An ellipse is its exact bounds and a polygon of `ellipseSegments` points (32 by default).
- A polygon and a closed freehand path are their points.
- A rotated shape's box is the bounds of its rotated outline.
- An open freehand path has a box in every format (its points' bounds widened by half its stroke
  width, in space units; a `screenSpaceStroke` stroke is not widened) but no COCO segmentation,
  since a stroke is not an area. That is recorded in `skipped` (`segmentation: an open path...`)
  while the box is still given.
- **Everything is clipped to the image**: a closed outline is clipped first and its box is the
  bounds of what is left of it (so a triangle across the corner has the box of the part inside,
  and the box always matches the COCO polygon), and the COCO area is the clipped one. A mark
  with nothing of it inside the image (wholly outside, only touching its edge, or with no width
  or height left, even when its bounds overlap the image) gets no box (W3C forbids an empty
  region).
- **Nothing is dropped silently**: such marks, text (its width is only an estimate without a
  canvas), a text highlight and a region (not marks on an image) and anything with bad numbers
  come back in `skipped` with their `id`, `type` and a `reason`.

EXIF: the space and `natural` are the image as displayed, with its orientation applied (the
browser does that), as YOLO and CVAT read it, so a portrait phone photo is taller than wide.
We do not copy Label Studio's open bug, which reads the raw file's size for its COCO export
and swaps width and height on such photos. If your training pipeline reads raw pixels (PIL
without `exif_transpose`, say), auto-orient the files first.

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
