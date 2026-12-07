/**
 * A text highlight dragged across a page break. Flip rule: every `it.fails` here is red the moment its behaviour exists, so the stage named on it flips it to `it` in that same stage.
 *
 * Two pages share one document, each with a text layer of plain HTML lines. With the text-highlight
 * tool, a real mouse drag that starts in page 1's text and ends in page 2's makes one highlight per
 * page, each with its own rects and text, sharing a `groupId`, committed as one transaction: one
 * Ctrl+Z removes both, one redo restores both. Today a page's engine sees only its own text layer,
 * so the drag highlights page 1 alone. A drag inside one page is the same before and after.
 *
 * Stage 7 flips these (the document's text-selection driver). The undo keys of the "one step" tests
 * are the document's binder (stage 5), which stage 7 builds on.
 */

import { userEvent } from "@vitest/browser/context";
import type { DrawShape } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  mountMultiPage,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  TEXT_LINES,
  TEXT_LINE_HEIGHT,
  TEXT_TOP,
  type MultiPageHarness,
  type PageNumber,
} from "./adapter";
import { pressRedo, pressUndo, settle, type Point, type PositionedDrag } from "./input";

interface HighlightLike extends DrawShape {
  rects: { x: number; y: number; width: number; height: number }[];
  text: string;
  groupId?: string;
}

let h: MultiPageHarness | null = null;
function hn(): MultiPageHarness {
  if (!h) throw new Error("harness is not mounted");
  return h;
}

beforeEach(async () => {
  h = await mountMultiPage({ scale: 1, tool: "text-highlight", text: true });
});
afterEach(() => {
  h?.unmount();
  h = null;
});

/** Y (in page units) of the middle of text line `k` (1-based). */
const lineY = (k: number): number => TEXT_TOP + (k - 0.5) * TEXT_LINE_HEIGHT;

/** Drag the mouse from a point in one page's text layer to a point in another's. */
async function dragText(
  from: { page: PageNumber; at: Point },
  to: { page: PageNumber; at: Point },
): Promise<void> {
  await userEvent.dragAndDrop(hn().textLayer(from.page), hn().textLayer(to.page), {
    sourcePosition: { x: from.at.x, y: from.at.y },
    targetPosition: { x: to.at.x, y: to.at.y },
  } as PositionedDrag);
  await settle(60);
}

const highlightsOf = (page: PageNumber): HighlightLike[] =>
  hn()
    .pageShapes(page)
    .filter((s) => s.type === "text-highlight") as HighlightLike[];

// Last line of page 1 (line 9) from near its start, into the first line of page 2.
const FROM_PAGE_1 = { page: 1 as PageNumber, at: { x: 30, y: lineY(TEXT_LINES) } };
const TO_PAGE_2 = { page: 2 as PageNumber, at: { x: 100, y: lineY(1) } };

describe("text-highlight drag across a page break", () => {
  it.fails("makes one highlight per page, each with its own rects and its own text, linked by one groupId", async () => {
    await dragText(FROM_PAGE_1, TO_PAGE_2);

    const [h1] = highlightsOf(1);
    const [h2] = highlightsOf(2);
    expect(highlightsOf(1)).toHaveLength(1);
    expect(highlightsOf(2)).toHaveLength(1);

    // page 1: the tail of the last line; page 2: the head of the first line
    expect(h1!.text).toContain("line 9 text");
    expect(h1!.text).not.toContain("Page 2");
    expect(h2!.text.startsWith("Page 2")).toBe(true);
    expect(h2!.text).not.toContain("Page 1");
    expect(h2!.text).not.toContain("line 2");

    // each page's rects lie on its own page, on the lines that were dragged over
    for (const [hl, line] of [
      [h1!, TEXT_LINES],
      [h2!, 1],
    ] as const) {
      expect(hl.rects.length).toBeGreaterThan(0);
      for (const r of hl.rects) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(PAGE_WIDTH);
        expect(r.y).toBeGreaterThanOrEqual(TEXT_TOP + (line - 1) * TEXT_LINE_HEIGHT - 4);
        expect(r.y + r.height).toBeLessThanOrEqual(TEXT_TOP + line * TEXT_LINE_HEIGHT + 4);
        expect(r.y + r.height).toBeLessThanOrEqual(PAGE_HEIGHT);
      }
    }

    // one new group links the parts
    expect(h1!.groupId).toBeTruthy();
    expect(h2!.groupId).toBe(h1!.groupId);
    expect(h1!.id).not.toBe(h2!.id);
  });

  it.fails("is one transaction: one Ctrl+Z removes both parts, one redo restores both", async () => {
    await dragText(FROM_PAGE_1, TO_PAGE_2);
    expect(highlightsOf(1)).toHaveLength(1);
    expect(highlightsOf(2)).toHaveLength(1);
    const group = highlightsOf(1)[0]!.groupId;

    await pressUndo();
    expect(highlightsOf(1)).toHaveLength(0);
    expect(highlightsOf(2)).toHaveLength(0);
    expect(hn().canUndo()).toBe(false);

    await pressRedo();
    expect(highlightsOf(1)).toHaveLength(1);
    expect(highlightsOf(2)).toHaveLength(1);
    expect(highlightsOf(1)[0]!.groupId).toBe(group);
    expect(highlightsOf(2)[0]!.groupId).toBe(group);
  });

  it.fails("tells the host once per page, in one transaction, and selects nothing", async () => {
    const before = hn().log.length;
    await dragText(FROM_PAGE_1, TO_PAGE_2);

    const events = hn().log.slice(before);
    expect(events.map((e) => e.page).sort()).toEqual([1, 2]);
    expect(events[0]!.transactionId).toBeTypeOf("number");
    expect(new Set(events.map((e) => e.transactionId)).size).toBe(1);
    expect(hn().selection().ids).toEqual([]);
  });

  // Holds today (page 1's engine ignores what is outside its own text layer). A plain `it`, a guard
  // for stage 7: the cross-page driver must still count the gap as nothing.
  it("a drag that ends in the gap between the pages highlights page 1 only", async () => {
    const gapY = PAGE_HEIGHT + 20; // inside the 40px gap, in page 1's coordinates
    await userEvent.dragAndDrop(hn().textLayer(1), hn().textLayer(1), {
      sourcePosition: { x: FROM_PAGE_1.at.x, y: FROM_PAGE_1.at.y },
      targetPosition: { x: 100, y: gapY },
    } as PositionedDrag);
    await settle(60);

    expect(highlightsOf(2)).toHaveLength(0);
    const h1 = highlightsOf(1);
    expect(h1).toHaveLength(1);
    expect(h1[0]!.groupId).toBeUndefined();
    expect(h1[0]!.text).not.toContain("Page 2");
    // and the gap contributed nothing: one step, one undo
    await pressUndo();
    expect(highlightsOf(1)).toHaveLength(0);
    expect(hn().canUndo()).toBe(false);
  });
});

describe("text-highlight drag inside one page", () => {
  // Holds today and after: a drag inside one page is unchanged. A plain `it`, a guard for stage 7.
  it("makes one highlight, no groupId, one undo step", async () => {
    await dragText(
      { page: 2, at: { x: 30, y: lineY(3) } },
      { page: 2, at: { x: 120, y: lineY(4) } },
    );

    expect(highlightsOf(1)).toHaveLength(0);
    const h2 = highlightsOf(2);
    expect(h2).toHaveLength(1);
    expect(h2[0]!.text).toContain("line 3");
    expect("groupId" in h2[0]!).toBe(false);

    await pressUndo();
    expect(highlightsOf(2)).toHaveLength(0);
  });
});

describe("text-unhighlight across a page break", () => {
  it.fails("erases the highlight on each page in one transaction", async () => {
    // highlight the whole of line 9 of page 1 and line 1 of page 2 with one drag each (the text is
    // about 150 units wide; the drag ends a little past it, inside the line)
    await dragText(
      { page: 1, at: { x: 12, y: lineY(TEXT_LINES) } },
      { page: 1, at: { x: 170, y: lineY(TEXT_LINES) } },
    );
    await dragText(
      { page: 2, at: { x: 12, y: lineY(1) } },
      { page: 2, at: { x: 170, y: lineY(1) } },
    );
    expect(highlightsOf(1)).toHaveLength(1);
    expect(highlightsOf(2)).toHaveLength(1);
    const before1 = highlightsOf(1)[0]!.rects.map((r) => ({ ...r }));
    const before2 = highlightsOf(2)[0]!.rects.map((r) => ({ ...r }));
    const widthOf = (rects: { width: number }[]): number =>
      rects.reduce((sum, r) => sum + r.width, 0);

    await hn().update({ tool: "text-unhighlight" });
    await dragText(FROM_PAGE_1, TO_PAGE_2);

    // each page lost the part that was dragged over
    const after1 = highlightsOf(1);
    const after2 = highlightsOf(2);
    expect(after1).toHaveLength(1);
    expect(after2).toHaveLength(1);
    expect(widthOf(after1[0]!.rects)).toBeLessThan(widthOf(before1));
    expect(widthOf(after2[0]!.rects)).toBeLessThan(widthOf(before2));

    // one key puts both back
    await pressUndo();
    expect(widthOf(highlightsOf(1)[0]!.rects)).toBeCloseTo(widthOf(before1), 0);
    expect(widthOf(highlightsOf(2)[0]!.rects)).toBeCloseTo(widthOf(before2), 0);
  });
});
