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
 */

import { mount } from "./overlay";
import type { MountOptions, NotesOverlay } from "./overlay";

declare global {
  interface Window {
    doodlNotes?: NotesOverlay;
  }
}

function start(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  // The script was included twice: the first one's overlay stays, and `window.doodlNotes` is left alone.
  if (window.doodlNotes?.host?.isConnected) return;
  const script = document.currentScript;
  const data = script instanceof HTMLElement ? script.dataset : {};
  const key = data.key?.trim();
  const theme = data.theme?.trim().toLowerCase();
  window.doodlNotes = mount({
    // (`mount` takes a value it does not know, and none, as the default.)
    position: data.position?.trim().toLowerCase() as NonNullable<MountOptions["position"]>,
    ...(key ? { toggleKey: /^(none|off|false)$/i.test(key) ? (false as const) : key } : {}),
    ...(/^(none|off|false)$/i.test(data.keys?.trim() ?? "") ? { keys: false } : {}),
    ...(theme === "light" || theme === "dark" || theme === "auto" ? { theme } : {}),
  });
}

start();
