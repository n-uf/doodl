import { describe, expect, it } from "vitest";
import { createHistory } from "../history";
import type { Note } from "../notes";
import { loadNotes, saveNotes, withoutStatus } from "../storage";
import { mergeNotes, same, sync } from "../sync";
import type { Outcome, Saved, Tab, Tombs } from "../sync";
import { parseNotes, serializeNotes } from "../notes";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** A note with just what a merge reads: an id, its fields and a mark. */
const note = (id: string, over: Record<string, unknown> = {}): Note =>
  ({ id, kind: "box", comment: `c-${id}`, createdAt: "2026-01-01T00:00:00.000Z", shapes: [{ id: `s-${id}`, x: 1 }], target: { box: { x: 0, y: 0 } }, ...over }) as unknown as Note;
const ids = (list: readonly Note[]): string[] => list.map((item) => item.id);
const comments = (list: readonly Note[]): string[] => list.map((item) => item.comment);

describe("merging a page's notes of three versions (base, stored, mine)", () => {
  it("1: the same note on both sides stays as it is", () => {
    const x = note("a");
    expect(mergeNotes([note("a")], [x], [{ ...x }])).toEqual([x]);
  });

  it("2: a note not touched here takes what was stored: a change, a new note, a deletion", () => {
    const base = [note("a"), note("b")];
    expect(comments(mergeNotes(base, [note("a", { comment: "new" }), note("b")], base))).toEqual(["new", "c-b"]);
    expect(ids(mergeNotes(base, [...base, note("c")], base))).toEqual(["a", "b", "c"]);
    expect(ids(mergeNotes(base, [note("a")], base))).toEqual(["a"]);
  });

  it("3: a note not touched in storage keeps what is here: a change, a new note, a deletion", () => {
    const base = [note("a"), note("b")];
    expect(comments(mergeNotes(base, base, [note("a", { comment: "mine" }), note("b")]))).toEqual(["mine", "c-b"]);
    expect(ids(mergeNotes(base, base, [...base, note("c")]))).toEqual(["a", "b", "c"]);
    expect(ids(mergeNotes(base, base, [note("a")]))).toEqual(["a"]);
  });

  it("4: a note changed on both sides takes field by field: a comment here and a mark or colour there both stay", () => {
    const b = note("a");
    const stored = note("a", { color: "#112233", shapes: [{ id: "s-a", x: 50, style: { stroke: "#112233" } }], target: { box: { x: 9, y: 9 } } });
    const mine = note("a", { comment: "typed here" });
    const merged = mergeNotes([b], [stored], [mine])[0] as unknown as Record<string, unknown>;
    expect(merged.comment).toBe("typed here");
    expect(merged.color).toBe("#112233");
    expect(merged.shapes).toEqual(stored.shapes);
    expect(merged.target).toEqual(stored.target);
    // And the other way round.
    const back = mergeNotes([b], [mine], [stored])[0] as unknown as Record<string, unknown>;
    expect(back.comment).toBe("typed here");
    expect(back.color).toBe("#112233");
  });

  it("4: the pin and the text's place are fields of their own; the mark, its colour and its place are one", () => {
    const b = note("a");
    const merged = mergeNotes([b], [note("a", { pin: { dx: 3, dy: 4 } })], [note("a", { label: { dx: 1, dy: 2, scale: 2 } })])[0] as unknown as Record<string, unknown>;
    expect(merged.pin).toEqual({ dx: 3, dy: 4 });
    expect(merged.label).toEqual({ dx: 1, dy: 2, scale: 2 });
    // A colour here and a move there: one of them (this tab's), never a mark of one with the colour of the other.
    const colour = note("a", { color: "#aa0000", shapes: [{ id: "s-a", x: 1, style: { stroke: "#aa0000" } }] });
    const moved = note("a", { shapes: [{ id: "s-a", x: 80 }], target: { box: { x: 80, y: 0 } } });
    expect(mergeNotes([b], [moved], [colour])[0]).toEqual(colour);
    expect(mergeNotes([b], [colour], [moved])[0]).toEqual(moved);
  });

  it("4: the same field changed on both sides is this tab's", () => {
    const b = note("a");
    expect(comments(mergeNotes([b], [note("a", { comment: "there" })], [note("a", { comment: "here" })]))).toEqual(["here"]);
  });

  it("5: changed on one side and deleted on the other is kept as changed", () => {
    const b = note("a");
    expect(comments(mergeNotes([b], [], [note("a", { comment: "changed here" })]))).toEqual(["changed here"]);
    expect(comments(mergeNotes([b], [note("a", { comment: "changed there" })], []))).toEqual(["changed there"]);
  });

  it("deleted on one side and untouched on the other stays deleted, whichever side", () => {
    const b = note("a");
    expect(mergeNotes([b], [], [b])).toEqual([]);
    expect(mergeNotes([b], [b], [])).toEqual([]);
  });

  it("puts what is only here at its place in this tab's list, or last", () => {
    const base = [note("a"), note("b"), note("c")];
    // A note deleted here is undone: it goes back where it was.
    expect(ids(mergeNotes([note("b"), note("c")], [note("b"), note("c")], base))).toEqual(["a", "b", "c"]);
    // New notes sit at their place in this tab's list, or last when the stored list is shorter.
    expect(ids(mergeNotes([], [note("x")], [note("n1"), note("n2")]))).toEqual(["n1", "n2", "x"]);
    expect(ids(mergeNotes([note("a")], [note("a"), note("x")], [note("a"), note("n")]))).toEqual(["a", "n", "x"]);
  });

  it("a note that storage lacks without a deletion on record is kept (`lost`), and one that was deleted is not", () => {
    const b = [note("a"), note("b")];
    expect(ids(mergeNotes(b, [note("a")], b, (id) => id === "b"))).toEqual(["a", "b"]);
    expect(ids(mergeNotes(b, [note("a")], b))).toEqual(["a"]);
  });

  it("compares a note whose field is a hostile value (a note of a newer kind may hold anything)", () => {
    const hostile = note("h", { kind: "sticker", comment: { toString: 1 } });
    expect(() => same(hostile)).not.toThrow();
    expect(ids(mergeNotes([hostile], [hostile], [hostile]))).toEqual(["h"]);
  });

  it("is the same for a key order that differs", () => {
    const a = note("a");
    const reordered = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(a).reverse()))) as Note;
    expect(same(a)).toBe(same(reordered));
    expect(mergeNotes([a], [reordered], [a])).toEqual([reordered]);
  });
});

/** A storage that tabs share: what is written is text; a read may be one write older (a stale read). */
class Store {
  now: string | undefined;
  before: string | undefined;
  writes = 0;
  full = false;
  read(stale = false): { notes: Note[]; deleted?: Tombs } | undefined {
    const text = stale ? this.before : this.now;
    if (text === undefined) return undefined;
    const value = JSON.parse(text);
    return { notes: value.notes, ...(value.deleted ? { deleted: value.deleted } : {}) };
  }
  write(saved: Saved): boolean {
    if (this.full) return false;
    this.before = this.now;
    this.now = JSON.stringify({ notes: saved.notes, deleted: saved.deleted });
    this.writes++;
    return true;
  }
  /** What a tab of an older doodl-notes writes: no list, and no merge. */
  overwrite(notes: Note[]): void {
    this.before = this.now;
    this.now = JSON.stringify({ notes });
  }
}

/** A tab as the overlay keeps it: the notes shown, the base, the history of what was done here. */
class Page implements Tab {
  base: Note[] = [];
  notes: Note[] = [];
  revived: Tombs = {};
  busy = false;
  history = createHistory();
  later = false;
  constructor(
    readonly store: Store,
    readonly clock: { t: number },
  ) {}
  /** The save that waits (`save`) or a pull: what the overlay's `reconcile` does with `sync`. */
  go(save: boolean, stale = false): Outcome | undefined {
    const read = this.store.read(stale);
    if (!read && !save) return undefined;
    const done = sync(this, read, save, !this.busy, this.clock.t, 1000, (saved) => this.store.write(saved));
    if (done.base) this.base = [...done.base];
    if (done.show) this.notes = [...done.show];
    this.later = !!done.later;
    return done;
  }
  private step(label: string, before: Note[]): void {
    this.history.record({ label, before, after: [...this.notes] });
  }
  add(item: Note): void {
    const before = [...this.notes];
    this.notes.push(item);
    this.step("add", before);
  }
  change(id: string, over: Record<string, unknown>): void {
    const before = [...this.notes];
    this.notes = this.notes.map((item) => (item.id === id ? ({ ...item, ...over } as Note) : item));
    this.step("change", before);
  }
  remove(id: string): void {
    const before = [...this.notes];
    this.notes = this.notes.filter((item) => item.id !== id);
    this.step("delete", before);
  }
  /** As the overlay's `restore`: only what the step did, and the notes undone back into the page are revived. */
  private restore(next: Note[]): void {
    for (const item of next) if (!this.notes.some((now) => now.id === item.id)) this.revived[item.id] = this.clock.t;
    this.notes = next;
  }
  undo(): void {
    const step = this.history.undo();
    if (step) this.restore(mergeNotes(step.after, this.notes, step.before));
  }
  redo(): void {
    const step = this.history.redo();
    if (step) this.restore(mergeNotes(step.before, this.notes, step.after));
  }
}

const open = (count = 2) => {
  const store = new Store();
  const clock = { t: 1000 };
  const pages = Array.from({ length: count }, () => new Page(store, clock));
  return { store, clock, pages, tick: () => (clock.t += 10) };
};

describe("tabs and storage", () => {
  it("a note added in one tab, changed in another and deleted in a third ends the same, whatever the order of saves", () => {
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2], [1, 2, 0]]) {
      const { store, pages, tick } = open(3);
      const [one, two, three] = pages as [Page, Page, Page];
      one.add(note("a"));
      one.add(note("b"));
      one.go(true);
      two.go(false);
      three.go(false);
      expect(ids(two.notes)).toEqual(["a", "b"]);
      one.add(note("c"));
      two.change("a", { comment: "changed in two" });
      three.remove("b");
      tick();
      for (const at of order) pages[at]!.go(true);
      for (let round = 0; round < 2; round++) for (const page of pages) page.go(false);
      const text = JSON.parse(store.now!);
      expect(ids(text.notes), `order ${order}`).toEqual(["a", "c"]);
      expect(comments(text.notes)).toEqual(["changed in two", "c-c"]);
      for (const page of pages) expect(same(page.notes), `order ${order}`).toBe(same(text.notes));
    }
  });

  it("a deletion stays a deletion: a tab that did not touch the note does not bring it back", () => {
    const { store, pages, tick } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.go(true);
    two.go(false);
    one.remove("a");
    tick();
    one.go(true);
    two.go(true);
    expect(JSON.parse(store.now!).notes).toEqual([]);
    expect(two.notes).toEqual([]);
    expect(Object.keys(JSON.parse(store.now!).deleted)).toEqual(["a"]);
  });

  it("a note changed here and deleted there is kept, and comes off the list of deleted notes", () => {
    const { store, pages, tick } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.go(true);
    two.go(false);
    one.remove("a");
    two.change("a", { comment: "still wanted" });
    tick();
    one.go(true);
    two.go(true);
    const text = JSON.parse(store.now!);
    expect(comments(text.notes)).toEqual(["still wanted"]);
    expect(text.deleted).toEqual({});
    one.go(false);
    expect(comments(one.notes)).toEqual(["still wanted"]);
  });

  it("the list of deleted notes survives a page with no notes left, and is as long as the page's limit", () => {
    const { store, pages } = open(1);
    const [one] = pages as [Page];
    for (let i = 0; i < 5; i++) one.add(note(`n${i}`));
    one.go(true);
    for (let i = 0; i < 5; i++) one.remove(`n${i}`);
    one.go(true);
    const text = JSON.parse(store.now!);
    expect(text.notes).toEqual([]);
    expect(Object.keys(text.deleted).sort()).toEqual(["n0", "n1", "n2", "n3", "n4"]);
    // Cut at the front: the oldest go first.
    const done = sync({ base: [], notes: [], revived: {} }, { notes: [], deleted: { a: 1, b: 2, c: 3 } }, true, true, 9, 2, () => true);
    expect(done.base).toEqual([]);
    const seen: Saved[] = [];
    sync({ base: [note("d")], notes: [], revived: {} }, { notes: [note("d")], deleted: { a: 1, b: 2, c: 3 } }, true, true, 9, 3, (saved) => !!seen.push(saved));
    expect(Object.keys(seen[0]!.deleted)).toEqual(["b", "c", "d"]);
  });

  it("a note a stale read lost is kept and written back, and the other tab takes it in", () => {
    const { store, pages, tick } = open(2);
    const [one, two] = pages as [Page, Page];
    one.go(true);
    two.go(false);
    one.add(note("a"));
    one.go(true);
    // The second tab reads the state from before the first one's write, and writes over it.
    two.add(note("b"));
    tick();
    two.go(true, true);
    expect(ids(JSON.parse(store.now!).notes)).toEqual(["b"]);
    one.go(false);
    expect(ids(one.notes)).toEqual(["a", "b"]);
    expect(ids(JSON.parse(store.now!).notes)).toEqual(["a", "b"]);
    two.go(false);
    expect(ids(two.notes)).toEqual(["a", "b"]);
  });

  it("a note undone back into the page is alive again: an older copy of the list of deleted notes does not delete it", () => {
    const { store, pages, tick } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.go(true);
    two.go(false);
    one.remove("a");
    tick();
    one.go(true);
    // The deletion is on the list. Undo brings the note back and saves it.
    tick();
    one.undo();
    one.go(true);
    expect(ids(JSON.parse(store.now!).notes)).toEqual(["a"]);
    expect(JSON.parse(store.now!).deleted).toEqual({});
    // The second tab saves from a read that is one write old (the list says "a" is deleted, the note is gone).
    tick();
    two.add(note("z"));
    two.go(true, true);
    expect(ids(JSON.parse(store.now!).notes)).not.toContain("a");
    // The first tab does not take that for a deletion: it keeps the note and writes it back.
    one.go(false);
    expect(ids(one.notes)).toContain("a");
    expect(ids(JSON.parse(store.now!).notes)).toContain("a");
    two.go(false);
    expect(ids(two.notes)).toContain("a");
  });

  it("nothing is written when nothing differs, and taking something in does not make the tab save", () => {
    const { store, pages } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.go(true);
    const writes = store.writes;
    one.go(true);
    one.go(false);
    two.go(false);
    two.go(false);
    one.go(false);
    expect(store.writes).toBe(writes);
    expect(ids(two.notes)).toEqual(["a"]);
  });

  it("a tab that is busy writes (merged) but shows what came in later, and a text typed there is never replaced", () => {
    const { store, pages, tick } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.go(true);
    two.go(false);
    two.busy = true;
    two.change("a", { comment: "typing…" });
    one.add(note("b"));
    one.change("a", { pin: { dx: 1, dy: 1 } });
    tick();
    one.go(true);
    // The busy tab saves in the middle of typing: the other tab's work is in storage still, and the typed text is added.
    two.go(true);
    const text = JSON.parse(store.now!);
    expect(ids(text.notes)).toEqual(["a", "b"]);
    expect(text.notes[0].comment).toBe("typing…");
    expect(text.notes[0].pin).toEqual({ dx: 1, dy: 1 });
    // It shows nothing new while busy, and asks again.
    expect(ids(two.notes)).toEqual(["a"]);
    expect(two.later).toBe(true);
    two.busy = false;
    two.go(false);
    expect(ids(two.notes)).toEqual(["a", "b"]);
    expect(two.notes[0]!.comment).toBe("typing…");
  });

  it("typing in a note the other tab deleted: the typed text wins", () => {
    const { store, pages, tick } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.go(true);
    two.go(false);
    one.remove("a");
    tick();
    one.go(true);
    two.busy = true;
    two.change("a", { comment: "my words" });
    two.go(true);
    expect(comments(JSON.parse(store.now!).notes)).toEqual(["my words"]);
    two.busy = false;
    one.go(false);
    expect(comments(one.notes)).toEqual(["my words"]);
  });

  it("undo undoes only what was done in this tab", () => {
    const { pages, tick } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.go(true);
    two.go(false);
    one.add(note("b"));
    two.add(note("c"));
    tick();
    one.go(true);
    two.go(true);
    one.go(false);
    expect(ids(one.notes).sort()).toEqual(["a", "b", "c"]);
    // Undo takes this tab's note away (the last thing done here) and leaves the other tab's.
    one.undo();
    expect(ids(one.notes).sort()).toEqual(["a", "c"]);
    one.redo();
    expect(ids(one.notes).sort()).toEqual(["a", "b", "c"]);
    // And an undo of a note's change does not take the other tab's change of the same note away.
    one.change("a", { comment: "from one" });
    two.go(false);
    two.change("a", { pin: { dx: 9, dy: 9 } });
    tick();
    one.go(true);
    two.go(true);
    one.go(false);
    one.undo();
    expect(one.notes.find((item) => item.id === "a")).toMatchObject({ comment: "c-a", pin: { dx: 9, dy: 9 } });
  });

  it("undo of a delete puts the note back where it was, the first one too", () => {
    const { pages } = open(1);
    const [one] = pages as [Page];
    for (const id of ["a", "b", "c"]) one.add(note(id));
    one.remove("a");
    one.undo();
    expect(ids(one.notes)).toEqual(["a", "b", "c"]);
    one.remove("b");
    one.undo();
    expect(ids(one.notes)).toEqual(["a", "b", "c"]);
  });

  it("storage cleared: the tab keeps its notes, and writes them with its next save", () => {
    const { store, pages } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.go(true);
    two.go(false);
    store.now = undefined;
    one.go(false);
    two.go(false);
    expect(ids(one.notes)).toEqual(["a"]);
    expect(ids(two.notes)).toEqual(["a"]);
    one.add(note("b"));
    one.go(true);
    expect(ids(JSON.parse(store.now!).notes)).toEqual(["a", "b"]);
  });

  it("a full storage fails the save and leaves the base where it was", () => {
    const { store, pages } = open(1);
    const [one] = pages as [Page];
    one.add(note("a"));
    store.full = true;
    const baseBefore = one.base;
    expect(one.go(true)?.failed).toBe(true);
    expect(one.base).toBe(baseBefore);
    store.full = false;
    one.go(true);
    expect(ids(JSON.parse(store.now!).notes)).toEqual(["a"]);
  });

  it("a file of an older doodl-notes (no list of deleted notes) wipes no notes: what it lacks is kept and written back, with the list", () => {
    const { store, pages } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a"));
    one.add(note("b"));
    one.go(true);
    two.go(false);
    // An older tab overwrites: it did not know "b", and wrote no list.
    store.overwrite([note("a")]);
    one.go(false);
    expect(ids(one.notes)).toEqual(["a", "b"]);
    expect(ids(JSON.parse(store.now!).notes)).toEqual(["a", "b"]);
    expect(JSON.parse(store.now!).deleted).toEqual({});
    two.go(false);
    expect(ids(two.notes)).toEqual(["a", "b"]);
    // A file with no list that has everything is not written (no write for the list alone).
    store.overwrite([note("a"), note("b")]);
    const writes = store.writes;
    one.go(false);
    two.go(false);
    expect(store.writes).toBe(writes);
  });

  it("while a box is open, what this tab saved is not taken for the other tab's work: removed words and deleted notes stay gone", () => {
    const { store, pages, tick } = open(2);
    const [one, two] = pages as [Page, Page];
    one.add(note("a", { comment: "one" }));
    one.add(note("b"));
    one.go(true);
    two.go(false);
    // Tab one has a box open; tab two adds a note, so there is always something that waits. Tab one types, and saves.
    one.busy = true;
    two.add(note("c"));
    tick();
    two.go(true);
    one.go(false);
    expect(one.later).toBe(true);
    one.change("a", { comment: "one SECRET" });
    tick();
    one.go(true);
    expect(one.later).toBe(true);
    // The words are taken out again, and the other note deleted, while the box is still open.
    one.change("a", { comment: "one" });
    one.remove("b");
    tick();
    one.go(true);
    expect(JSON.parse(store.now!).notes.map((n: Note) => `${n.id}:${n.comment}`)).toEqual(["a:one", "c:c-c"]);
    one.busy = false;
    one.go(false);
    two.go(false);
    expect(one.notes.map((n) => `${n.id}:${n.comment}`)).toEqual(["a:one", "c:c-c"]);
    expect(two.notes.map((n) => `${n.id}:${n.comment}`)).toEqual(["a:one", "c:c-c"]);
  });
});

/** A small deterministic random generator. */
const random = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

describe("tabs that change at random, with stale reads", () => {
  for (const stale of [false, true]) {
    it(`two or three tabs end the same everywhere, lose no note that was not deleted, and keep what was undone (${stale ? "with" : "without"} stale reads)`, () => {
      for (let seed = 1; seed <= 100; seed++) {
        const next = random(seed * 7919);
        const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
        const { store, pages, clock } = open(2 + (seed % 2));
        let counter = 0;
        // What the run did, in the order of the operations: per note, the last thing anyone did to it.
        const deleters = new Map<string, Set<number>>();
        const gone = (id: string, tab: number) => deleters.set(id, (deleters.get(id) ?? new Set<number>()).add(tab));
        const lastOp = new Map<string, string>();
        for (let step = 0; step < 60; step++) {
          clock.t += 1 + Math.floor(next() * 5);
          const page = pick(pages);
          const live = page.notes;
          const me = pages.indexOf(page);
          const roll = next();
          if (roll < 0.2 || live.length === 0) {
            const id = `n${++counter}`;
            page.add(note(id));
            lastOp.set(id, "add");
          } else if (roll < 0.35) {
            const target = pick(live);
            page.change(target.id, pick([{ comment: `t${step}` }, { color: `#0000${step % 10}0` }, { pin: { dx: step, dy: 1 } }]));
            lastOp.set(target.id, "change");
          } else if (roll < 0.5) {
            const target = pick(live);
            page.remove(target.id);
            gone(target.id, me);
            lastOp.set(target.id, "delete");
          } else if (roll < 0.6) {
            const before = new Set(page.notes.map((item) => item.id));
            page.undo();
            for (const item of page.notes) if (!before.has(item.id)) lastOp.set(item.id, `revive${me}`);
            for (const id of before) {
              if (page.notes.some((item) => item.id === id)) continue;
              lastOp.set(id, "delete");
              gone(id, me);
            }
          } else if (roll < 0.66) {
            const before = new Set(page.notes.map((item) => item.id));
            page.redo();
            for (const item of page.notes) if (!before.has(item.id)) lastOp.set(item.id, `revive${me}`);
            for (const id of before) {
              if (page.notes.some((item) => item.id === id)) continue;
              lastOp.set(id, "delete");
              gone(id, me);
            }
          } else if (roll < 0.75) {
            page.busy = !page.busy;
          } else {
            // A save or a pull, from a read that is one write old now and then.
            page.go(next() < 0.5, stale && next() < 0.35);
          }
        }
        // The end: nobody is busy, every tab saves, then pulls, until nothing moves (reads are fresh now).
        for (const page of pages) page.busy = false;
        for (let round = 0; round < 6; round++) for (const page of pages) page.go(round === 0 || next() < 0.3);
        for (let round = 0; round < 3; round++) for (const page of pages) page.go(false);
        const text = store.now === undefined ? { notes: [] } : JSON.parse(store.now);
        const here = `seed ${seed}`;
        for (const page of pages) expect(same(page.notes), `${here}: a tab differs from storage`).toBe(same(text.notes));
        expect(new Set(ids(text.notes)).size, `${here}: a note twice`).toBe(text.notes.length);
        // A note nobody ever deleted is there.
        for (const [id, op] of lastOp) {
          if (!deleters.has(id)) expect(ids(text.notes), `${here}: ${id} was lost`).toContain(id);
          // A note undone back into the page, which no other tab deleted, is there, whatever older copies of the list said.
          // (Another tab's deletion of an untouched note is as good as the undo: both are what a person did.)
          const only = [...(deleters.get(id) ?? [])].every((tab) => op === `revive${tab}`);
          if (op.startsWith("revive") && only) expect(ids(text.notes), `${here}: ${id} was undone back and lost`).toContain(id);
        }
      }
    }, 30_000);
  }
});

describe("tabs that each touch their own notes only, and are busy at random times", () => {
  it("every note ends as the tab that touched it left it, in storage and in every tab, deletions and undone deletions included", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const next = random(seed * 104729);
      const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
      const { store, pages, clock } = open(2 + (seed % 2));
      let counter = 0;
      // Each note is named for its tab, and only that tab adds, changes, deletes, undoes or redoes it.
      const mine = (page: Page) => `t${pages.indexOf(page)}n`;
      const owned = new Set<string>();
      const left = new Map<string, string | undefined>();
      const settle = (page: Page) => {
        for (const id of owned) if (id.startsWith(mine(page))) left.set(id, same(page.notes.find((item) => item.id === id)));
      };
      for (let step = 0; step < 80; step++) {
        clock.t += 1 + Math.floor(next() * 5);
        const page = pick(pages);
        const own = page.notes.filter((item) => item.id.startsWith(mine(page)));
        const roll = next();
        if (roll < 0.15 || own.length === 0) {
          const id = `${mine(page)}${++counter}`;
          owned.add(id);
          page.add(note(id));
        } else if (roll < 0.3) {
          page.change(pick(own).id, pick([{ comment: `t${step}` }, { color: `#0000${step % 10}0` }, { pin: { dx: step, dy: 1 } }]));
        } else if (roll < 0.42) {
          page.remove(pick(own).id);
        } else if (roll < 0.5) {
          page.undo();
        } else if (roll < 0.56) {
          page.redo();
        } else if (roll < 0.7) {
          page.busy = !page.busy;
        } else {
          page.go(next() < 0.6);
        }
        settle(page);
      }
      for (const page of pages) page.busy = false;
      for (let round = 0; round < 4; round++) for (const page of pages) page.go(round === 0 || next() < 0.3);
      for (let round = 0; round < 3; round++) for (const page of pages) page.go(false);
      const stored = store.now === undefined ? [] : (JSON.parse(store.now).notes as Note[]);
      for (const page of pages) expect(same(page.notes), `seed ${seed}: a tab differs from storage`).toBe(same(stored));
      for (const [id, state] of left) expect(same(stored.find((item) => item.id === id)), `seed ${seed}: ${id}`).toBe(state);
    }
  }, 60_000);
});

describe("what is stored", () => {
  const fixture = readFileSync(join(__dirname, "fixtures", "example-notes.json"), "utf8");
  const fakeWindow = () => {
    const data = new Map<string, string>();
    return { win: { localStorage: { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) } } as unknown as Window, data };
  };

  it("reads back a note exactly as it was saved, so that 'the same note' is the same", () => {
    const { win } = fakeWindow();
    const doc = parseNotes(fixture);
    expect(saveNotes(win, "/p", doc)).toBe(true);
    const loaded = loadNotes(win, "/p");
    expect(loaded.kind).toBe("ok");
    if (loaded.kind !== "ok") return;
    const saved = withoutStatus(doc.notes);
    expect(loaded.document.notes.map((item) => same(item))).toEqual(saved.map((item) => same(item)));
    expect(loaded.document.notes.map((item) => JSON.stringify(item))).toEqual(saved.map((item) => JSON.stringify(item)));
    // (Written with no list: read as a file of an older doodl-notes.)
    expect(loaded.deleted).toBeUndefined();
  });

  it("keeps the list of deleted notes next to the notes, reads it back, and has it in no export", () => {
    const { win, data } = fakeWindow();
    const doc = parseNotes(fixture);
    saveNotes(win, "/p", doc, { gone: 5 });
    expect(JSON.parse(data.get("doodl-notes:notes:/p")!).deleted).toEqual({ gone: 5 });
    const loaded = loadNotes(win, "/p");
    expect(loaded.kind === "ok" && loaded.deleted).toEqual({ gone: 5 });
    expect(loaded.kind === "ok" && "deleted" in loaded.document).toBe(false);
    // What the person exports is the document, which never has it.
    expect(serializeNotes(loaded.kind === "ok" ? loaded.document : doc)).not.toMatch(/"deleted"/);
  });

  it("saves a page with no notes left when it has a list of deleted ones", () => {
    const { win, data } = fakeWindow();
    const doc = parseNotes(fixture);
    saveNotes(win, "/p", { ...doc, notes: [] }, { a: 1 });
    expect(JSON.parse(data.get("doodl-notes:notes:/p")!)).toMatchObject({ notes: [], deleted: { a: 1 } });
    expect(loadNotes(win, "/p").kind).toBe("ok");
  });
});
