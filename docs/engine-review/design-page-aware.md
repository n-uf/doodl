# Design: the page-aware line

## Packages and entries

| Package | Published | Entries (subpaths) | Role on this line |
|---|---|---|---|
| `@n-uf/doodl` | yes | `.` | The core, now with the document model, the page view and the input binder exported; `Doodl` rewritten on them. |
| `@n-uf/doodl-react` | yes | `.`, `./tool-items`, `./styles/text-layer.css` | Adds `AnnotationDocumentProvider` and the document hooks; the page layer and controller join a shared document by page id, or keep a private one-page document. The older `DocumentAnnotationManager` becomes a deprecated adapter over the document. |
| `@n-uf/doodl-react-pdf` | yes | `.`, `./components`, `./hooks`, `./types` | The viewer runs all its pages on one document (creates one or adopts the host's); `usePdfDocumentFile`. |
| `@n-uf/doodl-go` | yes | `.` | The playground's PDF content runs on one document; toolbar Undo/Redo and the selection count come from it. |
| doodl-notes | — | — | Not on this line (it forked before the package existed). |

No API report or size budget check exists on this line (they were added on develop after the fork). The core has
two entry files that have drifted: the published one at the package root and a second one in the source folder
(facts.md section 6).

## Project structure

```
packages/
  doodl/
    index.ts                  published entry (explicit export list, now with the document model)
    src/
      index.ts                second entry file (not published; drifted)
      doodl.ts                Doodl = one-page document + one page view + binder on window (777 lines)
      page-view.ts            PageView: render, hit test, pointer input, controllers for one page (1188 lines)
      document/
        annotation-document   the document: marks by page, selection, tool, style, readOnly, active page,
                              gesture lock, history, pending pings, events (no DOM)
        document-history      transactions, patches, coalescing, document or per-page mode, or none
        document-selection    ids in order, grouped by page, stable snapshots
        document-commands     delete, undo, redo, escape, selectAll, nudge (pure)
        gesture-lock          one gesture at a time; polygon finishing rule
        input-binder          bindDocumentInput: keys, root focus, gap clicks, outside parts
        types                 the public document types
      drivers/
        document-text-selection   one text-selection driver per document, splits a range by page
        keyboard-driver       key -> command; per-event accept filter; history: false leaves undo keys;
                              opt-in select-all and nudge
        mouse-driver, pointer-driver, render-driver, selection-driver, history-driver, state-driver, utils/
      effects/
        activation-animation  ping presets (seven) and the registry, with layer renderers
        ping-plan             several ids: timing, stagger, order, reduced motion
        layer-lifetime        the shared spotlight dim's fade level
      shapes/
        common/utils/text-layer-map   one map of a text layer for extraction and search
        common/utils/text-region      outline geometry for shape-precise extraction
        text-highlight/text-derive    a highlight's text from its rects; textStale
        rect/ ellipse/ polygon/ freehand/ region/ text/ text-highlight/ select/ (as at the fork)
  doodl-react/
    src/document-annotation/
      annotation-document-provider    context with one document
      use-annotation-document         create or adopt; tool/style/readOnly/shapes sync; callbacks
      use-annotation-document-root    ref callback that calls bindDocumentInput
      use-document-selection          useDocumentSelection, useDocumentHistory (useSyncExternalStore)
      document-annotation-manager, global-history, per-page-history, use-document-annotations
                                      deprecated adapters over the document
    src/page-annotation-controller.ts facade: page view of a shared document, or a standalone Doodl
    src/page-annotation-layer.tsx     joins the provider's document by pageId; zoom resizes in place
    src/doodl.tsx, use-doodl.ts       <Doodl> and useDoodl (standalone engine)
    src/styles/text-layer.css
  doodl-react-pdf/
    src/components/pdf-annotation-viewer   one document for all pages, its root bound with the binder
    src/components/pdf-annotation-page     pageId (default: page number)
    src/hooks/use-pdf-document-file        File -> object URL
  doodl-go/            PdfContent on one document
```

## Layers

```mermaid
flowchart TB
  subgraph Hosts
    P["multi-page host (source link)"]
    G["doodl-go playground"]
  end
  subgraph ReactPdf["doodl-react-pdf"]
    V["PdfAnnotationViewer (creates or adopts the document, binds its root)"] --> PP["PdfAnnotationPage (pageId)"]
  end
  subgraph React["doodl-react"]
    PR["AnnotationDocumentProvider, useAnnotationDocument, useAnnotationDocumentRoot"]
    PL["PageAnnotationLayer (pageId)"] --> PC["PageAnnotationController (facade)"]
    D["Doodl component / useDoodl"]
  end
  subgraph Core["doodl core"]
    AD["AnnotationDocument (all pages)"]
    PV["PageView (one per page)"]
    B["bindDocumentInput (one per document)"]
    E["Doodl = one-page document + view + binder on window"]
    S["shape modules, drivers, text map"]
  end
  P --> PR
  P --> PL
  G --> V
  PP --> PL
  PC -->|"with a document: createPageView"| PV
  PC -->|"without: createDoodl"| E
  D --> E
  PR --> AD
  PR --> B
  PV --> AD
  B --> AD
  E --> AD
  E --> PV
  E --> B
  PV --> S
```

## Data flow

**Drawing a mark.** The page view hears `pointerdown` on its canvas (primary button), converts to page units,
captures the pointer, and asks the document for the gesture (`beginGesture(pageId, …)`; refused if another runs,
except that an open polygon on another page is finished or dropped first). Moves update the gesture's working
copies (`setPreview`), clamped to the page; only the view redraws; the host hears nothing (an optional
`gesturePreview` event exists). On pointer-up the view reads the text under the committed marks (only marks whose
geometry changed), and commits: one transaction with patches, the selection after it (`"new"` by default), one
history entry. The document then invalidates the views of the touched pages, emits `shapesChange(pageId, shapes,
meta)` per page, `change` once, and `selectionChange` and `historyChange` when they changed.

**Text across pages.** One text-selection driver per document watches the browser's selection, splits the range by
the text layers of the pages it crosses, shows a preview on each view, and on release calls each page view's
`applyTextSelection(rects, text, { groupId })` inside one `transact`, so one undo removes all parts.

**Host syncs.** `setPageShapes(pageId, shapes)` replaces one page's marks without history, keeps the selection of
marks that survive, keeps unchanged marks' identity, and does nothing when the list is structurally equal. The React
`shapes` props and maps call it per changed page.

**Undo.** `undo()` takes the latest entry (document mode) or the latest entry touching a page (per-page mode),
applies the inverse patches, restores the selection from before, emits per-page `shapesChange` with origin
`"undo"`, and `historyApplied { pageIds }` so the host can scroll there. The PDF viewer in single view follows an
undo to its page.

**Locate and ping.** `locate(id)` emits `locate { id, pageId, bounds }`; a ping for a page with no attached view is
queued and played when one attaches.

## State ownership

| State | Owner |
|---|---|
| Marks of every page (each tagged with its `pageId`) | the document; a page's list is replaced, never mutated, on each change |
| Selection | the document (one); views draw their page's share |
| Tool, style, read-only | the document; React props set them only when given |
| Active page | the document (last press, else the selection's page, else the host) |
| Gesture | the document's lock; the view that began it holds a handle and the working copies |
| Undo history | the document (one; or none with `history: false`) |
| Keys, root focus, gap clicks | the binder (one per document) |
| Text layer, scale, canvas, rendering options, merge options | each page view |
| Pending pings | the document, per page, until a view attaches |
| Standalone `Doodl` | a private one-page document (page `"main"`), one view, one binder on the window |

## Undo ownership

- Core: one `DocumentHistory` per document. Modes: one stack (`"document"`, default), `"per-page"`, or none
  (`history: false`, read once). `maxEntries` 100, `coalesceMs` 800 by default.
- `amendTransaction` lets a host attach derived marks to the latest entry (so one undo removes a mark and, for
  example, its linked search highlights).
- React: `useDocumentHistory(doc)` for buttons; `useAnnotationDocument({ onHistoryChange })`; the page layer's and
  page's own `onHistoryChange` is deprecated (every mounted page reports the same document-wide state); the
  controller facade's `undo`/`redo`/`canUndo`/`canRedo` go to the document.
- The standalone `Doodl` keeps the old `canUndo`/`undo`/`redo`/`historyChange` names over its private document.
- A host that owns undo creates the document with `history: false`; nothing in doodl records, and the undo keys pass
  through untouched.

## Input routing

- **Keys:** one `KeyboardDriver` per document, created by `bindDocumentInput`. With a root (`useAnnotationDocumentRoot`
  or the viewer's own root), it listens on the document node with a per-event filter: focus inside the root and not
  in an outside part; with nothing focused, only after a press inside. The root gets `tabIndex=0` if it has none and
  takes focus on any press inside it (capture phase, no scroll). The standalone `Doodl` binds with no root and
  `keyTarget: "window"`, without extended keys.
- **Delete** is offered first to the page views (vertex deletion while editing), then run as a document command.
  **Escape** with no gesture first drops view-local modes (vertex editing), then clears the selection.
- **Pointer:** each page view listens to `pointerdown` and hover on its canvas and to move/up/cancel on the window
  while pressed, with pointer capture. Touch and pen arrive as pointer events; no `touch-action` is managed.
- **Gap clicks:** a press in the root, outside every page view, inside the gap area if one is named, clears the
  selection (Shift keeps it). Presses on interactive elements (inputs, buttons, links) and in outside parts are
  ignored by the binder.
- **Text selection:** one driver per document across all pages with a text layer.
