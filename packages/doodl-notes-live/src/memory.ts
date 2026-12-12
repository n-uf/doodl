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

const toBytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (letter) => letter.charCodeAt(0));

/** What only the host can say. `by` is their public key, and the room's name is a hash of it: so it is checked against the link alone. */
export interface Signed {
  by: string;
  sign: string;
}
const CURVE = { name: "ECDSA", namedCurve: "P-256" };
const SIGN = { name: "ECDSA", hash: "SHA-256" };
const spell = (room: RoomKey, words: readonly string[]): Uint8Array<ArrayBuffer> => new TextEncoder().encode(JSON.stringify(["doodl-notes-live", room.id, ...words]));
async function roomOf(by: string): Promise<string> {
  return toText(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(by))).slice(0, 16));
}

/** A new room, and the secret of who made it: with it they sign what only the host may say there. */
export async function makeRoom(): Promise<{ key: RoomKey; secret: string }> {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(CURVE, true, ["sign", "verify"]);
  const by = toText(new Uint8Array(await crypto.subtle.exportKey("raw", publicKey)));
  const own = toText(new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey)));
  return { key: { id: await roomOf(by), key: random(32) }, secret: `${by}.${own}` };
}

/** Say `words` in this room as its host. (The room is part of it, and it has no host's words left after a removal: nothing can be said again elsewhere.) */
export async function signAs(secret: string, room: RoomKey, words: readonly string[]): Promise<Signed> {
  const [by = "", own = ""] = secret.split(".");
  const key = await crypto.subtle.importKey("pkcs8", toBytes(own), CURVE, false, ["sign"]);
  return { by, sign: toText(new Uint8Array(await crypto.subtle.sign(SIGN, key, spell(room, words)))) };
}
/** Did the host of this room say it? */
export async function saidByHost(signed: unknown, room: RoomKey, words: readonly string[]): Promise<boolean> {
  const { by, sign } = (signed ?? {}) as Record<string, unknown>;
  if (typeof by !== "string" || typeof sign !== "string" || by.length > 200 || sign.length > 200) return false;
  try {
    if ((await roomOf(by)) !== room.id) return false;
    const key = await crypto.subtle.importKey("raw", toBytes(by), CURVE, false, ["verify"]);
    return await crypto.subtle.verify(SIGN, key, toBytes(sign), spell(room, words));
  } catch {
    return false;
  }
}

/** A link's payload: the room, its key, and who sends it (so the invitation can say so before anything connects). */
export function writeInvite({ id, key }: RoomKey, from: string): string {
  return [id, key, ...(from ? [toText(new TextEncoder().encode(from))] : [])].join(".");
}

export function readInvite(payload: string | undefined): { key: RoomKey; from: string } | undefined {
  const found = KEY.exec(payload ?? "");
  if (!found) return undefined;
  let from = "";
  try {
    from = new TextDecoder().decode(toBytes(found[3] ?? ""));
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
  /** When. */
  at: number;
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
  const text = JSON.stringify({ at: Date.now(), room: writeInvite(key, ""), path, page, me: { id, name, color, host, since }, ...(secret ? { secret } : {}), clocks } satisfies Saved);
  for (const store of stores()) {
    try {
      store.setItem(SESSION_KEY, text);
    } catch {
      // Full: a reload leaves the session.
    }
  }
}

/** A session nothing happened in for this long is forgotten, with its keys. */
const KEEP_MS = 7 * 24 * 3_600_000;
function forgetOld(): void {
  for (const store of stores()) {
    const text = store.getItem(SESSION_KEY);
    if (text === null) continue;
    let at: unknown;
    try {
      ({ at } = JSON.parse(text) as Partial<Saved>);
    } catch {
      // Not ours to read: it goes too.
    }
    if (typeof at !== "number" || Date.now() - at > KEEP_MS) store.removeItem(SESSION_KEY);
  }
}

/** `tab`: the session this tab was in. `site`: the last one on this site. */
export function recall(where: "tab" | "site", notes: readonly Note[]): Remembered | undefined {
  try {
    forgetOld();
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
