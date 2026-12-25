/**
 * Pages with the live add-on on them and a made-up network between them, for the tests of what a session does over
 * reloads, other paths and lost connections. One `Tab` is one browser tab: its storage and its notes outlive a load.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import type { AddonButton, AddonHost, DraftComment, LocalEphemeral, Note, NotesAddon, NotesChange, PeerEphemeral, ViewportState } from "@n-uf/doodl-notes";
import { vi } from "vitest";
import type { Place, Pointer, Pointers } from "../pointers";
import type { Connect, Room, RoomEvents, RoomKey } from "../room";

/** Which tab a host is of. */
const tabs = new WeakMap<object, Tab>();
/** In place of `pointers.ts`: a page without a layout has no places. (What is drawn, and where: `pointers.browser.test.ts`.) */
export const madeUpPointers = {
  openPointers: (host: object, tell: (at: Place | undefined, pressed: boolean) => void): Pointers => tabs.get(host)!.openPointers(tell),
};

export const note = (id: string, comment = ""): Note => ({ id, comment, createdAt: "2026-12-11T00:00:00.000Z" }) as Note;

/**
 * A room per key. `cut` takes a tab's connection away; `heal` gives it back, and everyone meets again.
 *
 * As with the real one, a message, and `left`, only reaches a browser one is connected to: one it met and has not parted
 * from.
 *
 * As with the real one, a tab's connection has the same name in every room, and another after each load: the tab's own
 * ("bob"), then "bob~2" and so on.
 */
export class Network {
  private rooms = new Map<string, Map<string, RoomEvents>>();
  private cuts = new Set<string>();
  private loads = new Map<string, number>();
  /** Every connection that was asked for. */
  asked = 0;
  /** How long this tab takes to be in a room, in ms. (A real one takes a second or two.) */
  slow = (_name: string): number => 0;
  /** Does nobody hear that this tab came in? `times`: how often it asked for the others in this room before. (A relay stalls.) */
  unheard = (_name: string, _times: number): boolean => false;
  /** Do these two tabs not find each other when the first comes in, though others hear both? `times` as above. */
  apart = (_name: string, _other: string, _times: number): boolean => false;
  /** Who asked for the others once more, each time. */
  again: string[] = [];
  /** Is this message lost on the way? (With the real one: a connection that closes while it is under way.) */
  loses = (_data: Record<string, unknown>, _to: string): boolean => false;

  private tabOf = (id: string): string => id.split("~")[0]!;
  /** Do the networks of these two tabs not let them connect? They find each other, and the library gives up on it. */
  blocks = (_a: string, _b: string): boolean => false;
  private meets = (a: string, b: string): boolean =>
    a !== b && !this.cuts.has(this.tabOf(a)) && !this.cuts.has(this.tabOf(b)) && !this.blocks(this.tabOf(a), this.tabOf(b));

  /** Who each connection, in one room, is connected to. */
  private peers = new WeakMap<RoomEvents, Set<RoomEvents>>();
  private peersOf = (one: RoomEvents): Set<RoomEvents> => this.peers.get(one) ?? this.peers.set(one, new Set()).get(one)!;
  /** Both are connected before either is told: what one says inside its `joined` arrives. */
  private introduce(a: RoomEvents, aName: string, b: RoomEvents, bName: string): void {
    this.peersOf(a).add(b);
    this.peersOf(b).add(a);
    a.joined(bName);
    b.joined(aName);
  }
  /** Were they connected? Now they are not. */
  private part(a: RoomEvents, b: RoomEvents): boolean {
    this.peersOf(b).delete(a);
    return this.peersOf(a).delete(b);
  }

  /** A browser with a client of its own in this room: it gets what everyone gets, and says only what it is made to say. */
  stranger(name: string, key: RoomKey, greeting?: unknown): { heard: Record<string, unknown>[]; say(data: unknown): void; leave(): void } {
    const heard: Record<string, unknown>[] = [];
    const room = this.connect({ name, run: (work) => work() }, name)(key, {
      message: (data) => void heard.push(data as Record<string, unknown>),
      joined: (peer) => void (greeting !== undefined && room.send(greeting, peer)),
      left: () => undefined,
      failed: () => undefined,
    }) as Room;
    return { heard, say: (data) => room.send(data), leave: () => room.leave() };
  }

  connect(tab: Pick<Tab, "name" | "run">, id?: string): Connect {
    const load = (this.loads.get(tab.name) ?? 0) + 1;
    if (id === undefined) this.loads.set(tab.name, load);
    const name = id ?? (load === 1 ? tab.name : `${tab.name}~${load}`);
    return (key, { message, joined, left, failed }) => {
      this.asked++;
      const events: RoomEvents = {
        message: (data, peer) => tab.run(() => message(data, peer)),
        joined: (peer) => tab.run(() => joined(peer)),
        left: (peer) => tab.run(() => left(peer)),
        failed: (what, peer) => tab.run(() => failed(what, peer)),
      };
      const room = this.rooms.get(key.id) ?? new Map<string, RoomEvents>();
      this.rooms.set(key.id, room);
      const meet = (met: [string, RoomEvents][]): void => {
        for (const [other, theirs] of met) {
          if (room.get(name) !== events) return;
          if (room.get(other) !== theirs) continue;
          this.introduce(theirs, other, events, name);
        }
      };
      let times = 0;
      const enter = (): [string, RoomEvents][] => {
        const before = times++;
        if (this.unheard(tab.name, before)) return [];
        const met = [...room].filter(([other]) => this.meets(name, other) && !this.apart(tab.name, this.tabOf(other), before));
        // (The real one gives up after some seconds of trying.)
        for (const [other, theirs] of room) {
          if (other !== name && this.blocks(tab.name, this.tabOf(other))) setTimeout(() => (events.failed("peer", other), theirs.failed("peer", name)), 5000);
        }
        room.set(name, events);
        return met;
      };
      let gone = false;
      const wait = this.slow(tab.name);
      let coming = wait > 0;
      if (wait > 0) setTimeout(() => ((coming = false), gone || meet(enter())), wait);
      else {
        const met = enter();
        queueMicrotask(() => meet(met));
      }
      return {
        self: async () => name,
        send: (data, to) => {
          const text = JSON.stringify(data);
          if (room.get(name) !== events) return;
          for (const [other, theirs] of room)
            if (this.peersOf(events).has(theirs) && this.meets(name, other) && (to === undefined || to === other) && !this.loses(data as Record<string, unknown>, other)) theirs.message(JSON.parse(text), name);
        },
        again: () => {
          this.again.push(tab.name);
          if (coming) return;
          const met = enter();
          queueMicrotask(() => meet(met));
        },
        leave: () => {
          gone = true;
          if (room.get(name) !== events) return;
          room.delete(name);
          for (const theirs of room.values()) if (this.part(events, theirs)) theirs.left(name);
        },
      };
    };
  }
  /** Someone in a session who is not one of the tabs sends this to everyone. */
  inject(data: unknown): void {
    for (const room of this.rooms.values()) for (const events of room.values()) events.message(JSON.parse(JSON.stringify(data)), "stranger");
  }
  cut(tab: string): void {
    this.eachPair(tab, (id, mine, other, theirs) => this.part(mine, theirs) && (theirs.left(id), mine.left(other)));
    this.cuts.add(tab);
  }
  heal(tab: string): void {
    this.cuts.delete(tab);
    this.eachPair(tab, (id, mine, other, theirs) => this.introduce(theirs, other, mine, id));
  }
  private eachPair(tab: string, run: (id: string, mine: RoomEvents, other: string, theirs: RoomEvents) => unknown): void {
    for (const room of this.rooms.values()) {
      for (const [id, mine] of [...room]) if (this.tabOf(id) === tab) for (const [other, theirs] of [...room]) if (this.meets(id, other)) run(id, mine, other, theirs);
    }
  }
}

/** The tab whose code runs now, also after an `await` (storage is per tab, and these tabs share one test). */
const current = new AsyncLocalStorage<Tab>();
const storageOf = (which: "session" | "local") => ({
  getItem: (key: string) => current.getStore()?.[which].get(key) ?? null,
  setItem: (key: string, value: string) => void current.getStore()?.[which].set(key, value),
  removeItem: (key: string) => void current.getStore()?.[which].delete(key),
});

export class Tab {
  session = new Map<string, string>();
  local = new Map<string, string>();
  /** The notes of each path, as the page's storage has them. */
  notes = new Map<string, Note[]>();
  path = "/a";
  button: AddonButton | undefined;
  panel: { title: string; content: HTMLElement; close(): void } | undefined;
  /** The pointers on the page. Undefined: no session has any open. */
  pointers: readonly Pointer[] | undefined;
  said: string[] = [];
  copied: string[] = [];
  /** What the add-on shows over the page now. */
  over = new Set<HTMLElement>();
  /** What the overlay was given to show of the others: their gestures and what they type, by their connection. */
  gestures = new Map<string, PeerEphemeral>();
  drafts = new Map<string, DraftComment>();
  /** What this person has on the screen, and how often the add-on asked for it. */
  view: ViewportState = { width: 1280, height: 800, dpr: 1, scrollX: 0, scrollY: 0, disclosures: [], hidden: [] };
  looked = 0;
  /** What the add-on asked the overlay to open and close. */
  opened: [selector: string, open: boolean][] = [];
  private tellGesture: ((entry: LocalEphemeral) => void) | undefined;
  private tellDraft: ((draft: DraftComment | null) => void) | undefined;
  private tell: ((change: NotesChange) => void) | undefined;
  private tellPath: (() => void) | undefined;
  private tellPointer: ((at: Place | undefined, pressed: boolean) => void) | undefined;
  private off: (() => void) | undefined;

  constructor(readonly name: string) {}

  /** Run this tab's code, with its own storage and address. */
  run<T>(work: () => T): T {
    vi.stubGlobal("sessionStorage", storageOf("session"));
    vi.stubGlobal("localStorage", storageOf("local"));
    vi.stubGlobal("location", {
      get href() {
        return `https://site.test${current.getStore()?.path ?? "/"}`;
      },
    });
    return current.run(this, work);
  }
  here = (): Note[] => this.notes.get(this.path) ?? [];
  comments = (): Record<string, string> => Object.fromEntries(this.here().map(({ id, comment }) => [id, comment]));

  /** A full page load. */
  load(addon: NotesAddon, path = this.path, fragment?: string): void {
    this.close();
    this.path = path;
    this.run(() => (this.off = addon.setup(this.host(fragment)) ?? undefined));
  }
  close(): void {
    const { off } = this;
    this.off = this.tell = this.tellPath = this.tellGesture = this.tellDraft = undefined;
    this.waiting = [];
    this.pressing = false;
    if (off) this.run(off);
    this.panel?.close();
  }
  /** The site goes to another path without a load. */
  route(path: string): void {
    this.path = path;
    this.inTurn(() => this.run(() => this.tellPath?.()));
  }
  /** The person presses something on the page: what the add-on puts in waits until `release`, as with the real overlay. */
  hold(): void {
    this.pressing = true;
  }
  /** They let go, and this is what they changed with it. */
  release(change: Partial<NotesChange> = {}): void {
    if (change.put || change.remove) this.edit(change);
    this.pressing = false;
    this.takeWaiting();
  }
  /** The overlay takes one change of the add-on, and has a break before the next one (until `release`). */
  takeOne(): void {
    this.pressing = this.busy = true;
    this.waiting.shift()?.();
    this.busy = false;
  }
  /** How many changes of the add-on wait. */
  get held(): number {
    return this.waiting.length;
  }
  private waiting: (() => void)[] = [];
  private pressing = false;
  private busy = false;
  private inTurn(work: () => void): void {
    this.busy = true;
    work();
    this.busy = false;
    this.takeWaiting();
  }
  private takeWaiting(): void {
    if (!this.busy && !this.pressing && this.waiting.length > 0) this.inTurn(this.waiting.shift()!);
  }
  /** The person changes the notes of this page. */
  edit(change: Partial<NotesChange>): void {
    const full = { put: change.put ?? [], remove: change.remove ?? [] };
    this.merge(full);
    this.run(() => this.tell?.(full));
  }
  /** Press the add-on's button in the dock. */
  press(): void {
    this.run(() => this.button?.run());
  }
  point(at: Place | undefined, pressed = false): void {
    this.run(() => this.tellPointer?.(at, pressed));
  }
  /** The person's gesture goes on: a pen stroke on `#one`, unless `more` says otherwise. */
  draw(phase: LocalEphemeral["phase"], more: Partial<LocalEphemeral> = {}): void {
    const shapes = [{ id: "s", type: "freehand", style: { stroke: "#e5484d", strokeWidth: 3 }, points: [{ x: 1, y: 2 }, { x: 3.456, y: 4 }], closed: false }] as unknown as PeerEphemeral["shapes"];
    const entry: LocalEphemeral = { phase, kind: "draw", tool: "freehand", color: "#e5484d", noteIds: [], anchor: { selector: "#one", width: 200, height: 100 }, shapes, cursor: { x: 3, y: 4 }, ...more };
    this.run(() => this.tellGesture?.(entry));
  }
  type(draft: DraftComment | null): void {
    this.run(() => this.tellDraft?.(draft));
  }
  openPointers(tell: (at: Place | undefined, pressed: boolean) => void): Pointers {
    if (this.pointers) throw new Error(`${this.name}: the pointers of the session before are still open`);
    this.pointers = [];
    this.tellPointer = tell;
    return {
      find: (place) => (typeof place === "string" ? { x: 0, y: 0 } : undefined),
      show: (pointers) => void (this.pointers &&= pointers),
      close: () => void (this.pointers = this.tellPointer = undefined),
    };
  }
  /** Press a button in the panel, with this name in the name field if there is one. */
  pick(label: string, name?: string): void {
    const buttons = [...(this.panel?.content.querySelectorAll("button") ?? [])];
    const found = buttons.find(({ textContent }) => textContent === label);
    if (!found) throw new Error(`${this.name}: no "${label}" in the panel (${buttons.map(({ textContent }) => textContent).join(", ")})`);
    if (name !== undefined) this.panel!.content.querySelector("input")!.value = name;
    this.run(() => found.click());
  }
  /** A note from the add-on that this page cannot show, as the overlay's reader would say. */
  cannotShow = (_note: Note): boolean => false;
  /** What this page's version of the overlay makes of a note. */
  reads = (one: Note): Note => one;
  private merge({ put, remove }: NotesChange): void {
    const fresh = new Map(put.map((one) => [one.id, one]));
    const kept = this.here().filter(({ id }) => !remove.includes(id)).map((one) => fresh.get(one.id) ?? one);
    const ids = new Set(kept.map(({ id }) => id));
    this.notes.set(this.path, [...kept, ...put.filter(({ id }) => !ids.has(id))]);
  }
  private host(fragment: string | undefined): AddonHost {
    const host: AddonHost = {
      linkPayload: fragment,
      path: () => this.path,
      getNotes: () => structuredClone(this.here()),
      applyNotes: (change) => {
        const { path } = this;
        this.waiting.push(() => {
          if (this.path !== path) return;
          const { put = [], remove = [] } = this.run(() => change(structuredClone(this.here()))) ?? {};
          this.merge({ put: (put as Note[]).filter((one) => !this.cannotShow(one)).map(this.reads), remove });
        });
        this.takeWaiting();
      },
      onNotes: (listener) => void (this.tell = listener),
      onPath: (listener) => void (this.tellPath = listener),
      setMenu: () => undefined,
      setButton: (button) => void (this.button = button),
      openPanel: ({ title, content, onClose }) => {
        this.panel?.close();
        document.body.append(content);
        const panel = {
          title,
          content,
          close: () => {
            if (this.panel !== panel) return;
            this.panel = undefined;
            content.remove();
            onClose?.();
          },
        };
        return (this.panel = panel);
      },
      showOverPage: (content) => {
        this.over.add(content);
        return () => void this.over.delete(content);
      },
      notify: (message) => void this.said.push(message),
      copy: async (text) => (this.copied.push(text), true),
      onEphemeral: (listener) => void (this.tellGesture = listener),
      setPeerEphemeral: (peer, entry) => void (entry ? this.gestures.set(peer, entry) : this.gestures.delete(peer)),
      getCursorDescriptor: () => ({ viewBox: 24, hotspot: [0, 0], svg: () => "" }),
      onDraftComment: (listener) => void (this.tellDraft = listener),
      setPeerDraftComment: (peer, draft) => void (draft ? this.drafts.set(peer, draft) : this.drafts.delete(peer)),
      getViewportState: () => (this.looked++, structuredClone(this.view)),
      // (As the overlay: only what it counts among the sections of the page.)
      applySafeDisclosure: (selector, open) => {
        this.opened.push([selector, open]);
        const found = this.view.disclosures.find((one) => one.selector === selector);
        if (found) found.open = open;
        return found !== undefined;
      },
    };
    tabs.set(host, this);
    return host;
  }
}
