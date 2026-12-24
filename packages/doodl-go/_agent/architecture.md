# doodl-go architecture

A ready-made studio, `DoodleGo`, made of `@n-uf/doodl-react`, `@n-uf/doodl-react-pdf` and themed blocks.

```mermaid
flowchart TD
  DoodleGo --> textDoc[(text document)]
  DoodleGo --> pdfDoc[(PDF document, usePdfAnnotations)]
  DoodleGo --> DoodlCanvas --> textDoc
  DoodleGo --> PdfContent --> pdfDoc
  DoodleGo --> blocks["ToolSidebar, StyleBar, ArrangeBar, ShapeExplorer, Toolbar, ..."]
```

## Files

| Folder | What it owns |
|---|---|
| `doodle-go.tsx` | the composition: two documents, and what each control does to the one that is shown |
| `src/tokens` | themes; the tools of the sidebar with keys, icons and the style each begins with |
| `src/hooks` | theme, canvas size, tool shortcuts |
| `src/ui-blocks` | the public blocks, each usable alone |
| `src/studio` | parts of `DoodleGo` that are not public: the text frame, the marker panel, a drag |
| `src/arrange.ts`, `src/export-page.ts`, `src/shape-text.ts` | turning the selection, SVG and PNG, the text of a shape |

## Rules

- **The document is the state.** The active tool, the style, the selection, the undo and the object count are read with
  `useDocument`. There is no copy of them in React state; only the tool and the style are set on both documents, so
  a change of mode keeps them.
- **An undo for each page** (`createHistory({ mode: "per-page" })`), and every control is one step of it: order, turning
  and clearing too.
- **The marker look is this package's.** `renderConfig` defaults to `{ markupRenderer: organicMarker() }` here only;
  `doodl-react` and `doodl-react-pdf` paint highlights crisp. A host's `renderConfig` replaces it, and hides the marker panel.
- **Tools draw in the document's style.** The studio sets a style with each tool and remembers what the user made of it.
- **No name of another doodl package is declared again.** What belongs to one is re-exported from there;
  `COLLISION_ALLOWLIST` in `scripts/api-report.mjs` is empty.
