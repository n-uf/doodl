# @n-uf/doodl-go

## 27.1.0 (unreleased)

For version 2 of `@n-uf/doodl` (see its changelog, and those of `@n-uf/doodl-react` and `@n-uf/doodl-react-pdf`).

- Change: highlights keep their wavy marker here, now by `renderConfig`, which defaults to `{ markupRenderer: organicMarker() }`. `renderConfig={{}}` paints crisp boxes, as the other packages do.
- Change: `ZoomControls` is `StudioZoomControls`, `ZoomControlsProps` is `StudioZoomControlsProps`, and the type `ToolDef` is `StudioToolDef`, whose `key` is optional.
- Change: `PdfViewMode` is that of `@n-uf/doodl-react-pdf`: `"exploded"` is `"scroll"`. `usePdfAnnotations` is the hook of that package, exported from here as well.
- Change: `PdfContent` takes a `doc` in place of `annotations`, `tool`, `style` and their callbacks. `PageAnnotationsMap` is `PdfPageShapes` of `@n-uf/doodl-react-pdf`.
- Change: `onShapesChange` is called with the shapes of the page that changed. `exportJSON` of the ref gives the core's saved state in PDF mode too, and it can be imported.
- Change: the drawing of a mode stays when you change to the other one. Clearing can be undone. Each tool keeps the style you gave it.
- Fix: the keys that turn a PDF's pages leave the arrows to a selected shape.
- New: `ArrangeBar`: the order of the selected shapes, and quarter turns, each a step of undo.
- New: tools for lines, arrows, a freehand marker, the eraser, and underline, strikeout and squiggly on text. The tools are two in a row.
- New buttons save a page's marks as SVG and PNG. The ref has `exportPage` for that, and `importJSON` and `getDocument`.
- New: `getToolStyle`.

## Unreleased

- Change: every tool has a cursor of its own, in the colour a new mark gets, in place of the browser's arrow, crosshair and text cursor, on images and on PDF pages (see the `@n-uf/doodl` changelog). To keep the old ones, set them on `TOOL_CONFIGS` of `@n-uf/doodl` before the first render, for example `TOOL_CONFIGS.rect.cursor = "crosshair"`.

## 26.12.1 — 2026-12-23

- No changes of its own; follows `@n-uf/doodl` 26.12.1 (freehand strokes are clicked along the curve you see, the text marker works on large type in a PDF).

## 26.12.0 — 2026-12-14

- Change: the optional peer ranges are now `pdfjs-dist` `^5.0.0 || ^6.0.0` and `react-pdf` `^10.0.0 || ^11.0.0`, as in `@n-uf/doodl-react-pdf` (see its changelog). Nothing changes for an app on `react-pdf` 10 and `pdfjs-dist` 5.
- Fix `PdfContent` on `react-pdf` 11: the document now asks for its own loading and error behaviour (`suspense={false}`), as `react-pdf` 11 suspends by default. A PDF that fails to open shows "Failed to load PDF" again instead of reaching the host app's Error Boundary, and a page change no longer swaps the document for "Loading PDF...". No change on `react-pdf` 10.

## 26.11.1 — 2026-11-13

- No changes of its own; follows `@n-uf/doodl` 26.11.1.

## 26.11.0 — 2026-11-07

- No changes of its own. The first release published from CI: npmjs through trusted publishing, with provenance, and GitHub Packages. All four doodl packages share the version.

## 26.10.3 — 2026-10-19

- Fix `useKeyboardShortcuts`: Ctrl/Cmd/Alt combinations (for example Cmd+R, Cmd+P, Cmd+T) no longer switch tools; key auto-repeat, IME composition, already-handled events and typing in input, textarea, select or contentEditable elements are ignored; `preventDefault` is called only when a key selects a tool.
- Add `resolveToolShortcut(event, keymap?)`, the pure check behind the hook, and `isEditableKeyEvent(event)`.
- Fix PDF page navigation keys (arrows, Page Up/Down, Home/End) being captured while typing in a select or contentEditable element (also inside shadow roots).

## 26.7.0

- Initial extract from `pdf-n-uf` workspace (`@n-uf/doodl-go`) into standalone `@n-uf/doodl-go`.
