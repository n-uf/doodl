// The Vite fixture app: `@n-uf/doodl-notes/react` is aliased to the build `scripts/react-apps.mjs` makes of src/react.ts.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, "../../..");

export default {
  root: here,
  cacheDir: join(pkg, "node_modules/.cache/doodl-notes-vite"),
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: { "@n-uf/doodl-notes/react": join(pkg, "node_modules/.cache/doodl-notes-react-entry/react.js") },
    dedupe: ["react", "react-dom"],
  },
};
