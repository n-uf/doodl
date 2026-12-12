/**
 * One person's side of a live session: the notes that go out and come in, who is there, and what the person sees of it.
 *
 * Nothing connects before the person says so: someone who opens a session's link is asked first. Nobody is in charge:
 * every browser has all the notes and is connected to every other, so anyone can leave, the host too, and the rest go on.
 */

import type { AddonHost, AddonPanel, NotesChange, PagePoint } from "@n-uf/doodl-notes";
import { forgetTab, random, readInvite, recall, remember, saveName, savedName, writeInvite } from "./memory";
import type { Remembered } from "./memory";
import { joinCard, sessionPanel, startCard } from "./panels";
import type { PersonRow, SessionPanel, SessionView } from "./panels";
import { PEOPLE_COLORS, cleanName, inOrderOfJoining, initials, namesOf, pickColor, readPerson } from "./people";
import type { Person } from "./people";
import { createPointers, watchPointer } from "./pointers";
import type { Pointers } from "./pointers";
import type { Connect, Room, RoomKey } from "./room";
import { LIVE_CSS } from "./styles";
import { createSync, readEntries } from "./sync";
import type { Entry, Sync } from "./sync";

/** Changes are sent this long after the first of them, together: typing is one message for a few letters. */
export const SEND_DELAY_MS = 80;
/** Someone who joined and meets nobody is told after this long. */
export const ALONE_MS = 12_000;
/** Someone whose connection is gone may be reloading the page: they are shown as away for this long before they have left. */
export const GRACE_MS = 8000;
/** The most people shown as discs on the button. */
const MAX_DISCS = 4;

/** What goes between the browsers. Each message has one of these. */
interface Message {
  v: 1;
  entries?: readonly Entry[];
  me?: Person;
  at?: PagePoint | null;
  pressed?: boolean;
  /** They pressed Leave (and are not reloading). */
  bye?: true;
}

interface Other extends Person {
  /** Set when the connection is gone: the timer that takes them off the list. */
  gone?: number;
}

interface Session {
  key: RoomKey;
  path: string;
  me: Person;
  sync: Sync;
  room?: Room;
  /** Connected browsers, also one that has not said who it is yet. */
  peers: Set<string>;
  people: Map<string, Other>;
  /** Waiting to be sent, the last version of each. */
  outbox: Map<string, Entry>;
  timer?: number;
  alone?: number;
  /** Looked for others for a while, and nobody is there. */
  nobody: boolean;
  /** Was anybody else ever here? */
  met: boolean;
  told: Set<string>;
  pointers: Pointers;
  unwatch: () => void;
}

export function setupLive(host: AddonHost, connect: Connect): () => void {
  let session: Session | undefined;
  /** An invitation that was not answered yet, or with "Not now": the button opens it again. */
  let invite = readInvite(host.fragment);
  let panel: AddonPanel | undefined;
  let list: SessionPanel | undefined;

  const here = (of: Session): boolean => host.path() === of.path;
  const save = (of: Session): void => {
    // (On another path the notes of this one are not at hand, so what is remembered stays as it was when they were.)
    if (here(of)) remember({ key: of.key, path: of.path, me: of.me, entries: of.sync.all() }, host.getNotes());
  };

  // ── What the person sees ──
  function open(title: string, body: HTMLElement, onClose?: () => void): void {
    const opened = host.openPanel({
      title,
      body,
      onClose() {
        if (panel === opened) panel = undefined;
        onClose?.();
      },
    });
    panel = opened;
  }

  function viewOf(of: Session): SessionView {
    const others = inOrderOfJoining([...of.people.values()]);
    const names = namesOf([of.me, ...others]);
    const peers = new Map([...of.people].map(([peer, person]) => [person, peer]));
    const rows = others.map((person): PersonRow => {
      const peer = peers.get(person)!;
      const off = person.gone !== undefined;
      return {
        key: peer,
        name: names.get(person)!,
        color: person.color,
        notes: [...(person.host ? ["Host"] : []), ...(off ? ["Reconnecting"] : person.away ? ["Away"] : [])],
        off: off || person.away,
        ...(!off && here(of) && of.pointers.find(peer) ? { go: () => goTo(of, peer) } : {}),
      };
    });
    const unnamed = [...of.peers].some((peer) => !of.people.has(peer));
    return { me: of.me, others: rows, status: rows.length ? "" : unnamed || !of.room ? "Connecting…" : statusAlone(of) };
  }
  function statusAlone(of: Session): string {
    if (of.met) return "Everyone else has left. The link still works for as long as you are here.";
    if (of.me.host) return "Waiting for someone to open the link.";
    return of.nobody ? "Nobody else is here right now. They appear as soon as they open the link." : "Looking for the others…";
  }

  function show(): void {
    if (!session) {
      host.setButton({
        icon: "people",
        text: invite ? "Join live" : "Live",
        label: invite ? "You are invited to a live session" : "Work on this page together, live",
        on: invite !== undefined,
        run: () => void (panel ? panel.close() : invite ? askToJoin() : askToStart()),
      });
      return;
    }
    const of = session;
    const view = viewOf(of);
    const everyone = [of.me, ...view.others];
    const more = everyone.length - MAX_DISCS;
    host.setButton({
      discs: everyone.slice(0, MAX_DISCS).map(({ name, color }) => ({ text: initials(name), color: PEOPLE_COLORS[color]! })),
      text: more > 0 ? `+${more}` : "Live",
      label: everyone.length > 1 ? `Live session, ${everyone.length} people. Show who is here` : "Live session, nobody else yet. Show its link",
      on: true,
      run: () => (panel ? panel.close() : openSession(of)),
    });
    list?.update(view);
  }

  function goTo(of: Session, peer: string): void {
    const at = of.pointers.find(peer);
    if (at) window.scrollBy({ top: at.y - window.innerHeight / 2, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  function openSession(of: Session): void {
    const made = sessionPanel(viewOf(of), { rename: (name) => rename(of, name), copy: () => void copyLink(of), leave });
    list = made;
    open("Live session", made.body, () => {
      if (list === made) list = undefined;
    });
  }

  async function copyLink(of: Session): Promise<void> {
    const link = `${location.href.split("#doodl")[0]}#doodl-live=${writeInvite(of.key, of.me.name === "Host" || of.me.name === "Guest" ? "" : of.me.name)}`;
    if (await host.copy(link)) list?.copied();
    else host.notify("Could not copy the link. Press Copy link to try again.", "error");
  }

  // ── Starting, and being invited ──
  function askToStart(): void {
    open(
      "Work together live",
      startCard(savedName() || "Host", (name) => {
        saveName(name);
        const of = join({ id: random(16), key: random(32) }, name, { share: true });
        openSession(of);
        // (While the press still allows the clipboard.)
        void copyLink(of);
      }, () => panel?.close()),
    );
  }

  function askToJoin(): void {
    if (!invite) return;
    const { key, from } = invite;
    open(
      "Join live session",
      joinCard(cleanName(from) || undefined, savedName() || "Guest", (name) => {
        saveName(name);
        // Someone who was in it before is the same person, and has what they shared then.
        const was = recall("site", host.getNotes());
        invite = undefined;
        openSession(was?.key.id === key.id ? join(key, name, { was, share: was.me.host }) : join(key, name, {}));
      }, () => panel?.close()),
    );
  }

  // ── The session ──
  const send = (of: Session, message: Omit<Message, "v">, to?: string): void => of.room?.send({ v: 1, ...message } satisfies Message, to);

  function queue(of: Session, change: NotesChange): void {
    for (const entry of of.sync.local(change)) of.outbox.set(entry.id, entry);
    save(of);
    of.timer ??= window.setTimeout(() => flush(of), SEND_DELAY_MS);
  }
  function flush(of: Session): void {
    window.clearTimeout(of.timer);
    delete of.timer;
    const entries = [...of.outbox.values()];
    of.outbox.clear();
    if (entries.length) send(of, { entries });
  }
  /** Bring the page in line with the session: after a time on another path. */
  function catchUp(of: Session): void {
    const entries = of.sync.all();
    host.applyNotes({ put: entries.flatMap(({ note }) => (note ? [note] : [])), remove: entries.flatMap(({ id, note }) => (note ? [] : [id])) });
  }

  function rename(of: Session, name: string): void {
    if (name === of.me.name) return;
    of.me = { ...of.me, name };
    saveName(name);
    send(of, { me: of.me });
    show();
  }

  function greet(of: Session, peer: string): void {
    send(of, { me: of.me }, peer);
    // Everything, also to someone who comes back: what they have already changes nothing.
    const entries = of.sync.all();
    if (entries.length) send(of, { entries }, peer);
  }

  function meet(of: Session, peer: string, person: Person): void {
    const known = of.people.get(peer);
    let back = known !== undefined;
    for (const [old, other] of of.people) {
      // The same person over a new connection: they reloaded the page.
      if (old === peer || other.id !== person.id || other.gone === undefined) continue;
      drop(of, old);
      back = true;
    }
    if (known?.gone !== undefined) window.clearTimeout(known.gone);
    of.people.set(peer, person);
    of.met = true;
    window.clearTimeout(of.alone);
    const color = pickColor(of.me, [...of.people.values()]);
    if (color !== of.me.color) {
      of.me = { ...of.me, color };
      send(of, { me: of.me });
      save(of);
    }
    const names = namesOf([of.me, ...of.people.values()]);
    for (const [each, other] of of.people) of.pointers.rename(each, names.get(other)!, PEOPLE_COLORS[other.color]!);
    // (The open list shows it.)
    if (!back && !list) host.notify(`${names.get(person)} joined.`);
    show();
  }
  function drop(of: Session, peer: string): Other | undefined {
    const person = of.people.get(peer);
    window.clearTimeout(person?.gone);
    of.people.delete(peer);
    of.pointers.hide(peer);
    return person;
  }
  function partWith(of: Session, peer: string): void {
    const name = namesOf([of.me, ...of.people.values()]).get(of.people.get(peer)!);
    const person = drop(of, peer);
    if (!person) return;
    host.notify(person.host && !of.me.host ? `${name}, who started the session, left. It goes on, and the link still works.` : `${name} left.`);
    show();
  }

  function receive(of: Session, data: unknown, peer: string): void {
    const { entries, me, at, pressed, bye } = (data ?? {}) as Record<keyof Message, unknown>;
    if (me !== undefined) {
      const person = readPerson(me);
      if (person) meet(of, peer, person);
    }
    if (bye === true) {
      of.peers.delete(peer);
      return partWith(of, peer);
    }
    if (at !== undefined) point(of, peer, at, pressed === true);
    const read = readEntries(entries);
    if (read.length === 0) return;
    // (In one go with the notes: a mark being dragged here is let go first, and then this still loses or wins by its clock.)
    host.whenQuiet(() => {
      if (session !== of) return;
      const won = of.sync.remote(read);
      if (won.put.length === 0 && won.remove.length === 0) return;
      if (here(of)) host.applyNotes(won);
      save(of);
    });
  }
  function point(of: Session, peer: string, at: unknown, pressed: boolean): void {
    const person = of.people.get(peer);
    if (!person) return;
    const was = of.pointers.find(peer) !== undefined;
    if (at && typeof at === "object" && here(of)) {
      of.pointers.show(peer, namesOf([of.me, ...of.people.values()]).get(person)!, PEOPLE_COLORS[person.color]!, at as PagePoint, pressed);
    } else of.pointers.hide(peer);
    // (The list says who can be gone to.)
    if (was !== (of.pointers.find(peer) !== undefined)) show();
  }

  function join(key: RoomKey, name: string, { was, share = false }: { was?: Remembered; share?: boolean }): Session {
    const fresh = { id: random(9), color: Math.floor(Math.random() * PEOPLE_COLORS.length), host: share, since: Date.now() };
    const of: Session = {
      key,
      path: was?.path ?? host.path(),
      me: { ...(was?.me ?? fresh), name, away: document.hidden },
      sync: createSync(random(6), was?.entries),
      peers: new Set(),
      people: new Map(),
      outbox: new Map(),
      nobody: false,
      met: false,
      told: new Set(),
      pointers: createPointers(host),
      unwatch: () => undefined,
    };
    session = of;
    if (was?.changed.length) of.sync.local({ put: was.changed, remove: [] });
    if (share && here(of)) {
      const known = new Set(of.sync.all().map(({ id }) => id));
      of.sync.local({ put: host.getNotes().filter((note) => !known.has(note.id)), remove: [] });
    }
    save(of);
    const unwatchPointer = watchPointer(host, (at, pressed) => {
      if (of.people.size && here(of)) send(of, { at: at ?? null, ...(pressed ? { pressed } : {}) });
    });
    const turn = (): void => {
      of.me = { ...of.me, away: document.hidden };
      send(of, { me: of.me });
    };
    document.addEventListener("visibilitychange", turn);
    of.unwatch = () => {
      unwatchPointer();
      document.removeEventListener("visibilitychange", turn);
    };
    show();
    void connectTo(of);
    return of;
  }

  async function connectTo(of: Session): Promise<void> {
    const tellOnce = (what: string, message: string): void => {
      if (session !== of || of.told.has(what)) return;
      of.told.add(what);
      host.notify(message, "error");
    };
    try {
      const room = await connect(of.key, {
        message: (data, peer) => void (session === of && receive(of, data, peer)),
        joined(peer) {
          if (session !== of) return;
          of.peers.add(peer);
          greet(of, peer);
          show();
        },
        left(peer) {
          if (session !== of) return;
          of.peers.delete(peer);
          of.pointers.hide(peer);
          const person = of.people.get(peer);
          if (person) person.gone = window.setTimeout(() => session === of && partWith(of, peer), GRACE_MS);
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
      for (const peer of of.peers) greet(of, peer);
      of.alone = window.setTimeout(() => {
        of.nobody = true;
        if (session === of) show();
      }, ALONE_MS);
      show();
    } catch (error) {
      console.error("doodl-notes-live: could not connect.", error);
      if (session !== of) return;
      close();
      host.notify("Could not start the live session: this page or network does not allow it. Copy share link still works.", "error");
    }
  }

  /** The session ends here; the notes stay. `keep`: the page is going away, and may be back. */
  function close(keep = false): void {
    const of = session;
    if (!of) return;
    flush(of);
    session = undefined;
    window.clearTimeout(of.alone);
    for (const peer of [...of.people.keys()]) drop(of, peer);
    of.pointers.destroy();
    of.unwatch();
    const { room } = of;
    if (keep) room?.leave();
    else {
      forgetTab();
      // (A moment for the goodbye to go out.)
      if (room) {
        room.send({ v: 1, bye: true } satisfies Message);
        window.setTimeout(() => room.leave(), 200);
      }
    }
    panel?.close();
    show();
  }
  function leave(): void {
    close();
    host.notify("You left the live session. The notes stay on this page.");
  }

  host.addStyles(LIVE_CSS);
  host.onNotes((change) => {
    if (session && here(session)) queue(session, change);
  });
  host.onPath(() => {
    if (!session) return;
    if (here(session)) catchUp(session);
    else for (const peer of session.people.keys()) session.pointers.hide(peer);
    show();
  });

  const before = recall("tab", host.getNotes());
  if (before && (!invite || invite.key.id === before.key.id)) {
    invite = undefined;
    join(before.key, savedName() || (before.me.host ? "Host" : "Guest"), { was: before });
  } else {
    show();
    if (invite) askToJoin();
    else if (host.fragment !== undefined) host.notify("This live link is not complete. Ask for it again.", "error");
  }

  return () => close(true);
}
