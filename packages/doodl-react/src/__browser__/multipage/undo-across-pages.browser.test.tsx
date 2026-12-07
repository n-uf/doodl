/**
 * Undo across pages. Flip rule: every `it.fails` here is red the moment its behaviour exists, so the stage named on it flips it to `it` in that same stage.
 *
 * Pages that are views of one document share one history and one keyboard: one Ctrl+Z undoes the
 * latest step wherever it was made, steps undo in the order they were made across pages, a page
 * that is not mounted still takes part, and keys count only while focus is in the document (or
 * nowhere). Today every page has its own history and listens to the keys on window, so one key
 * press undoes one step per page. (A3 is the page-aware line's S0 test of that name;
 * `two-page.browser.test.tsx` holds its wrapped form. A3 flips at the later of stages 4 and 5, and
 * the stage that flips it removes that wrapper in the same change.)
 *
 * Every `it.fails` here flips at the later of stages 4 and 5: the keys are the document's input
 * binder (stage 5), and the history they act on is the document's, which the pages reach through
 * stage 4's views. Stage 4's two-views adapter alone, without keys, cannot flip any of them; stage
 * 5 alone, without the views, cannot either. Whichever of the two merges second flips them (stage 5
 * can run beside stage 4).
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
  // Flips at the later of stages 4 and 5.
  it.fails("A3: one Ctrl+Z undoes one step, not one per page", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    await drawRect(hn(), 2, RECT_2.from, RECT_2.to);
    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().pageShapes(2)).toHaveLength(1);

    await pressUndo();

    // the latest step (the page 2 rect) is undone, the page 1 rect stays
    expect(hn().pageShapes(2)).toHaveLength(0);
    expect(hn().pageShapes(1)).toHaveLength(1);
  });

  // Flips at the later of stages 4 and 5.
  it.fails("undo order across pages: the move, then the page 2 rect, then the page 1 rect, one step per key; redo walks back", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    await drawRect(hn(), 2, RECT_2.from, RECT_2.to);
    const original = { ...rectsOf(hn(), 1)[0]! };
    await hn().update({ tool: "select" });
    const mid = inside(RECT_1);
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

  // Flips at the later of stages 4 and 5.
  it.fails("Shift-select a mark on each page, Delete removes both, one Ctrl+Z restores both", async () => {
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

  // Flips at the later of stages 4 and 5 (the document outlives a page that scrolled away; its binder gets the key).
  it.fails("unmount page 1, Ctrl+Z: the document undoes the page 1 rect, the host hears page 1, remounted it shows the result", async () => {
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
  // Flips at the later of stages 4 and 5 (the input binder focuses the root on a press).
  it.fails("a press on a page moves focus into the document root", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);

    expect(document.activeElement).toBe(hn().root());
  });

  // Flips at the later of stages 4 and 5 (the binder keeps keys away after a press outside the root, with BODY focused).
  it.fails("keys do not reach the document after a press outside the root with nothing focused", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    expect(hn().canUndo()).toBe(true);

    await userEvent.click(hn().outsideArea());
    await settle();
    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();

    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().canUndo()).toBe(true);
  });

  // Holds today: the engines ignore keys aimed at a text field. It must keep holding when the document
  // takes the keys (the binder ignores an editable target outside the root); a plain `it`, not a target.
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
