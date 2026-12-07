# Design: the develop line

## Packages and entries

| Package | Published | Entries (subpaths) | Role |
|---|---|---|---|
| `@n-uf/doodl` | yes | `.` | The vanilla core: shape modules, drivers, the `Doodl` engine. No dependencies. |
| `@n-uf/doodl-react` | yes | `.`, `./tool-items`, `./styles/text-layer.css` | React bindings: `<Doodl>`, `useDoodl`, the page layer and controller, the inline text editor, `ImageAnnotation`, tool definitions. |
| `@n-uf/doodl-react-pdf` | yes | `.`, `./components`, `./hooks`, `./types`, `./styles/text-layer.css` | PDF on react-pdf/PDF.js: page and viewer components, find, fit and zoom, text-layer helpers. Owns the scoped text-layer stylesheet (moved here from doodl-react on this line). |
| `@n-uf/doodl-go` | yes | `.` | A playground app as a component (toolbar, panels, PDF content). |
| `@n-uf/doodl-notes` | no (private) | `.`, `./format`, `./react`, `./embed.js` | Draw notes on live web pages for coding agents. Uses the core engine. |
| apps/web | site | — | doodl.n-uf.com: docs, demos and the studio. |

All four published packages share one version (calendar versioning, 26.11.1 today). Every published package has a
checked API report (the list of public names per entry); a test fails when the names change without the report,
when a changelog announces a name that is not exported, when two packages export different declarations under one
name without a listed reason, and when the core goes over its size budgets (gzip of a minified bundle).

## Project structure

```
packages/
  doodl/                      core (one entry file at the package root)
    index.ts                  the published entry: explicit export list
    src/
      doodl.ts                the Doodl engine class (about 2000 lines)
      config.ts               hit tolerances, handle sizes (CSS px), defaults
      tools.ts                tool configs, cursors, tool -> shape type
      types/                  geometry, style, behaviour presets, bounds policy, input, state, performance
      drivers/
        history-driver        snapshot undo stack
        keyboard-driver       key -> command, scope and editable rules
        mouse-driver          mouse, plus touch and pen via pointer events (opt-in ownsTouch)
        pointer-driver        unified pointer events (exported utility)
        render-driver         canvas, DPR, rAF, dirty rects
        selection-driver      browser text selection -> rects and text
        state-driver          serialise, deserialise, repair
        state-format          the doodl.state envelope, versions, migration
        utils/                spatial index, dirty rects, drag bounds, span-rect cache
      effects/
        activation-animation  ping presets and the registry
      shapes/
        common/               registry, dispatch (bounds, hit test, transform, render), controllers,
                              text extraction (word snap, segmenter), text finder, validation
        rect/ ellipse/ polygon/ freehand/ region/ text/ text-highlight/ select/
      document/               the fork's AnnotationDocument, history, selection, gesture lock, commands:
                              present, not exported, not used by Doodl
  doodl-react/
    src/
      doodl.tsx, use-doodl.ts                 <Doodl> and useDoodl (sizing, DPR, text style sync)
      use-text-editing.tsx, text-shape.ts,    the inline text editor and its hooks
        text-style.ts, use-text-style-sync.ts,
        shape-hiding.ts, components/text-editor.tsx
      page-annotation-controller.ts           one Doodl per page, page coordinates
      page-annotation-layer.tsx               React layer over the controller, canvas pool
      use-page-annotation.ts, transform.ts
      image-annotation.tsx, image-document.ts, image-boxes.ts   marks over an image
      canvas-pool.ts, annotation-tools.ts, tool-items.ts, tool-icons.tsx
      document-annotation/                    older DocumentAnnotationManager and history managers
                                              (exported, not wired to any page)
  doodl-react-pdf/
    src/components/   pdf-annotation-page, pdf-annotation-viewer, find-bar, zoom-controls, pdf-worker
    src/hooks/        use-pdf-annotations, use-pdf-find, use-pdf-text-layer, use-pdf-viewport-scale,
                      use-cycling-fit-mode, fit-scale
    src/utils/        text-layer and annotation display helpers
  doodl-go/           playground component
  doodl-notes/        overlay, draw session, notes format, own history, anchors, agent brief
apps/web/             site and studio
```

## Layers

```mermaid
flowchart TB
  subgraph Hosts
    W["apps/web studio"]
    N["doodl-notes overlay"]
    P["multi-page host (26.11.1)"]
  end
  subgraph ReactPdf["doodl-react-pdf"]
    V["PdfAnnotationViewer"] --> PP["PdfAnnotationPage (one per page)"]
  end
  subgraph React["doodl-react"]
    PL["PageAnnotationLayer"] --> PC["PageAnnotationController"]
    D["Doodl component / useDoodl"]
    IA["ImageAnnotation"] --> PC
  end
  subgraph Core["doodl core"]
    E["Doodl engine (one per canvas)"]
    S["shape modules, dispatch, text"]
    DR["drivers: mouse, keyboard, render, selection, history, state"]
  end
  PP --> PL
  PC -->|"createDoodl per page"| E
  D --> E
  N -->|"createDoodl, keyboard: false, touch: false"| E
  W --> D
  W --> PP
  P --> PP
  E --> S
  E --> DR
```

## Data flow

**Drawing a mark.** The mouse driver (or a touch/pen pointer) reports start, move and end in canvas units (CSS
pixels divided by the scale, clamped to the CSS size). The engine hands them to the current tool's controller,
which returns an action (preview, add, update). The engine applies the bounds policy, reads the text under a
geometric mark when a text layer is set, merges a new highlight with the ones it overlaps when `mergeHighlights` is
on, pushes a snapshot to its history, updates its spatial index, emits `shapesChange` and `stateChange`, and
schedules a render.

**Dragging.** The select controller updates shapes on each move; `shapesChange` fires per move. The first change of
a drag keeps the tracked shapes as they were; the step is pushed on release, only if something changed. Escape
puts the shapes back.

**Highlighting text.** A selection driver per instance watches the browser's selection over the text layer. On
release it gives rects and text; the highlight tool makes a mark; the eraser (`text-unhighlight`) subtracts the
rects from existing highlights, and each piece reads its words from the layer.

**PDF pages.** The viewer renders pages with react-pdf. Each page renders a page layer; each layer owns a
controller; the controller creates a `Doodl` on attach, loads the page's shapes (no bounds policy on load), and
reports `shapesChange` in page coordinates. Zoom calls `setScale` on the controller, which resizes the canvas in
place.

## State ownership

| State | Owner |
|---|---|
| Shapes of a canvas | its `Doodl` instance; for PDF pages mirrored in the page controller (page coordinates) and, in controlled mode, the host's per-page map |
| Selection | each instance (so each page) |
| Tool, style, text style | each instance; the React layer passes the same props to every page |
| Gesture in progress | each instance |
| Undo history | each instance (snapshots); none shared |
| Keys | each instance's own key driver, unless `keyboard: false` |
| Text layer | set per instance |
| Saved state | the host, through `getState`/`exportJSON` per instance, or `PageAnnotations` maps per page |

## Undo ownership

- Engine level: one `HistoryDriver` of tracked-shape snapshots per instance; max size `DEFAULT_HISTORY_SIZE`.
- React level: `useDoodl`/`<Doodl>` expose `canUndo`, `undo`, `redo` of their instance; `PageAnnotationLayer`
  and `PdfAnnotationPage` report `onHistoryChange` per page; the viewer in single mode reports the page shown.
- The studio keeps a per-page history state map and routes its Undo button to the active page's controller.
- doodl-notes keeps its own history of notes and gives the engine no keys; it clears the engine's history after
  every scroll shift (the engine's snapshots are absolute and would undo the shift).
- A multi-page host on 26.11.1 keeps one undo for its whole document and captures the undo keys before doodl sees
  them.
- The older `DocumentAnnotationManager` (global or per-page history across pages) exists in doodl-react but is not
  connected to any page layer.

## Input routing

- **Keys:** each instance adds its own listener on the window, scoped to its surface (canvas, container, page) and
  never in an editable field. Escape mid-gesture is handled wherever focus is. With focus on the body, every
  instance is in scope, so one key reaches every page's engine (by reading the code; not run). `keyboard: false`
  removes the listener; the React page layer and PDF page do not expose that option, `<Doodl>`/`useDoodl` do.
- **Pointer:** mouse events for the mouse (primary button only); pointer events for touch and pen with
  `touch-action` per tool and a hit test at finger-down to decide whether the drawing or the browser owns the touch.
  A mouse and a finger at once: the second is ignored.
- **Text selection:** one selection driver per instance, on that page's text layer only.
- **Focus:** the engine never moves focus.
