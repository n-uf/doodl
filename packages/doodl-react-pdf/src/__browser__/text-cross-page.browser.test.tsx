/**
 * A text highlight dragged across a page break, on a real PDF (page-aware
 * rework, S8).
 *
 * `PdfAnnotationViewer` shows `fixtures/two-page.pdf` ("Page one", "Page two")
 * in scroll mode. With the text-highlight tool a real mouse drag from page 1's
 * pdf.js text layer into page 2's makes one highlight per page, each with its
 * own rects and text, sharing a `groupId`, as one undo step.
 */

import { userEvent } from "@vitest/browser/context";
import type { DrawShape } from "@n-uf/doodl";
import { afterEach, describe, expect, it } from "vitest";
import { moveTo, press, release, wheel } from "./mouse";
import {
  mountViewer,
  until,
  type MountedViewer,
  type PageNumber,
} from "./viewer-fixture";

interface Point {
  x: number;
  y: number;
}

interface HighlightLike extends DrawShape {
  rects: { x: number; y: number; width: number; height: number }[];
  text: string;
  groupId?: string;
}

// Vitest's userEvent forwards the options to Playwright; its position types are
// empty, hence the cast. Pass fresh `{x, y}` copies on every call.
type PositionedDrag = Parameters<typeof userEvent.dragAndDrop>[2] & {
  sourcePosition: Point;
  targetPosition: Point;
};

let viewer: MountedViewer | null = null;

function vw(): MountedViewer {
  if (!viewer) throw new Error("viewer is not mounted");
  return viewer;
}

afterEach(() => {
  viewer?.unmount();
  viewer = null;
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

/** pdf.js's text layer of a page, once it holds the page's text. */
async function textLayer(page: PageNumber): Promise<HTMLElement> {
  const word = page === 1 ? "one" : "two";
  return until(() => {
    const layer = vw().root().querySelector<HTMLElement>(
      `.react-pdf__Page[data-page-number="${page}"] .react-pdf__Page__textContent`,
    );
    return layer?.textContent?.includes(word) ? layer : null;
  });
}

/** Wait until the document's text-selection driver has taken both text layers. */
async function waitForTextLayers(): Promise<void> {
  const layers = [await textLayer(1), await textLayer(2)];
  await until(() => layers.every((layer) => layer.style.userSelect === "text"));
}

async function dragText(from: { page: PageNumber; at: Point }, to: { page: PageNumber; at: Point }): Promise<void> {
  await userEvent.dragAndDrop(await textLayer(from.page), await textLayer(to.page), {
    sourcePosition: { x: from.at.x, y: from.at.y },
    targetPosition: { x: to.at.x, y: to.at.y },
  } as PositionedDrag);
  await settle();
}

const highlightsOf = (page: PageNumber): HighlightLike[] =>
  vw()
    .doc.getPageShapes(String(page))
    .filter((s) => s.type === "text-highlight") as unknown as HighlightLike[];

// The line sits 40 units below the top ("Page one" at x = 24, 18 units high).
const LINE_Y = 32;
// Over the "o" of "one" (page 1) and past "Page t" of "Page two" (page 2).
const FROM_PAGE_1 = { page: 1 as PageNumber, at: { x: 85, y: LINE_Y } };
const TO_PAGE_2 = { page: 2 as PageNumber, at: { x: 72, y: LINE_Y } };

describe("PdfAnnotationViewer: text-highlight drag across a page break", () => {
  it("makes one highlight per page with its own text, linked by a groupId, undone in one step", async () => {
    viewer = await mountViewer({ tool: "text-highlight", viewMode: "scroll" });
    await waitForTextLayers();

    await dragText(FROM_PAGE_1, TO_PAGE_2);

    const h1 = highlightsOf(1);
    const h2 = highlightsOf(2);
    expect(h1).toHaveLength(1);
    expect(h2).toHaveLength(1);
    // page 1 holds the tail of its line, page 2 the head of its own, never the other's words
    expect(h1[0]!.text).toMatch(/ne$/);
    expect(h1[0]!.text).not.toContain("Page two");
    expect(h2[0]!.text.startsWith("Page")).toBe(true);
    expect(h2[0]!.text).not.toContain("one");
    for (const h of [h1[0]!, h2[0]!]) {
      expect(h.rects.length).toBeGreaterThan(0);
      for (const r of h.rects) {
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.height).toBeLessThanOrEqual(200);
        expect(r.x + r.width).toBeLessThanOrEqual(300);
      }
    }
    expect(h1[0]!.groupId).toBeTruthy();
    expect(h2[0]!.groupId).toBe(h1[0]!.groupId);
    expect(vw().doc.undoCount).toBe(1);

    await userEvent.keyboard("{Control>}z{/Control}");
    await settle();
    expect(highlightsOf(1)).toHaveLength(0);
    expect(highlightsOf(2)).toHaveLength(0);

    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await settle();
    expect(highlightsOf(1)).toHaveLength(1);
    expect(highlightsOf(2)).toHaveLength(1);
  });

  it("a drag inside one page makes one highlight with no groupId", async () => {
    viewer = await mountViewer({ tool: "text-highlight", viewMode: "scroll" });
    await waitForTextLayers();

    await dragText(
      { page: 1, at: { x: 26, y: LINE_Y } },
      { page: 1, at: { x: 60, y: LINE_Y } },
    );

    expect(highlightsOf(2)).toHaveLength(0);
    const h1 = highlightsOf(1);
    expect(h1).toHaveLength(1);
    expect(h1[0]!.text.startsWith("Pa")).toBe(true);
    expect("groupId" in h1[0]!).toBe(false);
    expect(vw().doc.undoCount).toBe(1);
  });
});

// The pages in one shared scroller, too short to show page 1's line and page 2's
// at once: a real mouse presses on page 1, the preview runs, the scroller scrolls
// while the button is held (page 1's line leaves the view), the drag ends on page 2.
describe("PdfAnnotationViewer: text-highlight drag across a page break while the scroller scrolls", () => {
  const SCROLLER_HEIGHT = 150;

  function clientPoint(layer: HTMLElement, at: Point): Point {
    const box = layer.getBoundingClientRect();
    return { x: box.left + at.x, y: box.top + at.y };
  }

  /**
   * `grow`: the selection grows along page 1's line before the scroll. `still`:
   * the pointer holds still after the press, so the selection is still a
   * caret when the view scrolls, then dwells in the gap between the pages and
   * the view scrolls on: Chrome then restarts the native selection at the
   * pointer, off page 1.
   */
  async function scrollingDrag(scroll: "wheel" | "script", mode: "grow" | "still" = "grow"): Promise<void> {
    const [layer1, layer2] = [await textLayer(1), await textLayer(2)];
    const scroller = vw().scroller();
    const box = scroller.getBoundingClientRect();
    // the scroller cannot show both ends of the drag
    const target = clientPoint(layer2, TO_PAGE_2.at).y;
    expect(target).toBeGreaterThan(box.bottom);
    // scroll until page 2's line is in the middle of the scroller (whole wheel notches)
    const px = Math.ceil((target - box.top - SCROLLER_HEIGHT / 2) / 50) * 50;
    const gapAt = (): Point => {
      const page1 = layer1.getBoundingClientRect();
      return { x: page1.left + 150, y: (page1.bottom + layer2.getBoundingClientRect().top) / 2 };
    };
    const scrollBy = async (by: number): Promise<void> => {
      const end = scroller.scrollTop + by;
      if (scroll === "wheel") {
        for (let left = by; left > 0; left -= 50) await wheel(Math.min(50, left));
      } else {
        scroller.scrollTop = end;
      }
      await until(() => scroller.scrollTop >= end - 10);
      await settle();
    };
    const dwell = async (at: Point): Promise<void> => {
      await moveTo(at.x, at.y, 4);
      for (let i = 0; i < 4; i++) {
        await moveTo(at.x + (i % 2), at.y);
        await settle();
      }
    };

    const a = clientPoint(layer1, FROM_PAGE_1.at);
    await moveTo(a.x, a.y);
    await press();
    if (mode === "grow") {
      await moveTo(a.x + 15, a.y, 3);
      await settle();
      await scrollBy(px);
    } else {
      await settle();
      // bring the gap into view, dwell there, scroll on from there
      const first = Math.max(50, Math.floor((gapAt().y - box.top - 20) / 50) * 50);
      await scrollBy(first);
      const gap = gapAt();
      expect(gap.y).toBeGreaterThan(box.top);
      expect(gap.y).toBeLessThan(box.bottom);
      await dwell(gap);
      if (px > first) await scrollBy(px - first);
    }
    // page 1's line is above the scroller now
    expect(clientPoint(layer1, FROM_PAGE_1.at).y).toBeLessThan(
      scroller.getBoundingClientRect().top,
    );

    const b = clientPoint(layer2, TO_PAGE_2.at);
    // the release point is in view (no autoscroll moves it away)
    expect(b.y).toBeGreaterThan(box.top);
    expect(b.y).toBeLessThan(box.bottom);
    await moveTo(b.x, b.y, 6);
    await release();
    await settle();
  }

  for (const scroll of ["wheel", "script"] as const) {
    it(`keeps page 1's part (${scroll} scroll)`, async () => {
      viewer = await mountViewer({
        tool: "text-highlight",
        viewMode: "scroll",
        scrollerHeight: SCROLLER_HEIGHT,
      });
      await waitForTextLayers();

      await scrollingDrag(scroll);

      const h1 = highlightsOf(1);
      const h2 = highlightsOf(2);
      expect(h1).toHaveLength(1);
      expect(h2).toHaveLength(1);
      expect(h1[0]!.text).toMatch(/ne$/);
      expect(h2[0]!.text.startsWith("Page")).toBe(true);
      expect(h2[0]!.groupId).toBe(h1[0]!.groupId);
      expect(h1[0]!.groupId).toBeTruthy();
      expect(vw().doc.undoCount).toBe(1);
    });
  }

  it("keeps page 1's part from the press point when the selection is still a caret as the view scrolls", async () => {
    viewer = await mountViewer({
      tool: "text-highlight",
      viewMode: "scroll",
      scrollerHeight: SCROLLER_HEIGHT,
    });
    await waitForTextLayers();

    await scrollingDrag("wheel", "still");

    const h1 = highlightsOf(1);
    const h2 = highlightsOf(2);
    expect(h1).toHaveLength(1);
    expect(h2).toHaveLength(1);
    // from the press over the "o" of "one" to the line's end
    expect(h1[0]!.text).toMatch(/ne$/);
    expect(h1[0]!.text).not.toContain("Page");
    expect(h2[0]!.text.startsWith("Page")).toBe(true);
    expect(h2[0]!.groupId).toBe(h1[0]!.groupId);
    expect(vw().doc.undoCount).toBe(1);
  });
});
