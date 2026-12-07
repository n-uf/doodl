/**
 * `doodl.state` for the document: the envelope and the file it writes, loading with
 * `pageId` optional, the golden files of stage 0, and the lazy `stateChange`.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { StateError } from "../../drivers/state-format";
import type { DrawShape } from "../../shapes/common/types/shape";
import type { RectShape } from "../../shapes/rect/types";
import { createAnnotationDocument } from "../annotation-document";
import { addMarks, ids, makeDoc, rect, record } from "./helpers";

// Not `new URL(..., import.meta.url)`: other environments replace the global URL.
const DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../__fixtures__/golden/doodl.state"
);
const GOLDEN_NOW = "2026-12-06T09:30:00.000Z";
const file = (name: string): string => readFileSync(path.join(DIR, name), "utf8");
const golden = (name: string) => JSON.parse(file(name)) as { shapes: DrawShape[] } & Record<string, unknown>;

/** A one-page document, as the `Doodl` facade will run on, with a frozen clock. */
function onePage() {
  return createAnnotationDocument({
    pages: [{ id: "main", width: 800, height: 600 }],
    now: () => Date.parse(GOLDEN_NOW),
    warn: () => {},
  });
}

describe("the golden files round-trip through the document", () => {
  for (const name of ["develop-all-kinds.json", "develop-empty.json"]) {
    it(`${name}: importJSON then exportJSON writes the same bytes`, () => {
      const doc = onePage();
      const result = doc.importJSON(file(name));
      expect(result).toEqual({ version: 1, dropped: 0, unplaced: 0 });
      // the file is the serializer's text plus one final newline
      expect(doc.exportJSON() + "\n").toBe(file(name));
      // and once more: the round trip is stable
      const again = onePage();
      again.importJSON(doc.exportJSON());
      expect(again.exportJSON()).toBe(doc.exportJSON());
    });
  }

  it("develop-with-metadata.json: every mark loads and is written back as it was; the metadata is the call's", () => {
    const doc = onePage();
    doc.importJSON(file("develop-with-metadata.json"));
    const written = JSON.parse(doc.exportJSON()) as { shapes: DrawShape[]; metadata: unknown };
    expect(written.shapes).toEqual(golden("develop-with-metadata.json").shapes);
    // as Doodl.getState does: a fresh envelope, createdAt and modifiedAt both now
    expect(written.metadata).toEqual({ createdAt: GOLDEN_NOW, modifiedAt: GOLDEN_NOW });
  });

  it("release-26.11.1.json (the file of the published release) loads and is written with the envelope", () => {
    const doc = onePage();
    const result = doc.importJSON(file("release-26.11.1.json"));
    expect(result.version).toBe(1);
    expect(result.unplaced).toBe(0);
    const written = JSON.parse(doc.exportJSON()) as Record<string, unknown> & { shapes: DrawShape[] };
    expect(Object.keys(written).slice(0, 4)).toEqual(["format", "version", "shapeVersion", "shapes"]);
    expect(written.format).toBe("doodl.state");
    expect(written.shapes).toEqual(golden("release-26.11.1.json").shapes);
  });

  it("the golden marks round-trip across several pages, each with its pageId", () => {
    const shapes = golden("develop-all-kinds.json").shapes;
    const doc = createAnnotationDocument({
      pages: [
        { id: "1", width: 800, height: 600 },
        { id: "2", width: 800, height: 600 },
      ],
      now: () => Date.parse(GOLDEN_NOW),
    });
    const tagged = shapes.map((s, i) => ({ ...s, pageId: i % 2 === 0 ? "1" : "2" }));
    const text = JSON.stringify({ format: "doodl.state", version: 1, shapeVersion: 1, shapes: tagged });
    expect(doc.importJSON(text)).toEqual({ version: 1, dropped: 0, unplaced: 0 });
    expect(doc.getPageShapes("1")).toHaveLength(Math.ceil(shapes.length / 2));
    const written = JSON.parse(doc.exportJSON()) as { shapes: (DrawShape & { pageId: string })[] };
    // page order, then each page's order
    const expected = [...tagged.filter((s) => s.pageId === "1"), ...tagged.filter((s) => s.pageId === "2")];
    expect(written.shapes).toEqual(expected);
    const second = createAnnotationDocument({
      pages: [{ id: "1", width: 800, height: 600 }, { id: "2", width: 800, height: 600 }],
      now: () => Date.parse(GOLDEN_NOW),
    });
    second.importJSON(doc.exportJSON());
    expect(second.exportJSON()).toBe(doc.exportJSON());
  });
});

describe("what getState writes", () => {
  it("a one-page document writes no pageId, so its file is the file Doodl writes", () => {
    const doc = onePage();
    addMarks(doc, [["main", rect("a")]]);
    const state = doc.getState();
    expect(state.shapes.map((s) => "pageId" in s)).toEqual([false]);
    expect(Object.keys(state)).toEqual(["format", "version", "shapeVersion", "shapes", "metadata"]);
    expect(state).toMatchObject({ format: "doodl.state", version: 1, shapeVersion: 1 });
  });

  it("any other document writes each mark's pageId; the option decides otherwise", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["2", rect("b")], ["1", rect("a")]]);
    const state = doc.getState();
    // page order, not the order pages were first touched
    expect(state.shapes.map((s) => [s.id, (s as { pageId?: string }).pageId])).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);
    expect(doc.getState({ pageIds: false }).shapes.some((s) => "pageId" in s)).toBe(false);
    const one = onePage();
    addMarks(one, [["main", rect("a")]]);
    expect((one.getState({ pageIds: true }).shapes[0] as { pageId?: string }).pageId).toBe("main");
  });

  it("holds the persisted marks only: temporary ones (search highlights) are not saved", () => {
    const doc = onePage();
    doc.setPageShapes("main", [
      rect("keep"),
      rect("temp", 5, 5, 5, 5, { behavior: "transient" }),
    ]);
    expect(ids(doc.getAllShapes())).toEqual(["keep", "temp"]);
    expect(doc.getState().shapes.map((s) => s.id)).toEqual(["keep"]);
  });

  it("is a fresh envelope with the time of the call in both metadata fields", () => {
    const { doc, clock } = makeDoc();
    clock.t = Date.parse("2026-01-02T03:04:05.000Z");
    const m = doc.getState().metadata;
    expect(m).toEqual({ createdAt: "2026-01-02T03:04:05.000Z", modifiedAt: "2026-01-02T03:04:05.000Z" });
  });
});

describe("loading a state", () => {
  it("a mark without a pageId goes to the only page, or to options.pageId", () => {
    const doc = onePage();
    expect(doc.setState({ version: 1, shapes: [rect("a")] })).toEqual({ version: 1, dropped: 0, unplaced: 0 });
    expect(doc.pageOf("a")).toBe("main");

    const { doc: multi } = makeDoc();
    const state = { version: 1, shapes: [rect("a"), { ...rect("b"), pageId: "2" }] };
    expect(multi.setState(state)).toMatchObject({ unplaced: 1 });
    expect(ids(multi.getAllShapes())).toEqual(["b"]);
    expect(multi.setState(state, { pageId: 3 })).toMatchObject({ unplaced: 0 });
    expect(multi.pageOf("a")).toBe("3");
    expect(multi.pageOf("b")).toBe("2");
  });

  it("a mark for a page that is not defined is held, not drawn, and is counted", () => {
    const { doc } = makeDoc();
    const result = doc.setState({ version: 1, shapes: [{ ...rect("x"), pageId: "nope" }, { ...rect("a"), pageId: "1" }] });
    expect(result.unplaced).toBe(1);
    expect(ids(doc.getAllShapes())).toEqual(["a"]);
    expect(doc.getShape("x")).toBeUndefined();
    expect(doc.undoCount).toBe(0);
  });

  it("reads like Doodl: invalid marks are dropped and counted, a newer file is refused, a load makes no entry", () => {
    const warnings: string[] = [];
    const doc = createAnnotationDocument({ pages: [{ id: "p", width: 100, height: 100 }], warn: (m) => warnings.push(m) });
    const result = doc.setState({ version: 1, shapes: [rect("ok"), { type: "rect", id: "bad" }, { type: "nope" }] });
    expect(result.dropped).toBe(2);
    expect(ids(doc.getAllShapes())).toEqual(["ok"]);
    expect(doc.undoCount).toBe(0);
    expect(() => doc.setState({ version: 99, shapes: [] })).toThrow(StateError);
    expect(() => doc.importJSON("not json")).toThrow(StateError);
    expect(ids(doc.getAllShapes())).toEqual(["ok"]);
  });

  it("replaces the persisted marks of every page and keeps the temporary ones; a loaded mark wins an id", () => {
    const { doc } = makeDoc();
    doc.setPageShapes("1", [
      rect("old"),
      rect("temp", 1, 1, 5, 5, { behavior: "transient" }),
      rect("clash", 2, 2, 5, 5, { behavior: "transient" }),
    ]);
    doc.setPageShapes("2", [rect("old2")]);
    doc.setState({ version: 1, shapes: [{ ...rect("clash", 40), pageId: "1" }] });
    expect(ids(doc.getPageShapes("1"))).toEqual(["clash", "temp"]);
    expect((doc.getShape("clash") as RectShape).x).toBe(40);
    expect(doc.getPageShapes("2")).toEqual([]);
  });

  it("is a host sync: no history, and the selection of marks that survive is kept", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    doc.select(["a", "b"]);
    const entries = doc.undoCount;
    doc.setState({ version: 1, shapes: [{ ...rect("b", 60), pageId: "1" }] });
    expect(doc.undoCount).toBe(entries);
    expect(doc.getSelection().ids).toEqual(["b"]);
  });

  it("commits a gesture on the page first, as setPageShapes does", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a", 10)]]);
    const g = doc.beginGesture("1", { kind: "move" })!;
    g.setPreview([{ ...(doc.getShape("a") as RectShape), x: 40 } as RectShape]);
    const entries = doc.undoCount;
    // the file keeps "a" and adds "n": the move is committed first, then the load
    doc.setState({ version: 1, shapes: [{ ...rect("a", 10), pageId: "1" }, { ...rect("n", 70), pageId: "1" }] });
    expect(g.active).toBe(false);
    expect(doc.undoCount).toBe(entries + 1);
    expect(ids(doc.getAllShapes())).toEqual(["a", "n"]);
    // a load that removes the moved mark leaves no step for it
    const again = makeDoc().doc;
    addMarks(again, [["1", rect("a", 10)]]);
    const g2 = again.beginGesture("1", { kind: "move" })!;
    g2.setPreview([{ ...(again.getShape("a") as RectShape), x: 40 } as RectShape]);
    const before = again.undoCount;
    again.setState({ version: 1, shapes: [] });
    expect(g2.endReason).toBe("settled");
    expect(again.undoCount).toBe(before);
    expect(again.getAllShapes()).toEqual([]);
  });

  it("exportJSON then importJSON into a fresh document changes nothing on the canvas", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")], ["2", rect("b")]]);
    doc.setPageShapes("2", [...doc.getPageShapes("2"), rect("t", 1, 1, 3, 3, { behavior: "transient" })]);
    const before = JSON.stringify(doc.getAllShapes());
    const events = record(doc, ["shapesChange", "stateChange"]);
    doc.importJSON(doc.exportJSON());
    expect(JSON.stringify(doc.getAllShapes())).toBe(before);
    expect(events.log).toEqual([]);
  });
});

describe("stateChange is lazy", () => {
  it("builds no payload while nobody listens", () => {
    const { doc } = makeDoc();
    let built = 0;
    const real = doc.getState.bind(doc);
    doc.getState = (...args) => {
      built++;
      return real(...args);
    };
    addMarks(doc, [["1", rect("a")]]);
    doc.undo();
    doc.setPageShapes("1", [rect("b")]);
    expect(built).toBe(0);
  });

  it("builds the payload once per event, whatever the number of listeners, and only for those who listen", () => {
    const { doc } = makeDoc();
    let built = 0;
    const real = doc.getState.bind(doc);
    doc.getState = (...args) => {
      built++;
      return real(...args);
    };
    const first: unknown[] = [];
    const second: unknown[] = [];
    const off1 = doc.on("stateChange", (s) => first.push(s));
    doc.on("stateChange", (s) => second.push(s));
    addMarks(doc, [["1", rect("a")]]);
    expect(built).toBe(1);
    expect(first[0]).toBe(second[0]);
    off1();
    expect(first).toHaveLength(1);
    addMarks(doc, [["1", rect("b")]]);
    expect(built).toBe(2);
    expect(second).toHaveLength(2);
  });

  it("fires once per change with the document as a doodl.state, after the change and `change`", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["change", "stateChange"]);
    addMarks(doc, [["1", rect("a")], ["2", rect("b")]]);
    expect(events.log.map((e) => e[0])).toEqual(["change", "stateChange", "change", "stateChange"]);
    const last = events.log[3]?.[1] as { format: string; shapes: { id: string; pageId?: string }[] };
    expect(last.format).toBe("doodl.state");
    expect(last.shapes.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("does not fire for a gesture preview, a selection, a style or a sync that changes nothing", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const events = record(doc, ["stateChange"]);
    const g = doc.beginGesture("1", { kind: "move" })!;
    g.setPreview([rect("a", 50)]);
    g.cancel();
    doc.select(["a"]);
    doc.setStyle({ ...doc.style, stroke: "#f00" });
    doc.setPageShapes("1", doc.getPageShapes("1"));
    expect(events.count("stateChange")).toBe(0);
  });

  it("a payload is a fresh envelope for each event, even when marks are shared", () => {
    const { doc } = makeDoc();
    const seen: unknown[] = [];
    doc.on("stateChange", (s) => seen.push(s));
    addMarks(doc, [["1", rect("a")], ["1", rect("b")]]);
    expect(seen[0]).not.toBe(seen[1]);
    expect((seen[0] as { shapes: unknown[] }).shapes).toHaveLength(1);
    expect((seen[1] as { shapes: unknown[] }).shapes).toHaveLength(2);
  });
});
