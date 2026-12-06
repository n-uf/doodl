# @n-uf/doodl-react

React bindings for `@n-uf/doodl`.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-react is young and still changing. Its API and the saved-drawing JSON (the `DrawingState` of
> `@n-uf/doodl` and the per-page `SerializedPageAnnotations`) are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved drawings that need converting. Pin an exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl-react/CHANGELOG.md) before you upgrade. If you
> need a stable drawing canvas, use [Excalidraw](https://github.com/excalidraw/excalidraw).

## Install

```bash
pnpm add @n-uf/doodl-react @n-uf/doodl react react-dom
```

## Toolbar items

`toToolItems()` maps doodl's annotation tool definitions to generic toolbar items
(`ToolItemLike`, a structural twin of the `ToolItem` used by generic toolbar kits),
with a default stroke icon for each tool (`DRAW_TOOL_ICONS`). `isDrawTool()`
narrows a toolbar id back to a doodl `DrawTool`.

```tsx
import { ToolToolbar } from "@n-uf/harbuz";
import { isDrawTool, toToolItems } from "@n-uf/doodl-react/tool-items";

<ToolToolbar items={toToolItems()} activeId={tool} onChange={(id) => isDrawTool(id) && setTool(id)} />
```

`ToolToolbar` comes from `@n-uf/harbuz`; doodl does not depend on it (or on any
toolbar kit), the item shapes simply match. Any toolbar that renders
`{ id, label, icon, tooltip, shortcut, group }` items works.

Options: `toToolItems(defs?, { only, shortcuts, icons })`. `defs` defaults to
`ANNOTATION_TOOL_DEFINITIONS`, which is a subset of doodl's tools (select,
text highlight, text unhighlight, rectangle, freehand; ellipse, polygon,
highlight and text are left out, pass your own `defs` to show them);
`only` keeps a subset (definition order);
`shortcuts` and `icons` override per tool; `icons: false` drops icons. Icons are
render props `({ active, size }) => ReactNode` on a 24×24 viewBox drawn with
`currentColor`; the highlighter icon fills in while active.

Tooltips are `"<description> (<KEY>)"`, for example "Freehand drawing (F)", or
just the description when a `shortcuts` override removes the key. A definition
without a description gets no `tooltip`, so the toolbar's default "Label (K)"
applies.

`@n-uf/doodl-react/tool-items` is a client module (its build carries
`"use client"`, like the rest of doodl-react): call `toToolItems()` in client
components.

The adapter is also exported from the package root. `useAnnotationShortcuts` and
`getToolTooltip` are deprecated in favor of the generic toolbar's
`useToolShortcuts` and `formatToolTooltip` (from `@n-uf/angiospermae`).
`useAnnotationShortcuts` keeps its original, weaker ignore rules (Ctrl/Cmd/Alt
combos and input/textarea only).

## Shortcuts

Shortcut keys follow `TOOL_CONFIGS` in `@n-uf/doodl`: V select, R rectangle,
O ellipse, P polygon, F freehand, H highlight, T text, M text highlight,
U text unhighlight.

## Undo kept by the host

The document from `useAnnotationDocument` keeps one undo history, and
`useAnnotationDocumentRoot` binds Ctrl/Cmd+Z to undo and Ctrl/Cmd+Shift+Z or
Ctrl/Cmd+Y to redo. A host that keeps its own undo passes `history: false`:

```tsx
const doc = useAnnotationDocument({ tool, shapes, onShapesChange, history: false });
const rootRef = useAnnotationDocumentRoot(doc);
```

The document then keeps no history, `onHistoryChange` never fires, and the
undo and redo keys reach the host's own listeners untouched. The controller
facade's `undo()`, `redo()`, `canUndo()` and `canRedo()` return false. The
option is read once, when the document is made (like `pages`); a document
passed as `document` keeps the history it was made with. `AnnotationDocumentProvider`
takes the same option. See the `@n-uf/doodl` README for the full list.
