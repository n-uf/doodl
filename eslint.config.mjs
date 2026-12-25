// @ts-check
// One flat config for the whole workspace, after n-uf/motion's (same pnpm and workspace layout, same pinned versions).
// Each package's `lint` script runs `eslint .` in its own folder; ESLint finds this file by walking up.
import { defineConfig, globalIgnores } from "eslint/config";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";

export default defineConfig([
  globalIgnores(["**/dist/**", "**/node_modules/**", "**/.next/**", "**/.turbo/**", "**/coverage/**", "**/next-env.d.ts", "**/.astro/**",
    // doodl-notes-site: the two pages' scripts as their design sketches have them (kept close, so a later copy is cheap),
    // and what its build writes into public/.
    "apps/notes-site/src/design/*/*.js", "apps/notes-site/public/**"]),
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  js.configs.recommended,

  // Every source file kind is linted, so a new .tsx, .mts or .jsx is not skipped.
  { files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"] },
  // Syntax-only rules (no type information): fast, and no tsconfig has to cover every file.
  { files: ["**/*.{ts,tsx,mts,cts}"], extends: [tseslint.configs.recommended] },

  { rules: { eqeqeq: ["error", "always", { null: "ignore" }] } },
  // `const { a: _a, ...rest } = x` drops a key on purpose. Unused arguments stay flagged: the sources mark them
  // with their own `eslint-disable` lines.
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    rules: { "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }] },
  },

  // The hooks rules, with the React Compiler rules of eslint-plugin-react-hooks 7: the sources already carry
  // `eslint-disable` lines for them (react-hooks/refs, set-state-in-effect, exhaustive-deps).
  {
    files: ["packages/{doodl-go,doodl-react,doodl-react-pdf}/**/*.{ts,tsx}", "apps/web/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
  },
  // Down to warnings: these React Compiler rules flag ref reads and writes in render, setState in an effect and a
  // test probe's outer variable (about 30 places in the hooks and components); each fix changes behaviour, so
  // they stay visible without failing the lint. `reportUnusedDisableDirectives` keeps the sources' own disables honest.
  {
    files: ["packages/{doodl-go,doodl-react,doodl-react-pdf}/**/*.{ts,tsx}", "apps/web/**/*.{ts,tsx}"],
    rules: { "react-hooks/refs": "warn", "react-hooks/set-state-in-effect": "warn", "react-hooks/globals": "warn" },
  },
  // Also down to warnings, for the code develop gained after this config was written (text editor, touch, image
  // annotation, studio): `immutability` flags a hook's own setters and test probes written after render, and
  // `use-memo` a memo built from a named function (about 13 places). Same reason: each fix changes behaviour.
  {
    files: ["packages/{doodl-go,doodl-react,doodl-react-pdf}/**/*.{ts,tsx}", "apps/web/**/*.{ts,tsx}"],
    rules: { "react-hooks/immutability": "warn", "react-hooks/use-memo": "warn" },
  },

  // doodl-notes and its add-on: an argument that is not used says so with a leading underscore (a callback's, or a test
  // double's). Their tests reach into pages through Playwright, where a window's own names have no type.
  {
    files: ["packages/doodl-notes*/**/*.ts"],
    rules: { "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true, argsIgnorePattern: "^_" }] },
  },
  { files: ["packages/doodl-notes*/src/__{tests,e2e,browser}__/**/*.ts"], rules: { "@typescript-eslint/no-explicit-any": "off" } },
  { files: ["packages/doodl-notes*/**/*.jsx"], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } },

  // Browser code: the libraries, the app and the browser tests. Config files and scripts run in Node.
  { files: ["packages/*/src/**", "apps/web/**"], languageOptions: { globals: { ...globals.browser } } },
  {
    files: ["**/*.{mjs,cjs}", "**/scripts/**", "**/*.config.*", "**/test-setup.ts"],
    languageOptions: { globals: { ...globals.node } },
  },
  // These scripts' page.evaluate callbacks run in the browser.
  { files: ["packages/doodl/scripts/capture-text-fixtures.mjs", "packages/doodl-notes*/scripts/*.mjs", "apps/notes-site/e2e/*.mjs", "apps/notes-site/scripts/render-assets.mjs"], languageOptions: { globals: { ...globals.browser } } },
  { files: ["**/*.cjs"], languageOptions: { sourceType: "commonjs", globals: { ...globals.node } } },
]);
