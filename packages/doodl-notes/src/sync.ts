/**
 * Several tabs on one page share one saved copy of its notes (see `storage.ts`). Nothing a tab did may be lost to
 * another tab's save, so a save never writes this tab's notes over what is stored: it merges the two, note by note.
 *
 * A tab keeps a base: the notes as it last took them in from storage (or wrote them). For each note id there are three
 * versions: B (the base), S (stored now) and M (this tab's):
 *
 * 1. M is S: nothing to do.
 * 2. M is B (not touched here): S wins (a change, a new note, or a deletion made in another tab).
 * 3. S is B (not touched there): M wins (my change, my new note, my deletion).
 * 4. Both changed it: field by field, where a field is the comment, the pin, the text's place, or the rest (the mark, its
 *    colour and its place, which belong together). A field changed here is M's, any other is S's; so a comment typed in
 *    one tab and a mark moved in another both stay. The same field changed in both goes to this tab, and the tab that
 *    saves last has the last word.
 * 5. Changed in one tab and deleted in the other: the note is kept as changed.
 *
 * The order is the stored one, with a note that is only here at its place in this tab's list (or last, when that is further).
 *
 * Deleted notes are kept in a list next to the notes in storage (`deleted`: id and time, as many as a page may have
 * notes), for two things. A note that is missing from storage, with no id in the list, was not deleted: two tabs that
 * save at the same moment can read an older copy and write it over the other's, so this tab keeps the note and writes it
 * back. And a note undone back into the page here is alive again from its time on (`revived`): an older copy of the list
 * in another tab does not delete it again. A file with no list at all (written by an older doodl-notes, which does not merge)
 * has no deletions on record: a note it lacks is kept and written back, so an old tab never wipes the notes of a new one (a
 * deletion made in the old tab comes back). The list is only in storage: it is never in an exported file, a link or the text for agents.
 *
 * Pure data: no DOM, no storage.
 */

import type { Note } from "./notes";

/** The ids of deleted notes and when they were deleted (ms). */
export type Tombs = Record<string, number>;

/** A value as a string that does not depend on the order of an object's keys: two versions are the same when these are. */
export const same = (value: unknown): string | undefined =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item,
  );

/** A note without its comment, pin and text's place: the rest is one field (the mark, its colour and its place belong together). */
const rest = (note?: Note) => {
  const { comment: _comment, pin: _pin, label: _label, ...others } = note ?? ({} as Note);
  return others;
};

/** A note whose every field is `a`'s when `use` says so for it (the four fields: see above), else `b`'s. */
const blend = (use: (get: (note?: Note) => unknown) => boolean, a: Note | undefined, b: Note | undefined): Note => {
  const pick = (get: (note?: Note) => unknown) => (use(get) ? get(a) : get(b));
  return { ...(pick(rest) as object), comment: pick((n) => n?.comment), pin: pick((n) => n?.pin), label: pick((n) => n?.label) } as Note;
};

/** One note in its three versions (`lost`: S has none, and that is not a deletion). */
function mergeOne(b: Note | undefined, s: Note | undefined, m: Note | undefined, lost: boolean): Note | undefined {
  if (same(m) === same(s) || lost) return m;
  if (same(m) === same(b)) return s;
  if (same(s) === same(b)) return m;
  if (!m || !s) return m || s;
  // Both changed it: each field is this tab's when it changed it here, else the other's.
  return blend((get) => same(get(m)) !== same(get(b)), m, s);
}

const by = (list: readonly Note[]) => new Map(list.map((note) => [note.id, note]));

/**
 * The base for a tab that shows `mine` while storage holds `target` and not all of it is shown yet (something is going on
 * here): what is as it is here, a note or a field, is known; the rest stays as it was in the base. So what another tab did
 * is still to be taken in later, and what this tab saved is not taken for another tab's work.
 */
function known(base: readonly Note[], target: readonly Note[], mine: readonly Note[]): Note[] {
  const [B, T, M] = [by(base), by(target), by(mine)];
  const follow = (id: string): Note | undefined => {
    const [b, t, m] = [B.get(id), T.get(id), M.get(id)];
    if (same(t) === same(m)) return t;
    return t && m && b ? blend((get) => same(get(t)) === same(get(m)), t, b) : b;
  };
  return [...new Set([...target, ...base].map((note) => note.id))].flatMap((id) => follow(id) ?? []);
}

/** The notes of three versions of a page, merged (see above). `lost`: a note missing from `stored` that this tab holds is not a deletion. */
export function mergeNotes(base: readonly Note[], stored: readonly Note[], mine: readonly Note[], lost: (id: string) => boolean = () => false): Note[] {
  const [B, S, M] = [by(base), by(stored), by(mine)];
  const one = (id: string) => mergeOne(B.get(id), S.get(id), M.get(id), !S.has(id) && M.has(id) && lost(id));
  const out = stored.flatMap((note) => one(note.id) ?? []);
  mine.forEach((note, at) => {
    const merged = S.has(note.id) ? undefined : one(note.id);
    if (!merged) return;
    out.splice(Math.min(at, out.length), 0, merged);
  });
  return out;
}

/** What a tab holds of a page's notes: what is shown, the base (see above), and when each note was last undone back into it (ms). */
export interface Tab {
  base: readonly Note[];
  notes: readonly Note[];
  revived: Tombs;
}

/** What storage is to hold: the notes, and the list of deleted ones. */
export interface Saved {
  notes: Note[];
  deleted: Tombs;
}

export interface Outcome {
  /** The tab did not manage to write (storage is full or blocked): nothing else changed. */
  failed?: boolean;
  /** Something is on that the notes must not change under: ask again when it is over. */
  later?: boolean;
  /** The tab's new base, and the notes to show instead of its own (when they differ; not yet when `later`). */
  base?: readonly Note[];
  show?: readonly Note[];
}

/**
 * One go at making a tab and storage one, after this tab changed something (`save`) or another tab saved (`read`: what is
 * stored; nothing when storage has nothing, was cleared, or cannot be read). What is stored is merged with this tab's notes
 * and written when it differs, always (also while something is going on here: `quiet` is false); a pull alone (`save`
 * false) writes only a note that storage lacks, as another tab's save may have overwritten it. What the merge brought in
 * is shown, and becomes the base, only when it is `quiet`. `write` does the writing; `limit` is how long the list of
 * deleted notes may be.
 */
export function sync(tab: Tab, read: { notes: readonly Note[]; deleted?: Tombs } | undefined, save: boolean, quiet: boolean, now: number, limit: number, write: (saved: Saved) => boolean): Outcome {
  const stored = read ?? { notes: [], deleted: {} };
  const list = stored.deleted;
  // (A note storage lacks is lost to a stale read unless the list has it as deleted, and it was not undone back here since.)
  const notes = mergeNotes(tab.base, stored.notes, tab.notes, (id) => list?.[id] === undefined || tab.revived[id]! >= list[id]!);
  // The list: what is alive is off it, what is gone from everywhere is on it (a time is kept), the newest last, cut at the front.
  const deleted: Tombs = { ...list };
  const alive = new Set(notes.map((note) => note.id));
  for (const id of alive) delete deleted[id];
  for (const note of [...tab.base, ...stored.notes, ...tab.notes]) if (!alive.has(note.id)) deleted[note.id] ??= now;
  const saved = { notes, deleted: Object.fromEntries(Object.entries(deleted).slice(-limit)) };
  // (A file with no list is not written for the list alone.)
  const differs = same(notes) !== same(stored.notes) || (list !== undefined && same(saved.deleted) !== same(list));
  const writing = differs && (save || notes.some((note) => !stored.notes.some((item) => item.id === note.id)));
  if (writing && !write(saved)) return { failed: true };
  const base = differs && !writing ? stored.notes : notes;
  if (same(notes) === same(tab.notes)) return { base };
  return quiet ? { base, show: notes } : { base: known(tab.base, base, tab.notes), later: true };
}
