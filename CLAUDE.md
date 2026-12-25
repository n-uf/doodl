# Where checks run (mandatory)

- Route `quick`, `verify`, `browser`, `e2e-1`, `e2e-2`, `mutants`, `notes-packed`, `studio-1`, `studio-2`, `notes-site`, `notes-site-firefox*` (and `notes-site-webkit*` once on `develop`) through `nuf` (`free-only`).
- Route unpushed single-script probes to `offload-snapshot.py`.
- Run permitted fast local checks serially via `~/.claude/bin/heavy.sh --short`.
- Never pass `--short --critical` on dev-loop or multi-minute browser runs (`--critical` is reserved for gating merge/ship).
- Never pass `--local-only-why="live server: ..."` for static `dist/` checks; separate PNG captures from pass/fail SEO/Playwright suites.
- Keep `COLLISION_ALLOWLIST = []` and verify `node scripts/api-report.mjs --all` after any export change.
