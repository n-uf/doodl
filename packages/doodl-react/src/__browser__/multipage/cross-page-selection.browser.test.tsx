/**
 * One selection across pages. Flip rule: every `it.fails` here is red the moment its behaviour exists, so the stage named on it flips it to `it` in that same stage.
 *
 * Pages that are views of one document share one selection: a mark picked on page 2 deselects the
 * mark on page 1, a click in the gap outside every page clears it, and Delete removes only what is
 * selected. Today each page has its own engine and its own selection, so a page keeps a stale one.
 * (A1 and A2 are the page-aware line's S0 tests of the same names; `two-page.browser.test.tsx` holds
 * their wrapped form. A1 flips at stage 4 and A2 at the later of stages 4 and 5; the stage that
 * flips one removes the wrapper of the same name there, in the same change.)
 *
 * "Flips at the later of stages 4 and 5": the test needs the document's selection (stage 4) and its
 * keys or gap binding (stage 5); it turns green when both exist, so whichever of the two stages
 * merges second flips it (stage 5 can run beside stage 4).
 *
 * The tests talk to `MultiPageHarness` (see `adapter.tsx`), not to an API that does not exist yet.
 */

import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountMultiPage, ROOT_PADDING, type MultiPageHarness } from "./adapter";
import {
  click,
  drawRect,
  inside,
  pressDelete,
  RECT_1,
  RECT_2,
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

/** A rect on each page, then the select tool: the page 2 mark is the selected one. */
async function drawBothAndSelectTool(): Promise<void> {
  await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
  await drawRect(hn(), 2, RECT_2.from, RECT_2.to);
  await hn().update({ tool: "select" });
}

describe("one selection across two pages", () => {
  // Holds today and after: a plain `it`, so a broken mount or a broken pick cannot hide behind the
  // `it.fails` below (they pass on any thrown error). The mark of page 2 can be picked.
  it("a rect on each page, and the one on page 2 can be picked", async () => {
    await drawBothAndSelectTool();
    const [id1] = hn().pageShapes(1).map((s) => s.id);
    const [id2] = hn().pageShapes(2).map((s) => s.id);
    expect(id1).toBeTruthy();
    expect(id2).toBeTruthy();

    await click(hn(), 2, inside(RECT_2));

    expect(hn().selection().ids).toContain(id2);
    expect(hn().selection().pages).toContain(2);
  });

  // Stage 4 flips it (two page views of one document share its selection; no keys needed).
  it.fails("A1: drawing a rect on each page leaves exactly one mark selected, the last one", async () => {
    await drawRect(hn(), 1, RECT_1.from, RECT_1.to);
    await drawRect(hn(), 2, RECT_2.from, RECT_2.to);

    expect(hn().pageShapes(1)).toHaveLength(1);
    expect(hn().pageShapes(2)).toHaveLength(1);
    expect(hn().selection().ids).toEqual([hn().pageShapes(2)[0]!.id]);
    expect(hn().selection().pages).toEqual([2]);
  });

  // Stage 4 flips it.
  it.fails("clicking a mark on page 1 selects only it, the mark of page 2 is deselected", async () => {
    await drawBothAndSelectTool();
    const [id1] = hn().pageShapes(1).map((s) => s.id);

    await click(hn(), 1, inside(RECT_1));

    expect(hn().selection().ids).toEqual([id1]);
    expect(hn().selection().pages).toEqual([1]);
  });

  // Stage 4 flips it.
  it.fails("select on page 1, then on page 2: one mark is selected, the second pick", async () => {
    await drawBothAndSelectTool();
    const [id2] = hn().pageShapes(2).map((s) => s.id);

    await click(hn(), 1, inside(RECT_1));
    await click(hn(), 2, inside(RECT_2));

    expect(hn().selection().ids).toEqual([id2]);
    expect(hn().selection().pages).toEqual([2]);
  });

  // Flips at the later of stages 4 and 5 (the gap click belongs to the document's input binder:
  // `outside`, `gapArea`, stage 5; the selection it clears is the document's, stage 4).
  it.fails("a click in the gap outside every page clears the selection", async () => {
    await drawBothAndSelectTool();
    await click(hn(), 1, inside(RECT_1));
    expect(hn().selection().ids).toHaveLength(1);

    // the padding of the root is the gap outside every page
    await userEvent.click(hn().root(), {
      position: { x: ROOT_PADDING / 4, y: ROOT_PADDING / 4 },
    } as PositionedClick);
    await settle();

    expect(hn().selection().ids).toEqual([]);
  });

  // Flips at the later of stages 4 and 5 (Delete is the document's key, stage 5, and acts on the
  // document's one selection, stage 4; today every engine acts on it from window).
  it.fails("A2: Delete with the page 2 mark selected removes only that mark", async () => {
    await drawBothAndSelectTool();
    await click(hn(), 2, inside(RECT_2));
    expect(hn().selection().ids).toHaveLength(1);

    await pressDelete();

    expect(hn().pageShapes(2)).toHaveLength(0);
    expect(hn().pageShapes(1)).toHaveLength(1);
  });

  // Stage 4 flips it.
  it.fails("a Shift-pick on the other page adds to the selection: one mark on each page", async () => {
    await drawBothAndSelectTool();
    await click(hn(), 1, inside(RECT_1));
    await userEvent.keyboard("{Shift>}");
    await userEvent.click(hn().canvas(2), {
      position: { ...inside(RECT_2) },
    } as PositionedClick);
    await userEvent.keyboard("{/Shift}");
    await settle();

    expect(hn().selection().ids).toHaveLength(2);
    expect(hn().selection().pages).toEqual([1, 2]);
  });
});
