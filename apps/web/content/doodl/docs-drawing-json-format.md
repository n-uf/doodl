# Page copy: docs/drawing-json-format

- url: `/docs/drawing-json-format`
- main keyword: save canvas drawing as json (also: export canvas json, canvas to json is not targeted: wrong job)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-23), FAQPage
- title: Save a canvas drawing as JSON with doodl [40]
- description: How doodl saves a canvas drawing as JSON: the DrawingState document field by field, serializeState and deserializeState, and a round trip. [138]
- h1: Save a canvas drawing as JSON with doodl

> Demo slot: a round-trip widget. Left, the studio canvas; right, a textarea with the live JSON from `exportJSON()`. Edit the textarea, press "Import", the canvas updates. A visible "format not final" notice sits next to it.

## Intro

This page is for version 26.12.1. Version 27.1.0 has a new API; see the changelog of each package until this page is updated.

To save a canvas drawing as JSON with doodl, turn the shapes into a string with `serializeState` and store it. `setState(deserializeState(json))` checks the string and puts the shapes back. For a quick look at the document, `exportJSON()` on the instance returns it too. It's a `DrawingState`: a format name, a `version` number, a `shapeVersion`, a list of shapes and optional metadata. The API is not final and a release can change the format, but every release opens files saved by earlier ones and refuses files saved by a newer one.

## Key takeaways

- A drawing is `{ format, version, shapeVersion, shapes, metadata }`. The format is `"doodl.state"`, and the current `version` is `1` (`DRAWING_STATE_VERSION`).
- Save with `serializeState` and load with `deserializeState` plus `setState`. `deserializeState` throws a `StateError` on bad JSON, a bad structure or a file made by a newer doodl.
- PDF marks use a second document, `{ version: 1, pages: [{ pageNumber, shapes }] }`, from `usePdfAnnotations`.
- Older files are converted when they are read. A file from a newer release is refused. Pin an exact version all the same.

## What the document looks like

This is an export from `@n-uf/doodl` 26.12.0: a rectangle, a freehand line and a text highlight. The first three fields are the envelope that 26.12.0 writes; files from earlier releases have no `format` or `shapeVersion` and are read as `doodl.state` version 1. Ids and timestamps vary.

```json
{
  "format": "doodl.state",
  "version": 1,
  "shapeVersion": 1,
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

- `format`: the name of the format, `"doodl.state"`.
- `version`: the format version, a number. `1` today.
- `shapeVersion`: the version of the stored shape fields. `1` today. Together with `version` it decides whether a release can read the file.
- `shapes`: the drawing, in z-order. Temporary shapes (a backdrop, a search hit) are left out.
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

`ref.current.doodl` is the instance itself, and it is there from the parent's first `useEffect`.

`exportJSON()` is handy for looking at the document. Like `getShapes()`, it writes only the persisted shapes, not the temporary ones. It differs from `serializeState` in one way: `serializeState` refreshes `metadata.modifiedAt` and keeps `createdAt` if the state has one, while `exportJSON()` stamps both with the current time.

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

`setState` replaces the persisted shapes on the canvas; temporary shapes stay. Two details from the 26.12.0 changelog:

- A load is not an undo step. Undo takes back only its own step and leaves what the host changed with `setState`, `setShapes` or `importJSON` in place. Call `clearHistory()` if a loaded file should be the starting point.
- Loading never applies the bounds policy: shapes that stick out of the canvas load exactly as saved, so a smaller canvas does not shift them. `setShapes` still applies the policy (`boundsPolicy` is `"constrain"` by default), and so do drawing and editing.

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

- `deserializeState` throws a `StateError` with the message "Invalid JSON" when the string does not parse, and "Invalid drawing state structure" when `shapes` is not an array, a shape is not valid, or `metadata` is malformed.
- It reads earlier versions and converts them. A file with a `version` or `shapeVersion` above what the release reads, made by a newer doodl, throws a `StateError` whose message says so. `setState`, `importJSON` and `serializeState` refuse such a file too, and `isValidState` is `false` for it.
- `importJSON` is lenient where `deserializeState` is strict: it leaves out shapes that are not valid and returns `{ version, dropped }`, the file's version and how many shapes it dropped. It also fills in fields that a hand-written shape leaves out (`closed`, `fontSize`, `fontFamily`, `text`, `id`), never the geometry.
- `repairState` returns a valid state from malformed input by dropping the shapes that fail validation. It does not repair a file from a newer doodl.

## Stability

The README for `@n-uf/doodl` says the API is not final. Saved drawings are converted automatically: every release opens files saved by earlier releases and refuses one saved by a newer release. Version numbers are dates, so any release may break things. Pin an exact version, read the [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl/CHANGELOG.md) before you upgrade, and keep a copy of your JSON before you try a new release.

## FAQ

**Q: How do I save a canvas drawing as JSON?**
A (43 words): Build the string with `serializeState(createFromShapes(doodl.getShapes()))` and store it anywhere you like. Load it back with `setState(deserializeState(json))`, which validates the document first. In React, use `ref.current.shapes` to save and `ref.current.setShapes(deserializeState(json).shapes)` to load. To just look at the document, `exportJSON()` returns the same `DrawingState` shape.

**Q: What is in the version field?**
A (52 words): A number that names the format. It is `1` in 26.12.1, exported as `DRAWING_STATE_VERSION`. The loader converts earlier versions and refuses a higher one with a `StateError`, saying the file was made by a newer doodl. A separate `shapeVersion` covers the stored shape fields. The format can still change in any release.

**Q: Can I export the canvas JSON for another tool?**
A (57 words): The JSON is plain and documented above, so another program can read it. For marks on an image, `toBoxes` in `@n-uf/doodl-react` exports boxes in COCO, Pascal VOC, YOLO, percent and W3C formats. For a canvas drawing, doodl has no converter: mapping shapes to another tool's format is code you write, and the format may change between releases.

**Q: What happens if the JSON is invalid?**
A (53 words): `deserializeState` throws a `StateError`: "Invalid JSON" when the text does not parse, "Invalid drawing state structure" when the document is wrong, and a newer-doodl message when the file is from a later release. Catch it and keep the current drawing. For PDF marks, `importAnnotations` returns `false` and logs a warning instead of throwing.

## CTA

Install the core and try the round trip. Pin the version, since the format is not final.

```bash
pnpm add @n-uf/doodl@26.12.1
```

## Related

- [React drawing canvas](/docs/react-drawing-canvas)
- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)

updated: 2026-12-23
