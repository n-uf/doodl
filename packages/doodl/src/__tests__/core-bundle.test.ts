/**
 * What a bundler leaves out of `createCoreDoodl`: the code of every part a host does not import,
 * and the reader of saved drawings. One value import in the engine is enough to bring any of it
 * back without a failing test elsewhere, so this bundles the entry as a host would (esbuild, from
 * source) and looks at what is in the output.
 */

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface Esbuild {
  build(options: Record<string, unknown>): Promise<{
    outputFiles: { text: string }[];
    metafile: { outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }> };
  }>;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// (esbuild is a dependency of tsup)
const esbuild = createRequire(createRequire(path.join(root, "package.json")).resolve("tsup/package.json"))(
  "esbuild"
) as Esbuild;

/** The names of the entry in one bundle, not minified, so that it reads like the source. */
async function bundle(...names: string[]): Promise<{ text: string; has: (marker: string) => boolean }> {
  const { outputFiles, metafile } = await esbuild.build({
    stdin: {
      contents: `export { registerBuiltinShapes, ${names.join(", ")} } from "./index.ts";`,
      resolveDir: root,
      sourcefile: "host.ts",
      loader: "ts",
    },
    absWorkingDir: root,
    bundle: true,
    metafile: true,
    write: false,
    outfile: "host.js",
    format: "esm",
    platform: "browser",
    target: "es2022",
    logLevel: "silent",
  });
  const { inputs } = Object.values(metafile.outputs)[0]!;
  const text = outputFiles[0]!.text;
  return {
    text,
    // a file of `src` some of whose code is in the output, or a name in the output
    has: (marker) =>
      marker.endsWith(".ts")
        ? (inputs[`src/${marker}`]?.bytesInOutput ?? 0) > 0
        : new RegExp(`\\b${marker}\\b`).test(text),
  };
}

/** Where the code of each part is: whole files, and functions of files the engine shares */
const CODE = {
  keyboardInput: ["document/key-binding.ts", "drivers/keyboard-driver.ts", "bindSurfaceKeys", "KeyboardDriver"],
  touchInput: ["createTouchInput", "setPointerCapture"],
  textHighlighter: [
    "text-highlighter.ts",
    "drivers/selection-driver.ts",
    "drivers/utils/nearest-text.ts",
    "shapes/text-highlight/merge.ts",
    "shapes/text-highlight/subtract.ts",
    "SelectionDriver",
  ],
  reader: ["readState", "readStateJSON"],
};
const found = (b: Awaited<ReturnType<typeof bundle>>, markers: string[]): string[] => markers.filter(b.has);

describe("a bundle that imports createCoreDoodl", () => {
  it("createDoodl's own has all of it (so the markers below are the right ones)", async () => {
    const whole = await bundle("createDoodl");
    for (const markers of Object.values(CODE)) expect(found(whole, markers)).toEqual(markers);
  });

  it("without parts has none of their code, and not the reader of saved drawings", async () => {
    const core = await bundle("createCoreDoodl");
    expect(found(core, Object.values(CODE).flat())).toEqual([]);
    // it still shows and saves everything: every shape module, and the saved format
    for (const type of ["ellipse", "freehand", "polygon", "rect", "region", "text-highlight", "text"]) {
      expect(core.has(`shapes/${type}/module.ts`), type).toBe(true);
    }
    expect(core.text).toContain("doodl.state");
  });

  it("with importJSONInto has the reader, and no part", async () => {
    const { reader, ...parts } = CODE;
    const opens = await bundle("createCoreDoodl", "importJSONInto");
    expect(found(opens, reader)).toEqual(reader);
    expect(found(opens, Object.values(parts).flat())).toEqual([]);
  });

  it.each(["keyboardInput", "touchInput", "textHighlighter"] as const)(
    "with %s has that part's code and no other's",
    async (part) => {
      const { [part]: own, ...others } = CODE;
      const one = await bundle("createCoreDoodl", part);
      expect(found(one, own)).toEqual(own);
      expect(found(one, Object.values(others).flat())).toEqual([]);
    }
  );
});
