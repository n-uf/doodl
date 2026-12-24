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
- **The rows that flip at 6 have flipped** (stage 6b, the last section): the RULED tests have plain titles, the old
  ones are deleted. Rows 16 and 17 wait for stage 7.
- Section numbers are the ruling's: 3 keys and Escape, 4 erased text (package B), 8.1 the smaller conflicts,
  13.1 confirmed answers, 14 the eight surprises.

## The list

| # | Test (file, ruled twin) | Old rule (today) | Ruled rule | Section | Built at, flips at |
|---|---|---|---|---|---|
| 1 | `undo-redo.test.ts`: RULED "undo restores the selection from before the step, redo the one after it" (old: "undo and redo clear the selection") | Undo and redo clear the selection and fire `selectionChange` every time | Undo restores the selection from before the step, redo the one after; `selectionChange` only if the ordered list of selected ids differs (15 item 1) | 8.1 Undo, 8.2 item 1 | doc has it; flips 6 |
| 2 | `undo-redo.test.ts`: RULED "undo reverts only its own step: a host's setShapes made since stays" (old: "undo puts the snapshot back and overwrites a host's setShapes") | Undo restores a whole-list snapshot and overwrites host edits; redo brings them back | Patches: undo reverts only its own patches; host edits made outside history stay | 8.1 Undo, 13.1 Q6 | flips 6 |
| 3 | `undo-redo.test.ts`: RULED "an importJSON after a step stays when that step is undone" (old: "an importJSON after a step is lost by the undo") | The loaded drawing is lost by the undo | It stays (the step's patch has nothing left to remove) | 8.1 Undo | flips 6 |
| 4 | `undo-redo.test.ts`: RULED "a host edit of another shape's fields after a step survives the undo" (old: "a host edit of a shape's fields ... is reverted") | The host's field edit is reverted | It survives; the step is reverted | 8.1 Undo | flips 6 |
| 5 | `doodl-transform-undo.test.ts`: RULED "undo of a drag restores the selection from before it, redo brings it back". Old test at `:411` ("canUndo and canRedo are false while the pointer is down") stays; its comment "an undo clears the selection" is now marked TODAY | An undo clears the selection; the test re-selects `a` | Undo restores the selection (the re-select becomes a no-op) | 13.1 Q6, 8.1 Undo | flips 6 |
| 6 | `host-api.test.ts`: RULED "setShapes keeps the selection of marks that survive, and drops the rest" (old: "setShapes replaces everything and clears the selection") | `setShapes` clears the selection even for shapes that survive; always fires `selectionChange` | Keeps the selection of surviving marks; `selectionChange` only if the selected ids changed; a `setShapes` structurally equal to what is there fires nothing (15 item 2); loading a new file keeps nothing (ids differ) | 8.1 setShapes, 8.2 item 2 | doc has it; flips 6 |
| 7 | `host-api.test.ts`: RULED "with a text layer, addShape keeps a rect's non-empty host text, and reads the layer only for an empty or missing one" (old: "addShape replaces a rect's text with what the layer reads") | The layer's text replaces a host's non-empty text; a blank zone makes it "" | Union rule: a non-empty host text is kept; empty or missing is read from the layer | 8.1 Host text on addShape, 8.2 item 4 | page view reads at commit with the union rule: built at 4 (`readShapeText`, `page-view-text.test.ts`); flips 6 |
| 8 | `undo-redo.test.ts`: RULED "adding an untracked shape makes no step, and undo keeps the order of the shapes" (old: "shapes that are not tracked (backdrop) are kept through undo and redo, with an empty step and a changed order") | `addShape` of a backdrop shape pushes an empty step; its undo rebuilds the list untracked-first (z-order changes) | An untracked add records no transaction; undo never rebuilds the list; the untracked shape stays in place through undo and redo; for tracked marks a redone add and an undone removal go back to the index their patch recorded, clamped to the list's length (second RULED test in `undo-redo.test.ts`; `ruled-events.test.ts` pins it in the document, passing now) | 14 item 6, 15 item 4 | flips 6 |
| 9 | `event-order-ruled.test.ts`: RULED rows "addShape", "removeShape", "deleteSelected", "clearAll", "updateShapes", "setShapes", "setState", "importJSON", "undo and redo", "a drawing with the mouse" (old: the `events.test.ts` table rows, "undo and redo: historyChange, ...", `undo-redo.test.ts` "each undo fires historyChange first ...") | `historyChange` first, then `shapesChange`, `selectionChange`, `stateChange`; `selectionChange` on every undo, redo, load and setShapes | One order: change applied and recorded first, then `shapesChange`, `stateChange`, `selectionChange` (only if the ordered list of selected ids differs), `historyChange` (whenever the history itself changed: recorded, undone, redone, coalesced, cleared, dropped at the limit; so a second draw in a row fires it). Also covers `setShapes`, `setState`, `importJSON`, `initialState`, `setPageShapes`; host syncs and loads fire no `historyChange` unless they clear it, and a structurally equal sync or load fires nothing (test "an equal setShapes, setState or importJSON fires nothing"; changelog: "`setShapes` with unchanged shapes no longer fires change events", "`selectionChange` no longer fires when the selection did not change") | 14 items 2 and 3, 8.1, 15 items 1 and 2 | doc already emits it (pinned by `document/__tests__/ruled-events.test.ts`, passing now); flips 6 |
| 10 | `event-order-ruled.test.ts`: RULED "after a drawing, an undo and a redo every handler sees the final state", "historyChange of an undo fires after the shapes are put back", "canUndo() is true inside shapesChange of a finished drawing" (old: `events.test.ts` "in shapesChange, selectionChange and stateChange the instance already holds the new state (canUndo() not yet)", "historyChange of an undo fires before the shapes are put back") | A handler of `historyChange` sees the old shapes; `canUndo()` is false inside `shapesChange` of a finished drawing | Inside any handler the instance already shows the new state. A per-move `shapesChange` of a drag still sees `canUndo()` false (plain test, passes now) | 14 items 2 and 3 | flips 6 |
| 11 | `event-order-ruled.test.ts`: RULED "a move: no stateChange on a drag move, one at the end", "a resize from a handle: one stateChange" (old: `events.test.ts` "stateChange never fires for a move or a resize") | `stateChange` never fires for a move or a resize | `stateChange` fires once per committed change: once at the release, never per drag move (`shapesChange` stays per move) | 14 item 1, 13.1 Q2 | R2's lazy payload at 2; flips 6 |
| 12 | `event-order-ruled.test.ts`: RULED "a listener that throws does not stop the others ...". `document/__tests__/ruled-events.test.ts`: 2 `it.fails` (old: `events.test.ts` "a listener that throws stops the call ...", `document/__tests__/listener-errors.test.ts` 3 tests, all marked TODAY) | A throwing listener stops later listeners and events (facade) / its error is rethrown to the caller after all events (document) | Each listener on its own; the error is re-thrown asynchronously (`reportError(e)` where it exists, else `queueMicrotask(() => { throw e; })`, each tested); nothing is thrown to the caller, nothing is skipped, every error is reported (not only the first) | 14 item 9, 15 item 6 | document at 2, flips 2 (document) and 6 (facade) |
| 13 | `keys.test.ts`: RULED "Escape that leaves vertex editing of a polygon prevents the key's default and keeps the selection" (old: "Escape leaves vertex editing ... still reports false") | The mode is left but the facade reports "not ours" (not prevented) | Level 3 of the Escape table: leaving a view-local mode is an action; the default is prevented; selection kept | 3 Escape level 3, 14 item 5 | binder built at 5 and pinned there (`document/__tests__/input-binder.test.ts`, "level 3": plain test, passes); the facade test flips 6 |
| 14 | `keys.test.ts`: RULED "a real Ctrl+Shift+Z (key "Z") and Cmd+Shift+Z redo; Ctrl+Y with caps lock ("Y") redoes too" (also Ctrl+Z with caps lock). New `drivers/__tests__/key-matcher-ruled.test.ts`: the council's table at the driver, 12 cases (the table's 7 plus 5 extras) x Ctrl and Cmd, with and without `history: false` (old: "the key is matched as the lower-case letter ...", deleted; `keyboard-driver-extended.test.ts` "Ctrl+Shift+Z ('Z') and Caps Lock Ctrl+Z ('Z') do nothing, as on develop" turned into the ruled behaviour). **Flipped at stage 3: plain tests.** | Key matched as the lower-case letter: "Z"/"Y" match nothing, a non-ASCII letter is never matched; `history: false` does not exist yet | One matcher for the keys and for what `history: false` lets pass: an ASCII-letter `event.key` matches case-insensitively; a non-ASCII letter ("я", "н") falls back to `event.code`; a non-letter (Dvorak ";") never falls back; with `history: false` every case is untouched (not prevented, no command) | 3 rule 4 as replaced by 15 item 5 | built and flipped at 3 (the driver, with `history?: boolean` and the `accept` filter; the facade's `history?: false` option arrives at 6a) |
| 15 | `keys.test.ts`: RULED "after a press on one instance's canvas, a key aimed at the page acts there alone" (the two existing no-press tests stay: with no press every instance in scope acts). Also `doodl-react/src/__browser__/multipage/`: `cross-page-selection` A2 and `undo-across-pages` A3 (`it.fails` until stage 3). The wrapped A2 and A3 in `doodl-react/src/__browser__/two-page.browser.test.tsx` (they wrapped "only page 2 acts" in `expect(...).toThrow`) were removed at stage 3, since the plain tests above say the same. **Flipped at stage 3: the facade test, A2 and A3 are plain tests** (the facade test dispatches a `pointerdown` before the mouse press, as a browser does) | Every instance in scope acts on a key aimed at the page | The binding with the most recent press acts; with no press yet, every in-scope binding acts | 3 "Several bindings on one page" | built and flipped at 3 (`drivers/__tests__/keyboard-driver-arbiter.test.ts` pins the rest) |
| 16 | `draw-shapes.test.ts`: RULED "a merged highlight's text is in reading order; with no text layer it is joined that way and marked textStale", and "with a text layer a merged highlight re-reads its text from the merged rects" (old: "overlapping text highlights merge ... [TODAY: retires at stage 7]") | The merged text puts the new highlight's text first ("second first"); no `textStale` | Reading order; with a layer re-read from the merged rects; without one joined in rect order with `textStale: true` if the rects overlapped. The RULED tests also check the merged id, the joined rects and one undo step per `addShape`; the TODAY test is rewritten at stage 7 (not deleted) because it alone checks "apart they stay two" | 14 item 7, 4 | flips 7 |
| 17 | `text-highlight-erase-ruled.test.ts`: 9 `test.fails` (mid-line erase, a cut word, an erase into the first word twice, one char left, an erase inside a word, a word split over two spans, punctuation next to an erased word (8 cases), the last chars of a CJK sentence, no text layer -> `textStale`). Old: 8 tests and the `test.each` table in `text-highlight-erase.test.ts` marked `[TODAY: retires at stage 7]` | A piece keeps whole words (half-inside test, word snap); a piece with no whole word is removed; punctuation next to an erase is dropped | Char-level: each piece re-reads its text from its own rects in reading order, trimmed at both ends with inner whitespace kept (15 item 3); empty or whitespace-only piece removed; first piece keeps the id, others new ids; no layer: old text and `textStale: true`; only marks whose rects changed are re-read (an untouched highlight, a host's text included, is never re-read: plain test). Whole words stay for area marks. NOTE: this file drives the erase through the old `Doodl` class and its private `_applyTextUnhighlight`, as `text-highlight-erase.test.ts` does; stage 6b deletes that class, so the stage 6 change ports `setup()` and `erase()` in both files to the public API. A plain guard test ("Doodl has _applyTextUnhighlight") goes red when the helper is gone, so a crash cannot count as the ruled failure of a `test.fails` | 4, 15 item 3 | flips 7 |
| 18 | `select-move-resize-delete.test.ts`: RULED "select, selectAll and deselectAll fire selectionChange only when the ordered id list changes" (old: "TODAY: each fires selectionChange with the ids, every time"). The `events.test.ts` rows "select", "selectAll" and "deselectAll" run on a drawing with no selection, so only "deselectAll" (an empty list to an empty list) pins the old rule there and goes with the flip | The facade's `select()`, `selectAll()` and `deselectAll()` fire `selectionChange` on every call, even for the same ids | Only when the ordered id list changes (the same ids in another order is a change); same rule as every other change (15 item 1, 16.1 item 7) | 15 item 1, 16.1 item 7 | flips 6 |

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
  stage 5 wrote them with the binder (`document/__tests__/input-binder.test.ts`, one test per level).
  `document/__tests__/selection.test.ts` and `commands.test.ts` test the
  document's `escape` command (clears the selection after a gesture), which the binder only calls where the
  table allows it; no conflict.
- Hit tolerance in CSS px, host sync during a gesture as its own step (`doodl-update-shapes`,
  `doodl-transform-undo`), `shapesChange` on every drag move, the `doodl.state` envelope, a drag clamped to its
  page (`document/__tests__/gestures.test.ts`), `setMarkerSettings` as the page-wide default: all already as
  ruled. (Corrected at 6b: the host sync was not. `doodl-update-shapes` had a host update of a shape the drag does not
  hold cut the drag in two; section 16 item 3 leaves such a drag alone. See stage 6b.)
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
| `packages/doodl/src/drivers/__tests__/keyboard-driver.test.ts` and `document/__tests__/input-binder.test.ts` key tests | `onCommand` with no return means "always taken"; `keyTarget: "window"` (`host-owns-undo-keys.test.ts` "outside the root, with keyTarget window") | `onCommand` returns `true` or nothing (`undefined`): the key's default is prevented; `false`: it is left to the page (16.1 item 9: develop's "a void handler still prevents" test stays, and `key-matcher-ruled.test.ts` has the three cases as plain tests); no window-wide mode (3 scopes) |
| `document/__tests__/host-owns-undo-keys.test.ts` | `history: false` leaves undo keys alone, "every spelling" | Agrees with rule 4; add the Shift+Z and caps-lock spellings of the 1.7 key list |

## Readings confirmed by section 15

The seven readings I flagged in the first round, as section 15 answered them. The tests follow the answers.

1. **`selectionChange` fires only if the ordered selected-id list differs** (undo, redo, host syncs and loads
   included). Tests: `event-order-ruled.test.ts`, `state-format.test.ts` (ruled twin), `ruled-events.test.ts`.
2. **Host syncs follow the event order, an equal sync or load fires nothing, and a host sync records no history.**
   Tests: `host-api.test.ts` (equal `setShapes` is now `[]`), `state-format.test.ts`, `ruled-events.test.ts`.
   `host-api.test.ts:37` and `state-format.test.ts:376` were checked against this and updated.
3. **A piece's text is trimmed at both ends.** `text-highlight-erase-ruled.test.ts` compares the text as it is
   (no test-side trimming); a whitespace-only piece is removed.
4. **An untouched highlight is never re-read** and keeps its host text (plain test, agrees with today).
5. **Undo and redo put a mark back at the index its patch recorded, clamped to the list's length; an untracked add
   stays where it is.** Tests: `undo-redo.test.ts` (facade, `test.fails`), `ruled-events.test.ts` (document, plain).
6. **The key matcher:** an ASCII-letter `event.key` matches case-insensitively; a non-ASCII letter falls back to
   `event.code`; a non-letter never does. `history: false` leaves every spelling untouched. Tests:
   `drivers/__tests__/key-matcher-ruled.test.ts` (driver level, flipped at stage 3), `keys.test.ts` (facade).
7. **Listener errors:** every error is reported, through `reportError`, else a `queueMicrotask` re-throw. Both paths
   are tested (`event-order-ruled.test.ts`, `ruled-events.test.ts`).
8. **Escape scope lives in the binder;** the document's `command("escape")` stays unscoped (no document test change).

## Readings confirmed by section 16.1

The four points that were still open after section 15:

7. **`select()`, `selectAll()` and `deselectAll()` fire `selectionChange` only when the ordered id list changes.**
   Row 18: a TODAY/RULED pair in `select-move-resize-delete.test.ts`, flips at stage 6.
8. **The driver option is `history?: boolean`, default `true`.** `key-matcher-ruled.test.ts` is right as written.
9. **A void `onCommand` return still prevents the default.** `true` and `undefined` prevent; `false` leaves the key to
   the page. Develop's driver test stays; the conflict flag is removed and `key-matcher-ruled.test.ts` has the three
   cases (plain tests, they pass today).
10. **The index a redo or an undone removal uses is the index in the full page list, clamped.** The tests already
    assume this (`undo-redo.test.ts`, `ruled-events.test.ts`).

## Where the ruling is still unclear to the test writer

Nothing open from stage 0b. Choices the stage 3 builder made where the spec left room (the hub may overrule any):

1. **A press is a `pointerdown` on the driver's `surface`** (the canvas, or the shadow host that holds it when the
   press is retargeted to it). It is heard by one capture-phase listener on `window`. Mouse, touch and pen all send
   `pointerdown`, so touch needs no separate rule. A press inside the surface's container but not on the surface
   (a toolbar button) does not count. Tests that press with bare `mousedown` events (the facade harness's `down`)
   do not mark anything; `keys.test.ts` dispatches a `pointerdown` first, as a browser does.
2. **Only a driver with a press target joins the arbiter:** `pressTarget ?? surface` (the page-aware side's
   request, built after the first review; `pressTarget` is for the stage 5 binder's root, and unlike `surface` it
   changes neither the scope nor the editable rule). A driver with neither (the driver on its own, or one with only
   an `accept`) has no element a press could mark, so it neither competes nor is silenced; it hears every key in
   its `accept` scope, as before. Pinned: a press on the surface's container, off the canvas, marks nothing; a driver
   created after a press starts unpressed (0), not at the current count.
3. **"In scope of more than one driver" is each driver's own scope** (its `accept`, default the surface check, and
   not disabled). A driver acts unless another driver in scope of this very key was pressed more recently than it.
   So a key aimed at one canvas stays that instance's alone, whoever was pressed last elsewhere.
4. **Escape while `isBusy()` says a gesture is under way skips the arbiter** (as it already skips the scope check):
   a gesture belongs to its driver even if another instance was pressed since.
5. **The scope filter is named `accept`** (the page-aware line's name), takes a `KeyboardEvent`, and replaces the
   surface check as a whole; the busy-Escape exception and the editable-field rule still apply around it. It is
   applied on key down only (the page-aware driver also applied it to key up; develop's modifier tracking is
   unscoped, and stays so).
6. **The matcher's non-ASCII fallback is any Unicode letter (`\p{L}`)**, so Greek, Hebrew and CJK layouts fall back
   to `event.code` too, not only Cyrillic. **It is skipped while Alt is held** (review fix; extends the table of
   section 15 item 5): on Windows AltGr reports Ctrl and Alt together, and Polish AltGr+Z (key "ż", code KeyZ) and
   AltGr+Shift+Z ("Ż") give no command and are not prevented, with and without `history: false`
   (`key-matcher-ruled.test.ts`). The ASCII path ignores Alt, as before.
7. **`two-page.browser.test.tsx`'s A2 and A3 are deleted, not unwrapped**: their plain twins in `multipage/` run
   the same steps. The brief's path `multipage/two-page.browser.test.tsx` is `__browser__/two-page.browser.test.tsx`.
8. **One press gets one number** (review fix): drivers hit by the same press (two canvases in one closed shadow host,
   where the press is retargeted to the host, or nested surfaces) tie, and all act, as on develop. Pinned in
   `keyboard-driver-arbiter.test.ts`.

## Stage 4: the page view (engine stage 4)

`src/page-view.ts` is `page-view.ts` of `origin/ref/page-aware` put on develop's input and display, with its tests
(`page-view.test.ts` is the port of the page-aware `doodl-page-view.test.ts`; the rest is new:
`page-view-display.test.ts`, `-input.test.ts`, `-settle.test.ts`, `-text.test.ts`, `-internal.test.ts`). It is
internal (not on the entry, `api.txt` unchanged, not in the createDoodl bundle). No `it.fails` of the unit suites is
marked for stage 4; the ones that are (the multi-page browser tests) were flipped:

| Test | Flipped to plain `it` at stage 4 |
|---|---|
| `doodl-react/src/__browser__/multipage/cross-page-selection`: "A1: drawing a rect on each page leaves exactly one mark selected, the last one", "clicking a mark on page 1 selects only it ...", "select on page 1, then on page 2 ...", "a Shift-pick on the other page ..." | yes: two page views of one document |
| `multipage/gesture-lock`: "a press on page 2 while a draw is under way on page 1 starts nothing" | yes: the document's lock |
| `doodl-react/src/__browser__/two-page.browser.test.tsx`: wrapped "A1" | removed (its fixture is one engine per page, which stays the bug it repro'd); the plain A1 above says the same |

Still `it.fails` at stage 4, on purpose (all flipped at stage 5, see the stage 5 section below): the gap click ("a click in the gap outside every page clears the selection"), and in
`undo-across-pages` the cross-page undo order, Shift-select then Delete, unmount page 1 then Ctrl+Z, "a press on a
page moves focus into the document root" and "keys do not reach the document after a press outside the root". They
flip at the later of stage 4 and 5 (the binder), and the adapter keeps `undo-across-pages` on the per-page engines
(`mountMultiPage(initial, { engine: "pages" })`) until stage 5: with stage 3's bare key driver on the root they would
flip without the focus and scope rules the binder adds. The `multipage/text-cross-page` harness stays per page until 7.

Not ported (the stage that owns them):

- The page-aware package B cases (erased text re-read char by char, `textStale`): stage 7. The view applies develop's
  text rules for a highlight merge and an erase (`mergeWithExistingHighlights`, `subtractFromExistingHighlights`).
- The ping port (timing, stagger, order, reduced motion): stage 9. The view has the three built-in presets.
- Mouse through `pointerdown` ("for every pointer type"): not ported, ruling 13.2. `doodl-page-view.test.ts` cases
  built on the page-aware harness's `pointer()` use mouse events, or pointer events with `pointerType` touch or pen.
- `pointerId` is no longer passed to `beginGesture` (develop's input has no pointer capture to hand over); the field
  itself is dropped at stage 5 (choice 15 there).
- A touch the browser cancels during an open polygon dropped the polygon at stage 4, as develop does (the page-aware
  view kept it); stage 5 keeps it (choice 14 there).
- Develop's "a press selects, the next press drags" replaces the page-aware "a press on a mark moves it", for parity
  with `createDoodl`. Page-aware cases that pinned the old rule are rewritten, not ported as they were. The owner
  ruled on it after the page-aware review of stage 4 asked (2026-12-07, "Keep two presses"): it holds for the view and
  for the facade at stage 6, for mouse, pen and touch alike.
- The page-aware cases that test the document's own rules are not ported, since stage 2 covers them
  (`document/__tests__`): Escape clears the selection, undo restores the selection, undo reverts only its own
  action, no internal page tag on output shapes, selection events on a host sync.

Choices made where the spec was open (the hub may overrule any):

1. **Select presses become document-wide selection rules in the view.** Develop's `SelectController` answers with
   `setSelection` for its page only (the page-aware `selectionClick` action does not exist on develop). The view turns it
   into the document's rules: Shift toggles the mark under the pointer in the whole selection, a press on a mark
   replaces the selection, a press on bare paper clears it, wherever the selected marks are. A press that engages a
   handle, a drag or vertex editing leaves the selection alone and only makes this page the active one.
2. **The seamless drag is a `SelectController` subclass in the view, `ResumableSelectController.resumeDrag`.** The
   controller's state (`_state`, `_context`, `_resetTransform`, and the `ActiveTransform` and `SelectState` types) is
   `protected`/exported, no new method on it, so the createDoodl bundle is unchanged (33,296 B). On a settle with the
   pointer down it rebuilds a move or resize from the marks as the host left them, with the start point at the
   pointer's last position (what the document saw at the settle), so nothing jumps; a vertex drag refreshes its
   vertex, original points and working shapes. Per ruling 16 item 2, if any dragged mark is gone after the sync
   (or the polygon, or its vertex), the drag ends there: no step, nothing brought back, and a removed polygon also
   leaves vertex editing (no dangling id). A mark that is still there but no longer editable is skipped and the
   rest go on. (First built as "the marks that remain go on"; changed after review.) The members are tagged
   `@internal` on `SelectController`.
3. **Only a Select drag resumes.** A draw under way is not settled by a host sync (the document keeps it), so there is
   nothing to resume; a settle during a polygon, a freehand stroke or a text-highlight drag is not a case. Escape, a
   tool change and another page's press still end the view's gesture and drop its work.
4. **Listener ownership at touch.** `ownsTouch` (develop's `MouseDriver` option) is given only when `touch` is on; with
   Select it asks the select controller whether the touch lands on a handle, a selected mark or the vertices being
   edited (`grabsPoint`), so a finger on bare paper or an unselected mark scrolls the page.
5. **Page size.** A view syncs its page size from the canvas (`size / scale`) into the document only when the
   document does not know the page yet; `syncPageSize` forces either way. The pointer is clamped to the page the
   document holds, which may be larger or smaller than the canvas.
6. **Hit tests and the spatial index.** The index is keyed on the page's version, the scale and `minStrokePx` (the
   stroke padding depends on both) and rebuilt when any changes; hit areas are `DEFAULT_HIT_TOLERANCE` CSS pixels.
7. **Text read at commit.** For a draw, a move and a resize, with a layer, never on a pointer move. A move or a
   resize re-reads only when the geometry changed. `readShapeText(shape, before?)` is public on the view for the
   facade's `addShape` at the swap.
8. **Text tool.** `getText` (optional hook) gives the text at the press; with none, `window.prompt`. A null or empty
   answer places nothing and records nothing. The style is the document's text style, read at the press.
9. **Keys.** Views listen to no key. `handleKey("Escape")` is for the binder: it leaves vertex editing and says
   whether it did (RULED row 13). For key-driven browser harnesses, `mountOnDocument` binds stage 3's driver to the
   root, default scope, `document.command`; the undo history file stays on the per-page engines, see above.
10. **Frames on demand (develop's P) is not done.** The view uses `RenderDriver`'s frame loop as it is (it polls the
    render flag each animation frame); making it on demand touches the driver's loop and its callers, which is not
    small. Left for the facade swap.
11. **Changelog.** None: stage 4 changes no public behaviour (the view is internal).

(Eleven choices in all. After review the view also takes one document-wide gesture lock into a Select press: while
another page's gesture is under way, a Select press here starts nothing and leaves the selection alone.)

## Stage 5: one binding per document (engine stage 5)

`src/document/input-binder.ts` (`bindDocumentInput(doc, root, options)`) is the page-aware binder's behaviour on
develop's stage 3 key driver, with its tests (`document/__tests__/input-binder.test.ts`: the page-aware file's cases
ported, plus one test per Escape level, scopes, the press target, `escapeClearsSelection`). It is internal (not on
the entry, `api.txt` unchanged, not in the createDoodl bundle: 33,354 B, as before). The changes outside it are in the
view: `PageView.isBusy()` (`@internal`: a press, a gesture, a preview or a drag running), vertex editing that ends with
its polygon's selection (choice 13), and a cancelled touch that keeps an open polygon (choice 14); and `pointerId` is
gone from the gesture types (choice 15). The view's key contract has its own unit tests
(`__tests__/page-view-keys.test.ts`).

Flipped to plain `it` at stage 5 (all in `doodl-react/src/__browser__/multipage/`; the adapter now binds the root with
`bindDocumentInput` and its `engine` option is gone):

| Test | Why it flips here |
|---|---|
| `cross-page-selection`: "a click in the gap outside every page clears the selection" | the binder's gap click (the selection it clears is the document's, stage 4) |
| `undo-across-pages`: "undo order across pages: the move, then the page 2 rect, then the page 1 rect, one step per key; redo walks back" | the root's keys reach the one document |
| `undo-across-pages`: "Shift-select a mark on each page, Delete removes both, one Ctrl+Z restores both" | same |
| `undo-across-pages`: "unmount page 1, Ctrl+Z: the document undoes the page 1 rect, the host hears page 1, remounted it shows the result" | the document outlives the view; the root takes the key |
| `undo-across-pages`: "a press on a page moves focus into the document root" | the binder focuses the root on a press |
| `undo-across-pages`: "keys do not reach the document after a press outside the root with nothing focused" | the binder's last-press rule |

`text-cross-page` stays on the per-page layers until 7 (its `it.fails` are stage 7's).

Changelog (for stage 10's "behaviour changes first"):

- **Escape that leaves polygon vertex editing now prevents the key's default** (section 14.2 item 5, section 3 level 3).
  Visible at stage 6 (the facade runs on the binder); the facade test of row 13 flips there.
- **Escape during a vertex drag now cancels the drag** (the view's `cancel()`: the polygon goes back, no step, vertex
  editing is over); before, the view left vertex editing and the drag went on until the pointer lifted. Section 3
  level 2 comes before level 3. Visible at stage 6 as well, where the facade's own Escape in a vertex drag changes
  with it (stage 6 to check what `createDoodl` does there today).

Choices made where the spec was open (the hub may overrule any):

1. **Key routing.** `onCommand` returns a boolean, so the default is prevented only when the command acted
   (rule 2). Delete: read-only gives `false`; each view's `handleKey("Delete")` first; then `doc.command("delete")`.
   Undo and redo: `doc.command`. Escape: the table below. Extended keys: `doc.command("selectAll")` and
   `{ nudge }`, on for the root scope, off for the surface scope.
2. **`scope` with no root.** `scope: "root"` is the default when a root is given, `"surface"` when it is not (and
   `"root"` with no root throws). The surface scope is develop's rule: with the `surface` option (3), for that
   canvas; without it, applied to the canvases of the document's views, asked at key time (so views that come and
   go are followed): a key aimed at a canvas, its container, the page itself (window, document, body, html) or a
   shadow host that holds one. With neither a surface nor a view only the page itself counts. A root given with
   `scope: "surface"` counts too (keys aimed inside it, outside any `outside` part) but takes no focus and gets no
   `tabindex`; gap clicks still work there.
3. **The arbiter and the `surface` option.** With a root the binding passes `pressTarget` = the root (and `surface` =
   the root, for the editable-field rule), so a press anywhere on the root marks it most recent. With no root, the
   internal option `surface?: Element` (the facade's canvas) is both the driver's `surface` and `pressTarget`, and
   the scope check is `isKeyboardEventInScope(event, surface)`: develop's canvas rule unchanged. So a press on the
   surface (not its container; section 19) marks the binding, only the most recently pressed of several in scope
   acts, and a canvas inside a closed shadow host gets keys aimed at the host (a closed host that holds the surface
   is not a hidden field). A no-root binding with no `surface` option is not in the arbiter and hears every key in
   its scope; stage 6 passes the canvas.
4. **Level 4 needs the key's target.** The driver's `onCommand` carries no event. The binder reads the target in its
   `accept` hook (the driver calls it first on every key down, then `onCommand`), so the driver is unchanged and the
   createDoodl bundle with it. It is the retargeted `event.target`, the one the scope check and `inDocumentPart` use
   (`composedPath()[0]` is not inside the root for a key from an open shadow root within it). Under a root scope a clear needs the target inside the root's document part (not an
   `outside` part, not BODY or the window): after a press inside, with focus nowhere, Escape on BODY clears nothing and
   is not prevented.
5. **`escapeClearsSelection`** replaces the scope's default of levels 4 and 5: `true` with the surface scope clears the
   selection on any in-scope Escape that nothing else used; `false` with the root scope never clears. With `true` in a
   root scope the target rule above still holds.
6. **What "busy" is (level 2).** The document has a gesture (a press-drag of marks or of a vertex, a draw, a polygon
   under way) or a view says `isBusy()` (also a text-selection drag, through its preview: develop's
   `_gestureInProgress`). Escape then skips the scope check and the arbiter, as the driver does for `isBusy`, cancels
   every busy view (`view.cancel()`: the press, the controllers, the preview, its gesture) and, if the document still
   holds a gesture, `doc.command("escape")`. The key is prevented. Only busy views are cancelled, so another view's
   vertex editing stays.
7. **Level 3 is vertex editing only.** The ruling lists the inline text editor as view-local too, but the text tool's
   input is the host's `getText` hook or `window.prompt` (an editable field: level 1), so the view has no mode of its
   own to close.
8. **A text-selection drag** loses its preview on Escape (as on develop), but the page's own `SelectionDriver` is not
   cancelled and still ends at the pointer-up, as on develop. The document-wide text driver is stage 7's.
9. **Read-only.** Escape cancels what runs and clears the selection (clearing is not an edit); Delete is left to the page.
10. **Gap click and focus use `pointerdown`** (capture, on the root), which the binder owns whatever the views listen to:
    mouse, touch and pen all send it, and it is also what the arbiter hears. `touch: false` still means the views attach
    no pointer listener; the binder's is not a view's.
11. **`undo-across-pages` "undo order" test:** it first clicks the page 1 mark to select it, then drags it. Develop's
    rule, kept by stage 4, is that a press on a mark selects it and the next press drags; the page-aware S0 test drags at
    once. The assertions are unchanged.
12. **Keys go to the views of the active page only** (`doc.activePageId`: the page of the last press, or of a
    programmatic selection). View-local work (a vertex delete, leaving vertex editing) is on that page. Escape's
    level 2 is not filtered: any busy view is cancelled.
13. **A view's vertex editing ends with its polygon** (the page-aware review of stage 4, item A).
    The view listens to `selectionChange` and `shapesChange` and leaves vertex editing when the edited polygon is
    no longer selected or no longer on its page (a press on a mark of another page, a host select, an undo, a host
    sync), and invalidates. A Shift-selection that keeps the polygon selected on its page keeps the mode.
    **Changed in the stage 5 follow-ups (page-aware review of stage 5, item 1):** the view also listens to
    `activePageChange` and leaves the mode when the document's active page is no longer the view's page (a
    Shift-press on a mark of another page, `setActivePage`, `null`). The polygon may still be selected: keys are
    offered only to the views of the active page (choice 12), so a mode left behind could not be left with Escape
    and a Delete would remove the whole polygon unseen. Coming back to the page does not bring the mode back.
14. **A touch the browser cancels during an open polygon** (`pointercancel`) no longer drops the polygon: the view
    only ends the press (`_endPress`), so the clicks so far stay and the next tap goes on. Any other cancelled press is
    dropped as before. This reverses the stage 4 "Not ported" line about the page-aware view; develop's `createDoodl`
    still drops the polygon, which stage 6 has to decide (the facade runs on the view then).
15. **`GestureInfo.pointerId` is dropped** (from `GestureOptions`, `GestureInfo`, the gesture lock and
    `DocumentGesture`'s session). Nothing ever passed it: develop's input has no pointer capture to hand over and the
    binder never reads it. Passing the press's id through would have meant plumbing it from the touch input and the
    mouse driver into the view's callbacks.
16. **Each view runs its own render loop until stage 6.** The view uses `RenderDriver`'s frame loop, which polls its
    render flag every animation frame whether or not anything changed (RULED stage 4, choice 10: frames on demand come
    with the facade swap). A host should therefore mount only the pages that are visible, and destroy a view when its
    page scrolls away (the document keeps the marks and the history).

## Stage 6a: the facade on the document (engine stage 6a)

`src/doodl-next.ts` (`createDoodlNext(canvas, options)`, class `DoodlNext implements DoodlApi`) is the whole `Doodl`
API on one `AnnotationDocument` (page `"main"`), one `PageView` and one surface binding (`bindDocumentInput(doc,
null, { scope: "surface", surface: canvas })`; none with `keyboard: false`). It sits next to the old class: internal,
not on the entry, `api.txt` unchanged (311 names), the createDoodl bundle stays the old class. Stage 6b swaps
`createDoodl` itself.

The parity suite runs on both engines (vitest projects `doodl` and `doodl-next`, see the README). Every
`RULED (flips at stage 6)` test is green on the facade and still `test.fails` on the old class; every
`TODAY (retires at stage 6)` test is skipped on the facade (`legacyOnly`) and retires with the old class at 6b. Where
a plain test pins an event list or an index that the ruled order changes, `byEngine(today, ruled)` gives both: in
`events.test.ts` (12), `undo-redo.test.ts` (15, most for the owner's polygon rule), `select-move-resize-delete.test.ts`
(8), `draw-shapes.test.ts` (5), `host-api.test.ts` (2), `golden-state.test.ts`, `keys.test.ts` and
`press-hook-and-options.test.ts` (1 each).

| Flipped on the facade | File |
|---|---|
| the ruled event order of every operation (the table's rows), an equal sync fires nothing, a second `addShape` fires `historyChange` again, undo and redo order, a drawing's order, handlers see the final state (`canUndo()` included), a move and a resize fire one `stateChange` at the release, a throwing listener does not stop the others (re-thrown asynchronously, each in its own microtask with no `reportError`) | `event-order-ruled.test.ts` |
| `setShapes` keeps the selection of surviving marks; `addShape` keeps a rect's non-empty host text with a text layer | `host-api.test.ts` |
| Escape that leaves polygon vertex editing prevents the key's default | `keys.test.ts` |
| `select`, `selectAll`, `deselectAll` fire `selectionChange` only when the ids change | `select-move-resize-delete.test.ts` |
| undo restores the selection; undo reverts only its own step (host `setShapes`, `importJSON`, a host edit of another shape survive); an untracked add makes no step; a redone add goes back to its recorded index | `undo-redo.test.ts` |

The createDoodl bundle (the old class) grows from 33,354 B (stage 5) to 33,485 B (budget 33,500 B, 15 B left): the
press hook (its error reporting, the dropped press, the touch heard only when the view takes it) and frames on
demand. `selectionClick` is not in it: the page view's own select controller adds it (`SelectController` is
develop's), and the render driver's two one-line loop methods were folded into the constructor and `destroy`.
Measured as if flipped (createDoodl on the facade, as `api-report.mjs` measures it) it is 46,863 B with no trace of
the old class; doodl-notes' embed.js is 82,333 B today and 95,286 B flipped (budget 100,000 B). Any core change
before 6b that reaches the old class has 15 B. The owner chose (2026-12-07) to make the code the one-page
`createDoodl` cannot reach removable from its bundle before 6b, then to set its budget at 44,500 B: a slug of its own
after 6a, not taken on here.

New options (only `onBeforePress` is on the public `DoodlOptions` type):

- **`onBeforePress(event, point)`**, both engines: called at every primary press (mouse button 0, or a touch or pen
  `pointerdown` when `touch` is on) before the instance reads it, with the point in shape units. A tool set or a
  selection made in it applies to this very press; `preventDefault` does not stop the press; `destroy` in it ends
  the press; a throw in it is reported and drops that press. A touch the page may scroll reaches it only at its tap
  (item 4 below). Under a root binding it cannot keep the focus (item 3 below). doodl-notes' `draw-session.ts` uses
  it in place of its capture listener on the canvas (`notes-listener-order.test.ts` stays as a guard).
- **`history: false`**, the facade only: no step is recorded, `undo`/`redo` do nothing, `historyChange` never fires,
  the undo keys are left to the page. Not on the public `DoodlOptions` until 6b.

The six points the brief left open (the hub may overrule any):

1. **Stored text when the layer renders nothing.** Kept. `addShape` and a move or resize read the layer through the
   view's `readShapeText(shape, before?)`: a non-empty host or stored text stays; the layer is read only for an empty
   or missing one, and an empty read never wipes a stored text.
2. **A touch cancelled during an open polygon.** The polygon stays and the cancelled touch's vertex is dropped; the
   next tap goes on from the clicks before it (it no longer closes on its third tap, see the stage 5 follow-ups,
   item 5). A cancel on the first click leaves nothing and drops the polygon. The old class drops the polygon
   (changelog). Pinned in `press-hook-and-options.test.ts` and `page-view-input.test.ts`.
3. **The active-page key filter.** Moot in the facade: one page, always `"main"`, so every key the binding takes goes to
   that view (stage 5 choice 12 stays for several pages).
4. **`selectionClick`.** Added to `ControllerAction` (`selectionClick?: { id: string | null }`): the page view's
   select controller (`ResumableSelectController.onStart`, in `page-view.ts`) says which mark a press was on (or bare
   paper; nothing for a press a vertex or a resize handle took), and the view applies the document-wide rules from
   it (stage 4 choice 1) instead of reading back `setSelection`. `SelectController` itself is develop's, so the old
   class's bundle does not carry it.
5. **`stateChange` for temporary marks only.** Kept: a change of temporary marks (`setShapesByBehavior`,
   `clearShapesByBehavior`) is a committed change of the document, so it fires `shapesChange` then `stateChange`, as
   for any other. A no-op clear fires nothing.
6. **Frames on demand.** Done in `RenderDriver`: a frame is asked for only when something changed (`_want()`), changes
   before it share it, an animation (pings) asks for its next one from the frame, and after `destroy` none is asked
   for again. Both engines get it (+1 B on the old bundle: 33,431 → 33,432 B). This retires stage 4 choice 10 and
   stage 5 choice 16. Pinned in `drivers/__tests__/render-driver-frames.test.ts` and `render-and-hit.test.ts`.

Already ruled, as built: two presses (select, then drag) for mouse, pen and touch; a tiny drag still makes a shape;
Escape never clears the selection under the surface scope; loads ignore `pageId` and the facade gives the field back
as the host set it.

Behaviour changes the facade brings, ruled by the hub (2026-12-07) as fixes, each with a changelog line:

- `select(ids)` drops ids that are not on the canvas (the old class kept them in the selection).
- `selectAll()` selects only selectable marks (backdrops and other marks that cannot be selected are skipped).
- `addShape` with an id that is already there replaces that shape (the old class's second shape with the same id was
  a bug).
- A `removeShape` of an unknown id, a `clearAll` on an empty canvas, a `clearHistory` with no history and a
  `clearShapesByBehavior` that matches nothing fire nothing and record no step, as an equal `setShapes`.
- `deleteSelected()` during a drag first settles the drag as its own step, then deletes: two steps, as `createDoodl`
  makes them (rule 6; the document refused a delete while a gesture ran; now only read-only refuses).

Ruled to keep parity with the old class (the hub, 2026-12-07):

- **A host's `pageId` is part of the mark** (section 18: it is saved with it). The facade keeps it in the mark under
  `__hostPageId` (the document's own `pageId` is its page) and gives it back as `pageId`, so an `updateShape` that
  changes only `pageId` is a change of the mark: one step, `shapesChange` and `stateChange`, undone and redone like
  any other field; an update to the same `pageId` changes nothing; a removed shape takes its `pageId` with it.
  Pinned in `host-api.test.ts` ("a host's pageId").
- **A throw in `onBeforePress` is reported and drops that press** (both engines; the hub's round 2 revised round 1's
  "the press goes on"): it is re-thrown asynchronously, by the listener rule (14.2 row 9: `reportError`, else its own
  `queueMicrotask`; `src/report-error.ts`, `hostHookThrew`), and that press draws, selects and drags nothing (the hook
  is a guard: a broken one must not let the press go on with the wrong tool). The next press works. Pinned per
  engine, mouse and touch, in `press-hook-and-options.test.ts`, and in `drivers/__tests__/pointer-input.test.ts`.
- **`getAllShapes` gives the same shape objects while nothing changes**, as the old class gave its own (`[...shapes]`;
  a fresh array each call). A host that edits one in place sees the edit in later reads until the next change (on the
  old class the edit reached the instance itself; on the facade it stays in the facade's output cache, never in the
  document). Pinned in `host-api.test.ts` ("what getAllShapes gives").

Ruled by the owner (2026-12-07, "Remove the last point"):

- **Undo while a polygon is open (at least one point clicked, not closed) takes back its last point**; on the first
  point it drops the polygon. No step is recorded and redo is left alone. The document is the gate (the hub's round
  2, item 1): the view opens the polygon's gesture with a `takeBack` (`GestureOptions.takeBack`; the view's
  `keepClicks(clicks - 1)`, `cancel()` at the first point), and `doc.undo()` during it asks the view to take back one
  point. So Ctrl+Z through any binding, the facade's `undo()` and a host's `doc.undo()` all do it. `canUndo()` is true
  while there is a point to take back (a toolbar's undo button acts); `redo()` is refused and `canRedo()` false while
  it is open. With `history: false` the keys are the host's as ever, but `undo()` still takes back a point. The old
  class undid the step before the polygon and kept the polygon.
- **`historyChange` when a polygon opens and when it ends** (closed, dropped, cancelled), if `canUndo()`/`canRedo()`
  then differ from what it last told, so a toolbar that listens only to `historyChange` stays right. A closed polygon
  is a step, whose own `historyChange` follows the ruled order as before.
- Pinned in `undo-redo.test.ts` ("undo while a polygon is open": three clicks then Ctrl+Z goes on from two; Ctrl+Z
  on one point drops it with no step and redo kept; after closing, Ctrl+Z undoes it as one step; `canUndo()` and its
  `historyChange`; open, then closed), `draw-shapes.test.ts` (the polygon's events),
  `document/__tests__/gesture-undo.test.ts` (the document's gate) and `document/__tests__/input-binder.test.ts`
  (Ctrl+Z through the binder).

Ruled by the hub, round 2 (2026-12-07; its items 2 and 6 go to the stage 5 follow-up slug):

- **Item 1, the undo gate is the document's.** While a gesture other than an open polygon with a `takeBack` runs (a
  drag, a drawing, a polygon with no `takeBack`), `doc.undo()` and `doc.redo()` are refused and
  `canUndo()`/`canRedo()` are false; `historyState()` says the same. `historyChange` fires when a gesture's start or
  end changes those answers (a drag or a drawing that begins after a step fires `historyChange` with
  `canUndo: false`, and its end one more); with nothing to undo or redo, a gesture fires none. The facade keeps its
  own gate only for a press with no gesture (a click on paper). Pinned in `document/__tests__/gesture-undo.test.ts`
  and `event-queue-all.test.ts`.
- **Item 3, `onBeforePress` and the focus.** Both doc comments (`DoodlOptions.onBeforePress`,
  `PageViewOptions.onBeforePress`) say it: under a root binding the binder moves the focus to the root in the
  capture phase, before the hook, so the hook's `preventDefault()` cannot keep it; a host uses `outside` or an
  interactive element. Pinned in `document/__tests__/input-binder.test.ts` ("a page view's onBeforePress under a root
  binding").
- **Item 4, the hook hears only touches the view takes.** A touch the page may scroll (Select over empty space)
  reaches it at its tap, as the view takes it then; a scroll never does. If the hook changes the tool, `ownsTouch` is
  asked again, and a touch it handed to the page is heard once (not again at its tap). Pinned in
  `drivers/__tests__/pointer-input.test.ts` and `press-hook-and-options.test.ts`.
- **Item 5, a throw in the hook drops that press** (above, "Ruled to keep parity").

Kept as they are (review notes, the hub agreed):

- `setTool` during an open polygon drops it, as before.
- A listener added during an emit does not run for that event (the facade emits to a snapshot of the listeners; the
  old class iterated the live set).
- `RenderDriver.renderNow()` resets the render flag after drawing, so a ping frame `_render()` asked for in that
  call is dropped until the next change (the old loop did the same).

Changelog lines (for stage 10's "behaviour changes first"; visible at 6b):

- Escape that leaves polygon vertex editing now prevents the key's default (stage 5).
- Escape during a vertex drag cancels the drag: the polygon goes back, no step (stage 5).
- Events follow the ruled order: shapes, state, selection if it changed, history if it changed; `shapesChange` on
  every drag move, `stateChange` once per committed change (once at the release of a move or a resize, where it never
  fired before).
- A listener that throws no longer stops the other listeners or the other events of the call; the error is re-thrown
  asynchronously.
- Undo and redo restore the selection from around the step, and revert only their own step (host edits since stay).
- `setShapes` keeps the selection of the marks that survive; an equal `setShapes`, `setState` or `importJSON` fires
  nothing.
- `addShape` keeps a non-empty host text under a text layer (the layer fills only an empty one).
- Adding an untracked mark makes no undo step.
- A touch the browser cancels during an open polygon keeps the polygon, without that touch's vertex.
- `select(ids)` drops ids that are not on the canvas.
- `selectAll()` skips marks that cannot be selected (backdrops).
- `addShape` with an id that is already there replaces that shape (it used to add a second shape with the same id).
- A `removeShape`, `clearAll`, `clearHistory` or `clearShapesByBehavior` that changes nothing fires nothing and
  records no step.
- `deleteSelected()` during a drag records the drag and the delete as two steps.
- Undo while a polygon is open takes back its last point; before, it undid the previous step.
- `historyChange` fires when a press or a drawing begins or ends, if `canUndo()`/`canRedo()` change (they are false
  while it runs, as before).
- New: `onBeforePress(event, point)` (a throw in it is reported asynchronously and drops that press; a touch the page
  may scroll reaches it at its tap); `history: false`.
- Frames on demand: an idle canvas no longer runs a frame loop.

## Stage 5 follow-ups (engine-s5-followups)

The page-aware reviews of stage 5 and of 6a (n-uf/doodl#95) left items for the page view and the binder. The old class
keeps what it did (it is deleted at 6b); a test that differs is marked `TODAY`. Each item below is its own commit.

1. **Vertex editing ends when the active page leaves the view's page.** Stage 5 choice 13 now says so.
2. **Stale hover and edge after the points changed.** When the marks of the view's page change (an undo, a host sync, the
   end of a vertex drag) while a polygon is in vertex editing and no press or vertex drag is under way, the view reads the
   vertex and edge under the pointer again, at the pointer's last position (a press, a move, a hover or the double-click
   that entered the mode). Before, the index of the old points stayed: after an undo of an edge click a Delete took a
   corner that was not under the pointer, or an index that was not there (an empty "Edit" step), and the Delete after it
   removed the whole polygon. (The hover is read again, not cleared, so after a vertex drag the vertex under the pointer
   is still the one Delete takes.) The drag index needs no reset: no commit happens during a vertex drag; a drag a host
   sync settled is rebuilt by `resumeDrag`, and when its release commits nothing (or the settled drag is dropped) the view
   reads the hover again at the end of the press (`_onEnd`, `_dropPress`).
   **Rounds 2 and 3 (the deep review's ruling):** whenever the selected polygon's points change while the pointer is
   still, whatever the origin (an undo, a redo, a host sync, a nudge, and the person's own vertex drag, edge click or
   vertex delete: no exception for this view's own commits), there is no vertex under it that the person chose, so a
   Delete or Backspace with no target vertex is **used up**: prevented, nothing removed, no step. The guard ends with a
   pointer move, a press, or a change of the selection made by the person or the host; a selection change that comes
   with the points in the same flush (an undo, a redo or a sync restores the selection too) leaves it up. After it ends a
   Delete with no target vertex is item 4's rule (a single press is the document's and removes the polygon), and so it is
   for a polygon whose points never changed under the pointer. So edge click, undo, Delete, Delete removes nothing
   (before: the first Delete removed the whole polygon); so does edge click, Delete (takes the new vertex), Delete; a
   nudge under a pointer that was on a vertex, then Delete; and edge click, Ctrl+A, undo, Delete. The "same flush" test
   is the origin of the selection change against the origin of the points change, within the same task. Pinned in
   `facade-parity/vertex-editing-stale.test.ts`, `__tests__/page-view-keys.test.ts` and `document/__tests__/input-binder.test.ts`
   ("the guard of a still pointer": a nudge and Ctrl+A are root-scope keys, the facade binds neither). The old class
   keeps its stale index: one `TODAY` test.
   Changelog: "In polygon vertex editing, Delete after an undo or a host change takes the vertex under the pointer, not
   one left over from before; when none is under the pointer after a change of the points, it does nothing until the
   pointer moves."
3. **A root inside a shadow tree.** The binder's document-level listeners see an event from inside a shadow tree
   retargeted to its host, so a root in a component's template looked "outside" and never got keys. Membership of a press,
   a focus move and a key is now read from the event's composed path (the root is on it); `outside` and `gapArea` match
   the path entries before the root, so they work across shadow boundaries too (an `outside` part in the same tree, or an
   open shadow tree inside the root); the focus is read from the root's own tree (`root.getRootNode().activeElement` when
   that is a shadow root; the host itself having focus counts as nothing focused). An open shadow root only: a closed one
   hides its inside from the path. Escape level 4 asks the same path test (the stage 5 choice 4 reading of
   `event.target` is replaced by it). Binding the same root twice (the first unbind removes the `tabindex` while the
   second binding is active) is still open: nothing here changes it. Pinned in `document/__tests__/input-binder.test.ts`
   ("a root inside an open shadow tree": press, Delete, undo, Escape level 4, a press outside, an `outside` part, a gap
   click, a field).
   **Round 2 (confirmed in Chromium):** a focus move between two nodes of one shadow tree (a button beside the root, then
   Tab into the root) is retargeted to the same host on both sides, so it never reaches the document's `focusin`
   listener and the last place stayed "outside": Delete did nothing (light DOM worked). The binder also listens for
   `focusin` on the root's own shadow tree (read at bind time) and removes it on unbind. Pinned in
   `document/__tests__/input-binder.test.ts` ("a root inside an open shadow tree": a button beside the root, Tab into it,
   Delete; and the listener count after unbind). Both fail with the listener taken out.
   Changelog (internal until 6b): none; `createDoodl` binds no root.
4. **A held Delete in vertex editing never deletes the whole polygon** (the hub's ruling, 2026-12-07; stage 5 item 5,
   moved here from the 6b brief). In vertex editing the view's `handleKey("Delete", modifiers, repeat)` takes the vertex
   under the pointer as before; when there is none (or it cannot go: the minimum count), a repeated key (`event.repeat`)
   is used up (the view says true, the key's default is prevented, nothing changes), so holding the key takes the hovered
   vertex once and then does nothing. A single, non-repeated Delete with no vertex to take keeps today's rule: it is the
   document's, and removes the selected polygon. The binder reads `event.repeat` in its `accept` hook (as it reads the
   key's target) and passes it on; the driver and the old class are unchanged, so on the old class a held Delete still
   takes the vertex and then the polygon (one `TODAY` test). Backspace has the same rule. Pinned in
   `__tests__/page-view-keys.test.ts`, `document/__tests__/input-binder.test.ts` and
   `facade-parity/vertex-editing-stale.test.ts` ("a held Delete in vertex editing").
   Changelog: "Holding Delete in polygon vertex editing removes the vertex under the pointer, then nothing more; it no
   longer goes on to remove the whole polygon."
5. **A touch polygon closes on a tap near its first vertex, not on its third tap.** `PolygonController.onEnd` closes when
   the cursor (`_currentPoint`) is near the first vertex, and the cursor moves only with the pointer's moves. A touch sends
   none before its press, so the cursor stayed on the first click and the third tap closed the polygon wherever it
   landed. The view's own `PagePolygonController.onStart` now sets the cursor to the tap before the base adds the vertex
   (the old class's controller is untouched: 15 B of budget, and it goes at 6b; on it the bug stays, one `TODAY`
   expectation in `press-hook-and-options.test.ts`). A cancelled touch drops its own vertex and the cursor goes back to
   the last kept click (`keepClicks(count, true)`), so the preview does not end at a point that was dropped; an undo of
   a click keeps the pointer's cursor, as before. Tests rewritten to place a fourth vertex and close on the first, with
   exact points: `page-view-input.test.ts` (the cancelled touch, and a plain third-tap case) and
   `facade-parity/press-hook-and-options.test.ts` (both engines).
   Rounds 2 and 3: an undo of a touch polygon's tap also puts the cursor back on the last kept tap, so the preview no
   longer draws to the removed point, on every undo in a row and however far the finger slid during its taps. The view
   remembers that the latest press came from a finger or pen (from the press event's `pointerType`, read in the
   `onPress` step of the mouse driver, which now always has a view-side wrapper around the host's `onBeforePress`) and
   tells the polygon controller (`tapCursor`); moves during the press and `keepClicks` leave it, a hover clears it, and a
   mouse press sets it false. A mouse's resting pointer stays the cursor. Pinned in `page-view-input.test.ts`.
   Changelog: "A touch polygon no longer closes on its third tap; tap near its first point to close it (as the mouse
   does)."
6. **The 6a reviewer's nits.**
   - (a) `canUndo()` and `undo()` agree while the mouse is down on a polygon click: both say no. The document's gesture
     says an open polygon can take back its last click, but the view refuses it under the press (it would take back the
     very click being placed), so the facade's `canUndo()`/`canRedo()`/`undo()`/`redo()` all wait for any press, not only a
     press with no gesture. After the click is placed `canUndo()` is true again and `undo()` takes a point back. A
     direct `doc.canUndo()` (and the told `historyChange` state) still says true during the press: the document does not
     know the view's press; a host that wants the toolbar to follow the press asks the facade. Pinned in
     `undo-redo.test.ts` ("while the mouse is down on a polygon click ... agree").
   - (b) During a gesture the document's `historyState()` (and the `historyChange` payload it builds) now has **no
     label**: `undoLabel` and `redoLabel` are `null`, `redoPageIds` is empty, and `undoPageIds` is the gesture's page for an
     open polygon (the take-back changes that page) and empty for any other gesture. Chosen: none, not a "take back" label.
     A take-back is not a step and has no name of its own, so any string would be the doodl library's own English in a
     host's toolbar, and a host that wants wording for it can test `canUndo` while a polygon is open. A host that showed the
     last step's label during a gesture ("Undo Add rect" with an open polygon, where undo takes back a point; or with a
     drag, where undo is refused) now shows none. After the gesture the last step's label is back. Pinned in
     `document/__tests__/gesture-undo.test.ts` ("historyState() during a gesture").
   Changelog: "While a gesture runs (an open polygon, a drag), the history state has no undo or redo label."
7. **Test gaps of the page-aware review (item 6), no behaviour change.** `facade-parity/doodl-and-root-binding.test.ts`
   (both engines): `createDoodl` and a root binding on one page, the key arbiter both ways (a key at the root, at the
   canvas, at the page after a press on each side) and Escape level 2 with each side busy, in either order of the last
   press. `document/__tests__/input-binder-gaps.test.ts`: unmounting the active view while busy or in vertex editing, then
   Delete, Ctrl+Z, Escape and a remount; a host sync that moves the edited polygon to another page; `activePageId ===
   null`. No browser test: jsdom shows all of it (the vertex editing and Escape table across two pages in a real browser
   is left to the stage 8 React browser suites, which mount two pages of one document).

Changelog lines of this slice, for stage 10's "behaviour changes first" (visible at 6b unless noted): the Delete-after-undo
line (item 2), the held Delete line (item 4), the touch polygon line (item 5) and the history-state label line (item 6b),
all above. Items 1 and 3 are internal until the page-aware layer ships (the binder and the view are not on the entry).

## Selection-adjusting tools (council round 7, stages S1 and S2)

The design is the council's round 7 (`libs-r7-draw-and-adjust-design.md`: round 2, the owner's decisions of 2026-12-07
and the facts addendum). The new engine only: the old class is unchanged, apart from one `!!` (below).

API, on the facade (`DoodlNextOptions`, `DoodlNext`), joining the public `DoodlOptions` and `Doodl` at 6b (`api.txt`
unchanged: 311 names; `CanvasDrawTool` is in `src/tools.ts`, off the entry until then). The list is held where the tool
is, on the document (`AnnotationDocumentOptions.selectionAdjustingTools`, `AnnotationDocument.selectionAdjustingTools`
and `setSelectionAdjustingTools`), so every view of a document follows one list (round 1, Q4):

- `selectionAdjustingTools?: readonly CanvasDrawTool[]`, default `["rect", "ellipse", "polygon", "text"]`;
  `getSelectionAdjustingTools()`, `setSelectionAdjustingTools(tools)`. The list is copied in and out, and anything in
  it but the six `CanvasDrawTool` names is left out (a JS host's `"text-highlight"` would show handles that do
  nothing). The setter applies from the next press (a press under way stays with what took it), fires nothing and
  updates the handles and the cursor of every page at once.
- `CanvasDrawTool = "rect" | "ellipse" | "polygon" | "freehand" | "highlight" | "text"`.

S1, routing (`PageView._onStart`):

1. With a listed tool, a press that the select controller's own test (`grabsPoint`) says lands on a handle of an editable
   selection or on a selected, editable mark of this page runs the Select press (`_selectDown`), and the press's
   controller is fixed at the press (`_pressTool` is `"select"`): its moves, release and cancel go there, whatever the
   tool does meanwhile. One undo step per adjustment, as under Select; a click that does not move makes none. The tool
   does not change (`toolChange` does not fire) and the selection does not change (`selectionChange` does not fire).
2. Shift never toggles the selection under a drawing tool: the adjusting press is read without it, and the moves get it
   (a corner keeps its proportions).
3. Everything else draws: bare paper, a mark that is not selected (it is not selected by the press either), a selected
   mark that is not editable, a selected mark under one that is not selected (the topmost hit decides), any press with a
   tool not in the list or with `[]`, the text-selection tools, and every press while a polygon is open, on any page
   (the polygon takes its clicks on the handles too).
4. An adjusting press with Text never asks `getText`.
5. Touch: ownership is unchanged (a drawing tool takes every touch); the routing above then decides. A `pointercancel`
   during an adjustment puts the mark back.
6. Several pages: each view tests its own page's part of the selection. A press on page 2's handle resizes page 2's
   marks only; on a page with no selected mark the same point draws and the new mark replaces the selection.
7. Read-only: no effect (the tool is Select). The Select tool's own rules (two presses, Shift toggles) are untouched.
8. Vertex editing ends on a tool change, as before, so `grabsPoint`'s "vertex editing takes every press" never applies
   under a drawing tool; it was not factored out (round 1's `grabsSelection`): not needed.

S2, handles and cursor:

9. **Handles only where a press on them resizes** (owner decision 3): under Select, and under a listed tool while no
   polygon is open, the selection shows its frame with handles; otherwise the frame alone. The page view sets
   `View.hideHandles` (`_invalidate` reads `_adjusts()`), the render driver passes the view into the shape render
   context (`...this._view`, which also carries `scale` and `minStrokePx`), and the default selection painter skips the
   handles on it. The painter draws them at `getHandlePositions` (the positions `hitTestHandle` tests; the same
   arithmetic as its own copy, which is gone). A polygon that opens or ends redraws every page with a selection.
    **Several marks selected on a page** (the hub's ruling of round 2, from the same decision): each shows its frame
    without handles, and a frame around them all has the eight handles, the ones that resize them together. It is
    painted only while those handles work: not with a mark among them that cannot be edited, nor under a tool that does
    not adjust. Marks on other pages do not count (each page resizes its own). The old class still gives each mark its
    own eight. The exported `renderMultiSelection` was not reused: it snaps its lines to whole pixels, which the
    default painter does not, so the frames would shift when a second mark is selected, and it paints handles on marks
    that cannot be edited. The common frame uses the default painter's own drawing (`renderSelectionFrame`).
10. **The hover cursor lives in the page view** (facts addendum 1), under Select too: a handle's resize cursor
    (`getHandleCursor`), which stays for the whole of a resize; `move` over a selected, editable mark and `grabbing`
    from the press to the release of a move (the hub's ruling of round 2, as doodl-notes does it, in place of the
    addendum's "during an adjust"); else the tool's cursor (under Select before any tool change: the host's own, where it
    has one when the view is made, on the canvas or around it, so an element around the canvas shows its cursor again when
    the pointer leaves the mark; else, since the tools have cursors of their own (operator, 2026-12-24), Select's arrow).
    While a drawing is under way and in vertex editing it is the tool's (as before); in read-only no tool is at work, so it
    is the host's own, from the start or switched to (it was the tool's). The test runs only with a selection on the page and a tool that adjusts; it
    goes through the spatial index, and `hitTest` no longer filters the page's marks before it knows the point is near
    one.
11. The view writes over its own cursor only (next-cursor-fix). It remembers the last one it gave the canvas; when the
    canvas shows another, the host wrote it, and it stays until a tool change, until the host clears it (`""`), or until
    the canvas shows the view's last one again. The canvas's own cursor is the one it had when the view was made (no
    later one: a host's `grabbing` during a press would be taken for it), or the host's that a tool change wrote over.
    (A host's cursor used to be written over as soon as the view had another one to show: a host that writes its own
    at every move, as doodl-notes does, lost it each time the view's answer changed.) One case cannot be told apart: a
    host that writes the very value the view wrote last, where the view would show another; the view's shows until the
    host's next write. A tool change still writes the tool's own cursor at once, whatever is under the pointer (doodl-notes
    reads the canvas cursor right after `setTool`); the next move refines it. It is updated at a press, a release, a
    hover and with every redraw the page asks for, so it follows a still pointer too: a host's change or an undo that
    moves, locks or removes the mark (during its drag as well), a selection or read-only change, the setter, a new
    scale or size. A new scale takes the pointer to be where it was on the canvas. A pointer that was never on the
    canvas is over nothing. `destroy()` gives the canvas back its own cursor, unless the host set another since the
    view's last write (compared as the canvas reads it back: Chromium rewrites Pen's `url()`). Size, createDoodl as if
    flipped: +46 B; the old class unchanged.
12. `SelectController.grabsPoint` returns the handle it lands on (`HandlePosition`), `true` for a body, `false`: one test
    for the press, the cursor and touch. The old class reads it as a boolean (`!!`, +2 B).
    `SelectController` is exported, so its published type widens from `boolean` (changelog line below).

For stage 6b: `RenderStateProvider`, an exported type, has an optional `paintSelection` for the common frame. It is
marked `@internal`, but the build has no `stripInternal`, so it shows in the `.d.ts`: hide it or keep it there.

Sizes (pako level 9, as `api-report.mjs`): createDoodl (old class) 33,485 → 33,497 B (budget 33,500; the handle flag is
paid for by the painter's use of `getHandlePositions` and the context spread, the hook for the common frame by the
driver's selection loop, which goes over the marks it already chose to draw). Measured as if flipped (the facade as
`createDoodl`): 47,077 → 47,585 B, +508 B: S1 +175, S2 +95, then round 2: the cursor fixes +112, the list on the
document with its filter, copies and freeze +29, the common frame +97. That is 158 B over the brief's limit of +350;
the owner accepted it. Rebased onto the stage 5 follow-ups (a627598, 47,398 B) it is +496 B: 47,894 B. render-only
unchanged (10,241 B).

Real input (mouse, finger, the painted handle) is tested in Chromium by
`packages/doodl-react/src/__browser__/selection-adjusting-tools.browser.test.ts`.

Not done here: doodl-notes (stage S4: its own `cursorAt` writes the same canvas), the studio try (S5).

Changelog lines (for stage 10's "behaviour changes first"; visible at 6b):

- With Rect, Oval, Polygon or Text active, a press on the selection's handles or a selected mark now resizes or moves it,
  as the Select tool would, and the tool stays active. Pen and Highlight keep drawing, and the selection shows no
  handles while they're active. Set `selectionAdjustingTools` to choose which tools adjust. With `[]` every press with
  a drawing tool draws, as before, and the selection shows no handles while a drawing tool is active.
- The selection shows no handles under the text-highlight tools (a press there selects text).
- With several marks selected, the handles are on one frame around them all, the ones that resize them together, instead
  of eight on each mark. There are none when a selected mark can't be edited.
- The cursor shows what a press would do, with Select too: a handle's resize cursor over a handle and while it is
  dragged, `move` over a selected mark that can be moved, `grabbing` while it is moved. `destroy()` gives the canvas
  its own cursor back, unless the host set another meanwhile. A cursor the host sets on the canvas over doodl's stays until
  the next tool change or until the host clears it. The canvas's cursor is therefore not always the active tool's: read
  it right after `setTool()`, not later.
- `SelectController.grabsPoint()` returns the resize handle at the point (a `HandlePosition`), `true` on a selected
  mark that can be moved, else `false`; it returned a boolean. Test it for truth, not with `=== true`.
- While a polygon is being drawn, the selection shows no handles (every press adds a point).
- New: `selectionAdjustingTools`, `getSelectionAdjustingTools()`, `setSelectionAdjustingTools()`, type `CanvasDrawTool`.

## Clean-up before the swap (engine-s6-cleanup)

No rule changes here: the owner's order was "clean up, then 44.5 kB", so that `createDoodl` on the facade carries only
what one page can reach. No assertion of an earlier stage changed.

Where things live now:

- `DocumentCore` (`document/document-core.ts`) is what a page view, the key binding and the facade use.
  `AnnotationDocument` extends it and has every member it had; the facade runs on the core. A member only a host of a
  whole document calls goes into `AnnotationDocument`.
- The core has hooks the subclass fills in: `statePayload` (`stateChange`), `definePage` (held marks), `viewAttached`
  (pings that wait), `command` (select all, nudge), `emitActiveChange` (per-page undo), `warn` (the texts). Its
  constructor calls none of them, as the subclass's fields are not set up yet.
- `HistoryStack` keeps the two stacks; `DocumentHistory` adds the per-page mode, merging and amended steps.
- `bindDocumentKeys` (`document/key-binding.ts`) is the key half both bindings share; `bindDocumentInput` adds the root
  (focus, gap clicks, Escape's last level, extended keys), and the facade uses `bindSurfaceKeys`.
- The core says nothing about a wrong id, as `createDoodl` never did (the facade passed a silent `warn` before).

Sizes, `index.ts` as it will be after the swap (pako level 9, as `api-report.mjs`):

| step | createDoodl on the facade | effect |
|---|---|---|
| before (4872c0c) | 47,675 | |
| the document core | 46,197 | -1,478 |
| the key half of the binder | 45,288 | -909 |
| select all and nudge | 44,783 | -505 |
| `stateChange` payload, held marks | 44,405 | -378 |
| history | 43,843 | -562 |
| warnings | 43,567 | -276 |
| `getState`, `updateShapes` | 43,486 | -81 |
| the hooks' signatures (lint) | 43,488 | +2 |

Today's createDoodl (33,497 B) and render-only (10,241 B) did not move. The 47,894 B of the section above was measured
with a scratch entry that is not quite `index.ts`; the same state is 47,675 B here.

## Stage 6b: the swap (engine-s6b-switch)

`createDoodl` gives the facade; `Doodl` is its class, in `src/doodl.ts`. The old class is deleted, and with it
`createDoodlNext`, `src/doodl-next.ts`, `notes-core-entry.ts`, the switch of doodl-notes' `scripts/try.mjs`, vitest's
second project and the suite's `NEXT`, `flipsAt6`, `legacyOnly` and `byEngine`. Nothing else in `src/` was only the old
class's: what it alone called (`HistoryDriver`, `RenderDriver.renderNow()` and `markShapeDirty()`, ...) is exported, so it
stays.

Public API: `selectionAdjustingTools` (option, getter, setter), `history?: false`, and the type `CanvasDrawTool` on the
entry (`api.txt` +1 line, 312 names). `RenderStateProvider.paintSelection` stays visible in the `.d.ts`, marked
`@internal`, like the drivers' `view` option: hiding one means `stripInternal` for all.

Tests: the rows "flips 6" are plain tests. The 19 old-rule tests are deleted, each named in the commit of the swap with
the rule and the test that replace it. Decided or found here:

- **A host change settles a drag only when it touches a shape the drag holds** (section 16 item 3). The section "Rules
  that need no test change" had it wrong: `doodl-update-shapes.test.ts` updated another shape mid-drag and expected three
  steps. It is two tests now: the dragged shape (three steps), another shape (the drag is one step).
- **A shape that did not change goes out as the same object**, whatever else changed (`host-api.test.ts`, "what
  getAllShapes gives"). 6a kept the objects only while nothing at all changed, so each move of a drag gave copies of every
  shape: a memoized list redrew all, and every text was measured again. The old class gave the same objects. The facade
  keeps a `WeakMap` from the document's mark to what it gave for it, in place of 6a's cache of the last list. A shape the
  host set is the host's own object until it changes, as with the old class: doodl-react's `ImageAnnotation` tells the
  marks it was given from the edited ones by it, and would round and replace them all without it. After an undo 26.11.1
  gave copies; here the host's object comes back.
- **A host's `pageId` keeps its place among the fields** (`host-api.test.ts`, "a host's pageId"), so a file loaded and
  saved again is the same text.
- **A held Delete** (stage 5 follow-ups, item 4) is the rule of `createDoodl` now: `vertex-editing-stale.test.ts`.
- **A list with the same id twice keeps every shape** (`host-api.test.ts`, "a list with the same id twice"). The hub's
  decision after the review: nothing the person drew disappears. 26.11.1 could save such a file (its `addShape` with a
  taken id added a second shape), and the document keeps one mark per id, so the second was lost silently. `setShapes`,
  `setState`, `importJSON` (and `setShapesByBehavior`, which syncs the same way) leave the first its id and give each
  later one `<id>-2`, `<id>-3`, ..., never an id of the list. The same list gives the same ids, so a second sync is no
  change. `dropped` stays 0; one console warning per load that changed something. `addShape` still replaces (above).
- **A change of many marks is linear** (`bulk-linear.test.ts`, which counts work, not time). The review found `setShapes`
  of 8,000 marks taking seconds: `Staging.find` searched the page for every mark. The staged lists keep an index, and the
  searches behind it went too (the page view's `getShape`, the selectable ids, the text of moved marks, the registration
  of a page's ids at every commit). A sync costs 1 to 3.5 µs a mark, up to seven times the old class at 8,000
  marks (where half of them go), some ms in all: the old class put the list in place without reading it, and here each
  mark is compared, which is what makes an equal sync silent. The table is below.
- **The whole canvas is repainted at every change** (until "Partial repaint" at the end; `PageView._invalidate`); the old class marked the changed shapes, so
  `performanceConfig.useDirtyRects` has no effect on `createDoodl` in this version (its doc comment and the changelog
  say so). The hub ruled it for 6b; partial repaint is its own slug, before the next npm release (council round 6 keeps
  the option and wants partial repaint for previews too). For that slug:
  - the numbers below are what it has to beat, by `packages/doodl/scripts/perf-engines.mjs` (old class at 36d21bd);
  - read in `RenderDriver`, not reproduced: `_shapeIntersectsDirty` tests a neighbour's bounds without its stroke, so
    a thick stroke that reaches into the repainted area is cleared there and not drawn again; and the areas are cleared
    and clipped at fractional pixels, which can leave a seam.

Headless Chromium, M-series laptop under load, medians in ms, "script of one move or call + paint of its frame":

| | 1,000 shapes, old | new | CPU 4x slower, old | new | 5,000 shapes, old | new | CPU 4x slower, old | new |
|---|---|---|---|---|---|---|---|---|
| hover | 0.2 + 0.3 | 0.1 + 0 | 0.7 + 1.0 | 0.1 + 0 | 0.3 + 1.0 | 0.1 + 0 | 1.2 + 4.1 | 0.1 + 0 |
| drag one shape | 0.2 + 0.2 | 0.1 + 2.4 | 0.7 + 1.0 | 0.5 + 10.4 | 0.5 + 0.8 | 0.1 + 16.9 | 2.1 + 3.3 | 0.5 + 73.0 |
| drag all shapes | 1.9 + 6.6 | 0.8 + 4.7 | 8.7 + 29.1 | 3.2 + 19.8 | 9.6 + 113.4 | 3.4 + 23.9 | 44.3 + 483.2 | 16.8 + 104.8 |
| full redraw | 0 + 2.3 | 0 + 2.4 | 0 + 10.4 | 0 + 9.9 | 0 + 16.3 | 0 + 15.8 | 0 + 72.3 | 0 + 73.1 |
| update one shape | 0.3 + 0.2 | 0.4 + 2.4 | 1.2 + 0.9 | 1.5 + 9.0 | 1.2 + 0.9 | 1.5 + 16.0 | 4.7 + 3.3 | 6.0 + 73.0 |
| undo | 1.0 + 2.2 | 0.3 + 2.4 | 4.3 + 10.5 | 1.2 + 10.0 | 4.5 + 16.1 | 1.2 + 16.3 | 18.9 + 70.8 | 4.8 + 74.7 |

Many marks at once, in ms for the call (rectangles, medians of 3, the same laptop; "before" is this branch with the
search, at 9808b8d, from an earlier run):

| | 8,000: 26.11.1 | old class | before | now | 20,000: old class | now |
|---|---|---|---|---|---|---|
| setShapes, empty canvas | 3.4 | 7.0 | 854 | 8.6 | 7.4 | 31 |
| setShapes, the same list | 2.8 | 3.6 | 629 | 12 | 12 | 28 |
| setShapes, all moved | 3.2 | 3.7 | 948 | 16 | 8.7 | 44 |
| setShapes, all replaced | 4.3 | 5.4 | 2,868 | 20 | 11 | 71 |
| importJSON | 6.1 | 9.6 | 675 | 16 | 21 | 46 |
| setState | 2.4 | 4.6 | 610 | 9.8 | 10 | 29 |
| updateShapes of all | - | 19 | 595 | 27 | 40 | 72 |
| its undo | - | 4.0 | 487 | 17 | 13 | 43 |
| selectAll | 72 | 69 | 157 | 12 | 797 | 41 |
| deleteSelected of all | 74 | 74 | 8.5 | 14 | 786 | 45 |
| its undo | 2.5 | 3.1 | 539 | 18 | 8.0 | 67 |

Saved drawings, checked in Chromium with the published `@n-uf/doodl@26.11.1`, the old class and this one: a drawing made
with every tool by the same mouse input gives the same file on the old class and here (ids and times apart); each of the
three reads the others' files and the fixtures of `__fixtures__/` with the same shapes and the same picture. 26.11.1 also
saved `transient` shapes; develop leaves them out when it saves, before and after the swap.

Tried in Chromium by one script each, on the old class and here: the studio (apps/web, production build: every tool,
move, resize, vertex editing, erase, undo and redo, marks on two PDF pages, import and export) and the notes demo. They
differ only where a press on the selection adjusts it.

Sizes (pako level 9): createDoodl 33,497 → 43,927 B, budget 44,500 (the owner, 2026-12-07); render-only 10,241 B, as
before. From the 43,488 B above, as measured at each step:

| step | createDoodl | change |
|---|---|---|
| the swap, `createDoodlNext` gone, the shape objects | 43,455 | -33 |
| a `pageId` keeps its place | 43,499 | +44 |
| on next-cursor-fix | 43,532 | +33 |
| the host's own objects come back | 43,539 | +7 |
| many marks at once, linear | 43,791 | +252 |
| a list with the same id twice | 43,927 | +136 |

The budget is 45,500 B since 2026-12-12 (the owner): room for the faster redraw, pickable parts, the touch marker and the frame grab. Since 2026-12-23 it is 46,500 B (the owner): the tools' own cursors.

## Partial repaint (slug partial-repaint, 2026-12-12)

`createDoodl` paints only what changed since the last frame (it replaces "The whole canvas is repainted at every change"
above). What was decided:

- **The render driver compares, nobody marks.** It keeps what the last frame showed (the list of marks, the selection, the
  preview's extent) and finds the changed marks by identity: a mark is replaced when it changes. So no caller can forget
  to mark something. What cannot be seen that way asks for the whole canvas: `render()`, a scale, a size, a background, a
  stroke floor, `readOnly`, `remeasureText()`, a tool that shows or hides the handles, a ping (a host's own animation may
  paint anywhere), a lost canvas given back. The same frame again paints nothing.
- **What the whole page shares** is part of the comparison too, by value: the marker's settings (`markerSettings` is
  exported and may be written to directly, so no counter) and the number of fonts. Changed: all of it, at each view's next
  frame. And a page view with text measures and paints it again on `document.fonts`' `loadingdone`, with no frame asked for
  by anyone else. A font added when it was loaded already fires nothing; that is what the number of fonts is for.
- **No whole repaint at rest** as a safety net: it would hide faults, and move edge pixels for no visible reason.
- **One box, in whole buffer pixels.** The box is around the old and the new extent of all that changed. Several boxes would
  repaint less, but a GPU canvas clipped to several rects smooths the edges of rects and lines in another way (by up to 77
  of 255), and with one it is the same to the bit. `DirtyRectManager` merged near regions and kept far ones apart; it gives
  one box now, also to a `RenderDriver` of the host's own. More than 200 changed marks, or half the canvas: all of it.
- **An extent is never too small** (`RenderDriver._extentOf`, `styleRenderPadding`): mitred corners, blurs (which do not
  scale), turned shapes, glyphs past their line, the marker's edge, handles. The same extents say which neighbours are
  painted into the box, so a thick stroke that reaches into it is no longer cut.
- `useDirtyRects: false` paints all of it at every change. A custom shape that paints past its bounds and its style needs it.

The pixels are checked in Chromium (`doodl-react/src/__browser__/partial-repaint.browser.test.ts`): random steps on three
canvases at ratios 1, 1.25 and 2 and three scales. The canvas painted in boxes must be equal, to the bit, to one where
every mark is painted under the same clip; and outside the boxes nothing may have changed on one painted whole. It found
the common frame around several marks, which lies outside each mark's own extent.

Frame times (`scripts/perf-engines.mjs --frames`; old class, before this slug, now; ms, handler + paint, medians):

| | 1,000: old | before | now | CPU 4x slower: old | before | now | 5,000: old | before | now | CPU 4x slower: old | before | now |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hover | 0.2 + 0.4 | 0.1 + 0 | 0.1 + 0 | 1.0 + 1.6 | 0.1 + 0 | 0.1 + 0 | 0.6 + 2.1 | 0.1 + 0 | 0.1 + 0 | | 0.1 + 0 | 0.1 + 0 |
| drag one shape | 0.2 + 0.3 | 0.1 + 3.6 | 0.1 + 0.4 | 0.9 + 1.3 | 0.2 + 15.0 | 0.1 + 1.5 | 1.0 + 1.7 | 0.1 + 26.0 | 0.1 + 1.3 | 2.9 + 5.0 | 0.5 + 101.5 | 0.2 + 5.0 |
| drag all shapes | 3.0 + 10.1 | 1.2 + 7.2 | 1.2 + 7.3 | 11.8 + 40.0 | 5.0 + 28.9 | 4.6 + 27.9 | 17.0 + 191.0 | 5.4 + 36.4 | 4.9 + 34.2 | 63.2 + 686.4 | 20.8 + 143.5 | 22.1 + 147.2 |
| update one shape | 0.5 + 0.3 | 0.3 + 3.5 | 0.3 + 0.3 | 1.9 + 1.2 | 0.6 + 13.2 | 0.8 + 1.2 | 1.9 + 1.3 | 0.7 + 25.5 | 0.7 + 1.1 | 8.4 + 4.6 | 3.0 + 103.9 | 2.4 + 4.0 |
| undo | 1.5 + 3.5 | 0.1 + 3.5 | 0.1 + 0.3 | 5.8 + 14.2 | 0.2 + 13.5 | 0.1 + 1.4 | 6.7 + 24.8 | 0.2 + 25.2 | 0.3 + 0.9 | 29.1 + 105.6 | 0.9 + 115.8 | 0.6 + 3.6 |
| draw a rect | 0.1 + 3.5 | 0.1 + 3.5 | 0.1 + 0.4 | 0.1 + 13.9 | 0.1 + 14.1 | 0.1 + 1.7 | 0.1 + 25.0 | 0.1 + 23.5 | 0.1 + 1.9 | 0.3 + 98.8 | 0.2 + 102.7 | 0.2 + 6.6 |

Drawing over 500 shapes: 0.1 + 1.9 before, 0.1 + 0.4 now. It adds 262 B to `createDoodl` (44,887 B with the touch marker's
lines) and 243 B to page notes' `embed.js` (99,902 B); about 120 B of each are the fonts and the marker's settings.
