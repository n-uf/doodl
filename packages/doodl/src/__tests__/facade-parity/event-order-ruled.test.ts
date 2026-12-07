// @vitest-environment jsdom
/**
 * Facade parity, part 8: the RULED events (engine stage 0b; n-uf/doodl#95, section 14).
 *
 * Stage 0 pinned how events behave today, surprises included (`events.test.ts`, the tests marked `TODAY`).
 * The council fixed those at the engine swap, so the ruled versions are here, next to them:
 *
 *   - ONE written event order (items 2 and 3): for every committed change (draw, edit, delete, undo, redo, host
 *     transaction) the change is applied and recorded first, then `shapesChange`, `stateChange`,
 *     `selectionChange` (only if the ordered list of selected ids differs), `historyChange` (whenever the history
 *     itself changed: an entry recorded, undone, redone, coalesced, cleared or dropped at the limit, so a second
 *     draw in a row fires it again; section 15 item 1). The order also covers `setShapes`, `setState`,
 *     `importJSON` and `initialState`; host syncs and loads record no history and fire no `historyChange`, and a
 *     sync or load that is structurally equal to the current shapes fires nothing (section 15 item 2).
 *     Inside any handler `getShapes()`, the selection and `canUndo()` already show the new state. A per-move
 *     `shapesChange` of a drag still sees `canUndo()` false (undo is refused while the pointer is down).
 *   - `stateChange` fires once per committed change, so once when a move or a resize ends, and not on each
 *     drag move (item 1).
 *   - Listeners are isolated (item 9): each listener is called on its own; an error is re-thrown
 *     asynchronously (`reportError`, `queueMicrotask` where that is missing), and nothing else is skipped.
 *
 * Every test here that fails today is a `test.fails`: stage 6 (the facade runs on the document, whose emitter
 * is fixed at stage 2: `document/__tests__/ruled-events.test.ts`) turns it into a plain `test`, in the same
 * change. A `test.fails` that starts to pass is red on purpose. The tests marked `TODAY` in `events.test.ts` and
 * the other parity files retire in that change. See RULED.md.
 */

import { describe, expect, test, vi } from "vitest";
import { addTwoRects, down, drag, make, move, up, useRig } from "./harness";

useRig();

const HISTORY = "historyChange";
const SHAPES = "shapesChange";
const SELECTION = "selectionChange";
const STATE = "stateChange";

const rect = (id: string, x = 300): never => ({ id, type: "rect", x, y: 10, width: 20, height: 20, style: {} }) as never;

/** Two rects "a" and "b", "a" selected, history empty, log empty */
function ready(options = {}): ReturnType<typeof make> {
  const rig = make(options);
  addTwoRects(rig.doodl);
  rig.doodl.select(["a"]);
  rig.log.clear();
  return rig;
}

describe("the ruled event order of each operation", () => {
  // selectionChange only where the selection changed: "a" is selected, and these operations keep or drop it
  const rows: Array<[string, (r: ReturnType<typeof make>) => void, string[]]> = [
    ["addShape", (r) => r.doodl.addShape(rect("c")), [SHAPES, STATE, HISTORY]],
    ["removeShape of the selected shape", (r) => r.doodl.removeShape("a"), [SHAPES, STATE, SELECTION, HISTORY]],
    ["deleteSelected", (r) => r.doodl.deleteSelected(), [SHAPES, STATE, SELECTION, HISTORY]],
    ["clearAll", (r) => r.doodl.clearAll(), [SHAPES, STATE, SELECTION, HISTORY]],
    ["updateShapes that changes a shape", (r) => r.doodl.updateShapes([{ id: "a", updates: { x: 60 } as never }]), [SHAPES, STATE, HISTORY]],
    ["setShapes that drops the selected shape", (r) => r.doodl.setShapes([rect("x")]), [SHAPES, STATE, SELECTION]],
    ["setState that drops the selected shape", (r) => r.doodl.setState({ version: 1, shapes: [rect("x")] }), [SHAPES, STATE, SELECTION]],
    ["importJSON that drops the selected shape", (r) => r.doodl.importJSON(JSON.stringify({ shapes: [rect("x")] })), [SHAPES, STATE, SELECTION]],
    ["setShapes that adds a shape and keeps the selection", (r) => r.doodl.setShapes([...r.doodl.getAllShapes(), rect("x")]), [SHAPES, STATE]],
  ];

  for (const [name, run, expected] of rows) {
    test.fails(`RULED (flips at stage 6): ${name}`, () => {
      const rig = ready();
      run(rig);
      expect(rig.log.names()).toEqual(expected);
    });
  }

  // RULED (section 15 item 2): a sync or a load that is structurally equal to what is there changes nothing and fires
  // nothing, so a controlled host that re-syncs on every change does not loop. Fails today (three events each).
  test.fails("RULED (flips at stage 6): an equal setShapes, setState or importJSON fires nothing", () => {
    const rig = ready();
    rig.doodl.setShapes(rig.doodl.getAllShapes());
    expect(rig.log.events).toEqual([]);
    rig.doodl.setState(rig.doodl.getState());
    expect(rig.log.events).toEqual([]);
    rig.doodl.importJSON(rig.doodl.exportJSON());
    expect(rig.log.events).toEqual([]);
    expect(rig.doodl.getSelectedIds()).toEqual(["a"]);
  });

  // RULED (section 15 item 1): historyChange fires whenever the history changed, not only when canUndo/canRedo
  // flip: a second addShape in a row (canUndo is true before and after) fires it again.
  test.fails("RULED (flips at stage 6): a second addShape in a row fires historyChange again, after shapesChange and stateChange", () => {
    const rig = ready();
    rig.doodl.addShape(rect("c"));
    rig.log.clear();
    rig.doodl.addShape(rect("d", 340));
    expect(rig.log.names()).toEqual([SHAPES, STATE, HISTORY]);
    rig.log.clear();
    rig.doodl.undo(); // canUndo stays true
    expect(rig.doodl.canUndo()).toBe(true);
    expect(rig.log.names()).toEqual([SHAPES, STATE, HISTORY]);
  });

  test.fails("RULED (flips at stage 6): undo and redo: shapesChange, stateChange, historyChange; selectionChange only when the selected ids changed", () => {
    const rig = ready();
    rig.doodl.addShape(rect("c"));
    rig.log.clear();
    rig.doodl.undo(); // the selection ["a"] is the same before and after
    expect(rig.log.names()).toEqual([SHAPES, STATE, HISTORY]);
    rig.log.clear();
    rig.doodl.redo();
    expect(rig.log.names()).toEqual([SHAPES, STATE, HISTORY]);

    // a step that changed the selection: undo and redo restore it, so selectionChange fires between state and history
    rig.doodl.select(["a"]);
    rig.doodl.deleteSelected();
    rig.log.clear();
    rig.doodl.undo();
    expect(rig.doodl.getSelectedIds()).toEqual(["a"]);
    expect(rig.log.names()).toEqual([SHAPES, STATE, SELECTION, HISTORY]);
    rig.log.clear();
    rig.doodl.redo();
    expect(rig.log.names()).toEqual([SHAPES, STATE, SELECTION, HISTORY]);
  });

  test.fails("RULED (flips at stage 6): a drawing with the mouse: shapesChange, stateChange, selectionChange (the new shape), historyChange", () => {
    const { canvas, log } = make({ initialTool: "rect" });
    drag(canvas, [50, 50], [150, 120]);
    expect(log.names()).toEqual([SHAPES, STATE, SELECTION, HISTORY]);
  });
});

describe("inside any change handler the instance already shows the new state", () => {
  type Snapshot = { ids: string[]; selected: string[]; canUndo: boolean; canRedo: boolean };

  /** Run `act` with a handler on each change event; return what each handler saw and what was there at the end */
  function observe(
    rig: ReturnType<typeof make>,
    act: () => void
  ): { seen: Array<[string, Snapshot]>; final: Snapshot } {
    const { doodl } = rig;
    const seen: Array<[string, Snapshot]> = [];
    const snap = (): Snapshot => ({
      ids: doodl.getAllShapes().map((s) => s.id),
      selected: doodl.getSelectedIds(),
      canUndo: doodl.canUndo(),
      canRedo: doodl.canRedo(),
    });
    for (const name of [SHAPES, STATE, SELECTION, HISTORY] as const) doodl.on(name, (() => seen.push([name, snap()])) as never);
    act();
    return { seen, final: snap() };
  }

  test.fails("RULED (flips at stage 6): after a drawing, an undo and a redo every handler sees the final state, canUndo() included", () => {
    const rig = make({ initialTool: "rect" });
    for (const [label, act] of [
      ["draw", () => drag(rig.canvas, [50, 50], [150, 120])],
      ["undo", () => rig.doodl.undo()],
      ["redo", () => rig.doodl.redo()],
    ] as const) {
      const { seen, final } = observe(rig, act);
      expect(seen.length, label).toBeGreaterThan(0);
      for (const [name, snapshot] of seen) expect(snapshot, `${label}: ${name}`).toEqual(final);
    }
  });

  test.fails("RULED (flips at stage 6): historyChange of an undo fires after the shapes are put back: a handler reading getShapes sees them", () => {
    const { doodl, log } = make();
    doodl.addShape(rect("a"));
    let seenInHistoryChange: string[] = [];
    let seenInShapesChange: string[] = [];
    doodl.on("historyChange", () => {
      seenInHistoryChange = doodl.getShapes().map((s) => s.id);
    });
    doodl.on("shapesChange", () => {
      seenInShapesChange = doodl.getShapes().map((s) => s.id);
    });
    log.clear();
    doodl.undo();
    expect(seenInShapesChange).toEqual([]);
    expect(seenInHistoryChange).toEqual([]);
  });

  test.fails("RULED (flips at stage 6): canUndo() is true inside shapesChange of a finished drawing", () => {
    const { doodl, canvas } = make({ initialTool: "rect" });
    const inside: boolean[] = [];
    doodl.on("shapesChange", () => inside.push(doodl.canUndo()));
    drag(canvas, [50, 50], [150, 120]);
    expect(inside).toEqual([true]);
  });

  test("the per-move shapesChange of a drag still sees canUndo() false: undo is refused while the pointer is down", () => {
    const { doodl, canvas } = ready();
    const inside: boolean[] = [];
    doodl.on("shapesChange", () => inside.push(doodl.canUndo()));
    down(canvas, 100, 90);
    move(110, 100);
    move(130, 120);
    expect(inside).toEqual([false, false]);
    up(130, 120);
  });
});

describe("stateChange fires once when a move or a resize ends", () => {
  test.fails("RULED (flips at stage 6): a move: no stateChange on a drag move, one at the end, before historyChange", () => {
    const { canvas, log } = ready();
    down(canvas, 100, 90);
    move(110, 100);
    move(130, 120);
    expect(log.count(STATE)).toBe(0);
    up(130, 120);
    expect(log.count(STATE)).toBe(1);
    expect(log.names().slice(-2)).toEqual([STATE, HISTORY]);
  });

  test.fails("RULED (flips at stage 6): a resize from a handle: one stateChange, at the release", () => {
    const { doodl, canvas, log } = ready();
    drag(canvas, [150, 130], [170, 150]); // the bottom-right handle of "a"
    expect(doodl.getAllShapes()[0]).toMatchObject({ x: 50, y: 50, width: 120, height: 100 });
    expect(log.count(STATE)).toBe(1);
    expect(log.names().slice(-2)).toEqual([STATE, HISTORY]);
  });
});

describe("listeners are isolated from each other", () => {
  test.fails("RULED (flips at stage 6): a listener that throws does not stop the others or the other events; the error is re-thrown asynchronously", async () => {
    const reported: unknown[] = [];
    vi.stubGlobal("reportError", (error: unknown) => reported.push(error));
    const { doodl, log } = make();
    const boom = new Error("boom");
    doodl.on("shapesChange", () => {
      throw boom;
    });
    const boom2 = new Error("boom 2");
    doodl.on("stateChange", () => {
      throw boom2;
    });
    const later: string[] = [];
    doodl.on("shapesChange", () => later.push("later"));

    expect(() => doodl.addShape(rect("a"))).not.toThrow();
    expect(doodl.getAllShapes().map((s) => s.id)).toEqual(["a"]);
    expect(later).toEqual(["later"]);
    expect(log.names()).toEqual([SHAPES, STATE, HISTORY]); // stateChange and historyChange still fire

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reported).toEqual([boom, boom2]); // every error is reported, not only the first
  });

  // RULED (section 15 item 6): where `reportError` is missing the error is re-thrown in a queueMicrotask. The test
  // collects the queued callbacks instead of letting them throw into the runner. Fails today (the call throws).
  test.fails("RULED (flips at stage 6): with no reportError each error is re-thrown in its own queueMicrotask", () => {
    // really missing (not set to undefined), so an `in` check and a `typeof` check both see it absent
    const savedReportError = Object.getOwnPropertyDescriptor(globalThis, "reportError");
    delete (globalThis as { reportError?: unknown }).reportError;
    const queued: Array<() => void> = [];
    vi.stubGlobal("queueMicrotask", (callback: () => void) => queued.push(callback));
    try {
      const { doodl, log } = make();
      const boom = new Error("boom");
      const boom2 = new Error("boom 2");
      doodl.on("shapesChange", () => {
        throw boom;
      });
      doodl.on("stateChange", () => {
        throw boom2;
      });
      const later: string[] = [];
      doodl.on("shapesChange", () => later.push("later"));

      expect(() => doodl.addShape(rect("a"))).not.toThrow();
      expect(later).toEqual(["later"]);
      expect(log.names()).toEqual([SHAPES, STATE, HISTORY]);
      // the engine may queue other work; only what throws is an error being re-thrown
      const thrown = queued.flatMap((callback) => {
        try {
          callback();
          return [];
        } catch (error) {
          return [error];
        }
      });
      expect(thrown).toEqual([boom, boom2]);
    } finally {
      vi.unstubAllGlobals();
      if (savedReportError) Object.defineProperty(globalThis, "reportError", savedReportError);
    }
  });
});
