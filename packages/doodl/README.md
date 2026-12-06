# @n-uf/doodl

Vanilla-first canvas drawing and annotation library.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl is young and still changing. Its API is not final.**
>
> Saved drawings (the `doodl.state` JSON document, `DrawingState`) are converted automatically: every release opens
> files saved by earlier releases, and refuses a file saved by a newer release with a `StateError` ("made by a newer
> doodl"). The entry points that read a saved drawing, and so convert it, are `importJSON`, `setState`, the
> `initialState` option, `deserializeState` / `deserializeFromObject` and `repairState`. Shapes in a file that are not
> valid are left out and counted (`importJSON` returns `{ version, dropped }`).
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
selection is kept. While a polygon's vertices are being edited every touch is the
drawing's, until a press off its vertices and edges ends the edit (that press does not
scroll). The mouse is handled as before. `destroy()` clears the canvas's `touch-action`.

`createDoodl(canvas, { touch: false })` turns touch and pen off, for a host with its
own touch handling: the instance listens to no pointer or touch event and never sets
`touch-action`, so the page scrolls under a finger.

See the [repository README](../../README.md) for package graph and docs links.
