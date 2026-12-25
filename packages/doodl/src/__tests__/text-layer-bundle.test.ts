/**
 * What a bundle gets that takes only the extraction: three files of this package, and a small size. (In Node: esbuild does not run in jsdom.)
 */
import { createRequire } from "node:module";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const requireFromTsup = createRequire(createRequire(path.join(root, "package.json")).resolve("tsup"));

async function bundle(names: string): Promise<{ files: string[]; code: string; gzip: number }> {
  const { build } = requireFromTsup("esbuild") as {
    build(options: object): Promise<{
      outputFiles: { text: string; contents: Uint8Array }[];
      metafile: { outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }> };
    }>;
  };
  const { outputFiles, metafile } = await build({
    stdin: { contents: `export { ${names} } from "./src/entries/text-layer";`, resolveDir: root, sourcefile: "entry.ts", loader: "ts" },
    absWorkingDir: root,
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    write: false,
    metafile: true,
  });
  const [output] = Object.values(metafile.outputs);
  const files = Object.entries(output!.inputs).flatMap(([file, { bytesInOutput }]) => (bytesInOutput ? [file] : []));
  return { files, code: outputFiles[0]!.text, gzip: gzipSync(outputFiles[0]!.contents, { level: 9 }).length };
}

describe("a bundle that only extracts text", () => {
  it("has the index, the extraction and its boxes, and nothing of search, binding or markup", async () => {
    const { files, gzip } = await bundle("createTextLayerIndex, extractTextInBounds, extractTextInShape");
    expect(files.sort()).toEqual(["src/text-layer/extract.ts", "src/text-layer/rects.ts", "src/text-layer/text-layer-index.ts"]);
    // (2,560 B, and 125 B for `measureGaps` and the rule of a visible gap that the two share)
    expect(gzip).toBeLessThan(2_700);
  });

  it("the tools are only themselves, with the cursors they hold", async () => {
    const { files, code } = await bundle("textMarkupTool");
    expect(files.sort()).toEqual(["src/kernel/cursors.ts", "src/kernel/styles.ts", "src/text-layer/text-tools.ts"]);
    expect(code).toContain("M8.5 14l1.8-2.5");
    expect(code).not.toContain("M8.5 12.5v-2l6.1");
    expect((await bundle("textEraseTool")).code).toContain("M8.5 12.5v-2l6.1");
  });

  it("nothing is left of the entry when nothing of it is used", async () => {
    const { build } = requireFromTsup("esbuild") as { build(options: object): Promise<{ outputFiles: { text: string }[] }> };
    const { outputFiles } = await build({
      stdin: { contents: `import "./src/entries/text-layer";`, resolveDir: root, loader: "ts" },
      absWorkingDir: root,
      bundle: true,
      minify: true,
      format: "esm",
      write: false,
      // As if package.json did not say that there are no side effects: then only the code itself can show it.
      ignoreAnnotations: true,
    });
    expect(outputFiles[0]!.text.trim()).toBe("");
  });
});
