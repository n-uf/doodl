# doodl-react architecture

React components and hooks over one `DoodlDocument` of `@n-uf/doodl`. The document is the only state: no component
keeps a copy of the shapes, the tool, the selection or the undo. See [_agent/architecture.md](../../../_agent/architecture.md) for repo-wide tiers, canonical v2.x terms, and invariants.

```mermaid
flowchart TD
  DoodlCanvas --> PageAnnotationLayer
  ImageAnnotation --> PageAnnotationLayer
  PageAnnotationLayer --> useAttachedView["useAttachedView: mountView on a pooled canvas"]
  PageAnnotationLayer --> bindTextLayer["bindTextLayer of /text-layer"]
  PageAnnotationLayer --> useTextEditing --> TextEditor
  PageAnnotationLayer --> props["useDocumentSettings, useDocumentEvents, useDocumentKeyboard"]
  useAttachedView --> doc[(DoodlDocument)]
  bindTextLayer --> doc
  useTextEditing --> doc
  props --> doc
  useDocument --> doc
  usePageShapes --> doc
```

## Files

| File | What it owns |
|---|---|
| `annotation-document.ts` | `createAnnotationDocument`, its tools and schema, and `setPageShapes` |
| `document-context.tsx` | the provider, `useDocument`, `usePageShapes` (`useSyncExternalStore`) |
| `use-page-view.ts` | a `PageView` for the life of a canvas, and its options as they change |
| `page-annotation-layer.tsx` | one page over whatever shows it |
| `doodl-canvas.tsx` | a layer that sizes itself, with a text layer under it |
| `image-annotation.tsx`, `image-document.ts`, `image-boxes.ts` | marks on an image: the space, saving, COCO and others |
| `use-text-editing.tsx`, `text-shape.ts`, `components/text-editor.tsx` | typing text on a page |
| `use-document-props.ts`, `use-document-keyboard.ts` | props to the document, its events to props, its keys |
| `annotation-tools.ts`, `tool-icons.tsx`, `tool-items.ts` | the tools for a toolbar |
| `annotation-display.ts` | label, icon and order of a mark by its type; `doodl-react-pdf` re-exports them |
| `canvas-pool.ts` | canvases that pages of a scrolling list use again |

## Rules

- **Page units.** Shapes are in page units everywhere. Only the view has the scale and the offset; nothing here
  multiplies a coordinate by it but the text editor, which is DOM.
- **What moves is not React's.** Previews are in `doc.ephemeral`. `useDocument` and `usePageShapes` do not listen to
  it (`document-context.test.tsx` counts the renders).
- **Props in, once.** A prop is written to the document when the prop itself changes, never on every render, so what
  the host sets on the document in between stays.
- **What comes in by `shapes` is no edit.** It is a transaction of the core's origin `"sync"`: `onShapesChange` does
  not report it, and no history records it. So a drawing that is loaded late is not taken away by Ctrl+Z, and a host
  that rounds what it is given and passes it back loses no undo.
- **A document is not ended.** One that a component makes holds no element, listener or timer; it goes with the
  component, and a StrictMode remount finds it as it was.
- **A new size is one write.** Pixel ratio cap, scale and size reach the view in that order, and the last one paints,
  so the buffer never has a size that fits neither.
- **Text being edited stays in the document.** An ephemeral entry hides it (`hidesIds`), so a save in the meantime has it.
- **Importing starts nothing.** The pool's timer runs only while the pool holds a canvas.
