import { describe, expect, it } from "vitest";
import { HISTORY_LIMIT, createHistory } from "../history";
import type { Step } from "../history";

const step = (label: string): Step => ({ label, before: [], after: [] });

describe("the history of a visit", () => {
  it("starts empty: nothing to undo or redo", () => {
    const history = createHistory();
    expect(history.peekUndo()).toBeUndefined();
    expect(history.peekRedo()).toBeUndefined();
    expect(history.undo()).toBeUndefined();
    expect(history.redo()).toBeUndefined();
  });

  it("undoes the last step first, and redoes in the order undone", () => {
    const history = createHistory();
    history.record(step("add note 1"));
    history.record(step("add note 2"));
    expect(history.peekUndo()?.label).toBe("add note 2");
    expect(history.undo()?.label).toBe("add note 2");
    expect(history.peekUndo()?.label).toBe("add note 1");
    expect(history.peekRedo()?.label).toBe("add note 2");
    expect(history.undo()?.label).toBe("add note 1");
    expect(history.redo()?.label).toBe("add note 1");
    expect(history.redo()?.label).toBe("add note 2");
    expect(history.redo()).toBeUndefined();
  });

  it("drops what could be redone when a new step is recorded", () => {
    const history = createHistory();
    history.record(step("add note 1"));
    history.undo();
    expect(history.peekRedo()?.label).toBe("add note 1");
    history.record(step("add note 2"));
    expect(history.peekRedo()).toBeUndefined();
    expect(history.peekUndo()?.label).toBe("add note 2");
  });

  it("keeps the most recent steps only", () => {
    const history = createHistory(3);
    for (const n of [1, 2, 3, 4, 5]) history.record(step(`step ${n}`));
    expect([history.undo()?.label, history.undo()?.label, history.undo()?.label, history.undo()]).toEqual(["step 5", "step 4", "step 3", undefined]);
    expect(HISTORY_LIMIT).toBeGreaterThanOrEqual(50);
  });

  it("is empty again after clear", () => {
    const history = createHistory();
    history.record(step("add note 1"));
    history.undo();
    history.clear();
    expect(history.peekUndo()).toBeUndefined();
    expect(history.peekRedo()).toBeUndefined();
  });
});
