// The Vite fixture app: `@n-uf/doodl-notes/react` is the package as tsup ships it (`react.mjs`, which loads `index.mjs`),
// built by `buildShippedDist` in `scripts/react-apps.mjs`. The core, which that build imports by its package name, is
// read from its TypeScript source (the "@n-uf/source" condition), so no core build is needed first.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, "../../..");

export default {
  root: here,
  cacheDir: join(pkg, "node_modules/.cache/doodl-notes-vite"),
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: { "@n-uf/doodl-notes/react": join(pkg, "node_modules/.cache/doodl-notes-dist/react.mjs") },
    conditions: ["@n-uf/source", "module", "browser", "development|production"],
    dedupe: ["react", "react-dom"],
  },
};
