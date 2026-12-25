# doodl-go architecture

A ready-made studio, `<DoodleGo />`, over hooks and blocks that can be used without it. Four script entries and three
stylesheets; the PDF part is a subpath of its own that the others never import.

```mermaid
flowchart TD
  root[". (DoodleGo)"] --> blocks["./blocks"]
  root --> headless["./headless"]
  blocks --> headless
  pdf["./pdf (pdfMode)"] --> headless
  headless --> core["@n-uf/doodl, @n-uf/doodl-react"]
  pdf --> rpdf["@n-uf/doodl-react-pdf (index and /hooks), react-pdf"]
  root -. "the pdf prop: a StudioPdfAdapter" .-> pdf
```

## Files

| Folder | What it owns |
|---|---|
| `src/doodle-go.tsx` | the composition: what goes on between the parts (the file, the margins, a mark that is located, Escape, the ref, the slots) |
| `src/headless` | the state (`useStudioController`), the marks (`createMarkIndex`, `useMarkIndex`), styles of tools and marks, keys, the container's size, and every contract (`types.ts`) |
| `src/blocks` | the parts, each usable alone: bar, tool rail, property strip, sheet, margins, leader line, popover, toast |
| `src/pdf` | `pdfMode()`, the desk, its controls and find bar, the worker, and the text of pages that are not on screen |
| `src/styles` | `tokens.css`, `styles.css`, `pdf.css`: public files, copied to `dist` as they are |
| `src/internal` | the kinds of shapes, until they are in a lower package |

The DOM is `.dg-root` (the host's size, the theme) > `.dg-shell` (the size container `dg-studio`) > `.dg-grid` (the layout) >
the parts. Popovers, the toast and the leader line are in the grid too, so nothing leaves the studio.

## Rules

- **The document is the state.** Shapes, selection, tool, styles and undo are read from the `DoodlDocument`; the controller
  keeps only what a document has no place for. Each mode has a document that lives as long as the studio.
- **The PDF part comes in by a prop.** `.`, `./headless` and `./blocks` import nothing of a PDF package, statically or not.
  They know the types of `StudioPdfAdapter` and `StudioPdfSlice`. `<DoodleGo />` hands the rest of the `pdfMode()` handle to
  the adapter's desk. The desk goes with its mode, so the file that is open is kept in `<DoodleGo />`.
- **No import does anything.** `react-pdf` and `pdfjs-dist` are loaded, and the worker is set up, when a file opens
  (`ensurePdfWorker` is async for that): `react-pdf` writes over a host's `workerSrc` as soon as it is imported. No script imports a stylesheet; `./pdf` takes
  its hooks from `@n-uf/doodl-react-pdf/hooks`, as the `/components` of that package import one.
- **The marker is `.`'s.** `./headless` paints crisp and has no way to `organicMarker`; `<DoodleGo />` gives the controller a
  `markerRenderer`, one function for the whole page. A host's `renderConfig` replaces it and hides the marker's look.
- **Sizes are the container's.** `STUDIO_BREAKPOINTS` and the `@container` rules have the same steps. No `vh`, nothing `fixed`.
- **Escape has one order**: popover, find bar, margins over the page, gesture, selection. What opens, popovers
  too, registers on the studio's own `EscapeStack`, so a key in one studio closes nothing in another. A popover outside of a
  `<DoodleGo />` listens for itself, and the find bar's own field takes the key before it gets to the stack.
- **A state changes colour, never size**, and what appears or goes does so by a transition of `--dg-fast` or `--dg-mid`.
- **No name of another doodl package is declared again.** `COLLISION_ALLOWLIST` in `scripts/api-report.mjs` is empty.

## Checks

`src/__tests__/bundle-purity.test.ts` measures six bundles and the three stylesheets against their ceilings, looks for what
must not be in each in the files esbuild read and in the imports it left, and loads the built files in Node to see that an
import does nothing, `./pdf` also beside the real `react-pdf` and `pdfjs-dist`. A ceiling is raised there, with the reason, never worked around.
