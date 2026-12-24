# Page copy: docs/react-image-annotation

- url: `/docs/react-image-annotation`
- main keyword: react image annotation (variants in body: annotate an image in React, image annotation component)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-24), FAQPage
- title: React image annotation: marks, JSON, COCO and YOLO boxes [56]
- description: React image annotation with doodl: draw boxes, arrows and text over an image, save them at any size, and export to COCO, Pascal VOC, YOLO and W3C. [146]
- h1: React image annotation: draw marks, save them, export boxes

> Demo slot above the fold: `<ImageAnnotation />` over a photo with rect, ellipse, arrow and freehand, a size slider that shows the marks staying on their features, and the COCO export next to it. Snippet directly under the demo.

## Intro

For React image annotation, doodl has one component, `<ImageAnnotation />` from `@n-uf/doodl-react`: it shows an image and lets you draw rectangles, ellipses, arrows, freehand lines and text over it. The marks are saved in a space of their own, not in screen pixels, so a box drawn on a phone sits on the same thing on a large screen. `toBoxes` turns the marks into boxes for COCO, Pascal VOC, YOLO and W3C.

## Key takeaways

- `<ImageAnnotation src alt shapes onShapesChange tool />` is all you need. You keep the shapes in your state.
- By default the image is 1000 units wide, whatever its file size and however large it is shown.
- `toImageDocument` saves the marks together with the space they are in, and `readImageDocument` reads them back into any space.
- `toBoxes` exports to five formats and tells you what it left out, and why.
- It draws. It has no classes, no label list and no automatic detection: those are yours to build around it.

## Annotate an image in React

```bash
pnpm add @n-uf/doodl@27.1.0 @n-uf/doodl-react@27.1.0 react react-dom
```

```tsx
import { useState } from "react";
import { ImageAnnotation, type AnnotationShape } from "@n-uf/doodl-react";

export function Photo() {
  const [shapes, setShapes] = useState<readonly AnnotationShape[]>([]);

  return (
    <ImageAnnotation
      src="/kitchen.jpg"
      alt="The kitchen, seen from the door"
      shapes={shapes}
      onShapesChange={setShapes}
      tool="rect"
    />
  );
}
```

`alt` is required, because the marks are drawing and a screen reader can't read them. `annotationsLabel` gives the annotated area a name.

The image fits the width of its container and keeps its proportions. `width` sets another width, `maxHeight` keeps a tall screenshot within a height, and `zoom` multiplies the fitted size, for which you put a scrolling container around it. The marks follow each of these without a change to the data.

`tool` takes the ids of the other components: `select`, `rect`, `ellipse`, `polygon`, `line`, `arrow`, `freehand`, `highlighter`, `text` and `eraser`. [React drawing canvas](/docs/react-drawing-canvas) has the table. `shapeStyle` is the style of new marks, `readOnly` leaves only selecting, and `docRef` gives you the document for `undo()`, `redo()` and everything else.

A finger or a pen draws like the mouse. With a drawing tool the page doesn't scroll under the finger. With `select` it does, unless the drag starts on the selected mark or one of its handles.

## Coordinate spaces

`coordinateSpace` says what the numbers in a shape mean:

| `coordinateSpace` | The image is | Use it when |
|---|---|---|
| `"relative"` (default) | 1000 units wide and `1000 × height / width` high | the same picture is shown in several sizes or resolutions |
| `"pixels"` | as large as the loaded file | the file is fixed; with a `srcset` the numbers change with the file the browser picks |
| `{ width: 4000, height: 3000 }` | as large as you say | you show a thumbnail and want the pixels of the original |

The origin is the top left corner of the image. Both axes have one scale, so a circle stays a circle. The numbers of a shape that changed are rounded to 2 decimals when they reach `onShapesChange`. A shape you didn't touch comes back as the same object, so resizing never rewrites your data.

Strokes and text are in these units too: they grow with the image, like ink on the picture. A stroke is never drawn thinner than 1 CSS pixel (`minStrokePx`). For strokes that keep their width on screen, set `strokeScaling="screen"`.

If you give a reference size and the loaded image has other proportions, by more than 1 %, `onLayout` reports `aspectMismatch: true`. Nothing is stretched, and your data stays as it is.

## Save and load the marks

A list of numbers says little without the space it is in. `toImageDocument` writes both. It needs the layout, which `onLayout` reports:

```tsx
import { useRef, useState } from "react";
import type { DoodlDocument } from "@n-uf/doodl";
import {
  ImageAnnotation,
  readImageDocument,
  toImageDocument,
  type AnnotationShape,
  type ImageAnnotationLayout,
} from "@n-uf/doodl-react";

export function SavedPhoto() {
  const doc = useRef<DoodlDocument<AnnotationShape>>(null);
  const [shapes, setShapes] = useState<readonly AnnotationShape[]>([]);
  const [layout, setLayout] = useState<ImageAnnotationLayout | null>(null);

  const save = () => {
    if (layout) localStorage.setItem("kitchen", toImageDocument(shapes, layout));
  };

  const load = () => {
    const json = localStorage.getItem("kitchen");
    if (!json || !layout) return;
    try {
      const saved = readImageDocument(json, layout.space);
      if (saved.aspectMismatch) console.warn("Saved for another picture, or a crop of this one");
      setShapes(saved.shapes);
      doc.current?.clearHistory(); // undo must not bring back the marks from before
    } catch (error) {
      console.warn("Not a file this version reads", error);
    }
  };

  return (
    <>
      <button onClick={save} disabled={!layout}>Save</button>
      <button onClick={load} disabled={!layout}>Load</button>
      <ImageAnnotation
        src="/kitchen.jpg"
        alt="The kitchen, seen from the door"
        shapes={shapes}
        onShapesChange={setShapes}
        onLayout={setLayout}
        docRef={doc}
        tool="rect"
      />
    </>
  );
}
```

Shapes you pass in are not reported back by `onShapesChange`, so a load doesn't start a save, and it is no step of undo.

The file is a `doodl.state` document, version 2, with the space in its metadata. This one has a single box on an image of 1200 × 800 pixels:

```json
{
  "format": "doodl.state",
  "version": 2,
  "pages": [
    {
      "id": "main",
      "size": { "width": 1000, "height": 666.67 },
      "shapes": [
        { "id": "kettle", "type": "rect", "x": 100, "y": 75, "width": 250, "height": 150, "style": { "stroke": "#e11d48", "strokeWidth": 2 } }
      ]
    }
  ],
  "metadata": {
    "space": { "kind": "image", "width": 1000, "height": 666.67, "natural": { "width": 1200, "height": 800 } }
  }
}
```

`readImageDocument(json, target)` rescales the shapes to the space the component is in now, so a file saved in pixels loads in the relative space and back. It reads files of 26.x, leaves out shapes that are not valid, and throws for a file from a newer doodl. [Save a canvas drawing as JSON](/docs/drawing-json-format) lists the fields of each shape.

## Export boxes: COCO, Pascal VOC, YOLO and W3C

`toBoxes(shapes, layout, { format })` is a plain function: no component, no canvas. For the box in the file above it gives:

| `format` | Result | Convention |
|---|---|---|
| `"coco"` | `bbox: [120, 90, 300, 180]`, plus `segmentation`, `area` and `iscrowd` | pixels of the file, from 0 |
| `"voc"` | `xmin: 121, ymin: 91, xmax: 420, ymax: 270` | whole pixels, from 1, both ends included; `vocOneBased: false` drops the + 1 |
| `"yolo"` | `cx: 0.225, cy: 0.225, width: 0.25, height: 0.225` | center and size as a part of the image, 6 decimals |
| `"percent"` | `x: 10, y: 11.25, width: 25, height: 22.5` | percent of the image, as in IIIF `pct:` and Label Studio |
| `"w3c"` | `fragment: "xywh=pixel:120,90,300,180"` and a `FragmentSelector` | Media Fragments, whole numbers; `unit: "percent"` for percent |

Every box has the `id` and `type` of its shape. Your dataset's own ids are for your code to add. For COCO:

```ts
import { toBoxes, type AnnotationShape, type ImageAnnotationLayout } from "@n-uf/doodl-react";

export function toCocoAnnotations(
  shapes: readonly AnnotationShape[],
  layout: ImageAnnotationLayout,
  imageId: number,
  categoryOf: (shapeId: string) => number,
) {
  const { boxes, skipped } = toBoxes(shapes, layout, { format: "coco" });
  for (const { id, type, reason } of skipped) console.warn(`${type} ${id}: ${reason}`);

  return boxes.map(({ id, bbox, segmentation, area, iscrowd }, index) => ({
    id: index + 1,
    image_id: imageId,
    category_id: categoryOf(id),
    bbox,
    segmentation,
    area,
    iscrowd,
  }));
}
```

What becomes of each shape:

- A rectangle, an ellipse, a polygon and a closed freehand path give a box and, for COCO, a polygon. An ellipse has 32 points unless `ellipseSegments` says otherwise.
- A turned shape gets the box around its turned outline.
- A line, an arrow and an open freehand path give a box, but no COCO segmentation, since a stroke is not an area.
- Everything is clipped to the image. A mark with nothing of it inside gets no box.
- Text gets no box, because its width is only an estimate without a canvas.

Nothing is dropped silently: what got no box or no segmentation is in `skipped`, with its id, type and reason. `"coco"`, `"voc"` and the pixel form of `"w3c"` need the natural size of the image, which `onLayout` reports; without it `toBoxes` throws.

## Pins and labels over the image

`children` render over the image, above the marks. Place them with the `scale` that `onLayout` reports, which is CSS pixels per unit:

```tsx
import { useState } from "react";
import { ImageAnnotation, type AnnotationShape } from "@n-uf/doodl-react";

export function LabeledPhoto({ shapes }: { shapes: readonly AnnotationShape[] }) {
  const [scale, setScale] = useState(1);

  return (
    <ImageAnnotation
      src="/kitchen.jpg"
      alt="The kitchen, seen from the door"
      shapes={shapes}
      readOnly
      onLayout={(layout) => setScale(layout.scale)}
    >
      {shapes.map((shape) =>
        shape.type === "rect" ? (
          <span key={shape.id} style={{ position: "absolute", left: shape.x * scale, top: shape.y * scale }}>
            {String(shape.meta?.label ?? "")}
          </span>
        ) : null,
      )}
    </ImageAnnotation>
  );
}
```

The layer above the marks lets clicks through, so drawing still works. A child that should take clicks sets `pointer-events: auto`. `meta` is a field for your own data on every shape, and it is saved with it.

## Limits

- **One picture, one set of marks.** `srcSet` with several resolutions of the same picture is fine. `<picture>` with different crops is not supported: a crop moves things, and a crop with the same proportions can't even be detected.
- **Rotation of phone photos.** The space is the image as the browser shows it, with its EXIF orientation applied. If your training pipeline reads raw pixels, orient the files first.
- **Animated images** play, and the marks belong to the whole image, not to a frame.
- **Very large images** are drawn at a lower pixel ratio when the canvas would be over the browser's limit (about 16 million pixels, or 16,384 on a side in Safari). Marks look softer; their positions don't change.
- **CSS transforms** on a parent are not tested. Zoom with `zoom`.
- **No picture with the marks in it.** doodl exports the marks, not the photo under them.
- The API and the JSON are not final. Pin an exact version.

## FAQ

**Q: How do I annotate an image in React?**
A (49 words): Install `@n-uf/doodl` and `@n-uf/doodl-react`, and render `<ImageAnnotation />` with `src`, `alt`, `shapes`, `onShapesChange` and `tool`. Keep the shapes in your component's state. Drag on the image to draw. It needs React 19, and works with a mouse, a finger or a pen. No stylesheet and no Tailwind are needed.

**Q: Do the marks stay in place when the image is resized?**
A (53 words): Yes. Marks are stored in units of the image, by default 1000 across its width, and not in screen pixels. The component draws them again when its container or the zoom changes, so each stays on the same spot. The stored numbers don't change, and another resolution of the same picture works too.

**Q: Can I export image annotations to COCO or YOLO?**
A (51 words): Yes. `toBoxes(shapes, layout, { format: "coco" })` gives boxes, polygons and areas in pixels, and `"yolo"` gives center, width and height as parts of the image. Pascal VOC, percent and W3C fragments work the same way. Class and image ids are not in it: you add those from your own dataset.

**Q: Can I use it as a labeling tool for training data?**
A (55 words): As the drawing part of one. doodl draws and exports the boxes, polygons and ellipses. A list of classes, a queue of images, review and storage are yours to build. Keep the class of each mark in the shape's `meta` field, which is saved with it, and add it to the exported boxes by id.

## CTA

Install the two packages, pin the version and draw a box on an image of your own.

```bash
pnpm add @n-uf/doodl@27.1.0 @n-uf/doodl-react@27.1.0 react react-dom
```

## Related

- [React drawing canvas](/docs/react-drawing-canvas)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [doodl documentation](/docs)

updated: 2026-12-24
