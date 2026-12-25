# Page copy: docs/upgrade-from-26

- url: `/docs/upgrade-from-26`
- main keyword: doodl upgrade
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-25), FAQPage
- title: doodl upgrade: from 26.x to 27.1.0, name by name [48]
- description: The doodl upgrade from 26.x to 27.1.0: old and new names for each package, what compiles but behaves differently, saved files, before and after. [144]
- h1: doodl upgrade: from 26.x to 27.1.0

## Intro

This doodl upgrade is a rewrite of the calls, not of your data. 27.1.0 is version 2: a new engine with a new API, so code written for 26.x has to be changed. Drawings and PDF annotations saved with 26.x open in 27.1.0. This page is for you if your 26.x code works today: the names first, then the changes a compiler doesn't show, then before and after for a canvas, saving, a PDF and highlights.

## Key takeaways

- The `Doodl` class is now two things: a `DoodlDocument`, `doc`, that holds the drawing, and a view that shows it on a canvas. In React, `ref.current.setTool(t)` is `ref.current.doc.setTool(t)`.
- `updateShape`, `addShape`, `removeShape` and `setShapes` are one call, `doc.transact`.
- Check these by hand, because they can compile: `rotation` is in radians, `setStyle` replaces the style, a rectangle no longer stores the words under it, and a finger scrolls over text.
- 27.1.0 reads files of 26.x. 26.x doesn't read files of 27.1.0, so there is no way back for a drawing you saved again.

## Before you start

1. Keep a copy of the saved JSON.
2. Set all doodl packages to the same version. They depend on each other by exact number.
3. Run the type check, and work through its errors with the tables below.
4. Go through the list "What compiles but behaves differently" below.

```bash
pnpm add @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1
```

Add `@n-uf/doodl-react-pdf@27.1.1` and `@n-uf/doodl-go@27.1.1` if you use them, with `react-pdf@11.1.0` and `pdfjs-dist@6.5.438`. If you are on `react-pdf` 10, you can stay for now: from 27.1.1, `@n-uf/doodl-react-pdf` puts text marks on the words with 10.5.0 and `pdfjs-dist` 5.4.296 too. That `pdfjs-dist` can still draw one line of its text layer too wide at some zooms, with or without doodl, and 6.5.438 did not in our test.

Not now? Pin 26.12.1, the last release of the old API, in every install command: a plain `pnpm add @n-uf/doodl` gets you the new one.

## Old and new names: @n-uf/doodl

The package now has ten entries. "From" says where the new name is.

| 26.x | 27.1.0 | From |
|---|---|---|
| `createDoodl(canvas)` | `createDoodl(canvas, { shapes, tools })`, which gives `{ doc, view, destroy }` | `@n-uf/doodl` |
| `createCoreDoodl` with parts | `createDocument` and `mountView` | `@n-uf/doodl` |
| built-in shapes, always there | `standardShapes` and `standardTools`, or the ones you name | `/shapes` |
| undo, always there | `history: createHistory()` | `/history` |
| `keyboardInput()` | `bindKeyboard(doc, window)` | `/keyboard` |
| `touchInput()` | on by default; `touch: false` turns it off | view option |
| `textLayer` option, `textHighlighter()` | `bindTextLayer(view, element)`, with `textMarkupTool()` and `textEraseTool()` among the tools | `/text-layer` |
| `initialTool`, `initialStyle`, `initialTextStyle` | `tool`, `style`, `textStyle` | options |
| `initialState` | `initialShapes`, read with `parseState` first | `/state` |
| `setDimensions(w, h)` | `view.resize({ width: w, height: h })` | view |
| `setScale(scale)` | `view.setTransform({ scale })` | view |
| `setSelectionAdjustingTools`, `setBoundsPolicy`, `setBackgroundColor`, `setMinStrokePx`, `setMaxDevicePixelRatio` | `view.setOptions({ selectionAdjustingTools, boundsPolicy, backgroundColor, minStrokePx, maxDpr })` | view |
| `setTextLayer(element)`, `clearTextLayer()` | `bindTextLayer(view, element)`, and `destroy()` of what it returns | `/text-layer` |
| `getShapes()` | `doc.getPageSnapshot("main")`, a readonly array | document |
| `getTool()`, `getStyle()`, `getTextStyle()`, `isReadOnly()` | `tool`, `style`, `textStyle`, `readOnly` of `doc.getSnapshot()` | document |
| `addShape`, `updateShape`, `updateShapes`, `removeShape`, `setShapes`, `clearAll` | `doc.transact(label, (tx) => …)` with `tx.add`, `tx.update`, `tx.remove` | document |
| `getSelectedIds()` | `doc.getSelection().ids` | document |
| `deselectAll()`, `deleteSelected()` | `doc.clearSelection()`, `doc.deleteSelection()` | document |
| events `shapesChange`, `stateChange` | `change`, once for each transaction | `doc.on` |
| `off(event, listener)` | call what `doc.on(event, listener)` returned | document |
| `ping(id)`, `enablePing` | `doc.locate(id, { ping: true })`, with `plugins: [effectsPlugin()]` | `/effects` |
| `defaultActivationAnimation`, `registerActivationAnimation` | `effectsPlugin({ defaultType, animations })` | `/effects` |
| `exportJSON()` | `JSON.stringify(serializeState(doc))` | `/state` |
| `serializeState(createFromShapes(shapes))`, a string | `serializeState(doc)`, an object | `/state` |
| `deserializeState`, `importJSON`, `setState`, `importJSONInto` | `parseState(json, schema)`, then a transaction with the origin `"sync"` | `/state` |
| `isValidState` | `parseState` in a `try` | `/state` |
| `repairState`, `validateShapes` | the same names, and both take the schema | `/state` |
| `StateError` | `Error` | |
| `DRAWING_STATE_VERSION` (1) | `STATE_VERSION` (2) | `/state` |
| types `DrawShape`, `DrawTool` | `InferShape<typeof schema>` (any shape: `BaseShape`), `ToolId`; in React `AnnotationShape`, `AnnotationToolId` | `@n-uf/doodl`, `@n-uf/doodl-react` |
| type `DrawingState` | `SerializedDocument` | `/state` |
| types `RectShape`, `EllipseShape`, `PolygonShape`, `FreehandShape`, `TextShape` | the same names | `/shapes` |
| `createRectShape(x, y, width, height)` and its siblings | `createRect({ x, y, width, height })`, `createEllipse`, `createFreehand`, `createPolygon`, `createText` | `/shapes` |
| `registerShape` | `defineShape`, and the shape in your own `shapes` list | `@n-uf/doodl` |
| shape `text-highlight`, type `TextHighlightShape` | `text-markup` with `kind: "highlight"`, type `TextMarkupShape` | `/shapes` |
| `createTextHighlightShape(rects, text)` | `createTextMarkup({ kind: "highlight", rects, text })` | `/shapes` |
| shape `region` | gone; make a shape of your own with `defineShape` | |
| `findTextInTextLayer(query, element)`, `findTextInTextLayerDetailed`, `hasTextInTextLayer` | `findTextInLayer(index, query)`, `findTextInLayerDetailed`, `hasTextInLayer`, with `index = createTextLayerIndex(element)`: the query now comes second | `/text-layer` |
| `extractTextFromBounds` | `extractTextInBounds(index, box)`, `extractTextInShape(index, shape, schema)` | `/text-layer` |
| `hitTestShape`, `findTopmostShapeAtPoint`, `getShapeBounds`, `applyTransform` | `schema.hitTest`, `schema.findTopmost`, `schema.bounds`, `schema.transform` | schema |
| `renderShapes` | `paintShapes(ctx, schema, shapes)` | `@n-uf/doodl` |
| `setMarkerSettings` | `organicMarker(settings)` in `renderConfig` | `/shapes` |
| `mergeHighlightRects`, `simplifyPath`, `isEditableKeyboardTarget` | the same names | `/text-layer`, `/shapes`, `/keyboard` |

`undo`, `redo`, `canUndo`, `canRedo`, `clearHistory`, `setTool`, `setTextStyle`, `setReadOnly`, `select` and `selectAll` keep their names, on `doc`. `setStyle` does too, but it works differently (see below). So do the events `selectionChange`, `toolChange`, `styleChange`, `textStyleChange` and `historyChange`. The controllers and drivers (`SelectController`, `MouseDriver`, `SelectionDriver` and the rest) are no longer exported: a tool of your own is a `defineTool`.

### Tool ids

| 26.x | 27.1.0 |
|---|---|
| `highlight` | `highlighter` |
| `text-unhighlight` | `text-erase` |
| new | `line`, `arrow`, `eraser`, `text-underline`, `text-strikeout`, `text-squiggly` |

`select`, `rect`, `ellipse`, `polygon`, `freehand`, `text` and `text-highlight` stay. `text-highlight` is still the id of the tool; only the type of the shape it makes has changed.

## Old and new names: @n-uf/doodl-react

| 26.x | 27.1.0 |
|---|---|
| `<Doodl>`, `DoodlRef` | `<DoodlCanvas>`, `DoodlCanvasRef` (and `DoodlCanvasProps`) |
| `ref.current.setTool(t)`, `.undo()`, `.redo()` | `ref.current.doc.setTool(t)`, `.doc.undo()`, `.doc.redo()` |
| `ref.current.clear()`, `.deleteSelected()` | a transaction that removes the shapes, `ref.current.doc.deleteSelection()` |
| `ref.current.tool`, `.style`, `.canUndo` | `ref.current.doc.getSnapshot()`, or `useDocument(doc)` to render with them |
| `ref.current.doodl` | gone; use `ref.current.doc` and `ref.current.view` |
| `ref.current.shapes`, `ref.current.setShapes()` | `ref.current.doc.getPageSnapshot("main")`, `ref.current.importJSON()` or a transaction |
| `DrawShape`, `DrawTool` | `AnnotationShape`, `AnnotationToolId` |
| types `ShapeStyle`, `TextStyle`, `Point`, `Bounds` | the same names, from `@n-uf/doodl` |
| `controllerRef` of `PageAnnotationLayer` and `ImageAnnotation`, type `PageAnnotationController` | `docRef` and `viewRef`, types `DoodlDocument` and `PageView` of `@n-uf/doodl` |
| `controller.getShapes()` | `doc.getPageSnapshot(pageId)` |
| `controller.ping(id)`, `enablePing` | `doc.locate(id, { ping: true })` |
| `defaultActivationAnimation` | `effects: { defaultType }` of `createAnnotationDocument` |
| `useDoodl`, `usePageAnnotation` | `createAnnotationDocument` with `useDocument` and `usePageView` |
| `useDocumentAnnotations`, `DocumentAnnotationManager` | one document for all pages, given by `doc` or `<DoodlDocumentProvider>` |
| `GlobalHistoryManager`, `PerPageHistoryManager` | `history: { mode: "document" }` or `{ mode: "per-page" }` |
| type `HistoryState` | `DocumentSnapshot["history"]` of `@n-uf/doodl` |
| `transformShapeCoords` | `schema.transform` of the core |
| `registerBuiltinShapes`, `performanceConfig`, `GENERIC_FONT_FAMILIES` | gone |

`onShapesChange` now gives a readonly array, so a `useState<DrawShape[]>` becomes `useState<readonly AnnotationShape[]>`. `ImageAnnotation`, `toImageDocument`, `readImageDocument` and `toBoxes` keep their names. `doc.locate` also selects the shape, which `ping` didn't: add `select: false` if you only want the animation.

## Old and new names: @n-uf/doodl-react-pdf

| 26.x | 27.1.0 |
|---|---|
| `usePdfAnnotations(map)` | `usePdfAnnotations({ initialAnnotations: map })` |
| `annotations` and `onAnnotationsChange` of the viewer | `doc={doc}`, from `usePdfAnnotations()` (the two props still work, if you keep the shapes yourself) |
| `controllerRef` | `docRef` and `viewRef` |
| `enablePing` | `doc.locate(id, { ping: true })` |
| `defaultActivationAnimation` | `usePdfAnnotations({ effects: { defaultType } })`, or `{ ping: { type } }` in one call of `doc.locate` |
| `getAnnotationDisplayInfo(shape.type)`, `ANNOTATION_TYPE_LABELS[shape.type]` | `getAnnotationType(shape)` in place of `shape.type` |
| `ZoomControls`, `ZoomControlsProps` | `PdfZoomControls`, `PdfZoomControlsProps` |
| `PageAnnotations` | `PdfPageShapes`, a readonly map |
| `SerializedPageAnnotations` | `SerializedDocument` of `@n-uf/doodl/state` |

## Old and new names: @n-uf/doodl-go

| 26.x | 27.1.0 |
|---|---|
| `ZoomControls`, `ZoomControlsProps` | `StudioZoomControls`, `StudioZoomControlsProps` |
| `ToolDef` | `StudioToolDef`, whose `key` is optional |
| view mode `"exploded"` | `"scroll"` |
| `annotations`, `tool` and `style` of `PdfContent` | `doc` |
| `PageAnnotationsMap` | `PdfPageShapes` of `@n-uf/doodl-react-pdf` |

`<DoodleGo>` keeps its wavy highlights. `renderConfig={{}}` paints crisp ones.

## What compiles but behaves differently

- **`rotation` is in radians.** It was in degrees. A `rotation: 90` in your own code is still a number, and now a wrong one: write `Math.PI / 2`. Saved files are converted when they are read. Rotation also counts in hit tests, bounds, resizing and handles now; it was only drawn.
- **`setStyle` replaces the style.** It took a partial style in 26.x. `doc.setStyle({ stroke: "red" })` now drops the fill and the stroke width, so write `doc.setStyle({ ...doc.getSnapshot().style, stroke: "red" })`. The `style` prop of the viewer and the page layer is still laid over the current style.
- **Rectangles and other area marks don't store the words under them.** In 26.x they had them in `shape.text`. Now you ask for them with `extractTextInShape`; [the highlight guide](/docs/react-pdf-highlight-text) has the function. Text markup still has its `text`, and so do marks loaded from an old file.
- **A finger scrolls over text.** With a text tool a finger marked text in 26.12. Now it scrolls the page, unless you set `textTouch` on the component, or `touch: true` in `bindTextLayer`. A mouse and a pen always mark.
- **Highlights are crisp boxes.** For the wavy marker, make `const MARKER = { markupRenderer: organicMarker() }` once, outside the component, and pass `renderConfig={MARKER}`. `organicMarker` is in `@n-uf/doodl/shapes`.
- **Undo is a part you add.** In the core, a document without `createHistory()` has `undo()`, and it does nothing. The React components add it. The default is 100 steps, and a PDF has an undo for each page.
- **With a `doc`, the keys are yours to turn on.** `<PdfAnnotationViewer>`, `<PageAnnotationLayer>` and `<ImageAnnotation>` leave Ctrl+Z, Delete and Escape off when they are given a `doc` or stand in a `<DoodlDocumentProvider>`. Set `keyboard` on one of them, or call `useDocumentKeyboard` once. `<DoodlCanvas>` has the keys on.
- **Labels of marks go by `getAnnotationType(shape)`.** `getAnnotationDisplayInfo(shape.type)` still compiles, but calls a highlight "TEXT-MARKUP" and an arrow "Line".
- **Enter in the text tool commits, and Shift+Enter starts a line that stays a line.** The canvas shows the text as the editor did. A press beside the editor commits and does no more. A text with `maxWidth` wraps its words, where it was squeezed into one line.
- **A drag tells once.** `shapesChange` fired on every move. `change` and `onShapesChange` fire when the drag ends.
- **In React the arrow keys move the selection, and Ctrl+A is left to the page.** With nothing selected the arrows still turn the pages of a PDF in single-page view. `bindKeyboard` of the core does take Ctrl+A, to select every shape; its `commands` option names the keys you want.
- **The toolbar is longer.** `toToolItems()` returns fifteen tools. For the old five, pass `{ only: ["select", "text-highlight", "text-erase", "rect", "freehand"] }` as the second argument.
- **Every tool has a cursor of its own.** They are `data:` images, which a Content-Security-Policy can block. `cursors={false}` gives you the browser's cursors.
- **`createDoodl` lets shapes over the edge.** Its page has no size until you say `doc.setPage("main", { width, height })`. In `<DoodlCanvas>` the page has one, and shapes are kept inside as before.

## Saved files

27.1.0 reads what 26.x saved, through `importJSON`, `importAnnotations`, `readImageDocument` and `parseState`. It converts `text-highlight` and degrees on the way in. What it writes is version 2, with a list of pages, and 26.x can't read that. If two versions of your app share one store, upgrade every reader before the first writer.

Custom `region` shapes have no counterpart. `parseState` hands them to you, and you return a shape of 27 or `null` to leave it out:

```ts
import { annotationSchema } from "@n-uf/doodl-react";
import { createRect } from "@n-uf/doodl/shapes";
import { parseState } from "@n-uf/doodl/state";

export function openOldFile(json: string) {
  return parseState(json, annotationSchema, {
    convertUnknown: (raw) =>
      raw.type === "region"
        ? createRect({
            ...(raw.id ? { id: String(raw.id) } : {}), // without one it gets a new id
            // the fields your regions were saved with
            x: Number(raw.x),
            y: Number(raw.y),
            width: Number(raw.width),
            height: Number(raw.height),
          })
        : null,
  });
}
```

[Save a canvas drawing as JSON](/docs/drawing-json-format) describes version 2 field by field.

## Before and after: a canvas

26.x:

```tsx
import { useRef, useState } from "react";
import { Doodl, type DoodlRef } from "@n-uf/doodl-react";
import type { DrawShape } from "@n-uf/doodl";

export function Board() {
  const ref = useRef<DoodlRef>(null);
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  return (
    <>
      <button onClick={() => ref.current?.setTool("rect")}>Rectangle</button>
      <button onClick={() => ref.current?.setStyle({ stroke: "#2563eb" })}>Blue</button>
      <button onClick={() => ref.current?.undo()}>Undo</button>
      <Doodl ref={ref} width={800} height={500} initialTool="freehand" onShapesChange={setShapes} />
      <p>{shapes.length} shapes</p>
    </>
  );
}
```

27.1.0:

```tsx
import { useRef, useState } from "react";
import { DoodlCanvas, type AnnotationShape, type DoodlCanvasRef } from "@n-uf/doodl-react";

export function Board() {
  const ref = useRef<DoodlCanvasRef>(null);
  const [shapes, setShapes] = useState<readonly AnnotationShape[]>([]);

  const makeBlue = () => {
    const doc = ref.current?.doc;
    doc?.setStyle({ ...doc.getSnapshot().style, stroke: "#2563eb" });
  };

  return (
    <>
      <button onClick={() => ref.current?.doc.setTool("rect")}>Rectangle</button>
      <button onClick={makeBlue}>Blue</button>
      <button onClick={() => ref.current?.doc.undo()}>Undo</button>
      <DoodlCanvas ref={ref} width={800} height={500} initialTool="freehand" onShapesChange={setShapes} />
      <p>{shapes.length} shapes</p>
    </>
  );
}
```

## Before and after: saving

26.x:

```ts
import { createDoodl, createFromShapes, deserializeState, serializeState, StateError } from "@n-uf/doodl";

const canvas = document.querySelector<HTMLCanvasElement>("#board")!;
const doodl = createDoodl(canvas, { initialTool: "freehand" });
doodl.setDimensions(800, 500);

export function save(): void {
  localStorage.setItem("drawing", serializeState(createFromShapes(doodl.getShapes(), "my-app")));
}

export function load(): void {
  try {
    doodl.setState(deserializeState(localStorage.getItem("drawing") ?? ""));
  } catch (error) {
    if (error instanceof StateError) console.warn(error.message);
  }
}
```

27.1.0:

```ts
import { createDoodl, selectTool } from "@n-uf/doodl";
import { createHistory } from "@n-uf/doodl/history";
import { standardShapes, standardTools } from "@n-uf/doodl/shapes";
import { parseState, serializeState } from "@n-uf/doodl/state";

const canvas = document.querySelector<HTMLCanvasElement>("#board")!;
const size = { width: 800, height: 500 };
const { doc, view } = createDoodl(canvas, {
  shapes: standardShapes,
  tools: [selectTool(), ...standardTools],
  tool: "freehand",
  history: createHistory(),
});
doc.setPage("main", size); // the page, which shapes stay inside
view.resize(size); // the canvas

export function save(): void {
  localStorage.setItem("drawing", JSON.stringify(serializeState(doc, { metadata: { source: "my-app" } })));
}

export function load(): void {
  try {
    const { state } = parseState(localStorage.getItem("drawing") ?? "", doc.schema);
    // "sync": loading is no step of undo
    doc.transact(
      "Load",
      (tx) => {
        for (const { id } of doc.getPageSnapshot("main")) tx.remove(id);
        for (const page of state.pages) for (const shape of page.shapes) tx.add("main", shape);
      },
      { origin: "sync" },
    );
    doc.clearHistory(); // the steps before it belong to the old drawing
  } catch (error) {
    console.warn(error);
  }
}
```

In React this is shorter: `ref.current.exportJSON()` and `ref.current.importJSON(json)` have the names they had.

## Before and after: a PDF

26.x:

```tsx
import { useState } from "react";
import { PdfAnnotationViewer } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";
import type { DrawTool } from "@n-uf/doodl";

export function Annotator() {
  const { annotations, setPageAnnotations, exportAnnotations } = usePdfAnnotations();
  const [tool, setTool] = useState<DrawTool>("rect");
  return (
    <>
      <button onClick={() => setTool("ellipse")}>Ellipse</button>
      <button onClick={() => localStorage.setItem("marks", exportAnnotations())}>Save</button>
      <PdfAnnotationViewer
        source="/your-file.pdf"
        scale={1}
        tool={tool}
        annotations={annotations}
        onAnnotationsChange={setPageAnnotations}
      />
    </>
  );
}
```

27.1.0, where the document holds the shapes, the tool and the undo of all pages. `configureDefaultPdfWorker()` is no new step: as in 26.x, call it once in your app before the first PDF is shown, or the PDF doesn't open.

```tsx
import { useState } from "react";
import type { AnnotationToolId } from "@n-uf/doodl-react";
import { PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker(); // once in your app

export function Annotator() {
  const { doc, exportAnnotations } = usePdfAnnotations();
  const [tool, setTool] = useState<AnnotationToolId>("rect");
  return (
    <>
      <button onClick={() => setTool("ellipse")}>Ellipse</button>
      <button onClick={() => doc.undo()}>Undo</button>
      <button onClick={() => localStorage.setItem("marks", exportAnnotations())}>Save</button>
      <PdfAnnotationViewer source="/your-file.pdf" scale={1} tool={tool} doc={doc} keyboard />
    </>
  );
}
```

## Before and after: highlights

26.x:

```tsx
import { PdfAnnotationViewer } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

export function Highlights() {
  const { annotations, setPageAnnotations } = usePdfAnnotations();
  const quotes = [...annotations.values()]
    .flat()
    .filter((shape) => shape.type === "text-highlight")
    .map((shape) => shape.text);
  return (
    <>
      <PdfAnnotationViewer
        source="/your-file.pdf"
        scale={1.25}
        tool="text-highlight"
        annotations={annotations}
        onAnnotationsChange={setPageAnnotations}
      />
      <ul>{quotes.map((q, i) => <li key={i}>{q}</li>)}</ul>
    </>
  );
}
```

27.1.0, with the finger and the wavy marker as they were:

```tsx
import { organicMarker } from "@n-uf/doodl/shapes";
import { PdfAnnotationViewer, configureDefaultPdfWorker } from "@n-uf/doodl-react-pdf/components";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf/hooks";

configureDefaultPdfWorker(); // once in your app

const MARKER = { markupRenderer: organicMarker() }; // once, outside the component

export function Highlights() {
  const { doc, getAllShapesFlat } = usePdfAnnotations();
  const highlights = getAllShapesFlat().filter(
    (shape) => shape.type === "text-markup" && shape.kind === "highlight",
  );
  return (
    <>
      <PdfAnnotationViewer
        source="/your-file.pdf"
        scale={1.25}
        tool="text-highlight"
        doc={doc}
        keyboard
        textTouch
        renderConfig={MARKER}
      />
      <ul>{highlights.map((shape) => <li key={shape.id}>{shape.text}</li>)}</ul>
    </>
  );
}
```

## FAQ

**Q: Do drawings saved with 26.x open in 27.1.0?**
A (49 words): Yes. `importJSON`, `importAnnotations`, `readImageDocument` and `parseState` read files of 26.x and convert them: highlights get their new type, and degrees become radians. Only a `region` needs your own conversion. The other way doesn't work: 26.x can't read what 27.1.0 has saved, so keep a copy of the old files.

**Q: Can I stay on 26.x for now?**
A (53 words): Yes, if you pin it: `pnpm add @n-uf/doodl@26.12.1`, and the same number for the other doodl packages. Without a version you get the newest release, and code for 26.x doesn't compile with that. The guides on this site are for 27.1.1, so for 26.x use the README inside the package you have installed.

**Q: Why does undo do nothing after the upgrade?**
A (50 words): In the core, undo is now a part you add: pass `history: createHistory()` from `@n-uf/doodl/history`. In React it is there, but `PdfAnnotationViewer` with a `doc` leaves the keys to you, so set `keyboard`. Shapes that come in through the `shapes` or `annotations` prop are never undone, because they are yours.

**Q: Why are my shapes turned by a strange angle?**
A (53 words): Your code still sets `rotation` in degrees. From 27.1.0 on it is in radians, so 90 degrees is `Math.PI / 2`, and to convert any angle multiply it by `Math.PI / 180`. TypeScript can't tell, since both are numbers. Shapes from saved files are converted for you when `parseState` or `importJSON` reads them.

## CTA

Upgrade all packages to one exact version, then run your type check.

```bash
pnpm add @n-uf/doodl@27.1.1 @n-uf/doodl-react@27.1.1
```

## Related

- [doodl documentation](/docs)
- [React drawing canvas](/docs/react-drawing-canvas)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)
- [CHANGELOG of @n-uf/doodl](https://github.com/n-uf/doodl/blob/main/packages/doodl/CHANGELOG.md)

updated: 2026-12-25
