// @vitest-environment jsdom
/** Property 1: two documents apart from each other, and one undo over pages and macros, against a model of plain lists. */
import type { AnnotationShape } from "@n-uf/doodl-react";
import { createRect } from "@n-uf/doodl/shapes";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { getMacroUndo } from "../macro-undo";
import { useStudioController } from "../studio-controller";
import type { ArrangeAction, DoodleGoMode, StudioController, StudioDocument, StudioOptions } from "../types";
import { createPages, fakePdfMode, renderHook } from "./harness";
import { forAll, type Random } from "./random";

type Pages = ReadonlyMap<string, readonly AnnotationShape[]>;

interface ModelStep {
  readonly id: number;
  readonly label: string;
  /** The pages it changed, as they were and as they are. */
  readonly before: Pages;
  readonly after: Pages;
  /** It is of the whole document, not of its page. */
  readonly isMacro: boolean;
  readonly isBarrier: boolean;
  isUndone: boolean;
}

/** One document as lists. A step can go back when no later step that stands touches one of its pages. */
class Model {
  pages: Pages;
  steps: ModelStep[] = [];
  count = 0;
  constructor(doc: StudioDocument) {
    this.pages = new Map(doc.getSnapshot().pages);
  }
  /** Takes note of a change that was made. */
  record(label: string, after: Pages, isMacro: boolean, isBarrier = false): void {
    const changed = [...after.keys()].filter((page) => JSON.stringify(after.get(page)) !== JSON.stringify(this.pages.get(page) ?? []));
    const before = this.pages;
    this.pages = after;
    if (!changed.length) return;
    const gone = new Set(changed);
    this.steps = this.steps.filter((step) => !step.isUndone || (!step.isMacro && !changed.some((page) => step.before.has(page))));
    const only = (pages: Pages): Pages => new Map([...gone].map((page) => [page, pages.get(page) ?? []]));
    this.steps.push({ id: ++this.count, label, before: only(before), after: only(after), isMacro, isBarrier, isUndone: false });
  }
  next(direction: "undo" | "redo", page: string): ModelStep | null {
    const isUndo = direction === "undo";
    const stack = this.steps.filter((step) => step.isUndone !== isUndo).sort((a, b) => (isUndo ? b.id - a.id : a.id - b.id));
    const waits = (step: ModelStep): boolean =>
      step.isBarrier || stack.slice(0, stack.indexOf(step)).some((other) => [...other.before.keys()].some((id) => step.before.has(id)));
    for (const step of stack) {
      if (!step.isMacro && !step.before.has(page)) continue;
      if (!waits(step)) return step;
      if (step.before.has(page)) return null;
    }
    return null;
  }
  travel(direction: "undo" | "redo", page: string): boolean {
    const step = this.next(direction, page);
    if (!step) return false;
    step.isUndone = direction === "undo";
    this.pages = new Map([...this.pages, ...(step.isUndone ? step.before : step.after)]);
    return true;
  }
}

const ACTIONS = ["draw", "draw", "draw", "restyle", "drag", "arrange", "delete", "switchMode", "switchPage", "clearPage", "clearDocument", "importJSON", "importJSON", "corrupt", "undo", "undo", "undo", "undo", "undo", "redo", "redo", "redo", "redo"] as const;
const ARRANGE: readonly ArrangeAction[] = ["bringToFront", "bringForward", "sendBackward", "sendToBack", "rotateLeft", "rotateRight"];
const CORRUPT = ["", "{", "null", "[1", '{"format":"other"}', '{"format":"doodl.state","version":99,"pages":[]}', '{"format":"doodl.state","version":2}', '{"format":"doodl.state","version":2,"pages":[{"id":"1"}]}'];

let count = 0;
const rect = (random: Random, id = `s${++count}`): AnnotationShape => createRect({ id, x: random.int(0, 400), y: random.int(0, 600), width: random.int(5, 90), height: random.int(5, 90), style: { fill: "#fff", stroke: "none", strokeWidth: ++count } });

describe("Property 1: two documents, and undo over their pages", () => {
  it("agrees with the model after every step", () => {
    const seen = new Map<string, number>();
    const note = (what: string): void => void seen.set(what, (seen.get(what) ?? 0) + 1);
    forAll(600, (random) => {
      const hook = renderHook<StudioController, StudioOptions>(useStudioController, { pdf: fakePdfMode() });
      const docs = { text: hook.now.getDocument("text")!, pdf: hook.now.getDocument("pdf")! };
      const models = { text: new Model(docs.text), pdf: new Model(docs.pdf) };
      for (const doc of [docs.text, docs.pdf]) vi.spyOn(doc, "clearHistory");

      for (let turn = 0; turn < 40; turn++) {
        const studio = hook.now;
        const { doc, mode } = studio;
        const model = models[mode];
        const other: DoodleGoMode = mode === "pdf" ? "text" : "pdf";
        const asleep = { pages: docs[other].getSnapshot().pages, history: docs[other].getSnapshot().history, version: docs[other].getSnapshot().version };
        const { activePageId: page } = doc.getSnapshot();
        const shapes = doc.getPageSnapshot(page);
        const now = (): Pages => new Map(doc.getSnapshot().pages);
        const action = random.pick(ACTIONS);
        const says = `${turn} ${mode}/${page} ${action}`;

        act(() => {
          switch (action) {
            case "draw":
              doc.transact("Draw", (tx) => tx.add(page, rect(random)), { origin: "user" });
              model.record("Draw", now(), false);
              break;
            case "restyle":
              if (!shapes.length) break;
              doc.transact("Style", (tx) => tx.update(random.pick(shapes).id, { style: { fill: "#000", strokeWidth: ++count } }), { origin: "user" });
              model.record("Style", now(), false);
              break;
            case "drag": {
              // Three moves of one slider are one step.
              if (!shapes.length) break;
              const { id } = random.pick(shapes);
              const coalesceKey = `drag${++count}`;
              for (let i = 0; i < 3; i++) doc.transact("Style", (tx) => tx.update(id, { style: { fill: "#000", strokeWidth: ++count } }), { origin: "user", coalesceKey });
              model.record("Style", now(), false);
              break;
            }
            case "arrange": {
              if (!shapes.length) break;
              const what = random.pick(ARRANGE);
              const chosen = random.pick(shapes);
              doc.select([chosen.id]);
              const isAtEnd = (/Front|Forward/.test(what) && chosen === shapes.at(-1)) || (/Back/.test(what) && chosen === shapes[0]);
              const isDone = studio.arrange(what);
              expect(isDone, `${says} ${what}`).toBe(!isAtEnd);
              expect(doc.getPageSnapshot(page) !== shapes, says).toBe(isDone);
              const label = { bringToFront: "Bring to front", bringForward: "Bring forward", sendBackward: "Send backward", sendToBack: "Send to back", rotateLeft: "Rotate", rotateRight: "Rotate" }[what];
              model.record(label, now(), false);
              break;
            }
            case "delete":
              if (!shapes.length) break;
              doc.select([random.pick(shapes).id]);
              doc.deleteSelection();
              model.record("Delete", now(), false);
              break;
            case "switchMode":
              studio.setMode(other);
              break;
            case "switchPage":
              doc.setActivePage(random.pick(doc.pageIds));
              break;
            case "clearPage":
              expect(studio.clear("page"), says).toBe(shapes.length > 0);
              model.record("Clear page", new Map([...model.pages, [page, []]]), false);
              break;
            case "clearDocument": {
              const full = [...model.pages].filter(([, on]) => on.length).map(([id]) => id);
              expect(studio.clear("document"), says).toBe(full.length > 0);
              model.record("Clear document", new Map([...model.pages].map(([id]) => [id, []])), full.some((id) => id !== page));
              break;
            }
            case "importJSON": {
              const recordHistory = random.chance(0.7);
              const known = [...model.pages.values()].flat().map(({ id }) => id);
              const names = random.shuffle([...known, ...Array.from({ length: 6 }, () => `s${++count}`)]);
              const list = mode === "text" ? ["main"] : random.some(["1", "2", "3", "4"]);
              const pages = list.map((id) => ({ id, shapes: names.splice(0, random.int(0, 3)).map((one) => rect(random, one)) }));
              doc.select(random.some(known));
              const result = studio.importJSON(JSON.stringify({ format: "doodl.state", version: 2, pages }), { recordHistory });
              expect(result, says).toEqual({ ok: true, dropped: 0 });
              const after = new Map<string, readonly AnnotationShape[]>([...model.pages.keys(), ...list].map((id) => [id, []]));
              for (const { id, shapes: on } of pages) after.set(id, on);
              const touched = [...after.keys()].filter((id) => after.get(id)!.length || model.pages.get(id)?.length);
              model.record("Import", after, !recordHistory || touched.some((id) => id !== page), !recordHistory);
              expect(doc.getSelection().ids.every((id) => doc.getShape(id)), says).toBe(true);
              break;
            }
            case "corrupt": {
              const { version } = doc.getSnapshot();
              const result = studio.importJSON(random.pick(CORRUPT), { recordHistory: random.chance(0.5) });
              expect(result, says).toMatchObject({ ok: false, dropped: 0, error: expect.stringMatching(/./) });
              expect(doc.getSnapshot().version, says).toBe(version);
              break;
            }
            default: {
              const step = model.next(action, page);
              expect(studio[action](), says).toBe(step !== null);
              model.travel(action, page);
              if (step) note(`${action} ${step.isMacro ? "macro" : "own"}`);
              else if (model.steps.some(({ isUndone }) => isUndone === (action === "redo"))) note(`${action} waits`);
            }
          }
        });

        // What is there, to the order of the shapes
        expect([...doc.getSnapshot().pages], says).toEqual([...model.pages]);
        // The other document is as it was, to the very objects (its tool may be another one)
        if (action !== "switchMode") expect(docs[other].getSnapshot().version, says).toBe(asleep.version);
        expect(docs[other].getSnapshot().pages, says).toBe(asleep.pages);
        expect(docs[other].getSnapshot().history, says).toBe(asleep.history);
        // What the buttons say
        const { doc: shown, history, mode: shownMode } = hook.now;
        const at = shown.getSnapshot().activePageId;
        const [undo, redo] = [models[shownMode].next("undo", at), models[shownMode].next("redo", at)];
        expect([history.canUndo, history.undoLabel, history.canRedo, history.redoLabel], says).toEqual([!!undo, undo?.label ?? null, !!redo, redo?.label ?? null]);
      }
      for (const doc of [docs.text, docs.pdf]) expect(doc.clearHistory).not.toHaveBeenCalled();
      hook.unmount();
    });
    // The cases went everywhere
    for (const what of ["undo macro", "redo macro", "undo own", "redo own", "undo waits", "redo waits"]) expect(seen.get(what), what).toBeGreaterThan(20);
  }, 120_000);
});

describe("the macro undo of a document", () => {
  const add = (doc: StudioDocument, page: string, id: string): void => void doc.transact("Draw", (tx) => tx.add(page, createRect({ id, x: 1, y: 1, width: 9, height: 9 })), { origin: "user" });
  const idsOf = (doc: StudioDocument): string[][] => doc.pageIds.map((page) => doc.getPageSnapshot(page).map(({ id }) => id));
  const clearAll = (doc: StudioDocument): void =>
    void getMacroUndo(doc).recordMacro("Clear", (tx) => {
      for (const page of doc.pageIds) for (const { id } of doc.getPageSnapshot(page)) tx.remove(id);
    });

  it("waits for a later edit of one of its pages, and does not go past it", () => {
    const doc = createPages(["1", "2"]);
    const macro = getMacroUndo(doc);
    add(doc, "1", "a");
    add(doc, "2", "b");
    clearAll(doc);
    add(doc, "2", "c");
    expect(macro.canUndo).toBe(false);
    expect(macro.undo()).toBe(false);
    expect(idsOf(doc)).toEqual([[], ["c"]]);
    expect(macro.undo("2")).toBe(true);
    expect(macro.undoLabel).toBe("Clear");
    expect(macro.undo()).toBe(true);
    expect(idsOf(doc)).toEqual([["a"], ["b"]]);
    expect(macro.redo()).toBe(true);
    expect(idsOf(doc)).toEqual([[], []]);
  });

  it("knows of what the document's own undo did beside it", () => {
    const doc = createPages(["1", "2"]);
    const macro = getMacroUndo(doc);
    add(doc, "1", "a");
    add(doc, "2", "b");
    clearAll(doc);
    add(doc, "1", "c");
    doc.undo();
    expect(macro.undoLabel).toBe("Clear");
    doc.redo();
    expect(macro.undoLabel).toBe("Draw");
  });

  it("forgets what was undone with `clearRedo` and with any new edit", () => {
    const doc = createPages(["1", "2", "3"]);
    const macro = getMacroUndo(doc);
    add(doc, "1", "a");
    add(doc, "2", "b");
    clearAll(doc);
    macro.undo();
    expect(macro.redoLabel).toBe("Clear");
    macro.clearRedo();
    expect(macro.canRedo).toBe(false);
    clearAll(doc);
    macro.undo();
    add(doc, "3", "c");
    expect(macro.canRedo).toBe(false);
  });

  it("ends the undo of a loaded drawing's pages, and of no others", () => {
    const doc = createPages(["1", "2"]);
    const macro = getMacroUndo(doc);
    add(doc, "1", "a");
    add(doc, "2", "b");
    macro.recordMacro("Load", (tx) => tx.remove("a"), { origin: "host", recordHistory: false });
    expect(macro.undo("1")).toBe(false);
    expect(macro.undo("2")).toBe(true);
    expect(idsOf(doc)).toEqual([[], []]);
  });

  it("does not wait for a step the host has wiped", () => {
    const doc = createPages(["1", "2"]);
    const macro = getMacroUndo(doc);
    add(doc, "2", "b");
    add(doc, "1", "a");
    clearAll(doc);
    macro.undo();
    macro.undo();
    expect(macro.redoLabel).toBe("Draw");
    doc.clearHistory();
    expect(macro.redoLabel).toBe("Clear");
  });

  it("does nothing while the document is read-only, and tells one state as one object", () => {
    const doc = createPages(["1", "2"]);
    const macro = getMacroUndo(doc);
    add(doc, "1", "a");
    add(doc, "2", "b");
    clearAll(doc);
    expect(macro.getState()).toBe(macro.getState());
    expect(getMacroUndo(doc)).toBe(macro);
    doc.setReadOnly(true);
    expect([macro.canUndo, macro.undo()]).toEqual([false, false]);
  });
});
