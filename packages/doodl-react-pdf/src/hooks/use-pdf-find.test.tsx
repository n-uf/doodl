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
    expect(hook.current.matches.map((m) => m.page)).toEqual([1, 2]);

    await elapse(DEBOUNCE);
    expect(hook.current.matches.map((m) => m.page)).toEqual([1, 2]);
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

  it("moves to the nearest match after the active one when it leaves, and bumps the token", async () => {
    const layers: Layers = {
      1: makeTextLayer("foo"),
      2: makeTextLayer("foo"),
      3: makeTextLayer("foo"),
    };
    const { hook, options } = setup(layers);
    act(() => hook.current.setQuery("foo"));
    await elapse(DEBOUNCE);
    act(() => hook.current.next()); // page 2
    const token = hook.current.locateToken;

    hook.rerender(options([1, 3])); // page 2 unmounts

    expect(hook.current.activeMatch?.page).toBe(3);
    expect(hook.current.locateToken).toBeGreaterThan(token);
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
