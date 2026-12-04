// The Next fixture app (App Router): `@n-uf/doodl-notes/react` is aliased to the build `scripts/react-apps.mjs` makes
// of src/react.ts. The workspace root is the repository's, so Turbopack may read the aliased file under this package.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, "../../..");

export default {
  // `next build` for the tests goes to its own folder (DOODL_NEXT_DIST_DIR), so it never meets a `next dev` on this app.
  ...(process.env.DOODL_NEXT_DIST_DIR ? { distDir: process.env.DOODL_NEXT_DIST_DIR } : {}),
  turbopack: {
    root: join(pkg, "../.."),
    // (Turbopack wants the target relative to this folder: an absolute path is read as relative to the project.)
    resolveAlias: { "@n-uf/doodl-notes/react": "../../../node_modules/.cache/doodl-notes-react-entry/react.js" },
  },
};
