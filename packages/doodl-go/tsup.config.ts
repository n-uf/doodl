import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Options } from "tsup";

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The stylesheets are public subpaths of their own: no script imports one. */
export const STYLESHEETS = ["tokens.css", "styles.css", "pdf.css"] as const;

export const options = {
  // One entry per subpath of `exports`.
  entry: {
    index: "index.ts",
    headless: "src/headless/index.ts",
    blocks: "src/blocks/index.ts",
    pdf: "src/pdf/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: true,
  // Code two entries share goes into a chunk of its own, so there is one `StudioProvider` whichever they come from.
  splitting: true,
  external: ["react", "react-dom", "react-pdf", "pdfjs-dist", /^@n-uf\//],
  outExtension: ({ format }) => ({
    js: format === "esm" ? ".mjs" : ".cjs",
  }),
  esbuildOptions(esbuild) {
    esbuild.banner = {
      js: '"use client";',
    };
  },
  async onSuccess() {
    for (const name of STYLESHEETS) copyFileSync(at(`src/styles/${name}`), join(at("dist"), name));
  },
} satisfies Options;

export default defineConfig(options);
