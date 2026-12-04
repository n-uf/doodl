/**
 * The entry of `embed.js`, the script-tag build:
 *
 *   <script src="https://cdn.example/embed.js" data-key="Alt+Shift+D" data-theme="auto"></script>
 *
 * It mounts the overlay when the script runs and leaves the handle on
 * `window.doodlNotes`. Data attributes:
 * - `data-key`: the toggle key (default `Alt+Shift+D`); `none`, `off` or `false` leaves only the buttons;
 * - `data-theme`: `light`, `dark` or `auto` (default).
 *
 * Put the tag before the page's router script (see the README).
 */

import { mount } from "./overlay";
import type { NotesOverlay } from "./overlay";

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
    ...(key ? { toggleKey: /^(none|off|false)$/i.test(key) ? (false as const) : key } : {}),
    ...(theme === "light" || theme === "dark" || theme === "auto" ? { theme } : {}),
  });
}

start();
