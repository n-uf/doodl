# Where checks run (mandatory)

- Route `quick`, `verify`, `browser`, `e2e-1`, `e2e-2`, `mutants`, `notes-packed`, `studio-1`, `studio-2`, `notes-site`, `notes-site-firefox*` (and `notes-site-webkit*` once on `develop`) through `nuf` (`free-only`).
- Route unpushed single-script probes to `offload-snapshot.py`.
- Run permitted fast local checks serially via `~/.claude/bin/heavy.sh --short`.
- Never pass `--short --critical` on dev-loop or multi-minute browser runs (`--critical` is reserved for gating merge/ship).
- Never pass `--local-only-why="live server: ..."` for static `dist/` checks; separate PNG captures from pass/fail SEO/Playwright suites.
- Keep `COLLISION_ALLOWLIST = []` and verify `node scripts/api-report.mjs --all` after any export change.

# Architecture & Canonical Terms

- Read [_agent/architecture.md](./_agent/architecture.md) and the target package's `_agent/architecture.md` (`packages/doodl`, `doodl-react`, `doodl-react-pdf`, `doodl-go`, `doodl-notes`) before designing or editing.
- Use canonical v2.x (`27.1.1`) terms only: `DoodlDocument` / `createDocument`, `PageView` / `mountView`, `Schema` / `ModelSchema`, `ShapeDef` (`ShapeModel` + `ShapePainter`), `ShapeRenderer` / `createRenderer`, `ToolDef` / `defineTool`, `TextMarkupShape` (`type: "text-markup"`), `textEraseTool` (`id: "text-erase"`), `DocumentTransaction` (`origin`), `EphemeralEntry` (`doc.ephemeral`), `STATE_VERSION = 2`. Never introduce retired v1 names (`DocumentCore`, `PageController`, `ShapeModule`, `*Driver`, `TOOL_CONFIGS`, `PageAnnotations`, `ZoomControls`).
- `DoodlDocument` is the single source of truth; previews and live pointers stay in `doc.ephemeral`, never in React state.
- Keep `@n-uf/doodl` zero-dependency and compositional: split `model.ts` (`defineModel`) and `paint.ts` (`definePainter`) under `packages/doodl/src/shapes/`, drive dispatch from `ShapeCapabilities` / `ShapeBehavior` (no `shape.type` switches in `kernel/` or `view/`), and respect `CORE_SIZE_BUDGETS` metafile exclusions.
- Keep every public `exports` subpath's `"@n-uf/source"` condition in sync for HMR and `scripts/api-report.mjs`.
- Keep `@n-uf/doodl*` free of imports from/to `@n-uf/{angiospermae,harbuz,kavun}`; `ToolItemLike` in `@n-uf/doodl-react/tool-items` is a structural twin.
- For PDF hosts using `@n-uf/doodl-react-pdf/unstyled`, import `react-pdf/dist/Page/TextLayer.css` before `@n-uf/doodl-react-pdf/styles.css`.
- For `@n-uf/doodl-notes`, preserve offline `doodl-notes.js` (<= 92 kB gzip, 0 non-ASCII, 0 `UNUSED_CORE`), the 2-tier idle loader `doodl-notes.loader.js` (<= 7.5 kB gzip, 0 B core, baked SHA-384 SRI, fail-closed `packages/doodl-notes/src/runtime-url.ts`), and Node-safe `./format`.
