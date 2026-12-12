import { describe, expect, it } from "vitest";
import { HISTORY_LIMIT, createHistory } from "../history";
import type { Step } from "../history";
import type { Note } from "../notes";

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

  describe("text typed in a comment is not a step", () => {
    // Only the id, the comment and one more field matter here: the steps hold whole notes.
    const note = (id: string, comment: string, color = "red"): Note => ({ id, comment, color }) as unknown as Note;
    const texts = (list: readonly Note[]): string[] => list.map((item) => `${item.id}:${item.comment}`);

    it("gives the typed text to the step that added the note, so redoing the add brings it back typed", () => {
      const history = createHistory();
      history.record({ label: "add note 1", before: [], after: [note("a", "")] });
      history.retext("a", "", "Make it blue");
      const step = history.undo()!;
      expect(texts(step.before)).toEqual([]);
      expect(texts(history.redo()!.after)).toEqual(["a:Make it blue"]);
    });

    it("keeps the typed text across the undo and redo of another step on a note that is still there", () => {
      const history = createHistory();
      history.record({ label: "add note 1", before: [], after: [note("a", "")] });
      history.record({ label: "change colour of note 1", before: [note("a", "")], after: [note("a", "", "blue")] });
      history.retext("a", "", "typed");
      const colour = history.undo()!;
      expect(texts(colour.before)).toEqual(["a:typed"]);
      expect(colour.before[0]).toMatchObject({ color: "red" });
      expect(texts(history.redo()!.after)).toEqual(["a:typed"]);
      history.undo();
      expect(texts(history.undo()!.after)).toEqual(["a:typed"]);
    });

    it("reaches the steps that could be redone, and a deleted note comes back with its latest text", () => {
      const history = createHistory();
      history.record({ label: "delete note 1", before: [note("a", "old")], after: [] });
      history.undo();
      history.retext("a", "old", "new");
      expect(texts(history.redo()!.before)).toEqual(["a:new"]);
      expect(texts(history.undo()!.before)).toEqual(["a:new"]);
    });

    it("stops at a step that changed the text of that note (the text edited on the page keeps its own undo)", () => {
      const history = createHistory();
      history.record({ label: "edit text of note 1", before: [note("a", "A")], after: [note("a", "B")] });
      history.record({ label: "change colour of note 1", before: [note("a", "B")], after: [note("a", "B", "blue")] });
      history.retext("a", "B", "C");
      expect(texts(history.undo()!.before)).toEqual(["a:C"]);
      const edit = history.undo()!;
      expect(texts(edit.before)).toEqual(["a:A"]);
      expect(texts(edit.after)).toEqual(["a:C"]);
    });

    it("leaves the other notes alone", () => {
      const history = createHistory();
      history.record({ label: "add note 2", before: [note("a", "x")], after: [note("a", "x"), note("b", "")] });
      history.retext("b", "", "second");
      expect(texts(history.undo()!.after)).toEqual(["a:x", "b:second"]);
    });

    it("amends the note of the last step (a mark moved while the box of a new note was open)", () => {
      const history = createHistory();
      history.record({ label: "add note 1", before: [], after: [note("a", "")] });
      history.amend("a", note("a", "", "green"));
      expect(history.peekUndo()?.after[0]).toMatchObject({ color: "green" });
      history.undo();
      expect(history.redo()?.after[0]).toMatchObject({ color: "green" });
    });

    it("amends the note in every step that holds it, so undoing another step keeps its colour (the box of a new note was open)", () => {
      const history = createHistory();
      history.record({ label: "add note 2", before: [note("a", "x")], after: [note("a", "x"), note("b", "")] });
      history.record({ label: "edit comment of note 1", before: [note("a", "x"), note("b", "")], after: [note("a", "y"), note("b", "")] });
      history.amend("b", note("b", "", "green"));
      const edit = history.undo()!;
      expect(edit.before[1]).toMatchObject({ id: "b", color: "green" });
      expect(edit.after[1]).toMatchObject({ id: "b", color: "green" });
      const add = history.undo()!;
      expect(add.before).toHaveLength(1);
      expect(add.after[1]).toMatchObject({ color: "green" });
      // The steps that could be redone hold it too (the next to redo is the add).
      expect(history.peekRedo()?.after[1]).toMatchObject({ color: "green" });
      history.amend("b", note("b", "", "blue"));
      expect(history.peekRedo()?.after[1]).toMatchObject({ color: "blue" });
    });

    it("keeps the earlier text of an edit of the text on the page, and gives redo the last typed text, also when the typing passed through the earlier text", () => {
      const history = createHistory();
      // "Fix" is edited on the page to "Fix this"; in the box " this" is deleted, then " that one" is typed.
      history.record({ label: "edit comment of note 1", before: [note("a", "Fix")], after: [note("a", "Fix this")], edit: "a" });
      history.retext("a", "Fix this", "Fix");
      history.retext("a", "Fix", "Fix that one");
      const edit = history.undo()!;
      expect(texts(edit.before)).toEqual(["a:Fix"]);
      expect(texts(history.redo()!.after)).toEqual(["a:Fix that one"]);
    });

    it("stops at an edit of the text on the page also on the side of the steps that could be redone, and the text it comes back to is the typed one", () => {
      const history = createHistory();
      history.record({ label: "edit comment of note 1", before: [note("a", "a")], after: [note("a", "b")], edit: "a" });
      history.undo();
      history.retext("a", "a", "c");
      const redo = history.peekRedo()!;
      expect(texts(redo.before)).toEqual(["a:c"]);
      expect(texts(redo.after)).toEqual(["a:b"]);
      // The edit of another note does not stop the typing in this one.
      history.clear();
      history.record({ label: "edit comment of note 2", before: [note("a", "x"), note("b", "1")], after: [note("a", "x"), note("b", "2")], edit: "b" });
      history.retext("a", "x", "y");
      expect(texts(history.peekUndo()!.after)).toEqual(["a:y", "b:2"]);
    });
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
