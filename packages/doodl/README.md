# @n-uf/doodl

Vanilla-first canvas drawing and annotation library.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl is young and still changing. Its API is not final.**
>
> Saved drawings (the `doodl.state` JSON document, `DrawingState`) are converted automatically: every release opens
> files saved by earlier releases, and refuses a file saved by a newer release with a `StateError` ("made by a newer
> doodl"). The entry points that read a saved drawing, and so convert it, are `importJSON`, `importJSONInto`,
> `setState`, the `initialState` option, `deserializeState` / `deserializeFromObject` and `repairState`. Shapes in a
> file that are not valid are left out and counted (`importJSON` returns `{ version, dropped }`).
>
> `setShapes`, and doodl-react's `initialShapes`, take shapes as given: they are not read as a saved drawing, so they
> are neither converted nor checked as one.
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things. Pin an
> exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl/CHANGELOG.md) before you upgrade. If you need a
> stable drawing canvas, use [Excalidraw](https://github.com/excalidraw/excalidraw).

## Install

```bash
pnpm add @n-uf/doodl
```

## Quick start

```ts
import { createDoodl } from "@n-uf/doodl";

const doodl = createDoodl(canvasElement);
```

## Drawing tools and the selection

A drawn shape is selected, and the drawing tool stays active. With Rectangle, Ellipse,
Polygon or Text, a press on the selection's handles or on a selected shape then resizes
or moves it, as the Select tool would; a press anywhere else draws. Freehand and
Highlight always draw. `selectionAdjustingTools` (or `setSelectionAdjustingTools()`)
says which tools adjust; `[]` makes every press draw.

## Cursors

Each tool has a cursor of its own over the canvas: an arrow for Select, a cross with the
shape for Rectangle, Ellipse and Polygon, a ring with a pen for Freehand (the ink starts
in the ring), and a text beam with a marker, an eraser or a T for the tools that work on
text. It shows the colour a new mark gets and follows it as it changes. Over the selection the cursor says what a press would do: `move`,
`grabbing`, a handle's resize cursor.

The option `cursors` replaces them, by tool, with any CSS `cursor` value; `false` is the
browser's own for every tool:

```ts
createDoodl(canvas, { cursors: { rect: "crosshair", select: "inherit" } });
createDoodl(canvas, { cursors: false });
```

A cursor the page gives the canvas (or an element around it) before the instance is made
stays while Select is the tool, until the first tool change; one it sets on the canvas later stays until the next tool
change. A `readOnly` drawing has the page's cursor. `destroy()` puts back what was there. `getToolCursor(tool, color)` gives the same
cursor for an element of your own.

The cursors are `data:` images. On a page whose Content-Security-Policy has an `img-src`
without `data:`, the browser shows its own cursor in their place and reports the image it blocked in the
console; `cursors: false` asks for no image.

The text marker's cursor is on the `textLayer` element. A style sheet that gives the words
in it a cursor of their own, as PDF.js's `pdf_viewer.css` and react-pdf's `TextLayer.css`
do, covers it; `.textLayer span { cursor: inherit }`, with enough weight to win, shows it.
(`@n-uf/doodl-react-pdf` has that rule.)

## Events and undo

Every change fires `shapesChange`, `stateChange`, then `selectionChange` if the selection
changed, then `historyChange` if the history changed. In each handler the instance already
holds the new state. `shapesChange` also fires on every move of a drag; `stateChange` fires
once, when the drag ends, so it is the one to save on. A call that changes nothing fires
nothing, so a host can pass its shapes back with `setShapes` from a handler.

Undo takes back one step and restores the selection from before it. Changes the host makes
with `setShapes`, `setState` or `importJSON` are not steps, and an undo leaves them in
place. `history: false` turns the history off for a host with its own.

## Touch and pen

A finger or a pen draws like the mouse (the primary pointer only: a second finger is
ignored). The instance sets `touch-action` on the canvas, so the page and the drawing
share the finger:

| Tool or mode | `touch-action` | A finger drag |
| --- | --- | --- |
| Rectangle, ellipse, polygon, freehand, highlight, text, text marker | `none` | draws; the page does not scroll |
| Select | `pan-x pan-y pinch-zoom` | on empty page space or an unselected shape: the page scrolls, nothing changes. On a resize handle or a selected shape: resizes or moves it, and the page does not scroll |
| `readOnly` (any tool) | `pan-x pan-y pinch-zoom` | the page scrolls; a tap selects |

With Select the browser needs the answer before the drag starts, so the instance hit-tests
at the finger-down and only a touch that lands on something it can drag is taken from
the browser. A tap still selects the shape under it. When the browser cancels a touch
(`pointercancel`) the gesture is cancelled like Escape: no shape, no undo step, the
selection is kept (a polygon being drawn loses only that touch's point). While a polygon's vertices are being edited every touch is the
drawing's, until a press off its vertices and edges ends the edit (that press does not
scroll). The mouse is handled as before. `destroy()` clears the canvas's `touch-action`.

`createDoodl(canvas, { touch: false })` turns touch and pen off, for a host with its
own touch handling: the instance listens to no pointer or touch event and never sets
`touch-action`, so the page scrolls under a finger.

## A smaller doodl

`createDoodl` has everything, and is the one to start with. When the size of your bundle matters and you need less,
`createCoreDoodl` makes a doodl with only the parts you add:

```ts
import { createCoreDoodl, importJSONInto, textHighlighter, touchInput } from "@n-uf/doodl";

const doodl = createCoreDoodl(canvas, {
  initialTool: "rect",
  parts: [touchInput(), textHighlighter({ mergeHighlights: false })],
});
```

Without any part it has the mouse, every shape type, the selection, undo and all methods but `setState` and
`importJSON`. Sizes are gzip, minified, for a bundler that reads the ES module build (`import`): it leaves out what you
do not import. A CommonJS `require("@n-uf/doodl")` gets all of the package whatever you use, about 53 kB.

| | Adds | Costs |
| --- | --- | --- |
| `createCoreDoodl(canvas)` | | 37.0 kB |
| `keyboardInput()` | undo, redo, Delete and Escape on the keyboard | 1.7 kB |
| `touchInput()` | drawing with a finger or a pen, and with `textHighlighter()` marking text with them | 0.6 kB |
| `textHighlighter()` | the `text-highlight` and `text-unhighlight` tools (with the mouse; add `touchInput()` for a finger or a pen) | 5.3 kB |
| `importJSONInto(doodl, text)` | opening saved drawings | 1.0 kB |
| `createDoodl(canvas)` | all of it | 45.1 kB |

- A part adds a way to work on a drawing. It never changes what a drawing shows or saves: a core doodl draws, moves and
  saves text highlights without `textHighlighter()`, and stores the words under a shape drawn over a `textLayer`.
- `textHighlighter()` merges overlapping highlights, also those added with `addShape`. Without it, or with
  `mergeHighlights: false`, each highlight stays as it was given.
- The options `keyboard`, `touch`, `mergeHighlights`, `selectionOptions` and `initialState` belong to `createDoodl`. Here
  the part says it, and `textHighlighter()` takes the two that are its own. Setting one of them, or choosing a
  text-highlight tool without its part, throws an error that names what to add.
- Without `keyboardInput()` or `touchInput()` nothing tells you so: the page keeps its keys and touches.

Saving is `doodl.exportJSON()`, as always. Opening is a function of its own, and does what `importJSON` does, for files
of every earlier release too:

```ts
const { version, dropped } = importJSONInto(doodl, text);
```

## Text search with your own rule: `accept`

`findTextInTextLayer` (and `findTextInTextLayerDetailed`, which also says whether `maxMatches` cut the list) finds a
phrase in a text layer and returns each match with its text, offsets and boxes. Overlapping occurrences come back as
one match covering them all. When what counts as a match is yours to decide (an edge rule, a token rule), pass
`accept`:

```ts
import { findTextInTextLayer, type FindTextAccept } from "@n-uf/doodl";

// Keep an amount glued to letters ("$10" in "US$10"), but not "$10" inside "$100"
const amount: FindTextAccept = (text, start, end) =>
  !/\d/.test(text[start - 1] ?? "") && !/[\p{L}\p{N}]/u.test(text[end] ?? "");

const matches = findTextInTextLayer("$10", textLayer, { scale, accept: amount });
```

- `text` is the page's searched string, the one a match's `text`, `startIndex` and `endIndex` refer to. `start` and
  `end` are UTF-16 offsets into it: `text.slice(start, end)` is the candidate.
- It is asked once per candidate, after `matchMode` and before the candidate can join an overlapping match or have a
  box computed. Return false to drop it; a dropped candidate costs no geometry and never widens a match.
- Accepted candidates that overlap still merge into one match.
- Keep it pure and synchronous. Without it, every result is as before.
- `matchMode: "word"` runs first, so a candidate it drops is never offered. To decide edges yourself, search in
  `"substring"` mode (the default) and put the whole rule in `accept`.

`usePdfFind` (`@n-uf/doodl-react-pdf`) takes the same `accept` and passes it to every page's search.

See the [repository README](../../README.md) for package graph and docs links.
