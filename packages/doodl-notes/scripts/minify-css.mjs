// The overlay's style sheet, from `src/overlay.css` (the one to edit) to the string in `src/overlay-css.ts` (the one that is
// bundled): without its comments and the white space nobody reads, and nothing else changed (no rule, name, value or order).
//
//   node scripts/minify-css.mjs     (the package's `build` runs it first)
//
// The result is checked in, so whatever bundles this package from its source (its tests, the demo, the add-ons' tests) needs
// no loader for `.css`; `src/__tests__/overlay-css.test.ts` fails when it is not what the sheet makes.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { transformWithEsbuild } from "vite";

const at = (path) => fileURLToPath(new URL(`../src/${path}`, import.meta.url));
export const SHEET = at("overlay.css");
export const MODULE = at("overlay-css.ts");

/** A style sheet without its comments and white space. */
export async function minifyCss(css) {
  const { code } = await transformWithEsbuild(css, "overlay.css", { loader: "css", minifyWhitespace: true, sourcemap: false });
  // (esbuild leaves the space before a custom property's value, where it is not a part of it. In `--x: ;` it is all of the
  // value, and stays: older browsers drop a declaration with none.)
  return code.trim().replace(/([{;]--[\w-]+): (?![;}])/g, "$1:");
}

/** The text of `overlay-css.ts` for a style sheet. */
export async function cssModule(css) {
  const code = await minifyCss(css);
  // (It is written into a raw template, which could not hold these.)
  if (/[`\\]|\$\{/.test(code)) throw new Error("overlay.css: a backtick, a backslash or ${ cannot be in the sheet.");
  return `// Made from overlay.css by scripts/minify-css.mjs: edit that file, then run \`node scripts/minify-css.mjs\`.

/**
 * The overlay's own CSS, for its shadow root (what is in it, and why: \`overlay.css\`).
 *
 * A raw template and not a plain string on purpose: a minifier writes a plain string that is used once into the place it is
 * used, the middle of \`mount()\`, and the code before and after it then packs worse (doodl-notes.js was 630 bytes larger
 * with gzip). A tagged template stays here, on its own.
 */
export const OVERLAY_CSS = String.raw\`${code}\`;
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const made = await cssModule(await readFile(SHEET, "utf8"));
  // (Only when it changed: a build beside this one may be reading it.)
  if (made !== (await readFile(MODULE, "utf8").catch(() => ""))) await writeFile(MODULE, made);
}
