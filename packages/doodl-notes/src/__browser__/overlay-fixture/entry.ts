/**
 * The fixture's script entry: the overlay as a global (`window.doodlNotes`),
 * for `index.html` and for Playwright. The `embed.js` build (stage 3b) is the
 * real script-tag entry; this one is only for trying and testing.
 */
import { mount, unmount } from "../../index";

(window as unknown as { doodlNotes: { mount: typeof mount; unmount: typeof unmount } }).doodlNotes = { mount, unmount };
