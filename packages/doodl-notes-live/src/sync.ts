/**
 * What everyone in a session agrees on, without a server to ask: for each shared note, its last version and a clock.
 *
 * The clock is a counter and the name of who changed it (a Lamport clock). Every change counts one more than the highest
 * counter seen, so a change made after seeing another wins over it. Two changes made at the same moment have the same
 * counter, and the name decides: an arbitrary pick, but the same one in every browser. So the whole note is last-write-
 * wins, and the browsers end up the same whatever order the messages come in, or if one comes twice.
 *
 * A deleted note keeps its clock (`note: null`), so an older version that arrives late does not bring it back.
 *
 * What comes in is another browser's word. So one message can neither count so far ahead that nobody could win over it,
 * nor fill the session with deletions of notes that never were; and two versions with the same clock, which should not
 * happen but can (a tab that lost its last save), still end as one.
 *
 * Pure data: no DOM, no network.
 */

import type { Note, NotesChange } from "@n-uf/doodl-notes";

export type Clock = readonly [count: number, by: string];

export interface Entry {
  id: string;
  clock: Clock;
  /** The note as it came: the overlay checks it before it shows it. Null when it was deleted. */
  note: Note | null;
}

/** The most notes a session holds, and the most deleted ones. */
export const MAX_ENTRIES = 5000;
/** A note over this many characters of JSON is not taken in: the overlay would not show it (`MAX_ADDON_NOTE_CHARS` there). */
export const MAX_NOTE_CHARS = 100_000;
/**
 * The most characters all of it takes: a page full of notes (2 million) and its clocks. Everyone greets everyone with all
 * they have, in one message, and one over 8 MB is refused whole (see `room.ts`): then nobody could join any more.
 */
export const MAX_TOTAL_CHARS = 2_200_000;
/** A counter over this is not one that was counted to: it would leave no room for anyone to win over it. */
const MAX_COUNT = 2 ** 40;
/** How far over one's own counter another's may be. (A session of people gets to a few thousand.) */
export const MAX_AHEAD = 1_000_000;

/** A note as text, the same in every browser whatever the order of its fields. */
export const textOf = (note: Note | null): string =>
  JSON.stringify(note, (_key, value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );

/** Does `a` win over `b`? The later clock; with the same one, an arbitrary pick by what they say. */
function wins(a: Entry, b: Entry): boolean {
  if (a.clock[0] !== b.clock[0]) return a.clock[0] > b.clock[0];
  if (a.clock[1] !== b.clock[1]) return a.clock[1] > b.clock[1];
  return textOf(a.note) > textOf(b.note);
}

/** The entries in a message from another browser. Anything that is not one is left out. */
export function readEntries(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_ENTRIES * 2).flatMap((item: unknown) => {
    const { id, clock, note } = (item ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || id.length > 200 || !Array.isArray(clock)) return [];
    const [count, by] = clock as unknown[];
    if (!Number.isSafeInteger(count) || (count as number) < 1 || (count as number) > MAX_COUNT) return [];
    if (typeof by !== "string" || by.length > 100) return [];
    if (note !== null && (typeof note !== "object" || (note as Note).id !== id || JSON.stringify(note).length > MAX_NOTE_CHARS)) return [];
    return [{ id, clock: [count as number, by] as const, note: note as Note | null }];
  });
}

export interface Sync {
  /** The person changed these notes. Returns what to send. */
  local(change: NotesChange): Entry[];
  /** Entries came from another browser. Returns what that changes in the notes: each id once, as it is in the end. */
  remote(entries: readonly Entry[]): { put: Note[]; remove: string[] };
  /**
   * The page did not take `note` in, as `remote` gave it: it shows `shown` still, or nothing under that id. So that is what
   * this browser has and passes on. (The clock stays: who gets it has this one for the latest too.) Nothing, when the note
   * was changed again or deleted meanwhile.
   */
  refused(note: Note, shown: Note | undefined): void;
  /** Does the session know this note (or that it was deleted)? */
  has(id: string): boolean;
  all(): Entry[];
}

export function createSync(self: string, known: readonly Entry[] = []): Sync {
  const entries = new Map<string, Entry>(known.map((entry) => [entry.id, entry]));
  let count = known.reduce((most, { clock }) => Math.max(most, clock[0]), 0);
  /** How many of the entries are notes, and how many deleted ones. */
  const held = { notes: 0, gone: 0 };
  const kind = ({ note }: Entry): "notes" | "gone" => (note ? "notes" : "gone");
  /** How many characters each entry is, and all of them. */
  const sizes = new Map<string, number>();
  let total = 0;
  const drop = (id: string): void => {
    const old = entries.get(id);
    if (!old) return;
    held[kind(old)]--;
    total -= sizes.get(id) ?? 0;
    sizes.delete(id);
    entries.delete(id);
  };
  const set = (entry: Entry, size = JSON.stringify(entry).length): void => {
    drop(entry.id);
    held[kind(entry)]++;
    total += size;
    sizes.set(entry.id, size);
    entries.set(entry.id, entry);
  };
  for (const entry of [...entries.values()]) {
    entries.delete(entry.id);
    set(entry);
  }
  return {
    local({ put, remove }) {
      const clock = (): Clock => [++count, self];
      const made: Entry[] = [
        ...put.map((note): Entry => ({ id: note.id, clock: clock(), note })),
        // (A note that was never shared is nobody's business when it goes.)
        ...remove.filter((id) => entries.has(id)).map((id): Entry => ({ id, clock: clock(), note: null })),
      ];
      made.forEach(set);
      return made;
    },
    remote(incoming) {
      const most = count + MAX_AHEAD;
      /** What each changed id was before this message. */
      const before = new Map<string, Entry | undefined>();
      for (const entry of incoming) {
        const mine = entries.get(entry.id);
        if (entry.clock[0] > most || (mine ? !wins(entry, mine) : held[kind(entry)] >= MAX_ENTRIES)) continue;
        const size = JSON.stringify(entry).length;
        const more = size - (sizes.get(entry.id) ?? 0);
        if (more > 0 && total + more > MAX_TOTAL_CHARS) continue;
        if (!before.has(entry.id)) before.set(entry.id, mine);
        count = Math.max(count, entry.clock[0]);
        set(entry, size);
      }
      const put: Note[] = [];
      const remove: string[] = [];
      for (const [id, was] of before) {
        const { note } = entries.get(id)!;
        if (note) put.push(note);
        // (Only a note that was shared can be taken away: not one of the person's own that has the same id.)
        else if (was?.note) remove.push(id);
      }
      return { put, remove };
    },
    refused(note, shown) {
      const entry = entries.get(note.id);
      if (entry?.note !== note) return;
      if (shown) set({ ...entry, note: shown });
      else drop(note.id);
    },
    has: (id) => entries.has(id),
    all: () => [...entries.values()],
  };
}
