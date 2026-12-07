# Tests that say the ruled rules (engine stage 0b)

The council ruling on n-uf/doodl#95 (`engine-review-r1-design.md`) changes some of today's rules. Stage 0b
wrote the ruled rule as a test next to every test that pins the old one, so later stages have a target and no
two tests contradict each other.

- `TODAY (retires at stage N)` in a title: the old, today-pinning test. It keeps running (the facade behaves
  that way until stage N) and is deleted in the change that flips its ruled twin.
- `RULED (flips at stage N)`: the ruled test, a `test.fails` (`it.fails`). It fails today on an assertion
  about the ruled rule. The stage that makes it pass turns it into a plain `test` in the same change: a
  `test.fails` that starts passing is red on purpose.
- "Flips at 6" for a facade test means the swap of `createDoodl` onto the document (stage 6b). The stage that
  builds the rule in the document or the binder comes first and is named in the third column.
- Section numbers are the ruling's: 3 keys and Escape, 4 erased text (package B), 8.1 the smaller conflicts,
  13.1 confirmed answers, 14 the eight surprises.

## The list

| # | Test (file, ruled twin) | Old rule (today) | Ruled rule | Section | Built at, flips at |
|---|---|---|---|---|---|
| 1 | `undo-redo.test.ts`: RULED "undo restores the selection from before the step, redo the one after it" (old: "undo and redo clear the selection") | Undo and redo clear the selection and fire `selectionChange` every time | Undo restores the selection from before the step, redo the one after; `selectionChange` only if it changed | 8.1 Undo, 8.2 item 1 | doc has it; flips 6 |
| 2 | `undo-redo.test.ts`: RULED "undo reverts only its own step: a host's setShapes made since stays" (old: "undo puts the snapshot back and overwrites a host's setShapes") | Undo restores a whole-list snapshot and overwrites host edits; redo brings them back | Patches: undo reverts only its own patches; host edits made outside history stay | 8.1 Undo, 13.1 Q6 | flips 6 |
| 3 | `undo-redo.test.ts`: RULED "an importJSON after a step stays when that step is undone" (old: "an importJSON after a step is lost by the undo") | The loaded drawing is lost by the undo | It stays (the step's patch has nothing left to remove) | 8.1 Undo | flips 6 |
| 4 | `undo-redo.test.ts`: RULED "a host edit of another shape's fields after a step survives the undo" (old: "a host edit of a shape's fields ... is reverted") | The host's field edit is reverted | It survives; the step is reverted | 8.1 Undo | flips 6 |
| 5 | `doodl-transform-undo.test.ts`: RULED "undo of a drag restores the selection from before it, redo brings it back". Old test at `:411` ("canUndo and canRedo are false while the pointer is down") stays; its comment "an undo clears the selection" is now marked TODAY | An undo clears the selection; the test re-selects `a` | Undo restores the selection (the re-select becomes a no-op) | 13.1 Q6, 8.1 Undo | flips 6 |
| 6 | `host-api.test.ts`: RULED "setShapes keeps the selection of marks that survive, and drops the rest" (old: "setShapes replaces everything and clears the selection") | `setShapes` clears the selection even for shapes that survive; always fires `selectionChange` | Keeps the selection of surviving marks; `selectionChange` only if it changed; loading a new file keeps nothing (ids differ) | 8.1 setShapes, 8.2 item 2 | doc has it; flips 6 |
| 7 | `host-api.test.ts`: RULED "with a text layer, addShape keeps a rect's non-empty host text, and reads the layer only for an empty or missing one" (old: "addShape replaces a rect's text with what the layer reads") | The layer's text replaces a host's non-empty text; a blank zone makes it "" | Union rule: a non-empty host text is kept; empty or missing is read from the layer | 8.1 Host text on addShape, 8.2 item 4 | page view reads at commit with the union rule at 4; flips 6 |
| 8 | `undo-redo.test.ts`: RULED "adding an untracked shape makes no step, and undo keeps the order of the shapes" (old: "shapes that are not tracked (backdrop) are kept through undo and redo, with an empty step and a changed order") | `addShape` of a backdrop shape pushes an empty step; its undo rebuilds the list untracked-first (z-order changes) | An untracked add records no transaction; undo never rebuilds the list | 14 item 6 | flips 6 |
| 9 | `event-order-ruled.test.ts`: RULED rows "addShape", "removeShape", "deleteSelected", "clearAll", "updateShapes", "setShapes", "setState", "importJSON", "undo and redo", "a drawing with the mouse" (old: the `events.test.ts` table rows, "undo and redo: historyChange, ...", `undo-redo.test.ts` "each undo fires historyChange first ...") | `historyChange` first, then `shapesChange`, `selectionChange`, `stateChange`; `selectionChange` on every undo, redo, load and setShapes | One order: change applied and recorded first, then `shapesChange`, `stateChange`, `selectionChange` (only if it changed), `historyChange` (only if it changed) | 14 items 2 and 3, 8.1 | doc already emits it (pinned by `document/__tests__/ruled-events.test.ts`, passing now); flips 6 |
| 10 | `event-order-ruled.test.ts`: RULED "after a drawing, an undo and a redo every handler sees the final state", "historyChange of an undo fires after the shapes are put back", "canUndo() is true inside shapesChange of a finished drawing" (old: `events.test.ts` "in shapesChange, selectionChange and stateChange the instance already holds the new state (canUndo() not yet)", "historyChange of an undo fires before the shapes are put back") | A handler of `historyChange` sees the old shapes; `canUndo()` is false inside `shapesChange` of a finished drawing | Inside any handler the instance already shows the new state. A per-move `shapesChange` of a drag still sees `canUndo()` false (plain test, passes now) | 14 items 2 and 3 | flips 6 |
| 11 | `event-order-ruled.test.ts`: RULED "a move: no stateChange on a drag move, one at the end", "a resize from a handle: one stateChange" (old: `events.test.ts` "stateChange never fires for a move or a resize") | `stateChange` never fires for a move or a resize | `stateChange` fires once per committed change: once at the release, never per drag move (`shapesChange` stays per move) | 14 item 1, 13.1 Q2 | R2's lazy payload at 2; flips 6 |
| 12 | `event-order-ruled.test.ts`: RULED "a listener that throws does not stop the others ...". `document/__tests__/ruled-events.test.ts`: 2 `it.fails` (old: `events.test.ts` "a listener that throws stops the call ...", `document/__tests__/listener-errors.test.ts` 3 tests, all marked TODAY) | A throwing listener stops later listeners and events (facade) / its error is rethrown to the caller after all events (document) | Each listener on its own; the error is re-thrown asynchronously (`reportError`, `queueMicrotask` fallback); nothing is thrown to the caller, nothing is skipped | 14 item 9 | document at 2, flips 2 (document) and 6 (facade) |
| 13 | `keys.test.ts`: RULED "Escape that leaves vertex editing of a polygon prevents the key's default and keeps the selection" (old: "Escape leaves vertex editing ... still reports false") | The mode is left but the facade reports "not ours" (not prevented) | Level 3 of the Escape table: leaving a view-local mode is an action; the default is prevented; selection kept | 3 Escape level 3, 14 item 5 | binder at 5; flips 6 |
| 14 | `keys.test.ts`: RULED "a real Ctrl+Shift+Z (key "Z") and Cmd+Shift+Z redo; Ctrl+Y with caps lock ("Y") redoes too" (old: "the key is matched as the lower-case letter ...") | Key matched as the lower-case letter: a real Ctrl+Shift+Z reports "Z" and is not a redo | The key list of decision 1.7: Ctrl and Cmd; Z, Shift+Z and Y (see "unclear" below for what is not pinned) | 3 rule 4, stage 3 row | flips 3 |
| 15 | `keys.test.ts`: RULED "after a press on one instance's canvas, a key aimed at the page acts there alone" (the two existing no-press tests stay: with no press every instance in scope acts) | Every instance in scope acts on a key aimed at the page | The binding with the most recent press acts; with no press yet, every in-scope binding acts | 3 "Several bindings on one page" | arbiter at 3; flips 3 |
| 16 | `draw-shapes.test.ts`: RULED "a merged highlight's text is in reading order; with no text layer it is joined that way and marked textStale", and "with a text layer a merged highlight re-reads its text from the merged rects" (old: "overlapping text highlights merge ... [TODAY: retires at stage 7]") | The merged text puts the new highlight's text first ("second first"); no `textStale` | Reading order; with a layer re-read from the merged rects; without one joined in rect order with `textStale: true` if the rects overlapped | 14 item 7, 4 | flips 7 |
| 17 | `text-highlight-erase-ruled.test.ts`: 9 `test.fails` (mid-line erase, a cut word, an erase into the first word twice, one char left, an erase inside a word, a word split over two spans, punctuation next to an erased word (8 cases), the last chars of a CJK sentence, no text layer -> `textStale`). Old: 8 tests and the `test.each` table in `text-highlight-erase.test.ts` marked `[TODAY: retires at stage 7]` | A piece keeps whole words (half-inside test, word snap); a piece with no whole word is removed; punctuation next to an erase is dropped | Char-level: each piece re-reads its text from its own rects in reading order; empty or whitespace-only piece removed; first piece keeps the id, others new ids; no layer: old text and `textStale: true`. Whole words stay for area marks | 4 | flips 7 |

Tests in the same files that agree with both rules stay as they are and run green: erasing a whole word in the
middle, at the start or at the end, across a line break, all of the mark, one undo step, an untouched highlight
keeping its text, Thai and CJK erases that cut between words, the first piece keeping the id (plain test in the
ruled file), a whitespace-only piece removed.

### Old assertions that pin the order or the every-time `selectionChange` without being about it

Not rewritten one by one; the `TODAY` comment is at each, and they go with the flip at stage 6 (the builder
updates the order list; step counts and shapes stay):
`events.test.ts` (the table rows whose order differs), `draw-shapes.test.ts` (`DRAWN` and the two-addShape
list), `select-move-resize-delete.test.ts` (the `log.names()` lists with `historyChange` first),
`host-api.test.ts` (addShape's list, and the old setShapes events), `golden-state.test.ts` ("importJSON reads
it": ruled is `[shapesChange, stateChange]`, the selection does not change), `state-format.test.ts` ("loading
notifies like setShapes": ruled twin added), `undo-redo.test.ts` ("each undo fires historyChange first").

## Rules that need no test change (checked)

- Escape under the surface scope never clears the selection (`doodl-key-guard.test.ts`, `keys.test.ts`): today's
  rule is the ruled one. The root-scope Escape levels (clear the selection inside a root) have no facade test;
  stage 5 writes them with the binder. `document/__tests__/selection.test.ts` and `commands.test.ts` test the
  document's `escape` command (clears the selection after a gesture), which the binder only calls where the
  table allows it; no conflict.
- Hit tolerance in CSS px, host sync during a gesture as its own step (`doodl-update-shapes`,
  `doodl-transform-undo`), `shapesChange` on every drag move, the `doodl.state` envelope, a drag clamped to its
  page (`document/__tests__/gestures.test.ts`), `setMarkerSettings` as the page-wide default: all already as
  ruled.
- Item 8 (a tiny drag still makes a shape) stays pinned as it is (`draw-shapes.test.ts`).

## Tests on `origin/ref/page-aware` (9b2a578) that encode a rule this ruling changed

Not ported. Whoever ports them adjusts them (`git show origin/ref/page-aware:<path>`):

| Test | What it encodes | Ruled instead |
|---|---|---|
| `packages/doodl/src/__tests__/doodl-page-view.test.ts` "a move emits no shapesChange until pointer-up, then exactly one" (and the preview assertions around it) | A standalone `Doodl` emits `shapesChange` at commit only | The facade keeps `shapesChange` on every drag move (8.1, 13.1 Q2). The document's `gesturePreview` part stays |
| `doodl-page-view.test.ts` "Escape with nothing in progress clears the selection" (`key(window, "Escape")`) | Escape on the window clears the selection of a standalone `Doodl` | Surface scope: Escape never clears the selection (3, level 5). Level 4 applies only to a root-scope binding with the key's target inside the root: aim the key at the root |
| `packages/doodl/src/__tests__/page-view-highlight-text.test.ts` "Doodl.addShape merges a highlight without deriving text (stale)" | A host-added merge never re-reads, and is stale | A merge with a text layer re-reads from the merged rects; stale only with no layer and overlapping rects (14 item 7) |
| `packages/doodl/src/document/__tests__/listener-errors.test.ts` (3 tests) | The first listener error is rethrown to the caller | Errors re-thrown asynchronously, nothing thrown (14 item 9); same as develop's file, same edit |
| `packages/doodl/src/__tests__/doodl-harness.ts` `pointer()` (pointer event, then the compatibility mouse event) and the tests that rely on a pointer listener for the mouse | Mouse input through `pointerdown` | Mouse through mouse events, touch and pen through pointer events only when `touch` is on; `touch: false` attaches no pointer listener (13.2). Check `document/__tests__/input-binder.test.ts` "a press on an element nested in the root focuses the root, even when the page stops it" (a `pointerdown` stop) against the binder's press event |
| `packages/doodl/src/shapes/text-highlight/__tests__/highlight-text.test.ts` "subtract re-derives the text ..." and "stale flag" | Re-derive after an erase; stale without a layer | Agree with section 4. To check at the port: guard 1 (an empty or whitespace-only re-read piece is removed, not kept for its width) and the id rule (the first piece keeps the id, the others get new ids from the same generator) |
| `packages/doodl/src/drivers/__tests__/keyboard-driver.test.ts` and `document/__tests__/input-binder.test.ts` key tests | `onCommand` with no return means "always taken"; `keyTarget: "window"` (`host-owns-undo-keys.test.ts` "outside the root, with keyTarget window") | Boolean `onCommand` return, a key is prevented only if its command acted; no window-wide mode (3 rule 2, 3 scopes) |
| `document/__tests__/host-owns-undo-keys.test.ts` | `history: false` leaves undo keys alone, "every spelling" | Agrees with rule 4; add the Shift+Z and caps-lock spellings of the 1.7 key list |

## Where the ruling was unclear to the test writer

1. **`selectionChange` "if it changed".** Section 14 says the order is `... selectionChange (if it changed)`. I read it
   as: never fired when the selection is the same before and after, for undo, redo, `setShapes` and loads too.
   Today it fires every time (`select()` too, which is pinned as it is: "no check that anything changed").
2. **Whether `setShapes`, `setState` and `importJSON` follow the event order.** Section 14 lists "draw, edit,
   delete, undo, redo, host transaction". I treated a host sync as covered.
3. **Whitespace at the edge of a piece after an erase.** Section 4 says "re-reads its text char by char from its
   own rects" but not whether the text is trimmed. The ruled erase tests compare trimmed text.
4. **An untouched highlight in an erase.** The old test says it keeps its stored text. Section 4 does not say
   whether it re-reads; it is kept as it is.
5. **Redo after an undo that kept untracked shapes.** Section 14 item 6 says "undo keeps the z-order" but not where a
   redone add lands; the ruled test asserts only the undo side.
6. **Item 4 of the surprises (Ctrl+Shift+Z).** Section 3 rule 4 lists "Z, Shift+Z and Y" and "a layout where the
   letter is not z" ("match on the key, and fall back to the code only where the platform does"). The ruled test pins
   Shift+Z reporting "Z" and Ctrl+Y with caps lock; the non-Latin layout case is not pinned.
7. **Item 9 without `reportError`.** The `queueMicrotask` fallback is not tested; jsdom has no `reportError`, and
   the ruled tests stub it.
8. **Escape in the document.** `AnnotationDocument.command("escape")` clears the selection after a gesture. Section 3
   puts the scope rule in the binder (and an `escapeClearsSelection` option), not the document. The document tests
   are unchanged; if the rule moves into the document, `commands.test.ts` and `selection.test.ts` need a scope case.
