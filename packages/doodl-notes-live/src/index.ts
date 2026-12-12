/**
 * `@n-uf/doodl-notes-live`: several people work on the notes of one page at the same time.
 *
 *   import { live } from "@n-uf/doodl-notes-live";
 *   overlay.use(live());                          // or mount({ addons: [live()] })
 *
 * One person starts a session from the dock's menu and sends the link (`<page>#doodl-live=<room>.<key>`). Whoever opens
 * it is in: what one adds, types, moves or deletes shows on the others' pages. The notes go from browser to browser and
 * are on no server; public relays only introduce the browsers to each other, and cannot read the introduction.
 *
 * This entry is small and is all that loads with the page. The code that connects (`room.ts`) loads when a session
 * starts, or when the page is opened with a session's link.
 *
 * What is shared: the notes of the page at the moment a session is started, and every change after that. Someone who
 * joins shares only what they add or change from then on: notes they already had on the page stay theirs. A session is
 * for one path; on another path of a single-page app it waits. A reload goes back in (`sessionStorage`: this tab only).
 */

import type { AddonHost, NotesAddon, NotesChange } from "@n-uf/doodl-notes";
import type { Connect, PeerOptions, Room, RoomKey } from "./room";
import { createSync, readEntries } from "./sync";
import type { Clock, Entry, Sync } from "./sync";

export type { Connect, PeerOptions, Room, RoomEvents, RoomKey } from "./room";

export interface LiveOptions extends PeerOptions {
  /** Another way to connect the browsers (a relay server of your own). Default: peer to peer, see `room.ts`. */
  connect?: Connect;
}

/** Changes are sent this long after the first of them, together: typing is one message for a few letters. */
export const SEND_DELAY_MS = 80;
/** Someone who joined and meets nobody is told after this long. */
export const ALONE_MS = 20_000;

export const SESSION_KEY = "doodl-notes:live";

const KEY = /^([\w-]{22})\.([\w-]{43})$/;

/** The room and its key in a link's payload. */
export function readRoomKey(payload: string | undefined): RoomKey | undefined {
  const found = KEY.exec(payload ?? "");
  return found ? { id: found[1]!, key: found[2]! } : undefined;
}

function random(bytes: number): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A session as this tab keeps it, to go back into it after a reload. (The notes are the overlay's: only clocks are here.) */
interface Saved {
  room: string;
  path: string;
  clocks: [id: string, clock: Clock, gone: boolean][];
}

interface Session {
  key: RoomKey;
  path: string;
  sync: Sync;
  room?: Room;
  peers: Set<string>;
  /** Waiting to be sent, the last version of each. */
  outbox: Map<string, Entry>;
  timer?: number;
  alone?: number;
  told: Set<string>;
}

export function live(options: LiveOptions = {}): NotesAddon {
  return { name: "live", setup: (host) => setup(host, options) };
}

function setup(host: AddonHost, options: LiveOptions): () => void {
  const connect: Connect = options.connect ?? (async (key, events) => (await import("./room")).connectPeers(options, key, events));
  let session: Session | undefined;

  const here = (of: Session): boolean => host.path() === of.path;

  // ── This tab's memory of the session ──
  function save(of: Session): void {
    const clocks = of.sync.all().map(({ id, clock, note }): Saved["clocks"][number] => [id, clock, note === null]);
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ room: `${of.key.id}.${of.key.key}`, path: of.path, clocks } satisfies Saved));
    } catch {
      // Storage is blocked: a reload leaves the session.
    }
  }
  function forget(): void {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Nothing was kept.
    }
  }
  function saved(): { key: RoomKey; path: string; entries: Entry[] } | undefined {
    try {
      const { room, path, clocks } = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as Saved;
      const key = readRoomKey(room);
      if (!key || typeof path !== "string") return undefined;
      const notes = new Map(host.getNotes().map((note) => [note.id, note]));
      // (A note that should be here and is not was lost, not deleted: the others have it, so its clock is dropped.)
      const entries = readEntries(clocks.map(([id, clock, gone]) => ({ id, clock, note: gone ? null : notes.get(id) })));
      return { key, path, entries };
    } catch {
      return undefined;
    }
  }

  // ── The dock: the menu items, and the chip that says a session is on ──
  function show(): void {
    if (!session) {
      host.setChip(undefined);
      host.setMenu([{ label: "Start live session", title: "Work on these notes together, browser to browser. Nothing is uploaded.", run: () => void start() }]);
      return;
    }
    const people = session.peers.size + 1;
    host.setChip({
      text: people > 1 ? `Live ${people}` : "Live",
      label: people > 1 ? `Live session, ${people} people. Copy its link` : "Live session, nobody else yet. Copy its link",
      run: () => void copyLink(),
    });
    host.setMenu([
      { label: "Copy live link", icon: "link", run: () => void copyLink() },
      { label: "Leave live session", icon: "close", run: () => leave() },
    ]);
  }

  async function copyLink(first = false): Promise<void> {
    if (!session) return;
    const link = `${location.href.split("#doodl")[0]}#doodl-live=${session.key.id}.${session.key.key}`;
    const copied = await host.copy(link);
    const note = "Anyone who opens it can see and change these notes, and sees your IP address.";
    if (copied) host.notify(`${first ? "Live session started. Link copied." : "Copied the live link."} ${note}`);
    else host.notify("Could not copy the live link. Press Live in the notes bar to try again.", "error");
  }

  // ── The session ──
  function send(of: Session, entries: readonly Entry[], to?: string): void {
    if (entries.length) of.room?.send({ v: 1, entries }, to);
  }
  function queue(of: Session, change: NotesChange): void {
    for (const entry of of.sync.local(change)) of.outbox.set(entry.id, entry);
    save(of);
    of.timer ??= window.setTimeout(() => {
      delete of.timer;
      const entries = [...of.outbox.values()];
      of.outbox.clear();
      send(of, entries);
    }, SEND_DELAY_MS);
  }
  /** Bring the page in line with the session: after a time on another path. */
  function catchUp(of: Session): void {
    const entries = of.sync.all();
    host.applyNotes({ put: entries.flatMap(({ note }) => (note ? [note] : [])), remove: entries.flatMap(({ id, note }) => (note ? [] : [id])) });
  }

  async function open(key: RoomKey, path: string, entries: readonly Entry[], share: boolean): Promise<void> {
    const of: Session = { key, path, sync: createSync(random(6), entries), peers: new Set(), outbox: new Map(), told: new Set() };
    session = of;
    if (share) of.sync.local({ put: host.getNotes(), remove: [] });
    save(of);
    show();
    const tellOnce = (what: string, message: string): void => {
      if (session !== of || of.told.has(what)) return;
      of.told.add(what);
      host.notify(message, "error");
    };
    try {
      const room = await connect(key, {
        message(data) {
          if (session !== of) return;
          const read = readEntries((data as { entries?: unknown } | null)?.entries);
          if (read.length === 0) return;
          // (In one go with the notes: a mark being dragged here is let go first, and then this still loses or wins by its clock.)
          host.whenQuiet(() => {
            if (session !== of) return;
            const won = of.sync.remote(read);
            if (won.put.length === 0 && won.remove.length === 0) return;
            save(of);
            if (here(of)) host.applyNotes(won);
          });
        },
        joined(peer) {
          if (session !== of) return;
          of.peers.add(peer);
          window.clearTimeout(of.alone);
          // Everything, also to someone who comes back: what they have already loses to nothing and changes nothing.
          send(of, of.sync.all(), peer);
          show();
        },
        left(peer) {
          if (session !== of) return;
          of.peers.delete(peer);
          show();
        },
        failed(what) {
          if (what === "relay") tellOnce(what, "Could not reach the network that connects the browsers. Copy share link still works.");
          else tellOnce(what, "A network is blocking the direct connection to someone in this session. Copy share link still works.");
        },
      });
      if (session !== of) return room.leave();
      of.room = room;
      // (Someone may have joined while the room was being set up.)
      for (const peer of of.peers) send(of, of.sync.all(), peer);
      if (!share) {
        of.alone = window.setTimeout(() => {
          if (session === of && of.peers.size === 0) host.notify("Nobody else is in this live session right now. It connects by itself when someone opens the link.");
        }, ALONE_MS);
      }
    } catch (error) {
      console.error("doodl-notes-live: could not connect.", error);
      if (session !== of) return;
      close();
      host.notify("Could not start the live session: this page or network does not allow it. Copy share link still works.", "error");
    }
  }

  async function start(): Promise<void> {
    if (session) return;
    const opened = open({ id: random(16), key: random(32) }, host.path(), [], true);
    // (The link first, while the click still allows the clipboard.)
    await copyLink(true);
    await opened;
  }

  /** The session ends here; the notes stay. */
  function close(keep = false): void {
    const of = session;
    if (!of) return;
    session = undefined;
    if (of.timer !== undefined) {
      window.clearTimeout(of.timer);
      send(of, [...of.outbox.values()]);
    }
    window.clearTimeout(of.alone);
    of.room?.leave();
    if (!keep) forget();
    show();
  }
  function leave(): void {
    close();
    host.notify("You left the live session. The notes stay on this page.");
  }

  host.onNotes((change) => {
    if (session && here(session)) queue(session, change);
  });
  host.onPath(() => {
    if (session && here(session)) catchUp(session);
  });

  const invited = readRoomKey(host.fragment);
  const before = saved();
  show();
  if (invited && invited.id !== before?.key.id) {
    void open(invited, host.path(), [], false);
    host.notify("Joining the live session. The others see what you add from now on, and your IP address.");
  } else if (before) void open(before.key, before.path, before.entries, false);
  else if (host.fragment !== undefined) host.notify("This live link is not complete. Ask for it again.", "error");

  return () => close(true);
}
