# doodl versioning reference

## Version format

Use `YY.M.R` as the default release version shape.

- `YY`: two-digit year (`26` for 2026)
- `M`: month without leading zero (`6` for June)
- `R`: release counter within that year/month

Example: `26.6.1`.

## SemVer compatibility

Do not zero-pad numeric segments (for example `26.06.1`), because SemVer core numeric identifiers cannot contain leading zeroes.

This keeps versions compatible with package managers such as npm and pnpm.

## Three segments only

npm accepts only three-segment versions, so a fourth segment can never be published. `R` already continues within the month: a follow-up release is the next `R`.

## Which packages

Every public, non-frozen package under `packages/` is released at one shared version. The list is derived from the manifests by `scripts/release-packages.mjs`, which also names the frozen packages.
