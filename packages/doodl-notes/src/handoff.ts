/**
 * What the idle loader and the overlay's own code hand each other. They may be two files (`doodl-notes.loader.js` and
 * `doodl-notes.js`), so it goes under a registered symbol:
 * - on the script tag the loader adds, `doodl-notes.js` leaves its `mount`;
 * - in the options for `mount`, the loader leaves what it took off the page's address before the overlay was there.
 */

import type { MountOptions } from "./overlay-state";

export const HANDOFF = Symbol.for("doodl-notes.handoff");

/** On the script tag of `doodl-notes.js`: do not mount, leave `mount` on the tag. */
export const MANUAL = "data-doodl-notes-manual";

export interface Handoff {
  /** The payload of the page's `#doodl=` link, which is off the address already. */
  fragment?: string;
  /** An add-on's link, read when the page started (a router may have changed the address since). */
  addonFragment?: { name: string; payload: string };
  /** For a style element, where the browser has no constructed style sheets. */
  nonce?: string;
}

export type WithHandoff = MountOptions & { [HANDOFF]?: Handoff };
