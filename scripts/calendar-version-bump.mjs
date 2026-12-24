// Calendar version bump for the released `@n-uf/doodl*` packages (`YY.M.R`, see
// `_agent/versioning-policy.md`), which always share one version. Which
// packages those are (public and not frozen) comes from
// `scripts/release-packages.mjs`, and so does BURNED_VERSIONS. `YY.M` is
// derived from TODAY's date: `M` is the calendar month of the release, never
// "the last month + 1". `R` continues within the same year/month and resets
// to `0` when the month changes, then skips any BURNED value.
//
// Usage (from the repo root): `--dry-run` prints the next version; `--apply`
// writes it to every package's package.json via `npm version …
// --no-git-tag-version`. A package that waits for its first release (private, see
// `scripts/release-packages.mjs`) gets the version too and stays private;
// the script says what to do to release it. Test overrides: `--root <dir>`,
// `CALENDAR_VERSION_TODAY=YYYY-MM-DD`, `CALENDAR_VERSION_CURRENT=YY.M.R`.

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { BURNED_VERSIONS, checkPackages, listReleasePackages, repoRoot, waitingPackages } from "./release-packages.mjs";

const rootAt = process.argv.indexOf("--root");
const root = rootAt < 0 ? repoRoot : resolve(process.argv[rootAt + 1]);

let packages;
try {
  packages = listReleasePackages({ root });
} catch (error) {
  // A dependency cycle, a public package on a private one, an unreadable manifest
  console.error(`Cannot work out which packages to release: ${error.message}`);
  process.exit(1);
}

const problems = checkPackages(packages);
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
const versions = new Set(packages.map(({ manifest }) => manifest.version));

const versionPattern = /^(\d+)\.(\d+)\.(\d+)$/;
const currentVersion = String(process.env.CALENDAR_VERSION_CURRENT ?? [...versions][0]);
const versionMatch = currentVersion.match(versionPattern);

if (!versionMatch) {
  console.error(`Current version "${currentVersion}" is not a valid three-segment numeric semver.`);
  process.exit(1);
}

const currentYear = Number(versionMatch[1]);
const currentMonth = Number(versionMatch[2]);
const currentPatch = Number(versionMatch[3]);

const todayOverride = process.env.CALENDAR_VERSION_TODAY;
const now = todayOverride ? new Date(`${todayOverride}T12:00:00Z`) : new Date();
if (Number.isNaN(now.getTime())) {
  console.error(`CALENDAR_VERSION_TODAY "${todayOverride}" is not a YYYY-MM-DD date.`);
  process.exit(1);
}
const targetYear = (todayOverride ? now.getUTCFullYear() : now.getFullYear()) % 100;
const targetMonth = (todayOverride ? now.getUTCMonth() : now.getMonth()) + 1;

let nextPatch = currentYear === targetYear && currentMonth === targetMonth ? currentPatch + 1 : 0;
while (BURNED_VERSIONS.has(`${targetYear}.${targetMonth}.${nextPatch}`)) {
  nextPatch += 1;
}
const nextVersion = `${targetYear}.${targetMonth}.${nextPatch}`;

if (process.argv.includes("--dry-run")) {
  console.log(nextVersion);
  process.exit(0);
}

if (!process.argv.includes("--apply")) {
  console.error("Expected --apply or --dry-run");
  process.exit(1);
}

const waiting = waitingPackages({ root });
for (const { path, manifest } of [...packages, ...waiting]) {
  // (npm refuses a version that is there already, as one that waits may have it.)
  if (manifest.version !== nextVersion) execFileSync("npm", ["version", nextVersion, "--no-git-tag-version"], { cwd: path, stdio: "inherit" });
}
if (waiting.length > 0) {
  console.error(
    `\nNot in this release, because still "private": true: ${waiting.map(({ manifest }) => manifest.name).join(", ")}.\n` +
      `They have the version ${nextVersion} too. To release them for the first time with it, change "private" to false in their\n` +
      `package.json now, in this release PR, and not in a PR of its own. The names have to exist on npmjs before it merges:\n` +
      `CONTRIBUTING.md, "A new package name".`,
  );
}
