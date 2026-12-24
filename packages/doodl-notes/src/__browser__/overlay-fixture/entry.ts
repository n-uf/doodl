/**
 * The fixture's programmatic entry: `mount` and `unmount` as a global
 * (`window.doodlNotesApi`), for pages and tests that mount by hand (the
 * hostile-CSS page, the mount/unmount checks). The script-tag entry is
 * `src/doodl-notes.ts` (`/doodl-notes.js`), which mounts by itself and sets
 * `window.doodlNotes`.
 */
import { mount, unmount } from "../../index";

(window as unknown as { doodlNotesApi: { mount: typeof mount; unmount: typeof unmount } }).doodlNotesApi = { mount, unmount };
