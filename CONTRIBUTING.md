# Contributing to doodl

This guide is for **contributors** working on the `@n-uf/doodl*` packages.

## Repository layout

```
packages/doodl/            Canvas drawing and annotation library (_agent/architecture.md)
packages/doodl-react/      React bindings (_agent/architecture.md)
packages/doodl-react-pdf/  PDF annotation components (_agent/architecture.md)
packages/doodl-go/         Ready-to-use UI shell (_agent/architecture.md)
packages/doodl-notes/      Notes on web pages (_agent/architecture.md, docs/behaviour.md)
packages/doodl-notes-live/ Its add-on for real-time collaboration (docs/behaviour.md)
packages/doodl-notes-demo/ The hosted demo of the two (private)
apps/web/                  Showcase / docs site
apps/notes-site/           Product site of doodl-notes
apps/phone-pocket/         Framework-free phone preview helper for workspace sites (private)
_agent/architecture.md     Repo-wide architecture, canonical v2.x glossary, budgets, and guide index
_agent/                    Contributor architecture & policy notes
```

## Dev / test / build

Root scripts use [Turborepo](https://turbo.build) (`turbo run …`). Package `package.json` scripts remain the tasks turbo invokes.

```bash
pnpm install
pnpm dev
pnpm typecheck
pnpm test
pnpm check
pnpm build:packages
pnpm build
```

## Tool definitions, shortcuts and toolbars

- Canonical core tools are authored with `defineTool` (`@n-uf/doodl`) and exported as
  `selectTool` (`@n-uf/doodl`), `standardTools` / `drawingTools` and individual `*Tool`
  definitions (`@n-uf/doodl/shapes`), and `textMarkupTool` / `textEraseTool`
  (`@n-uf/doodl/text-layer`).
- UI-free toolbar metadata (`ANNOTATION_TOOL_DEFINITIONS`) and the generic toolbar
  adapter (`toToolItems()`, `isDrawTool()`, `DRAW_TOOL_ICONS`, `ToolItemLike`) live in
  `@n-uf/doodl-react` and `@n-uf/doodl-react/tool-items`, keeping tool ids and shortcuts
  aligned with the core tools.
- Generic toolbars (for example `ToolToolbar` from `@n-uf/harbuz`) render
  `toToolItems()` from `@n-uf/doodl-react/tool-items`:

  ```tsx
  <ToolToolbar items={toToolItems()} activeId={tool} onChange={(id) => isDrawTool(id) && setTool(id)} />
  ```

  doodl does not depend on `@n-uf/angiospermae`, `@n-uf/harbuz` or `@n-uf/kavun`, and
  they do not depend on doodl: `ToolItemLike` is a local structural twin of their
  `ToolItem`. Do not add an import in either direction.
- The adapter and its icons (`DRAW_TOOL_ICONS`) live in `@n-uf/doodl-react`. Keep
  `@n-uf/doodl` minimal: no UI code or runtime dependencies there.
- Keep `COLLISION_ALLOWLIST = []` in `scripts/api-report.mjs` (re-export shared
  declarations verbatim so `api.txt` records `<- @n-uf/x`), and run
  `node scripts/api-report.mjs --all` after any export change.

## Versioning

Use calendar versioning `YY.M.R` (see `_agent/versioning-policy.md`). The released
packages always share one version, kept in their `package.json` files. Which packages
those are is derived, not listed: every public (not `"private": true`) package under
`packages/`, minus the `FROZEN` set, in dependency order
(`scripts/release-packages.mjs`; `node scripts/release-packages.mjs` prints the list).
Today that is `@n-uf/doodl`, `doodl-react`, `doodl-react-pdf` and `doodl-go`. `doodl-notes` and
`doodl-notes-live` wait for their first release.

- `pnpm release:next-version` prints the next version; `pnpm version:bump` writes it
  to every released `packages/*/package.json` (`scripts/calendar-version-bump.mjs`).
  Prefer them over a hand-typed version: `M` is always the release month, never "the
  last month + 1".
- Never reuse a version that was published and then removed; record it in
  `BURNED_VERSIONS` in `scripts/release-packages.mjs`.
- A package that has to stay at its last version (a release would need a code change
  in it) goes in `FROZEN` in the same file.
- A new package stays `"private": true` until its first release, with
  `"publishConfig": { "access": "public" }` to say that it waits for one. The API report
  covers it already, and `pnpm version:bump` gives it the version of the others and says
  that it is still private. `"private": true` goes in the release PR, together with the
  bump, never in a PR of its own: a public package at a version the others have
  published already would be published by the next merge to `main`, against an older
  core than the one it was built with.

## Releasing

Releases run in CI (`.github/workflows/release.yml`), not from a laptop. A release PR
bumps the version (`pnpm version:bump`) and adds the CHANGELOG entries; merging it to
`main` (usually as part of the develop → main promotion) publishes that version of all
the released packages to **npmjs** (public, with provenance) and to **GitHub
Packages**, and tags it `v<version>`. A run publishes the manifests' version only where
it is new (missing, and not older than the registry's `latest`), so a merge that leaves
it at a published version publishes nothing; a push to `main` where no version is new
stops after the first job. A release that failed part-way: "Re-run all jobs" on its run
(Actions → Release) publishes the version wherever it is still missing, from the same
commit.

npmjs uses trusted publishing (no stored token): each package's Trusted Publisher on
npmjs.com names this repo, `release.yml` and the `npm` environment, which only `main`
may deploy to. Pull requests that touch the release workflow, the release scripts, the
root `LICENSE` or a package manifest get a dry run (plan, check, build and pack; nothing
published).

**A new package name.** npm can't set up a trusted publisher for a name it has no record
of, so CI can't publish a first version. The dry run warns "First publish to npmjs of
…" and the release's `publish` job stops before publishing anything. So the order is: the
release PR bumps the version (`pnpm version:bump`) and changes `"private"` to `false` in
the new package; the owner takes steps 1 and 2 for each new name; then the PR merges.

1. Publish a placeholder by hand from an empty scratch folder that holds only a minimal
   `package.json`, for example
   `{"name":"@n-uf/<name>","version":"0.0.0-bootstrap","license":"LicenseRef-PolyForm-Perimeter-1.0.1"}`,
   with `npm publish --access public --tag bootstrap`. Not from `packages/<name>`: its
   `prepublishOnly` would run and `workspace:*` would be published as is. npm 11
   requires `--tag` for a prerelease. Then check where `latest` points with
   `npm dist-tag ls @n-uf/<name>`; don't assume.
2. `npm trust` the GitHub workflow for it:
   `npm trust github @n-uf/<name> --file release.yml --repo n-uf/doodl --env npm --allow-publish`
   (npm 11.15 or later, two-factor authentication on the account; without
   `--allow-publish` npm refuses). `npm trust list @n-uf/<name>` shows it.
3. Run the release (merge the release PR, or re-run its jobs) **no more than 2 days
   after steps 1 and 2**: npm expires an unused trusted-publisher setup after 2 days.
4. Unpublish the placeholder **only after** the run has published the real version.
   Unpublishing it earlier leaves the name with no versions and deletes it.

A name that only has the placeholder is accepted, but it is still a first publish: it
goes last in the publish order (the run is the first test of its trusted publisher, so
a wrong or expired setup can't leave the established packages half-released), and the
`publish` job refuses a list that puts an established package after it. An established
package may not depend on such a name.

The workflow has three jobs. `plan` (read-only token, no install) derives the package
list, runs the release scripts' tests, warns about new names and, on pushes to `main`,
checks whether any version is new (only that step gets a token, for GitHub Packages).
`build` (read-only token, no secrets, no dependency cache) installs, builds,
typechecks, tests and packs the listed packages with `pnpm pack` (which writes the
version over `workspace:*` dependencies, and copies the root `LICENSE` into each
tarball), then checks each tarball: `package.json`, README, a `LICENSE` equal to the
root one, CHANGELOG and `dist/`, nothing from `src/` or tests. `publish` (main only, in
the `npm` environment, the one job with `id-token`, `packages` and `contents` write)
runs no install or build: it checks the tarballs against `build`'s checksum, checks every
package on both registries, and only then publishes them, npmjs first, then GitHub
Packages, each where the version is missing and not older than that registry's
`latest`.

Consumers install from npmjs with no setup. GitHub Packages consumers need an
`@n-uf:registry=https://npm.pkg.github.com` line and a token with `read:packages` in
their `.npmrc`.

## Live source for consumers (HMR)

Every `exports` entry has an `@n-uf/source` condition (a custom name, so generic `source` handling in other tools never picks it up) pointing at the TypeScript source
(`packages/*/index.ts`, `src/...`). Bundlers and Node ignore it (and the targets are not in the tarball), so published builds
resolve to `dist/` as before. A consuming app can opt in to editing doodl live:
pdf-n-uf's `scripts/local-lib-links.mjs` (`LOCAL_LIB_REPOS=/path/to/doodl`)
aliases each package to the `@n-uf/source` file. Keep `@n-uf/source` in sync when adding an entry.

## License

PolyForm Perimeter 1.0.1 — see `LICENSE`.
