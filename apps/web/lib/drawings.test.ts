import type { DrawShape } from "@n-uf/doodl";
import { describe, expect, it } from "vitest";
import {
  createDrawing,
  deleteDrawing,
  documentKey,
  DRAWINGS_KEY,
  fileFingerprint,
  isOnWebDocument,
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
const marker = (text: string) =>
  ({ id: "h", type: "text-highlight", rects: [{ x: 1, y: 2, width: 3, height: 4 }], text, style: {} }) as unknown as DrawShape;
const old = (id: string, shapes = [rect(`${id}-1`)]) => ({ id, name: id.toUpperCase(), shapes, createdAt: 1, updatedAt: 5 });

/** A browser's storage; `fail` makes its writes throw. */
function browser(list?: unknown) {
  const values = new Map<string, string>();
  if (list !== undefined) values.set(DRAWINGS_KEY, typeof list === "string" ? list : JSON.stringify(list));
  const state = { fail: null as string | null, writes: 0 };
  const storage: StudioStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (state.fail) throw new DOMException("no", state.fail);
      state.writes++;
      values.set(key, value);
    },
    removeItem: (key) => void values.delete(key),
  };
  return { get: () => storage, values, state, records: () => JSON.parse(values.get(DRAWINGS_KEY)!) };
}

describe("a drawing keeps its document and pages", () => {
  it("on a PDF", () => {
    const b = browser();
    const shapes = [{ shape: rect("a"), page: 2 }, { shape: rect("b"), page: 5 }];
    expect(createDrawing(b.get, { id: "x", name: "X", document: GUIDE, shapes }, 10)).toMatchObject({ ok: true, updatedAt: 10 });
    expect(readDrawings(b.get)).toEqual({
      drawings: [{ id: "x", name: "X", document: GUIDE, shapes, createdAt: 10, updatedAt: 10, unreadable: false }],
      problem: null,
    });
  });

  it("tells one PDF from another, and knows a renamed file again", () => {
    const file = (name: string, fingerprint: string) => documentKey({ kind: "file", name, fingerprint });
    expect(new Set([documentKey(WEB), documentKey(GUIDE), documentKey({ kind: "sample", id: "review" }), file("a.pdf", "1"), file("a.pdf", "2")]).size).toBe(5);
    expect(file("a.pdf", "1")).toBe(file("b.pdf", "1"));
  });
});

describe("old records", () => {
  it("are read without a document, and reading writes nothing", () => {
    const b = browser([old("a")]);
    expect(readDrawings(b.get).drawings).toEqual([
      { id: "a", name: "A", document: null, shapes: [{ shape: rect("a-1") }], createdAt: 1, updatedAt: 5, unreadable: false },
    ]);
    expect(b.state.writes).toBe(0);
  });

  it("stay as they are while another drawing changes, and take the new form with their own first edit", () => {
    const b = browser([old("a"), { ...old("b"), thumbnail: "t" }]);
    updateDrawing(b.get, "b", { document: WEB, shapes: [{ shape: rect("n") }] }, 5, 20);
    expect(b.records()[0]).toEqual(old("a"));
    expect(b.records()[1]).toMatchObject({ version: 2, document: WEB, shapes: [{ shape: rect("n") }], createdAt: 1, updatedAt: 20, thumbnail: "t" });
  });

  it("are on the web document only when a long highlighted passage is in it", () => {
    const page = "doodl is a React annotation library with a vanilla TypeScript core.\n  You draw shapes and highlight text.";
    const on = (...shapes: DrawShape[]) => isOnWebDocument(shapes.map((shape) => ({ shape })), page);
    expect(on(rect("a"), marker("React annotation library with a vanilla TypeScript core. You draw shapes"))).toBe(true);
    expect(on(marker("doodl is a React annotation library with a vanilla"))).toBe(false); // the sample guide says it too
    expect(on(marker("Meeting rooms stay open until Wednesday noon. After that, book rooms from the new floor plan."))).toBe(false);
    expect(on(rect("a"))).toBe(false);
    expect(on()).toBe(false);
  });
});

describe("records this version cannot read", () => {
  const strange = [
    { id: "newer", name: "N", version: 3, shapes: [] },
    { id: "shape", name: "S", version: 2, shapeVersion: 99, document: WEB, shapes: [{ shape: rect("a") }] },
    { id: "broken", name: "B", shapes: [{ id: "q", type: "rect" }] },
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
    expect(readDrawings(b.get).drawings.map((d) => d.id)).toEqual(["one", "three"]);
  });

  it("do not write over marks the other has changed since, or bring back what it deleted", () => {
    const b = browser([old("a")]);
    const mine = { document: WEB, shapes: [{ shape: rect("mine") }] };
    const theirs = updateDrawing(b.get, "a", { document: WEB, shapes: [{ shape: rect("theirs") }] }, 5, 5);
    expect(theirs).toEqual({ ok: true, updatedAt: 6 }); // even within one millisecond
    expect(updateDrawing(b.get, "a", mine, 5)).toEqual({ ok: false, reason: "changed" });
    expect(readDrawings(b.get).drawings[0]!.shapes[0]!.shape.id).toBe("theirs");
    deleteDrawing(b.get, "a");
    expect(updateDrawing(b.get, "a", mine, 6)).toEqual({ ok: false, reason: "deleted" });
    expect(b.records()).toEqual([]);
  });

  it("a rename in one does not stop the other's edits", () => {
    const b = browser([old("a")]);
    expect(renameDrawing(b.get, "a", "New")).toEqual({ ok: true });
    expect(b.records()).toEqual([{ ...old("a"), name: "New" }]);
    expect(updateDrawing(b.get, "a", { document: WEB, shapes: [] }, 5).ok).toBe(true);
    expect(readDrawings(b.get).drawings[0]!.name).toBe("New");
  });
});

describe("a write that fails", () => {
  it.each([
    ["QuotaExceededError", "full"],
    ["NS_ERROR_DOM_QUOTA_REACHED", "full"],
    ["SecurityError", "blocked"],
  ])("%s is %s", (error, reason) => {
    const b = browser([old("a")]);
    b.state.fail = error;
    expect(createDrawing(b.get, { id: "x", name: "X", document: WEB, shapes: [] })).toEqual({ ok: false, reason });
    expect(updateDrawing(b.get, "a", { document: WEB, shapes: [] }, 5)).toEqual({ ok: false, reason });
    expect(b.records()).toEqual([old("a")]);
  });

  it("a browser that gives no storage at all is blocked", () => {
    const none = () => {
      throw new DOMException("no", "SecurityError");
    };
    expect(readDrawings(none)).toEqual({ drawings: [], problem: "blocked" });
    expect(deleteDrawing(none, "a")).toEqual({ ok: false, reason: "blocked" });
  });
});

describe("damaged JSON", () => {
  it.each(["[{broken", '{"a":1}'])("%s is refused by a change and put aside by a new drawing", (text) => {
    const b = browser(text);
    expect(readDrawings(b.get)).toEqual({ drawings: [], problem: "damaged" });
    expect(renameDrawing(b.get, "a", "x")).toEqual({ ok: false, reason: "damaged" });
    expect(b.values.get(DRAWINGS_KEY)).toBe(text);
    expect(createDrawing(b.get, { id: "x", name: "X", document: WEB, shapes: [] }, 7)).toEqual({ ok: true, updatedAt: 7, damagedKept: true });
    expect(b.values.get(`${DRAWINGS_KEY}-damaged-7`)).toBe(text);
    expect(readDrawings(b.get).drawings.map((d) => d.id)).toEqual(["x"]);
  });
});

describe("delete and restore", () => {
  it("puts the record back in its place, exactly as it was, once", () => {
    const list = [old("a"), { ...old("b"), extra: 1 }, old("c")];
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
});
