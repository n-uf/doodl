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
  const listeners = new Map<string, () => void>();
  const win = {
    addEventListener: (type: string, run: () => void) => listeners.set(type, run),
    removeEventListener: (type: string) => listeners.delete(type),
    setTimeout: (run: () => void) => (run(), 0),
  } as unknown as Window;
  let notes: Note[] = [note("a"), note("b")];
  const merged: NotesChange[] = [];
  const deps: AddonsDeps = {
    win,
    fragment: { name: "one", payload: "xyz" },
    notes: () => notes,
    path: () => "/",
    merge(change) {
      merged.push(change);
      notes = [...notes.filter(({ id }) => !change.remove.includes(id) && !change.put.some((item) => item.id === id)), ...change.put];
    },
    setChips: vi.fn(),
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
  return { addons, deps, listeners, merged, use, set: (next: Note[]) => void (notes = next), get: () => notes };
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
    one.host.applyNotes({ put: [note("c", "new")], remove: ["a", "unknown"] });
    expect(one.heard).toEqual([]);
    expect(two.heard).toHaveLength(1);
    expect(two.heard[0]).toMatchObject({ put: [{ id: "c", comment: "new" }], remove: ["a"] });
  });

  it("leaves out notes that do not read, and does not merge nothing", () => {
    const { merged, use } = setup();
    use("one").host.applyNotes({ put: [null, "x", { id: "c" }, { ...note("d"), comment: 5 }], remove: ["unknown"] });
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
    const { addons, use } = setup();
    expect(use("one").host.fragment).toBe("xyz");
    expect(use("two").host.fragment).toBeUndefined();
    const again = vi.fn();
    addons.use({ name: "one", setup: again });
    expect(again).not.toHaveBeenCalled();
    expect(() => addons.use({ name: "No Name", setup: again })).toThrow(/add-on name/);
  });

  it("waits for the press under way, and an add-on that is off does nothing", () => {
    const { listeners, merged, use } = setup();
    const { host, off } = use("one");
    const work = vi.fn();
    listeners.get("pointerdown")!();
    host.whenQuiet(work);
    expect(work).not.toHaveBeenCalled();
    listeners.get("pointerup")!();
    expect(work).toHaveBeenCalledOnce();
    off();
    host.applyNotes({ put: [note("c")] });
    host.whenQuiet(work);
    expect(merged).toEqual([]);
    expect(work).toHaveBeenCalledOnce();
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

  it("puts notes in by the time they were made", () => {
    const at = (id: string, minute: number) => note(id, "", `2026-12-11T10:0${minute}:00.000Z`);
    expect(ids(inOrder([at("a", 1), at("c", 3)], [at("d", 4), at("b", 2), at("z", 3)]))).toBe("abczd");
  });
});
