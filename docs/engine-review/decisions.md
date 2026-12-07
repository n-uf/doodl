# Decisions: what was decided before, and what is open

Each decision is given in substance, with when it was made and which line it binds. "Binds" means the decision's
text names that line or its parts; a decision that names neither is marked "both". Decisions that came from a host
app's own reviews are stated here by their effect on doodl's engine and API, with the reason in plain words.

---

## 1. Decided

### 1.1 The page-aware design (2026-11-13)

Approved with every recommended default for twelve questions, on the day of the fork. Binds: the page-aware line
(it is that line's design).

| Question | Default approved |
|---|---|
| Q1 A drag that crosses into another page | The mark moves to that page (shift across pages) |
| Q2, Q3 A mark dragged or drawn past a page edge | Clamped to the page |
| Q4 A text selection that spans pages | Split into one mark per page, tied by a `groupId` |
| Q5 Select all | Selects all on the active page |
| Q6 Deselect | A press on paper, on the gap between pages, or Escape clears the selection |
| Q7 Undo | One history for the document |
| Q8 After an undo or redo | The view scrolls to what changed (`historyApplied` event) |
| Q9 Saved shapes | `pageId` is optional in saved shapes |
| Q10 Keys | Heard only inside the document's root |
| Q11 Arrow keys | Nudge the selection |
| Q12 Polygon | A defined way to finish a polygon |

Decisions recorded in the same design during its first stage (S1): a shift onto the gap keeps the mark where it
was; Delete records untracked shapes too (`trackAll`); a host change may bypass read-only (`bypassReadOnly`); the
entry gets an explicit export list. Package B (the text re-reading of highlights) ships only together with stage S2
(the document becoming the engine of `Doodl`).

Note for the review: Q10 (keys only in the root) holds for `bindDocumentInput`, but the standalone `Doodl` on this
line binds with `keyTarget: "window"` (see facts.md).

### 1.2 Develop's standing rule on the document model (develop, at b50fc66 and b7315f1)

Recorded in develop's own commits and tests. b50fc66 (deleting the second entry file) removed the unpublished
entry; b7315f1 (a test asserting the document model is absent from the entry) keeps the document model, the page
view and the input binder out of the published entry. Binds: develop. Whether this was meant as "not yet" or
"never" is not recorded in the commits read.

### 1.3 Forward `selectionOptions` (2026-12-06)

Confirmed: the React page layer forwards the engine's own `selectionOptions` unchanged, with one condition: the
merging on the selection path joins only the spans of the selection being made, never the new highlight with an
existing one. If the engine cannot keep those apart, the split goes into the engine as two options. Properties: a
selection touching another annotation's mark leaves that mark as it was; a multi-span selection stores one box per
row and draws the same after a reload. Built on the page-aware line (commit a3b1b38). Not built on develop. Binds:
the page layer, whichever line has it.

### 1.4 No merge on create

`mergeHighlights={false}` per host, so every new mark keeps its own box and term. Exists on both lines' page layer.
Binds: both.

### 1.5 Pending text selection (2026-12-06)

A public-contract decision: doodl can hand a finished text selection to the host instead of making a mark at once.
Shape as decided: `TextSelectionMode = "commit" | "host"` (default `"commit"`, today's behaviour), a
`PendingTextSelection` report, and `commitTextSelection` / `cancelTextSelection` on the handle, with eight changes
(the first closes a triple-click race). **Decided, not built on either line.** Binds: whichever line wins; it adds
public names to the engine and the React layer.

### 1.6 Find with a host test (2026-12-06)

The generic option `accept(text, start, end)`, applied to each candidate before overlaps merge and before boxes are
computed. Four conditions: the host's whole decision lives inside `accept`; a union of accepted candidates is one
place; in doodl the option is generic and silent by default, and as a public option it gets its own documentation
note from its owner; the host change lands with the bump to the release that has it. Open until the bump: "$10" in
"US$10" with whole words on, and a term that overlaps its own repeat. Built on the page-aware line and on the
integration branch; not on develop's head. Binds: both (it is in shared find code).

### 1.7 Which history the undo keys reach (2026-12-06)

The multi-page host's decision: Ctrl+Z and redo are the host's own undo, one press being one host step. Its
requirement on doodl is that doodl's history must be **unreachable** from the host's views, not only unbound from
the keys. In the host's words: "On the page-aware document that is one doodl option, 'the host owns undo' ... On
the pin it is the key routing alone, until the bump."

A later as-built check found the host consistent and added a condition that **holds the host's release**:

- The key list is shown on the pin and on the page-aware doodl: Ctrl and Cmd; Z, Shift+Z and Y; a keyboard layout
  where the letter is not "z". One press is one host step and no move in doodl's history, counted by doodl's own
  history report.

It also records that the "host owns undo" option "stays owed in the bump's change". Binds: the multi-page host, and
through the "unreachable" requirement whichever doodl the host bumps to.

### 1.8 The host owns undo (2026-12-06)

Go with `history: false` on the page-aware document's existing `history` option. Five rules confirmed with six
changes:

1. With `false`, the undo and redo keys are neither default-prevented nor stopped, and nothing changes, for every
   spelling and wherever the driver listens (it listens on the window).
2. The option changes nothing else (a differential property).
3. Every public member that touches the history has one written answer (it answers as an empty history and never
   throws), the controller facade and `amendTransaction` included.
4. Off means empty: either read once at creation, or switching to `false` empties the record; pinned one way. (As
   built: read once.)
5. **The page-aware document only, on one condition:** the older `useDoodl` path stays out; the option's meaning
   lives in the history and key driver both paths share, so the older path would get it only by passing the option
   through, never by a second copy.
6. The docs use general words ("for a host that keeps its own undo").

Built on the page-aware line (16baaa5c8 and 6637de946, the option and its key rule). Binds: the page-aware line by
name; rule 5's condition would need a re-reading if the document model were not the engine.

### 1.9 The release the consumers pin

26.11.1 is the last release; it is exactly the fork point. Every app of the multi-page host pins it. Neither line
has been released since.

---

## 2. Open

These are not decided by anything above. The first is the question of this review; 2 to 4 are its sub-questions;
the rest follow from them.

1. **The engine model, and how the two lines join** (see question.md).
2. **The key and Escape rules.** The lines disagree:
   - Develop: an option turns keys off (`keyboard: false`); keys are heard only in a scope (the surface, its
     container, the page) so several engines on one page do not all act; a key's default is cancelled only when its
     command acted; Escape never clears the selection.
   - Page-aware: no keys-off option on the standalone engine (the document's `history: false` releases only undo and
     redo); the standalone engine hears keys on the whole window, the document binder in its root (Q10); the key
     driver takes every key it maps; Escape clears the selection when nothing is running (Q6); arrows nudge and
     select-all is on a key (Q5, Q11).
   - Whatever wins must also hold rule 1 of the host-owns-undo decision (1.8: keys reach the host untouched under
     `history: false`) and the key list in 1.7.
3. **The text of a partly erased highlight.** Develop keeps whole words, and drops a piece with no whole word.
   Page-aware re-reads the text char by char from the remaining rects and flags `textStale` when it cannot. The
   multi-page host does not depend on either (it re-reads text itself); the web studio and doodl-notes show the
   text.
4. **Whether the document model joins the public API now.** Develop's tests keep it out (1.2); page-aware exports
   it (51 names) and its React hooks; the multi-page host's adapter calls it; the 2026-11-13 design tied package B
   to S2.
5. **Which line gets the pending text selection** (1.5), since it is decided and adds public names.
6. **doodl's own documentation note for `accept`** (1.6, third condition), owed by doodl's owner.
7. **The key list of 1.7 shown on the page-aware doodl** holds the multi-page host's release; it is not yet shown.
8. **Smaller rule conflicts** with no decision on either side (facts.md lists them): hit tolerance in screen pixels
   (develop) or shape units (page-aware); `shapesChange` on every move of a drag (develop) or once per gesture
   (page-aware); `setShapes` clearing the selection (develop) or keeping it (page-aware); a host-given text on
   `addShape` replaced from the layer (develop) or kept (page-aware); the saved-state envelope and shape version
   (develop only); multi-shape ping and the extra ping presets (page-aware only).
9. **The entry-file drift on the page-aware line** (sdk-page-aware.md section 9): a defect, not a design question,
   but whichever line wins needs one entry and a checked name list.

---

## 3. Coordination, agreed on n-uf/doodl#95 (2026-12-07)

Agreed on n-uf/doodl#95, between the doodl libraries hub (which owns develop's packages) and the page-aware side
(which supplies this pack):

1. The design review is convened (default yes) and owned by the libraries hub, with the page-aware side supplying
   the pack. It is a fresh review, not the libraries hub's standing reviewers, who earlier recommended parking
   `document/` and so are not neutral on this question.
2. The pack is published on the non-shipping branch `ref/engine-review-pack`, folder `docs/engine-review/`. The
   libraries hub adds `develop-side.md`: budgets (createDoodl 33 kB gzip, render-only 11 kB, doodl-notes and
   embed.js 100 kB each), deprecate-first removals, the doodl-notes setup, its planned `doodl.ts` restructure as an
   alternative path, and parking `document/` as a conflict to be decided.
3. Until the ruling, the libraries hub is doodl's only ship; the page-aware side ships nothing to develop.
4. The integration branch ships early through the libraries hub's train on three conditions: its own review by a
   different reviewer, a try, and staying within 33 kB. The page-aware side keeps it rebased and says when it is on
   develop after #96 and the two small fixes.
5. The host work built on the page-aware line (`selectionOptions` forwarding, `history: false`, ping presets)
   waits. `touch` forwarding (`useDoodl`, `<Doodl>`, `PageAnnotationController`) rides with the `selectionOptions`
   forwarding after the ruling. The area text rule is held; the marker-cache and freehand fixes go ahead. The freeze
   list from the earlier reply stands.
