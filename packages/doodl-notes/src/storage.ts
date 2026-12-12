/**
 * Autosave: the notes JSON of a page, in `localStorage`, one key per path.
 *
 * `localStorage` is already per origin, so the key carries the path:
 * `doodl-notes:notes:<path>`. The value is the stage 1 JSON, written by
 * `serializeNotes`. Autosave never writes `status` (that is an export-time
 * snapshot), and a restored note's `status` is dropped: the overlay resolves
 * the anchor again.
 *
 * Every access is in a try/catch: storage can be blocked (a private window, a
 * policy) or full, and the overlay must work without it.
 */

import { parseNotes, serializeNotes } from "./notes";
import type { Note, NotesDocument } from "./notes";
import type { Tombs } from "./sync";

export const STORAGE_PREFIX = "doodl-notes:notes:";

/**
 * Text that could not be read as notes is copied here before anything overwrites it. Not under
 * `STORAGE_PREFIX`, so no path's notes key can be this key.
 */
export const UNREADABLE_PREFIX = "doodl-notes:unreadable:";

/** Autosave waits this long after the last change. */
export const AUTOSAVE_DELAY_MS = 500;

export function storageKey(path: string): string {
  return `${STORAGE_PREFIX}${path}`;
}

/** The end of the address that may be an add-on's link, `#doodl-<name>=<payload>` (see `readAddonFragment`). */
export const ADDON_FRAGMENT = /#doodl-([a-z][a-z0-9-]*)=([^#]+)$/;

/**
 * The path notes are kept under: the pathname, plus the hash when it is a
 * route of a hash router (`#/pricing`, `#!/pricing`), without its query and
 * without an add-on's link. A plain in-page anchor (`#pricing`) is not a route
 * and is left out.
 */
export function pagePath(location: Pick<Location, "pathname" | "hash">): string {
  const hash = location.hash.replace(ADDON_FRAGMENT, "");
  if (/^#!?\//.test(hash)) {
    const cut = hash.indexOf("?");
    return location.pathname + (cut === -1 ? hash : hash.slice(0, cut));
  }
  return location.pathname;
}

export type LoadResult =
  | { kind: "none" }
  /** `deleted`: the notes deleted from the page and when (see `sync.ts`); none for a file that has no such list. */
  | { kind: "ok"; document: NotesDocument; deleted?: Tombs }
  /** Something is stored but is not a notes document this library can read. */
  | { kind: "unreadable" };

function getStorage(win: Window): Storage | undefined {
  try {
    return win.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** The notes as they are kept and merged: without the export-time `status`. */
export const withoutStatus = (notes: readonly Note[]): Note[] => notes.map(({ status: _status, ...rest }) => rest);

/** The saved text of a path as it is, to tell that it has not changed (null when there is none or storage is blocked). */
export function storedText(win: Window, path: string): string | null {
  try {
    return getStorage(win)?.getItem(storageKey(path)) ?? null;
  } catch {
    return null;
  }
}

/** The saved notes of a path, with every `status` dropped. */
export function loadNotes(win: Window, path: string): LoadResult {
  const storage = getStorage(win);
  if (!storage) return { kind: "none" };
  let raw: string | null;
  try {
    raw = storage.getItem(storageKey(path));
  } catch {
    return { kind: "none" };
  }
  if (raw === null) return { kind: "none" };
  try {
    const value = JSON.parse(raw);
    // (The list of deleted notes is storage's: it is not in the document, so no export or text for agents can carry it.)
    const { deleted: _list, ...parsed } = parseNotes(value) as NotesDocument & { deleted?: unknown };
    return { kind: "ok", document: { ...parsed, notes: withoutStatus(parsed.notes) }, deleted: (value.deleted ?? undefined) as Tombs | undefined };
  } catch {
    // Keep what was there: the next save would overwrite it.
    try {
      storage.setItem(`${UNREADABLE_PREFIX}${path}`, raw);
    } catch {
      // Nothing more to do.
    }
    return { kind: "unreadable" };
  }
}

/** Write the notes of a path, and the list of deleted ones (`deleted`: only here, never in a file that is exported). Returns false when storage is blocked or full. */
export function saveNotes(win: Window, path: string, document: NotesDocument, deleted?: Tombs): boolean {
  const storage = getStorage(win);
  if (!storage) return false;
  try {
    storage.setItem(storageKey(path), serializeNotes({ ...document, notes: withoutStatus(document.notes), deleted } as NotesDocument, 0));
    return true;
  } catch {
    return false;
  }
}
