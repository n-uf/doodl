/**
 * One person's side of a live session: the notes that go out and come in, who is there, and what the person sees of it.
 *
 * Nothing connects before the person says so: someone who opens a session's link is asked first. Nobody is in charge:
 * every browser has all the notes and is connected to every other, so anyone can leave, the host too, and the rest go on.
 */

import type { AddonHost, AddonPanel, Note, NotesChange, ViewportState } from "@n-uf/doodl-notes";
import { forgetKeys, keepInvitation, keptInvitation, makeRoom, random, readInvite, recall, remember, rememberMove, saidByHost, saveName, savedName, signAs, writeInvite } from "./memory";
import type { Invitation, Remembered, Signed } from "./memory";
import { createActivity, createTeller } from "./activity";
import type { Activity, Teller } from "./activity";
import { followCard, joinCard, sessionPanel, startCard } from "./panels";
import type { PersonRow, SessionPanel, SessionView } from "./panels";
import { PEOPLE_COLORS, cleanName, initials, isGuest, namesOf, pickColor, pickName, readPerson } from "./people";
import type { Person } from "./people";
import { openPointers } from "./pointers";
import type { Place, Pointers } from "./pointers";
import type { Connect, Room, RoomKey } from "./room";
import { LIVE_CSS } from "./styles";
import { createSync, readEntries, textOf } from "./sync";
import type { Entry, Sync } from "./sync";
import { createFollower, differenceOf, watchView } from "./views";
import type { Follower, ViewWatch } from "./views";
import { own, packView, readView } from "./wire";
import type { Draft, Gesture, View } from "./wire";

/** Changes are sent this long after the first of them, together: typing is one message for a few letters. */
export const SEND_DELAY_MS = 80;
/** Someone who joined and meets nobody is told after this long. */
export const ALONE_MS = 12_000;
/** Someone who should find others in the room and meets nobody asks for them again, this long after they came in. */
export const AGAIN_MS: readonly number[] = [10_000, 20_000, 35_000, 60_000, 90_000];
/** Someone whose connection is gone may be reloading the page: they are shown as away for this long before they have left. */
export const GRACE_MS = 8000;
/** The same after a move to another room, where everyone has to find everyone again. */
export const MOVE_GRACE_MS = 30_000;
/** Who is still in a room that was left is told again after this long. */
const TELL_AGAIN_MS = 1500;
/** After someone's connection is gone, the others get everything once more after this long. */
const SAY_AGAIN_MS = 1000;
/** How the view of someone who is followed differs is said this long after the last change. (Longer than `VIEW_MS`, and than a follower takes to settle.) */
const SAY_MS = 400;
/** "Ann joined" waits this long: someone who gave no name gets their number first. */
const JOINED_MS = 500;
/** Someone connected whose browser has not said who they are: they get the notes like everyone, so they are shown like everyone. */
const UNNAMED = { name: "Someone", color: PEOPLE_COLORS.length - 1 };
/** The most people shown as discs on the button. */
const MAX_DISCS = 4;
/** A place from another browser is dropped over this length. (What it says, `pointers.ts` checks.) */
const MAX_PLACE_CHARS = 2000;
/** The most people someone may say they are connected to. */
const MAX_WITH = 50;

/**
 * What goes between the browsers. Each message has one of these. A browser reads the fields it knows, so a new one is left
 * out by an older version of this add-on, and what an older one does not send is not there: nothing here waits for a field.
 */
interface Message {
  v: 1;
  entries?: readonly Entry[];
  me?: Person;
  /** The host's word that this connection is theirs. */
  host?: Signed;
  at?: Place | null;
  pressed?: boolean;
  /** What they do with a mark now, whole each time. Null: it is over. */
  gesture?: Gesture | null;
  /** What they are typing in a note. Null: they stopped. */
  draft?: Draft | null;
  /** What they have on the screen. Null: another page of the site. */
  view?: View | null;
  /** They pressed Leave (and are not reloading). */
  bye?: true;
  /** Who they are connected to: the name of someone this browser cannot connect to comes from here. */
  with?: readonly (readonly [peer: string, person: Person])[];
  /** The host has removed someone (`without`, these connections): the session goes on in this room. */
  move?: RoomKey & Signed & { without: readonly string[] };
  /** To the one who was removed: the host's word that it is this connection. */
  removed?: Signed;
  /**
   * To someone who comes to a room that the others were moved out of. It does not say where they are: this may be the one
   * who was removed. (After this, nothing the host signed for that room can do more than end it once again.)
   */
  ended?: Signed;
}

interface Other extends Person {
  /** Set when the connection is gone: the timer that takes them off the list. */
  gone?: number;
}

interface Session {
  key: RoomKey;
  /** The host's: with it they can move the others to another room. */
  secret?: string | undefined;
  /** The host's: what shows the others that this connection is theirs. */
  proof?: Signed;
  /** The connections that showed it. */
  hosts: Set<string>;
  /**
   * The host's: the rooms they moved the others out of. Their browser stays there, to tell who comes late where to go:
   * their connection was gone, or they were still on their way to it from the room before.
   */
  before: Map<RoomKey, { room: Room; here: Set<string>; tell(peer: string): void; again: number }>;
  /** The host's: the connections that are to go, and their names. */
  removing: Map<string, string>;
  /** The host's: the connections that go along to the next room. */
  stay: Set<string>;
  /** The host's: those who were moved here and have not come yet. */
  coming: Set<string>;
  /** The host's: a move is being made. */
  busy: boolean;
  path: string;
  /** The address of the page the session is for (the person may be on another path when they copy the link). */
  page: string;
  me: Person;
  sync: Sync;
  /** Messages with notes that are not read yet: the person is pressing something (see `takeIn`). */
  inbox: { entries: Entry[]; greeting: boolean }[];
  /** The overlay was asked to take in what came, and has not done it yet. */
  asked: boolean;
  /** Someone said what they have, and `unsent` was not looked at since. */
  greeted: boolean;
  /** The notes as they are with what was just put in: what is remembered is not written yet (see `takeIn`). */
  owed?: Note[] | undefined;
  /** What came in and is not on the page yet, by id (null: deleted): the person is on another path. */
  later: Map<string, Note | null>;
  /** Notes of the session that this page has not been given yet. One of the person's own may have the same id. */
  strange: Set<string>;
  /** Notes the person has for someone who comes back to a session: they go out once it is known that nobody there has another version. */
  unsent: Set<string>;
  /** Those that went out a moment ago. Someone who is met only now may have had another version all the time: then the person keeps theirs. */
  released: Set<string>;
  /** The person's own versions of notes others changed too: theirs alone, until they change one. */
  copies: Set<string>;
  room?: Room;
  /** Connected browsers, also one that has not said who it is yet. */
  peers: Set<string>;
  people: Map<string, Other>;
  /** Who each of the others said they are connected to, by their connection. */
  heard: Map<string, Map<string, Person>>;
  /** Connections that this browser's network, or theirs, would not let it make. */
  blocked: Set<string>;
  /** Waiting to be sent, the last version of each. */
  outbox: Map<string, Entry>;
  timer?: number;
  /** The timer of `sayAgain`. */
  again?: number;
  /** The timer of `askAgain`. */
  seek?: number;
  alone?: number;
  /** The host who started it on this page: nobody can be there before their link goes out. */
  started: boolean;
  /** Looked for others for a while, and nobody is there. */
  nobody: boolean;
  /** Was anybody else ever here? */
  met: boolean;
  told: Set<string>;
  /** The ids of people whose connection was lost: when they come again, they are back. */
  lost: Set<string>;
  /** Where the others point, by their connection, and how often they pressed there. */
  points: Map<string, { at: Place; presses: number }>;
  pointers: Pointers;
  /** The person's gestures and typing, for the others. */
  teller: Teller;
  /** The others' gestures and typing. */
  activity: Activity;
  watch: ViewWatch;
  /** What the person has on the screen, as the others know it. */
  mine?: View | undefined;
  /** What each of the others has on the screen, by their connection. (Nothing, for an older version of this add-on.) */
  views: Map<string, View>;
  unwatch: () => void;
}

interface Following {
  peer: string;
  follower: Follower;
  panel: AddonPanel;
  /** Is what they look at to be seen on this page? */
  found: boolean;
  /** The card says how their view differs, a moment later: what was opened for them here is open then. */
  say(): void;
  timer?: number;
}

/** `privacy`: what the cards say, before anything connects, of who sees the notes and the IP address. */
export function setupLive(host: AddonHost, connect: Connect, privacy: string): () => void {
  let session: Session | undefined;
  /** The address of the page now, without a doodl link's part. */
  const address = (): string => location.href.split("#doodl")[0]!;
  /** An invitation that was not answered yet, or with "Not now": the button opens it again. It is for the page it came with. */
  const read = readInvite(host.linkPayload);
  let invitation: Invitation | undefined = read ? { ...read, path: host.path(), page: address() } : keptInvitation();
  // (For a reload, until it is answered.)
  if (read) keepInvitation(invitation);
  const invited = (): typeof invitation => (invitation?.path === host.path() ? invitation : undefined);
  let panel: AddonPanel | undefined;
  let list: SessionPanel | undefined;
  /** Whom the person follows over the page. */
  let following: Following | undefined;
  /** The person's gestures are listened to from the first session on: until then the overlay does not work them out. */
  let listens = false;

  const here = (of: Pick<Session, "path">): boolean => host.path() === of.path;
  const save = (of: Session): void => {
    // (On another path the notes of this one are not at hand, so what is remembered stays as it was when they were. But
    // see `rememberMove`.)
    const notes = here(of) ? host.getNotes() : of.owed;
    of.owed = undefined;
    if (notes) remember({ key: of.key, path: of.path, page: of.page, me: of.me, secret: of.secret, copies: of.copies, entries: of.sync.all() }, notes);
  };

  // ── What the person sees ──
  function open(title: string, content: HTMLElement, onClose?: () => void): void {
    const opened = host.openPanel({
      title,
      content,
      styles: LIVE_CSS,
      onClose() {
        if (panel === opened) panel = undefined;
        onClose?.();
      },
    });
    panel = opened;
  }

  /** The others by their connection: the host, then the rest as this browser met them. */
  const othersOf = (of: Session): [peer: string, person: Other][] => [...of.people].sort(([, a], [, b]) => Number(b.host) - Number(a.host));
  /**
   * Those this browser could not connect to, by what the others say: they are in the session, and neither sees the other's
   * changes. (Only connections the library tried and gave up on: so nobody can put a name here that is not someone's.)
   */
  function unreached(of: Session): [peer: string, person: Person][] {
    const found = new Map<string, Person>();
    // (The host's word last: it goes before what a guest says of the same connection.)
    const by = [...of.heard].sort(([a], [b]) => Number(of.hosts.has(a)) - Number(of.hosts.has(b)));
    for (const [, said] of by) for (const [peer, person] of said) if (of.blocked.has(peer) && !of.peers.has(peer)) found.set(peer, person);
    const ids = new Set([of.me.id, ...[...of.people.values()].map(({ id }) => id)]);
    return [...found].filter(([, { id }]) => !ids.has(id));
  }
  const namesIn = (of: Session): Map<Person, string> => namesOf([of.me, ...othersOf(of).map(([, person]) => person), ...unreached(of).map(([, person]) => person)]);

  function viewOf(of: Session): SessionView {
    const names = namesIn(of);
    const removal = (peer: string): Pick<PersonRow, "remove"> => (of.secret && !of.removing.has(peer) ? { remove: () => removePerson(of, peer) } : {});
    const rows = othersOf(of).map(([peer, person]): PersonRow => {
      const off = person.gone !== undefined;
      const name = names.get(person)!;
      const differs = off ? undefined : howDiffers(of, peer, name);
      return {
        key: peer,
        name,
        color: person.color,
        notes: [...(person.host ? ["Host"] : []), ...(of.removing.has(peer) ? ["Removing"] : off ? ["Reconnecting"] : person.away ? ["Away"] : differs ? ["Different view"] : [])],
        off: off || person.away,
        ...(differs ? { differs } : {}),
        ...(canFollow(of, peer) ? { follow: () => followPerson(of, peer), following: following?.peer === peer } : {}),
        ...removal(peer),
      };
    });
    for (const peer of of.peers) {
      if (!of.people.has(peer)) rows.push({ ...UNNAMED, key: peer, notes: [of.removing.has(peer) ? "Removing" : "No name yet"], off: false, ...removal(peer) });
    }
    for (const [peer, person] of unreached(of)) rows.push({ key: peer, name: names.get(person)!, color: person.color, notes: ["Not connected"], off: true });
    return { me: { ...of.me, name: names.get(of.me)! }, others: rows, status: rows.length ? "" : !of.room ? "Connecting…" : statusAlone(of) };
  }
  function statusAlone(of: Session): string {
    if (of.met) return "Everyone else has left. The link still works for as long as you are here.";
    if (of.me.host) return "Waiting for someone to open the link.";
    return of.nobody ? "Nobody else is here right now. They appear as soon as they open the link." : "Looking for the others…";
  }

  /** Where in the window this person points now. */
  const whereIs = (of: Session, peer: string): { x: number; y: number } | undefined => (here(of) ? of.pointers.find(of.points.get(peer)?.at) : undefined);

  /** How what this person has on the screen differs from what is on this one. */
  function howDiffers(of: Session, peer: string, name: string): string | undefined {
    if (!here(of)) return undefined;
    const view = of.views.get(peer);
    const said = view && of.mine ? differenceOf(name, of.mine, view) : undefined;
    return [said, of.activity.elsewhere(peer) ? `${name} works on a part of the page that is not shown here.` : ""].filter(Boolean).join(" ") || undefined;
  }

  function draw(of: Session): void {
    const names = namesIn(of);
    of.pointers.show(
      [...of.points].flatMap(([id, { at, presses }]) => {
        const person = of.people.get(id);
        // (Someone with a tool at work has that for a pointer: not two of one person.)
        return person && here(of) && !of.activity.drawn(id) ? [{ id, at, presses, label: names.get(person)!, color: PEOPLE_COLORS[person.color]! }] : [];
      }),
    );
  }

  function show(): void {
    if (!session) {
      const invite = invited();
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
    draw(of);
  }

  /** What others do or see changed, and not who is there. */
  function refresh(of: Session): void {
    if (session !== of) return;
    list?.update(viewOf(of));
    draw(of);
  }

  // ── Following someone over the page ──
  const canFollow = (of: Session, peer: string): boolean => here(of) && of.peers.has(peer) && (of.views.has(peer) || whereIs(of, peer) !== undefined);
  /**
   * The card with Stop takes the place of the list. The focus is not in it: the overlay keeps the keys pressed in its panels
   * to itself, and any key is to end the following.
   */
  function followPerson(of: Session, peer: string): void {
    const again = following?.peer === peer;
    unfollow();
    const person = of.people.get(peer);
    if (again || !person || !canFollow(of, peer)) return;
    const card = followCard(unfollow);
    open(`Following ${nameOf(of, person)}`, card.body, () => {
      if (following === it) unfollow();
    });
    const frame = card.body.closest("[role=dialog]") ?? card.body;
    const it: Following = {
      peer,
      panel: panel!,
      found: true,
      // (Settled before `say` says it: `SAY_MS` is the longer of the two.)
      follower: createFollower(host, (event) => event.composedPath().includes(frame), unfollow, (found) => {
        if (following === it) it.found = found;
      }),
      say() {
        window.clearTimeout(it.timer);
        it.timer = window.setTimeout(() => {
          const now = of.people.get(peer);
          if (following !== it || !now) return;
          const name = nameOf(of, now);
          card.say(it.found ? howDiffers(of, peer, name) : `${name} looks at a part of the page that is not shown here.`);
        }, SAY_MS);
      },
    };
    following = it;
    ((card.body.getRootNode() as Document | ShadowRoot).activeElement as HTMLElement | null)?.blur();
    goAlong(of, peer);
  }
  function unfollow(): void {
    const was = following;
    if (!was) return;
    following = undefined;
    was.follower.stop();
    was.panel.close();
  }
  /** Something came from this person: if they are followed, this page goes where they are. */
  function goAlong(of: Session, peer: string): void {
    if (following?.peer !== peer) return;
    const view = of.views.get(peer);
    if (!view) return following.follower.point(whereIs(of, peer));
    following.found = following.follower.go(view);
    // (A press that opened a section may have led the page to another path.)
    following?.say();
  }

  // ── What the person has on the screen, for the others ──
  /** Sent only when it says something else than the last time. The sections go only when one of them changed: they are most of it. */
  function tellView(of: Session, state: ViewportState): void {
    if (session !== of || !here(of)) return;
    const view = packView(state);
    if (!view) return;
    const { disclosures: was, ...rest } = of.mine ?? {};
    const { disclosures, ...now } = view;
    const same = JSON.stringify(was) === JSON.stringify(disclosures);
    if (same && JSON.stringify(rest) === JSON.stringify(now)) return;
    of.mine = view;
    send(of, { view: same ? now : view });
    refresh(of);
    following?.say();
  }
  /** All of it, for someone who comes: as it is now. (If that is news, the others get it too.) */
  function viewNow(of: Session): Pick<Message, "view"> {
    if (here(of)) tellView(of, host.getViewportState());
    return here(of) && of.mine ? { view: of.mine } : {};
  }
  function seeView(of: Session, peer: string, raw: unknown): void {
    if (!of.people.has(peer)) return;
    const view = readView(raw);
    const was = of.views.get(peer);
    if (view) of.views.set(peer, { ...view, ...(view.disclosures || !was?.disclosures ? {} : { disclosures: was.disclosures }) });
    else of.views.delete(peer);
    refresh(of);
    if (!view && following?.peer === peer) unfollow();
    goAlong(of, peer);
  }

  function openSession(of: Session): void {
    const made = sessionPanel(viewOf(of), { rename: (name) => rename(of, name), copy: () => void copyLink(of), leave });
    list = made;
    open("Live session", made.body, () => {
      if (list === made) list = undefined;
    });
  }

  async function copyLink(of: Session): Promise<void> {
    const link = `${of.page}#doodl-live=${writeInvite(of.key, of.me.name === "Host" || isGuest(of.me.name) ? "" : of.me.name)}`;
    if (await host.copy(link)) list?.copied();
    else host.notify("Could not copy the link. Press Copy link to try again.", "error");
  }

  // ── Starting, and being invited ──
  function askToStart(): void {
    // (Made ahead: the link is copied right in the press. Without it a room of any name does, where nobody can be removed.)
    let room: { key: RoomKey; secret?: string } = { key: { id: random(16), key: random(32) } };
    makeRoom().then((made) => (room = made), () => undefined);
    open(
      "Work together live",
      startCard(savedName() || "Host", privacy, (name) => {
        saveName(name);
        const of = join(room.key, name, { page: address(), host: true, secret: room.secret });
        openSession(of);
        // (While the press still allows the clipboard.)
        void copyLink(of);
      }, () => panel?.close()),
    );
  }

  function askToJoin(): void {
    const invite = invited();
    if (!invite) return;
    const { key, from, page } = invite;
    /** Someone who was in it before is the same person, and has what they shared then. */
    const before = (): Remembered | undefined => {
      const was = recall(host.getNotes(), key);
      return was && here(was) ? was : undefined;
    };
    const answered = (): void => {
      keepInvitation(undefined);
      panel?.close();
    };
    open(
      "Join live session",
      joinCard(cleanName(from) || undefined, before()?.me.name || savedName() || "Guest", privacy, (name) => {
        saveName(name);
        const was = before();
        answered();
        invitation = undefined;
        openSession(join(key, name, { page, ...(was ? { was } : {}) }));
      }, answered),
    );
  }
  /** Back into the session this tab was in, if it was on this page: the notes its clocks belong to are not here on another one. */
  function resume(): boolean {
    const was = recall(host.getNotes());
    const invite = invited();
    if (!was || !here(was) || (invite && invite.key.id !== was.key.id)) return false;
    if (invite) keepInvitation((invitation = undefined));
    join(was.key, was.me.name || savedName() || (was.me.host ? "Host" : "Guest"), { page: was.page, was });
    return true;
  }

  // ── The session ──
  const send = (of: Session, message: Omit<Message, "v">, to?: string): void => of.room?.send({ v: 1, ...message } satisfies Message, to);

  function queue(of: Session, change: NotesChange): void {
    for (const entry of of.sync.local(change)) {
      of.outbox.set(entry.id, entry);
      of.unsent.delete(entry.id);
      of.copies.delete(entry.id);
    }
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
  /** Read the messages that came in: what they change in the notes is in `later` then. */
  function readInbox(of: Session): void {
    for (const { entries, greeting } of of.inbox.splice(0)) {
      const fresh = entries.filter(({ id }) => !of.sync.has(id));
      for (const { id } of entries) of.unsent.delete(id);
      const won = of.sync.remote(entries);
      // (Not what `sync` had no room for: it is never put in, and these would pile up.)
      for (const { id } of fresh) if (of.sync.has(id)) of.strange.add(id);
      for (const note of won.put) of.later.set(note.id, note);
      for (const id of won.remove) of.later.set(id, null);
      if (!greeting) continue;
      of.greeted = true;
      // (A greeting has all that its sender has, and had before this browser's versions reached them.)
      for (const id of [...won.put.map((note) => note.id), ...won.remove]) if (of.released.delete(id)) of.strange.add(id);
    }
  }
  /**
   * Put what came in on the page, or keep it until the person is back on the session's path. (The clocks are saved only
   * with the notes they belong to: a reload meanwhile asks the others again.)
   *
   * The messages are read only when the overlay takes a change: a mark being dragged here is put down first, and then what
   * came in loses or wins by its clock. One call waits for that, however many come in meanwhile. If the page goes to another
   * path before, the overlay drops the call, and `onPath` comes here again.
   */
  function takeIn(of: Session): void {
    if (!here(of)) return void readInbox(of);
    if (of.asked || (of.inbox.length === 0 && of.later.size === 0 && !of.greeted)) return;
    of.asked = true;
    let own = new Map<string, Note>();
    let put: Note[] = [];
    let copies: Note[] = [];
    let some = false;
    host.applyNotes((notes) => {
      of.asked = false;
      if (session !== of) return undefined;
      readInbox(of);
      const waiting = [...of.later];
      of.later.clear();
      some = waiting.length > 0;
      own = new Map(notes.map((note) => [note.id, note]));
      put = waiting.flatMap(([, note]) => note ?? []);
      // One of the person's own, changed since they left this session (or never shared in it), is not replaced: they get a
      // copy of it, which is theirs alone.
      copies = put.flatMap((note) => {
        const mine = of.strange.delete(note.id) ? own.get(note.id) : undefined;
        return mine && textOf(mine) !== textOf(note) ? [{ ...mine, id: `n_${random(9)}` }] : [];
      });
      // (A note that came and went while the person was on another path was never here: one of their own with its id stays.)
      const gone = waiting.flatMap(([id, note]) => (note ? [] : [id]));
      const stays = gone.filter((id) => of.strange.delete(id));
      for (const id of [...copies.map((copy) => copy.id), ...stays]) of.copies.add(id);
      const change = { put: [...put, ...copies], remove: gone.filter((id) => !stays.includes(id)) };
      // (The overlay may have a break before the next call, and the person may go to another path or close the page then. The
      // clocks of these notes must not be lost with that: the notes would look like changes of the person's own later.)
      if (some) of.owed = [...notes.filter(({ id }) => !change.remove.includes(id)), ...change.put];
      return change;
    });
    // (This one goes in after it, and is given the notes as they are with that. The person may have changed some between.)
    host.applyNotes((notes) => {
      if (session !== of) return undefined;
      // (What the page did not take in, as it cannot be drawn or the page is full, is not passed on either.)
      const now = new Map(notes.map((note) => [note.id, note]));
      for (const note of put) {
        const shown = now.get(note.id);
        const was = own.get(note.id);
        if (!shown || (was && textOf(shown) === textOf(was) && textOf(shown) !== textOf(note))) of.sync.refused(note, shown);
      }
      if (some) save(of);
      if (copies.length > 0) host.notify("You had changed notes of this session on your own. Your versions are kept as copies.");
      if (of.greeted && of.unsent.size > 0) sendUnsent(of, notes);
      of.greeted = false;
      return undefined;
    });
  }
  /** What the person has for the others, now that it is known that nobody there has another version. */
  function sendUnsent(of: Session, notes: readonly Note[]): void {
    const put = notes.filter(({ id }) => of.unsent.has(id));
    of.unsent.clear();
    if (put.length === 0) return;
    for (const { id } of put) of.released.add(id);
    window.setTimeout(() => put.forEach(({ id }) => of.released.delete(id)), MOVE_GRACE_MS);
    queue(of, { put, remove: [] });
    host.notify("What you added or changed on this page meanwhile is in the live session now.");
  }

  function rename(of: Session, name: string): void {
    if (name === of.me.name) return;
    of.me = { ...of.me, name };
    of.me = { ...of.me, name: pickName(of.me, [...of.people.values()]) };
    saveName(name);
    send(of, { me: of.me });
    save(of);
    show();
  }

  function greet(of: Session, peer: string): void {
    // Everything, also to someone who comes back: what they have already changes nothing. (In one message: who gets it
    // knows then what this browser has, and what it does not have.)
    send(of, { me: of.me, entries: of.sync.all(), with: withOf(of), ...viewNow(of), ...(of.proof ? { host: of.proof } : {}) }, peer);
  }
  /** Who this browser is connected to now. */
  const withOf = (of: Session): [string, Person][] =>
    [...of.people].flatMap(([peer, { id, name, color, since, away }]) => (of.peers.has(peer) ? [[peer, { id, name, color, since, away, host: false }]] : []));
  /**
   * Someone's connection is gone, and the others' may be going too (a network that drops one often drops more): what was
   * under way on a connection that closes is lost without a word. So everyone gets everything again, a moment later: what
   * they have already changes nothing. (Not as one message, as `greet` does: that one says what this browser had before it met them.)
   */
  function sayAgain(of: Session): void {
    window.clearTimeout(of.again);
    of.again = window.setTimeout(() => {
      if (session !== of || of.peers.size === 0) return;
      flush(of);
      send(of, { me: of.me, ...(of.proof ? { host: of.proof } : {}) });
      send(of, { entries: of.sync.all() });
    }, SAY_AGAIN_MS);
  }
  /** Show the others that this is the host's connection. (It is signed for this one: someone who sends it on from another is not believed.) */
  async function prove(of: Session, room: Room): Promise<void> {
    const { key, secret } = of;
    if (!secret) return;
    const proof = await proofOf(secret, key, room);
    if (session !== of || of.key !== key) return;
    of.proof = proof;
    send(of, { host: proof });
  }
  const proofOf = async (secret: string, key: RoomKey, room: Room): Promise<Signed> => signAs(secret, key, ["host", await room.self()]);
  async function believe(of: Session, raw: unknown, peer: string): Promise<void> {
    const { key } = of;
    if (of.hosts.has(peer) || !(await saidByHost(raw, key, ["host", peer])) || session !== of || of.key !== key) return;
    of.hosts.add(peer);
    const person = of.people.get(peer);
    if (person) person.host = true;
    show();
  }

  function meet(of: Session, peer: string, person: Person): void {
    const known = of.people.get(peer);
    let back = known !== undefined;
    for (const [old, other] of of.people) {
      // The same person over a new connection: they reloaded the page. (Under another name it is someone who says they are.)
      if (old === peer || other.id !== person.id || other.name !== person.name || other.gone === undefined) continue;
      const name = of.removing.get(old);
      if (name !== undefined) of.removing.set(peer, name);
      drop(of, old);
      back = true;
    }
    of.coming.delete(peer);
    if (known?.gone !== undefined) window.clearTimeout(known.gone);
    of.people.set(peer, { ...person, host: of.hosts.has(peer) });
    of.met = true;
    window.clearTimeout(of.alone);
    const others = [...of.people.values()];
    const [color, name] = [pickColor(of.me, others), pickName(of.me, others)];
    if (color !== of.me.color || name !== of.me.name) {
      of.me = { ...of.me, color, name };
      send(of, { me: of.me });
      save(of);
    }
    // (A new connection: the others hear of it, for someone of them who cannot connect to it.)
    if (!known) send(of, { with: withOf(of) });
    if (!back) {
      const again = of.lost.delete(person.id);
      window.setTimeout(() => {
        const now = of.people.get(peer);
        // (The open list shows it.)
        if (session === of && now && !list) host.notify(`${nameOf(of, now)} ${again ? "is back" : "joined"}.`);
      }, JOINED_MS);
    }
    show();
    removeNow(of);
  }
  const nameOf = (of: Session, person: Person): string => namesIn(of).get(person)!;
  function drop(of: Session, peer: string): Other | undefined {
    const person = of.people.get(peer);
    window.clearTimeout(person?.gone);
    if (following?.peer === peer) unfollow();
    of.people.delete(peer);
    of.points.delete(peer);
    of.views.delete(peer);
    of.activity.drop(peer);
    of.hosts.delete(peer);
    of.coming.delete(peer);
    of.heard.delete(peer);
    return person;
  }
  /** `lost`: their connection is gone, and did not come back in time. They may still be on the page, and come back. */
  function partWith(of: Session, peer: string, lost = false): void {
    const person = of.people.get(peer);
    if (!person) return;
    const name = nameOf(of, person);
    drop(of, peer);
    send(of, { with: withOf(of) });
    if (lost) of.lost.add(person.id);
    const who = person.host && !of.me.host ? `${name}, who started the session,` : name;
    const goesOn = person.host && !of.me.host ? " It goes on, and the link still works." : "";
    host.notify(`${lost ? `The connection to ${who} is lost.` : `${who} left.`}${goesOn}`);
    show();
    removeNow(of);
  }

  // ── Removing someone ──
  // The link is the key, and whoever has been in has it. So the others move to a room with another key, which the one who
  // was removed is not told, and the old link leads nowhere. (Someone who did not say who they are is not told either.)
  // It is a connection that is removed, not a person's id: anyone can say that they have that id. A browser keeps its
  // connection's name over the rooms it goes to (see `Room.self`), and a page that is loaded again has another.
  function removePerson(of: Session, peer: string): void {
    // (Whoever comes after this press may be the same one in another window: they are not taken along.)
    if (of.removing.size === 0) for (const other of of.people.keys()) of.stay.add(other);
    const person = of.people.get(peer);
    of.removing.set(peer, person ? nameOf(of, person) : UNNAMED.name);
    show();
    removeNow(of);
  }
  /**
   * One move at a time. Until everyone is over from the one before (or their time is up, see `wait`), the next removals
   * wait, and then go together: who is still on the way would not hear of it.
   */
  function removeNow(of: Session): void {
    if (of.busy || of.removing.size === 0 || of.coming.size > 0 || !of.room || session !== of) return;
    of.busy = true;
    moveOthers(of)
      .catch((error: unknown) => {
        console.error("doodl-notes-live: could not remove anyone.", error);
        of.removing.clear();
        if (session === of) host.notify("Could not remove anyone. Try again.", "error");
      })
      .finally(() => {
        of.busy = false;
        removeNow(of);
        if (session === of) show();
      });
  }
  async function moveOthers(of: Session): Promise<void> {
    const { secret, room, key } = of;
    if (!secret || !room) return of.removing.clear();
    const out = new Map(of.removing);
    const without = [...out.keys()];
    const next = await makeRoom();
    const move = { ...next.key, without, ...(await signAs(secret, key, ["move", next.key.id, next.key.key, ...without])) };
    const ended = await signAs(secret, key, ["ended"]);
    const removed = new Map<string, Signed>();
    for (const peer of without) removed.set(peer, await signAs(secret, key, ["removed", peer]));
    if (session !== of || of.key !== key) return;
    for (const peer of without) {
      of.stay.delete(peer);
      of.removing.delete(peer);
    }
    const stay = new Set(of.stay);
    const tell = (peer: string): void => {
      const word = removed.get(peer);
      room.send({ v: 1, ...(word ? { removed: word } : stay.has(peer) ? { move } : { ended }) } satisfies Message, peer);
    };
    flush(of);
    const here = new Set(of.peers);
    here.forEach(tell);
    // (What is said on a connection that is closing is lost: someone who just met this browser may not have it open yet.
    // So they are told until they are gone from here.)
    of.before.set(key, { room, here, tell, again: window.setInterval(() => here.forEach(tell), TELL_AGAIN_MS) });
    moveTo(of, next.key, (peer) => stay.has(peer), next.secret);
    of.coming = new Set(of.people.keys());
    const names = [...new Set(out.values())];
    host.notify(`${names.join(", ")} ${names.length > 1 ? "were" : "was"} removed. The old link no longer leads here: copy the new one to invite someone.`);
  }
  async function follow(of: Session, raw: unknown): Promise<void> {
    const { id, key, without } = (raw ?? {}) as Record<string, unknown>;
    const from = of.key;
    const to = readInvite(`${String(id)}.${String(key)}`)?.key;
    if (!to || !Array.isArray(without)) return;
    const out = without.map(String);
    if (!(await saidByHost(raw, from, ["move", to.id, to.key, ...out])) || session !== of || of.key !== from) return;
    const names = out.flatMap((peer) => {
      const person = of.people.get(peer);
      return person ? [nameOf(of, person)] : [];
    });
    flush(of);
    moveTo(of, to, (peer) => !out.includes(peer));
    if (names.length > 0) host.notify(`The host removed ${names.join(", ")}. The session has a new link.`);
  }
  async function goAway(of: Session, raw: unknown, words: readonly string[], message: string): Promise<void> {
    const from = of.key;
    if (!(await saidByHost(raw, from, words)) || session !== of || of.key !== from) return;
    close("removed");
    host.notify(`${message} The notes stay on this page.`);
  }
  function moveTo(of: Session, key: RoomKey, stays: (peer: string) => boolean, secret?: string): void {
    const { room, key: from } = of;
    // (A moment for the last messages to go out.)
    if (room && !of.before.has(from)) window.setTimeout(() => room.leave(), 1000);
    window.clearTimeout(of.alone);
    of.key = key;
    of.secret = secret;
    delete of.proof;
    delete of.room;
    of.hosts.clear();
    of.peers.clear();
    of.points.clear();
    of.activity.clear();
    of.heard.clear();
    of.blocked.clear();
    for (const peer of [...of.people.keys()]) {
      if (stays(peer)) wait(of, peer, MOVE_GRACE_MS);
      else drop(of, peer);
    }
    if (here(of)) save(of);
    else rememberMove(from, of);
    show();
    void connectTo(of);
  }
  /** The connection to this person is gone. They may be back soon. */
  function wait(of: Session, peer: string, ms: number): void {
    const person = of.people.get(peer);
    if (!person) return;
    window.clearTimeout(person.gone);
    person.gone = window.setTimeout(() => session === of && partWith(of, peer, true), ms);
  }

  function receive(of: Session, data: unknown, peer: string): void {
    const { entries, me, host: proof, at, pressed, bye, move, removed, ended, with: said } = (data ?? {}) as Record<keyof Message, unknown>;
    if (Array.isArray(said)) {
      of.heard.set(
        peer,
        new Map(
          said.slice(0, MAX_WITH).flatMap((pair: unknown) => {
            const [other, raw] = Array.isArray(pair) ? (pair as unknown[]) : [];
            const person = readPerson(raw);
            return typeof other === "string" && other.length <= 100 && person ? [[other, person] as const] : [];
          }),
        ),
      );
      show();
    }
    if (move !== undefined) return void follow(of, move);
    if (removed !== undefined) {
      const told = async (): Promise<void> => void (of.room && (await goAway(of, removed, ["removed", await of.room.self()], "The host removed you from the live session.")));
      return void told().catch(() => undefined);
    }
    if (ended !== undefined) return void goAway(of, ended, ["ended"], "This live session has a new link. Ask the host for it.");
    if (me !== undefined) {
      const person = readPerson(me);
      if (person) meet(of, peer, person);
    }
    if (proof !== undefined) void believe(of, proof, peer);
    if (bye === true) {
      of.peers.delete(peer);
      return partWith(of, peer);
    }
    if (at !== undefined) point(of, peer, at, pressed === true);
    if (Array.isArray(entries)) {
      of.inbox.push({ entries: readEntries(entries), greeting: me !== undefined });
      takeIn(of);
    }
    const [gesture, draft, view] = ["gesture", "draft", "view"].map((key) => own(data, key));
    if (view !== undefined) seeView(of, peer, view);
    // (On another path there is nothing to draw them on.)
    if (gesture !== undefined && here(of)) of.activity.gesture(peer, gesture);
    if (draft !== undefined && here(of)) of.activity.draft(peer, draft);
  }
  function point(of: Session, peer: string, at: unknown, pressed: boolean): void {
    if (!of.people.has(peer)) return;
    const was = canFollow(of, peer);
    if (typeof at === "string" && at.length <= MAX_PLACE_CHARS && here(of)) of.points.set(peer, { at, presses: (of.points.get(peer)?.presses ?? 0) + (pressed ? 1 : 0) });
    else of.points.delete(peer);
    // (The list says who can be followed.)
    if (was !== canFollow(of, peer)) refresh(of);
    else draw(of);
    if (!of.views.has(peer)) goAlong(of, peer);
  }

  /** `host`: the person starts it. `was`: they were in it before. */
  function join(key: RoomKey, name: string, { page, was, host: starts = false, secret = was?.secret }: { page: string; was?: Remembered; host?: boolean; secret?: string | undefined }): Session {
    const fresh = { id: random(9), color: Math.floor(Math.random() * PEOPLE_COLORS.length), host: starts, since: Date.now() };
    const of: Session = {
      key,
      secret,
      before: new Map(),
      removing: new Map(),
      stay: new Set(),
      coming: new Set(),
      busy: false,
      path: host.path(),
      page,
      // (The host who left gave their key away: they come back like anyone else.)
      me: { ...(was ? { ...was.me, host: was.me.host && secret !== undefined } : fresh), name, away: document.hidden },
      sync: createSync(random(6), was?.entries),
      inbox: [],
      asked: false,
      greeted: false,
      later: new Map(),
      strange: new Set(),
      unsent: new Set(was?.changed.map(({ id }) => id)),
      released: new Set(),
      copies: new Set(was?.copies),
      hosts: new Set(),
      peers: new Set(),
      people: new Map(),
      heard: new Map(),
      blocked: new Set(),
      outbox: new Map(),
      started: starts,
      nobody: false,
      met: false,
      told: new Set(),
      lost: new Set(),
      points: new Map(),
      pointers: openPointers(host, (at, pressed) => {
        if (listened()) send(of, { at: at ?? null, ...(pressed ? { pressed } : {}) });
      }),
      teller: createTeller(host, () => listened(), (message) => send(of, message)),
      activity: createActivity(
        host,
        (peer) => {
          const person = of.people.get(peer);
          return person && { label: nameOf(of, person), color: PEOPLE_COLORS[person.color]! };
        },
        () => refresh(of),
      ),
      watch: watchView(host, () => listened(), (state) => tellView(of, state)),
      views: new Map(),
      unwatch: () => undefined,
    };
    const listened = (): boolean => session === of && of.people.size > 0 && here(of);
    session = of;
    if (!listens) {
      listens = true;
      host.onEphemeral((entry) => session && here(session) && session.teller.gesture(entry));
      host.onDraftComment((draft) => session && here(session) && session.teller.draft(draft));
    }
    if (starts) of.sync.local({ put: host.getNotes(), remove: [] });
    // (All that is on the host's page belongs to the session, also what they added while they were out of it. Not the
    // copies that were kept for them.)
    else if (was?.me.host) for (const { id } of host.getNotes()) if (!of.sync.has(id) && !of.copies.has(id)) of.unsent.add(id);
    save(of);
    const turn = (): void => {
      of.me = { ...of.me, away: document.hidden };
      send(of, { me: of.me });
    };
    document.addEventListener("visibilitychange", turn);
    // (The page may go. Capturing, so that it is before the connection's own listener, which leaves the room.)
    const last = (): void => {
      flush(of);
      if (of.owed) save(of);
    };
    window.addEventListener("beforeunload", last, true);
    of.unwatch = () => {
      of.watch.stop();
      of.activity.clear();
      of.pointers.close();
      document.removeEventListener("visibilitychange", turn);
      window.removeEventListener("beforeunload", last, true);
    };
    show();
    void connectTo(of);
    return of;
  }

  /**
   * Is nobody here, or is someone who should be not connected to this browser? Every browser connects to every other, and
   * two who come into a room may not find each other though both are with a third (after a move, say). The library says
   * it is there again only once a minute after its first seconds.
   */
  const missing = (of: Session): boolean => of.peers.size === 0 || [...of.people.keys()].some((peer) => !of.peers.has(peer));
  /**
   * Until everyone is there, or it was tried often enough (they may all have left). Coming in again also drops the
   * connections to those who are here for a moment: they see "Reconnecting" for a second or two.
   */
  function askAgain(of: Session, room: Room, times = 0): void {
    const at = AGAIN_MS[times];
    window.clearTimeout(of.seek);
    if (at === undefined) return;
    of.seek = window.setTimeout(
      () => {
        if (session !== of || of.room !== room || !missing(of)) return;
        room.again?.();
        askAgain(of, room, times + 1);
      },
      at - (AGAIN_MS[times - 1] ?? 0),
    );
  }
  async function connectTo(of: Session): Promise<void> {
    const { key } = of;
    /** Still in this room? (What comes from one that was moved out of is late.) */
    const on = (): boolean => session === of && of.key === key;
    const tellOnce = (what: string, message: string): void => {
      if (!on() || of.told.has(what)) return;
      of.told.add(what);
      host.notify(message, "error");
    };
    try {
      const room = await connect(key, {
        message: (data, peer) => void (on() && receive(of, data, peer)),
        joined(peer) {
          const old = session === of ? of.before.get(key) : undefined;
          old?.here.add(peer);
          old?.tell(peer);
          if (!on()) return;
          of.peers.add(peer);
          of.blocked.delete(peer);
          greet(of, peer);
          // (Someone known who is connected again, in the room the host moved everyone to: the others hear of it, for
          // someone of them who cannot connect to them. Someone new is told of when they say who they are: see `meet`.)
          if (of.people.has(peer)) send(of, { with: withOf(of) });
          show();
        },
        left(peer) {
          of.before.get(key)?.here.delete(peer);
          if (!on()) return;
          of.peers.delete(peer);
          of.points.delete(peer);
          of.activity.drop(peer);
          // (What they said of who they are connected to is not known any more.)
          of.heard.delete(peer);
          sayAgain(of);
          // (It may be this browser that lost everyone, and nobody may hear it come back.)
          if (of.room && of.peers.size === 0) askAgain(of, of.room);
          wait(of, peer, GRACE_MS);
          show();
        },
        failed(what, peer) {
          if (what === "relay") return tellOnce(what, "Could not reach the network that connects the browsers. Copy share link still works.");
          if (!on() || peer === undefined) return;
          of.blocked.add(peer);
          show();
          // (The others said who it is, as a rule long before: the library gives up only after it tried for a while.)
          const person = unreached(of).find(([other]) => other === peer)?.[1];
          // (Once by name for each person, and without a name only when nothing was said of this connection yet: the same
          // connection fails again in the room the host moves everyone to.)
          const seen = `blocked ${peer}`;
          if (!person && of.told.has(seen)) return;
          of.told.add(seen);
          const who = person ? namesIn(of).get(person)! : "someone in this session";
          tellOnce(person ? `blocked person ${person.id}` : `blocked unnamed ${peer}`, `A network is blocking the direct connection between you and ${who}: you don't see each other's changes. Copy share link still works.`);
        },
      });
      if (!on()) return room.leave();
      of.room = room;
      // (Someone may have joined while the room was being set up.)
      for (const peer of of.peers) greet(of, peer);
      prove(of, room).catch(() => undefined);
      of.alone = window.setTimeout(() => {
        of.nobody = true;
        if (session === of) show();
      }, ALONE_MS);
      if (!of.started || of.met) askAgain(of, room);
      show();
      removeNow(of);
    } catch (error) {
      console.error("doodl-notes-live: could not connect.", error);
      if (!on()) return;
      close("failed");
      host.notify("Could not start the live session: this page or network does not allow it. Copy share link still works.", "error");
    }
  }

  /**
   * The session ends here; the notes stay. `unload`: the page is going away, and may be back. `failed`: the connection did
   * not load, and may the next time. `removed`: the host tells the others.
   */
  function close(why: "leave" | "unload" | "failed" | "removed" = "leave"): void {
    const of = session;
    if (!of) return;
    unfollow();
    of.teller.stop();
    flush(of);
    if (of.owed) save(of);
    session = undefined;
    window.clearTimeout(of.alone);
    for (const peer of [...of.people.keys()]) drop(of, peer);
    of.unwatch();
    for (const { room, again } of of.before.values()) {
      window.clearInterval(again);
      room.leave();
    }
    const { room } = of;
    if (why === "leave" || why === "removed") forgetKeys(of.key, of.secret);
    if (room && why === "leave") {
      // (A moment for the goodbye to go out.)
      room.send({ v: 1, bye: true } satisfies Message);
      window.setTimeout(() => room.leave(), 200);
    } else room?.leave();
    // (The button first: in a narrow window it goes into the menu now, and the focus must not go back to it from the panel.)
    show();
    panel?.close();
  }
  function leave(): void {
    close();
    host.notify("You left the live session. The notes stay on this page.");
  }

  host.onNotes((change) => {
    if (session && here(session)) queue(session, change);
  });
  host.onPath(() => {
    if (session) {
      // (A change that still waited was dropped with the path.)
      session.asked = false;
      if (session.owed) save(session);
      takeIn(session);
      if (!here(session)) {
        session.points.clear();
        session.activity.clear();
        session.teller.stop();
        unfollow();
        if (session.mine) send(session, { view: null });
        session.mine = undefined;
      } else session.watch.look();
    } else {
      // (A card that is open is for the page it was opened on.)
      panel?.close();
      if (resume()) return;
    }
    show();
  });

  if (!resume()) {
    show();
    if (invitation) askToJoin();
    else if (host.linkPayload !== undefined) host.notify("This live link is not complete. Ask for it again.", "error");
  }

  return () => close("unload");
}
