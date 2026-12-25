/**
 * The size budgets and the namespace-import rule. The same checks as
 * `pnpm size` (`scripts/size-check.mjs`): builds are made from source, in a
 * cache folder, so no `pnpm build` has to run first.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { Options } from "tsup";
import { describe, expect, it } from "vitest";
import manifest from "../../package.json";
import config from "../../tsup.config";

const script = await import(pathToFileURL(join(__dirname, "..", "..", "scripts", "size-check.mjs")).href);

describe("size budgets (gzip, minified)", () => {
  // 25.2 kB guards against growth. It was 24.5 kB (24.06 kB measured with pako after the anchoring trim N5b; 24.11 kB
  // after the stage 5 review fixes: the placement modes, the wheel in draw mode and highlight notes). Stage 6 raised it
  // to 25,100 bytes (25,093 measured): the share link and its read-only view (the link code, the Copy link button, the
  // bar with "Import to edit", and the wording) add about 1 kB. The safety fixes after its review (the cap and the
  // page check of the shared view, Next's history state, "Import to edit" closing the bar only when it worked) added
  // 102 bytes more, to 25,195, and the budget to 25,200. The note UX basics (2026-12-05: one mark per note, colours,
  // an open note with in-place edit and Delete with Undo, the Notes list, shortcut hints) took it to about 28.5 kB, and
  // the owner then set the allowance to 100 kB for the package and for doodl-notes.js: the tight budgets are for the core,
  // which production apps carry; doodl-notes is a development tool. (The `./react` production wrapper keeps 0.3 kB:
  // that is what production apps carry.) With version 2 of the core doodl-notes.js went from 99.9 kB to under 90, with more
  // in it. Its budget is 92 kB (the doodl council's follow-up ruling of 2026-12-24), and the hard cap stays 100 kB.
  it("keeps the package code without the core within 100 kB", async () => {
    expect(script.BUDGETS.packageWithoutCore).toBe(100_000);
    const sizes = await script.measure();
    expect(sizes.lib.gzip, `package without the core: ${sizes.lib.gzip} bytes gzip`).toBeLessThanOrEqual(100_000);
    // The format entry is a part of the package, and far smaller.
    expect(sizes.format.gzip).toBeLessThan(sizes.lib.gzip);
  }, 120_000);

  it("keeps doodl-notes.js with the core within 92 kB", async () => {
    expect(script.BUDGETS.embedWithCore).toBe(92_000);
    const sizes = await script.measure();
    expect(sizes.embed.gzip, `doodl-notes.js: ${sizes.embed.gzip} bytes gzip`).toBeLessThanOrEqual(92_000);
    // (Measured as it ships: a site copies the file, so its first lines say whose it is.)
    expect(sizes.embed.code.split("\n").slice(0, 2)).toEqual([`/*! @n-uf/doodl-notes ${manifest.version} | PolyForm Perimeter 1.0.1 | https://doodl-notes.n-uf.com/`, "Required Notice: Copyright (c) 2026 n-uf */"]);
  }, 120_000);

  // (The doodl council's Wave 2 ruling, 2026-12-25: what a page with no notes loads.)
  it("keeps doodl-notes.loader.js within 7.5 kB, with no byte of the core in it", async () => {
    expect(script.BUDGETS.loaderEmbed).toBe(7_500);
    const { loader, embed } = await script.measure();
    expect(loader.gzip, `doodl-notes.loader.js: ${loader.gzip} bytes gzip`).toBeLessThanOrEqual(7_500);
    expect(loader.code.split("\n")[0]).toBe(`/*! @n-uf/doodl-notes ${manifest.version} | PolyForm Perimeter 1.0.1 | https://doodl-notes.n-uf.com/`);
    expect(script.coreFiles(loader.files)).toEqual([]);
    // Nor of the parts of this package that need the core, or read the notes. (The check sees the files at all.)
    const files = loader.files.map(({ file }: { file: string }) => file);
    expect(files).toEqual(expect.arrayContaining(["notes/lazy-core.ts", "notes/fragment.ts", "notes/storage-key.ts", "notes/editable-guard.ts", "notes/runtime-url.ts"]));
    expect(files.filter((file: string) => /overlay\.ts|icons\.ts|share|storage\.ts|sync|text-flow|dock|layer|anchor/.test(file))).toEqual([]);
    expect(script.coreFiles(embed.files).length).toBeGreaterThan(10);
  }, 120_000);

  // (A page that names no charset may be read as Windows-1252: a raw "⌥" would show as "âŒ¥" there.)
  it("has nothing but ASCII in the script files, so they read the same in a page of any charset", async () => {
    const { embed, loader } = await script.measure();
    for (const { code } of [embed, loader]) {
      expect(script.nonAscii(code)).toEqual([]);
      // (The characters are there, escaped.)
      expect(code).toContain("\\u2325");
    }
  }, 120_000);

  it("signs the script files, and nothing else", () => {
    const signed = (config as Options[]).filter((each) => each.esbuildPlugins?.some((plugin) => plugin.name === "sign-scripts"));
    expect(signed.map((each) => Object.keys(each.entry as object))).toEqual([["doodl-notes-anywhere"], ["doodl-notes"]]);
    // (The loader has a build of its own, after these: it has the hash of doodl-notes.js in it.)
    expect(manifest.scripts.build).toMatch(/&& tsup && tsup --config tsup\.loader\.config\.ts$/);
  });

  // (What is in a file by name is what the source calls it: a page, an add-on or a debugger can rely on it.)
  it("renames no property in any file", () => {
    const renaming = (config as Options[]).filter((each) => {
      const options: { mangleProps?: RegExp } = {};
      each.esbuildOptions?.(options, { format: "iife" });
      return options.mangleProps !== undefined;
    });
    expect(renaming).toEqual([]);
  });

  it("has no byte of the core's parts that the notes do not use in doodl-notes.js", async () => {
    const { embed } = (await script.measure()) as { embed: { files: { file: string; bytes: number }[] } };
    const files = embed.files.map(({ file }) => file);
    // The list tells the files of the core apart, or the check below would pass on anything.
    expect(files).toEqual(expect.arrayContaining(["view/mount-view.ts", "view/select-tool.ts", "shapes/rect.ts", "shapes/line.ts", "notes/overlay.ts"]));
    for (const file of [
      ...["polygon", "polygon/model", "polygon/paint", "text", "text/layout", "text/paint", "text-markup", "text-markup/outline", "organic-marker", "presets/standard", "presets/standard-shapes", "presets/standard-tools", "presets/standard-models", "presets/standard-painters", "tools/highlighter-tool"].map((name) => `shapes/${name}.ts`),
      ...["extract", "text-layer-index", "search", "bind", "caret"].map((name) => `text-layer/${name}.ts`),
      ...["history/create-history.ts", "keyboard/bind-keyboard.ts", "effects/effects-plugin.ts", "state/parse.ts", "export/to-svg.ts"],
    ]) {
      expect(script.UNUSED_CORE.test(file), file).toBe(true);
    }
    expect(files.filter((file) => script.UNUSED_CORE.test(file))).toEqual([]);
    // The names of what is there prove the point from the other side: what only those parts say is nowhere in the file.
    expect(files.filter((file) => /polygon|text-markup|text-layer|organic|history\/|keyboard|effects|search|bind/.test(file))).toEqual([]);
  }, 120_000);

  // A production build of an app that uses `<DoodlNotes />` keeps only the wrapper: the `import()` of the overlay is
  // dead code behind `process.env.NODE_ENV`, so no overlay code (and no chunk for it) is left.
  it("keeps the React wrapper in a production build to a few hundred bytes, with none of the overlay in it", async () => {
    expect(script.BUDGETS.reactWrapperInProduction).toBe(300);
    const sizes = await script.measure();
    expect(sizes.react.gzip, `./react in production: ${sizes.react.gzip} bytes gzip`).toBeLessThanOrEqual(300);
    expect(sizes.react.code).not.toMatch(/import\(|doodl-notes|attachShadow|localStorage/);
  }, 120_000);
});

describe("the core is imported by name only", () => {
  // The statements are built from parts, so this file does not match its own rule.
  const core = ["@n-uf", "doodl"].join("/");
  const star = "*";

  it("finds a namespace import, a re-export of everything, a dynamic import and a require", () => {
    expect(script.coreNamespaceImports(`import ${star} as core from "${core}";`)).toHaveLength(1);
    expect(script.coreNamespaceImports(`export ${star} from '${core}'`)).toHaveLength(1);
    expect(script.coreNamespaceImports(`const m = await import("${core}");`)).toHaveLength(1);
    expect(script.coreNamespaceImports(`const m = require('${core}');`)).toHaveLength(1);
    expect(script.coreNamespaceImports(`import ${star} as core\n  from "${core}";`)).toHaveLength(1);
    expect(script.coreNamespaceImports(`import ${star} as shapes from "${core}/shapes";`)).toHaveLength(1);
  });

  it("leaves named imports, type imports and other packages alone", () => {
    expect(script.coreNamespaceImports(`import { mountView } from "${core}";`)).toEqual([]);
    expect(script.coreNamespaceImports(`import type { BaseShape } from "${core}";`)).toEqual([]);
    expect(script.coreNamespaceImports(`import ${star} as ns from "${core}-react";`)).toEqual([]);
  });

  // (A build beside the check makes files and takes them away while the package is walked.)
  it("walks past tsup's own short-lived file, and past what went while it walked", async () => {
    const dir = await mkdtemp(join(tmpdir(), "doodl-notes-walk-"));
    try {
      await mkdir(join(dir, "src"));
      await writeFile(join(dir, "src", "kept.ts"), "export {};");
      await writeFile(join(dir, "tsup.config.bundled_abc123.mjs"), "export {};");
      // (Listed in its folder, and not there when it is read.)
      await symlink(join(dir, "gone"), join(dir, "gone.ts"));
      const names = async (from: string) => {
        const found: string[] = [];
        for await (const { file } of script.walk(from)) found.push(relative(dir, file));
        return found;
      };
      expect(await names(dir)).toEqual([join("src", "kept.ts")]);
      expect(await names(join(dir, "gone"))).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("has no namespace import of the core anywhere in the package", async () => {
    expect(await script.findNamespaceImports()).toEqual([]);
  });
});

describe("the core is reached by its package name only", () => {
  // The statements are built from parts, so this file does not match its own rule.
  const core = ["@n-uf", "doodl"].join("/");
  const up = (levels: number, ...rest: string[]) => [...Array<string>(levels).fill(".."), ...rest].join("/");
  const inPackage = join(__dirname, "..", "anchor.ts");

  it("finds a deep path into the core and a relative path out of the package", () => {
    expect(script.strayCoreImports(`import { x } from "${core}/dist/index.js";`)).toHaveLength(1);
    expect(script.strayCoreImports(`const m = await import("${core}/src/index");`)).toHaveLength(1);
    expect(script.strayCoreImports(`import { x } from "${up(3, "doodl", "src", "index")}";`, inPackage)).toHaveLength(1);
    expect(script.strayCoreImports(`export { x } from '${up(2, "doodl", "index")}'`, join(__dirname, "..", "..", "index.ts"))).toHaveLength(1);
  });

  it("leaves the package name, other packages and paths inside the package alone", () => {
    expect(script.strayCoreImports(`import { x } from "${core}";`, inPackage)).toEqual([]);
    // (A public subpath is a part of the name.)
    expect(script.strayCoreImports(`import { x } from "${core}/shapes";`, inPackage)).toEqual([]);
    expect(script.strayCoreImports(`import { x } from "${core}/shapes/rect";`, inPackage)).toHaveLength(1);
    expect(script.strayCoreImports(`import type { Shape } from "${core}";`, inPackage)).toEqual([]);
    expect(script.strayCoreImports(`import { x } from "${core}-react";`, inPackage)).toEqual([]);
    expect(script.strayCoreImports(`import { x } from "./notes";`, inPackage)).toEqual([]);
    // (The repository's build scripts are shared; a file beside them is not.)
    const config = join(__dirname, "..", "..", "tsup.config.ts");
    expect(script.strayCoreImports(`import { x } from "${up(2, "scripts", "sign-scripts.mjs")}";`, config)).toEqual([]);
    expect(script.strayCoreImports(`import { x } from "${up(2, "scripts-of-the-core")}";`, config)).toHaveLength(1);
    expect(script.strayCoreImports(`import { x } from "${up(2, "index")}";`, join(__dirname, "..", "__browser__", "overlay-fixture", "entry.ts"))).toEqual([]);
  });

  it("finds the imports of a built module, and flags a namespace import or an import it does not allow", () => {
    const code = `import{a as b}from"${core}";import*as n from"${core}";import"x/side-effect";const s="copied from \\"here\\"";export{b};`;
    expect(script.bundleImports(code).map((i: { specifier: string }) => i.specifier)).toEqual([core, core, "x/side-effect"]);
    expect(script.strayBundleImports(code, [core])).toEqual([`import * from "${core}"`, 'import from "x/side-effect"']);
    expect(script.strayBundleImports(`import{a}from"${core}";`, [core])).toEqual([]);
    expect(script.strayBundleImports(`import{a}from"${core}";`, [])).toEqual([`import from "${core}"`]);
    // tsup writes single quotes.
    expect(script.strayBundleImports(`import {a}from'${core}';var x;import('y/z')`, [core])).toEqual(['import from "y/z"']);
  });

  it("has none in the package source, and the built package code and /format entry import only what they may", async () => {
    expect(await script.findStrayCoreImports()).toEqual([]);
    const sizes = await script.measure();
    expect(script.CORE_ENTRIES).toEqual([core, `${core}/shapes`]);
    expect(script.strayBundleImports(sizes.lib.code, script.CORE_ENTRIES)).toEqual([]);
    expect(script.strayBundleImports(sizes.format.code, [])).toEqual([]);
    // The React entry (as a production build leaves it) imports react, and nothing else: no core, no deep path.
    expect(script.strayBundleImports(sizes.react.code, ["react"])).toEqual([]);
    expect(script.bundleImports(sizes.react.code).map((i: { specifier: string }) => i.specifier)).toEqual(["react"]);
    // The check sees the core's named imports at all (so it would see a stray one).
    expect(script.bundleImports(sizes.lib.code).length).toBeGreaterThan(0);
  }, 120_000);
});
