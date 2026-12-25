# doodl repository architecture (v2.x / 27.1.1)

Canonical architecture guide for `@n-uf/doodl*` packages and apps. Read this and the target package's `_agent/architecture.md` before designing or editing.

```mermaid
flowchart TD
  core["@n-uf/doodl (10 subpaths: ., /shapes, /render, /models, /text-layer, /history, /keyboard, /effects, /export, /state)"]
  react["@n-uf/doodl-react (., /tool-items)"]
  rpdf["@n-uf/doodl-react-pdf (., /components, /hooks, /types, /unstyled, /styles.css)"]
  go["@n-uf/doodl-go (see packages/doodl-go/_agent/architecture.md)"]
  notes["@n-uf/doodl-notes (., /format, /react, /lazy, script IIFEs)"]
  live["@n-uf/doodl-notes-live (., /doodl-notes-live.js)"]
  web["apps/web"]
  nsite["apps/notes-site"]
  pocket["apps/phone-pocket"]

  react --> core
  rpdf --> react
  rpdf --> core
  go --> core
  go --> react
  go -. "./pdf" .-> rpdf
  notes --> core
  live -. "peer" .-> notes
  web --> core
  web --> react
  web --> rpdf
  web --> pocket
  nsite --> core
  nsite --> notes
  nsite --> live
```

## Canonical glossary (v2.x vs retired v1)

Use only the canonical v2.x symbols and paths in new code, tests, docs, and prompts.

| Canonical v2.x | Package / entry | Retired v1 / non-canonical |
|---|---|---|
| `DoodlDocument`, `createDocument` | `@n-uf/doodl` | `DocumentCore`, `AnnotationManager` |
| `PageView`, `mountView` | `@n-uf/doodl` | `PageController`, `createCoreDoodl`, `parts.ts` |
| `Schema`, `createSchema` | `@n-uf/doodl` | global shape registry |
| `ModelSchema`, `createModelSchema` | `@n-uf/doodl/models` | headless core without split models |
| `ShapeDef`, `defineShape` (`ShapeModel` + `ShapePainter` + optional `toSVG`) | `@n-uf/doodl`, `./models`, `./render` | `ShapeModule` |
| `ShapeRenderer`, `createRenderer` | `@n-uf/doodl/render` | `RenderDriver` |
| `ToolDef`, `defineTool`, `standardTools`, `drawingTools` | `@n-uf/doodl`, `./shapes` | `DrawingController`, `TOOL_CONFIGS` in `src/tools.ts` |
| `TextMarkupShape` (`type: "text-markup"`), `textMarkupTool`, `textEraseTool` (`id: "text-erase"`) | `@n-uf/doodl/shapes`, `./text-layer` | `type: "text-highlight"`, `"text-unhighlight"` |
| `createHistory` | `@n-uf/doodl/history` | `HistoryDriver` |
| `effectsPlugin`, `createEffects` | `@n-uf/doodl/effects` | `enablePing`, `defaultActivationAnimation` |
| `bindKeyboard` | `@n-uf/doodl/keyboard` | `KeyboardDriver` |
| `bindTextLayer` | `@n-uf/doodl/text-layer` | `SelectionDriver`, `textHighlighter()` |
| `SerializedDocument` (`STATE_VERSION = 2`), `parseState`, `parseV2State`, `serializeState`, `migrateV1State` | `@n-uf/doodl/state` | `StateDriver`, `SerializedPageAnnotations` |
| `DocumentTransaction` (`origin`: `"user" \| "host" \| "sync" \| "undo" \| "redo" \| "host-undo"`, or custom e.g. `"remote"`) | `@n-uf/doodl` | ad-hoc change flags |
| `EphemeralEntry` (`doc.ephemeral`) | `@n-uf/doodl` | `PointerDriver`, React preview state |
| `PdfPageShapes`, `pdfPageId`, `PdfZoomControls` | `@n-uf/doodl-react-pdf` | `PageAnnotations`, `ZoomControls` |
| `getAnnotationType`, `getAnnotationDisplayInfo`, `ANNOTATION_TYPE_LABELS`, `ANNOTATION_TYPE_ICONS`, `ANNOTATION_TYPE_ORDER` | `@n-uf/doodl-react` (re-exported by `doodl-react-pdf`) | declared in `@n-uf/doodl-react-pdf` |
| `@n-uf/doodl-react-pdf/unstyled` + `react-pdf/dist/Page/TextLayer.css` then `@n-uf/doodl-react-pdf/styles.css` | `@n-uf/doodl-react-pdf` | implicit CSS in `/components` (deprecated; removed in `28.1.0`) |
| `doodl-notes.loader.js`, `mountLazy`, `<DoodlNotes lazy />` | `@n-uf/doodl-notes`, `./lazy`, `./react` | eager-only embed |

## Repo-wide architectural invariants

- **Single-source `DoodlDocument` state.** Shapes, selection, tool, styles, and undo live in `DoodlDocument`. No React component or UI shell keeps a copy; transient previews and pointers live in `doc.ephemeral` so pointer moves never trigger React re-renders.
- **Compositional zero-duplication facets.** Built-in shapes split geometry (`model.ts`) from painting (`paint.ts`) and compose into `ShapeDef` with `defineBuiltIn` (custom shapes use `defineModel`, `definePainter`, `defineShape`). `mountView` enforces a compile-time `Schema` guard so headless `ModelSchema` documents cannot be mounted to a canvas.
- **Per-module ESM, side-effect-free imports, and `@n-uf/source` HMR.** [packages/doodl/tsup.config.ts](../packages/doodl/tsup.config.ts) emits one `.mjs` per source file for consumer chunk splitting; `@n-uf/doodl` declares `"sideEffects": false` and other packages list only CSS/script entries. Every public `exports` subpath must declare `"@n-uf/source"` pointing at its `.ts`/`.tsx` source for live HMR and `scripts/api-report.mjs`.
- **Export hygiene.** Keep `COLLISION_ALLOWLIST = []` in [scripts/api-report.mjs](../scripts/api-report.mjs). Re-export shared declarations verbatim so `api.txt` records `<- @n-uf/x`. Run `node scripts/api-report.mjs --all` after any export change.
- **Zero-dependency core & zero cross-imports with UI kits.** `@n-uf/doodl` has zero runtime dependencies and zero DOM/UI coupling. No `@n-uf/doodl*` package imports `@n-uf/angiospermae`, `@n-uf/harbuz`, or `@n-uf/kavun` (or vice versa); `ToolItemLike` in `@n-uf/doodl-react/tool-items` is a structural twin.

## Enforced size & security budgets

All gzip limits are measured deterministically with pako level-9 gzip.

| Package | Profile / bundle | Gzip-9 limit | Metafile / security rule | Enforced by |
|---|---|---|---|---|
| `@n-uf/doodl` | `single-shape` | <= 3,450 B | Excludes other shapes, tools, `view/`, plugins, `export/`, `state/` | [scripts/api-report.mjs](../scripts/api-report.mjs) |
| `@n-uf/doodl` | `render-only` | <= 9,500 B | Excludes `export/` | [scripts/api-report.mjs](../scripts/api-report.mjs) |
| `@n-uf/doodl` | `headless-doc` | <= 11,500 B | Excludes `export/`, `view/`, `kernel/cursors` | [scripts/api-report.mjs](../scripts/api-report.mjs) |
| `@n-uf/doodl` | `lean-interactive` | <= 22,100 B | Excludes polygon/text/markup/marker, `history/`, `keyboard/`, `effects/`, `text-layer/`, `export/`, `state/` | [scripts/api-report.mjs](../scripts/api-report.mjs) |
| `@n-uf/doodl` | `full-interactive` | <= 37,200 B | Excludes `export/` | [scripts/api-report.mjs](../scripts/api-report.mjs) |
| `@n-uf/doodl` | `render-single` / `render-all` | <= 2,500 B / <= 6,500 B | Excludes all `NOT_FOR_RENDER` (models, tools, document, schemas, view, plugins, export, state) | [scripts/api-report.mjs](../scripts/api-report.mjs) |
| `@n-uf/doodl` | `models-headless` | <= 9,800 B | Excludes all `paint` modules, `built-in`, `tools/`, `render/`, `view/`, `kernel/cursors`, `kernel/paint-loop`, `kernel/schema`, `export/` | [scripts/api-report.mjs](../scripts/api-report.mjs) |
| `@n-uf/doodl` | `effects-ping-only` / `state-v2-only` | Exclusion-only | Leaves unused animations / `state/migrate-v1` + `state/parse` out of the bundle | [scripts/api-report.mjs](../scripts/api-report.mjs) |
| `@n-uf/doodl-notes` | Package without core (`packages/doodl-notes/index.ts`) | <= 100,000 B | Named imports from `@n-uf/doodl` and `@n-uf/doodl/shapes` only; no namespace or deep imports | [packages/doodl-notes/scripts/size-check.mjs](../packages/doodl-notes/scripts/size-check.mjs) |
| `@n-uf/doodl-notes` | `doodl-notes.js` (IIFE with core) | <= 92,000 B (hard cap 100,000 B) | 0 non-ASCII characters; 0 `UNUSED_CORE` modules | [packages/doodl-notes/scripts/size-check.mjs](../packages/doodl-notes/scripts/size-check.mjs) |
| `@n-uf/doodl-notes` | `doodl-notes.loader.js` (idle IIFE) | <= 7,500 B | 0 B of `@n-uf/doodl`; 0 non-ASCII; baked SHA-384 SRI; fail-closed [runtime-url.ts](../packages/doodl-notes/src/runtime-url.ts) | [packages/doodl-notes/scripts/size-check.mjs](../packages/doodl-notes/scripts/size-check.mjs) |
| `@n-uf/doodl-notes` | `./react` in production build | <= 300 B | Imports only `react`; overlay completely dead-code eliminated | [packages/doodl-notes/scripts/size-check.mjs](../packages/doodl-notes/scripts/size-check.mjs) |

## Guide index

| Guide | Scope |
|---|---|
| [_agent/architecture.md](./architecture.md) | Repo-wide tiers, canonical v2.x glossary, budgets, and invariants (this file) |
| [packages/doodl/_agent/architecture.md](../packages/doodl/_agent/architecture.md) | `@n-uf/doodl` 10-subpath core, shape/tool authoring, and view contracts |
| [packages/doodl-react/_agent/architecture.md](../packages/doodl-react/_agent/architecture.md) | `@n-uf/doodl-react` React bindings, hooks, canvas pool, and text editing |
| [packages/doodl-react-pdf/_agent/architecture.md](../packages/doodl-react-pdf/_agent/architecture.md) | `@n-uf/doodl-react-pdf` PDF viewer, text-layer CSS, and `/unstyled` entry |
| [packages/doodl-go/_agent/architecture.md](../packages/doodl-go/_agent/architecture.md) | `@n-uf/doodl-go` ready-to-use studio shell (owned by `doodl-go · Hub`) |
| [packages/doodl-notes/_agent/architecture.md](../packages/doodl-notes/_agent/architecture.md) | `@n-uf/doodl-notes` 2-tier idle loader, Shadow DOM overlay, and security rules |
| [packages/doodl-notes/docs/behaviour.md](../packages/doodl-notes/docs/behaviour.md) | Detailed runtime behaviour spec for `@n-uf/doodl-notes` |
| [packages/doodl-notes-live/docs/behaviour.md](../packages/doodl-notes-live/docs/behaviour.md) | Detailed runtime behaviour spec for `@n-uf/doodl-notes-live` |
| [_agent/notes-addons-design.md](./notes-addons-design.md) | Add-on seam design for `@n-uf/doodl-notes` |
| [_agent/versioning-policy.md](./versioning-policy.md) | Calendar versioning (`YY.M.R`) format and SemVer rules |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | Workspace commands, tool definitions, releases, and `@n-uf/source` HMR |
