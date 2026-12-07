# What the consumers need

Four consumers depend on the engine. For each: what it needs, written as requirements. The multi-page host's
section is the substance of a note its owners wrote for this review; it says itself that it is a list of
requirements and **not a vote** for either line: any model that meets them works for it. The other three sections
were read from their code, because those consumers have no owner note.

Terms: a **host** is the app that embeds doodl. **Host owns undo** means the app keeps the undo stack and doodl
records nothing.

---

## 1. A multi-page PDF host (the host owns undo)

A multi-page PDF workspace where one set of marks is edited in several panes. Today it pins the 26.11.1 release
(the fork point). An adapter for its next bump was prepared against the page-aware line.

### Hard requirements

1. **The host owns undo across pages and panes** (see decisions.md 1.7). The host keeps one undo manager; one key
   press is one host step, whichever pane or page made the mark. doodl must be able to record nothing:
   - no history entries;
   - the undo and redo keys neither prevented nor stopped (the event passes on untouched);
   - `undo`, `redo` and `canUndo` return false, and so does `amendTransaction`;
   - no `historyChange` or `historyApplied` events;
   - `shapesChange` still carries a transaction id, so the host can tie a change to its own step.

   A per-page engine with its own undo that cannot be turned off breaks this: there are two undo stacks, and a key
   on one page undoes a mark made on another, out of order. Today the host survives by catching the keys in the
   capture phase and stopping them, so doodl never sees them. That is a workaround, not a contract.
2. **No merge on create, set per host**: `mergeHighlights={false}`, so every new mark keeps its own box and term.
   And **a selection's own spans still join** (through `selectionOptions`), so a fresh highlight is one capsule per
   line.
3. **Find with a host rule**: `matchMode: "substring"` plus `accept(text, start, end)`, applied before the overlap
   merge and before boxes are made. The host's note calls this "already integrated cleanly on develop"; that is
   true of the integration branch (see facts.md), not of develop's head.
4. **One mark has one id across pages.** The host addresses marks by id. A mark split by an erase keeps its id on
   the main piece; new pieces get new ids. Ids carry a creation time in milliseconds (`shape-<time>-<random>`) and
   the host orders its rows by it. Keep that stamp, or give a creation rank instead.

### What it calls (on the page-aware line)

- `useAnnotationDocument({ tool, style, readOnly, history })`, with `history` either options or `false`, read once
  at creation.
- `useAnnotationDocumentRoot(doc, { outside, gapArea })`, which returns a ref callback for the workspace root.
- `<AnnotationDocumentProvider document>`; `useAnnotationDocumentContext()` in tests only.
- `PageAnnotationLayer` props: `pageId`, `pageWidth`, `pageHeight`, `scale`, `textLayerElement`, `tool`, `style`,
  `shapes`, `enabled`, `mergeHighlights`, `selectionOptions`, `onShapesChange`, `onHistoryChange` (deprecated,
  still passed), `controllerRef`, `className`.
- `PageAnnotationController`: `select(ids)`, `getShapes()`, `ping(id, { color })`; the type `PageAnnotations`.
- `usePdfFind` with `accept`.
- In tests: `AnnotationDocument` `transact`, `getShape`, `on`, `canUndo`, `undo`, `amendTransaction`, and
  `ShapesChangeMeta.transactionId`.

### What it does not care about

- Touch and pen input, the text tool, constant-size hit areas: welcome, no dependency.
- `keyboard: false` and "Escape never clears the selection": fine while requirement 1 holds. The host owns the
  undo keys and does not rely on doodl's Escape.
- The text kept by a partly erased highlight: the host re-reads the text under a mark itself. Either rule works,
  as long as the id rule in requirement 4 holds.

### Timing

The host waits for the full release that meets requirements 1 to 4. It does not want a partial bump to develop's
engine: that would need a second adapter path and a second bump, and it would not carry `history: false` or
`mergeHighlights` and `selectionOptions` on a shared document.

### How each line meets these today (from facts.md)

| Requirement | develop head | page-aware head |
|---|---|---|
| 1. Host owns undo | No option. Each page's engine keeps its own snapshot undo. `keyboard: false` keeps keys away, but the engine still records steps | `history: false` on the document; not on the standalone `Doodl` |
| 2. No merge on create, spans still join | `mergeHighlights` exists on the page layer; `selectionOptions` is not forwarded by the page layer | Both, on the page layer |
| 3. Find with accept | Not on the head; on the integration branch | On the line |
| 4. One id across pages; erase keeps id; time stamp | Pages are separate engines, so a mark cannot span pages; erase keeps the id on the first surviving piece; same id generator | `groupId` ties the pieces of a cross-page mark, each piece has its own id; erase keeps the id on the first piece; same id generator |

---

## 2. doodl-notes (private package, develop only)

A sticky-notes overlay for web pages: each note can carry a small drawing. It exists only on develop.

### How it uses the engine

- One `Doodl` per open note's canvas, created with `keyboard: false`, `touch: false` and `boundsPolicy: "allow"`.
- Engine members it calls: `setShapes`, `clearHistory` (after a scroll shift moves the shapes), `select`,
  `deselectAll`, `getShapes`, `getAllShapes`, `getSelectedIds`, `setTool`, `setStyle`, `setDimensions`, the
  `selectionChange` and `shapesChange` events, `destroy`.
- It relies on `setTool` cancelling a press under way.
- Pure helpers it uses from the core entry: `getShapeBounds`, `extractShapeText`, `simplifyPath`, `renderShapes`,
  `isPointInShape`, `transformShape`, `getCombinedBounds`, `getHandleCursor`, `hitTestHandle`,
  `DEFAULT_HIT_TOLERANCE`, `HANDLE_HIT_TOLERANCE`.
- It keeps **its own undo history**, outside doodl. So it is a second host that owns undo, and it lives with doodl's
  own history today by calling `clearHistory` and by turning keys off.
- Its saved notes format stores `shapes: DrawShape[]` in anchor pixels, so the shape format is part of its file
  format.

### Requirements read from this

1. Keys can be turned off per engine (`keyboard: false` on develop).
2. Pointer input for touch can be turned off per engine (`touch: false` on develop).
3. `setShapes`, `clearHistory`, selection, tool and style, `setDimensions` and the two events keep their meaning.
4. The pure geometry and hit-test helpers stay in the entry with their current arguments (develop's form, including
   the optional view argument for hit tests).
5. A host-owned undo is possible (today it is done by clearing doodl's history; an explicit "record nothing" option
   would serve it as well as the multi-page host).
6. `DrawShape` stays readable by its saved format.

---

## 3. The doodl web app (studio and site, develop)

The project's own site and demo studio.

### How it uses the engine

- A `<Doodl>` canvas (memoised) for the free canvas.
- `PdfAnnotationPage` per page for PDFs, with **undo per page**: it listens to `onHistoryChange` on each page and
  routes the toolbar's undo to the active page's controller.
- Passes `textStyle` (the text tool) and `mergeHighlights`.
- Uses `usePdfFind`, `isEditableKeyboardTarget`, `setMarkerSettings` and other helpers.
- The page-aware line's copy of the web app is older and uses only `doodl` and `doodl-go`.

### Requirements read from this

1. The text tool and text style (develop only).
2. Per-page history reporting and per-page undo routing, or an equivalent the studio can switch to (the page-aware
   document offers a `"per-page"` history mode and `undo(pageId)`).
3. `isEditableKeyboardTarget` keeps a form the studio can call.
4. The `<Doodl>` component sizes itself (develop lets `width` and `height` be omitted).

---

## 4. doodl-go and the multi-page host's other apps

- **doodl-go** (the playground package) is inside the doodl repo and moves with whichever line wins; its 61 public
  names are the same on both lines.
- **The multi-page host's other apps** pin 26.11.1 for every doodl package. Only the host's main workspace code
  calls the page-aware API, and it looks the API up at run time and falls back to one document per page. How deeply
  the host's other screens use the engine beyond that was not established.

---

## Added 2026-12-06: the doodl libraries hub's constraints (from n-uf/doodl#95, its reply)

The hub that owns develop's packages (engine, React and PDF bindings, doodl-notes) answered for doodl-notes and the
web studio. Hard constraints, as it stated them:

1. **`createDoodl` stays a one-page engine with today's behaviour.** doodl-notes calls it once per page overlay
   with `keyboard:false`, `touch:false`, `boundsPolicy:"allow"`, and relies on touch handling, key scoping,
   `updateShapes` as one undo step, the versioned `doodl.state` and constant hit areas.
2. **The published 26.11.1 API keeps working as a facade.**
3. **Views mount and unmount while the document's state stays.** The studio mounts one `PdfAnnotationPage` per
   visible page (pages 1–2 plus an IntersectionObserver band of ±1800 px), so engines are created and destroyed on
   scroll.

Its view: nothing on its side rules out C1, under constraint 1. It asks that the sub-questions (keys, erased-text,
public API) be settled in one joint design review before either line moves further.

Its in-flight work since 713a720: #96 touch-marker (train 60; `selection-driver.ts` and one line of `doodl.ts`),
a marker path-cache fix, a freehand hit test along the curve, and an area text-capture rule (new
`area-text-extract.ts` plus the shapes' text-extract wiring). Holding: a dead-code trim, parking `document/`, and a
planned `doodl.ts` restructure (input/view plumbing, one save envelope, lazy `stateChange`, a `ShapeModule.scale`
seam, on-demand frames, reader tolerance for unregistered shape types).
