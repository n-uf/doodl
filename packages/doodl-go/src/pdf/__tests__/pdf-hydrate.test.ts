/** The text of marks on pages that are not on screen. */
import { describe, expect, it, vi } from "vitest";
import { extractTextFromPdfContent, hydrateUnmountedPdfPages, type HydratePageRequest, type PdfPageLike, type PdfTextItemLike } from "../pdf-hydrate";

/** An item of 10 high text whose top is `top` from the top of a page 200 high */
const item = (str: string, x: number, top: number, width = str.length * 10): PdfTextItemLike => ({ str, transform: [10, 0, 0, 10, x, 200 - top - 10], width, height: 10 });
const viewport = { height: 200 };
const all = { x: 0, y: 0, width: 1000, height: 200 };

describe("extractTextFromPdfContent", () => {
  it("reads lines from the top and each from the left, with single spaces", () => {
    const items = [item("line", 60, 41), item("world ", 60, 10), item(" ", 55, 10, 5), item("Second", 0, 40), item("Hello", 0, 12), { type: "beginMarkedContent" }];
    expect(extractTextFromPdfContent(items, viewport, all)).toBe("Hello world Second line");
  });

  it("takes only what the bounds cover", () => {
    const items = [item("above", 0, 10), item("inside", 0, 40), item("aside", 200, 40), item("below", 0, 70)];
    expect(extractTextFromPdfContent(items, viewport, { x: 0, y: 38, width: 100, height: 14 })).toBe("inside");
    expect(extractTextFromPdfContent(items, viewport, { x: 0, y: 150, width: 100, height: 14 })).toBe("");
  });

  it("takes the marked words of an item that is a whole line", () => {
    // "one two three": "two" is from 40 to 70
    expect(extractTextFromPdfContent([item("one two three", 0, 40)], viewport, { x: 38, y: 40, width: 34, height: 10 })).toBe("two");
  });

  it("does not take a neighbouring line that the bounds only touch", () => {
    expect(extractTextFromPdfContent([item("up", 0, 30), item("mid", 0, 40), item("low", 0, 50)], viewport, { x: 0, y: 37, width: 90, height: 16 })).toBe("mid");
  });

  it("asks the viewport where a point is", () => {
    const convertToViewportPoint = vi.fn((x: number, y: number) => [x + 500, 200 - y]);
    expect(extractTextFromPdfContent([item("moved", 0, 40)], { height: 200, convertToViewportPoint }, { x: 500, y: 40, width: 50, height: 10 })).toBe("moved");
    expect(convertToViewportPoint).toHaveBeenCalled();
  });

  it("follows text that runs upwards", () => {
    const up: PdfTextItemLike = { str: "first second", transform: [0, 10, -10, 0, 50, 20], width: 120, height: 10 };
    // "second" is from 60 to 120 along the line, so from 60 to 120 above y = 20
    expect(extractTextFromPdfContent([up], viewport, { x: 38, y: 55, width: 14, height: 70 })).toBe("second");
  });
});

const page = (text: string): PdfPageLike => ({ getViewport: () => viewport, getTextContent: async () => ({ items: [item(text, 0, 40)] }) });
const requests = (count: number): HydratePageRequest[] => Array.from({ length: count }, (_, i) => ({ pageNumber: i + 1, shapes: [{ id: `s${i + 1}`, bounds: all }] }));
const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe("hydrateUnmountedPdfPages", () => {
  it.each([undefined, 1, 2, 8])("reads two pages at a time at most (concurrency %s)", async (concurrency) => {
    let running = 0;
    let most = 0;
    const getPage = vi.fn(async (n: number) => {
      most = Math.max(most, ++running);
      await tick();
      return {
        ...page(`p${n}`),
        getTextContent: async () => {
          await tick();
          running--;
          return { items: [item(`p${n}`, 0, 40)] };
        },
      };
    });
    const texts: Record<string, string> = {};
    await hydrateUnmountedPdfPages({ pdf: { getPage }, pages: requests(8), concurrency, onPageHydrated: ({ textByShapeId }) => Object.assign(texts, textByShapeId) });
    expect(most).toBe(concurrency === 1 ? 1 : 2);
    expect(getPage).toHaveBeenCalledTimes(8);
    expect(texts).toEqual(Object.fromEntries(requests(8).map(({ pageNumber: n }) => [`s${n}`, `p${n}`])));
  });

  it.each(["getPage", "getTextContent"] as const)("reports nothing after an abort during %s", async (during) => {
    const abort = new AbortController();
    const onPageHydrated = vi.fn();
    const stopAt = (n: number) => {
      if (n === 3) abort.abort();
    };
    const getPage = vi.fn(async (n: number) => {
      if (during === "getPage") stopAt(n);
      return {
        ...page("x"),
        getTextContent: async () => {
          stopAt(n);
          return { items: [] };
        },
      };
    });
    await hydrateUnmountedPdfPages({ pdf: { getPage }, pages: requests(8), concurrency: 1, signal: abort.signal, onPageHydrated });
    expect(onPageHydrated.mock.calls.map(([result]) => result.pageNumber)).toEqual([1, 2]);
    expect(getPage).toHaveBeenCalledTimes(3);
  });

  it("reads nothing when it is aborted before it begins", async () => {
    const getPage = vi.fn(async () => page("x"));
    await hydrateUnmountedPdfPages({ pdf: { getPage }, pages: requests(2), signal: AbortSignal.abort(), onPageHydrated: vi.fn() });
    expect(getPage).not.toHaveBeenCalled();
  });

  it("leaves out a page that fails, and reads the others", async () => {
    const getPage = async (n: number): Promise<PdfPageLike> => {
      if (n === 2) throw new Error("no such page");
      return n === 3 ? { ...page("x"), getTextContent: () => Promise.reject(new Error("damaged")) } : page("x");
    };
    const onPageHydrated = vi.fn();
    await expect(hydrateUnmountedPdfPages({ pdf: { getPage }, pages: requests(5), onPageHydrated })).resolves.toBeUndefined();
    expect(onPageHydrated.mock.calls.map(([result]) => result.pageNumber).sort()).toEqual([1, 4, 5]);
  });
});
