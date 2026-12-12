/**
 * What a browser keeps of a session, so that a person can come back to it: which session, who they are in it, and the
 * clocks of the notes. The notes themselves are the overlay's, and are not stored twice.
 *
 * It is kept twice. For this tab (`sessionStorage`): a reload goes back in by itself. And for this site
 * (`localStorage`): someone who closed the tab and opens the link again is the same person, and still has what they
 * shared, also when everybody else is gone.
 */

import type { Note } from "@n-uf/doodl-notes";
import { cleanName, isGuest } from "./people";
import type { Person } from "./people";
import type { RoomKey } from "./room";
import { readEntries, textOf } from "./sync";
import type { Clock, Entry } from "./sync";

export const SESSION_KEY = "doodl-notes:live";
export const NAME_KEY = "doodl-notes:live-name";

const KEY = /^([\w-]{22})\.([\w-]{43})(?:\.([\w-]{1,240}))?$/;

const toText = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const random = (bytes: number): string => toText(crypto.getRandomValues(new Uint8Array(bytes)));

/**
 * A new room, and the secret of who made it. The room's name is a hash of the secret, so whoever shows the secret has
 * made the room: it proves, once, that the host asks the others to move to another one (how someone is removed).
 */
export async function makeRoom(): Promise<{ key: RoomKey; secret: string }> {
  const secret = random(32);
  return { key: { id: await roomOf(secret), key: random(32) }, secret };
}
async function roomOf(secret: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return toText(new Uint8Array(hash).slice(0, 16));
}
export const madeRoom = async (secret: unknown, { id }: RoomKey): Promise<boolean> => typeof secret === "string" && secret.length < 100 && (await roomOf(secret)) === id;

/** A link's payload: the room, its key, and who sends it (so the invitation can say so before anything connects). */
export function writeInvite({ id, key }: RoomKey, from: string): string {
  return [id, key, ...(from ? [toText(new TextEncoder().encode(from))] : [])].join(".");
}

export function readInvite(payload: string | undefined): { key: RoomKey; from: string } | undefined {
  const found = KEY.exec(payload ?? "");
  if (!found) return undefined;
  let from = "";
  try {
    const packed = atob((found[3] ?? "").replace(/-/g, "+").replace(/_/g, "/"));
    from = new TextDecoder().decode(Uint8Array.from(packed, (letter) => letter.charCodeAt(0)));
  } catch {
    // The name is lost; the link still works.
  }
  return { key: { id: found[1]!, key: found[2]! }, from };
}

/** The same for two notes that say the same, whatever the order of their fields. */
const prints = new WeakMap<Note, string>();
function print(note: Note): string {
  let found = prints.get(note);
  if (found === undefined) {
    const text = textOf(note);
    let hash = 0x811c9dc5;
    for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
    prints.set(note, (found = (hash >>> 0).toString(36)));
  }
  return found;
}

interface Saved {
  room: string;
  path: string;
  /** The address of the page, for the link. */
  page: string;
  me: Pick<Person, "id" | "name" | "color" | "host" | "since">;
  /** The host's, for this room. */
  secret?: string;
  clocks: [id: string, clock: Clock, print: string | null][];
}

export interface Remembered {
  key: RoomKey;
  path: string;
  page: string;
  me: Saved["me"];
  secret?: string;
  entries: Entry[];
  /** Notes that were shared and that the person changed since, outside the session. They are not among the entries. */
  changed: Note[];
}

const stores = (): Storage[] => {
  try {
    return [sessionStorage, localStorage];
  } catch {
    // Storage is blocked: a reload leaves the session.
    return [];
  }
};

export function remember({ key, path, page, me, secret, entries }: { key: RoomKey; path: string; page: string; me: Saved["me"]; secret?: string | undefined; entries: readonly Entry[] }, notes: readonly Note[]): void {
  const shown = new Map(notes.map((note) => [note.id, note]));
  const clocks = entries.flatMap(({ id, clock, note }): Saved["clocks"] => {
    if (!note) return [[id, clock, null]];
    const here = shown.get(id);
    return here ? [[id, clock, print(here)]] : [];
  });
  const { id, name, color, host, since } = me;
  const text = JSON.stringify({ room: writeInvite(key, ""), path, page, me: { id, name, color, host, since }, ...(secret ? { secret } : {}), clocks } satisfies Saved);
  for (const store of stores()) {
    try {
      store.setItem(SESSION_KEY, text);
    } catch {
      // Full: a reload leaves the session.
    }
  }
}

/** `tab`: the session this tab was in. `site`: the last one on this site. */
export function recall(where: "tab" | "site", notes: readonly Note[]): Remembered | undefined {
  try {
    const { room, path, page, me, secret, clocks } = JSON.parse(stores()[where === "tab" ? 0 : 1]?.getItem(SESSION_KEY) ?? "null") as Saved;
    const key = readInvite(room)?.key;
    if (!key || typeof path !== "string" || typeof page !== "string" || typeof me.id !== "string" || typeof me.since !== "number") return undefined;
    const shown = new Map(notes.map((note) => [note.id, note]));
    const changed = clocks.flatMap(([id, , was]) => {
      const note = shown.get(id);
      return note && was !== null && was !== print(note) ? [note] : [];
    });
    // (A clock goes with the version it was saved with. And a note that should be here and is not was lost, not deleted:
    // the others have it, so its clock is dropped.)
    const entries = readEntries(clocks.map(([id, clock, was]) => ({ id, clock, note: was === null ? null : shown.get(id) }))).filter(({ note }) => !note || !changed.includes(note));
    return { key, path, page, me: { id: me.id, name: cleanName(me.name), color: Number(me.color) || 0, host: me.host === true, since: me.since }, ...(typeof secret === "string" ? { secret } : {}), entries, changed };
  } catch {
    return undefined;
  }
}

/** The tab is out of the session: a reload does not go back in. (The site still knows it, for the link.) */
export function forgetTab(): void {
  try {
    stores()[0]?.removeItem(SESSION_KEY);
  } catch {
    // Nothing was kept.
  }
}

export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveName(name: string): void {
  // (Not a suggested one: it is for one session, and the next may be one they host, or not.)
  if (name === "Host" || isGuest(name)) return;
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Asked again next time.
  }
}
