/**
 * The entry of `doodl-notes-live.js`, for a script tag next to the one of `doodl-notes.js`:
 *
 *   <script src="/doodl-notes.js"></script>
 *   <script type="module" src="/doodl-notes-live.js"></script>
 *
 * `data-relays` is a comma-separated list of relays to use instead of the public ones. (A module script has no
 * `document.currentScript`, so the tag is found by that attribute.)
 */

import type { NotesOverlay } from "@n-uf/doodl-notes";
import { live } from "./index";

const overlay = (window as Window & { doodlNotes?: NotesOverlay }).doodlNotes;
const relays = document
  .querySelector<HTMLScriptElement>("script[data-relays]")
  ?.dataset.relays?.split(",")
  .map((url) => url.trim())
  .filter(Boolean);
if (overlay) overlay.use(live(relays?.length ? { relays } : {}));
else console.warn("doodl-notes-live: doodl-notes.js has to be on the page, before doodl-notes-live.js.");
