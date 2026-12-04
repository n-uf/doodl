# Page copy: docs/drawing-json-format

- url: `/docs/drawing-json-format`
- main keyword: save canvas drawing as json (also: export canvas json, canvas to json is not targeted: wrong job)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-04), FAQPage
- title: Save a canvas drawing as JSON with doodl [40]
- description: How doodl saves a canvas drawing as JSON: the DrawingState document field by field, serializeState and deserializeState, and a round trip. [138]
- h1: Save a canvas drawing as JSON with doodl

> Demo slot: a round-trip widget. Left, the studio canvas; right, a textarea with the live JSON from `exportJSON()`. Edit the textarea, press "Import", the canvas updates. A visible "format not final" notice sits next to it.

## Intro

To save a canvas drawing as JSON with doodl, turn the shapes into a string with `serializeState` and store it. `setState(deserializeState(json))` checks the string and puts the shapes back. For a quick look at the document, `exportJSON()` on the instance returns it too. It's a `DrawingState`: a `version` number, a list of shapes and optional metadata. The format is not final, and a release can change it.

## Key takeaways

- A drawing is `{ version, shapes, metadata }`. The current `version` is `1` (`DRAWING_STATE_VERSION`).
- Save with `serializeState` and load with `deserializeState` plus `setState`. `deserializeState` throws a `StateError` on bad JSON or a bad structure.
- PDF marks use a second document, `{ version: 1, pages: [{ pageNumber, shapes }] }`, from `usePdfAnnotations`.
- doodl's README warns that saved JSON may need converting after an upgrade. Pin an exact version.

## What the document looks like

This is a real export from `@n-uf/doodl` 26.11.1: a rectangle, a freehand line and a text highlight. Ids and timestamps vary.

```json
{
  "version": 1,
  "shapes": [
    {
      "id": "shape-1796379073331-t87ujh",
      "type": "rect",
      "x": 40,
      "y": 60,
      "width": 200,
      "height": 80,
      "style": { "stroke": "#e11d48", "strokeWidth": 2 }
    },
    {
      "id": "shape-1796379073331-0hqxm1",
      "type": "freehand",
      "points": [{ "x": 10, "y": 10 }, { "x": 30, "y": 25 }, { "x": 55, "y": 18 }],
      "closed": false,
      "style": {
        "fill": "#3B82F6",
        "fillOpacity": 0.3,
        "stroke": "#3B82F6",
        "strokeWidth": 2,
        "strokeOpacity": 1,
        "blendMode": "normal"
      }
    },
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
  ],
  "metadata": {
    "createdAt": "2026-12-04T10:11:13.331Z",
    "modifiedAt": "2026-12-04T10:11:13.335Z",
    "source": "docs-example"
  }
}
```

Top level:

- `version`: the format version, a number. `1` today.
- `shapes`: the drawing, in z-order.
- `metadata` (optional): `createdAt` and `modifiedAt` as ISO 8601 strings, plus `source`, `pageIndex` and `custom`, which are yours to use.

Every shape has `id`, `type` and `style`. It may also have `text` (the words a mark covers) and `behavior`. The rest depends on the type:

| `type` | Fields |
|---|---|
| `rect` | `x`, `y`, `width`, `height`, optional `rotation` |
| `ellipse` | `cx`, `cy`, `rx`, `ry`, optional `rotation` |
| `polygon` | `points` (vertices, closed automatically) |
| `freehand` | `points`, `closed`, optional `pathMode` (`"smooth"` or `"linear"`) |
| `text` | `text`, `x`, `y`, `fontSize`, `fontFamily`, optional weight, style, alignment, `maxWidth`, `rotation` |
| `text-highlight` | `rects` (one per line), `text`, optional `anchor` with character offsets |

`style` holds `fill`, `fillOpacity`, `stroke`, `strokeWidth`, `strokeOpacity`, `strokeDash`, `blendMode` and a few more, all optional. Coordinates are canvas pixels for a canvas drawing. On PDF pages they are the page's native units (PDF points), which keeps them independent of zoom.

## Save and load in code

```ts
import { createDoodl, createFromShapes, deserializeState, serializeState, StateError } from "@n-uf/doodl";

const canvas = document.querySelector<HTMLCanvasElement>("#board")!;
const doodl = createDoodl(canvas);

// Save: only the shapes you want kept
const json = serializeState(createFromShapes(doodl.getShapes(), "my-app"));
localStorage.setItem("drawing", json);

// Load: validate first, then apply
try {
  doodl.setState(deserializeState(localStorage.getItem("drawing") ?? ""));
} catch (error) {
  if (error instanceof StateError) console.warn(error.message);
}
```

In React, skip `createDoodl`. The `<Doodl />` ref has `shapes` (all current shapes) and `setShapes()` from the first render, so save and load look like this:

```tsx
// ref is the <Doodl /> ref
const json = serializeState(createFromShapes(ref.current?.shapes ?? [], "my-app"));
ref.current?.setShapes(deserializeState(json).shapes);
```

`ref.current.doodl` is the instance itself, but it is `null` until the first state change (a tool, style, selection, history or shapes change), so check it before you use it.

`exportJSON()` is handy for looking at the document, but it differs from `serializeState` in two ways:

- `exportJSON()` writes every shape on the instance, including temporary ones you added with `setShapesByBehavior`. `getShapes()` returns only the persisted ones, which is what you usually want to save.
- `serializeState` refreshes `metadata.modifiedAt` and keeps `createdAt` if the state has one. `exportJSON()` stamps both with the current time.

## Round trip: export, edit, import

Because the document is plain JSON you can change it between export and import. This recolours every shape:

```ts
const state = deserializeState(json);
state.shapes = state.shapes.map((shape) => ({
  ...shape,
  style: { ...shape.style, stroke: "#2563eb" },
}));
doodl.setState(state);
```

`setState` replaces the shapes on the canvas. Two details from the 26.11.1 code:

- It does not touch the undo history, so undo after a load can bring back shapes from before it. Call `clearHistory()` if a loaded file should be the starting point.
- Shapes that stick out of the canvas are moved inside it by default (`boundsPolicy: "constrain"`). Loading a drawing into a smaller canvas than it was made on shifts shapes. Pass `boundsPolicy: "allow"` to `createDoodl` to keep coordinates as saved.

## Marks on PDF pages

`usePdfAnnotations` from `@n-uf/doodl-react-pdf/hooks` exports a different wrapper: shapes grouped by 1-based page number, with empty pages left out.

```json
{
  "version": 1,
  "pages": [
    { "pageNumber": 1, "shapes": [{ "id": "a1", "type": "rect", "x": 40, "y": 60, "width": 200, "height": 80, "style": {} }] },
    { "pageNumber": 3, "shapes": [{ "id": "b7", "type": "rect", "x": 10, "y": 10, "width": 50, "height": 20, "style": {} }] }
  ]
}
```

`importAnnotations(json)` returns `false` and logs a warning if `version` is not `1` or `pages` is not an array. Use `exportAnnotations()` to get the string. [Annotate a PDF in React](/docs/react-pdf-annotation) has the full example.

## Errors and validation

- `deserializeState` throws a `StateError` with the message "Invalid JSON" when the string does not parse, and "Invalid drawing state structure" when `version` is not a number, `shapes` is not an array, a shape is not valid, or `metadata` is malformed.
- It checks that `version` is a number, not that it is a version doodl recognises. A file with `version: 99` and valid shapes loads. If you keep files across upgrades, store your own schema number in `metadata.custom` and compare it yourself.
- `repairState` returns a valid state from malformed input by dropping the shapes that fail validation.

## Stability

The README for `@n-uf/doodl` says the `DrawingState` document and its `version` field are not final, and that version numbers are dates, so any release may break things, including saved drawings that need converting. Pin an exact version, read the [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl/CHANGELOG.md) before you upgrade, and keep a copy of your JSON before you try a new release.

## FAQ

**Q: How do I save a canvas drawing as JSON?**
A (43 words): Build the string with `serializeState(createFromShapes(doodl.getShapes()))` and store it anywhere you like. Load it back with `setState(deserializeState(json))`, which validates the document first. In React, use `ref.current.shapes` to save and `ref.current.setShapes(deserializeState(json).shapes)` to load. To just look at the document, `exportJSON()` returns the same `DrawingState` shape.

**Q: What is in the version field?**
A (54 words): A number that names the format. It is `1` in 26.11.1, exported as `DRAWING_STATE_VERSION`. The loader only checks that it is a number, so it does not reject other values. Treat it as a hint for your own migrations, and remember that the format is not final, so it can change in any release.

**Q: Can I export the canvas JSON for another tool?**
A (52 words): The JSON is plain and documented above, so another program can read it, but doodl has no converter to other formats. Rectangles, ellipses, polygons, freehand paths and text are described by coordinates and a style object. Mapping them to another tool's format is code you write. The format may change between releases.

**Q: What happens if the JSON is invalid?**
A (46 words): `deserializeState` throws a `StateError`: "Invalid JSON" when the text does not parse, "Invalid drawing state structure" when the shape of the document is wrong. Catch it and keep the current drawing. For PDF marks, `importAnnotations` from `usePdfAnnotations` returns `false` and logs a warning instead of throwing.

## CTA

Install the core and try the round trip. Pin the version, since the format is not final.

```bash
pnpm add @n-uf/doodl@26.11.1
```

## Related

- [React drawing canvas](/docs/react-drawing-canvas)
- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)

updated: 2026-12-04
