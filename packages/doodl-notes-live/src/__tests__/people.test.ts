import type { Note } from "@n-uf/doodl-notes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetKeys, readInvite, recall, remember, writeInvite } from "../memory";
import { MAX_NAME_CHARS, PEOPLE_COLORS, cleanName, initials, namesOf, pickColor, pickName, readPerson } from "../people";
import type { Person } from "../people";

const person = (id: string, over: Partial<Person> = {}): Person => ({ id, name: id, color: 0, host: false, since: 1, away: false, ...over });

describe("a name", () => {
  it("is one line, with nothing that hides or turns text, and not too long", () => {
    expect(cleanName("  Ann \n‮ Lee​ ")).toBe("Ann Lee");
    expect([...cleanName("é😀".repeat(100))]).toHaveLength(MAX_NAME_CHARS);
    expect(cleanName({})).toBe("");
    for (const blank of ["ㅤ", "⠀⠀", "ᅟᅠ", "​"]) expect(cleanName(blank)).toBe("");
    expect(cleanName(`a${"́".repeat(50)}b`)).toBe(`a${"́".repeat(3)}b`);
  });
  it("gives one or two letters", () => {
    expect(["Ann", "ann van lee", "Élise", "😀 x", ""].map(initials)).toEqual(["A", "AL", "É", "😀X", "?"]);
  });
  it("two people with one name are told apart, the one met later by a number, whatever they say", () => {
    const people = [person("a", { name: "Ann", since: 5 }), person("b", { name: "ANN", since: 0 }), person("c", { name: "Bob" })];
    expect([...namesOf(people).values()]).toEqual(["Ann", "ANN 2", "Bob"]);
  });
  it("Host is the host's", () => {
    expect([...namesOf([person("a", { name: "Host", host: true }), person("b", { name: "host" })]).values()]).toEqual(["Host", "Guest"]);
  });
});

describe("readPerson", () => {
  it("takes a person from a message, and nothing else", () => {
    expect(readPerson({ ...person("a"), color: 99, name: " ", host: true, extra: 1 })).toEqual({ ...person("a"), name: "Guest", host: false });
    for (const bad of [null, 1, {}, { ...person("a"), id: "" }, { ...person("a"), since: "1" }]) expect(readPerson(bad)).toBeUndefined();
  });
});

describe("pickName", () => {
  const named = (name: string, since = 1) => person(name, { name, since });
  it("a guest without a name gets the lowest free number", () => {
    expect(pickName(named("Guest", 9), [named("Ann")])).toBe("Guest 1");
    expect(pickName(named("Guest", 9), [named("Guest 1"), named("Guest 3")])).toBe("Guest 2");
  });
  it("keeps it when others leave, and gives way to who was there before", () => {
    expect(pickName(named("Guest 2", 5), [])).toBe("Guest 2");
    expect(pickName(named("Guest 1", 5), [{ ...named("Guest 1", 4), id: "x" }])).toBe("Guest 2");
    expect(pickName(named("Guest 1", 5), [{ ...named("Guest 1", 6), id: "x" }])).toBe("Guest 1");
  });
  it("leaves a name of one's own alone", () => {
    for (const name of ["Ann", "Host", "Guest of honour"]) expect(pickName(named(name, 5), [{ ...named(name), id: "x" }])).toBe(name);
  });
});

describe("pickColor", () => {
  it("the one who came later gives way", () => {
    const [first, second] = [person("a", { since: 1 }), person("b", { since: 2 })];
    expect(pickColor(first, [second])).toBe(0);
    expect(pickColor(second, [first])).toBe(1);
  });
  it("keeps a shared colour when all are taken", () => {
    const others = PEOPLE_COLORS.map((_, color) => person(`p${color}`, { color }));
    expect(pickColor(person("z", { since: 9 }), others)).toBe(0);
  });
});

const room = { id: "A".repeat(22), key: "b".repeat(43) };

describe("an invitation", () => {
  it("carries who sends it, in any script", () => {
    for (const from of ["", "Ann", "Оля 😀"]) expect(readInvite(writeInvite(room, from))).toEqual({ key: room, from });
  });
  it("is not read unless the whole key is there", () => {
    for (const bad of [undefined, "", room.id, `${room.id}.`, `${room.id}.${room.key}x`, `${room.id}.${room.key.slice(1)}`]) expect(readInvite(bad)).toBeUndefined();
    expect(readInvite(`${room.id}.${room.key}.%%`)).toBeUndefined();
  });
});

describe("what is remembered", () => {
  const note = (id: string, comment: string) => ({ id, comment, box: { x: 1, y: 2 } }) as unknown as Note;
  const store = (): Storage => {
    const kept = new Map<string, string>();
    return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, text: string) => void kept.set(key, text), removeItem: (key: string) => void kept.delete(key) } as unknown as Storage;
  };
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", store());
    vi.stubGlobal("localStorage", store());
  });
  afterEach(() => void vi.unstubAllGlobals());
  const me = { id: "me", name: "Me", color: 3, host: true, since: 7 };
  const page = "https://site.test/";

  it("finds the same notes unchanged, whatever the order of their fields", () => {
    const entries = [{ id: "a", clock: [1, "x"] as const, note: note("a", "one") }, { id: "b", clock: [2, "x"] as const, note: null }];
    remember({ key: room, path: "/", page, me, copies: [], entries }, [note("a", "one")]);
    const back = recall([{ box: { y: 2, x: 1 }, comment: "one", id: "a" } as unknown as Note])!;
    expect(back).toMatchObject({ key: room, path: "/", page, me, changed: [] });
    expect(back.entries.map(({ id, clock, note: kept }) => [id, clock[0], kept === null])).toEqual([["a", 1, false], ["b", 2, true]]);
  });

  it("says which were changed outside the session, and drops those that are lost", () => {
    const entries = ["a", "b", "c"].map((id) => ({ id, clock: [1, "x"] as const, note: note(id, "one") }));
    remember({ key: room, path: "/", page, me, copies: ["a", "lost"], entries }, [note("a", "one"), note("b", "one"), note("c", "one")]);
    const back = recall([note("a", "two"), note("c", "one")], room)!;
    expect(back.copies).toEqual(["a"]);
    expect(back.changed.map(({ id }) => id)).toEqual(["a"]);
    // (The clock of "a" is not the clock of what "a" says now.)
    expect(back.entries.map(({ id }) => id)).toEqual(["c"]);
  });

  it("leaving is for the tab: the site still knows who the person was", () => {
    const other = { ...room, id: "C".repeat(22) };
    remember({ key: room, path: "/", page, me, secret: "s", copies: [], entries: [] }, []);
    expect(recall([], other)).toBeUndefined();
    forgetKeys(other);
    expect(recall([], room)?.secret).toBe("s");
    // (Another tab, which does not have the host's key, leaves it to the one that has.)
    remember({ key: room, path: "/", page, me, copies: [], entries: [] }, []);
    forgetKeys(room);
    expect(recall([], room)?.secret).toBe("s");
    forgetKeys(room, "s");
    expect(recall([])).toBeUndefined();
    expect(recall([], room)).toMatchObject({ key: room, me: { id: "me" } });
    expect(recall([], room)?.secret).toBeUndefined();
  });
});
