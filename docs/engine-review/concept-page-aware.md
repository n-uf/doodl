# Concept: the page-aware line (one document, thin page views)

## The idea

**One document owns everything a person thinks of as "the document".** An `AnnotationDocument` holds every mark of
a multi-page document, each tagged with its page, and the one selection, tool, style, read-only flag, active page,
the single gesture in progress, one undo history and the events. It has no DOM.

**A page view is thin.** A `PageView` draws one page's marks on one canvas, hit-tests, turns pointer input into
gestures on the document, and runs the drawing and select controllers. Views attach and detach freely (mount,
unmount, zoom, virtualisation, canvas pooling) without touching state or history.

**One input binder per document** listens to keys once, focuses the element that holds all pages (the root) on a
press, and treats a press in the gap between pages as "deselect".

**The standalone engine is a one-page document.** `Doodl` keeps its public API but is now a document with one page
(id `"main"`), one page view on its canvas, and the binder listening on the window. So single-canvas hosts run the
same code as multi-page hosts.

The line was designed as one plan (2026-11-13, approved with every recommended default, questions Q1–Q12, see
decisions.md 1.1), built in stages S0–S8, and then extended with three items a multi-page host asked for: the React
page layer forwarding `selectionOptions`, `history: false` (the host owns undo) and ping effects.

## Terms

- **Document**: the `AnnotationDocument`. **Page**: a registered page id with a size in page units; PDF hosts use
  `String(pageNumber)`.
- **Page units**: the page's own coordinates (PDF points); a view's `scale` is canvas CSS pixels per page unit.
- **Page view**: one page of one document on one canvas.
- **Root**: the element that contains all the pages of a document; the binder's key and focus scope.
- **Outside part**: a part of the root that is not the document's (a side panel inside a viewer wrapper), named by
  a CSS selector; presses and keys there count as outside.
- **Gap area**: the part of the root where a press outside every page clears the selection.
- **Gesture**: owned by the document (a lock: one at a time). A view begins it on a page, shows working copies
  while it runs, and commits it once.
- **Transaction**: one history entry: the patches of one user action (per mark: before and after, or an add, or a
  remove), the selection before and after, the pages touched, an origin, a label and an increasing id.
- **Origin**: who made a change: `"user"`, `"host"`, `"undo"`, `"redo"`, or a caller string.
- **Host sync**: the host replacing a page's marks (`setPageShapes`); no history by default.
- **Active page**: the page of the last press, else of the selection, else set by the host.
- **Group id**: links the marks one action made together (the per-page parts of a text highlight dragged across a
  page break); the marks stay independent.
- **Stale text**: `textStale: true` on a highlight whose rects changed when no text layer was there to re-read its
  text.

## Promised rules

### Undo
1. One history per document, by default one ordered stack (`"document"` mode). Opt-in `"per-page"` mode: undo and
   redo take a page id and revert the latest whole entry touching that page.
2. One user action is one transaction, even across pages: a gesture (on pointer-up), a Delete, a nudge burst
   (entries with the same coalesce key within 800 ms merge), a host's `transact`.
3. Undo reverts only that transaction's patches: host edits made outside history stay. It restores the selection
   from before the action and emits `historyApplied { pageIds }` so the host can scroll to what changed.
4. Only tracked marks get patches, except a person's Delete, which records every mark it removes (`trackAll`), so
   any delete can be undone.
5. History lives in the document, so zoom, view rebuilds, virtualisation and pooling cannot lose it.
6. Undo is refused while a gesture runs and in a read-only document.
7. `amendTransaction(id, patch)` attaches derived changes to the latest entry, so one undo removes both.
8. **`history: false`** (read once, at creation): no entry is ever recorded; the binder leaves Ctrl/Cmd+Z,
   Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y alone (not prevented, not stopped, nothing changed), wherever it listens; every
   member that touches history answers as an empty history and never throws (`undo`, `redo`, the four undo/redo
   commands, `canUndo`, `canRedo`, `undoCount`, `redoCount`, `historyState`, `clearHistory`,
   `amendTransaction`); `historyChange` and `historyApplied` never fire; transactions still get an id on
   `shapesChange` and `change`. Everything else is unchanged. `{ maxEntries: 0 }` is not the same.
9. The standalone `Doodl` has no `history` option; it always keeps one (the host-owns-undo decision, decisions.md
   1.8, covers the document only).

### Keys
1. One key listener per document, made by `bindDocumentInput(doc, root, options)`.
2. `keyTarget: "root"` (default for documents): keys act while focus is inside the root and not in an editable
   field. With nothing focused (the body), keys act only if the last press was inside the root. After a press
   outside the root or in an outside part, keys stay away until the next press inside or keyboard focus entering
   the root.
3. `keyTarget: "window"` (used by the standalone `Doodl`): keys anywhere on the page reach the document, except in
   an editable field (input, textarea, select, contenteditable).
4. Commands: Delete/Backspace delete the selection across pages (a polygon vertex while editing one); Ctrl/Cmd+Z
   undo; Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo; **Escape cancels the gesture if one runs, else clears the
   selection**; with extended keys (default with a root, off on the window) Ctrl/Cmd+A selects all marks of the
   active page and arrows nudge the selection (1 page unit, 10 with Shift), only when there is something to act on,
   so arrows stay with page navigation otherwise.
5. A command returns whether it acted; the binder swallows only a key whose command acted.
6. Tool shortcuts belong to the host; the document exposes `setTool` and `command(...)` for host buttons.

### Selection
1. One selection per document, reported as ids in selection order and grouped by page, with an origin.
2. A plain press on a mark selects only it, on any page; Shift toggles it and keeps the rest, across pages (Q1).
3. A plain press on empty paper of any page, or in the gap area of the root, clears the selection; Shift keeps it.
   Presses outside the root (side panels, toolbars) keep it, so those controls can act on it (Q6).
4. A press on an unselected mark selects it, and a drag from that same press moves it, as one step.
5. A newly drawn mark becomes the selection.
6. A drag moves only the selected marks of the page where it starts (Q1); handles are drawn per page.
7. `select(ids, { mode })` drops ids that are not selectable marks of the document. The selection may hold marks of
   unmounted pages.
8. Host syncs keep the selection for marks that still exist.
9. `locate(id, { ping, select })` asks the host to bring a mark into view; a ping for a page with no view is queued
   and played when one attaches.

### Highlights and text
1. A finished text selection is made into a highlight on its page, as one transaction. A selection that crosses a
   page break makes one highlight per page, each with its own rects and text, sharing a new `groupId`, one undo
   step; nothing is selected after it (Q4, S8).
2. `mergeHighlights` (default true) merges a new highlight with those it touches; `selectionOptions.mergeHighlights`
   joins only the rects of the selection being made (this split was confirmed when the forwarding of
   `selectionOptions` was built: with the engine's merge off and the selection's on, marks stay apart and a fresh
   highlight is one rect per line).
3. **A highlight's text follows its rects.** After an erase, split, move or merge, the text is re-read char by char
   from the remaining rects in reading order when a text layer is there; otherwise the old text is kept and the
   mark gets `textStale: true`. An erase splits at every gap it opens. The first piece keeps the mark's id; the
   others get new ids. A merge keeps the first shape's fields.
4. Text is captured once, at commit, and only for marks a person draws or edits. A host's `addShape`,
   `updateShape` or `setShapes` keeps the text it carries; an empty, not yet rendered text layer never wipes it.
5. Extraction under a mark and text search read the layer through one text map, so a mark's text is found again by
   a search for it. Ellipse, polygon and freehand marks read the words under their own outline.

### Pages
1. Drawing, moving and resizing are clamped to the page where the gesture started, in page units (Q2, Q3). Moving a
   mark to another page is not a drag side effect.
2. An open polygon on one page is finished (3+ points) or dropped when a press lands on another page or the tool
   changes (Q12).
3. During a gesture the view draws working copies; the document emits nothing to the host and records nothing
   until commit. An optional `gesturePreview` event carries live copies.
4. One `shapesChange` per page per commit, with `{ origin, label, transactionId }`, then one `change` per
   transaction. A page that is not mounted is still reported at the document.
5. A page's size is the host's when defined; otherwise the view's canvas size divided by its scale.

### Find and ping
1. Find can take a host test, `accept(text, start, end)`, applied per candidate before overlapping candidates merge
   and before any box. This one does not depend on the engine model: the integration branch already carries it onto
   develop.
2. `ping` takes one id or several, with timing (together, sequence, lead), stagger and order; seven presets; reduced
   motion holds an outline; on a document, each page's marks play as one run on that page's view.
