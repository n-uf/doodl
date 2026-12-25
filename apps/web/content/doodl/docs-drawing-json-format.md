# Page copy: docs/drawing-json-format

- url: `/docs/drawing-json-format`
- main keyword: save canvas drawing as json (also: export canvas json, canvas to json is not targeted: wrong job)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-24), FAQPage
- title: Save a canvas drawing as JSON with doodl [40]
- description: How doodl saves a canvas drawing as JSON: the saved document field by field, serializeState and parseState, a round trip, and files from 26.x. [142]
- h1: Save a canvas drawing as JSON with doodl

> Demo slot: a round-trip widget. Left, the studio canvas; right, a textarea with the live JSON from `exportJSON()`. Edit the textarea, press "Import", the canvas updates. A visible "format not final" notice sits next to it.

## Intro

To save a canvas drawing as JSON with doodl, call `exportJSON()` on the `<DoodlCanvas />` ref and store the string. `importJSON(json)` checks it and puts the shapes back. Without React, `serializeState(doc)` and `parseState(json, schema)` from `@n-uf/doodl/state` do the same. The document has a format name, a version number and a list of pages, each with its shapes. Version 27.1.0 writes version 2 of the format and reads version 1, which 26.x wrote.

## Key takeaways

- A drawing is `{ format, version, pages, metadata }`. The format is `"doodl.state"`, the current `version` is `2` (`STATE_VERSION`), and each page is `{ id, size, shapes }`.
- In React, save with `ref.current.exportJSON()` and load with `ref.current.importJSON(json)`.
- With the core, save with `JSON.stringify(serializeState(doc))` and load with `parseState(json, schema)`, which throws for what is no saved drawing.
- PDF annotations use the same format, with one page for each PDF page: `"1"`, `"2"` and so on.
- 27.1.0 opens files of 26.x. 26.x does not open files of 27.1.0, so keep the old files until everyone has upgraded.

## What the document looks like

This is what 27.1.0 saves for a rectangle, a freehand line, an arrow and a text highlight. Ids vary, and the order of the fields can too.

```json
{
  "format": "doodl.state",
  "version": 2,
  "pages": [
    {
      "id": "main",
      "size": { "width": 800, "height": 500 },
      "shapes": [
        {
          "id": "0my1qb6q90000m2euz77b",
          "type": "rect",
          "x": 40,
          "y": 60,
          "width": 200,
          "height": 80,
          "style": { "stroke": "#e11d48", "strokeWidth": 2 }
        },
        {
          "id": "0my1qb6q90001zhmppxr8",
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
          "id": "0my1qb6q90002nzkl1q4j",
          "type": "line",
          "start": { "x": 260, "y": 180 },
          "end": { "x": 180, "y": 130 },
          "endHead": "arrow",
          "style": { "stroke": "#e11d48", "strokeWidth": 2 }
        },
        {
          "id": "0my1qb6q90003h5hwv064",
          "type": "text-markup",
          "kind": "highlight",
          "rects": [{ "x": 72, "y": 120, "width": 96, "height": 14 }],
          "text": "SOFTWARE DEVELOPMENT",
          "style": {
            "fill": "#FFEB3B",
            "fillOpacity": 0.3,
            "stroke": "none",
            "strokeWidth": 0,
            "blendMode": "multiply"
          }
        }
      ]
    }
  ],
  "metadata": { "source": "docs-example" }
}
```

Top level:

- `format`: the name of the format, `"doodl.state"`.
- `version`: the format version, a number. `2` today.
- `pages`: the pages in order. A `<DoodlCanvas />` has one, `"main"`. `size` is there when the page has one, and `shapes` is in paint order, the lowest first. Shapes whose behavior is not persisted, a backdrop for instance, are left out.
- `metadata` (optional): your own data. `serializeState(doc, { metadata })` writes it. `exportJSON()` writes none.

Every shape has `id`, `type` and `style`. It may also have `behavior`, `text`, `groupId`, `locked`, `hidden` and `meta`, an object for your own data that is kept through a save. The rest depends on the type:

| `type` | Fields |
|---|---|
| `rect` | `x`, `y`, `width`, `height`, optional `rotation` |
| `ellipse` | `cx`, `cy`, `rx`, `ry`, optional `rotation` |
| `line` | `start`, `end`, optional `control` (the bend), `startHead` and `endHead` (`"none"` or `"arrow"`) |
| `polygon` | `points` (vertices, closed automatically) |
| `freehand` | `points`, `closed`, optional `pathMode` (`"smooth"` or `"linear"`) and `pressures` (one per point, from a pen) |
| `text` | `text`, `x`, `y`, `fontSize`, `fontFamily`, optional weight, style, alignment, baseline, `maxWidth`, `lineHeight`, `rotation` and `box` |
| `text-markup` | `kind` (`"highlight"`, `"underline"`, `"strikeout"`, `"squiggly"`), `rects` (one per line), `text`, optional `anchor` with character offsets |

`rotation` is in radians, clockwise on screen. `style` holds `fill`, `fillOpacity`, `stroke`, `strokeWidth`, `strokeOpacity`, `strokeDash`, `blendMode` and more, all optional. Coordinates are page units: CSS pixels for a canvas at scale 1, PDF points on a PDF page, and a space of its own on [an image](/docs/react-image-annotation). They don't change with zoom.

## Save and load in code

In React the ref does both:

```tsx
import { useRef } from "react";
import { DoodlCanvas, type DoodlCanvasRef } from "@n-uf/doodl-react";

export function SavedBoard() {
  const drawing = useRef<DoodlCanvasRef>(null);

  const save = () => localStorage.setItem("drawing", drawing.current?.exportJSON() ?? "");

  const load = () => {
    try {
      const result = drawing.current?.importJSON(localStorage.getItem("drawing") ?? "");
      if (result?.dropped) console.warn(`${result.dropped} shapes were not valid`);
    } catch (error) {
      console.warn("Not a drawing this version reads", error);
    }
  };

  return (
    <>
      <button onClick={save}>Save</button>
      <button onClick={load}>Load</button>
      <DoodlCanvas ref={drawing} width={800} height={500} initialTool="freehand" />
    </>
  );
}
```

`importJSON` returns `{ version, dropped }`: the version the file had, and how many shapes were left out because they were not valid. When it throws, the drawing on the canvas stays as it was. After a load, undo begins anew. `importJSON` calls `onShapesChange` too, so if you save in that handler, set a flag while you load.

Without React, `serializeState` gives an object, and you make the string:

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
  localStorage.setItem("drawing", JSON.stringify(serializeState(doc)));
}

export function load(): void {
  const json = localStorage.getItem("drawing");
  if (!json) return;
  try {
    // check first, then put the shapes in the place of what is there
    const { state, dropped } = parseState(json, doc.schema);
    doc.transact(
      "Load",
      (tx) => {
        for (const { id } of doc.getPageSnapshot("main")) tx.remove(id);
        for (const page of state.pages) for (const shape of page.shapes) tx.add("main", shape);
      },
      { origin: "sync" },
    );
    doc.clearHistory();
    if (dropped.length) console.warn(`${dropped.length} shapes were not valid`);
  } catch (error) {
    console.warn("Not a drawing this version reads", error);
  }
}

load(); // begin with what is stored
// then save after every change; a drag is one, on release, and a load is none to save
doc.on("change", ({ origin }) => {
  if (origin !== "sync") save();
});
```

A transaction with the origin `"sync"` brings the drawing to what your own store says. It is no step of undo, but it does fire `change`, which is why the save handler looks at the origin. `clearHistory()` then drops the older steps: an undo would bring back shapes of the drawing before.

Give `parseState` the schema of your document: a shape of a type the schema doesn't have is not valid there. Shapes passed as `initialShapes` or added in a transaction are taken as given, so run a stored file through `parseState` before you use its shapes.

## Round trip: export, edit, import

Because the document is plain JSON you can change it between export and import. This gives every shape a blue stroke:

```ts
import { annotationSchema, type DoodlCanvasRef } from "@n-uf/doodl-react";
import { parseState } from "@n-uf/doodl/state";

export function makeBlue(drawing: DoodlCanvasRef): void {
  const { state } = parseState(drawing.exportJSON(), annotationSchema);
  const pages = state.pages.map((page) => ({
    ...page,
    shapes: page.shapes.map((shape) => ({
      ...shape,
      style: { ...shape.style, stroke: "#2563eb" },
    })),
  }));
  drawing.importJSON(JSON.stringify({ ...state, pages }));
}
```

If the user should be able to undo the change, don't go through JSON: change the shapes in one [`doc.transact`](/docs/react-drawing-canvas).

## Marks on PDF pages

`usePdfAnnotations` from `@n-uf/doodl-react-pdf` saves the same format. The id of a page is its number, from 1, as text:

```json
{
  "format": "doodl.state",
  "version": 2,
  "pages": [
    {
      "id": "1",
      "size": { "width": 595, "height": 842 },
      "shapes": [{ "id": "a1", "type": "rect", "x": 40, "y": 60, "width": 200, "height": 80, "style": {} }]
    },
    { "id": "2", "size": { "width": 595, "height": 842 }, "shapes": [] }
  ]
}
```

`exportAnnotations()` gives the string. `importAnnotations(json)` returns `false`, and changes nothing, for text that is no saved file, or for a file with shapes on a page that is no PDF page, such as the `"main"` of a canvas. A file with no marks in it is fine: it returns `true` and clears the pages. `parsePdfAnnotations(json)` reads a file without a component, on a server for instance. [Annotate a PDF in React](/docs/react-pdf-annotation) has the full example.

## Files from 26.x

`importJSON`, `importAnnotations`, `readImageDocument` and `parseState` all read what 26.x saved. On the way in:

- `text-highlight` becomes `text-markup` with the kind `highlight`.
- `rotation` is converted from degrees to radians.
- A `region`, a type 27 doesn't have, is left out and counted, unless you convert it: `parseState(json, schema, { convertUnknown })` hands you each one.

What you save next is version 2, which 26.x doesn't read. [The upgrade guide](/docs/upgrade-from-26) has an example with `convertUnknown`.

## Errors and validation

- `parseState` throws an `Error` for text that is not JSON, for something that is no saved drawing, and for a file from a newer version of doodl. `importJSON` throws the same.
- A shape that is not valid doesn't stop the rest. It is left out and listed in `dropped` with its page, its index and its raw value, so you can show or keep it.
- `repairState(json, schema)` is for a damaged file: it takes what can be read and never throws. It also reads a newer version's file as far as this one knows it.
- `validateShapes(list, schema)` sorts a bare list into `shapes` and `dropped`.

## Stability

The README for `@n-uf/doodl` says the API is not final, and the format can change with it: 27.1.0 did change it. Version numbers are dates, so any release may break things. Pin an exact version, read the [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl/CHANGELOG.md) before you upgrade, and keep a copy of your JSON before you try a new release.

## FAQ

**Q: How do I save a canvas drawing as JSON?**
A (49 words): In React, call `ref.current.exportJSON()` on `<DoodlCanvas />` and store the string anywhere you like. Load it with `ref.current.importJSON(json)`, which checks the document first. Without React, use `JSON.stringify(serializeState(doc))` and `parseState(json, schema)` from `@n-uf/doodl/state`. To save as you go, use the document's `change` event, and leave out what a load does.

**Q: What is in the version field?**
A (54 words): A number that names the format: `2` in 27.1.0, exported as `STATE_VERSION`. Files of 26.x have `1`, and doodl converts them when it reads them. A file with a higher number than the release knows is refused with an error that says it was saved by a newer version. The format can still change.

**Q: Can I export the canvas JSON for another tool?**
A (50 words): The JSON is plain and documented above, so another program can read it. For a picture, `toSVG` and `toCanvasBlob` export the drawing as SVG or PNG. For marks on an image, `toBoxes` gives boxes for COCO, Pascal VOC, YOLO, percent and W3C. Any other format is code you write yourself.

**Q: What happens if the JSON is invalid?**
A (52 words): `importJSON` and `parseState` throw an error when the text is no saved drawing or comes from a newer doodl, and the canvas keeps what it has. If only some shapes are wrong, the rest loads and the wrong ones are counted in `dropped`. For PDF marks, `importAnnotations` returns `false` instead of throwing.

## CTA

Install the core and try the round trip. Pin the version, since the format is not final.

```bash
pnpm add @n-uf/doodl@27.1.1
```

## Related

- [React drawing canvas](/docs/react-drawing-canvas)
- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [Upgrade doodl from 26.x to 27](/docs/upgrade-from-26)

updated: 2026-12-24
