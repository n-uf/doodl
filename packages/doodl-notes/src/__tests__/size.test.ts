/**
 * The size budgets and the namespace-import rule. The same checks as
 * `pnpm size` (`scripts/size-check.mjs`): builds are made from source, in a
 * cache folder, so no `pnpm build` has to run first.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const script = await import(pathToFileURL(join(__dirname, "..", "..", "scripts", "size-check.mjs")).href);

describe("size budgets (gzip, minified)", () => {
  // 24.5 kB guards against growth (24.11 kB measured with pako after the stage 5 review fixes: the placement modes,
  // the wheel in draw mode and highlight notes); the size-trim stages (N5b, N7b) bring it down toward 18 kB, and the
  // 15 kB design figure waits for them.
  it("keeps the package code without the core within 24.5 kB", async () => {
    expect(script.BUDGETS.packageWithoutCore).toBe(24_500);
    const sizes = await script.measure();
    expect(sizes.lib.gzip, `package without the core: ${sizes.lib.gzip} bytes gzip`).toBeLessThanOrEqual(24_500);
    // The format entry is a part of the package, and far smaller.
    expect(sizes.format.gzip).toBeLessThan(sizes.lib.gzip);
  }, 120_000);

  it("keeps embed.js with the core within 55 kB", async () => {
    expect(script.BUDGETS.embedWithCore).toBe(55_000);
    const sizes = await script.measure();
    expect(sizes.embed.gzip, `embed.js: ${sizes.embed.gzip} bytes gzip`).toBeLessThanOrEqual(55_000);
    expect(sizes.embed.code).toContain("doodl-notes");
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
  });

  it("leaves named imports, type imports and other packages alone", () => {
    expect(script.coreNamespaceImports(`import { renderShapes } from "${core}";`)).toEqual([]);
    expect(script.coreNamespaceImports(`import type { DrawShape } from "${core}";`)).toEqual([]);
    expect(script.coreNamespaceImports(`import ${star} as ns from "${core}-react";`)).toEqual([]);
  });

  it("has no namespace import of the core anywhere in the package", async () => {
    expect(await script.findNamespaceImports()).toEqual([]);
  });
});
