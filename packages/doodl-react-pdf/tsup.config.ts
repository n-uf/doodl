import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "tsup";

const root = dirname(fileURLToPath(import.meta.url));

/**
 * The text-layer stylesheet is a public subpath export (`@n-uf/doodl-react-pdf/styles.css`, and
 * `/styles/text-layer.css`): copies it to `outDir`, which the build calls with `dist/`.
 */
export function copyStylesheet(outDir: string): void {
  mkdirSync(outDir, { recursive: true });
  copyFileSync(join(root, "src/styles/text-layer.css"), join(outDir, "text-layer.css"));
}

export default defineConfig({
  entry: {
    index: "index.ts",
    components: "src/components/index.ts",
    hooks: "src/hooks/index.ts",
    types: "src/types.ts",
    unstyled: "src/unstyled/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: true,
  external: [
    "react",
    "react-dom",
    "react-pdf",
    "pdfjs-dist",
    "@n-uf/doodl",
    "@n-uf/doodl-react",
  ],
  outExtension: ({ format }) => ({
    js: format === "esm" ? ".mjs" : ".cjs",
  }),
  esbuildOptions(options) {
    options.banner = {
      js: '"use client";',
    };
  },
  esbuildPlugins: [
    {
      // `/components` imports the stylesheet by a relative path. esbuild
      // would fold that into a `dist/components.css` that nothing references, so
      // the published build would never load it. Keep it as a side-effect import
      // of the package's own public subpath instead (copied to dist below), which
      // the consumer's bundler resolves through the `exports` map.
      name: "keep-text-layer-css-import",
      setup(build) {
        build.onResolve({ filter: /styles\/text-layer\.css$/ }, () => ({
          path: "@n-uf/doodl-react-pdf/styles/text-layer.css",
          external: true,
        }));
      },
    },
  ],
  async onSuccess() {
    copyStylesheet(join(root, "dist"));
  },
});
