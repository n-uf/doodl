# Text selection mode "host" (i1245): as built, and the open facts

The Dossier redaction council ruled the shape (contract class: its ruling, §12). This card says what was built
and answers the facts §12.8 left open. The general version: any host that decides before a text mark is made; the
dossier's selection bar is its first user, and nothing of the bar enters doodl's names.

## As built

Set once per document, where the one text-selection driver lives (`DocumentTextSelection`, one per
`AnnotationDocument`). A page view takes no mode of its own.

```ts
type TextSelectionMode = "commit" | "host";                 // default "commit": as before

interface PendingTextSelectionPart { pageId: PageId; rects: Bounds[]; text: string }
interface PendingTextSelection {
  id: string;
  replaces?: string;
  parts: PendingTextSelectionPart[];                         // one per page, in document order
  text: string;                                              // one part: its text; several: joined by "\n"
}
interface TextSelectionPress { pending: string; continues: boolean }

// AnnotationDocumentOptions
textSelection?: TextSelectionMode;
// AnnotationDocument
get textSelectionMode(): TextSelectionMode;
setTextSelectionMode(mode: TextSelectionMode): void;
get pendingTextSelection(): PendingTextSelection | null;    // a copy
commitTextSelection(id: string): string[];                  // ids of the marks made; [] when id is not pending
cancelTextSelection(id: string): boolean;
// DocumentEvents (mode "host" only; doc.on(...))
textSelectionEnd: (selection: PendingTextSelection) => void;
textSelectionPress: (press: TextSelectionPress) => void;

// doodl-react useAnnotationDocument options
textSelection?: TextSelectionMode;
onTextSelectionEnd?: (selection: PendingTextSelection) => void;
onTextSelectionPress?: (press: TextSelectionPress) => void;
```

Choices the ruling left to the builder:

- **`pageId`, not `page: number`.** doodl's pages are `PageId` strings (`String(pageNumber)` for a PDF host).
- **Each part carries its own text.** A cross-page commit makes one mark per part, each storing its part's text;
  the top-level `text` joins them.
- **Commit parameter dropped (change 4).** A made highlight takes no style patch today: the page view creates it
  with `DEFAULT_TEXT_HIGHLIGHT_STYLE` and nothing else, and `DrawShape` has no tag field. `commitTextSelection`
  takes the id only and returns the made ids. A host that needs its own id on the mark writes it in the same
  history entry from the `shapesChange` the commit fires: `amendTransaction(meta.transactionId, …)` (origin
  `"user"`), so undo and redo carry it.
- **The tool is the record's.** A selection made with `text-unhighlight` erases when committed, whatever the tool is
  by then; the returned ids are then the marks it changed or split.
- **A commit while read-only ends the id and makes nothing** (returns `[]`), so no pending selection is left drawn.
- **The pending selection stays drawn** as doodl's preview on its pages (redrawn on a remounted view of the page);
  the browser's selection is left where the browser keeps it and cleared when the id ends, if it is still the
  record's (`clearNativeSelection`, default true).
- **The document's end.** `AnnotationDocument` has no `destroy`: the pending record lives in the document's driver
  (a `WeakMap` keyed by the document) and goes with it. The driver's own `destroy()` ends it, making and reporting
  nothing. Tool, read-only, mode and option changes, and every page unmounting, leave it pending; a commit then
  applies it through a later view of the page, or the view it was made on.
- **One path.** `commitTextSelection` calls the driver's `commitParts`, the function commit mode calls when a
  selection finishes (one transaction, one history entry, one `groupId` across pages).

## Answers to §12.8

1. **Which event moves the focus on a press: `pointerdown`.** With the document root bound (`bindDocumentInput`,
   `keyTarget: "root"`, what `useAnnotationDocumentRoot` does), the root takes focus in its `pointerdown` capture
   listener. Measured in headless Chromium (`host-selection.browser.test.tsx`): `pointerdown` → `focusout` of a
   focused control outside the root → `mousedown` → doodl's `textSelectionPress`. So a bar's leave comes **before**
   doodl's press report, and the adapter's hold (change 1) is needed: mark the press at `pointerdown` on the page
   area and act on a held leave only after that press's `mousedown` dispatch. Without a bound root the browser
   moves focus as `mousedown`'s default action, after the report.
2. **The per-page driver.** In this source every page view goes through the document-wide driver; the per-page
   `SelectionDriver` is still exported (`createSelectionDriver`) but no view or `Doodl` uses it, and it has no
   host mode to be given. The pinned release (26.11.1) has only the per-page path and no host mode at all, so the
   dossier's half lands with the bump to the release that has this (the ruling's "Landing").
3. **One change per transaction, reported per page.** A commit is one transaction and one history entry. doodl
   fires `shapesChange` once per touched page, each with the same `meta.transactionId`, then one `change` with
   every page id. A page-break selection's commit (and its undo, and its redo) is therefore two `shapesChange`
   and one `change`. One plan write per transaction: group by `transactionId`, or write on `change`.
4. **The style patch type: none.** See "Commit parameter dropped" above.
5. **The bar and doodl's key scope.** doodl's keys act only while focus is in the root's document part, or with
   nothing focused after a press inside it. A bar drawn **outside the root**, or inside it under the root's
   `outside` selector (the dossier passes its side panels there), is outside the key scope: with focus on it,
   Delete, Backspace and Ctrl+Z reach nothing. A bar inside the root and not matched by `outside` is inside the
   scope, and a focused button there does hear them. Where the kits draw it is not in this repo; the kits must
   draw it outside, or the dossier adds its selector to `outside`. Separately, no doodl key acts on a pending
   selection itself (change 8): Escape, Delete, Backspace, undo, redo, select-all and the arrows leave it as it was.

## Tests and red controls

- `src/drivers/__tests__/host-text-selection.test.ts`: one property per rule of §12.7 (the doodl half), with
  seeded random runs of gestures and calls.
- `../doodl-react/src/__browser__/host-selection.browser.test.tsx`: a double then a triple click at 30, 150 and
  300 ms, a Shift-extend, a drag, a press outside, and the focus order, in headless Chromium.
- Red controls: `scripts/host-selection-mutants.mjs` (h1 to h16) and doodl-react's
  `scripts/host-selection-mutants.mjs` (rh1 to rh3), run by the repository's `scripts/mutants.mjs`.
