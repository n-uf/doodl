/**
 * Undo across pages. Flip rule: every `it.fails` here is red the moment its behaviour exists, so the stage named on it flips it to `it` in that same stage.
 *
 * Pages that are views of one document share one history and one keyboard: one Ctrl+Z undoes the
 * latest step wherever it was made, steps undo in the order they were made across pages, a page
 * that is not mounted still takes part, and keys count only while focus is in the document (or
 * nowhere). Before the document every page had its own history and listened to the keys on window,
 * so one key press undid one step per page. (A3 is the page-aware line's S0 test of that name. It
 * flipped at stage 3, which also removed its wrapped form from `two-page.browser.test.tsx`.)
 *
 * A3 flipped at stage 3, the key arbiter (one per window, the most recently pressed instance acts on
 * a key; ruling section 3, RULED.md row 15), before any document existed.
 *
 * Every other test here flipped at stage 5, the later of stages 4 and 5: the keys are the
 * document's input binder (`bindDocumentInput`, stage 5), and the history they act on is the
 * document's, which the pages reach through stage 4's views. The harness (`adapter.tsx`) is on the
 * document with the binder on its root, so the file has no `it.fails` left.
 */

import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountMultiPage, type MultiPageHarness } from "./adapter";
import {
  click,
  drag,
  drawRect,
  inside,
  pressDelete,
  pressRedo,
  pressUndo,
  RECT_1,
  RECT_2,
  rectsOf,
  settle,
  type PositionedClick,
} from "./input";

let h: MultiPageHarness | null = null;
function hn(): MultiPageHarness {
  if (!h) throw new Error("harness is not mounted");
  return h;
}

beforeEach(async () => {
  h = await mountMultiPage({ scale: 1, tool: "rect" });
});
afterEach(() => {
  h?.unmount();
  h = null;
});

describe("one history across two pages", () => {
  // Flipped at stage 3 (the key arbiter; see the header).
  it("A3: one Ctrl+Z undoes one step, not one per page", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    await drawRect(hn(), 2, RECT_2.from, RECT_2.to);
    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().pageShapes(2)).toHaveLength(1);

    await pressUndo();

    // the latest step (the page 2 rect) is undone, the page 1 rect stays
    expect(hn().pageShapes(2)).toHaveLength(0);
    expect(hn().pageShapes(1)).toHaveLength(1);
  });

  // Flipped at stage 5 (not at stage 3: the drag on page 1 is the last press, so the arbiter sent
  // both undos to page 1's own engine).
  it("undo order across pages: the move, then the page 2 rect, then the page 1 rect, one step per key; redo walks back", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    await drawRect(hn(), 2, RECT_2.from, RECT_2.to);
    const original = { ...rectsOf(hn(), 1)[0]! };
    await hn().update({ tool: "select" });
    const mid = inside(RECT_1);
    // develop's rule (kept at stage 4): a press on a mark selects it, the next press drags it
    await click(hn(), 1, mid);
    await drag(hn(), 1, mid, { x: mid.x + 40, y: mid.y + 10 });
    expect(rectsOf(hn(), 1)[0]!.x).toBeCloseTo(original.x + 40, 0);

    // 1st undo reverts the move only
    await pressUndo();
    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().pageShapes(2)).toHaveLength(1);
    expect(rectsOf(hn(), 1)[0]!.x).toBeCloseTo(original.x, 0);

    // 2nd undo removes the page 2 rect
    await pressUndo();
    expect(hn().pageShapes(2)).toHaveLength(0);
    expect(hn().pageShapes(1)).toHaveLength(1);

    // 3rd undo removes the page 1 rect
    await pressUndo();
    expect(hn().pageShapes(1)).toHaveLength(0);
    expect(hn().canUndo()).toBe(false);

    // and redo walks back in the same order, one step per key
    await pressRedo();
    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().pageShapes(2)).toHaveLength(0);
    await pressRedo();
    expect(hn().pageShapes(2)).toHaveLength(1);
  });

  // Flipped at stage 5.
  it("Shift-select a mark on each page, Delete removes both, one Ctrl+Z restores both", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    await drawRect(hn(), 2, RECT_2.from, RECT_2.to);
    await hn().update({ tool: "select" });
    await click(hn(), 1, inside(RECT_1));
    await userEvent.keyboard("{Shift>}");
    await userEvent.click(hn().canvas(2), {
      position: { ...inside(RECT_2) },
    } as PositionedClick);
    await userEvent.keyboard("{/Shift}");
    await settle();

    // (that the Shift-pick makes a two-page selection is `cross-page-selection`'s test)
    await pressDelete();
    expect(hn().pageShapes(1)).toHaveLength(0);
    expect(hn().pageShapes(2)).toHaveLength(0);

    await pressUndo();
    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().pageShapes(2)).toHaveLength(1);
    // the delete was one step: the next key undoes the page 2 draw, the one before it
    await pressUndo();
    expect(hn().pageShapes(2)).toHaveLength(0);
    expect(hn().pageShapes(1)).toHaveLength(1);
  });

  // Flipped at stage 5 (the document outlives a page that scrolled away; its binder gets the key).
  it("unmount page 1, Ctrl+Z: the document undoes the page 1 rect, the host hears page 1, remounted it shows the result", async () => {
    await drawRect(hn(), 2, RECT_2.from, RECT_2.to);
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    expect(hn().pageShapes(1)).toHaveLength(1);
    await hn().update({ page1: false });
    hn().root().focus();
    const heard = hn().log.length;

    await pressUndo();

    expect(hn().pageShapes(1)).toHaveLength(0);
    expect(hn().pageShapes(2)).toHaveLength(1);
    const events = hn().log.slice(heard);
    expect(events.map((e) => e.page)).toEqual([1]);
    expect(events[0]?.origin).toBe("undo");
    expect(events[0]?.shapes).toHaveLength(0);

    await hn().update({ page1: true });
    expect(hn().pageShapes(1)).toHaveLength(0);

    // the remounted page takes part again
    hn().root().focus();
    await pressRedo();
    expect(hn().pageShapes(1)).toHaveLength(1);
  });
});

describe("the keys belong to the document root", () => {
  // Flipped at stage 5 (the input binder focuses the root on a press).
  it("a press on a page moves focus into the document root", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);

    expect(document.activeElement).toBe(hn().root());
  });

  // Flipped at stage 5 (the binder keeps keys away after a press outside the root, with BODY focused).
  it("keys do not reach the document after a press outside the root with nothing focused", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    expect(hn().canUndo()).toBe(true);

    await userEvent.click(hn().outsideArea());
    await settle();
    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();

    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().canUndo()).toBe(true);
  });

  // Held before the document (the engines ignored keys aimed at a text field) and holds with the
  // binder (it ignores an editable target outside the root); always a plain `it`, never a target.
  it("keys are ignored while an input outside the root has focus; the selection stays", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    expect(hn().selection().ids).toHaveLength(1);

    await userEvent.click(hn().outsideInput());
    expect(document.activeElement).toBe(hn().outsideInput());
    await userEvent.keyboard("{Backspace}{Delete}");
    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();

    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().canUndo()).toBe(true);
    // clicking outside the root keeps the selection (a toolbar can act on it)
    expect(hn().selection().ids).toHaveLength(1);
  });
});
