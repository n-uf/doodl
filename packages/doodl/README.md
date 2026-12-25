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
> - `parseV2State(input, schema)` is the same for version 2 alone, and throws for version 1: for an app that never saved
>   with 26.x, whose bundle then has nothing of the conversion.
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

The package has ten, and no import has a side effect (`"sideEffects": false`): a bundle holds what you import.

| Entry | What is in it |
| --- | --- |
| `@n-uf/doodl` | schema, document, view, `createDoodl`, `selectTool`, cursors, `defineShape` and `defineTool` |
| `@n-uf/doodl/shapes` | the built-in shapes and the tools that draw them |
| `@n-uf/doodl/render` | showing shapes and nothing else: `createRenderer` and a painter for each built-in shape |
| `@n-uf/doodl/models` | the built-in shapes without their painting, for a document on a server or in a worker |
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

### Only showing, or only the data

A page that shows a drawing and edits nothing needs neither a document nor a view. `createRenderer` paints what
`paintShapes` paints, call for call, and has nothing of how a shape is hit, moved or checked:

```ts
import { createRenderer, standardPainters } from "@n-uf/doodl/render";

const renderer = createRenderer(standardPainters);

renderer.paint(ctx, shapes, { scale, dpr: devicePixelRatio, offset: { x: 0, y: 0 } });
```

It has no `clip`, as a painter does not know how far its shape reaches; `paintShapes` has.

On a server or in a worker nobody paints. A schema of models gives a document that does all the others do, but for
being shown: `mountView` does not take it, and TypeScript says so.

```ts
import { createDocument } from "@n-uf/doodl";
import { createModelSchema, standardModels } from "@n-uf/doodl/models";

const doc = createDocument({ schema: createModelSchema(standardModels) });
```

`rectShape` is `rectModel` and `rectPainter` in one, and so are the others. For a shape of your own `defineModel` and
`definePainter` are the two halves of `defineShape`, and a whole definition goes where either is asked for. If your
shape is a box that can be turned, `transformBox(box, op)` says where a change takes it.

## Size

Gzip (level 9) of a minified bundle:

| What you import | Size |
| --- | --- |
| Showing one shape: `createRenderer`, `rectPainter` | 2.0 kB (2,047 B) |
| Showing all shapes: `createRenderer`, `standardPainters` | 5.1 kB (5,104 B) |
| One shape: `createSchema`, `rectShape` | 3.4 kB (3,365 B) |
| Painting with the whole shapes: `createSchema`, `paintShapes`, `standardShapes` | 9.1 kB (9,082 B) |
| A document of models: `createModelSchema`, `createDocument`, `drawingModels` | 9.4 kB (9,388 B) |
| A document without a view: `createSchema`, `createDocument`, `drawingShapes` | 11.2 kB (11,154 B) |
| Lean interactive: `createSchema`, `createDocument`, `mountView`, `selectTool`, `drawingShapes` and `drawingTools` | 21.7 kB (21,667 B) |
| Full interactive: `createDoodl`, `selectTool`, the standard shapes and tools, `organicMarker`, history, keyboard, text layer, effects and state | 37.0 kB (36,999 B) |

An app that shows a drawing before anybody edits it can load the tools later. Import them in a module of your own, and
load that one with `import()`:

```ts
// edit-tools.ts
import { selectTool } from "@n-uf/doodl";
import { drawingTools } from "@n-uf/doodl/shapes";

export const tools = [selectTool(), ...drawingTools];
```

Vite and webpack then put the tools into a file of their own, about a quarter of the lean bundle. esbuild's `splitting`
does not: it keeps all that an entry of the package exports in the first file.

## Drawing tools and the selection

With Rectangle, Ellipse, Line, Arrow, Polygon or Text, what you draw is selected and the tool stays active. A press on
the selection's handles or on a selected shape then resizes or moves it, as the Select tool would (`selectTool()` has
to be among the tools); a press anywhere else draws. Freehand and Highlight always draw. The view option
`selectionAdjustingTools` says which tools adjust; `[]` makes every press draw.

`selectionChange` says who changed the selection: `"user"`, `"host"` (your own `doc.select`, unless you give it another
`origin`), or the origin of the transaction that did.

```ts
doc.on("selectionChange", ({ ids, byPage, origin }) => {
  if (origin === "user") openPanelFor(ids);
});
doc.select([id], "replace", { origin: "list" }); // false: it was selected already
```

## Shapes that can be clicked

A shape whose behavior is `clickable` fires `shapeClick` by a click with the Select tool, and in a read-only view with
any tool. It need not be selectable, so it can be a badge or a link on the page:

```ts
import { extendBehavior } from "@n-uf/doodl";

const badge = { ...shape, behavior: extendBehavior("backdrop", { clickable: true, zOrder: 150 }) };

doc.on("shapeClick", ({ id, bounds, modifiers }) => openPopover(id, view.toClient(bounds)));
```

The topmost shape under the pointer counts. A drag is no click: it moves a shape that can be moved, and from any other
it draws the selection's box. Over a shape that can only be clicked the cursor is `pointer`.

## Effects

With `plugins: [effectsPlugin()]` a document shows where something is: `ping`, `locateFlash`, `pulse`, `halo` (a tint
and a ring) or `spotlight`, which darkens the page but for its targets.

```ts
import { effectsPlugin } from "@n-uf/doodl/effects";

const plugins = [effectsPlugin({ animations: { dot: (ctx, { bounds }) => ctx.fillRect(bounds.x, bounds.y, 4, 4) } })];

doc.effects?.ping(ids, "main", { type: "spotlight" });
doc.effects?.pingBounds(hits, "main", { type: "halo", fill: [255, 230, 0], stagger: 80, order: "reading" });
```

An animation of your own is a function that paints one target, or an object with `render`, `renderLayer` (all targets
of a page at once, under what `render` paints), `duration`, `color` and `fill`.

`effectsPlugin` has all five in the bundle. `createEffects` has only those you give it:

```ts
import { createEffects, ping } from "@n-uf/doodl/effects";

const plugins = [createEffects({ animations: { ping } })];
```

## Cursors

The built-in tools have cursors of their own, 24×24 SVG images, in the colour a new mark gets. Over the selection the
cursor says what a press would do: `move`, or a handle's resize cursor. The view sets the cursor as the canvas's inline
style, and `destroy()` puts back what was there.

The view option `cursors` replaces them, by tool id, with any CSS `cursor` value; `false` sets no tool cursor:

```ts
mountView(doc, canvas, { cursors: { rect: "crosshair", select: "inherit" } });
mountView(doc, canvas, { cursors: false });
```

A read-only view shows no tool cursor, only `pointer` over a shape that can be clicked. `CURSORS` has the drawings, and
`cursorToCss(cursor, color)` makes a CSS value of one for an element of your own.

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

A finger or a pen draws like the mouse (the primary pointer only). The view sets `touch-action` on the canvas, and
`bindTextLayer` sets it on the text layer:

| Active | `touch-action` | A finger |
| --- | --- | --- |
| A drawing tool | `pinch-zoom` | One draws, two zoom |
| Select | `pan-x pan-y pinch-zoom` | Scrolls and zooms the page; a drag that starts on a selected shape or a handle moves or resizes it |
| `readOnly` | `pan-x pan-y pinch-zoom` | Scrolls and zooms the page |
| A text tool (`bindTextLayer`) | `pinch-zoom` with `{ touch: true }`, otherwise not set | With `{ touch: true }` one marks and erases, two scroll and zoom; otherwise it scrolls the page |

The view option `touch: false` turns touch and pen off on the canvas, and leaves its `touch-action` alone:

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

## The cells of a table: `measureGaps`

A PDF has nothing between the cells of a table, so "Amount" and "100" beside each other are the one word "Amount100".
`createTextLayerIndex(layer, { measureGaps: true })` reads where the elements are and has a space for a gap one can
see. It is off by default, as it reads the layout; `bindTextLayer` and `usePdfFind` have it on. The space counts in all
offsets: give your own index the same setting as the text layer whose `anchor` you look up in it.

See the [repository README](../../README.md) for package graph and docs links.
