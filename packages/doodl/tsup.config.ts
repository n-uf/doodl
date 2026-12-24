import { defineConfig } from "tsup";

export default defineConfig({
  // One entry per subpath of `exports`.
  entry: {
    index: "src/entries/index.ts",
    shapes: "src/entries/shapes.ts",
    "text-layer": "src/entries/text-layer.ts",
    history: "src/entries/history.ts",
    keyboard: "src/entries/keyboard.ts",
    effects: "src/entries/effects.ts",
    export: "src/entries/export.ts",
    state: "src/entries/state.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: true,
  // Code two entries share goes into a chunk of its own, so an app that uses both has it once.
  splitting: true,
  treeshake: true,
  outExtension: ({ format }) => ({
    js: format === "esm" ? ".mjs" : ".cjs",
  }),
});
