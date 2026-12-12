import { describe, expect, it, vi } from "vitest";
import { createAddons, readNote } from "../addons";
import type { AddonHost, AddonsDeps, NotesChange } from "../addons";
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

function setup() {
  const listeners = new Map<string, (event?: unknown) => void>();
  /** The addresses the page was given. */
  const addresses: string[] = [];
  const win = {
    location: { href: "https://example.com/?q=1#/team#doodl-one=xyz", hash: "#/team#doodl-one=xyz" },
    history: { state: null, replaceState: (_state: unknown, _title: string, url: string) => void addresses.push(url) },
    addEventListener: (type: string, run: () => void) => listeners.set(type, run),
    removeEventListener: (type: string) => listeners.delete(type),
    setTimeout: (run: () => void) => (run(), 0),
  } as unknown as Window;
  let notes: Note[] = [note("a"), note("b")];
  const merged: NotesChange[] = [];
  /** The ids of the notes the person is typing in. */
  const typing = new Set<string>();
  const panels: (() => void)[] = [];
  const deps: AddonsDeps = {
    win,
    fragment: { name: "one", payload: "xyz" },
    notes: () => notes,
    path: () => "/",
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
    notify: vi.fn(),
    copy: async () => true,
  };
  const addons = createAddons(deps);
  const use = (name: string) => {
    let host!: AddonHost;
    const heard: NotesChange[] = [];
    const off = addons.use({ name, setup: (given) => void ((host = given), given.onNotes((change) => heard.push(change))) });
    return { host, heard, off };
  };
  return { addons, addresses, deps, listeners, merged, typing, panels, use, set: (next: Note[]) => void (notes = next), get: () => notes };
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
    const { typing, use } = setup();
    const { host, heard } = use("one");
    typing.add("a");
    host.applyNotes(() => ({ remove: ["a", "b"] }));
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ put: [{ id: "a" }], remove: [] });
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
