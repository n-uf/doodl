/**
 * What the overlay is to the outside: how it is mounted, what a page can do with it, and which one is on the page.
 */

import type { NotesAddon } from "./addons";
import type { NotesDocument } from "./notes";
import type { Corner } from "./settings";

export interface MountOptions {
  /**
   * The key that starts and leaves draw mode, such as `"Alt+Shift+D"` (the
   * default) or `"Ctrl+."`. `false` leaves only the launcher button, and then
   * the overlay listens for no key while idle.
   */
  toggleKey?: string | false;
  /**
   * `false` turns every keyboard shortcut off for everyone on the site: the toggle, the tool and colour keys and the
   * window-level Escape. The overlay then attaches no `keydown` listener to the window or the document (adding starts
   * with the Add note button, and the tooltips name no key). The keys inside the overlay's own fields and menus
   * (Esc and Ctrl/⌘+Enter in a comment, the arrows in a menu) stay: they are read on its own elements. Default true;
   * the person has a switch of their own in the menu, remembered per site.
   */
  keys?: boolean;
  /** Show the dock (default true). `false` leaves only the bar that appears while notes are added. */
  launcher?: boolean;
  /**
   * Where the dock is until the person moves it: a corner, where the bar lies (`"bottom-right"`, the default,
   * `"bottom-left"`, `"top-right"` or `"top-left"`), or `"left"` or `"right"`, where it stands at that side edge, in the
   * middle of the window's height (in a window with no room for that it lies in that side's bottom corner). Where the
   * person drops it is remembered per site and wins over this.
   */
  position?: Corner | "left" | "right";
  /** `"light"` or `"dark"` sets the overlay's colours; `"auto"` (the default) follows the page's colour scheme preference. The person's own "Dark mode" switch in the menu wins over it. */
  theme?: "light" | "dark" | "auto";
  /**
   * The page's document (default: the global `document`). It must belong to
   * the current window: the draw session's core instance listens on the
   * global `window`, so a document of another window (an iframe's) is
   * rejected with an error.
   */
  document?: Document;
  /**
   * Called after the notes changed: a note was added, deleted, moved, recoloured or imported, and at each pause in the
   * typing of a comment (a moment after the last key), with the document as it is then.
   */
  onChange?(doc: NotesDocument): void;
  /** Add-ons to start with (the same as `overlay.use` for each). */
  addons?: readonly NotesAddon[];
}

/** Throws when `document` is given and is not one of the current window. */
export function checkDocument(options: MountOptions): void {
  if ((options.document ?? document).defaultView !== window) {
    throw new Error("doodl-notes: mount({ document }) needs a document of the current window (the draw session listens on it), not an iframe's.");
  }
}

/**
 * `highlighting`: waiting for the person to select text on the page. `importing`: the import panel is open (a file
 * picker and a field for pasted notes JSON). `viewing`: the list of notes, or one open note, is shown.
 */
export type OverlayState = "idle" | "drawing" | "highlighting" | "commenting" | "importing" | "viewing";

/** What `importNotes` did: `ok` is false when the text was not a notes file (nothing changed), and `message` says why or what. */
export interface ImportResult {
  ok: boolean;
  added: number;
  message: string;
}

export interface NotesOverlay {
  /** The shadow host. Its shadow root is open, for tests. */
  readonly host: HTMLElement;
  readonly state: OverlayState;
  /** True while an adding session is on (drawing, highlighting, or commenting inside it). */
  readonly adding: boolean;
  /** Start adding notes with the tool and colour used last (the pen, red, the first time), or end the session (the notes added stay). */
  toggle(): void;
  /** Start an adding session with the last drawing tool (the pen the first time). */
  startDrawing(): void;
  /**
   * Start an adding session with the Highlight tool: the person selects text on the page as usual, and when the mouse
   * is released the selection becomes a highlight note (a quote, found again by its words). Escape or Done ends it.
   */
  startHighlighting(): void;
  /** End the session, the comment field or the open view (the notes stay, with what was typed). */
  stopDrawing(): void;
  /** The notes of the current path, as a notes document (no `status`: that is added when exporting). */
  getDocument(): NotesDocument;
  /** The agent brief for the current notes, with each note's status computed now. */
  getBrief(): string;
  /** "Copy for agent": copy the brief to the clipboard. Resolves to whether it was copied. */
  copyForAgent(): Promise<boolean>;
  /** Download the brief as a Markdown file. */
  downloadBrief(): void;
  /** Download the notes as a `*.doodl-notes.json` file. */
  downloadNotes(): void;
  /**
   * The share link: this page's address plus `#doodl=` and the notes, compressed (nothing is uploaded). Undefined when
   * there are no notes, or when the link would be over 8,000 characters (use the file instead).
   */
  getLink(): Promise<string | undefined>;
  /** "Copy link": copy the share link to the clipboard. Resolves to whether it was copied. */
  copyLink(): Promise<boolean>;
  /**
   * Merge notes JSON (the text of a `*.doodl-notes.json` file) into the notes of the current path, by note id: new
   * ids are added, the same note is left alone, and a different note with an id already here is not imported (yours
   * is kept). The result's `message` is also shown in the overlay. A text that is not a notes file changes nothing.
   */
  importNotes(text: string): ImportResult;
  /** Add an add-on (see `NotesAddon`). Returns what takes it off again. */
  use(addon: NotesAddon): () => void;
  /** Write the notes to storage now (autosave does this 500 ms after a change). */
  save(): void;
  unmount(): void;
}

/**
 * The mounted overlay is kept on the window, under a registered symbol, not in a module variable: a page that
 * loads `doodl-notes.js` twice, or `doodl-notes.js` and the library from a bundler, has several copies of this module, and
 * they must all see the one overlay (two would autosave over each other).
 */
const CURRENT = Symbol.for("doodl-notes.current");
type WindowWithCurrent = Window & { [CURRENT]?: NotesOverlay };

export function currentOverlay(): NotesOverlay | undefined {
  if (typeof window === "undefined") return undefined;
  const found = (window as WindowWithCurrent)[CURRENT];
  if (found && !found.host.isConnected) {
    // The host was removed by something other than `unmount()` (a page that cleared <html>): let go of what it holds.
    found.unmount();
    return undefined;
  }
  return found;
}

export function setCurrent(overlay: NotesOverlay): void {
  (window as WindowWithCurrent)[CURRENT] = overlay;
}

/** This overlay is not the page's any more. (Another one may be by now.) */
export function clearCurrent(overlay: NotesOverlay): void {
  if ((window as WindowWithCurrent)[CURRENT] === overlay) (window as WindowWithCurrent)[CURRENT] = undefined;
}
