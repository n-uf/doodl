# @n-uf/doodl-go

## Unreleased

A new studio, "Folio", with a new API. Nothing of the old one is kept under its old name.

- Change: `<DoodleGo />` looks different, has its styles in `@n-uf/doodl-go/styles.css`, which you import, and needs no Tailwind.
- Change: the PDF mode is `pdf={pdfMode()}` from `@n-uf/doodl-go/pdf`, with `@n-uf/doodl-go/pdf.css`. Without it nothing of a PDF package is in your bundle, and the studio has the text mode alone.
- Change: the pdf.js worker is set up when the first file opens and not by an import. `pdfMode({ worker })` says where it comes from.
- Change: `ensurePdfWorker` is async, and gives a `Promise<PdfWorkerResult>`: importing `@n-uf/doodl-go/pdf` loads neither `react-pdf` nor `pdfjs-dist`, so it leaves a worker you have set up alone.
- Change: there is no sample PDF any more. Without a file the PDF mode shows a button to open one, or your `slots.empty`.
- Change: props by their new names: `initialMode` is `defaultMode`, `initialTheme` is `defaultTheme` (now `"system"`), `initialTool` is `defaultTool`, `initialPdfSource` is `defaultPdfSource`, `textLayerContent` is `textContent`, `toolbarExtensions` is `slots.topbarStart`, `hideModeToggle` is `modes={["text"]}` or `modes={["pdf"]}`, and `onShapesChange` is `onDocumentChange`. `initialFitMode` is an option of `pdfMode()`. `initialPdfScale`, `applyInitialFit` and `subtitle` are gone.
- Change: the ref. `importJSON` gives `{ ok, dropped }` or `{ ok, error }` in place of a boolean; `getMode`, `setMode`, `setTool` and the page getters are on `controller`; `prevPage` and `nextPage` are `goToPage`.
- Change: the old blocks, tokens and hooks are gone (`ToolSidebar`, `StyleBar`, `ArrangeBar`, `ShapeExplorer`, `PdfContent`, `themes`, `useKeyboardShortcuts` and the others). See `@n-uf/doodl-go/blocks` and `@n-uf/doodl-go/headless`.
- New: the margins, which list every mark with its words, in reading order or by type, with a line to the selected one; they are a sheet over the page on a phone.
- New: `useStudioController`, `useMarkIndex`, `createMarkIndex`, `useToolProperties` and `useStudioShortcuts` in `./headless`.
- New: `StudioBar`, `ToolRail`, `PropertyStrip`, `TextDesk`, `MarginRail`, `MarginStream`, `MarginCard`, `LeaderLine` and more in `./blocks`.
- New: `DoodleGoSlots`, the prop `slots`: your own title, buttons, menu items, tabs, notes and actions of a mark.
- New: archival inks for the tools. `palettePreset="classic"` has doodl's blue and yellow.
- Fix: clearing or importing several pages is one step of undo.
- Fix: the studio goes by its own size, so it can be in a card, a panel or a phone's frame.

## 27.1.1 — 2026-12-25

No code changes; version bumped in lockstep with @n-uf/doodl 27.1.1.

## 27.1.0 — 2026-12-24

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
- Change: every tool has a cursor of its own, in the colour a new mark gets, in place of the browser's arrow, crosshair and text cursor, on images and on PDF pages (see the `@n-uf/doodl` changelog).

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
