# Facts: the two lines, the integration, the consumers

Read 2026-12-06 from the code at the two heads named below (git, read only). Where a fact comes from reading
code and was not run, it says so. A commit id is followed by its meaning in parentheses on first use.

## 1. Where the lines are

| | develop line | page-aware line |
|---|---|---|
| Head | 713a720 (README of doodl-notes), on `origin/develop` | 9b2a578 (find `accept` in the changelogs), on the pushed branch `ref/page-aware` |
| Commits since the fork | 538 | 149 |
| Files changed since the fork | 399 (275 under the packages) | 156 (150 under the packages) |
| Shipped | yes: released from develop | no: not released; consumers see it only through a source link |
| Version in every package file | 26.11.1, changelog "Unreleased" | 26.11.1, changelog "Unreleased" |

**The fork** is 1a49797 (2026-11-13, "break nudge coalescing before a host sync commits"), which is exactly the
26.11.1 release. Two things were already on it:
- the document model's first two stages (S0: failing browser tests for the multi-page bugs; S1: the
  `AnnotationDocument` class, its history, selection, gesture lock and commands, with no DOM), present in the
  core's source but **not wired to any page and not used by `Doodl`**;
- the older, unconnected `DocumentAnnotationManager` in doodl-react.

After the fork, develop kept the S1 model's source untouched and made sure it stays out of the published entry
(b7315f1, a test that asserts the model and its internals are absent "until the model joins the entry with its
first consumer"). The page-aware line built stages S2–S8 on it and exported it.

**Size of the engine file** (the `Doodl` class and its helpers), in lines:

| | at the fork | develop | page-aware |
|---|---|---|---|
| `Doodl` | 1584 | 1992 | 777 (rewritten by b2248e18a, "Doodl is a one-page document, a page view and keys on window") |
| page view | none | none | 1188 (new) |
| input binder | none | none | 235 (new) |
| document class | 1430 (not exported) | 1430 (not exported) | 1468 (exported) |
| key driver | 225 | 392 | 296 |
| React page layer | 383 | 566 | 516 |
| React page controller | 498 | 707 | 611 |

## 2. The integration so far

- **Branch** `ref/integrate-page-aware-on-develop`, head 0727145, 30 commits on top of develop's head, 0 behind.
- **Carried cleanly** (independent of this ruling): the find bar and find hook work (whole-word toggle, truncation
  report, flush and refresh, the active match kept across re-searches), match-rect geometry fixes (rects follow
  the measured glyph boxes), the root eslint config, find `accept` (a host's test of each search
  candidate, applied before the overlap merge and before boxes), the key driver's opt-in select-all and arrow
  nudge, the select controller reporting the press behind a selection change, the parity tests of standalone
  `Doodl`, and the mutant runner. One parity test was changed to pass on develop (5e35212: develop made a drag
  one undo step, by snapshot).
- **Blocked:** everything else of the page-aware line: the `Doodl` rewrite, the page view, the binder, the
  exported model, the React provider and hooks, the viewer on one document, the highlight-text package, the
  cross-page text highlight, `selectionOptions` forwarding, `history: false` and ping effects.
- **Overlap.** Files changed by both lines since the fork: 42 by one count, 43 by another at these heads.
- **Trial merge**, first count: 27 files with conflicts, 105 conflict hunks; `Doodl` 28, the React page
  layer 14, the React page controller 10. An in-memory reproduction at the same heads (no checkout) gives 29
  paths: 28 files with conflict markers, 111 hunks in all (8 of them in the lockfile), plus one modify/delete
  (the core's second entry file, deleted on develop by b50fc66 and extended on the page-aware line). Same top
  three: 28, 14, 10. Then the key driver 5, the text-intersection helpers 8, the highlight eraser 4, `useDoodl` 4,
  the PDF viewer 4, the two-page browser test 4.
- Commits of the page-aware line that only re-did a fix develop also has (text finder normalisation, word snap
  fixes, about 25) were classified as already present on develop.

## 3. Features on one line only

"Both" means the integration branch already carries it onto develop.

| Feature | develop | page-aware |
|---|---|---|
| One shared document for all pages; page views; input binder; `Doodl` as a one-page document | — | yes |
| Undo by transactions (patches per mark, selection restored, host edits kept) | — (snapshots) | yes |
| History modes `"document"` / `"per-page"`, coalescing, `amendTransaction` | — | yes |
| `history: false`, the host keeps undo | — | yes, on the document only |
| `keyboard: false` on the engine | yes | — |
| Key scope: only keys aimed at the canvas, its container or the page | yes | — (standalone: any key outside an editable field; document: the binder's root rules) |
| Root-scoped keys with focus tracking, `outside`, `gapArea`, gap click clears selection | — | yes |
| Select-all and arrow nudge as document commands | — | yes (driver part: both) |
| Touch and pen drawing, `touch-action` per tool, `touch` option | yes | — (pointer events of every type, no `touch-action`; by reading, a finger drag is likely taken by the browser; not run) |
| Text style for new text (`TextStyle`, `setTextStyle`, `textStyleChange`, `remeasureText`), text measured on the canvas | yes | — |
| Inline text editor in the PDF page layer, `textStyle` on PDF page and viewer | yes | — |
| `updateShapes` as one undo step; controller `updateShape(s)`, `addShape(…, { asEdit })` | yes | — (`updateShape` is one step; no batch) |
| A drag is one undo step | yes (snapshot when the pointer is released) | yes (one transaction on pointer-up) |
| `shapesChange` during a drag | every move | once, at commit |
| Hit areas and handles constant on screen; `minStrokePx`; `maxDevicePixelRatio` and their setters | yes | — (hit tolerance in shape units) |
| Saved-state envelope `doodl.state`, `SHAPE_VERSION`, `validateShapes`, `migrateShapes`, `importJSON` returns `{ version, dropped }` | yes | — |
| Erased highlight keeps whole words; a piece with no whole word is removed (d8d11eb) | yes | — |
| Highlight text follows its rects char by char; `textStale`; split at the gaps an erase opens (7aa53c698 and package B) | — | yes |
| Word snap for scripts without spaces (`Intl.Segmenter`), `whole` snap option, `extractTextFromBounds` exported | yes | — |
| Shape-precise extraction (ellipse, polygon, stroke outline), one shared text map for extraction and search | — | yes (internal API) |
| Cross-page text highlight, one per page, linked by `groupId`, one undo | — | yes |
| `ImageAnnotation`, image documents, export to COCO/VOC/YOLO/percent/W3C boxes | yes | — |
| Ping presets ring/halo/spotlight/sweep, several ids per call, timing, reduced motion | — | yes |
| `selectionOptions` forwarded by the React page layer and controller | — | yes |
| `usePdfDocumentFile` (a `File` source through an object URL) | — | yes |
| `<Doodl>` buffer follows CSS size × device pixel ratio | yes (`sizeRef`, follows the parent) | yes (sized once from CSS size; another implementation) |
| Find bar and hook work, find `accept`, match geometry, eslint | both | both |
| API report (`api.txt` per package) and core size budgets checked in tests; one entry file per package | yes | — (two entry files in the core that have drifted: see 6) |
| doodl-notes package | yes (private, unpublished) | — (the line forked before it existed) |
| doodl site and studio (apps/web) on the current packages | yes | — (the line's site is the older one) |

## 4. The conflicting rules, side by side

| Subject | develop line | page-aware line |
|---|---|---|
| Who owns undo | each engine instance; one per canvas, so one per page in the PDF layer | the document; one per document (all pages); `history: false` gives none |
| What a step holds | a snapshot of all tracked shapes before the action | the action's own patches (before/after per mark) and the selection before and after |
| What undo does | puts the snapshot back as the tracked shapes; the selection is cleared; host edits made since are overwritten | reverts only its own patches; restores the selection from before; host edits made since stay |
| Host `setShapes` | no step; clears the selection; settles a running drag as its own step | no history; keeps the selected marks that survive; drops the rest |
| Host `addShape` of a shape over a text layer | reads the text under it from the layer | keeps the text it carries; text is read only for marks a person draws or edits, at commit |
| Escape with a gesture running | cancels it, wherever focus is (unless in an editable field) | cancels it |
| Escape with nothing running | not handled; the event is left to the page; **never clears the selection** | **clears the selection** |
| Keys aimed at a link, button or dialog of the host page | left alone | standalone: handled (any non-editable target, listener on the window); document: handled only inside the root |
| Turning keys off | `keyboard: false`: no listener | no option on the standalone engine; on the document, keys exist only where `bindDocumentInput` is called; `history: false` leaves the undo and redo keys |
| A key's default | prevented only when its command acted | the binder prevents a key it acted on; with `history: false` the undo and redo keys are neither prevented nor stopped |
| Several engines on one page, focus on the body | every instance hears the key (each has its own window listener and the body is in scope): one Ctrl+Z undoes one step on every page, Delete deletes the selection of every page (by reading the code; not run) | inside a provider: one binder, one action; standalone engines: as on develop |
| Selection across pages | one selection per page; selecting on page 2 leaves page 1's selection | one selection; a plain press on page 2 clears page 1's |
| Partly erased highlight | each piece reads the whole words its rects still cover; a piece with none is removed; without a text layer each piece keeps the whole old text, unflagged | each piece reads its text char by char from its remaining rects; without a text layer the text is kept and `textStale: true`; an erase splits at every gap it opens |
| Id of an erased highlight | the first piece that survives keeps the id, others get new ids; if every piece reads no word the mark is removed | the first piece keeps the id, others get new ids; pieces are dropped only by width |
| Pointer and bounds at device pixel ratio > 1 | clamped to the CSS size (16d33e8, bfe1a1f, 20b53fd) | clamped to the page in page units |
| Saved state | `{ format: "doodl.state", version, shapeVersion, shapes }`, older files converted, newer refused | `{ version, shapes }` as at the fork |
| `ping` | one id; three presets | one id or several; seven presets; `timing`, `stagger`, `order`, `fill`, `reducedMotion` |
| Document model in the published entry | absent, by test | present, with an explicit export list |

## 5. The consumers and the line each uses

| Consumer | Line | How |
|---|---|---|
| A multi-page PDF host (all three of its UI skins) | develop's release in CI; page-aware in local development | CI pins every doodl package at 26.11.1 (the fork). Its code already looks the page-aware API up at run time (`useAnnotationDocument`, `useAnnotationDocumentRoot`, `AnnotationDocumentProvider`) and falls back to one document per page when the installed doodl lacks it. Its local development runs the page-aware line through a source link. The host's bump adapter was prepared against page-aware commit 793e5be. |
| The host's other apps | 26.11.1 | One app uses doodl-go (a showcase page); two more list doodl-react as a dependency; the host's main workspace package also reads doodl-react's tool definitions and doodl-react-pdf's `usePdfAnnotations`. |
| doodl-notes | develop | Private package in the doodl repo; uses the standalone engine with `keyboard: false` and `touch: false` and keeps its own undo. |
| doodl site and studio (apps/web in the doodl repo) | develop | `<Doodl>` for the memo canvas, `PdfAnnotationPage` per page with per-page undo, `textStyle`, `usePdfFind`. |
| doodl-go (published playground package) | both | develop: one engine per page; page-aware: one document for its PDF pages. |

## 6. Other facts that bear on the choice

- **Two entry files on the page-aware line.** The published core entry is the package root file; a second entry
  file under the source folder also exists. They drifted: `PingTiming`, `PingOrder`, `ActivationLayerRenderer`,
  `ActivationLayerFrame`, `ActivationLayerShape` and `getActivationLayerRenderer`, announced as new in the
  line's changelog (ping effects), are exported only from the unpublished file. develop deleted the second file
  (b50fc66) and guards its entries with a checked API report, which also requires every name a changelog
  announces to be exported.
- **The highlight-text package ships only with the page-view rewrite** (decided 2026-11-13, in the page-aware
  design): without the page view passing a text context, an erase keeps the stored text and flags it stale.
- **The host-owns-undo option was decided for the page-aware document only** (2026-12-06, rule 5, decisions.md
  1.8): the older `useDoodl` path stays out, on the condition that the meaning lives in the parts both paths share
  (the history and the key driver), so a later pass-through needs no second copy.
- **The multi-page host today** survives two undo stacks by capturing the undo keys in the capture phase with
  `stopPropagation`, so doodl never sees them (consumer-needs.md).

## 7. What could not be established

- Whether touch drawing works on the page-aware line in a real browser (not run; by reading, it sets no
  `touch-action`).
- The page-aware core's bundle size against develop's size budgets (not built or measured).
- Why the two trial merges differ (27 files and 105 hunks against 28 files with markers and 111 hunks; likely a
  different merge strategy or lockfile handling; the top files agree).
- Whether the host's other apps use anything beyond doodl-react's tool definitions (not read in depth).
