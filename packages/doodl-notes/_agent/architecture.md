# doodl-notes architecture (v2.x / 27.1.1)

Embeddable web-page annotation overlay built on `@n-uf/doodl`, with a 2-tier idle loader, Shadow DOM UI isolation, and a Node-safe `./format` entry. See [_agent/architecture.md](../../../_agent/architecture.md) for repo-wide invariants, [docs/behaviour.md](../docs/behaviour.md) for detailed runtime behaviour, and [_agent/notes-addons-design.md](../../../_agent/notes-addons-design.md) for the add-on seam.

```mermaid
flowchart TD
  loaderScript["doodl-notes.loader.js (doodl-notes-loader.ts + loader.ts)"]
  lazyEntry["@n-uf/doodl-notes/lazy (mountLazy)"]
  reactEntry["@n-uf/doodl-notes/react (DoodlNotes lazy)"]
  lazyCore["lazy-core.ts (idle pill, #doodl= capture, addon queue)"]
  rtUrl["runtime-url.ts (fail-closed URL + baked SHA-384 SRI)"]
  embedScript["doodl-notes.js (doodl-notes.ts) / mount()"]
  overlay["overlay.ts + overlay-{boxes,css,keys,live,notes,state,sync}.ts"]
  draw["draw-session.ts (viewport canvas)"]
  anchor["anchor.ts (DOM selectors & reflow)"]
  addons["addons.ts (AddonHost seam)"]
  core["@n-uf/doodl (., ./shapes)"]
  format["@n-uf/doodl-notes/format (Node-safe: notes.ts + agent-brief.ts)"]

  loaderScript --> lazyCore
  loaderScript --> rtUrl
  rtUrl -. "script tag + SRI" .-> embedScript
  lazyEntry --> lazyCore
  reactEntry -. "dev-only import()" .-> lazyEntry
  reactEntry -. "dev-only import()" .-> embedScript
  lazyCore -. "on demand" .-> embedScript
  embedScript --> overlay
  overlay --> draw
  overlay --> anchor
  overlay --> addons
  draw --> core
  overlay --> core
  overlay --> format
```

## Source map (`packages/doodl-notes/src/`)

| Area | Files | What it owns |
|---|---|---|
| Entries & loaders | `index.ts`, `doodl-notes.ts`, `doodl-notes-loader.ts`, `loader.ts`, `lazy.ts`, `lazy-core.ts`, `lazy-css.ts`, `react.ts`, `runtime-url.ts`, `handoff.ts`, `tag-options.ts`, `doodl-notes-anywhere.ts` | Public ESM/CJS entries, standalone IIFE scripts, 2-tier idle loader, fail-closed script URL resolution, and dev-only React wrapper |
| Overlay & extracted slices | `overlay.ts`, `overlay-boxes.ts`, `overlay-css.ts` (generated from `overlay.css`), `overlay-keys.ts`, `overlay-live.ts`, `overlay-notes.ts`, `overlay-state.ts`, `overlay-sync.ts` | Shadow DOM mount lifecycle, open comment/view boxes, minified CSS template, keyboard routing, live peer projections, note creation/re-anchoring, mount handle state, and cross-tab storage sync |
| Drawing & marks | `draw-session.ts`, `marks.ts`, `shape-geometry.ts`, `canvas.ts`, `drag.ts`, `scroll.ts`, `palette.ts` | Transient `@n-uf/doodl` document + `PageView` while adding/editing marks, wheel forwarding, scroll reprojection |
| Anchoring & DOM | `anchor.ts`, `enclose.ts`, `generated.ts`, `project.ts`, `text-flow.ts`, `words.ts`, `disclosure.ts`, `visibility.ts`, `path-watch.ts` | Light-DOM selector/text-quote anchoring, privacy filtering (skips form values & editable text), reflow re-anchoring, SPA route watching |
| Add-ons & peers | `addons.ts`, `addon-ui.ts`, `peers.ts` | Narrow `AddonHost` boundary (`overlay.use(addon)`), validated note ingest via `parseNotes`, peer cursors/drafts |
| UI & controls | `dock.ts`, `layer.ts`, `comment.ts`, `note-view.ts`, `note-list.ts`, `note-label.ts`, `label-geometry.ts`, `label-halo.ts`, `menu.ts`, `toast.ts`, `hold.ts`, `icons.ts`, `icon-pen.ts`, `ui.ts`, `dom.ts` | Shadow-root dock, badges, note cards, lists, labels, menus, and accessible status announcements |
| Format & persistence | `format.ts`, `notes.ts`, `agent-brief.ts`, `share.ts`, `fragment.ts`, `import.ts`, `export.ts`, `history.ts`, `storage.ts`, `storage-key.ts`, `sync.ts`, `settings.ts`, `keys.ts`, `key-combo.ts`, `editable-guard.ts` | Node-safe JSON schema (`./format`), agent brief builder, `#doodl=` share-link encoding, undo history, and `localStorage` persistence |

## Budgets & security gates ([scripts/size-check.mjs](../scripts/size-check.mjs))

| Bundle / entry | Gzip-9 limit | Import, metafile & security invariants |
|---|---|---|
| Package without core (`index.ts`) | <= 100,000 B | Named imports from `@n-uf/doodl` and `@n-uf/doodl/shapes` only; no `import *`, dynamic `import()`, or deep paths |
| `doodl-notes.js` (offline IIFE) | <= 92,000 B (hard cap 100,000 B) | Self-contained IIFE intact; 0 non-ASCII characters; 0 `UNUSED_CORE` modules in metafile |
| `doodl-notes.loader.js` (idle IIFE) | <= 7,500 B | 0 B of `@n-uf/doodl`; 0 non-ASCII; baked SHA-384 SRI (`__DOODL_NOTES_INTEGRITY__`) from sibling `doodl-notes.js` |
| `./react` (`DoodlNotes`) in prod | <= 300 B | Gated by `process.env.NODE_ENV !== "production"`; production bundle imports only `react` |
| `./format` (`format.ts`) | — | Zero DOM globals, zero runtime `@n-uf/doodl` imports (type-only); safe in Node and agent scripts |

## Runtime & security invariants

- **Two-stage build order.** [tsup.config.ts](../tsup.config.ts) builds `dist/doodl-notes.js` first; [tsup.loader.config.ts](../tsup.loader.config.ts) runs second so it hashes the finished `dist/doodl-notes.js` into `__DOODL_NOTES_INTEGRITY__`.
- **Fail-closed URL guard.** [src/runtime-url.ts](../src/runtime-url.ts) is the sole URL resolver for `doodl-notes.loader.js`: rejects empty `data-runtime`, any protocol other than `http:`/`https:`, and any cross-origin URL unless `data-allow-cross-origin` is set. The baked SRI hash applies only to the sibling `doodl-notes.js`; `loader.ts` uses a real `<script>` tag (no `eval`, no `blob:`) and forwards `nonce`, `integrity`, and `crossorigin`.
- **Sync `#doodl*=` capture, replay, and cancellation.** [src/lazy-core.ts](../src/lazy-core.ts) strips `#doodl=` synchronously before SPA routers run (leaving `#doodl-<addon>=` intact for add-ons), loads on fragment, stored notes, toggle key, pill click, `load()`, or `importNotes()`, queues `use(addon)` calls in order and replays them on mount (honouring early unregister), and aborts any in-flight mount cleanly on `unmount()`.
- **Shadow DOM isolation & `AbortController` teardown.** Both `lazy-core.ts` and `overlay.ts` mount a zero-size `<doodl-notes>` host (`all: initial !important`) with an open shadow root, keep CSS source in `src/overlay.css` (regenerate `src/overlay-css.ts` with `node scripts/minify-css.mjs`), and bind all window/document/media listeners to an `AbortController` aborted on `unmount()`.
