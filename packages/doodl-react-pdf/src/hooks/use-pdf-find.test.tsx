import { createAnnotationDocument } from "@n-uf/doodl-react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addSpan, makeTextLayer, renderHookLite } from "../test-utils/dom";
import { usePdfFind, type UsePdfFindOptions } from "./use-pdf-find";

const DEBOUNCE = 200;

type Layers = Record<number, HTMLElement | null>;

function setup(layers: Layers, extra: Partial<UsePdfFindOptions> = {}) {
  const options = (pages: number[]): UsePdfFindOptions => ({
    pages,
    getTextLayer: (page) => layers[page] ?? null,
    getScale: () => 1,
    debounceMs: DEBOUNCE,
    ...extra,
  });
  const hook = renderHookLite(
    (props: UsePdfFindOptions) => usePdfFind(props),
    options(Object.keys(layers).map(Number))
  );
  return { hook, options };
}

/** Let the debounce (and anything queued behind it) elapse. */
async function elapse(ms: number): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

describe("usePdfFind", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("searches the current pages when a debounced search fires, not the ones it was scheduled with", async () => {
    const layers: Layers = { 1: makeTextLayer("foo"), 2: makeTextLayer("foo") };
    const { hook, options } = setup(layers);
    hook.rerender(options([1]));

    act(() => hook.current.setQuery("foo"));
    // Pages change while the debounce is pending (virtualised scroll).
    hook.rerender(options([1, 2]));
    // The pending search reads the new pages itself: no early run.
    expect(hook.current.matches).toHaveLength(0);
    expect(hook.current.isSearching).toBe(true);

    await elapse(DEBOUNCE);
    expect(hook.current.matches.map((m) => m.page)).toEqual([1, 2]);
    expect(hook.current.isSearching).toBe(false);
  });

  it("a pages change during a new query's debounce lands once on match 1 (no early jump, '…' stays up)", async () => {
    const layers: Layers = {
      1: makeTextLayer("foo bar"),
      2: makeTextLayer("bar"),
      3: makeTextLayer("foo bar"),
    };
    const { hook, options } = setup(layers);
    hook.rerender(options([1, 2, 3]));
    act(() => hook.current.setQuery("bar"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next());
    act(() => hook.current.next());
    expect(hook.current.activeMatch?.page).toBe(3);

    act(() => hook.current.setQuery("foo"));
    const token = hook.current.locateToken;
    hook.rerender(options([1, 2, 3, 4]));

    expect(hook.current.isSearching).toBe(true);
    expect(hook.current.locateToken).toBe(token);

    await elapse(DEBOUNCE);
    expect(hook.current.activeIndex).toBe(0);
    expect(hook.current.locateToken).toBe(token + 1);
    expect(hook.current.isSearching).toBe(false);
  });

  it("keeps the active match across a pages change and does not bump the locate token", async () => {
    const layers: Layers = {
      1: makeTextLayer("foo"),
      2: makeTextLayer("foo"),
      3: makeTextLayer("foo"),
    };
    const { hook, options } = setup(layers);
    hook.rerender(options([2, 3]));
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next());
    expect(hook.current.activeMatch?.page).toBe(3);
    const token = hook.current.locateToken;

    hook.rerender(options([1, 2, 3]));

    expect(hook.current.matches.map((m) => m.page)).toEqual([1, 2, 3]);
    expect(hook.current.activeIndex).toBe(2);
    expect(hook.current.activeMatch?.page).toBe(3);
    expect(hook.current.locateToken).toBe(token);
  });

  it("an unmounted active page does not move the scroll; the exact match returns with the page", async () => {
    const layers: Layers = {
      5: makeTextLayer("foo"),
      6: makeTextLayer("foo"),
      7: makeTextLayer("x"),
      8: makeTextLayer("foo"),
    };
    const { hook, options } = setup(layers);
    hook.rerender(options([5, 6, 7]));
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next()); // page 6
    expect(hook.current.activeMatch?.page).toBe(6);
    const token = hook.current.locateToken;

    hook.rerender(options([7, 8])); // virtualised: 5 and 6 unmount

    // Silent: nearest match, no locate bump.
    expect(hook.current.activeMatch?.page).toBe(8);
    expect(hook.current.locateToken).toBe(token);

    hook.rerender(options([5, 6, 7, 8]));
    expect(hook.current.activeMatch?.page).toBe(6);
    expect(hook.current.locateToken).toBe(token);
  });

  describe("stepping from an anchor whose page unmounted", () => {
    // Match on page 2 active; scrolled to page 9 (two matches), page 2 unmounts.
    async function scrolledAway() {
      const layers: Layers = {
        1: makeTextLayer("foo"),
        2: makeTextLayer("foo"),
        9: makeTextLayer("foo foo"),
      };
      const { hook, options } = setup(layers);
      hook.rerender(options([1, 2]));
      act(() => hook.current.setQuery("foo"));
      await elapse(DEBOUNCE);
      act(() => hook.current.next()); // page 2
      expect(hook.current.activeMatch?.page).toBe(2);
      hook.rerender(options([1, 9]));
      // Silent move to the nearest later match: page 9's first.
      expect(hook.current.activeMatch).toMatchObject({ page: 9, matchIndexOnPage: 0 });
      return hook;
    }

    it("next() goes to the first match after the anchor, not the one after that", async () => {
      const hook = await scrolledAway();
      act(() => hook.current.next());
      expect(hook.current.activeMatch).toMatchObject({ page: 9, matchIndexOnPage: 0 });
      // From there it steps on normally.
      act(() => hook.current.next());
      expect(hook.current.activeMatch).toMatchObject({ page: 9, matchIndexOnPage: 1 });
    });

    it("prev() goes to the match before the anchor", async () => {
      const hook = await scrolledAway();
      act(() => hook.current.prev());
      expect(hook.current.activeMatch).toMatchObject({ page: 1, matchIndexOnPage: 0 });
    });

    it("next() wraps to the first match when the anchor is past every match", async () => {
      const layers: Layers = {
        1: makeTextLayer("foo"),
        8: makeTextLayer("foo"),
        9: makeTextLayer("foo"),
      };
      const { hook, options } = setup(layers);
      hook.rerender(options([8, 9]));
      act(() => hook.current.setQuery("foo"));
      await elapse(DEBOUNCE);
      act(() => hook.current.next()); // page 9
      hook.rerender(options([1, 8])); // page 9 unmounts; nothing follows it
      act(() => hook.current.next());
      expect(hook.current.activeMatch?.page).toBe(1);
    });
  });

  it("moves to the nearest match after the active one, and bumps, when its match is gone from a searched page", async () => {
    const layers: Layers = {
      1: makeTextLayer("foo"),
      2: makeTextLayer("foo"),
      3: makeTextLayer("foo"),
    };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next()); // page 2
    const token = hook.current.locateToken;

    await act(async () => {
      layers[2]!.replaceChildren();
      addSpan(layers[2]!, "no match here");
      await Promise.resolve();
    });
    await elapse(150);

    expect(hook.current.activeMatch?.page).toBe(3);
    expect(hook.current.locateToken).toBe(token + 1);
  });

  it("orders 'nearest after' by the pages list, not by page number", async () => {
    const layers: Layers = {
      1: makeTextLayer("foo"),
      2: makeTextLayer("foo"),
      3: makeTextLayer("foo"),
    };
    const { hook, options } = setup(layers);
    hook.rerender(options([3, 2, 1]));
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next()); // page 2 (second in the list)
    expect(hook.current.activeMatch?.page).toBe(2);

    await act(async () => {
      layers[2]!.replaceChildren();
      addSpan(layers[2]!, "nothing");
      await Promise.resolve();
    });
    await elapse(150);

    expect(hook.current.activeMatch?.page).toBe(1);
  });

  it("a layer emptied mid-rebuild (zoom) keeps the active match and does not bump", async () => {
    const layers: Layers = {
      1: makeTextLayer("foo"),
      2: makeTextLayer("foo"),
      3: makeTextLayer("foo"),
    };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next());
    expect(hook.current.activeMatch?.page).toBe(2);
    const token = hook.current.locateToken;

    await act(async () => {
      layers[2]!.replaceChildren();
      await Promise.resolve();
    });
    await elapse(150);
    expect(hook.current.matches).toHaveLength(3);
    expect(hook.current.activeMatch?.page).toBe(2);
    expect(hook.current.locateToken).toBe(token);

    await act(async () => {
      addSpan(layers[2]!, "foo");
      await Promise.resolve();
    });
    await elapse(150);
    expect(hook.current.activeMatch?.page).toBe(2);
    expect(hook.current.locateToken).toBe(token);
  });

  it("does not keep a not-ready page's old matches for a different query", async () => {
    const layers: Layers = {
      1: makeTextLayer("foo bar"),
      2: makeTextLayer("foo"),
    };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches).toHaveLength(2);

    layers[2]!.replaceChildren();
    act(() => hook.current.setQuery("bar"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches.map((m) => m.page)).toEqual([1]);
  });

  it("re-searches only the page whose layer changed and keeps the other pages' results", async () => {
    const layers: Layers = {};
    const calls: number[] = [];
    for (let i = 1; i <= 300; i++) layers[i] = makeTextLayer("foo");
    const { hook } = setup(layers, {
      getTextLayer: (page) => {
        calls.push(page);
        return layers[page] ?? null;
      },
    });
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches).toHaveLength(300);
    const shapesBefore = hook.current.getShapesForPage(7);
    calls.length = 0;

    await act(async () => {
      addSpan(layers[150]!, "foo");
      await Promise.resolve();
    });
    await elapse(150);

    expect(new Set(calls)).toEqual(new Set([150]));
    expect(hook.current.matches).toHaveLength(301);
    expect(hook.current.matches.filter((m) => m.page === 150)).toHaveLength(2);
    expect(hook.current.getShapesForPage(7)).toEqual(shapesBefore);

    // Stepping does not touch the layers at all.
    calls.length = 0;
    act(() => hook.current.next());
    expect(calls).toHaveLength(0);
  });

  it("clears isSearching when a search throws", () => {
    let boom = false;
    const layers: Layers = { 1: makeTextLayer("foo") };
    const { hook } = setup(layers, {
      getTextLayer: (page) => {
        if (boom) throw new Error("layer lookup failed");
        return layers[page] ?? null;
      },
    });
    boom = true;
    act(() => hook.current.setQuery("foo"));
    expect(hook.current.isSearching).toBe(true);
    let thrown: unknown;
    act(() => {
      try {
        hook.current.flush();
      } catch (error) {
        thrown = error;
      }
    });
    expect((thrown as Error).message).toBe("layer lookup failed");
    expect(hook.current.isSearching).toBe(false);
  });

  it("refresh() does not show isSearching", async () => {
    const layers: Layers = { 1: makeTextLayer("foo") };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.refresh());
    expect(hook.current.isSearching).toBe(false);
    await elapse(DEBOUNCE);
    expect(hook.current.matches).toHaveLength(1);
  });

  it("lands on the first match and bumps the token for a new query", async () => {
    const layers: Layers = { 1: makeTextLayer("foo bar foo") };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    const token = hook.current.locateToken;
    expect(hook.current.activeIndex).toBe(0);
    expect(token).toBeGreaterThan(0);

    act(() => hook.current.next());
    act(() => hook.current.setQuery("bar"));
    await elapse(DEBOUNCE);
    expect(hook.current.activeIndex).toBe(0);
    expect(hook.current.locateToken).toBeGreaterThan(token + 1);
  });

  it("retries a page whose text layer exists but is empty once spans render", async () => {
    const layer = makeTextLayer();
    const { hook } = setup({ 1: layer });
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches).toHaveLength(0);

    await act(async () => {
      addSpan(layer, "foo");
      await Promise.resolve();
    });
    await elapse(DEBOUNCE);

    expect(hook.current.matches).toHaveLength(1);
    expect(hook.current.activeIndex).toBe(0);
  });

  it("re-searches when a layer re-renders and keeps the active match", async () => {
    const layer = makeTextLayer("foo", "foo");
    const { hook } = setup({ 1: layer });
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next());
    expect(hook.current.activeMatch?.startIndex).toBeGreaterThan(0);
    const active = hook.current.activeMatch;
    const token = hook.current.locateToken;

    // Zoom: the layer's spans are replaced.
    await act(async () => {
      layer.replaceChildren();
      addSpan(layer, "foo");
      addSpan(layer, "foo");
      await Promise.resolve();
    });
    await elapse(DEBOUNCE);

    expect(hook.current.activeMatch?.startIndex).toBe(active?.startIndex);
    expect(hook.current.locateToken).toBe(token);
  });

  it("refresh() re-searches a layer the hook could not observe", async () => {
    const layers: Layers = { 1: null };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches).toHaveLength(0);

    layers[1] = makeTextLayer("foo");
    act(() => hook.current.refresh());
    await elapse(DEBOUNCE);
    expect(hook.current.matches).toHaveLength(1);
  });

  it("flush() runs the pending search so next() navigates the fresh results", () => {
    const layers: Layers = { 1: makeTextLayer("foo foo foo") };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    expect(hook.current.matches).toHaveLength(0);
    expect(hook.current.isSearching).toBe(true);

    let landed = false;
    act(() => {
      landed = hook.current.flush();
      hook.current.next();
    });

    // A changed query: true (landed on match 1), and next() steps from there.
    expect(landed).toBe(true);
    expect(hook.current.matches).toHaveLength(3);
    expect(hook.current.activeIndex).toBe(1);
    expect(hook.current.isSearching).toBe(false);
  });

  it("flush() returns false for a re-search of the same query and keeps the active match", async () => {
    const layers: Layers = { 1: makeTextLayer("foo foo foo") };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next());
    expect(hook.current.activeIndex).toBe(1);

    act(() => hook.current.setCaseSensitive(true));
    let landed = true;
    act(() => {
      landed = hook.current.flush();
    });

    expect(landed).toBe(false);
    expect(hook.current.activeIndex).toBe(1);
  });

  it("flush() with nothing pending does nothing and returns false", () => {
    const layers: Layers = { 1: makeTextLayer("foo") };
    const { hook } = setup(layers);
    const before = hook.current;
    let landed = true;
    act(() => {
      landed = hook.current.flush();
    });
    expect(landed).toBe(false);
    expect(hook.current.matches).toBe(before.matches);
  });

  it("surfaces truncation per page", async () => {
    const layers: Layers = {
      1: makeTextLayer("ab ab ab ab ab"),
      2: makeTextLayer("ab ab"),
    };
    const { hook } = setup(layers, { maxMatchesPerPage: 3 });
    act(() => hook.current.setQuery("ab"));
    await elapse(DEBOUNCE);

    expect(hook.current.truncated).toBe(true);
    expect(hook.current.truncatedPages).toEqual([1]);
    expect(hook.current.matches.filter((m) => m.page === 1)).toHaveLength(3);
    expect(hook.current.matches.filter((m) => m.page === 2)).toHaveLength(2);
  });

  it("does not flag a page with exactly maxMatchesPerPage matches", async () => {
    const layers: Layers = { 1: makeTextLayer("ab ab ab") };
    const { hook } = setup(layers, { maxMatchesPerPage: 3 });
    act(() => hook.current.setQuery("ab"));
    await elapse(DEBOUNCE);

    expect(hook.current.matches).toHaveLength(3);
    expect(hook.current.truncated).toBe(false);
    expect(hook.current.truncatedPages).toEqual([]);
  });

  it("passes wholeWord through as the word match mode", async () => {
    const layers: Layers = { 1: makeTextLayer("std stdx std") };
    const substring = setup(layers);
    act(() => substring.hook.current.setQuery("std"));
    await elapse(DEBOUNCE);
    expect(substring.hook.current.wholeWord).toBe(false);
    expect(substring.hook.current.matches).toHaveLength(3);

    const word = setup(layers, { wholeWord: true });
    act(() => word.hook.current.setQuery("std"));
    await elapse(DEBOUNCE);
    expect(word.hook.current.wholeWord).toBe(true);
    expect(word.hook.current.matches).toHaveLength(2);

    act(() => word.hook.current.setWholeWord(false));
    await elapse(DEBOUNCE);
    expect(word.hook.current.matches).toHaveLength(3);
  });

  it("passes accept to each page's search, with the page's searched string and the candidate's offsets", async () => {
    const layers: Layers = { 1: makeTextLayer("a a a"), 2: makeTextLayer("US$10") };
    const calls: [string, number, number][] = [];
    // A host's rule: drop a candidate that starts at 0
    const accept = (text: string, start: number, end: number) => {
      calls.push([text, start, end]);
      return start !== 0;
    };
    const { hook } = setup(layers, { accept });
    act(() => hook.current.setQuery("a a"));
    await elapse(DEBOUNCE);
    expect(calls).toEqual([
      ["a a a", 0, 3],
      ["a a a", 2, 5],
    ]);
    expect(hook.current.matches.map((m) => [m.page, m.startIndex, m.text])).toEqual([[1, 2, "a a"]]);

    act(() => hook.current.setQuery("$10"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches.map((m) => [m.page, m.startIndex, m.text])).toEqual([[2, 2, "$10"]]);
  });

  it("a changed accept drops the cached pages, so a later one-page re-search never mixes the two", async () => {
    const layers: Layers = { 1: makeTextLayer("a a a"), 2: makeTextLayer("a a a") };
    // First rule drops the candidate at 0; the second accepts everything.
    const dropFirst = (_text: string, start: number) => start !== 0;
    const acceptAll = () => true;
    const { hook, options } = setup(layers, { accept: dropFirst });
    act(() => hook.current.setQuery("a a"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches.map((m) => [m.page, m.startIndex])).toEqual([
      [1, 2],
      [2, 2],
    ]);

    // A new accept: no search starts by itself, nothing changes yet.
    hook.rerender({ ...options([1, 2]), accept: acceptAll });
    expect(hook.current.matches.map((m) => [m.page, m.startIndex])).toEqual([
      [1, 2],
      [2, 2],
    ]);

    // Only page 2's layer changes; page 1 must be searched again as well.
    await act(async () => {
      layers[2]!.replaceChildren();
      addSpan(layers[2]!, "a a a");
      await Promise.resolve();
    });
    await elapse(150);
    expect(hook.current.matches.map((m) => [m.page, m.startIndex])).toEqual([
      [1, 0],
      [2, 0],
    ]);
  });

  it("an accept that stays the same keeps a one-page re-search to that page", async () => {
    const layers: Layers = { 1: makeTextLayer("a a a"), 2: makeTextLayer("a a a") };
    const calls: number[] = [];
    const accept = (_text: string, start: number) => {
      calls.push(start);
      return true;
    };
    const { hook } = setup(layers, { accept });
    act(() => hook.current.setQuery("a a"));
    await elapse(DEBOUNCE);
    calls.length = 0;
    await act(async () => {
      layers[2]!.replaceChildren();
      addSpan(layers[2]!, "a a a");
      await Promise.resolve();
    });
    await elapse(150);
    // Page 2 only: "a a a" has two candidates, 0 and 2.
    expect(calls).toEqual([0, 2]);
  });

  it("without accept, overlapping candidates still merge as before", async () => {
    const { hook } = setup({ 1: makeTextLayer("a a a") });
    act(() => hook.current.setQuery("a a"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches.map((m) => [m.startIndex, m.text])).toEqual([[0, "a a a"]]);
  });

  it("finds the cell of a table as a whole word, unless gaps are not measured", async () => {
    /** Two spans on one line, 34 px apart, with nothing between them in the markup. */
    const table = (): HTMLElement => {
      const layer = makeTextLayer("Amount");
      addSpan(layer, "100").getBoundingClientRect = () => new DOMRect(94, 0, 30, 20);
      return layer;
    };
    const layers: Layers = { 1: table(), 2: table() };
    const { hook, options } = setup(layers, { wholeWord: true });
    act(() => hook.current.setQuery("100"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches.map((m) => [m.page, m.startIndex, m.text])).toEqual([[1, 7, "100"], [2, 7, "100"]]);

    // A search of one page after the change does not keep what the other one had with the gaps.
    hook.rerender({ ...options([1, 2]), measureGaps: false });
    await act(async () => {
      layers[2]!.append(document.createElement("i"));
      await Promise.resolve();
    });
    await elapse(150);
    expect(hook.current.matches).toHaveLength(0);
  });

  it("shows the matches on the pages of a document, and nothing of them is in it", async () => {
    const doc = createAnnotationDocument({ pages: [{ id: "1" }, { id: "2" }] });
    const before = doc.getSnapshot();
    const layers: Layers = { 1: makeTextLayer("foo", "a foo"), 2: makeTextLayer("bar") };
    const { hook } = setup(layers, { doc, getScale: () => 2 });
    const shownOn = (page: string) => doc.getEphemeralSnapshot(page).flatMap(({ shapes = [] }) => shapes);

    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    // the second line, 10 px a letter, at scale 2
    expect(shownOn("1")).toMatchObject([{ x: 0, y: 0, width: 15, height: 10 }, { x: 10, y: 10, width: 15, height: 10 }]);
    const strokes = () => shownOn("1").map(({ style }) => style.strokeWidth);
    expect(strokes()).toEqual([2, 0]);
    act(() => hook.current.next());
    expect(strokes()).toEqual([0, 2]);

    act(() => hook.current.setQuery("bar"));
    await elapse(DEBOUNCE);
    expect([shownOn("1").length, shownOn("2").length]).toEqual([0, 1]);
    expect(doc.getSnapshot()).toBe(before);

    hook.unmount();
    expect(doc.getEphemeralSnapshot()).toEqual([]);
  });

  it("flashes the match that is gone to, once for each jump, in the document and in no entry", async () => {
    const doc = createAnnotationDocument({ pages: [{ id: "1" }, { id: "2" }] });
    const pingBounds = vi.spyOn(doc.effects!, "pingBounds");
    const layers: Layers = { 1: makeTextLayer("foo"), 2: makeTextLayer("bar", "a foo") };
    const { hook, options } = setup(layers, { doc });
    act(() => hook.current.setQuery("foo"));
    expect(pingBounds).not.toHaveBeenCalled();
    await elapse(DEBOUNCE);
    const flash = { type: "locateFlash" };
    expect(pingBounds.mock.calls).toEqual([[{ x: 0, y: 0, width: 30, height: 20 }, "1", flash]]);

    act(() => hook.current.next());
    expect(pingBounds.mock.calls.slice(1)).toEqual([[{ x: 20, y: 20, width: 30, height: 20 }, "2", flash]]);
    // (the document has it until it is over, for a view of the page that comes only now)
    expect(doc.effects!.getActive("2")).toMatchObject([{ kind: "bounds", bounds: { x: 20, y: 20 } }]);

    // a search again that keeps the match is no jump
    hook.rerender(options([2]));
    act(() => hook.current.refresh());
    await elapse(DEBOUNCE);
    expect(hook.current.activeMatch?.page).toBe(2);
    expect(pingBounds).toHaveBeenCalledTimes(2);

    act(() => hook.current.clear());
    expect(pingBounds).toHaveBeenCalledTimes(2);
  });

  it("finds in a document without effects", async () => {
    const doc = createAnnotationDocument({ pages: [{ id: "1" }], effects: false });
    const { hook } = setup({ 1: makeTextLayer("foo") }, { doc });
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    expect(hook.current.matches).toHaveLength(1);
  });

  it("clear() drops results and cancels a pending search", async () => {
    const layers: Layers = { 1: makeTextLayer("foo") };
    const { hook } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    act(() => hook.current.clear());
    await elapse(DEBOUNCE * 2);

    expect(hook.current.query).toBe("");
    expect(hook.current.matches).toHaveLength(0);
    expect(hook.current.isSearching).toBe(false);
  });
});
