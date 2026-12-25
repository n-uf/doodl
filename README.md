<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/logo-light.svg">
    <img alt="DOODL by n-uf" src="docs/logo-light.svg" height="60">
  </picture>
</p>

<h1 align="center">
  doodl
</h1>
<p align="center">Canvas drawing and annotation for the web</p>

> [!CAUTION]
> ## Not yet stable
>
> **doodl is young and still changing. Its API and the saved-drawing JSON are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved drawings that need converting. Pin an exact version and read the
> [CHANGELOG](packages/doodl/CHANGELOG.md) before you upgrade. If you need a stable drawing canvas, use
> [Excalidraw](https://github.com/excalidraw/excalidraw).

`@n-uf/doodl` is a vanilla-first canvas drawing and annotation library with React,
PDF, and ready-made UI bindings. Shape-centric modules cover rendering,
hit-testing, transforms, and JSON serialization.

Repository: `n-uf/doodl` (renamed from `pdf-doodl`). Each `packages/<name>` folder
publishes `@n-uf/<name>`. `@n-uf/doodl` is framework-agnostic; React support lives in
`@n-uf/doodl-react`, PDF annotation in `@n-uf/doodl-react-pdf`, and the ready-to-use UI
shell in `@n-uf/doodl-go`. `@n-uf/doodl-notes` is a tool built on it: notes drawn on web
pages.

## Quick links

- Documentation homepage: <https://doodl.n-uf.com/>
- Repository: <https://github.com/n-uf/doodl>
- Package READMEs:
  - [`packages/doodl`](packages/doodl/README.md)
  - [`packages/doodl-react`](packages/doodl-react/README.md)
  - [`packages/doodl-react-pdf`](packages/doodl-react-pdf/README.md)
  - [`packages/doodl-go`](packages/doodl-go/README.md)
  - [`packages/doodl-notes`](packages/doodl-notes/README.md)
  - [`packages/doodl-notes-live`](packages/doodl-notes-live/README.md)
- Website of doodl-notes: <https://doodl-notes.n-uf.com/>
- GitHub issues: <https://github.com/n-uf/doodl/issues>

## Packages

| Package | Description |
|---|---|
| `@n-uf/doodl` | Vanilla-first canvas drawing and annotation library (framework-agnostic) |
| `@n-uf/doodl-react` | React bindings and page annotation layer |
| `@n-uf/doodl-react-pdf` | PDF annotation viewer/page components |
| `@n-uf/doodl-go` | Ready-to-use drawing UI shell |
| `@n-uf/doodl-notes` | A website annotation tool you embed with one script tag: notes on web pages, for people and coding agents |
| `@n-uf/doodl-notes-live` | Real-time collaboration for doodl-notes, browser to browser |

## Install

```bash
pnpm add @n-uf/doodl @n-uf/doodl-react react react-dom
```

Optional PDF / UI shells:

```bash
pnpm add @n-uf/doodl-react-pdf @n-uf/doodl-go react-pdf pdfjs-dist
```

`react-pdf` 11 with `pdfjs-dist` 6 works from 26.12.0. With `react-pdf` 10 and `pdfjs-dist` 5, use 27.1.1 or newer to mark text. For 26.11.1, pin `react-pdf@10 pdfjs-dist@5.4.296`.

`react` and `react-dom` are peer dependencies (version `^19`).

## Repository layout

```
packages/doodl/            Core published package
packages/doodl-react/      React bindings
packages/doodl-react-pdf/  PDF + React bindings
packages/doodl-go/         UI shell
packages/doodl-notes/      Notes on web pages
packages/doodl-notes-live/ Real-time collaboration for doodl-notes
packages/doodl-notes-demo/ The hosted demo of the two (private)
apps/web/                  Showcase / docs site (Next.js)
apps/notes-site/           Product site of doodl-notes (Astro)
_agent/                    Contributor architecture notes
```

## Dev / test / build

Turborepo orchestrates workspace tasks (`turbo.json`). Package-level scripts stay the source of truth; root scripts call `turbo run …`.

```bash
pnpm install
pnpm dev              # apps/web showcase
pnpm typecheck
pnpm test
pnpm check            # typecheck + test (via turbo)
pnpm build:packages   # tsup build for all publishable packages
pnpm build            # packages + web
```

## Versioning

Calendar versioning `YY.M.R` — see [`_agent/versioning-policy.md`](_agent/versioning-policy.md).

## License

[PolyForm Perimeter 1.0.1](LICENSE)
