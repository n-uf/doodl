# doodl core architecture (v2.x / 27.1.1)

`@n-uf/doodl` is a zero-dependency, vanilla-first canvas drawing and annotation engine split into 10 tree-shakeable subpaths over type-only shared contracts. See [_agent/architecture.md](../../../_agent/architecture.md) for repo-wide tiers, canonical glossary, and size budgets.

```mermaid
flowchart TD
  contracts["src/contracts.ts (type-only, zero JS)"]
  root[". (kernel + view + selectTool + createDoodl)"]
  shapes["./shapes (7 built-in ShapeDefs + 9 tools + organicMarker)"]
  render["./render (createRenderer + ShapePainters)"]
  models["./models (createModelSchema + ShapeModels)"]
  text["./text-layer (bindTextLayer + search + extract + text tools)"]
  history["./history (createHistory)"]
  keyboard["./keyboard (bindKeyboard)"]
  effects["./effects (effectsPlugin + createEffects + 5 animations)"]
  exp["./export (toSVG + toCanvasBlob)"]
  state["./state (STATE_VERSION=2 + serialize/parse/migrate)"]

  shapes --> models
  shapes --> render
  shapes --> root
  text --> root
  history --> root
  keyboard --> root
  effects --> root
  exp --> root
  state --> root
  root -. "import type" .-> contracts
  render -. "import type" .-> contracts
  models -. "import type" .-> contracts
```

## Subpaths (10 entries)

| Subpath | Owns | Must not pull in |
|---|---|---|
| `.` | `createSchema`, `createDocument`, `mountView`, `createDoodl`, `selectTool`, `paintShapes`, `defineShape`, `defineTool`, `BEHAVIORS`/`resolveBehavior`/`extendBehavior`, `CURSORS`/`cursorToCss`, `isSame`, geometry (`transformBox`, opt-in `transformBoxConstrained`) & style presets | built-in shapes/tools, `/text-layer`, `/history`, `/keyboard`, `/effects`, `/export`, `/state` |
| `./shapes` | 7 built-in `ShapeDef`s (`rectShape`, `ellipseShape`, `lineShape`, `freehandShape`, `polygonShape`, `textShape`, `textMarkupShape`), `standardShapes`, `drawingShapes`, 9 drawing tools (`standardTools`, `drawingTools`), `createFreehandTool`, factories (`createRect`, ...), `organicMarker`, `simplifyPath` | `view/`, `/text-layer`, `/history`, `/keyboard`, `/effects`, `/export`, `/state` |
| `./render` | `createRenderer`, `definePainter`, `standardPainters`, `drawingPainters`, per-shape `*Painter`, `organicMarker` | `shapes/*/model`, `shapes/tools/`, `kernel/document`, `kernel/schema`, `kernel/model-schema`, `view/`, `/text-layer`, `/history`, `/keyboard`, `/effects`, `/export`, `/state` |
| `./models` | `createModelSchema`, `defineModel`, `standardModels`, `drawingModels`, per-shape `*Model` (headless server/worker use) | `shapes/*/paint`, `shapes/common/paint`, `shapes/common/box-paint`, `shapes/common/built-in`, `shapes/tools/`, `render/`, `view/`, `kernel/cursors`, `kernel/paint-loop`, `kernel/schema`, `/export` |
| `./text-layer` | `bindTextLayer`, `createTextLayerIndex`, `findTextInLayer`, `findTextInLayerDetailed`, `hasTextInLayer`, `extractTextInBounds`, `extractTextInShape`, `mergeHighlightRects`, `subtractHighlightRects`, `textMarkupTool`, `textEraseTool` | `/history`, `/keyboard`, `/effects`, `/export`, `/state` |
| `./history` | `createHistory` (`"document"` or `"per-page"` mode, `coalesceMs`, `amendTransaction`); attaches to `Schema` and `ModelSchema` documents | `view/`, `/render`, `/export` |
| `./keyboard` | `bindKeyboard`, `isEditableKeyboardTarget` | `view/`, `/export`, `/state` |
| `./effects` | `effectsPlugin` (all 5 built-ins) and `createEffects` (tree-shakeable subset: `ping`, `locateFlash`, `pulse`, `halo`, `spotlight`) | `view/`, `/export`; `createEffects` + `ping` excludes `effects-plugin`, `halo`, `spotlight`, `pulse`, `locate-flash` |
| `./export` | `toSVG` (DOM-free), `toCanvasBlob` | never imported by any other subpath |
| `./state` | `STATE_VERSION` (`2`), `serializeState`, `parseState`, `parseV2State`, `repairState`, `validateShapes`, `migrateV1State`, `migrateV1Shapes` | `view/`, `/export`; `parseV2State` excludes `migrate-v1` and `parse` |

## Source map (`packages/doodl/src/`)

| Path | Role |
|---|---|
| `contracts.ts` | Every shared interface and type (`import type` only; excluded from JS build in [tsup.config.ts](../tsup.config.ts)) |
| `entries/*.ts` | The 10 subpath barrels (`index`, `shapes`, `render`, `models`, `text-layer`, `history`, `keyboard`, `effects`, `export`, `state`) |
| `kernel/` | Pure document engine: `document.ts`, `schema.ts`, `model-schema.ts`, `transaction.ts` (`isSame`), `behavior.ts`, `ephemeral.ts`, `define.ts`, `geometry.ts`, `styles.ts`, `cursors.ts`, `ids.ts`, `paint-loop.ts`, `channel.ts`, `by-type.ts`, `same-list.ts`, `view-signal.ts` |
| `view/` | Canvas & pointer layer: `mount-view.ts`, `create-doodl.ts`, `select-tool.ts`, `paint-shapes.ts`, `handles.ts`, `bounds.ts`, `measure.ts`, `tool-context.ts` |
| `shapes/` | Per-shape folders (`rect/`, `ellipse/`, `line/`, `freehand/`, `polygon/`, `text/`, `text-markup/`) each split into `model.ts` + `paint.ts` (+ `outline.ts` or `text/layout.ts`), top-level wrappers (`rect.ts`, ...), `common/` (`built-in.ts`, geometry/paint helpers), `presets/`, `tools/`, `organic-marker.ts`, `ink-chrome.ts`, `simplify-path.ts` |
| `render/` | `create-renderer.ts` (paint-only `ShapeRenderer`) |
| `text-layer/` | `bind.ts`, `text-layer-index.ts`, `search.ts`, `extract.ts`, `markup-rects.ts`, `rects.ts`, `caret.ts`, `text-tools.ts`, `text-words.ts` |
| `history/` | `create-history.ts` |
| `keyboard/` | `bind-keyboard.ts`, `editable-target.ts` |
| `effects/` | `create-effects.ts`, `effects-plugin.ts`, `draw.ts`, `motion.ts`, `ping.ts`, `locate-flash.ts`, `pulse.ts`, `halo.ts`, `spotlight.ts` |
| `export/` | `to-svg.ts`, `svg-canvas.ts`, `to-canvas-blob.ts`, `target.ts` |
| `state/` | `version.ts`, `serialize.ts`, `parse.ts`, `parse-v2.ts`, `migrate-v1.ts` |

## Shape & tool authoring rules

- **Split model and painter, compose once.** Author geometry, hit-testing, transforms, handles, and validation in `model.ts` (`defineModel`), and Canvas2D drawing in `paint.ts` (`definePainter`). Compose them into a `ShapeDef` via `defineShape` (built-ins use internal `defineBuiltIn` marked `/* @__PURE__ */` so unused shapes drop out and carry `SVG_PAINT`). Never duplicate logic between `/models`, `/render`, and `/shapes`.
- **Stateless tools, per-press gestures.** Author tools with `defineTool`: keep `ToolDef` stateless and hold active interaction state inside the `ToolGesture` returned by `begin()`. Show live previews through `ToolContext.preview()` (`doc.ephemeral` for actor `"local"`) and commit finished shapes once via `ToolContext.commit()`.
- **Capability- and behavior-driven dispatch only.** Declare geometric abilities on `ShapeModel.capabilities` (`rotatable`, `resizable`, `boxHandles`, `editModes`) and document participation via `ShapeBehavior` (`BEHAVIORS`, `resolveBehavior`, `extendBehavior`). Never add hardcoded `shape.type` switches in `kernel/` or `view/`.

### Primitives for tools and shapes of a host's own

- **Selection after a commit: `ToolDef.selectOnCommit`.** Whether `ToolContext.commit()` selects the new shape, apart from `adjustsSelection` (what a press on the selection does). Omitted: selected if the tool has `adjustsSelection` or the view's `selectionAdjustingTools` lists it. Never shadow `ctx.commit` for this: that bypasses `boundsPolicy`.
- **Own pens: `createFreehandTool({ dotOnTap, selectOnCommit, closed, epsilon, ... })`.** `dotOnTap` commits a tap as a 1-point stroke (label `"Dot"`; ignored when `closed`). `freehandTool` itself discards taps. What a tap on an existing shape does stays the host's policy.
- **Halo text: `ShapeStyle.paintOrder`.** `"stroke-fill"` paints a text's stroke behind its letters, in one layout pass; `toSVG` follows from the call order. Other shapes ignore it.
- **Limited boxes: `transformBoxConstrained(box, op, { lockAspect, minWidth, ... })`.** `transformBox` with fixed proportions and size limits. In a `resizeOBB` the anchor (opposite handle, or the middle) stays in place; a flip stops at the least size; where limits contradict, the lower one holds. It is a file of its own, as is `create-freehand-tool.ts`, and the size profiles exclude both: never import them from built-in shapes or tools.

### Built-in behavior presets (`BEHAVIORS`)

| Preset | `persisted` | `selectable` | `editable` | `tracked` | `deletable` | `zOrder` | `styleMode` |
|---|---|---|---|---|---|---|---|
| `interactive` (default) | yes | yes | yes | yes | yes | `100` | `"normal"` |
| `backdrop` | no | no | no | no | no | `10` | `"glass"` |
| `staged` | no | yes | no | no | yes | `50` | `"ghost"` |
| `anchored` | yes | yes | no | no | yes | `80` | `"muted"` |
| `pinned` | yes | yes | no | no | no | `90` | `"muted"` |
| `transient` | no | yes | yes | no | yes | `200` | `"normal"` |

`clickable` defaults to `false` on all presets; opt in via `extendBehavior(preset, { clickable: true })` to emit `shapeClick` even in read-only views or on non-selectable shapes.

## Core invariants

- **Coordinates, angles, and immutability.** All shape lengths are in page units (`scale = 1`); views own scale and offset. Angles are radians in `(-pi, pi]`, clockwise on screen. Shapes and page snapshots are immutable so `WeakMap` caches and `useSyncExternalStore` work by reference.
- **Transactions, origins, and `isSame`.** All shape mutations go through `doc.transact(label, fn, { origin })`. Origins `"undo"`, `"redo"`, `"host-undo"`, and `"sync"` default to `recordHistory: false`; `"user"` and `"host"` record history; hosts may pass custom origins such as `"remote"` via `applyPatches`. [src/kernel/transaction.ts](../src/kernel/transaction.ts) exports `isSame(a, b)` (re-exported from `.`) to suppress no-op updates and preserve concurrent field changes during `reprojectPage` patch replay.
- **Per-module ESM build.** [packages/doodl/tsup.config.ts](../tsup.config.ts) runs `oneFilePerModule` so ESM outputs one `.mjs` per source file with explicit relative `.mjs` imports, enabling consumer bundlers to code-split tools and shapes by file; CJS uses `splitting: true`; `"sideEffects": false`.
- **Enforced metafile exclusions.** [scripts/api-report.mjs](../../../scripts/api-report.mjs) bundles all 10 `CORE_SIZE_BUDGETS` profiles from `@n-uf/source` and fails if any excluded module leaks (e.g. `NOT_FOR_RENDER` in `/render`, any `paint` or `view/` file in `/models`).
- **Compile-time `Schema` guard.** `createDocument` accepts `Schema` or `ModelSchema`, whereas `mountView` requires `DoodlDocument<TShape, Schema<TShape>>` so a paintless `ModelSchema` document fails type-checking if passed to a canvas.
- **DOM-free SVG export including `<text>`.** [src/export/svg-canvas.ts](../src/export/svg-canvas.ts) records Canvas2D draw calls on built-in shapes via internal `SVG_PAINT` (including `<text>` from `fillText`/`strokeText` with `y + 0.31 * fontSize` and `xml:space="preserve"`), so built-ins emit SVG without importing `/export`. Custom shapes opt in with `ShapeDef.toSVG`.
- **Single-source text-layer rect geometry.** [src/text-layer/rects.ts](../src/text-layer/rects.ts) owns `middle`, `isIn`, `sharedHeight`, `sharedWidth`, `onOneLine`, and `hullOf`; do not duplicate line/box overlap helpers across `text-layer/`.
- **`createDoodl` is thin sugar.** [src/view/create-doodl.ts](../src/view/create-doodl.ts) only composes `createSchema`, `createDocument` (one `"main"` page), and `mountView`; all engine behavior lives in `kernel/` and `view/`.
- **Touch scroll & text-editor focus contract.** [src/view/mount-view.ts](../src/view/mount-view.ts) registers a non-passive `touchmove` listener (`onTouchMove`) that calls `preventDefault()` only for owned strokes (`press && !press.tap`), leaving unowned touches to scroll and resolving releases within `TAP_SLOP` (10 CSS px) as taps. `editText()` defers `onEditText` until pointer release (`openEditor()` in `release()`) so browser focus changes during the press do not blur the editor. All view listeners tear down via one `AbortController`.
