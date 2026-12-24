// Run with `node --test "scripts/*.test.mjs"` (no dependencies). The release
// workflow runs it in its first job.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkLockstep,
  checkPackEntries,
  checkPackages,
  checkTarball,
  isNotFound,
  listReleasePackages,
  npmHasVersion,
  npmPublicationState,
  orderByPublication,
  sortByDependencies,
  unpublishedPackages,
  waitingPackages,
} from "./release-packages.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "release-packages.mjs");
const LICENSE = "root licence\n";
const NPMJS = "https://registry.npmjs.org";

const cleanup = [];
after(() => {
  for (const dir of cleanup) rmSync(dir, { recursive: true, force: true });
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "release-packages-"));
  cleanup.push(dir);
  return dir;
};

/** A scratch repo root: { dir: manifest } under packages/ and the root LICENSE. */
function scratchRoot(packages) {
  const root = tempDir();
  writeFileSync(join(root, "LICENSE"), LICENSE);
  for (const [dir, manifest] of Object.entries(packages)) {
    mkdirSync(join(root, "packages", dir), { recursive: true });
    writeFileSync(join(root, "packages", dir, "package.json"), JSON.stringify(manifest));
  }
  return root;
}

// A stand-in `npm` first on PATH: `npm view <spec> <field>` answers from
// FAKE_NPM_KNOWN (space-separated `name@version` entries), prints a 404 for
// anything else, prints FAKE_NPM_ANSWER when set, and fails like a network
// error when FAKE_NPM_BROKEN is set.
let fakeBin;
before(() => {
  fakeBin = tempDir();
  const fake = join(fakeBin, "npm");
  writeFileSync(
    fake,
    `#!/usr/bin/env node
const [, , , spec, field] = process.argv;
if (process.env.FAKE_NPM_BROKEN) { console.error("npm error code ENOTFOUND: network is down"); process.exit(1); }
const known = (process.env.FAKE_NPM_KNOWN ?? "").split(" ").filter(Boolean);
const at = spec.lastIndexOf("@");
const name = at > 0 ? spec.slice(0, at) : spec;
const found = at > 0 ? known.includes(spec) : known.some((entry) => entry.startsWith(name + "@"));
if (!found) { console.error("npm error code E404\\nnpm error 404 No match found for " + spec); process.exit(1); }
const versions = known.filter((entry) => entry.startsWith(name + "@")).map((entry) => entry.slice(name.length + 1));
const answer = field === "version" ? spec.slice(at + 1) : field === "versions" ? JSON.stringify(versions.length === 1 ? versions[0] : versions) : name;
console.log(process.env.FAKE_NPM_ANSWER ?? answer);
`,
  );
  chmodSync(fake, 0o755);
});

const fakeEnv = (known, extra = {}) => ({
  ...process.env,
  PATH: `${fakeBin}:${process.env.PATH}`,
  FAKE_NPM_KNOWN: known.join(" "),
  ...extra,
});

/** Runs `fn` with the fake npm on this process's PATH. */
function withFakeNpm(known, extra, fn) {
  const saved = { ...process.env };
  Object.assign(process.env, fakeEnv(known, extra));
  try {
    return fn();
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
}

const cli = (args, env = process.env) => {
  const run = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env });
  return { code: run.status, out: run.stdout.trim().split("\n").filter(Boolean), err: run.stderr.trim() };
};

const pkg = (name, extra = {}) => ({ name: `@n-uf/${name}`, version: "26.11.1", ...extra });
const FAMILY = {
  "doodl-go": pkg("doodl-go", {
    dependencies: { "@n-uf/doodl": "workspace:*", "@n-uf/doodl-react": "workspace:*", "@n-uf/doodl-react-pdf": "workspace:*" },
  }),
  "doodl-notes": pkg("doodl-notes", { private: true, dependencies: { "@n-uf/doodl": "workspace:*" } }),
  "doodl-react-pdf": pkg("doodl-react-pdf", {
    dependencies: { "@n-uf/doodl": "workspace:*", "@n-uf/doodl-react": "workspace:*" },
  }),
  "doodl-react": pkg("doodl-react", { dependencies: { "@n-uf/doodl": "workspace:*" } }),
  doodl: pkg("doodl"),
};
const NOTES_PUBLIC = { ...FAMILY, "doodl-notes": { ...FAMILY["doodl-notes"], private: false } };
const names = (packages) => packages.map(({ dir }) => dir);
const ON_NPMJS = ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go"].map((name) => `@n-uf/${name}@26.11.1`);

test("lists the public packages, dependencies first, without private ones", () => {
  const root = scratchRoot(FAMILY);
  assert.deepEqual(names(listReleasePackages({ root, frozen: new Set() })), ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go"]);
});

test("a private package that goes public joins the list in dependency order", () => {
  const root = scratchRoot(NOTES_PUBLIC);
  assert.deepEqual(names(listReleasePackages({ root, frozen: new Set() })), [
    "doodl",
    "doodl-notes",
    "doodl-react",
    "doodl-react-pdf",
    "doodl-go",
  ]);
});

test("a frozen package drops out of the list and out of the lockstep", () => {
  const root = scratchRoot({ ...FAMILY, "doodl-go": { ...FAMILY["doodl-go"], version: "26.10.3" } });
  const packages = listReleasePackages({ root, frozen: new Set(["@n-uf/doodl-go"]) });
  assert.deepEqual(names(packages), ["doodl", "doodl-react", "doodl-react-pdf"]);
  assert.equal(checkLockstep(packages), null);
  assert.match(checkLockstep(listReleasePackages({ root, frozen: new Set() })), /must share one version/);
});

test("a dependency cycle and a public-on-private dependency are refused", () => {
  const cycle = [
    { dir: "a", manifest: pkg("a", { dependencies: { "@n-uf/b": "1" } }) },
    { dir: "b", manifest: pkg("b", { dependencies: { "@n-uf/a": "1" } }) },
  ];
  assert.throws(() => sortByDependencies(cycle), /cycle/);

  const root = scratchRoot({
    "doodl-notes": pkg("doodl-notes", { private: true }),
    doodl: pkg("doodl", { dependencies: { "@n-uf/doodl-notes": "workspace:*" } }),
  });
  assert.throws(() => listReleasePackages({ root, frozen: new Set() }), /which is private/);
});

test("names, burned versions and lockstep are checked", () => {
  const packages = [
    { dir: "doodl", manifest: pkg("doodl") },
    { dir: "doodl-react", manifest: pkg("other", { version: "26.11.2" }) },
  ];
  const problems = checkPackages(packages, new Set(["26.11.1"]));
  assert.equal(problems.length, 3);
  assert.match(problems.join("\n"), /expected @n-uf\/doodl-react/);
  assert.match(problems.join("\n"), /burned/);
  assert.match(problems.join("\n"), /All 2 packages must share one version/);
});

test("a package directory must be a plain lower-case name", () => {
  for (const dir of ["Doodl", "doodl react", "doodl;rm", "-doodl", "doodl$x", "doo/dl"]) {
    const problems = checkPackages([{ dir, manifest: pkg(dir) }]);
    assert.match(problems.join("\n"), /directory name must match/, dir);
  }
  for (const dir of ["doodl", "doodl-react-pdf", "a1", "doodl.x_y"]) {
    assert.deepEqual(checkPackages([{ dir, manifest: pkg(dir) }]), [], dir);
  }
});

test("first publishes go last, keeping dependency order; established packages may not depend on them", () => {
  const packages = listReleasePackages({ root: scratchRoot(NOTES_PUBLIC), frozen: new Set() });
  // doodl-notes is new, so it moves behind doodl-go
  const known = new Set(["@n-uf/doodl", "@n-uf/doodl-react", "@n-uf/doodl-react-pdf", "@n-uf/doodl-go"]);
  const { ordered, first } = orderByPublication(packages, (name) => known.has(name));
  assert.deepEqual(names(ordered), ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go", "doodl-notes"]);
  assert.deepEqual(names(first), ["doodl-notes"]);

  // nothing new: the order is left as it was
  assert.deepEqual(names(orderByPublication(packages, () => true).ordered), names(packages));

  // two new names that depend on each other stay in dependency order
  const chain = sortByDependencies([
    { dir: "b", manifest: pkg("b", { dependencies: { "@n-uf/a": "1" } }) },
    { dir: "a", manifest: pkg("a") },
    { dir: "c", manifest: pkg("c") },
  ]);
  assert.deepEqual(names(orderByPublication(chain, (name) => name === "@n-uf/c").ordered), ["c", "a", "b"]);

  // an established package that depends on a new one is refused at plan time
  const dependsOnNew = listReleasePackages({
    root: scratchRoot({ ...NOTES_PUBLIC, "doodl-react": { ...NOTES_PUBLIC["doodl-react"], dependencies: { "@n-uf/doodl-notes": "workspace:*" } } }),
    frozen: new Set(),
  });
  assert.throws(
    () => orderByPublication(dependsOnNew, (name) => name !== "@n-uf/doodl-notes"),
    /@n-uf\/doodl-react is already on npmjs but depends on @n-uf\/doodl-notes, which has no published version there \(none, or only 0\.0\.0-bootstrap\)/,
  );
});

test("a tarball needs its files and nothing from src or tests", () => {
  const good = ["package/package.json", "package/README.md", "package/LICENSE", "package/CHANGELOG.md", "package/dist/", "package/dist/index.js"];
  assert.deepEqual(checkPackEntries(good), []);
  const bad = checkPackEntries(["package/package.json", "package/src/a.ts", "package/dist/a.test.js", "package/dist/x/"]);
  assert.deepEqual(bad, [
    "missing README.md",
    "missing LICENSE",
    "missing CHANGELOG.md",
    "must not ship src/a.ts",
    "must not ship dist/a.test.js",
  ]);
  assert.ok(checkPackEntries(["package/dist/"]).includes("no files under dist/"));
});

/** A real small tarball: { path: content } under package/. */
function makeTarball(files) {
  const dir = tempDir();
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, "package", path)), { recursive: true });
    writeFileSync(join(dir, "package", path), content);
  }
  const file = join(dir, "pkg.tgz");
  execFileSync("tar", ["-czf", file, "-C", dir, "package"]);
  return file;
}
const GOOD_FILES = { "package.json": "{}", "README.md": "r", LICENSE, "CHANGELOG.md": "c", "dist/index.js": "x" };

test("checkTarball reads a real tarball: contents and LICENSE against the root one", () => {
  const root = scratchRoot({});
  assert.deepEqual(checkTarball(makeTarball(GOOD_FILES), root), []);
  assert.deepEqual(checkTarball(makeTarball({ ...GOOD_FILES, LICENSE: "edited\n" }), root), ["LICENSE differs from the root LICENSE"]);
  const withoutLicense = { ...GOOD_FILES };
  delete withoutLicense.LICENSE;
  assert.deepEqual(checkTarball(makeTarball({ ...withoutLicense, "src/a.ts": "x" }), root), [
    "missing LICENSE",
    "must not ship src/", // tar lists the directory entry too
    "must not ship src/a.ts",
  ]);
});

test("npm lookups: found, not found, and the not-found parsing", () => {
  assert.equal(isNotFound("npm error code E404\nnpm error 404 Not Found"), true);
  assert.equal(isNotFound("npm error No match found for version 1.0.0"), true);
  assert.equal(isNotFound("npm error 'x' is not in this registry."), true);
  assert.equal(isNotFound("npm error code ENOTFOUND network is down"), false);
  assert.equal(isNotFound(undefined), false);

  withFakeNpm(["@n-uf/doodl@26.11.1"], {}, () => {
    assert.equal(npmHasVersion("@n-uf/doodl", "26.11.1", NPMJS), true);
    assert.equal(npmHasVersion("@n-uf/doodl", "26.12.0", NPMJS), false);
    assert.equal(npmHasVersion("@n-uf/other", "26.11.1", NPMJS), false);
    assert.equal(npmPublicationState("@n-uf/doodl", NPMJS), "established");
    assert.equal(npmPublicationState("@n-uf/other", NPMJS), "none");
  });
  // A network failure is an error, never "not found" (which would mean "new")
  withFakeNpm([], { FAKE_NPM_BROKEN: "1" }, () => {
    assert.throws(() => npmHasVersion("@n-uf/doodl", "26.11.1", NPMJS), /Could not check .* ENOTFOUND/);
    assert.throws(() => npmPublicationState("@n-uf/doodl", NPMJS), /Could not check/);
  });
  withFakeNpm(["@n-uf/doodl@26.11.1"], { FAKE_NPM_ANSWER: "not json" }, () => {
    assert.throws(() => npmPublicationState("@n-uf/doodl", NPMJS), /Unexpected answer/);
  });
  withFakeNpm(["@n-uf/doodl@26.11.1"], { FAKE_NPM_ANSWER: "something else" }, () => {
    assert.throws(() => npmHasVersion("@n-uf/doodl", "26.11.1", NPMJS), /Unexpected answer/);
  });
});

test("a name with only the bootstrap placeholder is still a first publish, and is allowed", () => {
  const BOOTSTRAP = "0.0.0-bootstrap";
  withFakeNpm(
    [`@n-uf/a@${BOOTSTRAP}`, `@n-uf/b@${BOOTSTRAP}`, "@n-uf/b@26.11.1", `@n-uf/c@${BOOTSTRAP}`, "@n-uf/c@26.10.0", "@n-uf/c@26.11.1"],
    {},
    () => {
      // one version (a bare string in npm's answer) or several, with and without the placeholder
      assert.equal(npmPublicationState("@n-uf/a", NPMJS), "bootstrap");
      assert.equal(npmPublicationState("@n-uf/b", NPMJS), "established");
      assert.equal(npmPublicationState("@n-uf/c", NPMJS), "established");
      assert.equal(npmPublicationState("@n-uf/missing", NPMJS), "none");
    },
  );
  // an empty answer (a name whose versions are all gone) is not established either
  withFakeNpm(["@n-uf/a@1.0.0"], { FAKE_NPM_ANSWER: "" }, () => {
    assert.equal(npmPublicationState("@n-uf/a", NPMJS), "bootstrap");
  });

  // doodl-notes bootstrapped: back in dependency order it would be second, but it still goes last
  const packages = listReleasePackages({ root: scratchRoot(NOTES_PUBLIC), frozen: new Set() });
  const state = { "@n-uf/doodl-notes": "bootstrap" };
  const { ordered, first } = orderByPublication(packages, (name) => (state[name] ?? "established") === "established");
  assert.deepEqual(names(ordered), ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go", "doodl-notes"]);
  assert.deepEqual(names(first), ["doodl-notes"]);
});

test("a package and its add-on, both new: the package, then the add-on, after the established ones", () => {
  // (By name alone doodl-notes-live would come before doodl-react.)
  const root = scratchRoot({ ...NOTES_PUBLIC, "doodl-notes-live": pkg("doodl-notes-live", { peerDependencies: { "@n-uf/doodl-notes": "workspace:*" } }) });
  const env = fakeEnv(ON_NPMJS);
  assert.deepEqual(cli(["list", "--root", root, "--registry", NPMJS], env).out, ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go", "doodl-notes", "doodl-notes-live"]);
  assert.deepEqual(cli(["first-publish", "--root", root, "--registry", NPMJS], env).out, ["doodl-notes", "doodl-notes-live"]);

  // the add-on public and the package still private is refused: nobody could install it
  const alone = scratchRoot({ ...FAMILY, "doodl-notes-live": pkg("doodl-notes-live", { peerDependencies: { "@n-uf/doodl-notes": "workspace:*" } }) });
  assert.match(cli(["list", "--root", alone], env).err, /doodl-notes-live \(public\) depends on @n-uf\/doodl-notes, which is private/);
});

/** The family with doodl-notes and its add-on waiting: private, and to be published publicly one day. */
const WAITING = {
  ...FAMILY,
  "doodl-notes": { ...FAMILY["doodl-notes"], publishConfig: { access: "public" } },
  "doodl-notes-live": pkg("doodl-notes-live", { private: true, publishConfig: { access: "public" }, peerDependencies: { "@n-uf/doodl-notes": "workspace:*" } }),
  "doodl-notes-demo": pkg("doodl-notes-demo", { private: true, version: "1.0.0" }),
};
const FOUR = ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go"];

test("a package that waits for its first release: nothing of it is published, before and after its placeholder is on npmjs", () => {
  const root = scratchRoot(WAITING);
  assert.deepEqual(names(waitingPackages({ root })), ["doodl-notes", "doodl-notes-live"]);
  for (const known of [ON_NPMJS, [...ON_NPMJS, "@n-uf/doodl-notes@0.0.0-bootstrap", "@n-uf/doodl-notes-live@0.0.0-bootstrap"]]) {
    const env = fakeEnv(known);
    assert.deepEqual(cli(["list", "--root", root, "--registry", NPMJS], env).out, FOUR);
    assert.deepEqual(cli(["unpublished", "--root", root, "--registry", NPMJS], env), { code: 0, out: [], err: "" });
    assert.deepEqual(cli(["first-publish", "--root", root, "--registry", NPMJS], env).out, []);
  }
  // public and not private any more, at a version nobody has: in the list
  const open = (dir) => ({ ...WAITING[dir], private: false });
  const released = scratchRoot({ ...WAITING, "doodl-notes": open("doodl-notes"), "doodl-notes-live": open("doodl-notes-live") });
  assert.deepEqual(cli(["list", "--root", released, "--registry", NPMJS], fakeEnv(ON_NPMJS)).out, [...FOUR, "doodl-notes", "doodl-notes-live"]);
  assert.deepEqual(waitingPackages({ root: released }), []);
});

test("the version bump takes the waiting packages along, keeps them private and says what to do", () => {
  const root = scratchRoot(WAITING);
  const bump = (...args) => spawnSync(process.execPath, [join(dirname(SCRIPT), "calendar-version-bump.mjs"), "--root", root, ...args], { encoding: "utf8", env: { ...process.env, CALENDAR_VERSION_TODAY: "2026-12-29" } });
  const read = (dir) => JSON.parse(readFileSync(join(root, "packages", dir, "package.json"), "utf8"));

  assert.equal(bump("--dry-run").stdout, "26.12.0\n");
  assert.equal(read("doodl-notes").version, "26.11.1");

  const run = bump("--apply");
  assert.equal(run.status, 0, run.stderr);
  for (const dir of [...FOUR, "doodl-notes", "doodl-notes-live"]) assert.equal(read(dir).version, "26.12.0", dir);
  for (const dir of ["doodl-notes", "doodl-notes-live"]) assert.equal(read(dir).private, true, dir);
  assert.equal(read("doodl-notes-demo").version, "1.0.0");
  assert.match(run.stderr, /still "private": true: @n-uf\/doodl-notes, @n-uf\/doodl-notes-live\./);
  assert.match(run.stderr, /change "private" to false[^]*in this release PR[^]*CONTRIBUTING\.md/);

  // with nothing waiting it says nothing of the kind
  const plain = scratchRoot(FAMILY);
  const quiet = spawnSync(process.execPath, [join(dirname(SCRIPT), "calendar-version-bump.mjs"), "--root", plain, "--apply"], { encoding: "utf8", env: { ...process.env, CALENDAR_VERSION_TODAY: "2026-12-29" } });
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.doesNotMatch(quiet.stderr, /private/);
});

test("early exit: a manifest-only change publishes nothing, a new version does", () => {
  const packages = [
    { dir: "doodl", manifest: pkg("doodl") },
    { dir: "doodl-react", manifest: pkg("doodl-react") },
  ];
  const registries = ["https://npm.example", "https://gh.example"];
  const published = new Set(registries.flatMap((registry) => packages.map(({ manifest }) => `${registry} ${manifest.name}@${manifest.version}`)));
  const has = (name, version, registry) => published.has(`${registry} ${name}@${version}`);

  // A devDependency edit leaves every version where it is on both registries
  assert.deepEqual(unpublishedPackages(packages, registries, has), []);

  // A bump: the new version is on neither registry
  const bumped = packages.map(({ dir, manifest }) => ({ dir, manifest: { ...manifest, version: "26.12.0" } }));
  assert.deepEqual(names(unpublishedPackages(bumped, registries, has)), ["doodl", "doodl-react"]);

  // Published to npmjs but not to GitHub Packages: a re-run still has work
  published.delete("https://gh.example @n-uf/doodl-react@26.11.1");
  assert.deepEqual(names(unpublishedPackages(packages, registries, has)), ["doodl-react"]);
});

test("CLI: list, --root and --json", () => {
  const root = scratchRoot(FAMILY);
  assert.deepEqual(cli(["--root", root]), { code: 0, out: ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go"], err: "" });
  assert.deepEqual(cli(["list", "--root", root]).out, ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go"]);
  const json = JSON.parse(cli(["list", "--json", "--root", root]).out[0]);
  assert.deepEqual(json[0], { dir: "doodl", name: "@n-uf/doodl", version: "26.11.1" });
  assert.equal(json.length, 4);

  // an unfit list exits 1 with the problem on stderr
  const skewed = scratchRoot({ ...FAMILY, doodl: pkg("doodl", { version: "26.11.2" }) });
  const run = cli(["list", "--root", skewed]);
  assert.equal(run.code, 1);
  assert.match(run.err, /All 4 packages must share one version/);

  assert.equal(cli(["bogus", "--root", root]).code, 1);
  assert.match(cli(["bogus", "--root", root]).err, /Unknown command/);
});

test("CLI: list --registry puts first publishes last; first-publish names them", () => {
  const root = scratchRoot(NOTES_PUBLIC);
  const env = fakeEnv(ON_NPMJS);
  const listed = cli(["list", "--root", root, "--registry", NPMJS], env);
  assert.deepEqual(listed.out, ["doodl", "doodl-react", "doodl-react-pdf", "doodl-go", "doodl-notes"]);
  assert.deepEqual(cli(["first-publish", "--root", root, "--registry", NPMJS], env).out, ["doodl-notes"]);

  // --only tells a name with no record from one that only has the placeholder
  assert.deepEqual(cli(["first-publish", "--root", root, "--registry", NPMJS, "--only", "none"], env).out, ["doodl-notes"]);
  assert.deepEqual(cli(["first-publish", "--root", root, "--registry", NPMJS, "--only", "bootstrap"], env).out, []);
  assert.match(cli(["first-publish", "--root", root, "--registry", NPMJS, "--only", "x"], env).err, /--only takes none or bootstrap/);

  // bootstrapped doodl-notes (only 0.0.0-bootstrap on npmjs): allowed, still last, still a first publish
  const bootstrapped = fakeEnv([...ON_NPMJS, "@n-uf/doodl-notes@0.0.0-bootstrap"]);
  assert.deepEqual(cli(["list", "--root", root, "--registry", NPMJS], bootstrapped).out, [
    "doodl",
    "doodl-react",
    "doodl-react-pdf",
    "doodl-go",
    "doodl-notes",
  ]);
  assert.deepEqual(cli(["first-publish", "--root", root, "--registry", NPMJS], bootstrapped).out, ["doodl-notes"]);
  assert.deepEqual(cli(["first-publish", "--root", root, "--registry", NPMJS, "--only", "none"], bootstrapped).out, []);
  assert.deepEqual(cli(["first-publish", "--root", root, "--registry", NPMJS, "--only", "bootstrap"], bootstrapped).out, ["doodl-notes"]);

  // all four already on npmjs and notes private: no first publish
  assert.deepEqual(cli(["first-publish", "--root", scratchRoot(FAMILY), "--registry", NPMJS], env), { code: 0, out: [], err: "" });

  // an established package depending on a new one fails at plan time
  const broken = scratchRoot({
    ...NOTES_PUBLIC,
    "doodl-react": { ...NOTES_PUBLIC["doodl-react"], dependencies: { "@n-uf/doodl-notes": "workspace:*" } },
  });
  const failed = cli(["list", "--root", broken, "--registry", NPMJS], env);
  assert.equal(failed.code, 1);
  assert.match(failed.err, /already on npmjs but depends on @n-uf\/doodl-notes/);

  // usage errors
  assert.equal(cli(["first-publish", "--root", root], env).code, 1);
  assert.match(cli(["list", "--root", root, "--registry", NPMJS, "--registry", NPMJS], env).err, /at most one --registry/);
  // a registry that can't be reached is an error, not "everything is new"
  assert.equal(cli(["first-publish", "--root", root, "--registry", NPMJS], fakeEnv([], { FAKE_NPM_BROKEN: "1" })).code, 1);
});

test("CLI: unpublished with --registry; a manifest-only change exits early", () => {
  const root = scratchRoot(FAMILY);
  const registries = ["--registry", NPMJS, "--registry", "https://npm.pkg.github.com"];
  // every version is on every registry: nothing to publish
  assert.deepEqual(cli(["unpublished", "--root", root, ...registries], fakeEnv(ON_NPMJS)), { code: 0, out: [], err: "" });
  // a bump: nothing has the new version
  const bumped = scratchRoot(Object.fromEntries(Object.entries(FAMILY).map(([dir, m]) => [dir, { ...m, version: "26.12.0" }])));
  assert.deepEqual(cli(["unpublished", "--root", bumped, ...registries], fakeEnv(ON_NPMJS)).out, [
    "doodl",
    "doodl-react",
    "doodl-react-pdf",
    "doodl-go",
  ]);
  assert.match(cli(["unpublished", "--root", root], fakeEnv(ON_NPMJS)).err, /needs at least one --registry/);
});

test("CLI: check-pack exits 1 on a bad tarball", () => {
  const root = scratchRoot({});
  assert.equal(cli(["check-pack", makeTarball(GOOD_FILES), "--root", root]).code, 0);
  const bad = cli(["check-pack", makeTarball({ ...GOOD_FILES, LICENSE: "edited\n" }), "--root", root]);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /pkg\.tgz: LICENSE differs from the root LICENSE/);
  assert.equal(cli(["check-pack"]).code, 1);
});
