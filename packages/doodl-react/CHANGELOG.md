# @n-uf/doodl-react

## Unreleased

- New: `TextStyle` and `GENERIC_FONT_FAMILIES`, re-exported from `@n-uf/doodl`. `<Doodl textStyle={…}>` (and the same option of `useDoodl`) sets the font family, size, weight, style, alignment, colour and opacity of new text, applied with the instance's `setTextStyle` at mount and when a field changes; only new text takes it. `useDoodl` also returns `textStyle` and `setTextStyle` and takes `onTextStyleChange`; the `Doodl` ref has `textStyle`, `setTextStyle` and `getTextStyle`. `TextEditor` takes `textAlign` and `opacity`. The PDF components have no text tool and no `textStyle`.
- Change: text made in the inline editor of `<Doodl>` starts from the text style, as the core's text tool does: its colour is the style's `color`, else the drawing fill, and it is opaque and never outlined (before, it took the drawing style's `fillOpacity`, so it could be translucent, and its stroke). The editor renders in the same font, size, weight, style, colour and opacity, times the canvas scale, and its lines are 1.2 em high as on the canvas. Editing placed text with a double-click keeps the text's own font, size and style (before, the edited text came back in the default font and the current drawing style).
- Fix: the double-click that opens the editor on placed text measures it on the canvas, as the core's hit tests do, instead of 0.6 em per character, so it follows the font and the alignment: a click at the visible end of a serif text opens it, and a click past the end of a narrow text does not.
- Fix: loading stored shapes into a page's engine (`PageAnnotationLayer` and `PageAnnotationController`: attach, `setShapes`, `addShape`, a zoom) no longer applies the bounds policy, so a shape whose edge sits on the page edge is not moved. The canvas is `Math.round(page * scale)` pixels, so the engine's limit can be up to `0.5 / scale` page units short of the page (an A4 page is 595.276 wide, and its limit at scale 1 is 595); such a shape was moved on load and saved that way by the next edit. Drawing and editing are still held to the page.
- Fix: `<Doodl width height>` never sized its canvas buffer, which stayed 300×150. The props now size it (times the device pixel ratio) at mount and whenever they change. Without them the component fills its parent and a `ResizeObserver` keeps the buffer at the parent's size. A `setDimensions` call on the instance wins over the auto-sizing and stops it. `width` and `height` are optional on `Doodl`; `useDoodl` takes the same two options plus `sizeRef`. A bare `useDoodl` keeps the canvas's own size (its CSS size, else its `width` and `height` attributes); pass `sizeRef` to follow an element instead. A change of the device pixel ratio re-sizes the buffer at the same CSS size.
- Fix: the buffer is sized before the initial shapes are set, so `initialShapes` past 300×150 are no longer clamped by the bounds policy and saved back that way. When the box has no size yet (hidden), the initial shapes load on the first real size, and loading them does not call `onShapesChange`. A shape added meanwhile is kept: when the initial shapes load they come first, the added ones after (an initial shape whose id is already there is not loaded twice), with one `onShapesChange` for the merge. In that time the hook's `setShapes` and `clear`, and an `importJSON` that loads a file, replace the initial shapes; an `importJSON` that throws (a file from a newer doodl, not JSON) leaves them to load.
- Change: `importJSON` of `useDoodl` and of the `Doodl` ref returns the core's `{ version, dropped }` (the file's version and how many invalid shapes were left out) instead of nothing; it is `undefined` before the instance exists. It still throws what the core throws for a file it refuses.
- Fix: `ref.current.doodl` was `null` after mount until some state changed. The instance is created in a layout effect and the handle reads it through a getter (as `canvas` and `textLayer` now do), so it is live in the parent's first `useEffect`. `useDoodl` also returns `doodlRef`, and its `doodl` is no longer stale after the first commit.
- Fix: `Doodl` and `PageAnnotationLayer` position their boxes with inline styles instead of Tailwind classes (`relative`, `absolute`, `inset-0`), so they work without Tailwind. The `className` and `textLayerClassName` props still apply, for looks only. Inline styles beat an ordinary stylesheet rule, which the classes did not: a host that overrode `position`, `inset` or `overflow` of the text layer (or the canvas or wrapper) with its own rule must now mark that rule `!important` or pass the `textLayerStyle` / `style` props.
- Change: `PageAnnotationLayer` no longer imports `text-layer.css`, which restyled every `.textLayer` on the page. The stylesheet moved to `@n-uf/doodl-react-pdf/styles/text-layer.css`, scoped to `[data-doodl-page]`. `@n-uf/doodl-react/styles/text-layer.css` stays for this release as a deprecated, unchanged global copy for page-layer use without react-pdf, and is removed in the next release.

## 26.11.1 — 2026-11-13

- No changes of its own; follows `@n-uf/doodl` 26.11.1 (whole-word text under marks, better text search).

## 26.11.0 — 2026-11-07

- No changes of its own. The first release published from CI: npmjs through trusted publishing, with provenance, and GitHub Packages. All four doodl packages share the version.

## 26.10.3 — 2026-10-19

- Add `toToolItems(defs?, { only, shortcuts, icons })`, `isDrawTool(id)` and the `ToolItemLike` type: an adapter from doodl's annotation tool definitions to generic toolbar items (structurally compatible with `ToolItem` from `@n-uf/angiospermae`, which doodl does not depend on).
- Add `DRAW_TOOL_ICONS`: default 24×24 stroke icons (`currentColor`, render prop with `{ active, size }`) for every `DrawTool`; the highlighter fills in while active.
- Item tooltips are `"<description> (<KEY>)"` (just the description when the shortcut is overridden away); without a description `tooltip` stays unset so the toolbar's default "Label (K)" applies.
- Add the subpath export `@n-uf/doodl-react/tool-items` (also exported from the root). It is a client module (`"use client"`): call it in client components.
- Change the freehand shortcut in `ANNOTATION_TOOL_DEFINITIONS` from `P` to `F`, matching `TOOL_CONFIGS` in `@n-uf/doodl` (`P` stays polygon).
- Deprecate `useAnnotationShortcuts` and `getToolTooltip` in favor of the generic toolbar's `useToolShortcuts` and `formatToolTooltip`; both keep working unchanged. Note that `useAnnotationShortcuts` only ignores Ctrl/Cmd/Alt combos and typing in input/textarea; it does not skip select or contentEditable targets, IME composition, key repeat or `defaultPrevented` events.

## 26.7.0

- Initial extract from `pdf-n-uf` workspace (`@n-uf/doodl-react`) into standalone `@n-uf/doodl-react`.
