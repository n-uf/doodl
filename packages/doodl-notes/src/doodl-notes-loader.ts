/**
 * The entry of `doodl-notes.loader.js`, a small script that loads `doodl-notes.js` when the notes are wanted:
 *
 *   <script src="/doodl-notes.loader.js" data-key="Alt+Shift+D" data-theme="auto"></script>
 *
 * It takes the attributes of `doodl-notes.js` (see `doodl-notes.ts`), and these:
 * - `data-runtime`: the address of `doodl-notes.js`, when it is not next to this file (relative to this file);
 * - `data-allow-cross-origin`: that address may be on another origin than this file;
 * - `data-integrity`: the integrity hash of the script (default: that of the `doodl-notes.js` built with this file, for the one
 *   next to it), and `data-crossorigin`: its `crossorigin` attribute;
 * - `nonce` on the tag is passed on.
 */

import { startLoader } from "./loader";

/** The integrity hash of `dist/doodl-notes.js`, put in by the build (`tsup.loader.config.ts`). */
declare const __DOODL_NOTES_INTEGRITY__: string;

if (typeof window !== "undefined" && typeof document !== "undefined") {
  startLoader(document.currentScript as HTMLScriptElement | null, typeof __DOODL_NOTES_INTEGRITY__ === "string" ? __DOODL_NOTES_INTEGRITY__ : "");
}
