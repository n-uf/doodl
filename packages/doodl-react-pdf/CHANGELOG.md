# @n-uf/doodl-react-pdf

## Unreleased

- New `UsePdfFindOptions.accept`: `usePdfFind` passes it to every page's `findTextInTextLayerDetailed` (see `@n-uf/doodl`'s `FindTextOptions.accept`). Read when a search runs, like `getTextLayer`: a new function is used from the next search on and does not start one (`refresh()` does). Left out, nothing changes.

## 26.11.1 — 2026-11-13

- No changes of its own; follows `@n-uf/doodl` 26.11.1. `usePdfFind` gets the improved text search (normalisation, no duplicate overlapping matches).

## 26.11.0 — 2026-11-07

- Annotation sync no longer logs to the console.
- The first release published from CI: npmjs through trusted publishing, with provenance, and GitHub Packages. All four doodl packages share the version.

## 26.7.0

- Initial extract from `pdf-n-uf` workspace (`@n-uf/doodl-react-pdf`) into standalone `@n-uf/doodl-react-pdf`.
