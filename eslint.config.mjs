// @ts-check
// One flat config for the whole workspace, after n-uf/motion's (same pnpm and workspace layout, same pinned versions).
// Each package's `lint` script runs `eslint .` in its own folder; ESLint finds this file by walking up.
import { defineConfig, globalIgnores } from "eslint/config";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default defineConfig([
  globalIgnores(["**/dist/**", "**/node_modules/**", "**/.next/**", "**/.turbo/**", "**/coverage/**", "**/next-env.d.ts"]),
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  js.configs.recommended,

  // Every source file kind is linted, so a new .tsx, .mts or .jsx is not skipped.
  { files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"] },
  // Syntax-only rules (no type information): fast, and no tsconfig has to cover every file.
  { files: ["**/*.{ts,tsx,mts,cts}"], extends: [tseslint.configs.recommended] },

  { rules: { eqeqeq: ["error", "always", { null: "ignore" }] } },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
    },
  },

  // Browser code: the libraries, the app and the browser tests. Config files and scripts run in Node.
  { files: ["packages/*/src/**", "apps/web/**"], languageOptions: { globals: { ...globals.browser } } },
  {
    files: ["**/*.{mjs,cjs}", "**/scripts/**", "**/*.config.*", "**/test-setup.ts"],
    languageOptions: { globals: { ...globals.node } },
  },
  { files: ["**/*.cjs"], languageOptions: { sourceType: "commonjs", globals: { ...globals.node } } },
]);
