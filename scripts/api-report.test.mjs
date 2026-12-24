// Tests of scripts/api-report.mjs. Run: node --test scripts/api-report.test.mjs
// (the core's `test` script runs it).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import {
  announcedNames,
  checkChangelogText,
  entriesOf,
  findCollisions,
  packageDirOf,
  publicNames,
  publishedPackages,
  staleAllowlistEntries,
} from "./api-report.mjs";

const section = (...lines) => ["# @n-uf/x", "", "## 26.12.0 — 2026-12-01", "", ...lines, "", "## 26.11.0 — 2026-11-01", "", "- New: `OldThing`."].join("\n");
const announced = (...lines) => announcedNames(section(...lines)).names.map((n) => n.name);

describe("CHANGELOG announcements (finding 1: forms)", () => {
  it("New: `x`", () => assert.deepEqual(announced("- New: `renderThing(a, b)`."), ["renderThing"]));
  it("**New:** `x` (emphasis around New:)", () => assert.deepEqual(announced("- **New:** `Thing`"), ["Thing"]));
  it("_New_: `x` and *New:* `x`", () => {
    assert.deepEqual(announced("- _New_: `a`"), ["a"]);
    assert.deepEqual(announced("- *New:* `b`"), ["b"]);
  });
  it("New directly followed by a backtick", () => assert.deepEqual(announced("- New `Thing`."), ["Thing"]));
  it("New `Owner.member` checks Owner", () =>
    assert.deepEqual(announced("- New `SelectionDriverOptions.validateAgainstSpans` (`true | false`)."), ["SelectionDriverOptions"]));
  it("New: the `x` function (name inside a sentence)", () => assert.deepEqual(announced("- New: the `makeThing` function."), ["makeThing"]));
  it("every name in a list: New: `a`, `b` and `c`", () => assert.deepEqual(announced("- New: `a`, `b` and `c`."), ["a", "b", "c"]));
  it("New type `X` and New types `X` and `Y`", () => {
    assert.deepEqual(announced("- New type `FindTextResult`."), ["FindTextResult"]);
    assert.deepEqual(announced("- New types `ExtractTextOptions` and `TextSnapMode`."), ["ExtractTextOptions", "TextSnapMode"]);
  });
  it("two announcements on one line", () =>
    assert.deepEqual(announced('- New: `extractTextFromBounds(layer, { snap: "word" })`. The default stays `"char"`. New types `ExtractTextOptions` and `TextSnapMode`.'), [
      "extractTextFromBounds",
      "ExtractTextOptions",
      "TextSnapMode",
    ]));
  it("the 26.11.1 shape: lowercase prose spans after the announced name are not names", () =>
    assert.deepEqual(
      announced("- New: `findTextInTextLayerDetailed(...)` returns `{ matches, truncated }`, where `truncated` says whether `maxMatches` cut the list short. New type `FindTextResult`."),
      ["findTextInTextLayerDetailed", "FindTextResult"]
    ));
  it("a later PascalCase span of the same announcement is checked", () =>
    assert.deepEqual(announced("- New: `makeThing` returns a `ThingHandle`."), ["makeThing", "ThingHandle"]));
  it("only the newest section counts", () => assert.ok(!announced("- nothing new").includes("OldThing")));
  it("a line with no announcement names nothing", () => assert.deepEqual(announced("- Fixed `brokenThing` and the `x` option."), []));
});

describe("CHANGELOG announcements (finding 2: members are not exports)", () => {
  it("New option `snap` names nothing", () => assert.deepEqual(announced("- New option `snap` for the extractor."), []));
  it("New method `ping()` names nothing", () => assert.deepEqual(announced("- New method `ping()` on the instance."), []));
  it("New options `a` and `b` names nothing", () => assert.deepEqual(announced("- New options `a` and `b`."), []));
  it("New `Owner.member` still checks the owner", () => assert.deepEqual(announced("- New `Doodl.ping`."), ["Doodl"]));
});

describe("CHANGELOG check against the exports", () => {
  const exported = new Map([
    ["renderThing", null],
    ["Thing", null],
  ]);
  it("passes when every announced name is exported", () =>
    assert.deepEqual(checkChangelogText(section("- New: `renderThing()` and `Thing`."), exported, "@n-uf/x"), []));
  it("fails on a name that is not exported, with the line", () => {
    const problems = checkChangelogText(section("- New: `renderThing()`.", "- **New:** `Missing`."), exported, "@n-uf/x");
    assert.equal(problems.length, 1);
    assert.match(problems[0], /CHANGELOG\.md:6 .*`Missing`/);
  });
  it("fails on New `Owner.member` with a missing Owner", () =>
    assert.equal(checkChangelogText(section("- New `Nope.member`."), exported, "@n-uf/x").length, 1));
});

// A throwaway workspace: packages a and b, @n-uf/a linked into node_modules.
const roots = [];
after(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});
function workspace(files) {
  // realpath: TypeScript reports declaration files by their real path (/private/var on macOS).
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "api-report-")));
  roots.push(root);
  const write = (rel, content) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  for (const name of ["a", "b"]) {
    write(
      `packages/${name}/package.json`,
      JSON.stringify({ name: `@n-uf/${name}`, version: "1.0.0", exports: { ".": { "@n-uf/source": "./index.ts" } } })
    );
    write(
      `packages/${name}/tsconfig.json`,
      JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "bundler", strict: true, noEmit: true, skipLibCheck: true, types: [] } })
    );
  }
  fs.mkdirSync(path.join(root, "node_modules/@n-uf"), { recursive: true });
  fs.symlinkSync(path.join(root, "packages/a"), path.join(root, "node_modules/@n-uf/a"));
  for (const [rel, content] of Object.entries(files)) write(rel, content);
  const packagesDir = path.join(root, "packages");
  const published = publishedPackages(packagesDir);
  const names = (dir) => {
    const pkg = published.find((p) => p.dir === dir);
    const out = new Map();
    for (const { names: list } of publicNames(pkg, published, packagesDir)) for (const n of list) out.set(n.name, n);
    return out;
  };
  return { packagesDir, published, names };
}

const A = "export interface Point { x: number }\nexport interface HistoryState { n: number }\n";

describe("origin of a re-export (finding 3)", () => {
  it("a plain re-export has the other package as origin and is no collision", () => {
    const ws = workspace({ "packages/a/index.ts": A, "packages/b/index.ts": 'export type { Point } from "@n-uf/a";\n' });
    const b = ws.names("b");
    assert.equal(b.get("Point").origin, "@n-uf/a");
    const a = ws.names("a");
    const r = findCollisions("@n-uf/b", new Map([...b].map(([k, v]) => [k, v.origin])), new Map([["@n-uf/a", new Map([...a].map(([k, v]) => [k, v.origin]))]]), []);
    assert.deepEqual(r.problems, []);
  });
  it("a renamed re-export (HistoryState as Point) is not the other package's Point", () => {
    const ws = workspace({ "packages/a/index.ts": A, "packages/b/index.ts": 'export type { HistoryState as Point } from "@n-uf/a";\n' });
    const b = ws.names("b");
    assert.equal(b.get("Point").origin, null);
    const a = ws.names("a");
    const r = findCollisions("@n-uf/b", new Map([...b].map(([k, v]) => [k, v.origin])), new Map([["@n-uf/a", new Map([...a].map(([k, v]) => [k, v.origin]))]]), []);
    assert.equal(r.problems.length, 1);
    assert.match(r.problems[0], /`Point` is exported by @n-uf\/b, @n-uf\/a/);
  });
});

describe("export forms (finding 4)", () => {
  it("export type * is rejected with a clear error", () => {
    const ws = workspace({ "packages/a/index.ts": A, "packages/b/index.ts": 'export type * from "@n-uf/a";\n' });
    assert.throws(() => ws.names("b"), /`export type \* from` is not supported/);
  });
  it("export * as ns is rejected with a clear error", () => {
    const ws = workspace({ "packages/a/index.ts": A, "packages/b/index.ts": 'export * as ns from "@n-uf/a";\n' });
    assert.throws(() => ws.names("b"), /`export \* as ns from` is not supported/);
  });
  it("import type Def; export { Def } is a type", () => {
    const ws = workspace({
      "packages/a/index.ts": A,
      "packages/b/def.ts": "export default class Def {}\n",
      "packages/b/index.ts": 'import type Def from "./def";\nexport { Def };\n',
    });
    assert.equal(ws.names("b").get("Def").kind, "type");
  });
  it("import Def; export { Def } is a value", () => {
    const ws = workspace({
      "packages/a/index.ts": A,
      "packages/b/def.ts": "export default class Def {}\n",
      "packages/b/index.ts": 'import Def from "./def";\nexport { Def };\n',
    });
    assert.equal(ws.names("b").get("Def").kind, "value");
  });
  it("import { type T }; export { T } is a type, export type { C } of a class is a type", () => {
    const ws = workspace({
      "packages/a/index.ts": A,
      "packages/b/t.ts": "export interface T {}\nexport class C {}\n",
      "packages/b/index.ts": 'import { type T } from "./t";\nexport { T };\nexport type { C } from "./t";\n',
    });
    const b = ws.names("b");
    assert.equal(b.get("T").kind, "type");
    assert.equal(b.get("C").kind, "type");
  });
});

describe("package of a declaration (finding 5)", () => {
  const dir = "/w/packages";
  it("the first segment under packages/", () => assert.equal(packageDirOf("/w/packages/doodl/src/x.ts", dir), "doodl"));
  it("not outside packages/", () => {
    assert.equal(packageDirOf("/w/apps/web/x.ts", dir), null);
    assert.equal(packageDirOf("/w/packages-old/doodl/x.ts", dir), null);
    assert.equal(packageDirOf("/w/node_modules/x.ts", dir), null);
  });
  it("not inside a package's node_modules", () => assert.equal(packageDirOf("/w/packages/doodl-react/node_modules/react/index.d.ts", dir), null));
});

describe("which packages are reported", () => {
  it("the public ones, and a private one that waits for its first release", () => {
    const packagesDir = fs.mkdtempSync(path.join(os.tmpdir(), "api-report-"));
    after(() => fs.rmSync(packagesDir, { recursive: true, force: true }));
    const add = (dir, manifest) => {
      fs.mkdirSync(path.join(packagesDir, dir));
      fs.writeFileSync(path.join(packagesDir, dir, "package.json"), JSON.stringify({ name: `@n-uf/${dir}`, ...manifest }));
    };
    add("demo", { private: true });
    add("open", {});
    add("waits", { private: true, publishConfig: { access: "public" } });
    assert.deepEqual(publishedPackages(packagesDir).map((p) => p.dir), ["open", "waits"]);
  });
});

describe("export subpaths (finding 7)", () => {
  const pkg = (exportsField) => ({ name: "@n-uf/x", root: "/w/packages/x", json: { exports: exportsField } });
  it("fails on a subpath without the source condition", () =>
    assert.throws(() => entriesOf(pkg({ ".": { "@n-uf/source": "./index.ts" }, "./extra": { types: "./dist/extra.d.ts", import: "./dist/extra.mjs" } })), /"\.\/extra" has no "@n-uf\/source" condition/));
  it("fails on a plain string target", () => assert.throws(() => entriesOf(pkg({ ".": "./dist/index.mjs" })), /"\." has no/));
  it("skips CSS exports", () => {
    const entries = entriesOf(pkg({ ".": { "@n-uf/source": "./index.ts" }, "./styles.css": { "@n-uf/source": "./src/styles.css", default: "./dist/styles.css" }, "./raw.css": "./dist/raw.css" }));
    assert.deepEqual(entries.map((e) => e.subpath), ["."]);
  });
  it("skips a file for a script tag, exported under its own name, and nothing that only looks like one", () => {
    const main = { ".": { "@n-uf/source": "./index.ts" } };
    assert.deepEqual(entriesOf(pkg({ ...main, "./x.js": "./dist/x.js" })).map((e) => e.subpath), ["."]);
    assert.throws(() => entriesOf(pkg({ ...main, "./x": "./dist/x.js" })), /"\.\/x" has no/);
    assert.throws(() => entriesOf(pkg({ ...main, "./x.js": { import: "./dist/x.js" } })), /"\.\/x\.js" has no/);
  });
  it("reads every subpath that has the condition", () =>
    assert.deepEqual(entriesOf(pkg({ ".": { "@n-uf/source": "./index.ts" }, "./hooks": { "@n-uf/source": "./src/hooks/index.ts" } })).map((e) => e.subpath), [".", "./hooks"]));
});

describe("stale allowlist entries (finding 8)", () => {
  const allow = [{ name: "Foo", packages: ["@n-uf/a", "@n-uf/b"], reason: "x" }];
  it("an entry both packages still export is fine", () =>
    assert.deepEqual(staleAllowlistEntries("@n-uf/a", new Map([["@n-uf/a", new Set(["Foo"])], ["@n-uf/b", new Set(["Foo"])]]), allow), []));
  it("fails for a package it lists when the other stopped exporting the name", () => {
    const problems = staleAllowlistEntries("@n-uf/a", new Map([["@n-uf/a", new Set(["Foo"])], ["@n-uf/b", new Set(["Bar"])]]), allow);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /`Foo` no longer collides/);
  });
  it("is silent for a package the entry does not list", () =>
    assert.deepEqual(staleAllowlistEntries("@n-uf/c", new Map([["@n-uf/a", new Set()], ["@n-uf/b", new Set()]]), allow), []));
});
