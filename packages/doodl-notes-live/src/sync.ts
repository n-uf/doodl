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

/** The most entries a session holds (deleted ones too), and takes from one message. */
export const MAX_ENTRIES = 5000;
/** A counter over this is not one that was counted to: it would leave no room for anyone to win over it. */
const MAX_COUNT = 2 ** 40;

const later = (a: Clock, b: Clock): boolean => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);

/** The entries in a message from another browser. Anything that is not one is left out. */
export function readEntries(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_ENTRIES).flatMap((item: unknown) => {
    const { id, clock, note } = (item ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || id.length > 200 || !Array.isArray(clock)) return [];
    const [count, by] = clock as unknown[];
    if (!Number.isSafeInteger(count) || (count as number) < 1 || (count as number) > MAX_COUNT) return [];
    if (typeof by !== "string" || by.length > 100) return [];
    if (note !== null && (typeof note !== "object" || (note as Note).id !== id)) return [];
    return [{ id, clock: [count as number, by] as const, note: note as Note | null }];
  });
}

export interface Sync {
  /** The person changed these notes. Returns what to send. */
  local(change: NotesChange): Entry[];
  /** Entries came from another browser. Returns the ones that won: what to put in the notes. */
  remote(entries: readonly Entry[]): { put: Note[]; remove: string[] };
  all(): Entry[];
}

export function createSync(self: string, known: readonly Entry[] = []): Sync {
  const entries = new Map<string, Entry>(known.map((entry) => [entry.id, entry]));
  let count = known.reduce((most, { clock }) => Math.max(most, clock[0]), 0);
  return {
    local({ put, remove }) {
      const clock = (): Clock => [++count, self];
      const made: Entry[] = [
        ...put.map((note): Entry => ({ id: note.id, clock: clock(), note })),
        // (A note that was never shared is nobody's business when it goes.)
        ...remove.filter((id) => entries.has(id)).map((id): Entry => ({ id, clock: clock(), note: null })),
      ];
      for (const entry of made) entries.set(entry.id, entry);
      return made;
    },
    remote(incoming) {
      const put: Note[] = [];
      const remove: string[] = [];
      for (const entry of incoming) {
        const mine = entries.get(entry.id);
        if (mine ? !later(entry.clock, mine.clock) : entries.size >= MAX_ENTRIES) continue;
        count = Math.max(count, entry.clock[0]);
        entries.set(entry.id, entry);
        if (entry.note) put.push(entry.note);
        // (Only a note that was shared can be taken away: not one of the person's own that has the same id.)
        else if (mine?.note) remove.push(entry.id);
      }
      return { put, remove };
    },
    all: () => [...entries.values()],
  };
}
