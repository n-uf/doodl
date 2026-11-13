/**
 * A text highlight dragged across a page break (page-aware rework, S8).
 *
 * Two pages share one document, each with a text layer of plain HTML lines.
 * With the text-highlight tool a real mouse drag that starts in page 1's text
 * and ends in page 2's makes one highlight per page, each with its own rects
 * and text, sharing a `groupId`, committed as one transaction: one Ctrl+Z
 * removes both, one redo restores both. A drag inside one page behaves as it
 * always did, and the gap between pages contributes nothing.
 */

import { userEvent } from "@vitest/browser/context";
import type { DrawShape } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  mountTwoPageFixture,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  TEXT_LINES,
  TEXT_LINE_HEIGHT,
  TEXT_TOP,
  type MountedFixture,
  type PageNumber,
} from "./two-page-fixture";

interface Point {
  x: number;
  y: number;
}

interface HighlightLike extends DrawShape {
  rects: { x: number; y: number; width: number; height: number }[];
  text: string;
  groupId?: string;
}

// Vitest's userEvent forwards the options to Playwright; its `position` types
// are empty, hence the cast. Pass fresh `{x, y}` copies on every call (Vitest
// rescales position objects in place).
type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2] & {
  sourcePosition: Point;
  targetPosition: Point;
};

const fixture: { current: MountedFixture | null } = { current: null };

function fx(): MountedFixture {
  if (!fixture.current) throw new Error("fixture is not mounted");
  return fixture.current;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60));

/** Y (in page units) of the middle of text line `k` (1-based). */
const lineY = (k: number): number => TEXT_TOP + (k - 0.5) * TEXT_LINE_HEIGHT;

/** Drag the mouse from a point in one page's text layer to a point in another's. */
async function dragText(
  from: { page: PageNumber; at: Point },
  to: { page: PageNumber; at: Point },
): Promise<void> {
  await userEvent.dragAndDrop(fx().textLayer(from.page), fx().textLayer(to.page), {
    sourcePosition: { x: from.at.x, y: from.at.y },
    targetPosition: { x: to.at.x, y: to.at.y },
  } as PositionedDrag);
  await settle();
}

const highlightsOf = (page: PageNumber): HighlightLike[] =>
  fx()
    .controller(page)
    .getShapes()
    .filter((s) => s.type === "text-highlight") as HighlightLike[];

const undoCount = (): number => fx().doc.undoCount;

async function pressUndo(): Promise<void> {
  await userEvent.keyboard("{Control>}z{/Control}");
  await settle();
}

async function pressRedo(): Promise<void> {
  await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  await settle();
}

beforeEach(async () => {
  fixture.current = await mountTwoPageFixture({ scale: 1, tool: "text-highlight", text: true });
});

afterEach(() => {
  fixture.current?.unmount();
  fixture.current = null;
});

// Last line of page 1 (line 9) from near its start, into the first line of page 2.
const FROM_PAGE_1 = { page: 1 as PageNumber, at: { x: 30, y: lineY(TEXT_LINES) } };
const TO_PAGE_2 = { page: 2 as PageNumber, at: { x: 100, y: lineY(1) } };

describe("text-highlight drag across a page break", () => {
  it("makes one highlight per page, each with its own rects and its own text", async () => {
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
    for (const [h, line] of [
      [h1!, TEXT_LINES],
      [h2!, 1],
    ] as const) {
      expect(h.rects.length).toBeGreaterThan(0);
      for (const r of h.rects) {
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

  it("is one transaction: one Ctrl+Z removes both parts, one redo restores both", async () => {
    await dragText(FROM_PAGE_1, TO_PAGE_2);
    expect(undoCount()).toBe(1);
    const group = highlightsOf(1)[0]!.groupId;

    await pressUndo();
    expect(highlightsOf(1)).toHaveLength(0);
    expect(highlightsOf(2)).toHaveLength(0);
    expect(undoCount()).toBe(0);

    await pressRedo();
    expect(highlightsOf(1)).toHaveLength(1);
    expect(highlightsOf(2)).toHaveLength(1);
    expect(highlightsOf(1)[0]!.groupId).toBe(group);
    expect(highlightsOf(2)[0]!.groupId).toBe(group);
  });

  it("tells the host once per page, in one transaction, and selects nothing", async () => {
    const before = fx().log.length;
    await dragText(FROM_PAGE_1, TO_PAGE_2);

    const events = fx().log.slice(before);
    expect(events.map((e) => e.page).sort()).toEqual([1, 2]);
    expect(new Set(events.map((e) => e.meta.transactionId)).size).toBe(1);
    expect(fx().doc.getSelection().ids).toEqual([]);
  });

  it("native selection is cleared after the highlight is made", async () => {
    await dragText(FROM_PAGE_1, TO_PAGE_2);
    await settle();
    expect(window.getSelection()?.isCollapsed ?? true).toBe(true);
  });

  it("a drag that ends in the gap between the pages highlights page 1 only", async () => {
    const gapY = PAGE_HEIGHT + 20; // inside the 40px gap, in page 1's coordinates
    await userEvent.dragAndDrop(fx().textLayer(1), fx().textLayer(1), {
      sourcePosition: { x: FROM_PAGE_1.at.x, y: FROM_PAGE_1.at.y },
      targetPosition: { x: 100, y: gapY },
    } as PositionedDrag);
    await settle();

    expect(highlightsOf(2)).toHaveLength(0);
    const h1 = highlightsOf(1);
    expect(h1.length).toBeLessThanOrEqual(1);
    for (const h of h1) {
      expect(h.groupId).toBeUndefined();
      expect(h.text).not.toContain("Page 2");
    }
    expect(undoCount()).toBe(h1.length);
  });
});

describe("text-highlight drag inside one page", () => {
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
    expect(undoCount()).toBe(1);

    await pressUndo();
    expect(highlightsOf(2)).toHaveLength(0);
  });
});

describe("text-unhighlight across a page break", () => {
  it("erases the highlight on each page in one transaction", async () => {
    // highlight the whole of line 9 of page 1 and line 1 of page 2 with one drag each
    await dragText(
      { page: 1, at: { x: 12, y: lineY(TEXT_LINES) } },
      { page: 1, at: { x: PAGE_WIDTH - 20, y: lineY(TEXT_LINES) } },
    );
    await dragText(
      { page: 2, at: { x: 12, y: lineY(1) } },
      { page: 2, at: { x: PAGE_WIDTH - 20, y: lineY(1) } },
    );
    expect(highlightsOf(1)).toHaveLength(1);
    expect(highlightsOf(2)).toHaveLength(1);
    const before1 = highlightsOf(1)[0]!.rects.map((r) => ({ ...r }));
    const before2 = highlightsOf(2)[0]!.rects.map((r) => ({ ...r }));
    const widthOf = (rects: { width: number }[]): number =>
      rects.reduce((sum, r) => sum + r.width, 0);

    await fx().update({ tool: "text-unhighlight" });
    const steps = undoCount();
    await dragText(FROM_PAGE_1, TO_PAGE_2);

    // each page lost the part that was dragged over; one more undo step
    expect(undoCount()).toBe(steps + 1);
    const after1 = highlightsOf(1);
    const after2 = highlightsOf(2);
    expect(after1).toHaveLength(1);
    expect(after2).toHaveLength(1);
    expect(widthOf(after1[0]!.rects)).toBeLessThan(widthOf(before1));
    expect(widthOf(after2[0]!.rects)).toBeLessThan(widthOf(before2));

    await pressUndo();
    expect(widthOf(highlightsOf(1)[0]!.rects)).toBeCloseTo(widthOf(before1), 0);
    expect(widthOf(highlightsOf(2)[0]!.rects)).toBeCloseTo(widthOf(before2), 0);
  });
});
