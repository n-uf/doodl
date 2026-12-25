/** The entry is code alone: it runs without a page, does nothing by being imported, and has no way to a PDF package. */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const load = vi.hoisted(() => vi.fn());
vi.mock("react-pdf", () => (load("react-pdf"), { pdfjs: { GlobalWorkerOptions: {} } }));
vi.mock("pdfjs-dist", () => (load("pdfjs-dist"), { GlobalWorkerOptions: {} }));
vi.mock("@n-uf/doodl-react-pdf", () => (load("doodl-react-pdf"), {}));

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const sources = ["headless", "internal"].flatMap((folder) =>
  readdirSync(SRC + folder)
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => ({ name: `${folder}/${name}`, code: readFileSync(`${SRC}${folder}/${name}`, "utf8") }))
);

afterEach(() => vi.unstubAllGlobals());

describe("the headless entry", () => {
  it("does nothing when it is imported, also without a page", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    vi.stubGlobal("Worker", spy);
    const names = Object.getOwnPropertyNames(globalThis);
    expect(typeof document).toBe("undefined");
    const entry = await import("../index");
    expect(Object.keys(entry).length).toBeGreaterThan(20);
    expect(spy).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
    expect(Object.getOwnPropertyNames(globalThis)).toEqual(names);
    expect(entry.createMarkIndex({ pages: new Map() })).toEqual({ entries: [], groups: [], byId: new Map() });
  });

  it("imports nothing but the drawing packages and React, and no stylesheet", () => {
    expect(sources.length).toBeGreaterThan(10);
    for (const { name, code } of sources) {
      expect(name, "no JSX").toMatch(/\.ts$/);
      expect(code, name).not.toMatch(/\bimport\s*\(|\brequire\s*\(/);
      for (const [, from] of code.matchAll(/(?:from|import)\s+"([^"]+)"/g)) expect(from, name).toMatch(/^(react|@n-uf\/doodl(\/[\w-]+)?|@n-uf\/doodl-react|\.{1,2}\/[\w/-]+)$/);
    }
  });

  it("takes only types from the shapes, so that the marker comes with who asks for it", () => {
    const runtime = (code: string): string[] => [...code.matchAll(/^\s*(?:import|export)\b(?!\s+type\b)[^;"]*"@n-uf\/doodl\/shapes"/gm)].map(([found]) => found.trim());
    // (the check sees each way to write one)
    for (const line of ['import { a } from "@n-uf/doodl/shapes"', 'import {\n  type A,\n  b\n} from "@n-uf/doodl/shapes"', 'export * from "@n-uf/doodl/shapes"', 'import "@n-uf/doodl/shapes"']) expect(runtime(line), line).toHaveLength(1);
    expect(runtime('import type { A } from "@n-uf/doodl/shapes"')).toEqual([]);
    for (const { name, code } of sources) {
      expect(runtime(code), name).toEqual([]);
      expect(code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), name).not.toMatch(/\borganicMarker\b/);
    }
  });

  it("has no name that a sibling package has too", async () => {
    const own = new Set([...readFileSync(`${SRC}headless/index.ts`, "utf8").matchAll(/^\s*(?:export (?:type )?\{)?([\w\s,]+?)(?:\} from.*)?,?;?$/gm)].flatMap(([, names]) => names!.split(",").map((one) => one.trim())).filter((one) => /^\w+$/.test(one)));
    expect(own.has("useStudioController") && own.has("MarkEntry") && own.has("ContainerTier")).toBe(true);
    for (const sibling of ["doodl", "doodl-react", "doodl-react-pdf", "doodl-notes", "doodl-notes-live"]) {
      const taken = [...readFileSync(`${SRC}../../${sibling}/api.txt`, "utf8").matchAll(/^(?:value|type) (\w+)/gm)].map(([, name]) => name!);
      expect(taken.length).toBeGreaterThan(0);
      expect(taken.filter((name) => own.has(name)), sibling).toEqual([]);
    }
  });
});
