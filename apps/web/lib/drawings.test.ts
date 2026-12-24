import type { AnnotationShape as DrawShape } from "@n-uf/doodl-react";
import { describe, expect, it } from "vitest";
import {
  createDrawing,
  DAMAGED_KEY,
  deleteDrawing,
  documentKey,
  DRAWINGS_KEY,
  fileFingerprint,
  OLD_DRAWINGS_KEY,
  readDrawing,
  readDrawings,
  renameDrawing,
  restoreDrawing,
  updateDrawing,
  type DrawingDocument,
} from "./drawings";
import type { StudioStorage } from "./preview-frame";

const WEB: DrawingDocument = { kind: "web" };
const GUIDE: DrawingDocument = { kind: "sample", id: "guide" };

const rect = (id: string) => ({ id, type: "rect", x: 1, y: 2, width: 3, height: 4, style: {} }) as unknown as DrawShape;
/** As the first studio stored it. */
const old = (id: string) => ({ id, name: id.toUpperCase(), shapes: [rect(`${id}-1`)], createdAt: 1, updatedAt: 5 });
const record = (id: string) => ({ ...old(id), version: 2, shapeVersion: 1, document: WEB, shapes: [{ shape: rect(`${id}-1`) }] });

/** A browser's storage, with the drawings in the new store and in the old list; `fail` makes a write throw. */
function browser(drawings?: unknown[] | string, oldList?: unknown[] | string) {
  const values = new Map<string, string>();
  const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
  if (drawings) values.set(DRAWINGS_KEY, text(typeof drawings === "string" ? drawings : { drawings }));
  if (oldList) values.set(OLD_DRAWINGS_KEY, text(oldList));
  const state = { fail: null as ((key: string) => string | null) | null, writes: [] as string[] };
  const storage: StudioStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      const error = state.fail?.(key);
      if (error) throw new DOMException("no", error);
      state.writes.push(key);
      values.set(key, value);
    },
    removeItem: (key) => void values.delete(key),
  };
  return { get: () => storage, values, state, records: () => JSON.parse(values.get(DRAWINGS_KEY)!).drawings };
}
const ids = (b: ReturnType<typeof browser>) => readDrawings(b.get).drawings.map((d) => d.id);

describe("a drawing keeps its document and pages", () => {
  it("on a PDF", () => {
    const b = browser();
    const shapes = [{ shape: rect("a"), page: 2 }, { shape: rect("b"), page: 5 }];
    const drawing = { id: "x", name: "X", document: GUIDE, shapes, createdAt: 10, updatedAt: 10, unreadable: false };
    expect(createDrawing(b.get, { id: "x", name: "X", document: GUIDE, shapes }, 10)).toEqual({ ok: true, drawing, damagedKept: false });
    expect(readDrawings(b.get)).toEqual({ drawings: [drawing], problem: null });
    expect(readDrawing(b.get, "x")).toEqual(drawing);
  });

  it("an update answers with the drawing as it is then stored", () => {
    const b = browser([{ ...record("a"), kept: 1 }]);
    const written = updateDrawing(b.get, "a", { document: WEB, shapes: [{ shape: rect("n") }] }, 5, 20);
    expect(written).toEqual({ ok: true, drawing: readDrawing(b.get, "a") });
    expect(b.records()[0]).toMatchObject({ createdAt: 1, updatedAt: 20, kept: 1 });
  });

  it("reads the shapes of doodl 26.x as they are now, and writes the present version", () => {
    const turned = { ...rect("r"), rotation: 90 };
    const marked = { id: "h", type: "text-highlight", rects: [{ x: 1, y: 2, width: 30, height: 10 }], text: "words", style: {} };
    const b = browser([{ ...record("a"), shapes: [{ shape: turned }, { shape: marked }] }]);
    const read = readDrawing(b.get, "a")!;
    expect(read.shapes.map((m) => m.shape)).toEqual([
      { ...turned, rotation: Math.PI / 2 },
      { ...marked, type: "text-markup", kind: "highlight" },
    ]);
    updateDrawing(b.get, "a", { document: WEB, shapes: read.shapes }, 5, 20);
    expect(b.records()[0].shapeVersion).toBe(2);
    expect(readDrawing(b.get, "a")!.shapes).toEqual(read.shapes); // not converted a second time
  });

  it("tells one PDF from another, and knows a renamed file again", () => {
    const file = (name: string, fingerprint: string) => documentKey({ kind: "file", name, fingerprint });
    expect(new Set([documentKey(WEB), documentKey(GUIDE), documentKey({ kind: "sample", id: "review" }), file("a.pdf", "1"), file("a.pdf", "2")]).size).toBe(5);
    expect(file("a.pdf", "1")).toBe(file("b.pdf", "1"));
  });
});

describe("the old list", () => {
  it("is read without documents, before the new drawings", () => {
    const b = browser([record("n")], [old("a")]);
    expect(readDrawings(b.get).drawings[0]).toEqual(
      { id: "a", name: "A", document: null, shapes: [{ shape: rect("a-1") }], createdAt: 1, updatedAt: 5, unreadable: false },
    );
    expect(ids(b)).toEqual(["a", "n"]);
    expect(b.state.writes).toEqual([]);
  });

  it("is never written: a new name and a deletion are kept in the new store", () => {
    const b = browser(undefined, [old("a"), old("b")]);
    const before = b.values.get(OLD_DRAWINGS_KEY);
    renameDrawing(b.get, "b", "New");
    expect(readDrawing(b.get, "b")!.name).toBe("New");
    const gone = deleteDrawing(b.get, "a");
    createDrawing(b.get, { id: "x", name: "X", document: WEB, shapes: [] });
    expect(ids(b)).toEqual(["b", "x"]);
    expect([deleteDrawing(b.get, "a"), renameDrawing(b.get, "a", "z")]).toEqual(Array(2).fill({ ok: false, reason: "deleted" }));
    if (gone.ok) restoreDrawing(b.get, gone.deleted);
    expect(ids(b)).toEqual(["a", "b", "x"]);
    expect(b.values.get(OLD_DRAWINGS_KEY)).toBe(before);
    expect(new Set(b.state.writes)).toEqual(new Set([DRAWINGS_KEY]));
  });

  it("rewritten by a tab of the first studio, it costs no new drawing and brings back no deleted one", () => {
    const b = browser([record("n")], [old("a"), old("b")]);
    deleteDrawing(b.get, "a");
    b.values.set(OLD_DRAWINGS_KEY, JSON.stringify([old("a"), old("b"), old("c")]));
    expect(ids(b)).toEqual(["b", "c", "n"]);
  });

  it("damaged, it is left alone and stops nothing", () => {
    const b = browser([record("n")], "[{broken");
    expect(readDrawings(b.get)).toMatchObject({ drawings: [{ id: "n" }], problem: "damaged" });
    expect(createDrawing(b.get, { id: "x", name: "X", document: WEB, shapes: [] })).toMatchObject({ ok: true, damagedKept: false });
    expect(b.state.writes).toEqual([DRAWINGS_KEY]);
  });
});

describe("records this version cannot read", () => {
  const strange = [
    { id: "newer", name: "N", version: 3, shapes: [] },
    { id: "shape", name: "S", version: 2, shapeVersion: 99, document: WEB, shapes: [{ shape: rect("a") }] },
    { id: "broken", name: "B", version: 2, document: WEB, shapes: [{ shape: { id: "q", type: "rect" } }] },
    { id: "pageless", name: "P", version: 2, document: GUIDE, shapes: [{ shape: rect("a") }] },
    { id: "flat", name: "F", version: 2, document: WEB, shapes: [rect("a")] },
  ];

  it("are listed as unreadable and kept untouched, with entries that are no drawing at all", () => {
    const b = browser([...strange, 7, null]);
    expect(readDrawings(b.get).drawings.map((d) => [d.id, d.unreadable])).toEqual(strange.map((d) => [d.id, true]));
    createDrawing(b.get, { id: "x", name: "X", document: WEB, shapes: [] });
    expect(b.records().slice(0, 7)).toEqual([...strange, 7, null]);
  });
});

describe("two tabs", () => {
  it("keep each other's drawings", () => {
    const b = browser();
    createDrawing(b.get, { id: "one", name: "1", document: WEB, shapes: [] }, 1);
    createDrawing(b.get, { id: "two", name: "2", document: WEB, shapes: [] }, 2);
    updateDrawing(b.get, "one", { document: WEB, shapes: [{ shape: rect("a") }] }, 1, 3);
    deleteDrawing(b.get, "two");
    createDrawing(b.get, { id: "three", name: "3", document: WEB, shapes: [] }, 4);
    expect(ids(b)).toEqual(["one", "three"]);
  });

  it("do not write over marks the other has changed since, or bring back what it deleted", () => {
    const b = browser([record("a")]);
    const mine = { document: WEB, shapes: [{ shape: rect("mine") }] };
    const theirs = updateDrawing(b.get, "a", { document: WEB, shapes: [{ shape: rect("theirs") }] }, 5, 5);
    expect(theirs).toMatchObject({ ok: true, drawing: { updatedAt: 6 } }); // even within one millisecond
    expect(updateDrawing(b.get, "a", mine, 5)).toEqual({ ok: false, reason: "changed" });
    expect(readDrawings(b.get).drawings[0]!.shapes[0]!.shape.id).toBe("theirs");
    deleteDrawing(b.get, "a");
    expect(updateDrawing(b.get, "a", mine, 6)).toEqual({ ok: false, reason: "deleted" });
    expect(b.records()).toEqual([]);
  });

  it("a rename in one does not stop the other's edits", () => {
    const b = browser([record("a")]);
    expect(renameDrawing(b.get, "a", "New")).toEqual({ ok: true });
    expect(b.records()).toEqual([{ ...record("a"), name: "New" }]);
    expect(updateDrawing(b.get, "a", { document: WEB, shapes: [] }, 5)).toMatchObject({ ok: true, drawing: { name: "New" } });
  });
});

describe("a write that fails", () => {
  it.each([
    ["QuotaExceededError", "full"],
    ["NS_ERROR_DOM_QUOTA_REACHED", "full"],
    ["SecurityError", "blocked"],
  ])("%s is %s", (error, reason) => {
    const b = browser([record("a")]);
    b.state.fail = () => error;
    expect(createDrawing(b.get, { id: "x", name: "X", document: WEB, shapes: [] })).toEqual({ ok: false, reason });
    expect(updateDrawing(b.get, "a", { document: WEB, shapes: [] }, 5)).toEqual({ ok: false, reason });
    expect(b.records()).toEqual([record("a")]);
  });

  it("a browser that gives no storage at all is blocked", () => {
    const none = () => {
      throw new DOMException("no", "SecurityError");
    };
    expect(readDrawings(none)).toEqual({ drawings: [], problem: "blocked" });
    expect([readDrawing(none, "a"), readDrawing(browser().get, "a")]).toEqual([undefined, null]); // not known, and none
    expect(deleteDrawing(none, "a")).toEqual({ ok: false, reason: "blocked" });
  });
});

describe("damaged JSON", () => {
  it.each(["[{broken", '{"a":1}'])("%s is refused by a change and put aside by a new drawing", (text) => {
    const b = browser(text);
    expect(readDrawings(b.get)).toEqual({ drawings: [], problem: "damaged" });
    expect(renameDrawing(b.get, "a", "x")).toEqual({ ok: false, reason: "damaged" });
    expect(b.values.get(DRAWINGS_KEY)).toBe(text);
    expect(createDrawing(b.get, { id: "x", name: "X", document: WEB, shapes: [] })).toMatchObject({ ok: true, damagedKept: true });
    expect(b.values.get(DAMAGED_KEY)).toBe(text);
    expect(ids(b)).toEqual(["x"]);
  });

  const save = (b: ReturnType<typeof browser>) => createDrawing(b.get, { id: "x", name: "X", document: WEB, shapes: [] });

  it("a save that fails after the copy takes the copy out again, however often it is tried", () => {
    const b = browser("[{broken");
    b.state.fail = (key) => (key === DRAWINGS_KEY ? "QuotaExceededError" : null);
    expect([save(b), save(b)]).toEqual(Array(2).fill({ ok: false, reason: "full" }));
    expect([...b.values]).toEqual([[DRAWINGS_KEY, "[{broken"]]);
  });

  it("there is one backup: the same text is not copied twice, another one is added to it", () => {
    const b = browser("[{broken");
    save(b);
    b.values.set(DRAWINGS_KEY, "[{broken");
    save(b);
    expect(b.state.writes.filter((key) => key === DAMAGED_KEY)).toHaveLength(1);
    b.values.set(DRAWINGS_KEY, "other}");
    save(b);
    expect(b.values.get(DAMAGED_KEY)).toBe("[{broken\nother}");
    expect(b.values.size).toBe(2);
  });
});

describe("delete and restore", () => {
  it("puts the record back in its place, exactly as it was, once", () => {
    const list = [record("a"), { ...record("b"), extra: 1 }, record("c")];
    const b = browser(list);
    const gone = deleteDrawing(b.get, "b");
    if (!gone.ok) throw new Error(gone.reason);
    expect(b.records()).toEqual([list[0], list[2]]);
    restoreDrawing(b.get, gone.deleted);
    restoreDrawing(b.get, gone.deleted);
    expect(b.records()).toEqual(list);
  });
});

describe("the fingerprint of a file", () => {
  it("follows the content, across the pieces it is read in", async () => {
    const bytes = new Uint8Array((1 << 20) + 10);
    const first = await fileFingerprint(new Blob([bytes]));
    expect(await fileFingerprint(new Blob([bytes]))).toBe(first);
    bytes[(1 << 20) + 5] = 1;
    expect(await fileFingerprint(new Blob([bytes]))).not.toBe(first);
  });

  it("is made a piece at a time, so the page goes on beside a large file", async () => {
    const piece = 1 << 20;
    const read: number[] = [];
    const file = {
      size: 100 * piece,
      slice: (from: number, to: number) => {
        read.push(to - from);
        return { arrayBuffer: () => new Promise((done) => setTimeout(() => done(new ArrayBuffer(8)), 0)) };
      },
    } as unknown as Blob;
    let turns = 0;
    const beside = setInterval(() => turns++, 0);
    await fileFingerprint(file);
    clearInterval(beside);
    expect(read).toEqual(Array(100).fill(piece));
    expect(turns).toBeGreaterThan(50);
  });
});
