import type { Note } from "@n-uf/doodl-notes";
import { describe, expect, it } from "vitest";
import { MAX_AHEAD, MAX_ENTRIES, MAX_NOTE_CHARS, MAX_TOTAL_CHARS, createSync, readEntries } from "../sync";
import type { Entry } from "../sync";

const note = (id: string, comment: string): Note => ({ id, comment, createdAt: "2026-12-11T00:00:00.000Z" }) as Note;
/** Through the wire, as it arrives. */
const wire = (entries: readonly Entry[]): Entry[] => readEntries(JSON.parse(JSON.stringify(entries)));
const texts = (of: ReturnType<typeof createSync>) =>
  Object.fromEntries(of.all().map((entry) => [entry.id, entry.note?.comment ?? null]).sort());

describe("createSync", () => {
  it("two changes at the same moment end the same in both browsers", () => {
    const [a, b] = [createSync("a"), createSync("b")];
    b.remote(wire(a.local({ put: [note("n", "first")], remove: [] })));
    const fromA = wire(a.local({ put: [note("n", "by a")], remove: [] }));
    const fromB = wire(b.local({ put: [note("n", "by b")], remove: [] }));
    expect(a.remote(fromB).put).toHaveLength(1);
    expect(b.remote(fromA).put).toHaveLength(0);
    expect(texts(a)).toEqual({ n: "by b" });
    expect(texts(b)).toEqual(texts(a));
  });

  it("a change made after seeing another wins, and a late or repeated one changes nothing", () => {
    const [a, b] = [createSync("z"), createSync("b")];
    const old = wire(a.local({ put: [note("n", "old")], remove: [] }));
    b.remote(old);
    const fresh = wire(b.local({ put: [note("n", "new")], remove: [] }));
    expect(a.remote(fresh).put[0]?.comment).toBe("new");
    expect(a.remote(fresh).put).toHaveLength(0);
    expect(b.remote(old).put).toHaveLength(0);
  });

  it("a deleted note does not come back with an older version", () => {
    const [a, b] = [createSync("a"), createSync("b")];
    const made = wire(a.local({ put: [note("n", "x")], remove: [] }));
    b.remote(made);
    const gone = wire(b.local({ put: [], remove: ["n"] }));
    expect(a.remote(gone)).toEqual({ put: [], remove: ["n"] });
    expect(a.remote(made)).toEqual({ put: [], remove: [] });
  });

  it("a note that was not shared is not told of when it is deleted, and cannot be deleted by others", () => {
    const a = createSync("a");
    expect(a.local({ put: [], remove: ["mine"] })).toEqual([]);
    expect(a.remote(wire([{ id: "mine", clock: [9, "b"], note: null }]))).toEqual({ put: [], remove: [] });
  });

  it("random changes in any order, with repeats, end the same everywhere", () => {
    let seed = 7;
    const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const all = ["a", "b", "c"].map((name) => createSync(name));
    const sent: Entry[][] = [];
    for (let step = 0; step < 300; step++) {
      const who = all[next(3)]!;
      const id = `n${next(6)}`;
      sent.push(wire(who.local(next(4) ? { put: [note(id, `c${step}`)], remove: [] } : { put: [], remove: [id] })));
      const some = sent[next(sent.length)]!;
      all[next(3)]!.remote(some);
    }
    for (const one of all) for (const entries of [...sent].sort(() => next(3) - 1)) one.remote(entries);
    expect(texts(all[1]!)).toEqual(texts(all[0]!));
    expect(texts(all[2]!)).toEqual(texts(all[0]!));
  });

  it("two versions with the same clock end as one, whatever the order of their fields", () => {
    const entry = (it: object): Entry => ({ id: "n", clock: [3, "x"], note: it as Note });
    const [one, two] = [entry({ id: "n", comment: "one", color: "#1" }), entry({ id: "n", comment: "two" })];
    const [a, b] = [createSync("a", [one]), createSync("b", [two])];
    a.remote(wire([two]));
    b.remote(wire([one]));
    expect(texts(a)).toEqual(texts(b));
    const same = createSync("c", [one]);
    expect(same.remote(wire([entry({ color: "#1", comment: "one", id: "n" })]))).toEqual({ put: [], remove: [] });
  });

  it("a message that counts far ahead does not stop everyone's later changes", () => {
    const [a, b] = [createSync("a"), createSync("b")];
    const bad: Entry[] = [{ id: "n", clock: [2 ** 40, "bad"], note: note("n", "bad") }, { id: "m", clock: [MAX_AHEAD + 1, "bad"], note: null }];
    expect(a.remote(wire(bad))).toEqual({ put: [], remove: [] });
    expect(b.remote(wire(a.local({ put: [note("n", "good")], remove: [] }))).put[0]?.comment).toBe("good");
  });

  it("made-up deletions leave room for notes, and the other way round", () => {
    const a = createSync("a");
    const many = (name: string, of: (id: string) => Note | null): Entry[] =>
      Array.from({ length: MAX_ENTRIES + 10 }, (_, i) => ({ id: `${name}${i}`, clock: [1, "b"], note: of(`${name}${i}`) }));
    a.remote(many("gone", () => null));
    expect(a.remote(wire([{ id: "n", clock: [1, "b"], note: note("n", "x") }])).put).toHaveLength(1);
    a.remote(many("note", (id) => note(id, "")));
    expect(a.all()).toHaveLength(MAX_ENTRIES * 2);
    // (A note that is there can still be deleted.)
    expect(a.remote(wire([{ id: "n", clock: [2, "b"], note: null }])).remove).toEqual(["n"]);
  });

  it("several versions of a note in one message are one change, the last one", () => {
    const at = (count: number, it: Note | null): Entry => ({ id: "n", clock: [count, "b"], note: it });
    const a = createSync("a");
    expect(a.remote(wire([at(1, note("n", "1")), at(3, note("n", "3")), at(2, note("n", "2"))])).put.map(({ comment }) => comment)).toEqual(["3"]);
    expect(a.remote(wire([at(4, note("n", "4")), at(5, null)]))).toEqual({ put: [], remove: ["n"] });
    expect(a.remote(wire([at(6, note("n", "6")), at(7, null)]))).toEqual({ put: [], remove: [] });
  });

  it("browsers that lost each other are the same again after they meet", () => {
    const [a, b, c] = [createSync("a"), createSync("b"), createSync("c")];
    const first = wire(a.local({ put: [note("n", "first"), note("m", "m")], remove: [] }));
    b.remote(first);
    c.remote(first);
    // (c hears nothing of these two.)
    b.remote(wire(a.local({ put: [note("n", "missed")], remove: [] })));
    a.remote(wire(b.local({ put: [note("new", "missed too")], remove: ["m"] })));
    c.local({ put: [note("c", "by c")], remove: [] });
    const [toC, fromC] = [wire(a.all()), wire(c.all())];
    c.remote(toC);
    a.remote(fromC);
    expect(texts(c)).toEqual({ n: "missed", m: null, new: "missed too", c: "by c" });
    expect(texts(a)).toEqual(texts(c));
  });

  it("goes on counting after a reload", () => {
    const a = createSync("a");
    a.local({ put: [note("n", "1")], remove: [] });
    a.local({ put: [note("n", "2")], remove: [] });
    const again = createSync("a2", wire(a.all()));
    expect(a.remote(wire(again.local({ put: [note("n", "3")], remove: [] }))).put[0]?.comment).toBe("3");
  });
});

describe("how much is taken in", () => {
  const big = (id: string, chars = MAX_NOTE_CHARS - 200): Entry => ({ id, clock: [1, "x"], note: note(id, "x".repeat(chars)) });
  const size = (of: ReturnType<typeof createSync>): number => JSON.stringify(of.all()).length;

  it("no note the page would not show for its size, and no more than one message can carry", () => {
    expect(wire([big("huge", MAX_NOTE_CHARS)])).toEqual([]);
    const a = createSync("a");
    for (let at = 0; at < 100; at++) a.remote(wire([big(`n${at}`)]));
    expect(size(a)).toBeLessThan(MAX_TOTAL_CHARS * 1.01);
    expect(a.all().length).toBeGreaterThan(20);
    // Full: a note gets smaller, and then there is room for another.
    expect(a.remote(wire([big("more")])).put).toEqual([]);
    a.remote(wire([{ id: "n0", clock: [2, "x"], note: null }]));
    expect(a.remote(wire([big("more")])).put).toHaveLength(1);
  });

  it("what the page did not take in is not passed on", () => {
    const a = createSync("a");
    const mine = note("had", "mine");
    a.remote(wire([{ id: "had", clock: [1, "x"], note: mine }]));
    const { put } = a.remote(wire([{ id: "had", clock: [2, "x"], note: note("had", "cannot be drawn") }, { id: "new", clock: [1, "x"], note: note("new", "nor can this") }]));
    a.refused(put[0]!, mine);
    a.refused(put[1]!, undefined);
    expect(texts(a)).toEqual({ had: "mine" });
  });

  it("a note that was changed or deleted before it was known to be refused keeps that", () => {
    const a = createSync("a");
    const { put } = a.remote(wire([{ id: "one", clock: [1, "x"], note: note("one", "1") }, { id: "two", clock: [1, "x"], note: note("two", "2") }]));
    a.local({ put: [note("one", "mine")], remove: ["two"] });
    for (const one of put) a.refused(one, undefined);
    expect(a.all().map(({ id, note }) => [id, note?.comment])).toEqual([["one", "mine"], ["two", undefined]]);
  });
});

describe("readEntries", () => {
  it("leaves out what is not an entry", () => {
    const good = { id: "n", clock: [1, "a"], note: { id: "n" } };
    const bad = [null, 1, {}, { ...good, clock: [0, "a"] }, { ...good, clock: [2 ** 50, "a"] }, { ...good, clock: "1a" }, { ...good, note: "x" }, { ...good, note: { id: "other" } }, { ...good, id: "" }];
    expect(readEntries([...bad, good])).toHaveLength(1);
    expect(readEntries("x")).toEqual([]);
  });
});
