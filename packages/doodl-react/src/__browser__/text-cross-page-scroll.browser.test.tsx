/**
 * A text highlight dragged across a page break while the view scrolls.
 *
 * The pages sit in one shared scroller (the way a viewer stacks its pages),
 * too short to show the end of page 1 and the start of page 2 at once, and
 * their text layers are laid out like PDF.js's (`.textLayer`, absolutely
 * positioned spans), so the drag bounds and the span validation apply. A real
 * mouse presses on page 1, extends the selection a little (the live preview
 * runs), the scroller scrolls while the button is held (a wheel turn, a
 * scroll by the page's own code, or autoscroll past the scroller's edge), and
 * the button is released on page 2. Page 1's part keeps every line it
 * selected, whatever the scroll distance, also when its start line scrolled
 * out of view.
 */

import { userEvent } from "@vitest/browser/context";
import type { DrawShape } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { moveTo, press, release, wheel } from "./mouse";
import {
  mountTwoPageFixture,
  PAGE_WIDTH,
  TEXT_LINES,
  TEXT_LINE_HEIGHT,
  TEXT_TOP,
  type MountedFixture,
  type PageNumber,
} from "./two-page-fixture";

interface HighlightLike extends DrawShape {
  rects: { x: number; y: number; width: number; height: number }[];
  text: string;
  groupId?: string;
}

/** Shows the top 240px of the 460px column: never page 1's end and page 2's start together. */
const SCROLLER_HEIGHT = 240;

const fixture: { current: MountedFixture | null } = { current: null };

function fx(): MountedFixture {
  if (!fixture.current) throw new Error("fixture is not mounted");
  return fixture.current;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const settle = (): Promise<void> => wait(80);

/** Y (in page units) of the middle of text line `k` (1-based). */
const lineY = (k: number): number => TEXT_TOP + (k - 0.5) * TEXT_LINE_HEIGHT;

interface At {
  page: PageNumber;
  x: number;
  line: number;
}

/** The client point of `at` now (the page may have scrolled). */
function clientPoint(at: At): { x: number; y: number } {
  const box = fx().textLayer(at.page).getBoundingClientRect();
  return { x: box.left + at.x, y: box.top + lineY(at.line) };
}

const highlightsOf = (page: PageNumber): HighlightLike[] =>
  fx()
    .controller(page)
    .getShapes()
    .filter((s) => s.type === "text-highlight") as HighlightLike[];

/** Lines (1-based) of the page a highlight's rects cover. */
function linesOf(h: HighlightLike): number[] {
  const lines = new Set<number>();
  for (const r of h.rects) {
    for (let k = 1; k <= TEXT_LINES; k++) {
      const top = TEXT_TOP + (k - 1) * TEXT_LINE_HEIGHT;
      const bottom = top + TEXT_LINE_HEIGHT;
      if (r.y < bottom - 4 && r.y + r.height > top + 4) lines.add(k);
    }
  }
  return [...lines].sort((a, b) => a - b);
}

/** Wait until the scroller stops moving; its scrollTop then. */
async function scrollSettled(): Promise<number> {
  const scroller = fx().scroller();
  let last = -1;
  for (let i = 0; i < 50; i++) {
    await wait(40);
    if (scroller.scrollTop === last) break;
    last = scroller.scrollTop;
  }
  return scroller.scrollTop;
}

type Scroll =
  | { by: "none" }
  | { by: "wheel"; px: number }
  | { by: "script"; px: number }
  | { by: "autoscroll"; px: number };

/**
 * Press at `from`, extend the selection a little along the line (the live
 * preview runs), scroll while the button is held, then move to `to` (where it
 * is after the scroll) and release.
 */
async function scrollingDrag(from: At, to: At, scroll: Scroll): Promise<number> {
  const a = clientPoint(from);
  await moveTo(a.x, a.y);
  await press();
  await moveTo(a.x + 40, a.y, 4);
  await settle();

  const scroller = fx().scroller();
  const top0 = scroller.scrollTop;
  if (scroll.by === "wheel") {
    const sign = Math.sign(scroll.px);
    for (let left = Math.abs(scroll.px); left > 0; left -= 50) {
      await wheel(sign * Math.min(50, left));
    }
  } else if (scroll.by === "script") {
    scroller.scrollTop = top0 + scroll.px;
  } else if (scroll.by === "autoscroll") {
    // hold the pointer just below the scroller's bottom edge until it has scrolled far enough
    const edge = scroller.getBoundingClientRect();
    const x = edge.left + 120;
    for (let i = 0; i < 100 && scroller.scrollTop - top0 < scroll.px; i++) {
      await moveTo(x, edge.bottom + 10 + (i % 2));
      await wait(30);
    }
  }
  const scrolled = (await scrollSettled()) - top0;

  const b = clientPoint(to);
  await moveTo(b.x, b.y, 6);
  await release();
  await settle();
  return scrolled;
}

beforeEach(async () => {
  fixture.current = await mountTwoPageFixture({
    scale: 1,
    tool: "text-highlight",
    text: true,
    positioned: true,
    scrollerHeight: SCROLLER_HEIGHT,
  });
});

afterEach(() => {
  fixture.current?.unmount();
  fixture.current = null;
});

// The second to last line of page 1, from near its start, into page 2's first line.
const FROM_PAGE_1: At = { page: 1, x: 30, line: TEXT_LINES - 1 };
const TO_PAGE_2: At = { page: 2, x: 100, line: 1 };

function expectCrossPageHighlight(): void {
  const h1 = highlightsOf(1);
  const h2 = highlightsOf(2);
  expect(h1).toHaveLength(1);
  expect(h2).toHaveLength(1);

  // page 1 keeps both lines it selected, page 2 the head of its first line
  expect(linesOf(h1[0]!)).toEqual([TEXT_LINES - 1, TEXT_LINES]);
  expect(h1[0]!.text).toContain(`line ${TEXT_LINES - 1} text`);
  expect(h1[0]!.text).toContain(`Page 1 line ${TEXT_LINES} text`);
  expect(h1[0]!.text).not.toContain("Page 2");
  expect(linesOf(h2[0]!)).toEqual([1]);
  expect(h2[0]!.text.startsWith("Page 2")).toBe(true);
  for (const h of [h1[0]!, h2[0]!]) {
    for (const r of h.rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(PAGE_WIDTH);
    }
  }

  // one group, one undo step
  expect(h1[0]!.groupId).toBeTruthy();
  expect(h2[0]!.groupId).toBe(h1[0]!.groupId);
  expect(fx().doc.undoCount).toBe(1);
}

describe("text-highlight drag across a page break while the shared scroller scrolls", () => {
  it("the scroller cannot show both ends of the drag at once", () => {
    const scroller = fx().scroller().getBoundingClientRect();
    expect(clientPoint(FROM_PAGE_1).y).toBeLessThan(scroller.bottom);
    expect(clientPoint(TO_PAGE_2).y).toBeGreaterThan(scroller.bottom);
  });

  it("a wheel turn of 90px keeps all of page 1's part", async () => {
    const scrolled = await scrollingDrag(FROM_PAGE_1, TO_PAGE_2, { by: "wheel", px: 90 });
    expect(scrolled).toBeGreaterThanOrEqual(80);
    expectCrossPageHighlight();
  });

  it("a wheel turn that scrolls the start line out of view keeps page 1's part", async () => {
    const scrolled = await scrollingDrag(FROM_PAGE_1, TO_PAGE_2, { by: "wheel", px: 200 });
    expect(scrolled).toBeGreaterThanOrEqual(190);
    // the press point's line is above the scroller now
    expect(clientPoint(FROM_PAGE_1).y).toBeLessThan(fx().scroller().getBoundingClientRect().top);
    expectCrossPageHighlight();
  });

  it("a scroll by the page's own code keeps page 1's part", async () => {
    const scrolled = await scrollingDrag(FROM_PAGE_1, TO_PAGE_2, { by: "script", px: 200 });
    expect(scrolled).toBe(200);
    expectCrossPageHighlight();
  });

  it("autoscroll past the scroller's bottom edge keeps page 1's part", async () => {
    const scrolled = await scrollingDrag(FROM_PAGE_1, TO_PAGE_2, { by: "autoscroll", px: 120 });
    expect(scrolled).toBeGreaterThanOrEqual(120);
    expectCrossPageHighlight();
  });

  it("a wheel turn back up keeps page 2's part when the drag goes from page 2 into page 1", async () => {
    fx().scroller().scrollTop = 220;
    await scrollSettled();
    const scrolled = await scrollingDrag(
      { page: 2, x: 100, line: 2 },
      { page: 1, x: 30, line: TEXT_LINES },
      { by: "wheel", px: -150 },
    );
    expect(scrolled).toBeLessThanOrEqual(-140);
    const h1 = highlightsOf(1);
    const h2 = highlightsOf(2);
    expect(h1).toHaveLength(1);
    expect(h2).toHaveLength(1);
    expect(linesOf(h1[0]!)).toEqual([TEXT_LINES]);
    expect(linesOf(h2[0]!)).toEqual([1, 2]);
    expect(h2[0]!.groupId).toBe(h1[0]!.groupId);
    expect(fx().doc.undoCount).toBe(1);
  });
});

describe("text-highlight drag inside one page while the shared scroller scrolls", () => {
  it("keeps every line it selected", async () => {
    await scrollingDrag(
      { page: 1, x: 30, line: 2 },
      { page: 1, x: 120, line: 8 },
      { by: "wheel", px: 100 },
    );
    expect(highlightsOf(2)).toHaveLength(0);
    const h1 = highlightsOf(1);
    expect(h1).toHaveLength(1);
    expect(linesOf(h1[0]!)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect("groupId" in h1[0]!).toBe(false);
    expect(fx().doc.undoCount).toBe(1);
  });
});

describe("text-unhighlight across a page break while the shared scroller scrolls", () => {
  it("erases the dragged-over text on both pages in one step", async () => {
    await scrollingDrag(FROM_PAGE_1, TO_PAGE_2, { by: "script", px: 200 });
    expectCrossPageHighlight();

    await fx().update({ tool: "text-unhighlight" });
    fx().scroller().scrollTop = 0;
    await scrollSettled();
    await scrollingDrag(FROM_PAGE_1, TO_PAGE_2, { by: "wheel", px: 200 });

    // the same drag erases everything it highlighted, on both pages, as one step
    expect(highlightsOf(1)).toHaveLength(0);
    expect(highlightsOf(2)).toHaveLength(0);
    expect(fx().doc.undoCount).toBe(2);
  });
});

/**
 * Chrome re-anchors a drag whose selection is still a bare caret: after a
 * press with no move yet (or moves only over non-selectable space), a scroll
 * makes its next drag moves restart the selection at the pointer, so the
 * press point is lost and page 1 would keep nothing. The driver keeps the
 * press point as the anchor whatever the browser does.
 */
describe("a drag pressed mid-word that scrolls before the selection grows", () => {
  /** Mid-word in "line" of page 1's line 8 ("Page 1 l|ine 8 text"). */
  const MID_WORD: At = { page: 1, x: 81, line: TEXT_LINES - 1 };

  /** Press at `from` and hold still, wheel the scroller, dwell at each of `via`, release at `to`. */
  async function pressScrollDwell(
    from: At,
    px: number,
    via: (() => { x: number; y: number })[],
    to: At,
    beforeRelease?: () => void,
  ): Promise<number> {
    const a = clientPoint(from);
    await moveTo(a.x, a.y);
    await press();
    await settle();
    const scroller = fx().scroller();
    const top0 = scroller.scrollTop;
    const sign = Math.sign(px);
    for (let left = Math.abs(px); left > 0; left -= 50) await wheel(sign * Math.min(50, left));
    const scrolled = (await scrollSettled()) - top0;
    for (const point of via) {
      const p = point();
      await moveTo(p.x, p.y, 4);
      for (let i = 0; i < 4; i++) {
        await moveTo(p.x + (i % 2), p.y);
        await wait(30);
      }
    }
    const b = clientPoint(to);
    await moveTo(b.x, b.y, 6);
    await settle();
    beforeRelease?.();
    await release();
    await settle();
    return scrolled;
  }

  /** The middle of the gap between the pages, now. */
  const inGap = (): { x: number; y: number } => {
    const p1 = fx().textLayer(1).getBoundingClientRect();
    const p2 = fx().textLayer(2).getBoundingClientRect();
    return { x: p1.left + 150, y: (p1.bottom + p2.top) / 2 };
  };

  /** Page 1 below its last line (no text there), now. */
  const belowPage1Text = (): { x: number; y: number } => {
    const p1 = fx().textLayer(1).getBoundingClientRect();
    return { x: p1.left + 250, y: p1.bottom - 4 };
  };

  function expectPage1FromMidWord(): void {
    const h1 = highlightsOf(1);
    const h2 = highlightsOf(2);
    expect(h1).toHaveLength(1);
    expect(h2).toHaveLength(1);
    expect(linesOf(h1[0]!)).toEqual([TEXT_LINES - 1, TEXT_LINES]);
    // it starts mid-word, where the press was
    expect(h1[0]!.text).toContain(`${TEXT_LINES - 1} text`);
    expect(h1[0]!.text).not.toContain(`Page 1 line ${TEXT_LINES - 1}`);
    expect(h1[0]!.text).toContain(`Page 1 line ${TEXT_LINES} text`);
    expect(linesOf(h2[0]!)).toEqual([1]);
    expect(h2[0]!.text.startsWith("Page 2")).toBe(true);
    expect(h2[0]!.groupId).toBe(h1[0]!.groupId);
    expect(h1[0]!.groupId).toBeTruthy();
    expect(fx().doc.undoCount).toBe(1);
  }

  it("keeps page 1's part when the pointer dwells in the gap between the pages", async () => {
    let native: { anchorOnPage1: boolean; focusOnPage2: boolean } | null = null;
    const scrolled = await pressScrollDwell(MID_WORD, 200, [inGap], TO_PAGE_2, () => {
      const selection = window.getSelection()!;
      native = {
        anchorOnPage1: fx().textLayer(1).contains(selection.anchorNode),
        focusOnPage2: fx().textLayer(2).contains(selection.focusNode),
      };
    });
    expect(scrolled).toBeGreaterThanOrEqual(190);
    // the browser's own selection runs from the press point too while the button is held
    expect(native).toEqual({ anchorOnPage1: true, focusOnPage2: true });
    expectPage1FromMidWord();
  });

  it("a double-click still highlights the word under the pointer", async () => {
    const a = clientPoint({ page: 1, x: 81, line: 3 });
    await userEvent.dblClick(fx().textLayer(1), {
      position: { x: a.x - fx().textLayer(1).getBoundingClientRect().left, y: lineY(3) },
    } as Parameters<typeof userEvent.dblClick>[1]);
    await settle();
    const h1 = highlightsOf(1);
    expect(h1).toHaveLength(1);
    expect(h1[0]!.text.trim()).toBe("line");
    expect(highlightsOf(2)).toHaveLength(0);
  });

  it("keeps page 1's part when the pointer dwells on page 1 below its text, then in the gap", async () => {
    const scrolled = await pressScrollDwell(MID_WORD, 100, [belowPage1Text, inGap], TO_PAGE_2);
    expect(scrolled).toBeGreaterThanOrEqual(90);
    expectPage1FromMidWord();
  });

  it("keeps page 2's part when the drag goes backwards from page 2 into page 1", async () => {
    fx().scroller().scrollTop = 220;
    await scrollSettled();
    // mid-word in "line" of page 2's line 2, scroll up, dwell in the gap, release on page 1's last line
    await pressScrollDwell({ page: 2, x: 81, line: 2 }, -150, [inGap], { page: 1, x: 30, line: TEXT_LINES });
    const h1 = highlightsOf(1);
    const h2 = highlightsOf(2);
    expect(h1).toHaveLength(1);
    expect(h2).toHaveLength(1);
    expect(linesOf(h1[0]!)).toEqual([TEXT_LINES]);
    expect(linesOf(h2[0]!)).toEqual([1, 2]);
    expect(h2[0]!.text).toContain("Page 2 line 1 text");
    expect(h2[0]!.text).not.toContain("2 text");
    expect(h2[0]!.groupId).toBe(h1[0]!.groupId);
    expect(fx().doc.undoCount).toBe(1);
  });
});
