/**
 * Pages with the live add-on on them and a made-up network between them, for the tests of what a session does over
 * reloads, other paths and lost connections. One `Tab` is one browser tab: its storage and its notes outlive a load.
 */

import type { AddonHost, AddonMenuItem, Note, NotesAddon, NotesChange } from "@n-uf/doodl-notes";
import { vi } from "vitest";
import type { Connect, RoomEvents } from "../room";

export const note = (id: string, comment = ""): Note => ({ id, comment, createdAt: "2026-12-11T00:00:00.000Z" }) as Note;

/** A room per key. `cut` takes a tab's connection away; `heal` gives it back, and everyone meets again. */
export class Network {
  private rooms = new Map<string, Map<string, RoomEvents>>();
  private cuts = new Set<string>();
  /** Every connection that was asked for. */
  asked = 0;

  private meets = (a: string, b: string): boolean => a !== b && !this.cuts.has(a) && !this.cuts.has(b);

  connect(name: string): Connect {
    return (key, events) => {
      this.asked++;
      const room = this.rooms.get(key.id) ?? new Map<string, RoomEvents>();
      this.rooms.set(key.id, room);
      const met = [...room].filter(([other]) => this.meets(name, other));
      room.set(name, events);
      queueMicrotask(() => {
        for (const [other, theirs] of met) {
          if (room.get(name) !== events) return;
          theirs.joined(name);
          events.joined(other);
        }
      });
      return {
        send: (data, to) => {
          const text = JSON.stringify(data);
          for (const [other, theirs] of room) if (this.meets(name, other) && (to === undefined || to === other)) theirs.message(JSON.parse(text), name);
        },
        leave: () => {
          if (room.get(name) !== events) return;
          room.delete(name);
          for (const [other, theirs] of room) if (this.meets(name, other)) theirs.left(name);
        },
      };
    };
  }
  /** Someone in a session who is not one of the tabs sends this to everyone. */
  inject(data: unknown): void {
    for (const room of this.rooms.values()) for (const events of room.values()) events.message(JSON.parse(JSON.stringify(data)), "stranger");
  }
  cut(name: string): void {
    for (const room of this.rooms.values()) {
      const mine = room.get(name);
      if (mine) for (const [other, theirs] of room) if (this.meets(name, other)) (theirs.left(name), mine.left(other));
    }
    this.cuts.add(name);
  }
  heal(name: string): void {
    this.cuts.delete(name);
    for (const room of this.rooms.values()) {
      const mine = room.get(name);
      if (mine) for (const [other, theirs] of room) if (this.meets(name, other)) (theirs.joined(name), mine.joined(other));
    }
  }
}

/** The storage of the tab whose code runs now (`sessionStorage` is per tab, and these tabs share one test). */
let current: Tab | undefined;
const storageOf = (which: "session" | "local") => ({
  getItem: (key: string) => current?.[which].get(key) ?? null,
  setItem: (key: string, value: string) => void current?.[which].set(key, value),
  removeItem: (key: string) => void current?.[which].delete(key),
});

export class Tab {
  session = new Map<string, string>();
  local = new Map<string, string>();
  /** The notes of each path, as the page's storage has them. */
  notes = new Map<string, Note[]>();
  path = "/a";
  menu: readonly AddonMenuItem[] = [];
  said: string[] = [];
  copied: string[] = [];
  private tell: ((change: NotesChange) => void) | undefined;
  private tellPath: (() => void) | undefined;
  private off: (() => void) | undefined;

  constructor(readonly name: string) {}

  /** Run this tab's code, with its own storage and address. */
  run<T>(work: () => T): T {
    const before = current;
    current = this;
    vi.stubGlobal("sessionStorage", storageOf("session"));
    vi.stubGlobal("localStorage", storageOf("local"));
    vi.stubGlobal("location", { href: `https://site.test${this.path}` });
    try {
      return work();
    } finally {
      current = before;
    }
  }
  here = (): Note[] => this.notes.get(this.path) ?? [];
  comments = (): Record<string, string> => Object.fromEntries(this.here().map(({ id, comment }) => [id, comment]));

  /** A full page load. */
  load(addon: NotesAddon, path = this.path, fragment?: string): void {
    this.close();
    this.path = path;
    this.menu = [];
    this.run(() => (this.off = addon.setup(this.host(fragment)) ?? undefined));
  }
  close(): void {
    const { off } = this;
    this.off = this.tell = this.tellPath = undefined;
    if (off) this.run(off);
  }
  /** The site goes to another path without a load. */
  route(path: string): void {
    this.path = path;
    this.run(() => this.tellPath?.());
  }
  /** The person changes the notes of this page. */
  edit(change: Partial<NotesChange>): void {
    const full = { put: change.put ?? [], remove: change.remove ?? [] };
    this.merge(full);
    this.run(() => this.tell?.(full));
  }
  pick(label: string): void {
    const item = this.menu.find((one) => one.label === label);
    if (!item) throw new Error(`${this.name}: no "${label}" in the menu (${this.menu.map((one) => one.label).join(", ")})`);
    this.run(item.run);
  }
  private merge({ put, remove }: NotesChange): void {
    const fresh = new Map(put.map((one) => [one.id, one]));
    const kept = this.here().filter(({ id }) => !remove.includes(id)).map((one) => fresh.get(one.id) ?? one);
    const ids = new Set(kept.map(({ id }) => id));
    this.notes.set(this.path, [...kept, ...put.filter(({ id }) => !ids.has(id))]);
  }
  private host(fragment: string | undefined): AddonHost {
    return {
      fragment,
      path: () => this.path,
      getNotes: () => [...this.here()],
      applyNotes: ({ put = [], remove = [] }) => this.merge({ put: put as Note[], remove }),
      onNotes: (listener) => void (this.tell = listener),
      onPath: (listener) => void (this.tellPath = listener),
      whenQuiet: (work) => this.run(work),
      setMenu: (items) => void (this.menu = items),
      setChip: () => undefined,
      notify: (message) => void this.said.push(message),
      copy: async (text) => (this.copied.push(text), true),
    };
  }
}
