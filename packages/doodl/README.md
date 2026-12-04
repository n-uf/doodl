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

See the [repository README](../../README.md) for package graph and docs links.
