# @n-uf/doodl-go

Ready-to-use UI shell for doodl canvas drawing and PDF annotation.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-go is young and still changing. Its components, props and styling are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> props and styles that need changes in your code. It has no file format of its own, but the drawings it shows use the
> JSON of `@n-uf/doodl` and `@n-uf/doodl-react-pdf`, which may change too. Pin an exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl-go/CHANGELOG.md) before you upgrade.

## Install

```bash
pnpm add @n-uf/doodl-go @n-uf/doodl @n-uf/doodl-react @n-uf/doodl-react-pdf react react-dom
```

## The studio

```tsx
import { useRef } from "react";
import { DoodleGo, type DoodleGoRef } from "@n-uf/doodl-go";

export function Studio() {
  const studio = useRef<DoodleGoRef>(null);
  return <DoodleGo ref={studio} initialMode="pdf" initialPdfSource="/contract.pdf" initialTool="text-highlight" />;
}
```

- All tools of `@n-uf/doodl-react`: shapes, line and arrow, freehand and highlighter, text, eraser, and highlight,
  underline, strikeout and squiggly on the page's text.
- Shapes are turned by their handle, or by quarter turns in the bar below, which also changes their order. Each is
  a step of undo, and each page has an undo of its own.
- Highlights are painted with a wavy marker, with a panel for its look. `renderConfig={{}}` paints them as crisp
  boxes, and `renderConfig={{ markupRenderer }}` your own way. Keep the object.
- EXPORT copies the drawing as JSON; SVG and PNG save the marks of the page, without the page under them. The ref has
  `exportJSON`, `importJSON` and `exportPage("svg" | "png")`, and `getDocument()` gives the `DoodlDocument`.

The blocks it is made of (`ToolSidebar`, `StyleBar`, `ArrangeBar`, `PdfContent`, `ShapeExplorer`, `StudioZoomControls`,
...) can be used alone.

## Keyboard shortcuts

`useKeyboardShortcuts` switches tools with single keys (V, R, O, P, L, A, F, H, T, E, M, U:
`TOOL_KEYMAP`). It ignores Ctrl/Cmd/Alt combinations
(so Cmd+R, Cmd+P and Cmd+T keep their browser meaning), key auto-repeat, IME
composition, events already handled (`defaultPrevented`) and typing in inputs,
textareas, selects or contentEditable elements, and calls `preventDefault` only
when a key selects a tool. `resolveToolShortcut(event)` exposes the same check.

For a generic toolbar instead of the built-in shell, see `toToolItems()` in
`@n-uf/doodl-react/tool-items`.
