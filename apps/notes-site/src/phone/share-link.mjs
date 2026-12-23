// @ts-check
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const packages = new URL("../../../../packages/", import.meta.url);

/**
 * What doodl-notes itself makes and reads share links with, from its source, so that no package has to be built first.
 * (They are no part of its API. esbuild is the one the demo is built with.)
 */
export async function packageShare() {
  const demo = createRequire(new URL("doodl-notes-demo/package.json", packages));
  const { build } = createRequire(demo.resolve("tsup"))("esbuild");
  const { outputFiles } = await build({
    stdin: { contents: 'export * from "./share"; export { parseNotes, serializeNotes } from "./format";', resolveDir: fileURLToPath(new URL("doodl-notes/src", packages)), loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    conditions: ["@n-uf/source", "module", "browser", "import"],
    logLevel: "error",
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
}

/** The demo's example notes, as its "Load example notes" has them. */
export const exampleNotes = () => readFile(new URL("doodl-notes-demo/site/example-notes.json", packages), "utf8");

/** The fragment of a share link with the example notes, as "Copy share link" makes it. */
export async function notesFragment() {
  const { LINK_KEY, MAX_LINK_CHARS, compactForLink, encodeLink, parseNotes, serializeNotes } = await packageShare();
  const fragment = `${LINK_KEY}${await encodeLink(serializeNotes(compactForLink(parseNotes(await exampleNotes())), 0))}`;
  // (the page's address comes before it)
  if (fragment.length + 200 > MAX_LINK_CHARS) throw new Error(`The share link of the example notes is too long: ${fragment.length} characters`);
  return fragment;
}

const ID = "virtual:notes-fragment";
/** Vite plugin (astro.config.mjs): `import fragment from "virtual:notes-fragment"`, made while the site is built. */
export const notesFragmentModule = () => ({
  name: "notes-fragment",
  /** @param {string} id */
  resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
  /** @param {string} id */
  load: async (id) => (id === `\0${ID}` ? `export default ${JSON.stringify(await notesFragment())};` : undefined),
});
