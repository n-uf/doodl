# @n-uf/doodl

Vanilla-first canvas drawing and annotation library.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl is young and still changing. Its API is not final.**
>
> Saved drawings (the `doodl.state` JSON document, `DrawingState`) are converted automatically: every release opens
> files saved by earlier releases, and refuses a file saved by a newer release with a clear message.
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
