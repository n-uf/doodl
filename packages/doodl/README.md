# @n-uf/doodl

Vanilla-first canvas drawing and annotation library.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl is young and still changing. Its API and the saved-drawing JSON (the `DrawingState` document and its
> `version` field) are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved drawings that need converting. Pin an exact version and read the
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

## Ping: point at a shape

`doodl.ping(idOrIds, options?)` draws a short effect over one shape, or over several, to show the user where
something is (a search hit, a located mark). The effect is on the canvas only and leaves no shape behind. It does
nothing when `enablePing` is `false`.

```ts
doodl.ping("shape-1"); // the default "ping" comet
doodl.ping("shape-1", { type: "ring", duration: 1500, color: [0, 107, 125] });
doodl.ping(hitIds, { type: "halo", timing: "sequence" }); // every hit, one after another
```

### Presets (`type`)

| `type` | What it draws | Default duration |
| --- | --- | --- |
| `"ping"` | A comet runs 1.5 laps round the border, its tail collapsing into the head. The default. | 1200 ms |
| `"locateFlash"` | A 7 px outline shrinks to 2 px and fades (the old console locate flash). Default colour `[122, 165, 248]`. | 1100 ms |
| `"pulse"` | A thin outline grows from 3 to 13 px and fades, with a light glow. | 900 ms |
| `"ring"` | A square outline draws itself clockwise from the top left corner, holds, then fades. | 1200 ms |
| `"halo"` | A soft halo grows out from the shape's edge (2 to 16 px) and fades, once. Fills and glows with `fill`. | 1200 ms |
| `"spotlight"` | The canvas dims around the shapes while a thin outline holds on each. One dim at a time, however many shapes or calls are playing, never one per shape. | 1200 ms |
| `"sweep"` | A bar under the shape runs left to right, holds, then fades (an underline sweep). | 1200 ms |

Default colour is `[59, 130, 246]` (except `locateFlash`). Your own effects go in with
`registerActivationAnimation(name, renderer, layer?)`: `renderer(ctx, { t, x, y, width, height, color, fill, scale })`
draws one shape at progress `t` (0 to 1); the optional `layer(ctx, { level, elapsed, width, height, scale, shapes })` draws at most once per
frame per type, under the shapes, for every shape of that type still playing, whichever call started it (the
spotlight's dim is one). A layer has its own fade `level` (0 to 1) per type: it rises over 180 ms while any
shape of the type is playing and falls over 360 ms when none is, whatever the lengths of the calls. Scale your drawing
by it: it never jumps when calls join, and clearing the pings or removing every shape fades it out at once.

### Options

| Option | Meaning |
| --- | --- |
| `type` | A preset above, or a name you registered. Default: the `defaultActivationAnimation` option of `createDoodl`, else `"ping"`. |
| `duration` | Milliseconds, any positive number. With several shapes it is each shape's own run. |
| `color` | `[r, g, b]` for strokes. |
| `fill` | `[r, g, b]` for tints and glows (`"halo"`). Falls back to `color`. |
| `timing` | Several ids only. `"together"` (default): all start at once. `"sequence"`: one after another, `stagger` ms apart. `"lead"`: the first gets the full effect, the others a quieter one (a still outline at low alpha, no motion), all at once. |
| `stagger` | Milliseconds between shapes for `"sequence"`. Default 150. |
| `order` | Several ids only. `"reading"` (default): by shape bounds, top to bottom, then left to right (tops within 6 units share a line). `"given"`: the order of the ids you passed. |
| `reducedMotion` | `true` holds a solid outline for the duration (1200 ms without `duration`) instead of any motion: no comet, dim or stagger. When omitted it follows `prefers-reduced-motion` at the time of the call. |

Ids that name no shape are skipped, and an id listed twice plays once. Pinging a shape again restarts its effect.

## Undo kept by the host: `history: false`

A page-aware document (`createAnnotationDocument`) keeps one undo history, and its key binder (`bindDocumentInput`)
turns Ctrl/Cmd+Z into undo and Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y into redo. A host that keeps its own undo passes
`history: false`:

```ts
const doc = createAnnotationDocument({ pages, history: false });
bindDocumentInput(doc, rootElement);
// Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y now reach your own key listeners
```

- The document records no entry, for any gesture, commit, command or host sync.
- The undo and redo keys are left alone wherever the binder listens: not prevented, not stopped, nothing changed.
- `undo()`, `redo()`, the undo and redo commands, `canUndo()`, `canRedo()`, `undoCount`, `redoCount`,
  `historyState()`, `clearHistory()` and `amendTransaction()` answer as an empty history and never throw;
  `historyChange` and `historyApplied` never fire. Write derived marks with `transact` instead of `amendTransaction`.
- Everything else (marks, selection, gestures, the other keys, their events) behaves as with a history.
- The option is read once, when the document is made. Left out, or an options object (`mode`, `maxEntries`,
  `coalesceMs`), the history is as before. `{ maxEntries: 0 }` is not the same: it keeps one entry and the keys.

The key driver takes the same switch for code that uses it directly: `new KeyboardDriver(callbacks, { history: false })`.
In React, pass `history: false` to `useAnnotationDocument` or `AnnotationDocumentProvider` (`@n-uf/doodl-react`).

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
