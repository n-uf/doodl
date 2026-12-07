# Concept: the develop line (the standalone engine)

## The idea

**One engine per canvas.** `Doodl` is a complete, self-contained drawing runtime bound to one canvas element. It
owns everything about that canvas: the shapes, the selection, the tool and styles, the gesture in progress, an
undo history, its own keyboard listener and its own pointer input. A host that shows several surfaces (the pages
of a PDF, an image, a memo) creates one engine per surface and coordinates them itself, if at all.

The line's work since the fork made that engine better at being a good guest on someone else's page:
- it takes touch and pen, not only the mouse;
- it leaves the host page's keys alone and can be told to take none (`keyboard: false`);
- it draws hit areas and handles at a constant size on screen, at any zoom;
- it caps the canvas pixel ratio and floors the stroke width for very large or very small views;
- it offers a text tool with a text style for new text, and an inline editor on PDF pages;
- it makes a drag, a batch update and a text edit one undo step each;
- it reads and writes a versioned saved-state format.

The document model of the fork (one document for many pages) is kept in the source but deliberately out of the
public API, "until the model joins the entry with its first consumer".

## Terms

- **Instance**: one `Doodl` on one canvas. In the PDF layer, one instance per page.
- **Tracked shape**: a shape whose behaviour says it enters history (user marks). Untracked shapes (search
  matches, backdrops, transient marks) never do.
- **Persisted / temporary shape**: persisted shapes are saved (`getState`, `exportJSON`); temporary ones
  (`persisted: false`, for example search highlights) stay on the canvas across loads but are never saved.
- **Step**: one undo entry, a snapshot of all tracked shapes taken before an action.
- **Gesture**: a pointer press and what follows until release (draw, move, resize, vertex drag), or a polygon
  under way (a preview).
- **Surface scope**: the elements whose keys the instance may take: the canvas, its container (the canvas's parent
  element, unless that is the page body), the page itself (window, document, body, html), and the host of a
  shadow root that holds the canvas.
- **Text layer**: a DOM element with the page's selectable text (PDF.js's text layer), used by the highlight tool
  and to read the words under a mark.
- **Text style**: the font family, size, weight, style, alignment, colour and opacity used for new text only.

## Promised rules

### Undo
1. Each instance has its own history: a stack of snapshots of its tracked shapes.
2. A user action is one step: drawing a mark, deleting, a whole drag (move, resize, vertex drag), adding or
   deleting a polygon vertex, `updateShapes` (several shapes), a text edit in the inline editor.
3. A step is made only if the action changed a tracked shape. A click, or a drag that never moved, makes none.
4. While the pointer is down, `undo()` and `redo()` do nothing and `canUndo()`/`canRedo()` are false; the undo
   key is then left to the page.
5. Undo puts the snapshot back as the instance's tracked shapes. Untracked shapes stay. The selection is cleared.
   Anything the host set with `setShapes` after the snapshot is overwritten by it.
6. Host syncs (`setShapes`, `setState`, `importJSON`, `initialState`) make no step. A sync during a drag settles
   the drag's changes so far as their own step; the drag goes on.
7. A cancelled drag (Escape, tool change, read-only) puts the shapes back and makes no step.
8. `clearHistory()` empties the stack. There is no way to create an instance without a history; a host that keeps
   its own undo turns the keys off (`keyboard: false`) and clears the history when it needs to (doodl-notes does).

### Keys
1. Default on: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z and Ctrl+Y redo, Delete and Backspace delete the selection (or a
   polygon vertex while editing one), Escape cancels.
2. `keyboard: false` attaches no key listener at all: the instance never sees a key and never cancels one.
3. The instance acts only on keys aimed at its surface scope. A key aimed at a host's link, button, form control or
   dialog gets no command and no `preventDefault`.
4. Never inside an editable field: input, textarea, select, contenteditable (also plaintext-only), roles textbox,
   searchbox and combobox, and a custom element with a closed shadow root (except the canvas's own ancestors);
   inside such a closed host, the element focused within it is checked.
5. A key's default is prevented only when its command acted. Backspace with nothing selected, Ctrl+Z with nothing to
   undo, stay with the page.
6. **Escape cancels a gesture or a preview** (a pointer press, a drag, a polygon under way), wherever focus is,
   unless focus is in an editable field. **Escape never clears the selection**: every mounted instance hears the
   key, and the page's own Escape (close a panel) must not deselect marks everywhere.
7. Each instance listens on the window with its own listener. With focus on the page body, every instance on the
   page is in scope.

### Selection
1. One selection per instance. A plain press on a mark selects it; Shift toggles; a press on empty space clears.
2. `select(ids)`, `selectAll()`, `deselectAll()`; `selectionChange(ids)`.
3. `setShapes` clears the selection.
4. A host that shows several instances has several selections; nothing links them.

### Highlights and text
1. The highlight tool turns a finished browser text selection into one text-highlight mark: rects in canvas
   units, the selected text, an optional anchor.
2. `mergeHighlights` (default true) merges a new highlight with the highlights it overlaps. `selectionOptions` is
   passed to the text selection driver; its own `mergeHighlights` joins only the rects of the selection being made.
3. A geometric mark (rect, ellipse, polygon, freehand) added over a text layer stores the words under it, read as
   whole words. A host `addShape` does this too.
4. **A partly erased highlight keeps whole words.** Each piece left reads the whole words its rects still cover,
   by the word rule of the area marks (a word counts when at least half of it is inside). A piece with no whole
   word is removed. The first surviving piece keeps the mark's id; the others get new ids. The pieces lose their
   anchor. Without a text layer each piece keeps the old text. Scripts written without spaces are cut into
   dictionary words.

### Pages
1. A page is a host concept. The React page layer creates one controller, and so one engine, per page, in page
   units (the engine scales by `scale`).
2. Per page: its own selection, history and keys. A zoom or size change resizes the canvas in place and keeps the
   page's selection and history; another page size, `enabled`, `usePool`, `maxDevicePixelRatio` or `minStrokePx`
   changes make a new engine.
3. The PDF viewer reports `onHistoryChange` per page ("single mode": the page shown).
4. A text selection cannot become one mark across pages; the page-1 part only.

### Input and display
1. Mouse: primary button only. Touch and pen through pointer events, primary pointer only; `touch-action` set by
   tool (drawing tools take the finger; Select and read-only let the page scroll, a tap selects). `touch: false`
   turns touch and pen off entirely.
2. Hit tolerance, handles and vertex hits are CSS pixels, divided by the scale where used, so constant on screen.
3. `minStrokePx` is a display floor for strokes; `maxDevicePixelRatio` caps the canvas buffer. Both can change on a
   live instance without losing selection or history.
4. Pointer input and the bounds policy use the canvas's CSS size, not its device-pixel buffer.

### Saved state
1. `getState` and `exportJSON` write a `doodl.state` document with `format`, `version` and `shapeVersion`, persisted
   shapes only.
2. `importJSON`, `setState` and `initialState` read through one reader: earlier versions are converted, invalid
   shapes dropped (and counted), a newer version is refused with `StateError`. Loading never applies the bounds
   policy and keeps temporary shapes.
