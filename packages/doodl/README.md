# @n-uf/doodl

Vanilla-first canvas drawing and annotation library.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl is young and still changing. Its API is not final.** Version 2 (27.1.0) is a new engine with a new
> API: code written for 26.x has to be changed.
>
> Saved drawings (the `doodl.state` JSON document) of 26.x open. `@n-uf/doodl/state` reads them and writes version 2
> (`STATE_VERSION`), which 26.x does not read:
>
> - `serializeState(doc)` gives the object to save.
> - `parseState(input, schema)` reads version 2, version 1 and a bare list of version 1 shapes. It throws for what is
>   no saved drawing, or was saved by a newer version. A shape that is not valid is left out and is in `dropped`.
> - `repairState(input, schema)` takes what can be read from a damaged file, and never throws.
> - `migrateV1State` and `migrateV1Shapes` convert version 1 data without checking the shapes.
>
> Shapes you give to `initialShapes` or add in a transaction are taken as given: they are neither converted nor read
> as a saved drawing.
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things. Pin an
> exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl/CHANGELOG.md) before you upgrade. If you need a
> stable drawing canvas, use [Excalidraw](https://github.com/excalidraw/excalidraw).

## Install

```bash
pnpm add @n-uf/doodl
```

## Entries

The package has eight, and no import has a side effect (`"sideEffects": false`): a bundle holds what you import.

| Entry | What is in it |
| --- | --- |
| `@n-uf/doodl` | schema, document, view, `createDoodl`, `selectTool`, cursors, `defineShape` and `defineTool` |
| `@n-uf/doodl/shapes` | the built-in shapes and the tools that draw them |
| `@n-uf/doodl/text-layer` | marking and searching the text of a DOM text layer |
| `@n-uf/doodl/history` | undo and redo |
| `@n-uf/doodl/keyboard` | undo, redo, delete, escape, select all and nudge by keys |
| `@n-uf/doodl/effects` | animations on a shape or a place |
| `@n-uf/doodl/export` | the drawing as SVG or a picture file |
| `@n-uf/doodl/state` | saving and opening drawings |

## Quick start

`createDoodl` makes a document of one page and its view on a canvas:

```ts
import { createDoodl, selectTool } from "@n-uf/doodl";
import { standardShapes, standardTools } from "@n-uf/doodl/shapes";
import { createHistory } from "@n-uf/doodl/history";

const { doc, view, destroy } = createDoodl(canvas, {
  shapes: standardShapes,
  tools: [selectTool(), ...standardTools],
  tool: "rect",
  history: createHistory(),
});

doc.setTool("freehand");
```

`doc` holds the shapes, the selection, the tool and the styles; `view` shows it (`view.resize`, `view.setTransform`);
`destroy()` ends both. The Text tool asks your editor for the text: pass `onEditText`.

### In parts

The same, put together yourself. A document touches no DOM, so it also works on a server or in a worker, and can have
several pages and any number of views:

```ts
import { createDocument, createSchema, mountView, selectTool } from "@n-uf/doodl";
import { drawingShapes, drawingTools } from "@n-uf/doodl/shapes";

const doc = createDocument({
  schema: createSchema(drawingShapes),
  tools: [selectTool(), ...drawingTools],
});
const view = mountView(doc, canvas, { pageId: "main" });
```

`drawingShapes` is rect, ellipse, line and freehand; `standardShapes` adds polygon, text and text markup. Highlights
are painted as crisp boxes; for the wavy marker give `renderConfig: { markupRenderer: organicMarker() }`
(`organicMarker` is in `/shapes`).

## Size

Gzip (level 9) of a minified bundle of the ES module build:

| What you import | Size |
| --- | --- |
| One shape: `createSchema`, `rectShape` | 3.3 kB (3,286 B) |
| Painting only: `createSchema`, `paintShapes`, `standardShapes` | 9.0 kB (9,037 B) |
| A document without a view: `createSchema`, `createDocument`, `drawingShapes` | 11.0 kB (10,954 B) |
| Lean interactive: `createDocument`, `mountView`, `selectTool`, `drawingShapes` and `drawingTools` | 21.0 kB (21,029 B) |
| Full interactive: `createDoodl`, `selectTool`, the standard shapes and tools, history, keyboard, text layer, effects and state | 35.4 kB (35,388 B) |

## Drawing tools and the selection

With Rectangle, Ellipse, Line, Arrow, Polygon or Text, what you draw is selected and the tool stays active. A press on
the selection's handles or on a selected shape then resizes or moves it, as the Select tool would (`selectTool()` has
to be among the tools); a press anywhere else draws. Freehand and Highlight always draw. The view option
`selectionAdjustingTools` says which tools adjust; `[]` makes every press draw.

## Cursors

The built-in tools have cursors of their own, 24×24 SVG images, in the colour a new mark gets. Over the selection the
cursor says what a press would do: `move`, or a handle's resize cursor. The view sets the cursor as the canvas's inline
style, and `destroy()` puts back what was there.

The view option `cursors` replaces them, by tool id, with any CSS `cursor` value; `false` sets no tool cursor:

```ts
mountView(doc, canvas, { cursors: { rect: "crosshair", select: "inherit" } });
mountView(doc, canvas, { cursors: false });
```

A read-only view shows no tool cursor. `CURSORS` has the drawings, and `cursorToCss(cursor, color)` makes a CSS value
of one for an element of your own.

The cursors are `data:` images. On a page whose Content-Security-Policy has an `img-src` without `data:`, the browser
shows its own cursor in their place and reports the blocked image in the console; `cursors: false` asks for no image.

The text tools' cursors are set on the text layer. A style sheet that gives the words in it a cursor of their own, as
PDF.js's `pdf_viewer.css` and react-pdf's `TextLayer.css` do, covers it; `.textLayer span { cursor: inherit }`, with
enough weight to win, shows it. (`@n-uf/doodl-react-pdf` has that rule.)

## Transactions and undo

Every change of the shapes is a transaction, and fires `change` once. A drag fires it on release, so it is the one to
save on. `doc.transact(label, fn)` makes your own:

```ts
import { serializeState } from "@n-uf/doodl/state";

doc.on("change", () => save(serializeState(doc)));

doc.transact("Add", (tx) => tx.add("main", shape));
```

For undo, either let doodl keep it, with `history: createHistory()` and `doc.undo()` / `doc.redo()`, or keep your own
with the patches of the transactions:

```ts
doc.on("change", (tx) => {
  if (tx.recordHistory) myStack.push(tx.patches);
});

doc.applyPatches(myStack.pop()!, "undo");
```

A change that only brings the document to what your own state says is `doc.transact(label, fn, { origin: "sync" })`,
and is no undo step. `{ recordHistory: false }` says so for any other change.

## Touch and pen

A finger or a pen draws like the mouse (the primary pointer only). The view sets `touch-action` on the canvas: with a
drawing tool one finger draws and two zoom; with Select, or a read-only view, the page scrolls under a finger unless it
lands on something it can drag. The view option `touch: false` turns touch and pen off on the canvas:

```ts
mountView(doc, canvas, { touch: false });
```

Text marking by finger is opt-in. Without it a finger scrolls the page; a mouse and a pen always mark.

```ts
import { bindTextLayer } from "@n-uf/doodl/text-layer";

bindTextLayer(view, textLayerElement, { touch: true }); // one finger marks and erases, two scroll and zoom
```

The text tools are `textMarkupTool()` and `textEraseTool()` of the same entry; add them to the document's `tools`.

## Text search with your own rule: `accept`

`findTextInLayer` (and `findTextInLayerDetailed`, which also says whether `maxMatches` cut the list) finds a phrase in
a text layer and returns each match with its text, offsets and boxes in page units. Overlapping occurrences come back
as one match covering them all. When what counts as a match is yours to decide (an edge rule, a token rule), pass
`accept`:

```ts
import { createTextLayerIndex, findTextInLayer, type FindTextOptions } from "@n-uf/doodl/text-layer";

// Keep an amount glued to letters ("$10" in "US$10"), but not "$10" inside "$100"
const amount: NonNullable<FindTextOptions["accept"]> = (text, start, end) =>
  !/\d/.test(text[start - 1] ?? "") && !/[\p{L}\p{N}]/u.test(text[end] ?? "");

const index = createTextLayerIndex(textLayerElement, { scale });
const matches = findTextInLayer(index, "$10", { accept: amount });
```

- `text` is the index's text, the one a match's `start` and `end` refer to. They are UTF-16 offsets into it:
  `text.slice(start, end)` is the candidate.
- It is asked once per candidate, after `matchMode` and before the candidate can join an overlapping match or have a
  box computed. Return false to drop it; a dropped candidate costs no geometry and never widens a match.
- Accepted candidates that overlap still merge into one match.
- Keep it pure and synchronous.
- `matchMode: "word"` runs first, so a candidate it drops is never offered. To decide edges yourself, search in
  `"substring"` mode (the default) and put the whole rule in `accept`.

`usePdfFind` (`@n-uf/doodl-react-pdf`) takes the same `accept` and passes it to every page's search.

See the [repository README](../../README.md) for package graph and docs links.
