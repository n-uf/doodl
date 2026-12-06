# @n-uf/doodl

## Unreleased

Behaviour changes first.

- Change: touch and pen draw. A finger or a pen drags a rectangle, an ellipse, a polygon, a freehand stroke or a highlight, and moves and resizes a selection, as the mouse does (the primary pointer only: a second finger draws nothing and leaves no half shape). Before, a finger drag on the canvas gave no shape: the browser took it for a scroll and cancelled the pointer, and a touch never produced the mouse events the engine listened to. The mouse is handled exactly as before (the same mouse events, the primary button only); touch and pen use pointer events, and the mouse events a browser sends after a touch or pen press are ignored, so a tap is one gesture.
  - `touch-action` on the canvas, set by the instance from the tool and `readOnly`. Every drawing tool (rectangle, ellipse, polygon, freehand, highlight, text, the text marker) gets `none`: the finger belongs to the drawing, so the page does not scroll under it and a pinch does not zoom. Select, and a `readOnly` instance in any tool, get `pan-x pan-y pinch-zoom`: the page scrolls and zooms under a finger, and the browser's double-tap zoom is off. `destroy()` clears it (a pooled canvas is reused).
  - Select with a finger. The browser reads `touch-action` before a script can change it, so what the finger does is decided at the finger-down, with a hit test. A finger that lands on a resize handle, or on a selected shape that can be moved, is the drawing's: the page does not scroll while it moves. A finger on empty page space, or on a shape that is not selected, is the browser's: the page scrolls, and nothing changes in the drawing, the selection included. A tap (a lift within 10 px of the press) still selects the shape under it, or clears the selection on empty space. While the vertices of a polygon are being edited, every touch is the drawing's until a tap off the polygon ends the edit. A `readOnly` instance never takes a drag: a finger scrolls, a tap selects.
  - A touch or pen gesture that the browser cancels (`pointercancel`: it took the touch for a scroll or a zoom, or the system interrupted) is cancelled like Escape: no shape, no undo step, a moved shape goes back, the selection stays.
  - The Text tool and the text marker work as before: the React text tool takes touch through its own overlay, and the marker selects text through the browser's own text selection, which touch does not change.
  - `MouseDriver` takes the `ownsTouch` option and the `onCancel` callback for this.
  - A pen hovering over the canvas gives no hover highlight (a hover is the mouse's); after a touch or pen press, the mouse's hover resumes with its next move.

- Change: `updateShape(id, updates)` is now `updateShapes([{ id, updates }])`. An unknown id, or an update that changes nothing, makes no undo step and fires no `shapesChange` and no `stateChange` (it always pushed a step and fired both before). An update to a shape that is not tracked (the `transient` preset, say) pushes no step either (it did before). A change of the shape's bounds goes through the bounds policy (it applied none before): a shape moved past the edge is held to the canvas, and `"reject"` keeps it as it was. An update can no longer change the shape's `id` or `type` (an update that named another `id` used to rename the shape).
- Change: a drag with the Select tool that is cancelled puts the shapes back where they were, and adds no undo step. Escape, `setTool` and `setReadOnly` cancel a drag; each fires `shapesChange` and `stateChange` once. Before, the shapes stayed where the pointer last was.
  - While the pointer is down, `undo()` and `redo()` do nothing and `canUndo()` and `canRedo()` are false; Ctrl+Z is left to the page then.
  - `setShapes`, `importJSON` and `setState` during a drag do not end it (a host may call `setShapes` to keep in step, on zoom for example): the changes so far become their own undo step and the drag goes on.
  - A mouse button other than the primary one no longer starts a draw, select or drag gesture.
- Change: saved drawings are converted automatically. Every release opens files saved by earlier releases and refuses a file made by a newer release with a `StateError` ("made by a newer doodl").
- Change: `importJSON`, `setState` and `initialState` read through one reader: they validate, convert, and leave out invalid shapes.
  - `importJSON` returns `{ version, dropped }` and warns when it drops shapes.
  - Hand-built shapes missing `closed`, `fontSize`/`fontFamily`, `text` or `id` are filled in. Geometry is never changed, and loading never applies the bounds policy.
  - `initialState` stays lenient; only a newer version throws.
- Change: `importJSON` and `setState` replace only persisted shapes; temporary shapes stay.
- Change: `getState`, `exportJSON` and `stateChange` leave out temporary shapes and write `format`, `version` and `shapeVersion`.
- Change: `deserializeState`, `deserializeFromObject` and `repairState` follow the same version rules; `serializeState` refuses a newer state; `isValidState` is false for one.
- Change: the instance never swallows keys aimed at the host page. Before, Escape was always cancelled while an instance existed, so a site's dialog or menu could not be closed with it.
  - Escape is cancelled (`preventDefault`) only when it cancelled a gesture in progress (a pointer press, a drag) or a preview (a polygon under way). With nothing to cancel the event is left untouched. Escape does not clear the selection (it never did), so a page's own Escape, such as closing a panel, is not shared with every mounted instance.
  - The keyboard driver acts only on keys aimed at the canvas, the page (`window`, `document`, `body`, `html`) or an element inside the canvas's container (its parent element; when that is `body` or `html`, the canvas alone), or the host of a shadow root that holds the canvas. Keys aimed at any other focused element (a link, a button, a form control, a site's `<dialog>`) get no command and no `preventDefault`. Before, a key was handled wherever focus was, outside text fields. A host that wants Delete, Backspace and Ctrl+Z with focus on a toolbar of its own must put the toolbar inside the canvas's container or call `undo()`, `redo()` and `deleteSelected()` itself.
  - One exception: while a gesture or preview is under way (the pointer is down, a polygon is being drawn), Escape cancels it wherever focus is, unless the focused element is editable. The user is mid-interaction with the drawing, and focus often still sits on the toolbar button they clicked.
  - `isEditableKeyboardTarget` also treats as editable an element with `role` `textbox`, `searchbox` or `combobox` and a custom element with a closed shadow root (the field inside it is out of sight), except the canvas itself and its ancestors (a focusable `<my-board>` around the canvas is the drawing's own, not a field). `isEditableKeyboardTarget` takes the canvas as an optional second argument for that. When the key's target is such a host (a closed component with the canvas and an `<input>` in one root), the element focused inside it is checked instead, so Backspace, Ctrl+Z and Escape typed in that input stay with it. `contenteditable="plaintext-only"` was already editable.
- Change: hit areas and selection handles are a constant size on screen at any `scale`. They were in shape units, so on screen they shrank when zoomed out (a 5-unit tolerance was 0.5 px at 0.1x) and grew when zoomed in. Each is now in CSS pixels, divided by the instance's scale where it is used. There is no API change.
  - Stroke hit tolerance 6 px (was 5 units); the stroke's half width still comes on top, so a thick stroke is hit along its whole width. Resize handles are 9 px drawn (were 8 units) with 5 px of padding around them for the hit, a 19 px box (4 units). Polygon vertex hit 8 px (6), edge hit 8 px (8), vertex handle 8 px.
  - At a scale of about 1 to 1.25, the studio's usual zoom, they look and hit about as before. At other scales they no longer follow the zoom: a handle that used to grow when zoomed in stays one size, in the studio and in the PDF view.
  - The selection outline, its dashes and the handle borders are 1 CSS px wide at any scale too.
  - `DEFAULT_HIT_TOLERANCE` (6) and `HANDLE_HIT_TOLERANCE` (5) in the config are now the single sources for the stroke tolerance and the handle padding (they were unused, at 5 and 4); `DEFAULT_STROKE_TOLERANCE` is `DEFAULT_HIT_TOLERANCE`, and `HANDLE_SIZE`, `VERTEX_HIT_TOLERANCE`, `EDGE_HIT_TOLERANCE` and `VERTEX_HANDLE_SIZE` come from the same file. A caller of `hitTestShape` and its siblings, which take a tolerance in shape units, passes `DEFAULT_HIT_TOLERANCE / scale`. `hitTestHandle` and `getHandlePositions` take the scale as a last argument (default 1); `hitTestHandle`'s tolerance is in CSS pixels.
- Change: the Freehand tool's pointer is a small neutral ring (dark, with a white halo, about 10 px across, its centre where the ink starts, a fixed size; `crosshair` is the fallback) instead of the crosshair. The other drawing tools keep the crosshair. It is `TOOL_CONFIGS.freehand.cursor`.
- Fix: an instance created with an `initialTool` other than Select gets that tool's cursor at once. It was set only when the tool changed, so a canvas made with `initialTool: "freehand"` showed the host's cursor (or none) until the tool was changed.
- New: `createDoodl` takes `keyboard: false`, which attaches no key listener at all (default `true`). A host that turns the shortcuts off then never sees its keys cancelled.
- New: `SHAPE_VERSION`, `validateShapes`, `migrateShapes`.
- New: `createDoodl` takes `minStrokePx` (default 0: nothing changes), a render-only floor. A stroke that scales with the drawing is never drawn thinner than this many CSS pixels on screen, so a thin mark stays visible at a small `scale`. The stored `strokeWidth` and the saved state are not touched, a `screenSpaceStroke` stroke keeps its own width, and hit tests use the drawn width (the floor, when it is larger).
- New: `createDoodl` takes a cap on the device pixel ratio, `maxDevicePixelRatio` in the `rendering` part of its performance config (default: no cap, so nothing changes). The canvas is sized and scaled by it: the buffer uses `min(window.devicePixelRatio, maxDevicePixelRatio)`. A host with a very large canvas lowers it to stay under a browser's canvas size limit; marks get softer, never wrong. The CSS size, pointer input and hit tests are unaffected.
- New methods `setMaxDevicePixelRatio(ratio | undefined)` and `setMinStrokePx(px | undefined)` on the instance change those two options after `createDoodl`, with no new instance: the buffer is resized to the new ratio, or the marks are drawn with the new floor, at once, and the shapes, the selection and the undo history are untouched. A value that is not a positive finite number means no cap (and no floor). A host that follows a changing canvas size (a zoom, a window resize) with a lowered ratio needs no new instance, so it keeps its history.
- New: `hitTestShape`, `isPointInShape`, `findShapesAtPoint` and `findTopmostShapeAtPoint` take an optional last argument `view` (`{ scale, minStrokePx }`), so a stroke is measured as it is drawn.
- Fix: hit testing honours `screenSpaceStroke`. A freehand (and rect, ellipse and polygon) stroke with it set was hit by its stored `strokeWidth` taken as shape units, not by the CSS pixel width it is drawn with. A click on the visible part of a thick stroke that lies across a cell edge of the hit-test index selects it too (the index ignored the stroke's width).
- Fix: `repairState` keeps unknown top-level fields of the state (a `space` a later release writes, say), as `readState` and `serializeState` already did. It dropped them. `getState` and `exportJSON` still write a fresh envelope without them.
- Fix: pointer input clamps to the canvas's logical (CSS pixel) size at a device pixel ratio above 1. The clamp used the physical buffer, so at DPR 2 and 3 a drag could end up to DPR times past the visible edge. It reads the size the canvas was given, so a fractional ratio gives 401, not 400.8, for a 401 px canvas.
  - A key is cancelled (`preventDefault`) only when its command acted, so Backspace and Ctrl+Z on a page with nothing to delete or undo stay with the page.
  - The keyboard guard reads the event's original target (through shadow roots, `select` and `contenteditable`), so typing in those fields is not taken as a drawing command.
  - `KeyboardDriverCallbacks.onCommand` may return `boolean | void`; a callback that returns nothing keeps working.
- Fix: the bounds policy (`boundsPolicy`) uses the canvas's CSS size at a device pixel ratio above 1, in `addShape`, `setShapes` and when a shape is moved or resized. It measured the physical buffer, so at DPR 2 and above a shape past the visible edge was kept. Now `"reject"` drops it and `"constrain"` moves it back to the edge. Loading a saved drawing (`importJSON`, `setState`, `initialState`) never applies the policy.
- Change: text placed with the core's text tool is opaque, and it is no longer outlined by the drawing stroke. It took the drawing style whole, so with the default drawing style new text was 30 % opaque with a 2 px outline. Its colour is still the drawing fill unless a text colour is set.
  - New text also drops the drawing style's `shadow`, `blendMode` and `strokeDash`, and a drawing fill of `"none"` gives black text (it gave invisible text).
- Change: a text shape's hit area, selection outline and bounds use its measured width (the instance measures on its canvas) instead of an estimate of 0.6 em per character, which suited only monospace text. Clicks no longer miss the end of serif or wide text or select empty space past narrow text. Text near the right edge can now be constrained by the bounds policy at its real width, so `setShapes` under `"reject"` can now drop wide text near the edge that it kept before. A text with `maxWidth` is never wider than that. Callers that pass no canvas context keep the estimate.
  - The instance remembers each text shape's measured width until the shape is replaced (`updateShape` makes a new object) or `remeasureText()` is called.
- Fix: `updateShape` keeps the hit-test index and the repaint region in step with the shape's new extent. A shape that grew (a text with a larger `fontSize`, a bigger rect) could not be clicked in the area it newly covered.
- Fix: moving or resizing shapes with the Select tool (and dragging a polygon vertex) is one undo step per drag, so Ctrl+Z, `undo()` and `redo()` work on it. It was not an undo step at all.
  - The step is made when the pointer is released, only if the drag changed a tracked shape: a click, or a drag that never moved, adds none, and a click that never moved no longer fires `shapesChange`. During a drag `shapesChange` fires as before, once per move.
  - Deleting a polygon vertex, and adding one by clicking an edge, are undo steps too.
  - Dragging an untracked shape (the `transient` preset) adds no step and leaves the redo stack alone.
  - A mousedown after a lost mouseup ends the earlier drag as its own step.
- Fix: a text highlight partly erased with the eraser (`text-unhighlight`) keeps whole words. Each piece left reads the words its rects still cover, by the word rule of the area marks (a word is kept when at least half of it is left). Before, the captured text was cut by a width ratio, so pieces read mid-word and overlapped ("mo" and "ostly a ma" after erasing "mostly a"), and a piece trimmed at one edge kept the whole text.
  - A piece that no longer covers a whole word is removed. Still one undo step per erase.
  - A word that lies in two rects of one piece (a selection across two spans) counts its share in both and is read once.
  - A piece loses its `anchor`, as its rects changed (dragging a highlight already does the same).
  - A highlight that began or ended inside a word grows to that whole word once it is partly erased: the word rule applies to the whole text of the piece.
  - Text written without spaces (Chinese, Japanese, Thai, Lao, Khmer, Myanmar) is cut into dictionary words with `Intl.Segmenter`, and the words of one run are joined without spaces; a space in the source stays one. This also holds for `extractTextFromBounds` with `snap: "word"` (area marks). A word after punctuation (，。、・, or any mark beside such text) is a word of its own, and an opening mark (「（“) starts the word after it. Latin text is unchanged, and so is any text where the runtime has no `Intl.Segmenter`. Full-width punctuation (、。，！？：；) is trimmed at the edges like its Latin forms.
  - `ExtractTextOptions` gains `whole`: with `snap: "word"`, only words with at least half inside the area, and no fallback to the words a small area touches.
- Text style for new text, so a host can offer a font family, size and colour for the Text tool:
  - New: `TextStyle`, `DEFAULT_TEXT_TOOL_STYLE`, `GENERIC_FONT_FAMILIES`.
  - `Doodl` gains the option `initialTextStyle`, the methods `getTextStyle()` and `setTextStyle(partial)`, and the event `textStyleChange` (fired only when the style changed; a `fontWeight` outside 1-1000 is ignored). Like `setStyle`, `setTextStyle` affects new text only; change placed text with `updateShape`.
  - The colour is not a new shape field: at creation it becomes the shape's `style.fill`, and `opacity` its `fillOpacity`. Saved drawings are unchanged (`SHAPE_VERSION` stays).
  - The library loads no fonts. Load a web font first (`document.fonts.load`), then call `remeasureText()` on `Doodl` if text that uses it is already placed.
- New: `Doodl.updateShapes(updates)`, taking the existing `ShapeUpdate` (`{ id, updates }`): change several shapes as ONE undo step, with one `shapesChange` and the selection kept. A style bar restyling a selection no longer makes one step per shape.
  - An unknown id is skipped. A call that changes no shape makes no step and fires nothing, and a change to shapes that are not tracked makes no step either.
  - A shape whose bounds the update changes is held to the canvas by the bounds policy (`"reject"` keeps it as it was); an update that only restyles leaves a shape past the edge where it is. The policy runs before the text a geometric shape covers is read, as when drawing.
  - Mid-drag, the drag so far settles as its own step first.
- Optional canvas context for measuring text: `getShapeBounds`, `hitTestShape`, `isPointInShape`, `findShapesAtPoint`, `findTopmostShapeAtPoint`, `enforceShapeBounds`, `applyTransform`, `applyTransformToShapes`, `applyScale` and `getCombinedBounds` take an optional last `ctx` argument; `ShapeModule.getBounds`, `hitTestFill` and `hitTestStroke` receive it; `ControllerContext` has an optional `ctx`.

## 26.11.1 — 2026-11-13

Behaviour changes first. The API changes are additive only.

- **Area marks extract whole words.** Rect, ellipse, polygon and freehand marks no longer cut text mid-word at their edge ("FTWARE DEVELOPMENT" is now "SOFTWARE DEVELOPMENT").
  - A word is taken whole when at least half its width lies inside the mark; otherwise it is left out.
  - A mark that takes no word that way takes the words it touches on the one line it covers. It needs at least half the line height, or its centre on the line, so a mark that only grazes a line takes nothing.
  - Leading and trailing spaces and `: ; , . ! ?`, dashes, bullets and "…" are trimmed. A single leading `-`, `−` or `.` before a digit or letter stays ("−1,250.00", ".NET").
  - Rotated and slanted text reads in text order.
  - Text highlights and regions keep character-precise extraction.
  - New: `extractTextFromBounds(layer, bounds, scale, offset, { snap: "word" })`. The default stays `"char"`. New types `ExtractTextOptions` and `TextSnapMode`.
- **Text search (`findTextInTextLayer`) finds more real occurrences and no duplicates.**
  - The layer text and the query are normalised alike: NFKC (ligatures), NFC/NFD, NBSP and runs of whitespace (including a newline in the query), soft hyphens, zero-width joiners, and Greek final sigma. Match `text`, `startIndex`, `endIndex` and rects still refer to the original layer text.
  - Overlapping occurrences now come back as one match covering the whole run ("aa" in "aaaa" is one match, 0..4), so every character is covered and none is reported twice. Repeated patterns therefore return fewer matches than before.
  - Word mode uses Unicode letters, numbers and marks, so "Whit" no longer matches inside "Whitéman" and "Иван" no longer matches inside "Иванов". Characters of scripts written without spaces (Han, kana, Hangul, Thai and others) count as boundaries. "_" is now a word character, so "std" no longer matches inside "std_".
  - Zero-width space and BOM are word breaks. A soft hyphen at a line wrap joins the word.
  - Spans are joined by a gap relative to the font height, not a fixed 2px, so matches no longer depend on zoom.
  - The default match mode (`"substring"`) and `maxMatches` (50) are unchanged.
  - New: `findTextInTextLayerDetailed(...)` returns `{ matches, truncated }`, where `truncated` says whether `maxMatches` cut the list short. New type `FindTextResult`.

## 26.11.0 — 2026-11-07

- Text highlight works on plain HTML text, not only on PDF text layers; the selection debug logs are gone. (On GitHub Packages since 26.10.4; this is its first npmjs release.)
  - New `SelectionDriverOptions.validateAgainstSpans` (`true | false | "auto"`, default `"auto"`): span validation runs only for PDF.js-style text layers, detected per gesture. PDF behaviour is unchanged.
  - `DragBoundsTracker.setLogging` is deprecated and does nothing (the logs it switched are gone).
- The first release published from CI: npmjs through trusted publishing, with provenance, and GitHub Packages. All four doodl packages share the version.

## 26.7.0

- Initial extract from `pdf-n-uf` workspace (`@n-uf/doodl`) into standalone `@n-uf/doodl`.
