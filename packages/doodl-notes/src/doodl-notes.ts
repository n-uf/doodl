/**
 * The entry of `doodl-notes.js`, the script-tag build:
 *
 *   <script src="https://cdn.example/doodl-notes.js" data-key="Alt+Shift+D" data-theme="auto"></script>
 *
 * It mounts the overlay when the script runs and leaves the handle on
 * `window.doodlNotes`. Data attributes:
 * - `data-key`: the toggle key (default `Alt+Shift+D`); `none`, `off` or `false` leaves only the buttons;
 * - `data-keys`: `off` (or `false`, `none`) turns every keyboard shortcut off for everyone on the site: the toggle, the
 *   tool and colour keys and the window-level Escape. No `keydown` listener is then attached to the window or the
 *   document; adding starts with the Add note button. (`data-key="off"` turns off the toggle only.)
 * - `data-theme`: `light`, `dark` or `auto` (default).
 * - `data-position`: where the dock starts: a corner, `bottom-right` (default), `bottom-left`, `top-right` or
 *   `top-left`, or `left` or `right`, where it stands at that side edge. The person can drag it; where they drop it is
 *   remembered per site and wins.
 *
 * Put the tag before the page's router script (see "Known limits" in docs/behaviour.md).
 *
 * With `data-doodl-notes-manual` on the tag nothing is mounted: `mount` is left on the tag for `doodl-notes.loader.js`, which
 * puts such a tag on the page when the notes are wanted (see `handoff.ts`).
 */

import { HANDOFF, MANUAL } from "./handoff";
import { mount } from "./overlay";
import type { NotesOverlay } from "./overlay";
import { optionsOfTag } from "./tag-options";

declare global {
  interface Window {
    doodlNotes?: NotesOverlay;
  }
}

function start(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const script = document.currentScript;
  if (script?.hasAttribute(MANUAL)) return void Object.assign(script, { [HANDOFF]: mount });
  // The script was included twice: the first one's overlay stays, and `window.doodlNotes` is left alone.
  if (window.doodlNotes?.host?.isConnected) return;
  window.doodlNotes = mount(optionsOfTag(script instanceof HTMLElement ? script.dataset : {}));
}

start();
