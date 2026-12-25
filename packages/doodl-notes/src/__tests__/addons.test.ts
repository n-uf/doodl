import { CURSORS } from "@n-uf/doodl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAddons, readDraft, readNote, readPeerEphemeral } from "../addons";
import type { AddonHost, AddonsDeps, DraftComment, LocalEphemeral, NotesChange, PeerEphemeral } from "../addons";
import { createHistory, inOrder } from "../history";
import type { Note } from "../notes";

const note = (id: string, comment = "", createdAt = "2026-12-11T10:00:00.000Z"): Note => ({
  id,
  kind: "highlight",
  comment,
  createdAt,
  viewport: { width: 800, height: 600, dpr: 1, scrollY: 0 },
  mode: "document",
  target: { selectors: [{ type: "CssSelector", value: "p" }], fingerprint: "abc", box: { x: 0, y: 0, width: 10, height: 10 } },
  shapes: [],
});

afterEach(() => void vi.unstubAllGlobals());

function setup() {
  const listeners = new Map<string, (event?: unknown) => void>();
  /** The addresses the page was given. */
  const addresses: string[] = [];
  vi.stubGlobal("window", {
    location: { href: "https://example.com/?q=1#/team#doodl-one=xyz", hash: "#/team#doodl-one=xyz" },
    history: { state: null, replaceState: (_state: unknown, _title: string, url: string) => void addresses.push(url) },
    addEventListener: (type: string, run: () => void) => listeners.set(type, run),
    removeEventListener: (type: string) => listeners.delete(type),
    setTimeout: (run: () => void) => (later ? later.push(run) : run(), 0),
  });
  let later: (() => void)[] | undefined;
  /** The pointer goes up (or this happens), and the overlay does this with it (what was dragged is put down). */
  const releaseWith = (work: () => void, type = "pointerup"): void => {
    const runs: (() => void)[] = (later = []);
    listeners.get(type)!({ buttons: 0 });
    work();
    later = undefined;
    for (const run of runs) run();
  };
  /** The path that is shown, and whether a mark is dragged. */
  const page = { path: "/", dragging: false };
  let notes: Note[] = [note("a"), note("b")];
  const merged: NotesChange[] = [];
  /** The ids of the notes the person is typing in. */
  const typing = new Set<string>();
  const panels: (() => void)[] = [];
  const deps: AddonsDeps = {
    fragment: { name: "one", payload: "xyz" },
    notes: () => notes,
    path: () => page.path,
    dragging: () => page.dragging,
    merge(change) {
      merged.push(change);
      notes = [...notes.filter(({ id }) => typing.has(id) || (!change.remove.includes(id) && !change.put.some((item) => item.id === id))), ...change.put];
      return notes.filter(({ id }) => typing.has(id) && change.remove.includes(id));
    },
    tellSite: vi.fn(),
    setButtons: vi.fn(),
    openPanel: (options) => {
      const close = vi.fn(() => options.onClose?.());
      panels.push(close);
      return { close };
    },
    showOverPage: vi.fn(() => vi.fn()),
    notify: vi.fn(),
    copy: async () => true,
    setPeerEphemeral: vi.fn(),
    setPeerDraft: vi.fn(),
    cursor: () => CURSORS.select,
    viewport: () => ({ width: 800, height: 600, dpr: 1, scrollX: 0, scrollY: 0, disclosures: [], hidden: [] }),
    disclose: vi.fn(() => true),
  };
  const addons = createAddons(deps);
  const use = (name: string) => {
    let host!: AddonHost;
    const heard: NotesChange[] = [];
    const off = addons.use({ name, setup: (given) => void ((host = given), given.onNotes((change) => heard.push(change))) });
    return { host, heard, off };
  };
  return { addons, addresses, deps, listeners, merged, page, releaseWith, typing, panels, use, set: (next: Note[]) => void (notes = next), get: () => notes };
}

describe("createAddons", () => {
  it("costs nothing without an add-on, and leaves no listener behind the last one", () => {
    const { listeners, use } = setup();
    expect(listeners.size).toBe(0);
    const one = use("one");
    expect(listeners.size).toBeGreaterThan(0);
    one.off();
    expect(listeners.size).toBe(0);
  });

  it("tells what the person changed, and only that", () => {
    const { addons, use, set, get } = setup();
    const { heard } = use("one");
    addons.changed();
    expect(heard).toEqual([]);
    const c = note("c");
    set([get()[1]!, c]);
    addons.changed();
    expect(heard).toEqual([{ put: [c], remove: ["a"] }]);
  });

  it("a change from one add-on is told to the others, not back to it", () => {
    const { use } = setup();
    const [one, two] = [use("one"), use("two")];
    one.host.applyNotes(() => ({ put: [note("c", "new")], remove: ["a", "unknown"] }));
    expect(one.heard).toEqual([]);
    expect(two.heard).toHaveLength(1);
    expect(two.heard[0]).toMatchObject({ put: [{ id: "c", comment: "new" }], remove: ["a"] });
  });

  it("leaves out notes that do not read, and does not merge nothing", () => {
    const { merged, use } = setup();
    use("one").host.applyNotes(() => ({ put: [null, "x", { id: "c" }, { ...note("d"), comment: 5 }], remove: ["unknown"] }));
    expect(merged).toEqual([]);
    expect(readNote({ ...note("d"), status: "lost" })).not.toHaveProperty("status");
  });

  it("an add-on that throws does not stop the others", () => {
    const { addons, use, set } = setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    addons.use({ name: "bad", setup: (host) => host.onNotes(() => { throw new Error("no"); }) });
    const { heard } = use("one");
    set([]);
    addons.changed();
    expect(heard).toHaveLength(1);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it("gives a link's payload to the add-on it is for, and takes one add-on per name", () => {
    const { addons, addresses, use } = setup();
    // (Another add-on leaves the address as it is: what looks like a link may be the site's own.)
    use("other").off();
    expect(addresses).toEqual([]);
    const first = use("one");
    expect(first.host.linkPayload).toBe("xyz");
    expect(addresses).toEqual(["https://example.com/?q=1#/team"]);
    // (Once: not again when it is taken off and put on again.)
    first.off();
    expect(use("one").host.linkPayload).toBeUndefined();
    expect(use("two").host.linkPayload).toBeUndefined();
    const again = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const off = addons.use({ name: "one", setup: again });
    expect(again).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    // (What the second caller is given does not take the first one's add-on off: its name is still taken.)
    off();
    addons.use({ name: "one", setup: again });
    expect(again).not.toHaveBeenCalled();
    warn.mockRestore();
    addons.use({ name: "three", setup: (host) => host.setMenu([{ label: "still here", run: again }]) });
    expect(addons.menu()).toHaveLength(1);
    expect(() => addons.use({ name: "No Name", setup: again })).toThrow(/add-on name/);
  });

  it("an add-on that fails in its setup leaves nothing behind, and can be tried again", async () => {
    const { addons, listeners } = setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const run = vi.fn();
    addons.use({ name: "bad", setup: (host) => { host.setMenu([{ label: "x", run }]); throw new Error("no"); } });
    expect(addons.menu()).toEqual([]);
    expect(listeners.size).toBe(0);
    addons.use({ name: "bad", setup: run });
    expect(run).toHaveBeenCalledOnce();
    // (An async one that fails later is told in the console, and is no unhandled rejection of the site's.)
    addons.use({ name: "late", setup: (async () => { throw new Error("later"); }) as never });
    await Promise.resolve();
    await Promise.resolve();
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it("puts in one note for an id that comes twice, the last one", () => {
    const { merged, use } = setup();
    use("one").host.applyNotes(() => ({ put: [note("c", "first"), note("c", "last")] }));
    expect(merged[0]!.put.map(({ comment }) => comment)).toEqual(["last"]);
  });

  it("tells the add-on that took a note away when it stayed, because the person types in it", () => {
    const { get, typing, use } = setup();
    const { host, heard } = use("one");
    typing.add("a");
    host.applyNotes(() => ({ remove: ["a", "b"] }));
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ put: [{ id: "a" }], remove: [] });
    // (A copy, like everything it is given.)
    heard[0]!.put[0]!.comment = "spoiled";
    expect(get()[0]!.comment).not.toBe("spoiled");
  });

  it("works with notes the site put a function on", () => {
    const { addons, set, use } = setup();
    const { host, heard } = use("one");
    set([{ ...note("a", "new"), open: () => undefined } as Note, note("b")]);
    addons.changed();
    expect(heard[0]!.put.map(({ comment }) => comment)).toEqual(["new"]);
    expect(host.getNotes()).toHaveLength(2);
    const change = vi.fn(() => ({}));
    host.applyNotes(change);
    expect(change).toHaveBeenCalledOnce();
  });

  it("waits also when the mark is dragged by a press that began with another button", () => {
    const { listeners, page, releaseWith, use } = setup();
    const { host } = use("one");
    const change = vi.fn(() => ({}));
    listeners.get("pointerdown")!({ button: 2 });
    page.dragging = true;
    host.applyNotes(change);
    expect(change).not.toHaveBeenCalled();
    releaseWith(() => void (page.dragging = false));
    expect(change).toHaveBeenCalledOnce();
  });

  it("does not tell of a note that is the same in another object", () => {
    const { addons, use, set, get } = setup();
    const { heard } = use("one");
    set([{ ...get()[0]!, color: "#ff0000" }, { ...get()[1]! }]);
    addons.changed();
    expect(heard[0]!.put.map(({ id }) => id)).toEqual(["a"]);
  });

  it("a press of another button does not hold anything back", () => {
    const { listeners, use } = setup();
    const { host } = use("one");
    const change = vi.fn(() => ({}));
    listeners.get("pointerdown")!({ button: 2 });
    host.applyNotes(change);
    expect(change).toHaveBeenCalledOnce();
  });

  it("waits for the press under way, and then starts from the notes as the person left them", () => {
    const { listeners, merged, use, set } = setup();
    const { host } = use("one");
    listeners.get("pointerdown")!({ button: 0 });
    host.applyNotes(([first]) => ({ put: [{ ...first!, color: "#00aa00" }] }));
    expect(merged).toEqual([]);
    set([note("a", "typed meanwhile"), note("b")]);
    listeners.get("pointerup")!();
    expect(merged).toHaveLength(1);
    expect(merged[0]!.put).toMatchObject([{ id: "a", comment: "typed meanwhile", color: "#00aa00" }]);
  });

  it("makes the changes in order, each once and from what the one before put in, also when one of them fails", () => {
    const { listeners, use } = setup();
    const { host } = use("one");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const seen: string[][] = [];
    const see = (notes: Note[]): void => void seen.push(notes.map(({ id }) => id));
    listeners.get("pointerdown")!({ button: 0 });
    host.applyNotes((notes) => (see(notes), { put: [note("c")] }));
    host.applyNotes(() => {
      throw new Error("no");
    });
    host.applyNotes((notes) => (see(notes), {}));
    listeners.get("pointerup")!();
    expect(seen).toEqual([["a", "b"], ["a", "b", "c"]]);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it("a call made when the release is told of comes after those that wait", () => {
    const { addons, listeners, merged, releaseWith, set, use } = setup();
    const { host } = use("one");
    host.onNotes(() => host.applyNotes(() => ({ put: [note("z", "answer")] })));
    listeners.get("pointerdown")!({ button: 0 });
    for (const id of ["c", "d"]) host.applyNotes(() => ({ put: [note(id)] }));
    releaseWith(() => {
      set([note("a", "moved"), note("b")]);
      addons.changed();
      host.applyNotes(() => ({ put: [note("y")] }));
      // (Not in the middle of it: the overlay may not be done with the drop.)
      expect(merged).toEqual([]);
    });
    expect(merged.map(({ put }) => put[0]!.id)).toEqual(["c", "d", "z", "y"]);
  });

  it("a call made inside another goes in after it", () => {
    const { merged, use } = setup();
    const { host } = use("one");
    const inner = vi.fn(() => ({ put: [note("a", "second")] }));
    host.applyNotes(() => {
      host.applyNotes(inner);
      expect(inner).not.toHaveBeenCalled();
      return { put: [note("a", "first")] };
    });
    expect(merged.map(({ put }) => put[0]!.comment)).toEqual(["first", "second"]);
    expect(inner).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: "a", comment: "first" })]));
  });

  it("everyone hears of a change before they hear of the answer to it", () => {
    const { use } = setup();
    const one = use("one");
    const two = use("two");
    const three = use("three");
    two.host.onNotes(({ put }) => {
      if (put[0]?.comment === "question") two.host.applyNotes(() => ({ put: [note("a", "answer")] }));
    });
    one.host.applyNotes(() => ({ put: [note("a", "question")] }));
    expect(three.heard.map(({ put }) => put[0]!.comment)).toEqual(["question", "answer"]);
  });

  it("everyone hears of another path before they hear of its notes", () => {
    const { addons, page, use } = setup();
    const heard: string[] = [];
    const [one, two] = [use("one").host, use("two").host];
    one.onPath(() => one.applyNotes(() => ({ put: [note("c")] })));
    two.onPath(() => heard.push("path"));
    two.onNotes(() => heard.push("notes"));
    page.path = "/other";
    addons.pathChanged();
    expect(heard).toEqual(["path", "notes"]);
  });

  it("a call that waits is dropped when the page went to another path: those are other notes", () => {
    const { addons, listeners, merged, page, use } = setup();
    const { host } = use("one");
    const change = vi.fn(() => ({ put: [note("c")] }));
    const there = vi.fn(() => ({}));
    listeners.get("pointerdown")!({ button: 0 });
    host.applyNotes(change);
    page.path = "/other";
    addons.pathChanged();
    host.applyNotes(there);
    listeners.get("pointerup")!();
    expect(change).not.toHaveBeenCalled();
    expect(merged).toEqual([]);
    expect(there).toHaveBeenCalledOnce();
  });

  it("gives copies: a note that is changed in place is not changed here, and the next add-on hears what was said", () => {
    const { addons, get, merged, set, use } = setup();
    const spoil = (notes: readonly Note[]): void => notes.forEach((one) => Object.assign(one, { comment: "spoiled", target: undefined }));
    const { host } = use("one");
    const two = use("two");
    const before = structuredClone(get());
    host.applyNotes((notes) => void spoil(notes) as undefined);
    spoil(host.getNotes());
    expect(get()).toEqual(before);
    host.onNotes(({ put }) => spoil(put));
    set([note("a", "new"), note("b")]);
    addons.changed();
    expect(get()[0]!.comment).toBe("new");
    expect(two.heard.at(-1)!.put[0]!.comment).toBe("new");
    // (One that is changed in place and returned is a change like any other.)
    host.applyNotes((notes) => (Object.assign(notes[1]!, { comment: "theirs" }), { put: notes }));
    expect(merged.at(-1)!.put.map(({ id, comment }) => [id, comment])).toEqual([["b", "theirs"]]);
  });

  it("leaves out the notes that are the same as they were, whatever the order of their fields", () => {
    const { merged, set, use } = setup();
    const { host } = use("one");
    host.applyNotes((notes) => ({ put: notes }));
    host.applyNotes((notes) => ({ put: notes.map((one) => Object.fromEntries(Object.entries(one).reverse())) }));
    // (What only this page says of a note is not part of it.)
    set([{ ...note("a"), status: "lost" } as Note, note("b")]);
    host.applyNotes((notes) => ({ put: notes }));
    expect(merged).toEqual([]);
    host.applyNotes((notes) => ({ put: notes.map((one) => (one.id === "b" ? { ...one, color: "#00aa00" } : one)) }));
    expect(merged.map(({ put }) => put.map(({ id }) => id))).toEqual([["b"]]);
  });

  it("takes nothing for no change, and says so when it is given a promise", async () => {
    const { merged, use } = setup();
    const { host } = use("one");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const nothing of [undefined, null, {}, { put: null, remove: null }]) host.applyNotes(() => nothing as undefined);
    expect(error).not.toHaveBeenCalled();
    const after = vi.fn(() => ({}));
    host.applyNotes((async () => ({ put: [note("c")] })) as never);
    host.applyNotes((async () => Promise.reject(new Error("the network"))) as never);
    host.applyNotes(after);
    await Promise.resolve();
    expect(error).toHaveBeenCalledTimes(2);
    expect(String(error.mock.calls[0]![1])).toContain("returned a promise");
    expect(merged).toEqual([]);
    expect(after).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it("a window that loses the focus is a release, but not while a mark is dragged", () => {
    const { listeners, page, releaseWith, use } = setup();
    const { host } = use("one");
    const change = vi.fn(() => ({}));
    const press = (dragging: boolean): void => {
      page.dragging = dragging;
      listeners.get("pointerdown")!({ button: 0 });
      host.applyNotes(change);
    };
    press(true);
    listeners.get("blur")!();
    expect(change).not.toHaveBeenCalled();
    releaseWith(() => void (page.dragging = false), "pointermove");
    expect(change).toHaveBeenCalledOnce();
    press(false);
    listeners.get("blur")!();
    expect(change).toHaveBeenCalledTimes(2);
    // (The browser takes the pointer for a scroll: the drag ends with that, and nothing more is told.)
    press(true);
    releaseWith(() => void (page.dragging = false), "pointercancel");
    expect(change).toHaveBeenCalledTimes(3);
  });

  it("does nothing for an add-on that is off, also with what waited", () => {
    const { listeners, merged, use } = setup();
    const { host, off } = use("one");
    const change = vi.fn(() => ({ put: [note("c")] }));
    listeners.get("pointerdown")!({ button: 0 });
    host.applyNotes(change);
    off();
    listeners.get("pointerup")?.();
    host.applyNotes(change);
    expect(change).not.toHaveBeenCalled();
    expect(merged).toEqual([]);
  });

  it("goes on when a release was never told: the pointer moves with no button down", () => {
    const { listeners, use } = setup();
    const { host } = use("one");
    const change = vi.fn(() => ({}));
    expect(listeners.has("pointermove")).toBe(false);
    listeners.get("pointerdown")!({ button: 0 });
    host.applyNotes(change);
    listeners.get("pointermove")!({ buttons: 1 });
    expect(change).not.toHaveBeenCalled();
    listeners.get("pointermove")!({ buttons: 0 });
    expect(change).toHaveBeenCalledOnce();
    expect(listeners.has("pointermove")).toBe(false);
  });
});

it("the site is told of an add-on's change after the add-ons are", () => {
  const { deps, use } = setup();
  const one = use("one");
  const two = use("two");
  const tellSite = vi.mocked(deps.tellSite).mockImplementation(() => expect(two.heard).toHaveLength(1));
  one.host.applyNotes(() => ({ put: [note("c")] }));
  expect(tellSite).toHaveBeenCalledOnce();
});

describe("readNote", () => {
  const style = { stroke: "#000", strokeWidth: 2 };
  const drawing = (shape: object): unknown => ({ ...note("d"), kind: "drawing", shapes: [{ id: "s", style, ...shape }] });

  it("takes the marks the overlay draws", () => {
    for (const shape of [
      { type: "rect", x: 0, y: 0, width: 10, height: 10 },
      { type: "ellipse", cx: 5, cy: 5, rx: 5, ry: 5 },
      { type: "freehand", points: [{ x: 0, y: 0 }, { x: 4, y: 9 }] },
      { type: "polygon", points: [{ x: 0, y: 0 }, { x: 4, y: 9 }, { x: 1, y: 1 }] },
    ]) expect(readNote(drawing(shape)), JSON.stringify(shape)).toBeDefined();
  });

  it("refuses marks that cannot be drawn", () => {
    for (const shape of [
      { type: "freehand" },
      { type: "freehand", points: null },
      { type: "freehand", points: [] },
      { type: "freehand", points: [{ x: 0, y: "1" }] },
      { type: "polygon", points: [null] },
      { type: "rect", x: 0, y: 0, width: 10 },
      { type: "rect", x: 0, y: 0, width: null, height: 1 },
      { type: "rect", x: 1.7e308, y: 0, width: 1.7e308, height: 1 },
      { type: "ellipse", cx: 0, cy: 0, rx: "5", ry: 5 },
      { type: "rect", x: 0, y: 0, width: 1, height: 1, style: { strokeWidth: "wide" } },
      { type: "star", points: [{ x: 0, y: 0 }] },
      { type: "__proto__" },
    ]) expect(readNote(drawing(shape)), JSON.stringify(shape)).toBeUndefined();
  });

  it("refuses a note that is too long", () => {
    const points = Array.from({ length: 20_000 }, (_, i) => ({ x: i, y: i }));
    expect(readNote(drawing({ type: "freehand", points }))).toBeUndefined();
  });
});

describe("what an add-on shows", () => {
  it("goes with it: the button and the panel that is still open", () => {
    const { deps, panels, use } = setup();
    const { host, off } = use("one");
    host.setButton({ label: "Live", run: () => undefined });
    expect(deps.setButtons).toHaveBeenLastCalledWith([expect.objectContaining({ name: "one", label: "Live" })]);
    const onClose = vi.fn();
    host.openPanel({ title: "First", content: {} as HTMLElement, onClose }).close();
    host.openPanel({ title: "Second", content: {} as HTMLElement });
    off();
    expect(onClose).toHaveBeenCalledOnce();
    expect(panels[0]).toHaveBeenCalledOnce();
    expect(panels[1]).toHaveBeenCalledOnce();
    expect(deps.setButtons).toHaveBeenLastCalledWith([]);
  });
});

describe("live, through createAddons", () => {
  const gesture = (fields: Partial<LocalEphemeral> = {}): LocalEphemeral => ({
    phase: "move",
    kind: "draw",
    tool: "rect",
    color: "#30a46c",
    noteIds: [],
    anchor: { selector: "p", width: 100, height: 50 },
    shapes: [{ id: "s", type: "rect", x: 1, y: 2, width: 3, height: 4, style: { stroke: "#30a46c", strokeWidth: 3 } } as never],
    cursor: { x: 4, y: 6 },
    ...fields,
  });

  it("tells the person's gestures to those who watch, each a copy, and works nothing out for nobody", () => {
    const { addons, use } = setup();
    const [one, two] = [use("one"), use("two")];
    expect(addons.watched).toBe(false);
    const heard: LocalEphemeral[] = [];
    one.host.onEphemeral((entry) => (entry.tool = "changed"));
    two.host.onEphemeral((entry) => heard.push(entry));
    expect(addons.watched).toBe(true);
    addons.gesture(gesture());
    expect(heard).toEqual([gesture()]);
    two.off();
    addons.gesture(gesture());
    expect(heard).toHaveLength(1);
  });

  it("tells what is typed, and once that it ended; nothing for another note's end", () => {
    const { addons, use } = setup();
    const heard: (DraftComment | null)[] = [];
    addons.typing("a", "nobody listens");
    use("one").host.onDraftComment((draft) => heard.push(draft));
    addons.typing("a", undefined);
    addons.typing("a", "h");
    addons.typing("b", undefined);
    addons.typing("a", "hi");
    addons.typing("a", undefined);
    addons.typing("a", undefined);
    expect(heard).toEqual([{ noteId: "a", text: "h" }, { noteId: "a", text: "hi" }, null]);
  });

  it("what is shown for a person goes when they are done, when it does not read, and with the add-on", () => {
    const { deps, use } = setup();
    const { host, off } = use("one");
    const { phase: _phase, ...entry } = gesture();
    const key = JSON.stringify(["one", "cy"]);
    const shown = vi.mocked(deps.setPeerEphemeral);
    host.setPeerEphemeral("cy", null);
    expect(shown).not.toHaveBeenCalled();
    host.setPeerEphemeral("cy", gesture());
    expect(shown).toHaveBeenLastCalledWith(key, entry);
    host.setPeerEphemeral("cy", { ...entry, anchor: null } as never);
    expect(shown).toHaveBeenLastCalledWith(key, undefined);
    host.setPeerEphemeral("cy", entry);
    host.setPeerDraftComment("cy", { noteId: "a", text: "hi" });
    off();
    expect(shown).toHaveBeenLastCalledWith(key, undefined);
    expect(deps.setPeerDraft).toHaveBeenLastCalledWith(key, undefined);
    shown.mockClear();
    host.setPeerEphemeral("cy", entry);
    expect(shown).not.toHaveBeenCalled();
    expect([host.applySafeDisclosure("#d", true), vi.mocked(deps.disclose).mock.calls]).toEqual([false, []]);
  });

  it("reads a gesture from another browser with care", () => {
    const { phase: _phase, ...entry } = gesture();
    expect(readPeerEphemeral(entry)).toEqual(entry);
    // (An empty stroke is a pointer alone; with neither there is nothing to show.)
    expect(readPeerEphemeral({ ...entry, shapes: [] })).toBeDefined();
    const { cursor: _cursor, ...still } = entry;
    const bad: unknown[] = [
      null,
      7,
      { ...still, shapes: [] },
      { ...entry, shapes: "none" },
      { ...entry, shapes: [null] },
      { ...entry, shapes: [{ id: "s", type: "rect", x: "1", y: 0, width: 1, height: 1, style: {} }] },
      { ...entry, anchor: { selector: 5, width: 1, height: 1 } },
      { ...entry, anchor: { selector: "p".repeat(2000), width: 1, height: 1 } },
      { ...entry, anchor: { selector: "", width: 1, height: 1 } },
      ...[0, -1, "5", [5], true, null, Infinity, NaN].flatMap((size) => [{ ...entry, anchor: { selector: "p", width: size, height: 1 } }, { ...entry, anchor: { selector: "p", width: 1, height: size } }]),
      { ...entry, label: "x".repeat(200_000) },
    ];
    for (const raw of bad) expect(readPeerEphemeral(raw), JSON.stringify(raw)?.slice(0, 80)).toBeUndefined();
    const odd = readPeerEphemeral({ ...entry, kind: "?", color: "red;background:url(x)", noteIds: ["a", 5], label: "n".repeat(99), extra: 1 }) as PeerEphemeral;
    expect(odd).toMatchObject({ kind: "draw", noteIds: ["a"], label: "n".repeat(40) });
    expect(odd.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(odd).not.toHaveProperty("extra");
  });

  it("reads a draft from another browser with care", () => {
    expect(readDraft({ noteId: "a", text: "hi", author: " Cy ", color: "#30a46c" })).toEqual({ noteId: "a", text: "hi", author: "Cy", color: "#30a46c" });
    expect(readDraft({ noteId: "a", text: "x".repeat(9000) })).toMatchObject({ text: "x".repeat(2000), author: "Someone" });
    for (const raw of [undefined, null, 7, "a", { noteId: 1, text: "a" }, { noteId: "a" }]) expect(readDraft(raw)).toBeUndefined();
    // Only its own fields count, not what it inherits.
    expect(readDraft(Object.create({ noteId: "a", text: "hi" }))).toBeUndefined();
    expect(readDraft(Object.assign(Object.create({ author: "Cy", color: "#30a46c" }) as object, { noteId: "a", text: "hi" }))).toMatchObject({ author: "Someone", color: "#687076" });
  });
});

describe("history.rebase", () => {
  const ids = (list: readonly Note[]) => list.map(({ id }) => id).join("");
  it("undoing one's own step leaves what others did meanwhile", () => {
    const [a, b] = [note("a", "", "2026-12-11T10:00:00.000Z"), note("b", "", "2026-12-11T10:02:00.000Z")];
    const history = createHistory();
    history.record({ label: "add note 2", before: [a], after: [a, b] });
    const theirs = note("x", "", "2026-12-11T10:01:00.000Z");
    const changed = { ...a, comment: "theirs" };
    history.rebase([theirs, changed], [], new Set(["a", "b"]));
    const step = history.undo()!;
    expect(ids(step.before)).toBe("ax");
    expect(step.before[0]).toBe(changed);
    expect(ids(step.after)).toBe("axb");
  });

  it("a step whose note is gone, or was changed over, is no step", () => {
    const [a, b] = [note("a"), note("b")];
    const history = createHistory();
    history.record({ label: "add note 2", before: [a], after: [a, b] });
    history.record({ label: "edit comment of note 1", before: [a, b], after: [{ ...a, comment: "mine" }, b] });
    history.rebase([{ ...a, comment: "theirs" }], ["b"], new Set(["a", "b"]));
    expect(history.peekUndo()).toBeUndefined();
  });

  it("undoing someone else's text brings one's own back, with what else they changed since, and the steps before it have it too", () => {
    const [a, b] = [note("a", "mine"), note("b")];
    const history = createHistory();
    const texts = (list: readonly Note[]) => list.map(({ id, comment }) => `${id}:${comment}`).join(" ");
    const elsewhere = (next: Note): void => history.rebase([next], [], new Set(["a", "b"]));
    history.record({ label: "delete note 2", before: [a, b], after: [a] });
    const theirs = { ...a, comment: "theirs" };
    elsewhere(theirs);
    history.record({ label: "replace your text of note 1", before: [a], after: [theirs], edit: "a", theirs: true });
    elsewhere({ ...theirs, comment: "theirs, more" });
    elsewhere({ ...theirs, comment: "theirs, more", color: "#00aa00" });
    // (Typed over, and put back: the step is the same one.)
    history.retext("a", "theirs, more", "both");
    const step = history.undo()!;
    expect(texts(step.before)).toBe("a:mine");
    expect(step.before[0]!.color).toBe("#00aa00");
    expect(texts(step.after)).toBe("a:both");
    expect(texts(history.undo()!.before)).toBe("a:mine b:");
    expect(texts(history.redo()!.after)).toBe("a:mine");
    // Theirs comes again: there is nothing left to redo.
    elsewhere(theirs);
    expect(history.peekRedo()).toBeUndefined();
  });

  it("puts notes in by the time they were made", () => {
    const at = (id: string, minute: number) => note(id, "", `2026-12-11T10:0${minute}:00.000Z`);
    expect(ids(inOrder([at("a", 1), at("c", 3)], [at("d", 4), at("b", 2), at("z", 3)]))).toBe("abczd");
  });
});
