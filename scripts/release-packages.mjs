// The release list: which `packages/*` the release workflow and the version
// bump handle, derived from the workspace manifests instead of a hand-kept
// list (see `.github/workflows/release.yml` and `_agent/versioning-policy.md`).
//
// A package is released when it is public (not `"private": true`) and not in
// FROZEN. All released packages share one calendar version (lockstep). The
// list comes out in dependency order: a package comes after the workspace
// packages it depends on, so publishing in list order never exposes a
// dependent before its dependency. Ties are broken by name, so the order is
// stable.
//
// First publishes: npm can't set up a trusted publisher for a name it has no
// record of, so CI can't publish a new name; the owner bootstraps it once by
// hand (a placeholder version, then `npm trust`). Given an npmjs registry,
// the list puts names that have no published version there last (no record at
// all, or only the BOOTSTRAP_VERSION placeholder, whose trusted-publisher setup
// may still be wrong or expired), so a package that is not ready can't stop
// the established ones from publishing first, and refuses an established
// package that depends on such a name.
//
// FROZEN means "left at its last published version": a frozen package stays in
// the workspace but drops out of the list, so it is no longer bumped, packed
// or published, and the lockstep check ignores it. Use it when a release would
// otherwise need a code change in the package (for example doodl-go, once the
// engine's API changes under it); say in its README which core version it
// works with. Add the npm name here, e.g. "@n-uf/doodl-go". Private packages
// (doodl-notes-demo) need no entry: they are left out because they are private.
//
// Waiting for its first release is a private package that says how it will be
// published (`publishConfig.access` is "public"): today doodl-notes and
// doodl-notes-live. It is not in the list, so a merge to main publishes nothing
// of it, at any version. The API report covers it all the same, and the version
// bump takes it along, so that `"private": true` is all that has to go in the
// release PR (CONTRIBUTING.md, "A new package name").
//
// Usage (from the repo root; `--root <dir>` points at another checkout). Every
// command first checks lockstep versions, that each package is named
// @n-uf/<directory> with a plain directory name, and burned versions.
//   node scripts/release-packages.mjs [list] [--registry <npmjs url>] [--json]
//                                                  one package directory name
//                                                  per line (or objects),
//                                                  dependency order; with a
//                                                  registry, first publishes
//                                                  last (read-only `npm view`).
//   node scripts/release-packages.mjs first-publish --registry <npmjs url> [--only none|bootstrap]
//                                                  the listed packages with no
//                                                  published version on the
//                                                  registry: `none` = no
//                                                  record at all, `bootstrap` =
//                                                  only the placeholder.
//   node scripts/release-packages.mjs unpublished --registry <url> [--registry <url> ...]
//                                                  the listed packages whose
//                                                  manifest version is missing
//                                                  on at least one registry.
//   node scripts/release-packages.mjs check-pack <tarball>...
//                                                  each tarball holds
//                                                  package.json, README.md,
//                                                  LICENSE (the same as the
//                                                  root one: pnpm copies it
//                                                  in), CHANGELOG.md and
//                                                  dist/, and nothing from src/
//                                                  or tests.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** npm names of public packages that stay at their last version (see above). */
export const FROZEN = new Set([]);

/** The placeholder version the owner publishes by hand to bootstrap a new name. */
export const BOOTSTRAP_VERSION = "0.0.0-bootstrap";

/**
 * Version numbers that exist on a registry's reservation list but not in its
 * published list: never propose or publish them again. npm permanently
 * reserves an unpublished version number, so a mis-numbered publish that was
 * `npm unpublish`ed can never be reused. The unpublished version also vanishes
 * from `npm view … versions`, so nothing upstream would stop the bump script
 * from proposing it again. Record every burned number here; the month's `R`
 * counter starts after it. (26.7.0 was unpublished from npmjs in July 2026;
 * every later version is higher, so it can't come up again.)
 */
export const BURNED_VERSIONS = new Set([]);

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const DEPENDENCY_FIELDS = ["dependencies", "optionalDependencies", "peerDependencies"];
const DIRECTORY_NAME = /^[a-z0-9][a-z0-9._-]*$/;

/** Every `packages/*` directory with a manifest: { dir, path, manifest }. */
export function readWorkspacePackages(root = repoRoot) {
  const packagesDir = join(root, "packages");
  return readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(packagesDir, entry.name, "package.json")))
    .map((entry) => {
      const path = join(packagesDir, entry.name);
      return { dir: entry.name, path, manifest: JSON.parse(readFileSync(join(path, "package.json"), "utf8")) };
    })
    .sort((a, b) => a.dir.localeCompare(b.dir));
}

/** The packages a release handles: public and not frozen (still unordered). */
export function selectReleasePackages(all, frozen = FROZEN) {
  return all.filter(({ manifest }) => !manifest.private && !frozen.has(manifest.name));
}

/** Is this the manifest of a package that waits for its first release (see above)? */
export const isWaiting = (manifest) => manifest.private === true && manifest.publishConfig?.access === "public";

/** The packages that wait for their first release, by directory name. */
export function waitingPackages({ root = repoRoot } = {}) {
  return readWorkspacePackages(root).filter(({ manifest }) => isWaiting(manifest));
}

/** The packages of `byName` that `pkg` depends on. */
function dependenciesWithin(pkg, byName) {
  return new Set(
    DEPENDENCY_FIELDS.flatMap((field) => Object.keys(pkg.manifest[field] ?? {}))
      .filter((name) => byName.has(name) && name !== pkg.manifest.name)
      .map((name) => byName.get(name)),
  );
}

/** Dependencies first; ties by directory name. Throws on a cycle. */
export function sortByDependencies(packages) {
  const byName = new Map(packages.map((pkg) => [pkg.manifest.name, pkg]));
  const waitingFor = new Map(packages.map((pkg) => [pkg, dependenciesWithin(pkg, byName)]));
  const ordered = [];
  const remaining = new Set(packages);
  while (remaining.size > 0) {
    const ready = [...remaining]
      .filter((pkg) => [...waitingFor.get(pkg)].every((dep) => !remaining.has(dep)))
      .sort((a, b) => a.dir.localeCompare(b.dir));
    if (ready.length === 0) {
      throw new Error(`Dependency cycle between: ${[...remaining].map((pkg) => pkg.manifest.name).join(", ")}`);
    }
    ordered.push(ready[0]);
    remaining.delete(ready[0]);
  }
  return ordered;
}

/** Public, not frozen, in dependency order. */
export function listReleasePackages({ root = repoRoot, frozen = FROZEN } = {}) {
  const all = readWorkspacePackages(root);
  const released = selectReleasePackages(all, frozen);
  // A released package can't depend on a workspace package that is private:
  // `workspace:*` would point at something that is never on the registry.
  const privateNames = new Set(all.filter(({ manifest }) => manifest.private).map(({ manifest }) => manifest.name));
  for (const { manifest } of released) {
    for (const field of DEPENDENCY_FIELDS) {
      for (const name of Object.keys(manifest[field] ?? {})) {
        if (privateNames.has(name)) {
          throw new Error(`${manifest.name} (public) depends on ${name}, which is private (${field}).`);
        }
      }
    }
  }
  return sortByDependencies(released);
}

/**
 * Names with no published version on the registry (`isEstablished(name)`
 * false: no record at all, or only the bootstrap placeholder) go last, in
 * their dependency order. A bootstrapped name is allowed, but still a first
 * publish: its trusted publisher is untested until the run publishes it.
 * Throws when an established package depends on one of them: it could not be
 * installed until that one is released. `packages` must already be in
 * dependency order. Returns { ordered, first }.
 */
export function orderByPublication(packages, isEstablished) {
  const first = packages.filter(({ manifest }) => !isEstablished(manifest.name));
  const firstSet = new Set(first);
  const established = packages.filter((pkg) => !firstSet.has(pkg));
  const byName = new Map(packages.map((pkg) => [pkg.manifest.name, pkg]));
  for (const pkg of established) {
    for (const dep of dependenciesWithin(pkg, byName)) {
      if (firstSet.has(dep)) {
        throw new Error(
          `${pkg.manifest.name} is already on npmjs but depends on ${dep.manifest.name}, which has no published version there (none, or only ${BOOTSTRAP_VERSION}). ` +
            `Release ${dep.manifest.name} first or drop the dependency.`,
        );
      }
    }
  }
  return { ordered: [...established, ...first], first };
}

/** Problems with the released packages, as strings (empty when fine). */
export function checkPackages(packages, burned = BURNED_VERSIONS) {
  const problems = [];
  if (packages.length === 0) problems.push("No public, non-frozen package found under packages/.");
  for (const { dir, manifest } of packages) {
    if (!DIRECTORY_NAME.test(dir)) {
      problems.push(`packages/${dir}: the directory name must match ${DIRECTORY_NAME} (the release puts it in shell loops and file names).`);
    }
    if (manifest.name !== `@n-uf/${dir}`) {
      problems.push(`packages/${dir} is named ${manifest.name}, expected @n-uf/${dir} (the release uses the directory name).`);
    }
    if (burned.has(manifest.version)) problems.push(`${manifest.name}@${manifest.version} is a burned version.`);
  }
  const lockstep = checkLockstep(packages);
  if (lockstep) problems.push(lockstep);
  return problems;
}

/** One message when the packages aren't all at one version, else null. */
export function checkLockstep(packages) {
  const versions = new Set(packages.map(({ manifest }) => manifest.version));
  if (versions.size <= 1) return null;
  return `All ${packages.length} packages must share one version: ${packages
    .map(({ manifest }) => `${manifest.name}@${manifest.version}`)
    .join(", ")}`;
}

const REQUIRED_IN_TARBALL = ["package/package.json", "package/README.md", "package/LICENSE", "package/CHANGELOG.md"];
const FORBIDDEN_IN_TARBALL = [/^package\/src\//, /\/(__tests__|tests?)\//, /\.(test|spec)\.[^/]+$/];

/** Problems with a tarball's file list, as strings (empty when fine). */
export function checkPackEntries(entries) {
  const problems = [];
  for (const required of REQUIRED_IN_TARBALL) {
    if (!entries.includes(required)) problems.push(`missing ${required.replace("package/", "")}`);
  }
  if (!entries.some((entry) => entry.startsWith("package/dist/") && !entry.endsWith("/"))) problems.push("no files under dist/");
  for (const entry of entries) {
    if (FORBIDDEN_IN_TARBALL.some((pattern) => pattern.test(entry))) problems.push(`must not ship ${entry.replace("package/", "")}`);
  }
  return problems;
}

/** Problems with one tarball on disk, as strings (empty when fine). */
export function checkTarball(file, root = repoRoot) {
  const entries = execFileSync("tar", ["-tzf", file], { encoding: "utf8" }).split("\n").filter(Boolean);
  const problems = checkPackEntries(entries);
  if (entries.includes("package/LICENSE")) {
    const shipped = execFileSync("tar", ["-xOzf", file, "package/LICENSE"], { maxBuffer: 1 << 24 });
    if (!shipped.equals(readFileSync(join(root, "LICENSE")))) problems.push("LICENSE differs from the root LICENSE");
  }
  return problems;
}

const NOT_FOUND = /E404|No match found|is not in this registry/;

/** Does npm's stderr say the package or version isn't on the registry? */
export function isNotFound(stderr) {
  return NOT_FOUND.test(String(stderr ?? ""));
}

/** stdout of a read-only `npm view <spec> <field>`, or null when the registry says not found. */
function npmView(spec, field, registry, extraArgs = []) {
  try {
    return execFileSync("npm", ["view", spec, field, ...extraArgs, "--registry", registry, `--@n-uf:registry=${registry}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (error) {
    if (isNotFound(error.stderr)) return null;
    throw new Error(`Could not check ${registry} for ${spec}: ${String(error.stderr || error.message).trim()}`, {
      cause: error,
    });
  }
}

/** Is `name@version` on the registry? Anything but "not found" that isn't the version throws. */
export function npmHasVersion(name, version, registry) {
  const out = npmView(`${name}@${version}`, "version", registry);
  if (out === null || out === "") return false;
  if (out !== version) throw new Error(`Unexpected answer from ${registry} for ${name}@${version}: ${out}`);
  return true;
}

/**
 * What the registry has of the package: "none" (no record), "bootstrap" (only
 * the BOOTSTRAP_VERSION placeholder, or no versions at all) or "established"
 * (some other version). `npm view … versions --json` answers an array, or a
 * bare string when there is a single version.
 */
export function npmPublicationState(name, registry) {
  const out = npmView(name, "versions", registry, ["--json"]);
  if (out === null) return "none";
  let versions = [];
  if (out !== "") {
    try {
      versions = JSON.parse(out);
    } catch {
      throw new Error(`Unexpected answer from ${registry} for ${name}: ${out}`);
    }
  }
  if (typeof versions === "string") versions = [versions];
  if (!Array.isArray(versions)) throw new Error(`Unexpected answer from ${registry} for ${name}: ${out}`);
  return versions.some((version) => version !== BOOTSTRAP_VERSION) ? "established" : "bootstrap";
}

/**
 * The packages whose manifest version is missing on at least one registry: the
 * ones a release run would have something to publish for. `has` is injectable
 * for tests.
 */
export function unpublishedPackages(packages, registries, has = npmHasVersion) {
  return packages.filter(({ manifest }) => registries.some((registry) => !has(manifest.name, manifest.version, registry)));
}

function option(args, flag) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) if (args[i] === flag) values.push(args[i + 1]);
  return values;
}

/** The checked release list; exits with the problems printed when it isn't fit to release. */
function loadChecked(root) {
  const packages = listReleasePackages({ root });
  const problems = checkPackages(packages);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  return packages;
}

function main(argv) {
  const rootOption = option(argv, "--root")[0];
  const root = rootOption ? resolve(rootOption) : repoRoot;
  const registries = option(argv, "--registry");
  const valueFlags = ["--root", "--registry", "--only"];
  const positional = argv.filter((arg, i) => !arg.startsWith("--") && !valueFlags.includes(argv[i - 1]));
  const command = positional[0] ?? "list";

  try {
    if (command === "check-pack") {
      const files = positional.slice(1);
      if (files.length === 0) throw new Error("check-pack needs at least one tarball.");
      let failed = false;
      for (const file of files) {
        const problems = checkTarball(file, root);
        for (const problem of problems) console.error(`${basename(file)}: ${problem}`);
        failed ||= problems.length > 0;
      }
      process.exit(failed ? 1 : 0);
    }

    if (command === "list") {
      let packages = loadChecked(root);
      if (registries.length > 1) throw new Error("list takes at most one --registry (npmjs).");
      if (registries.length === 1) packages = orderByPublication(packages, (name) => npmPublicationState(name, registries[0]) === "established").ordered;
      if (argv.includes("--json")) {
        console.log(JSON.stringify(packages.map(({ dir, manifest }) => ({ dir, name: manifest.name, version: manifest.version }))));
      } else {
        for (const { dir } of packages) console.log(dir);
      }
    } else if (command === "first-publish") {
      if (registries.length !== 1) throw new Error("first-publish needs exactly one --registry <npmjs url>.");
      const only = option(argv, "--only")[0];
      if (only !== undefined && only !== "none" && only !== "bootstrap") throw new Error("--only takes none or bootstrap.");
      const states = new Map();
      const state = (name) => {
        if (!states.has(name)) states.set(name, npmPublicationState(name, registries[0]));
        return states.get(name);
      };
      const { first } = orderByPublication(loadChecked(root), (name) => state(name) === "established");
      for (const { dir, manifest } of first) if (only === undefined || state(manifest.name) === only) console.log(dir);
    } else if (command === "unpublished") {
      if (registries.length === 0) throw new Error("unpublished needs at least one --registry <url>.");
      for (const { dir } of unpublishedPackages(loadChecked(root), registries)) console.log(dir);
    } else {
      throw new Error(`Unknown command "${command}". Expected list, first-publish, unpublished or check-pack.`);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
