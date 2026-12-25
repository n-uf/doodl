/**
 * Where a page's notes are in `localStorage`, and whether there are any: what can be told without reading the notes
 * format. The idle loader (`lazy-core.ts`) and the overlay (`storage.ts`) both go by this.
 */

import { ADDON_FRAGMENT } from "./fragment";

export const STORAGE_PREFIX = "doodl-notes:notes:";

/**
 * Text that could not be read as notes is copied here before anything overwrites it. Not under
 * `STORAGE_PREFIX`, so no path's notes key can be this key.
 */
export const UNREADABLE_PREFIX = "doodl-notes:unreadable:";

export function storageKey(path: string): string {
  return `${STORAGE_PREFIX}${path}`;
}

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

/**
 * Has this path something stored that the overlay would show or tell of? Its notes, or a text that is no notes document (the
 * overlay says so, and keeps a copy). Not a document whose notes were all deleted, and not when storage is blocked.
 */
export function hasStoredNotes(path: string = pagePath(window.location)): boolean {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(storageKey(path));
  } catch {
    return false;
  }
  if (raw === null) return false;
  try {
    const { notes } = JSON.parse(raw) as { notes?: unknown };
    return !Array.isArray(notes) || notes.length > 0;
  } catch {
    return true;
  }
}
