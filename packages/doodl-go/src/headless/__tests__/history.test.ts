// @vitest-environment jsdom
/** Property 1: two documents apart from each other, and the undo of their pages, against a model of plain lists. */
import type { AnnotationShape } from "@n-uf/doodl-react";
import { createRect } from "@n-uf/doodl/shapes";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { useStudioController } from "../studio-controller";
import type { ArrangeAction, DoodleGoMode, StudioController, StudioDocument, StudioOptions } from "../types";
import { fakePdfMode, renderHook } from "./harness";
import { forAll, type Random } from "./random";

type Pages = ReadonlyMap<string, readonly AnnotationShape[]>;

interface ModelStep {
  readonly id: number;
  readonly label: string;
  /** The pages it changed, as they were and as they are. */
  readonly before: Pages;
  readonly after: Pages;
  isUndone: boolean;
}

const isOn = (step: ModelStep, pages: Iterable<string>): boolean => [...pages].some((page) => step.before.has(page));

/**
 * One document as lists. A step is on every page it changed, and goes back as a whole when no later step that stands is on one of them.
 *
 * `routed` is a clearing or an import made from a page it did not change: the studio's undo takes it first, and its redo brings
 * it back, until there is another change, another page is active, or somebody else plays a step on one of its pages.
 */
class Model {
  pages: Pages;
  steps: ModelStep[] = [];
  count = 0;
  routed: ModelStep | null = null;
  constructor(doc: StudioDocument) {
    this.pages = new Map(doc.getSnapshot().pages);
  }
  /** The steps that stand or were undone, the one to play first at the start. */
  stack(direction: "undo" | "redo"): ModelStep[] {
    const isUndo = direction === "undo";
    return this.steps.filter((step) => step.isUndone !== isUndo).sort((a, b) => (isUndo ? b.id - a.id : a.id - b.id));
  }
  /** Forgets the steps on these pages, and those that could only be played after one of them. */
  forget(direction: "undo" | "redo", pages: readonly string[]): void {
    const gone: ModelStep[] = [];
    for (const step of this.stack(direction)) if (isOn(step, pages) || gone.some((other) => isOn(step, other.before.keys()))) gone.push(step);
    this.steps = this.steps.filter((step) => !gone.includes(step));
  }
  /** Takes over a change that was made, and gives the pages it changed. */
  private take(after: Pages): { readonly changed: string[]; readonly before: Pages } {
    const before = this.pages;
    this.pages = after;
    return { before, changed: [...after.keys()].filter((page) => JSON.stringify(after.get(page)) !== JSON.stringify(before.get(page) ?? [])) };
  }
  /** A change that is a step of undo. `from`: the active page, for a change of many pages. */
  record(label: string, after: Pages, from?: string): void {
    const { changed, before } = this.take(after);
    if (!changed.length) return;
    this.forget("redo", changed);
    const only = (pages: Pages): Pages => new Map(changed.map((page) => [page, pages.get(page) ?? []]));
    const step = { id: ++this.count, label, before: only(before), after: only(after), isUndone: false };
    this.steps.push(step);
    this.routed = from !== undefined && !changed.includes(from) ? step : null;
  }
  /** A change that is none, and ends the undo of the pages it changed. */
  load(after: Pages): string[] {
    const { changed } = this.take(after);
    if (changed.length) this.routed = null;
    this.forget("undo", changed);
    this.forget("redo", changed);
    return changed;
  }
  /** The first step on the page, unless one before it is on another of its pages. */
  next(direction: "undo" | "redo", page: string): ModelStep | null {
    const stack = this.stack(direction);
    const step = stack.find((one) => isOn(one, [page]));
    return step && stack.find((one) => isOn(one, step.before.keys())) === step ? step : null;
  }
  /** By the document's own undo. */
  travel(direction: "undo" | "redo", page: string): boolean {
    const step = this.next(direction, page);
    if (!step) return false;
    if (this.routed && isOn(this.routed, step.before.keys())) this.routed = null;
    this.play(step, direction);
    return true;
  }
  private play(step: ModelStep, direction: "undo" | "redo"): void {
    step.isUndone = direction === "undo";
    this.pages = new Map([...this.pages, ...(step.isUndone ? step.before : step.after)]);
  }
  /** What the studio's own buttons would play. */
  nextOfStudio(direction: "undo" | "redo", page: string): ModelStep | null {
    return this.routed?.isUndone === (direction === "redo") ? this.routed : this.next(direction, page);
  }
  travelOfStudio(direction: "undo" | "redo", page: string): boolean {
    const step = this.nextOfStudio(direction, page);
    if (!step) return false;
    if (step !== this.routed) this.routed = null;
    this.play(step, direction);
    return true;
  }
}

const ACTIONS = ["draw", "draw", "draw", "restyle", "drag", "arrange", "delete", "switchMode", "switchPage", "clearPage", "clearDocument", "importJSON", "importJSON", "corrupt", "undo", "undo", "undo", "undo", "undo", "redo", "redo", "redo", "redo", "travel", "travel"] as const;
const ARRANGE: readonly ArrangeAction[] = ["bringToFront", "bringForward", "sendBackward", "sendToBack", "rotateLeft", "rotateRight"];
const CORRUPT = ["", "{", "null", "[1", '{"format":"other"}', '{"format":"doodl.state","version":99,"pages":[]}', '{"format":"doodl.state","version":2}', '{"format":"doodl.state","version":2,"pages":[{"id":"1"}]}'];

let count = 0;
const rect = (random: Random, id = `s${++count}`): AnnotationShape => createRect({ id, x: random.int(0, 400), y: random.int(0, 600), width: random.int(5, 90), height: random.int(5, 90), style: { fill: "#fff", stroke: "none", strokeWidth: ++count } });

describe("Property 1: two documents, and undo over their pages", () => {
  it("agrees with the model after every step", () => {
    const seen = new Map<string, number>();
    const note = (what: string): void => void seen.set(what, (seen.get(what) ?? 0) + 1);
    const noteTravel = (model: Model, direction: "undo" | "redo", page: string): void => {
      const step = model.next(direction, page);
      if (step) note(`${direction} ${step.before.size > 1 ? "of several pages" : "of one page"}`);
      else if (model.stack(direction).some((one) => isOn(one, [page]))) note(`${direction} waits`);
    };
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
        /** The pages whose undo may be wiped: those an import without undo has changed. */
        let wiped: string[] = [];
        vi.mocked(doc.clearHistory).mockClear();

        act(() => {
          switch (action) {
            case "draw":
              doc.transact("Draw", (tx) => tx.add(page, rect(random)), { origin: "user" });
              model.record("Draw", now());
              break;
            case "restyle":
              if (!shapes.length) break;
              doc.transact("Style", (tx) => tx.update(random.pick(shapes).id, { style: { fill: "#000", strokeWidth: ++count } }), { origin: "user" });
              model.record("Style", now());
              break;
            case "drag": {
              // Three moves of one slider are one step.
              if (!shapes.length) break;
              const { id } = random.pick(shapes);
              const coalesceKey = `drag${++count}`;
              for (let i = 0; i < 3; i++) doc.transact("Style", (tx) => tx.update(id, { style: { fill: "#000", strokeWidth: ++count } }), { origin: "user", coalesceKey });
              model.record("Style", now());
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
              model.record(label, now());
              break;
            }
            case "delete":
              if (!shapes.length) break;
              doc.select([random.pick(shapes).id]);
              doc.deleteSelection();
              model.record("Delete", now());
              break;
            case "switchMode":
              studio.setMode(other);
              break;
            case "switchPage": {
              const next = random.pick(doc.pageIds);
              doc.setActivePage(next);
              if (next !== page) model.routed = null;
              break;
            }
            case "clearPage":
              expect(studio.clear("page"), says).toBe(shapes.length > 0);
              model.record("Clear", new Map([...model.pages, [page, []]]));
              break;
            case "clearDocument":
              expect(studio.clear("document"), says).toBe([...model.pages.values()].some((on) => on.length > 0));
              model.record("Clear", new Map([...model.pages].map(([id]) => [id, []])), page);
              break;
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
              if (recordHistory) model.record("Import", after, page);
              else {
                const kept = model.steps.length;
                wiped = model.load(after);
                if (wiped.length && model.steps.length) note("load keeps");
                if (model.steps.length < kept) note("load ends");
              }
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
            case "travel":
              // A few in a row by the document's own undo, also of pages that are not the active one
              for (let i = random.int(2, 6); i > 0; i--) {
                const direction = random.chance(0.6) ? "undo" : "redo";
                const there = random.pick(doc.pageIds);
                noteTravel(model, direction, there);
                expect(doc[direction](there), `${says} ${direction} ${there}`).toBe(model.travel(direction, there));
              }
              break;
            default:
              if (model.nextOfStudio(action, page) === model.routed) note(model.routed ? `${action} routed` : "nothing to play");
              else noteTravel(model, action, page);
              expect(studio[action](), says).toBe(model.travelOfStudio(action, page));
          }
        });
        expect(vi.mocked(doc.clearHistory).mock.calls.map(([id]) => id).sort(), says).toEqual(wiped.sort());

        // What is there, to the order of the shapes
        expect([...doc.getSnapshot().pages], says).toEqual([...model.pages]);
        // The other document is as it was, to the very objects (its tool may be another one)
        if (action !== "switchMode") expect(docs[other].getSnapshot().version, says).toBe(asleep.version);
        expect(docs[other].getSnapshot().pages, says).toBe(asleep.pages);
        expect(docs[other].getSnapshot().history, says).toBe(asleep.history);
        // What the buttons say
        const { doc: shown, history, mode: shownMode } = hook.now;
        const at = shown.getSnapshot().activePageId;
        const [undo, redo] = [models[shownMode].nextOfStudio("undo", at), models[shownMode].nextOfStudio("redo", at)];
        expect([history.canUndo, history.undoLabel, history.canRedo, history.redoLabel], says).toEqual([!!undo, undo?.label ?? null, !!redo, redo?.label ?? null]);
        expect([[...history.undoPageIds].sort(), [...history.redoPageIds].sort()], says).toEqual([[...(undo?.before.keys() ?? [])].sort(), [...(redo?.before.keys() ?? [])].sort()]);
        // With nothing routed they say what the document says, in the same object
        if (!models[shownMode].routed) expect(history, says).toBe(shown.getSnapshot().history);
      }
      hook.unmount();
    });
    // The cases went everywhere
    for (const what of ["undo of several pages", "redo of several pages", "undo of one page", "redo of one page", "undo waits", "redo waits", "undo routed", "redo routed", "load keeps", "load ends"]) expect(seen.get(what), what).toBeGreaterThan(20);
  }, 120_000);
});

describe("undo of what changed several pages", () => {
  const rectOf = (id: string): AnnotationShape => createRect({ id, x: 1, y: 1, width: 9, height: 9 });
  const add = (doc: StudioDocument, page: string, id: string): void => act(() => void doc.transact("Draw", (tx) => tx.add(page, rectOf(id)), { origin: "user" }));
  const idsOf = (doc: StudioDocument): string[][] => doc.pageIds.map((page) => doc.getPageSnapshot(page).map(({ id }) => id));
  const file = (pages: Record<string, readonly string[]>): string => JSON.stringify({ format: "doodl.state", version: 2, pages: Object.entries(pages).map(([id, ids]) => ({ id, shapes: ids.map(rectOf) })) });
  const start = (pageIds: readonly string[], options: StudioOptions = {}) => renderHook<StudioController, StudioOptions>(useStudioController, { pdf: fakePdfMode(pageIds), ...options });
  const run = (what: () => unknown): unknown => {
    let result: unknown;
    act(() => void (result = what()));
    return result;
  };

  it("is one step, that waits for a later edit of one of its pages", () => {
    const hook = start(["1", "2"]);
    const { doc, undo, redo, clear } = hook.now;
    add(doc, "1", "a");
    add(doc, "2", "b");
    expect(run(() => clear("document"))).toBe(true);
    add(doc, "2", "c");
    expect(hook.now.history).toBe(doc.getSnapshot().history);
    expect([hook.now.history.canUndo, run(undo)]).toEqual([false, false]);
    expect(idsOf(doc)).toEqual([[], ["c"]]);
    // The document's own undo and the studio's are one
    expect(run(() => doc.undo("2"))).toBe(true);
    expect(hook.now.history).toMatchObject({ undoLabel: "Clear", undoPageIds: ["1", "2"] });
    expect(run(undo)).toBe(true);
    expect(idsOf(doc)).toEqual([["a"], ["b"]]);
    expect(hook.now.history.redoLabel).toBe("Clear");
    expect(run(redo)).toBe(true);
    expect(idsOf(doc)).toEqual([[], []]);
    hook.unmount();
  });

  describe("made from a page it did not change", () => {
    const WAYS = {
      'clear("document")': { label: "Clear", does: ({ clear }: StudioController) => clear("document"), says: true, leaves: [[], [], []] },
      "importJSON with undo": { label: "Import", does: ({ importJSON }: StudioController) => importJSON(file({ 2: ["m"], 3: ["n"] }), { recordHistory: true }), says: { ok: true, dropped: 0 }, leaves: [[], ["m"], ["n"]] },
    };

    it.each(Object.entries(WAYS))("%s is undone and redone at once, on an empty page", (_name, { label, does, says, leaves }) => {
      const hook = start(["1", "2", "3"]);
      const { doc } = hook.now;
      add(doc, "2", "b");
      add(doc, "3", "c");
      expect(hook.now.history.canUndo).toBe(false);
      expect(run(() => does(hook.now))).toEqual(says);
      expect(idsOf(doc)).toEqual(leaves);
      expect(hook.now.history).toMatchObject({ canUndo: true, undoLabel: label, undoPageIds: ["2", "3"], canRedo: false });
      expect(run(hook.now.undo)).toBe(true);
      expect(idsOf(doc)).toEqual([[], ["b"], ["c"]]);
      expect(hook.now.history).toMatchObject({ canUndo: false, canRedo: true, redoLabel: label, redoPageIds: ["2", "3"] });
      expect(run(hook.now.redo)).toBe(true);
      expect(idsOf(doc)).toEqual(leaves);
      expect(run(hook.now.undo)).toBe(true);
      expect(doc.getSnapshot().activePageId).toBe("1");
      hook.unmount();
    });

    it("is undone before the edit of the page that came before it", () => {
      const hook = start(["1", "2", "3"]);
      const { doc } = hook.now;
      add(doc, "2", "b");
      add(doc, "1", "a");
      run(() => hook.now.importJSON(file({ 1: ["a"], 2: ["m"], 3: ["n"] }), { recordHistory: true }));
      // (page 1 holds what it held, so the import is a step of pages 2 and 3 alone)
      expect(doc.getSnapshot().history.undoLabel).toBe("Draw");
      expect(hook.now.history.undoLabel).toBe("Import");
      expect(run(hook.now.undo)).toBe(true);
      expect(idsOf(doc)).toEqual([["a"], ["b"], []]);
      expect(hook.now.history).toMatchObject({ undoLabel: "Draw", redoLabel: "Import" });
      expect(run(hook.now.undo)).toBe(true);
      expect(idsOf(doc)).toEqual([[], ["b"], []]);
      // From here on it is the undo of the page
      expect(hook.now.history).toBe(doc.getSnapshot().history);
      expect(hook.now.history.redoLabel).toBe("Draw");
      hook.unmount();
    });

    it("gives way to a later edit, to another page, and to an undo of its pages by somebody else", () => {
      const hook = start(["1", "2", "3"]);
      const { doc } = hook.now;
      const importTwice = (): void => {
        run(() => hook.now.importJSON(file({ 2: ["m"] }), { recordHistory: true }));
        run(() => hook.now.importJSON(file({ 2: ["n"] }), { recordHistory: true }));
        expect(hook.now.history.undoLabel).toBe("Import");
      };
      const expectOwn = (): void => expect(hook.now.history).toBe(doc.getSnapshot().history);
      importTwice();
      add(doc, "1", "a");
      expectOwn();
      run(() => doc.undo("1"));
      importTwice();
      act(() => doc.setActivePage("3"));
      expectOwn();
      act(() => doc.setActivePage("1"));
      expectOwn();
      importTwice();
      // The import before it has the same name, and is not the one that was made last
      expect(run(() => doc.undo("2"))).toBe(true);
      expectOwn();
      expect(run(hook.now.undo)).toBe(false);
      expect(idsOf(doc)[1]).toEqual(["m"]);
      hook.unmount();
    });

    it("stays with its document while the other mode is shown", () => {
      const hook = start(["1", "2"]);
      const { doc } = hook.now;
      add(doc, "2", "b");
      run(() => hook.now.clear("document"));
      act(() => hook.now.setMode("text"));
      expect([hook.now.history.canUndo, run(hook.now.undo)]).toEqual([false, false]);
      act(() => hook.now.setMode("pdf"));
      expect(run(hook.now.undo)).toBe(true);
      expect(idsOf(doc)).toEqual([[], ["b"]]);
      hook.unmount();
    });

    it("clears routed-travel state if doc.undo throws during routed travel", () => {
      const hook = start(["1", "2"]);
      const { doc } = hook.now;
      add(doc, "2", "b");
      run(() => hook.now.clear("document"));
      vi.spyOn(doc, "undo").mockImplementationOnce(() => {
        throw new Error("boom");
      });
      expect(() => run(hook.now.undo)).toThrow("boom");
      // Subsequent undo by somebody else on page 2 must still be observed (inRoutedTravel was reset).
      expect(hook.now.history.undoLabel).toBe("Clear");
      expect(run(() => doc.undo("2"))).toBe(true);
      expect(hook.now.history).toBe(doc.getSnapshot().history);
      hook.unmount();
    });
  });

  it("ends with a loaded drawing on the pages that changed, and on no others", () => {
    const hook = start(["1", "2", "3"]);
    const { doc, importJSON, undo } = hook.now;
    add(doc, "1", "a");
    add(doc, "2", "b");
    // (page 2 is loaded as it is)
    run(() => importJSON(file({ 1: ["n"], 2: ["b"] })));
    expect([run(undo), run(() => doc.undo("3")), run(() => doc.undo("2"))]).toEqual([false, false, true]);
    expect(idsOf(doc)).toEqual([["n"], [], []]);
    // What was undone does not come back over it either
    run(() => importJSON(file({ 1: ["n"], 2: ["m"] })));
    expect(doc.canRedo("2")).toBe(false);
    hook.unmount();
  });

  it("does not bring a replaced shape back by a step that is on another page too, or by one under it", () => {
    const hook = start(["1", "2"]);
    const { doc, importJSON, clear } = hook.now;
    add(doc, "1", "a");
    add(doc, "2", "b");
    run(() => clear("document"));
    add(doc, "2", "c");
    run(() => importJSON(file({ 1: ["n"], 2: ["c"] })));
    // The later edit of page 2 is still there to undo; the clearing went with page 1, and so did what it stood on
    expect([run(() => doc.undo("1")), run(() => doc.undo("2")), run(() => doc.undo("2"))]).toEqual([false, true, false]);
    expect(idsOf(doc)).toEqual([["n"], []]);
    hook.unmount();
  });

  it("does nothing in a read-only document, where the host can still load", () => {
    const hook = start(["1", "2"]);
    const { doc, undo, clear, importJSON } = hook.now;
    add(doc, "1", "a");
    act(() => doc.setReadOnly(true));
    expect([run(undo), run(() => clear("document"))]).toEqual([false, false]);
    expect(idsOf(doc)).toEqual([["a"], []]);
    expect(run(() => importJSON(file({ 2: ["n"] })))).toEqual({ ok: true, dropped: 0 });
    expect(idsOf(doc)).toEqual([[], ["n"]]);
    hook.unmount();
  });

  it("leaves a selection of the shapes that are still there", () => {
    const hook = start(["1", "2"]);
    const { doc, importJSON } = hook.now;
    add(doc, "1", "a");
    add(doc, "1", "b");
    act(() => void doc.select(["a", "b"]));
    run(() => importJSON(file({ 2: ["b"] }), { recordHistory: true }));
    expect(doc.getSelection()).toEqual({ ids: ["b"], byPage: new Map([["2", ["b"]]]) });
    hook.unmount();
  });
});
