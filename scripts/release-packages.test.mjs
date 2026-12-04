// Run with `node --test scripts/` (no dependencies). The release workflow runs
// it in its first job.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  checkLicenses,
  checkLockstep,
  checkPackEntries,
  checkPackages,
  listReleasePackages,
  sortByDependencies,
  unpublishedPackages,
} from "./release-packages.mjs";

const LICENSE = "root licence\n";

/** A scratch repo root: { dir: manifest } under packages/, root LICENSE, copies as given. */
function scratchRoot(packages, { licenses = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "release-packages-"));
  writeFileSync(join(root, "LICENSE"), LICENSE);
  for (const [dir, manifest] of Object.entries(packages)) {
    mkdirSync(join(root, "packages", dir), { recursive: true });
    writeFileSync(join(root, "packages", dir, "package.json"), JSON.stringify(manifest));
    const license = dir in licenses ? licenses[dir] : LICENSE;
    if (license !== null) writeFileSync(join(root, "packages", dir, "LICENSE"), license);
  }
  return root;
}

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
const names = (packages) => packages.map(({ dir }) => dir);

test("lists the public packages, dependencies first, without private ones", () => {
  const root = scratchRoot(FAMILY);
  try {
    assert.deepEqual(names(listReleasePackages({ root, frozen: new Set() })), [
      "doodl",
      "doodl-react",
      "doodl-react-pdf",
      "doodl-go",
    ]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a private package that goes public joins the list in dependency order", () => {
  const root = scratchRoot({ ...FAMILY, "doodl-notes": { ...FAMILY["doodl-notes"], private: false } });
  try {
    assert.deepEqual(names(listReleasePackages({ root, frozen: new Set() })), [
      "doodl",
      "doodl-notes",
      "doodl-react",
      "doodl-react-pdf",
      "doodl-go",
    ]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a frozen package drops out of the list and out of the lockstep", () => {
  const root = scratchRoot({ ...FAMILY, "doodl-go": { ...FAMILY["doodl-go"], version: "26.10.3" } });
  try {
    const packages = listReleasePackages({ root, frozen: new Set(["@n-uf/doodl-go"]) });
    assert.deepEqual(names(packages), ["doodl", "doodl-react", "doodl-react-pdf"]);
    assert.equal(checkLockstep(packages), null);
    assert.match(checkLockstep(listReleasePackages({ root, frozen: new Set() })), /must share one version/);
  } finally {
    rmSync(root, { recursive: true });
  }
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
  try {
    assert.throws(() => listReleasePackages({ root, frozen: new Set() }), /which is private/);
  } finally {
    rmSync(root, { recursive: true });
  }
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

test("a LICENSE copy must exist and equal the root one", () => {
  const root = scratchRoot(
    { doodl: pkg("doodl"), "doodl-react": pkg("doodl-react"), "doodl-go": pkg("doodl-go") },
    { licenses: { "doodl-react": "edited\n", "doodl-go": null } },
  );
  try {
    const problems = checkLicenses(listReleasePackages({ root, frozen: new Set() }), root);
    assert.deepEqual(problems, [
      "packages/doodl-go/LICENSE is missing (copy the root LICENSE).",
      "packages/doodl-react/LICENSE differs from the root LICENSE.",
    ]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a tarball needs its files and nothing from src or tests", () => {
  const good = [
    "package/package.json",
    "package/README.md",
    "package/LICENSE",
    "package/CHANGELOG.md",
    "package/dist/",
    "package/dist/index.js",
  ];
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
