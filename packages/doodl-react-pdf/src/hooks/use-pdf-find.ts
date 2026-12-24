"use client";

/**
 * usePdfFind - Reusable find-in-PDF state machine
 *
 * Wraps `findTextInLayerDetailed` (from `@n-uf/doodl/text-layer`) with:
 * - debounced multi-page search across whatever text layers the consumer
 *   currently has rendered (single page, exploded/scroll, virtualized, …)
 * - a re-search when the page list changes or a page's text layer renders /
 *   re-renders (a MutationObserver per searched layer), keeping the active
 *   match by identity so a virtualised scroll does not jump back to match 1
 * - highlights of the matches on the pages of a `doc`, as ephemeral entries of
 *   the document: they are in no transaction, no undo and no saved file. Or as
 *   shapes, from `getShapesForPage`, for a host that shows them itself
 * - next/prev navigation with wraparound
 * - a `locateToken` consumers can watch to scroll the active match into view
 *
 * This hook does NOT touch the DOM for scrolling — different consumers have
 * very different scroll containers/strategies (single page vs. virtualized
 * scroll), so that stays the consumer's responsibility. Watch
 * `activeMatch` + `locateToken` in an effect to do so.
 */

import type { Bounds, DoodlDocument, PageSnapshot, ShapeStyle } from "@n-uf/doodl";
import type { AnnotationShape } from "@n-uf/doodl-react";
import type { RectShape } from "@n-uf/doodl/shapes";
import { createTextLayerIndex, findTextInLayerDetailed, type FindTextOptions } from "@n-uf/doodl/text-layer";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { pdfPageId } from "../pdf-document";

// =============================================================================
// TYPES
// =============================================================================

/** One match, located on a specific page. */
export interface FindMatchRef {
  /** Page number (1-indexed) this match was found on */
  page: number;
  /** Index of this match within its page's results */
  matchIndexOnPage: number;
  /**
   * Start index of the match in the page's concatenated text-layer text.
   * Stable across re-searches and zoom, so `page` + `startIndex` identifies a
   * match (`matchIndexOnPage` can shift when matches appear before it).
   */
  startIndex: number;
  /** Shape id of the match's primary (first-bound) highlight rect in `getShapesForPage` */
  shapeId: string;
  /** Matched text */
  text: string;
}

export interface UsePdfFindOptions {
  /**
   * Pages to search, in the order they should be navigated (e.g. `[1,2,3]`).
   * Pass only the pages currently available/rendered — for scroll/virtualized
   * viewers this is "visible/mounted pages" as a practical v1 scope.
   */
  pages: number[];
  /**
   * Resolve the text layer element for a page. Return null when the page
   * isn't rendered/available yet (it's simply skipped).
   */
  getTextLayer: (page: number) => HTMLElement | null;
  /**
   * Resolve the render scale for a page (must match the scale the text
   * layer/annotation layer is rendered at for correct highlight coords).
   */
  getScale: (page: number) => number;
  /**
   * The document of the pages. The matches are shown on its pages, on top of
   * the shapes, in every view of them, for as long as they are found, and the
   * one that becomes active flashes (if the document has `effectsPlugin`).
   * Without it nothing is shown: merge `getShapesForPage` into the shapes of a
   * page.
   */
  doc?: DoodlDocument<AnnotationShape>;
  /** Case-sensitive search (default: false) */
  caseSensitive?: boolean;
  /**
   * Whole-word matching (default: false = substring). Initial value, like
   * `caseSensitive`; passes `matchMode: "word"` to the search when on.
   */
  wholeWord?: boolean;
  /** Debounce (ms) before re-searching on query/option changes (default: 200) */
  debounceMs?: number;
  /**
   * Max matches per page passed to `findTextInLayerDetailed`
   * (default: 50). Pages cut short are listed in `truncatedPages`.
   */
  maxMatchesPerPage?: number;
  /**
   * A host's test every candidate must pass, passed to each page's
   * `findTextInLayerDetailed` as `accept` (default: none). Asked with the
   * page's searched string and the candidate's UTF-16 offsets, before
   * overlapping candidates merge and before any box is computed. Read when a
   * search runs, like `getTextLayer`: a new function is used from the next
   * search on and does not start one (call `refresh()` for that). A changed
   * function drops every page's cached result, so the next search never mixes
   * pages searched under the old and the new one; pass a stable function (one
   * `useCallback`), as a new one on every render makes each search a full one.
   */
  accept?: FindTextOptions["accept"];
  /**
   * Whether a visible gap between two spans is a space (default: true), as in
   * `createTextLayerIndex`: the cells of a table are words of their own then,
   * which the PDF may not say. `startIndex` counts such a space. Read when a
   * search runs, like `accept`.
   */
  measureGaps?: boolean;
  /** Style for non-active match highlights (default: amber fill, no stroke) */
  matchStyle?: ShapeStyle;
  /** Style for the active match highlight (default: stronger amber + stroke) */
  activeMatchStyle?: ShapeStyle;
}

export interface UsePdfFindReturn {
  /** Current search query */
  query: string;
  /** Set the search query (triggers a debounced re-search) */
  setQuery: (query: string) => void;
  /** Case-sensitive toggle */
  caseSensitive: boolean;
  setCaseSensitive: (value: boolean) => void;
  /** Whole-word toggle (default: false = substring) */
  wholeWord: boolean;
  setWholeWord: (value: boolean) => void;
  /** All matches across the searched pages, in page/document order */
  matches: FindMatchRef[];
  /** Index of the active match within `matches`, or -1 when none */
  activeIndex: number;
  /** The active match, or null */
  activeMatch: FindMatchRef | null;
  /**
   * Bumped whenever the active match changes (new search landing, next, prev,
   * or a re-search that had to move the active match). A re-search that keeps
   * the same active match (pages changed, a layer rendered) does not bump it.
   * Watch this (plus `activeMatch`) to scroll the match into view. With a
   * `doc` it flashes by itself.
   */
  locateToken: number;
  /** Move to the next match (wraps around) */
  next: () => void;
  /** Move to the previous match (wraps around) */
  prev: () => void;
  /** Clear the query, matches, and highlights */
  clear: () => void;
  /**
   * The highlights of a page as shapes, for a host that gives no `doc`: they
   * are not persisted, selectable or tracked, so they can be merged into the
   * page's `shapes` prop. (`onShapesChange` then has them too: leave out what
   * is not persisted before you save.)
   */
  getShapesForPage: (page: number) => PageSnapshot<RectShape>;
  /** True while a debounced search is pending/running */
  isSearching: boolean;
  /**
   * True when at least one page has more matches than `maxMatchesPerPage`,
   * so `matches` is not the complete list.
   */
  truncated: boolean;
  /** Pages (in search order) whose match list was cut at `maxMatchesPerPage` */
  truncatedPages: number[];
  /**
   * Run a pending debounced search now (no-op when none is pending).
   * Returns true when it ran a search for a changed query, which landed on
   * the first match (so a caller handling Enter should not step on). Returns
   * false when nothing was pending or the run only re-searched the same query
   * (an option toggle, a layer change): the active match was kept.
   */
  flush: () => boolean;
  /**
   * Re-search soon (debounced), keeping the active match. Call it when a text
   * layer changed in a way the hook cannot see (e.g. a layer element that
   * mounted after the page list was set). Content changes of already mounted
   * layers are picked up automatically.
   */
  refresh: () => void;
}

// =============================================================================
// CONSTANTS
// =============================================================================

const DEFAULT_DEBOUNCE_MS = 200;
const DEFAULT_MAX_MATCHES_PER_PAGE = 50;
/** Settle time (ms) after a text-layer mutation before re-searching. */
const LAYER_SETTLE_MS = 100;
const FIND_SHAPE_PREFIX = "find-match";

/**
 * Non-active matches: cool amber fill, no stroke — clearly a find hit but
 * quieter than the current match. Not the blue of new shapes, so find
 * highlights never read as overlay annotation boxes.
 */
const DEFAULT_MATCH_STYLE: ShapeStyle = {
  fill: "#FBBF24",
  fillOpacity: 0.4,
  stroke: "none",
  strokeWidth: 0,
  blendMode: "multiply",
};

/** Active match: stronger fill + solid stroke so current vs others is obvious. */
const DEFAULT_ACTIVE_MATCH_STYLE: ShapeStyle = {
  fill: "#F59E0B",
  fillOpacity: 0.55,
  stroke: "#B45309",
  strokeWidth: 2,
  strokeOpacity: 1,
  blendMode: "multiply",
};

/** Whose ephemeral entries the highlights are in a document. */
const FIND_ACTOR = "pdf-find";

/** Non-interactive, not persisted/tracked — safe to merge into any shapes array. */
const FIND_SHAPE_BEHAVIOR = {
  persisted: false,
  selectable: false,
  editable: false,
  tracked: false,
  deletable: false,
  clickable: false,
  zOrder: 30,
  styleMode: "normal" as const,
};

function findMatchShapeId(page: number, matchIndex: number, boundIndex: number): string {
  return `${FIND_SHAPE_PREFIX}:${page}:${matchIndex}:${boundIndex}`;
}

// =============================================================================
// INTERNAL: per-page raw match storage (bounds kept for shape rendering)
// =============================================================================

interface PageMatches {
  page: number;
  /** One entry per match on this page; each entry is its bounds rects. */
  matches: {
    text: string;
    startIndex: number;
    bounds: readonly Bounds[];
  }[];
}

/** Everything one search produced; replaced as a whole. */
interface FindState {
  pageMatches: PageMatches[];
  matches: FindMatchRef[];
  activeIndex: number;
  truncatedPages: number[];
  /** Query + options these results were found with. */
  key: string;
}

const EMPTY_STATE: FindState = {
  pageMatches: [],
  matches: [],
  activeIndex: -1,
  truncatedPages: [],
  key: "",
};

/** Flatten per-page results into the page-ordered match list. */
function flattenMatches(pageMatches: PageMatches[]): FindMatchRef[] {
  const flat: FindMatchRef[] = [];
  for (const pageEntry of pageMatches) {
    pageEntry.matches.forEach((match, matchIndexOnPage) => {
      flat.push({
        page: pageEntry.page,
        matchIndexOnPage,
        startIndex: match.startIndex,
        shapeId: findMatchShapeId(pageEntry.page, matchIndexOnPage, 0),
        text: match.text,
      });
    });
  }
  return flat;
}

/** The user's place in the results: a match by page + start index. */
interface Anchor {
  page: number;
  startIndex: number;
}

function anchorOf(match: FindMatchRef): Anchor {
  return { page: match.page, startIndex: match.startIndex };
}

/**
 * Where the anchor would sit in the match list: the index of the first match
 * after it, in the order of the searched pages (`matches.length` when none
 * follows). An anchor on a page that is not in the list is placed by page
 * number.
 */
function insertionPoint(
  matches: FindMatchRef[],
  anchor: Anchor,
  pages: number[]
): number {
  const position = new Map(pages.map((page, i) => [page, i]));
  const anchorPos = position.get(anchor.page);
  const after = matches.findIndex((m) => {
    if (anchorPos === undefined) {
      return m.page > anchor.page || (m.page === anchor.page && m.startIndex > anchor.startIndex);
    }
    const pos = position.get(m.page) ?? Infinity;
    return (
      pos > anchorPos || (pos === anchorPos && m.startIndex > anchor.startIndex)
    );
  });
  return after >= 0 ? after : matches.length;
}

/** Nearest match after the anchor (the last match when none follows). */
function nearestAfter(
  matches: FindMatchRef[],
  anchor: Anchor,
  pages: number[]
): number {
  return Math.min(insertionPoint(matches, anchor, pages), matches.length - 1);
}

interface ResolvedActive {
  index: number;
  anchor: Anchor | null;
  /** The active match moved to somewhere the consumer should scroll to. */
  moved: boolean;
}

/**
 * Pick the active match of a new result list from the user's anchor.
 *
 * - no anchor: the first match (a landing, so `moved`);
 * - the anchor's match is there: keep it;
 * - gone, but its page is not searchable right now (unmounted, layer missing
 *   or empty): point at the nearest match silently and keep the anchor, so the
 *   exact match is restored when the page comes back;
 * - gone while its page was searched: move to the nearest match after it and
 *   re-anchor there (`moved`).
 */
function resolveActive(
  matches: FindMatchRef[],
  anchor: Anchor | null,
  anchorPageSearched: boolean,
  pages: number[]
): ResolvedActive {
  if (matches.length === 0) return { index: -1, anchor, moved: false };
  if (anchor === null) {
    return { index: 0, anchor: anchorOf(matches[0]!), moved: true };
  }
  const exact = matches.findIndex(
    (m) => m.page === anchor.page && m.startIndex === anchor.startIndex
  );
  if (exact >= 0) return { index: exact, anchor, moved: false };
  const index = nearestAfter(matches, anchor, pages);
  if (!anchorPageSearched) return { index, anchor, moved: false };
  return { index, anchor: anchorOf(matches[index]!), moved: true };
}

/** A text layer whose spans exist; an empty one is mid-render (or rebuilt). */
function layerHasText(layer: HTMLElement): boolean {
  return layer.querySelector("span") !== null;
}

// =============================================================================
// HOOK
// =============================================================================

export function usePdfFind(options: UsePdfFindOptions): UsePdfFindReturn {
  const {
    pages,
    getTextLayer,
    getScale,
    doc,
    caseSensitive: caseSensitiveProp,
    wholeWord: wholeWordProp,
    debounceMs = DEFAULT_DEBOUNCE_MS,
    maxMatchesPerPage = DEFAULT_MAX_MATCHES_PER_PAGE,
    accept,
    measureGaps = true,
    matchStyle = DEFAULT_MATCH_STYLE,
    activeMatchStyle = DEFAULT_ACTIVE_MATCH_STYLE,
  } = options;

  const [query, setQueryState] = useState("");
  const [caseSensitive, setCaseSensitiveState] = useState(
    caseSensitiveProp ?? false
  );
  const [wholeWord, setWholeWordState] = useState(wholeWordProp ?? false);
  const [state, setState] = useState<FindState>(EMPTY_STATE);
  const [locateToken, setLocateToken] = useState(0);
  const [isSearching, setIsSearching] = useState(false);

  // Everything a (debounced / observer-driven) search reads lives in refs, so
  // a search that fires later always sees the current pages, query and
  // options — never the ones captured when it was scheduled. Option refs are
  // synced in a layout effect (not during render), before any passive effect.
  const pagesRef = useRef(pages);
  const getTextLayerRef = useRef(getTextLayer);
  const getScaleRef = useRef(getScale);
  const maxMatchesRef = useRef(maxMatchesPerPage);
  const debounceMsRef = useRef(debounceMs);
  const acceptRef = useRef(accept);
  const measureGapsRef = useRef(measureGaps);
  /** Bumped when `accept` changes; part of the cache key, so no page searched under the old one is reused. */
  const acceptGenerationRef = useRef(0);
  useLayoutEffect(() => {
    pagesRef.current = pages;
    getTextLayerRef.current = getTextLayer;
    getScaleRef.current = getScale;
    maxMatchesRef.current = maxMatchesPerPage;
    debounceMsRef.current = debounceMs;
    if (acceptRef.current !== accept) acceptGenerationRef.current += 1;
    acceptRef.current = accept;
    measureGapsRef.current = measureGaps;
  });
  const queryRef = useRef("");
  /** The user's place in the results (see resolveActive). */
  const anchorRef = useRef<Anchor | null>(null);
  /** Pages whose layer mutated since they were last searched. */
  const dirtyPagesRef = useRef(new Set<number>());
  const caseSensitiveRef = useRef(caseSensitive);
  const wholeWordRef = useRef(wholeWord);
  // Latest committed result, readable before React re-renders (flush + next).
  const stateRef = useRef<FindState>(EMPTY_STATE);

  const commitState = useCallback((nextState: FindState) => {
    stateRef.current = nextState;
    setState(nextState);
  }, []);

  const debounceHandleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A pending debounced search came from a query change (lands on match 1). */
  const pendingFreshRef = useRef(false);
  const layerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const observersRef = useRef(
    new Map<number, { layer: HTMLElement; observer: MutationObserver }>()
  );

  const disconnectObservers = useCallback(() => {
    for (const entry of observersRef.current.values()) {
      entry.observer.disconnect();
    }
    observersRef.current.clear();
    dirtyPagesRef.current.clear();
    if (layerTimerRef.current !== null) {
      clearTimeout(layerTimerRef.current);
      layerTimerRef.current = null;
    }
  }, []);

  const runSearchRef = useRef<(fresh: boolean, only?: Set<number>) => void>(
    () => {}
  );

  /**
   * Watch the text layer of the searched pages (all of them, or just `only`):
   * when a layer's spans are added or replaced (first render, zoom,
   * re-render) that page is marked dirty and searched again after a short
   * settle, keeping the active match.
   */
  const syncObservers = useCallback((only?: Iterable<number>) => {
    if (typeof MutationObserver === "undefined") return;
    const observers = observersRef.current;
    const wanted = new Set(pagesRef.current);
    if (only === undefined) {
      for (const [page, entry] of observers) {
        if (!wanted.has(page)) {
          entry.observer.disconnect();
          observers.delete(page);
        }
      }
    }
    for (const page of only ?? wanted) {
      if (!wanted.has(page)) continue;
      const layer = getTextLayerRef.current(page);
      const existing = observers.get(page);
      if (existing !== undefined && existing.layer === layer) continue;
      existing?.observer.disconnect();
      observers.delete(page);
      if (!layer) continue;
      const observer = new MutationObserver(() => {
        dirtyPagesRef.current.add(page);
        if (layerTimerRef.current !== null) clearTimeout(layerTimerRef.current);
        layerTimerRef.current = setTimeout(() => {
          layerTimerRef.current = null;
          if (queryRef.current.trim().length === 0) return;
          // A pending query search covers every page itself.
          if (debounceHandleRef.current !== null) return;
          const dirty = new Set(
            [...dirtyPagesRef.current].filter((p) =>
              pagesRef.current.includes(p)
            )
          );
          dirtyPagesRef.current.clear();
          if (dirty.size === 0) return;
          runSearchRef.current(false, dirty);
        }, LAYER_SETTLE_MS);
      });
      observer.observe(layer, { childList: true });
      observers.set(page, { layer, observer });
    }
  }, []);

  /**
   * Search synchronously: every page in the current list, or only `only`
   * (pages whose layer changed) spliced into the previous results.
   *
   * A page whose layer is missing or has no text spans yet is "not ready": its
   * previous matches (same query and options) are kept instead of being
   * replaced by "no matches", so a layer that is cleared and refilled (zoom)
   * does not lose the active match.
   *
   * `fresh` (the query changed) lands on the first match and bumps the locate
   * token. Otherwise the user's anchor (page + start index) keeps the active
   * match, and the token is bumped only when the anchor's match is gone from a
   * page that was searched (see resolveActive).
   */
  const runSearch = useCallback(
    (fresh: boolean, only?: Set<number>) => {
      try {
        const searchQuery = queryRef.current;
        if (searchQuery.trim().length === 0) {
          anchorRef.current = null;
          commitState(EMPTY_STATE);
          disconnectObservers();
          return;
        }

        const key = JSON.stringify([
          searchQuery,
          caseSensitiveRef.current,
          wholeWordRef.current,
          acceptGenerationRef.current,
          measureGapsRef.current,
        ]);
        const previous = stateRef.current;
        const reuse = previous.key === key;
        const previousByPage = new Map(
          reuse ? previous.pageMatches.map((p) => [p.page, p]) : []
        );
        const previousTruncated = new Set(reuse ? previous.truncatedPages : []);
        const searchedPages: number[] = [];
        const notReady = new Set<number>();
        const results: PageMatches[] = [];
        const truncatedPages: number[] = [];
        const pages = pagesRef.current;

        for (const page of pages) {
          const examine = only === undefined || only.has(page) || !reuse;
          const kept = previousByPage.get(page);
          if (!examine) {
            if (kept) results.push(kept);
            if (previousTruncated.has(page)) truncatedPages.push(page);
            continue;
          }
          searchedPages.push(page);
          const layer = getTextLayerRef.current(page);
          if (!layer || !layerHasText(layer)) {
            notReady.add(page);
            if (kept) results.push(kept);
            if (previousTruncated.has(page)) truncatedPages.push(page);
            continue;
          }
          const index = createTextLayerIndex(layer, { scale: getScaleRef.current(page), measureGaps: measureGapsRef.current });
          const found = findTextInLayerDetailed(index, searchQuery, {
            ignoreCase: !caseSensitiveRef.current,
            maxMatches: maxMatchesRef.current,
            matchMode: wholeWordRef.current ? "word" : "substring",
            accept: acceptRef.current,
          });
          if (found.truncated) truncatedPages.push(page);
          if (found.matches.length > 0) {
            results.push({
              page,
              matches: found.matches.map((m) => ({
                text: m.text,
                startIndex: m.start,
                bounds: m.rects,
              })),
            });
          }
        }

        const flat = flattenMatches(results);
        const anchor = fresh ? null : anchorRef.current;
        const resolved = resolveActive(
          flat,
          anchor,
          anchor !== null &&
            pages.includes(anchor.page) &&
            !notReady.has(anchor.page),
          pages
        );
        anchorRef.current = resolved.anchor;

        commitState({
          pageMatches: results,
          matches: flat,
          activeIndex: resolved.index,
          truncatedPages,
          key,
        });
        if (resolved.moved) setLocateToken((t) => t + 1);
        if (only === undefined) {
          dirtyPagesRef.current.clear();
          syncObservers();
        } else {
          syncObservers(searchedPages);
        }
      } finally {
        setIsSearching(false);
      }
    },
    [commitState, disconnectObservers, syncObservers]
  );
  useLayoutEffect(() => {
    runSearchRef.current = runSearch;
  }, [runSearch]);

  const flush = useCallback((): boolean => {
    if (debounceHandleRef.current === null) return false;
    clearTimeout(debounceHandleRef.current);
    debounceHandleRef.current = null;
    const fresh = pendingFreshRef.current;
    pendingFreshRef.current = false;
    runSearch(fresh);
    return fresh;
  }, [runSearch]);

  const scheduleSearch = useCallback(
    (fresh: boolean, showSearching = true) => {
      pendingFreshRef.current = pendingFreshRef.current || fresh;
      if (debounceHandleRef.current !== null) {
        clearTimeout(debounceHandleRef.current);
      }
      if (showSearching && queryRef.current.trim().length > 0) {
        setIsSearching(true);
      }
      debounceHandleRef.current = setTimeout(() => {
        debounceHandleRef.current = null;
        const wasFresh = pendingFreshRef.current;
        pendingFreshRef.current = false;
        runSearch(wasFresh);
      }, debounceMsRef.current);
    },
    [runSearch]
  );

  const setQuery = useCallback(
    (next: string) => {
      queryRef.current = next;
      setQueryState(next);
      scheduleSearch(true);
    },
    [scheduleSearch]
  );

  const setCaseSensitive = useCallback(
    (value: boolean) => {
      caseSensitiveRef.current = value;
      setCaseSensitiveState(value);
      scheduleSearch(false);
    },
    [scheduleSearch]
  );

  const setWholeWord = useCallback(
    (value: boolean) => {
      wholeWordRef.current = value;
      setWholeWordState(value);
      scheduleSearch(false);
    },
    [scheduleSearch]
  );

  /**
   * Re-search soon, keeping the active match, and watch layers that mounted
   * since the last search. It does not show `isSearching` (nothing the user
   * typed is pending).
   */
  const refresh = useCallback(() => {
    if (queryRef.current.trim().length === 0) return;
    syncObservers();
    scheduleSearch(false, false);
  }, [scheduleSearch, syncObservers]);

  // Re-search (immediately, no debounce) when the set of searchable pages
  // changes and a query is active — e.g. more pages mount during scroll. The
  // user's anchor keeps the active match, so a virtualised scroll does not
  // jump back to 1. A pending debounced search reads the current pages itself
  // (and must not be pre-empted: it would land twice and clear "…" early).
  const pagesKey = pages.join(",");
  useEffect(() => {
    if (debounceHandleRef.current !== null) return;
    if (queryRef.current.trim().length === 0) return;
    runSearch(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run keyed on pagesKey, not the pages array identity
  }, [pagesKey]);

  useEffect(() => {
    return () => {
      if (debounceHandleRef.current !== null) {
        clearTimeout(debounceHandleRef.current);
      }
      disconnectObservers();
    };
  }, [disconnectObservers]);

  const { pageMatches, matches, activeIndex, truncatedPages } = state;
  const activeMatch = activeIndex >= 0 ? (matches[activeIndex] ?? null) : null;

  const step = useCallback(
    (direction: 1 | -1) => {
      const current = stateRef.current;
      const count = current.matches.length;
      if (count === 0) return;
      // The anchor's match may be gone (its page unmounted): the active index
      // then only points at the nearest match after it, so step from where the
      // anchor would sit: next lands on that match, prev on the one before.
      const anchor = anchorRef.current;
      const activeNow = current.matches[current.activeIndex];
      const anchorGone =
        anchor !== null &&
        !(
          activeNow !== undefined &&
          activeNow.page === anchor.page &&
          activeNow.startIndex === anchor.startIndex
        );
      let index: number;
      if (anchor !== null && anchorGone) {
        const at = insertionPoint(current.matches, anchor, pagesRef.current);
        index = direction === 1 ? at % count : (at - 1 + count) % count;
      } else if (direction === 1) {
        index = current.activeIndex < 0 ? 0 : (current.activeIndex + 1) % count;
      } else {
        index = current.activeIndex <= 0 ? count - 1 : current.activeIndex - 1;
      }
      anchorRef.current = anchorOf(current.matches[index]!);
      commitState({ ...current, activeIndex: index });
      setLocateToken((t) => t + 1);
    },
    [commitState]
  );

  const next = useCallback(() => step(1), [step]);
  const prev = useCallback(() => step(-1), [step]);

  const clear = useCallback(() => {
    if (debounceHandleRef.current !== null) {
      clearTimeout(debounceHandleRef.current);
      debounceHandleRef.current = null;
    }
    pendingFreshRef.current = false;
    queryRef.current = "";
    anchorRef.current = null;
    setQueryState("");
    commitState(EMPTY_STATE);
    setIsSearching(false);
    disconnectObservers();
  }, [commitState, disconnectObservers]);

  const getShapesForPage = useCallback(
    (page: number): PageSnapshot<RectShape> => {
      const pageEntry = pageMatches.find((p) => p.page === page);
      if (!pageEntry) return [];

      const shapes: RectShape[] = [];
      pageEntry.matches.forEach((match, matchIndexOnPage) => {
        const isActive =
          activeMatch !== null &&
          activeMatch.page === page &&
          activeMatch.matchIndexOnPage === matchIndexOnPage;
        const style = isActive ? activeMatchStyle : matchStyle;

        match.bounds.forEach((bound, boundIndex) => {
          const shape: RectShape = {
            id: findMatchShapeId(page, matchIndexOnPage, boundIndex),
            type: "rect",
            x: bound.x,
            y: bound.y,
            width: bound.width,
            height: bound.height,
            style,
            behavior: FIND_SHAPE_BEHAVIOR,
          };
          shapes.push(shape);
        });
      });
      return shapes;
    },
    [pageMatches, activeMatch, matchStyle, activeMatchStyle]
  );

  // The highlights on the document's pages: an entry for each page with matches, and none left behind
  const shownPagesRef = useRef<readonly number[]>([]);
  const shownKey = JSON.stringify([matchStyle, activeMatchStyle]);
  useEffect(() => {
    if (!doc) return;
    const pages = pageMatches.map(({ page }) => page);
    for (const page of shownPagesRef.current) if (!pages.includes(page)) doc.ephemeral.clear(FIND_ACTOR, pdfPageId(page));
    for (const page of pages) {
      doc.ephemeral.set({ actorId: FIND_ACTOR, pageId: pdfPageId(page), kind: "custom", shapes: getShapesForPage(page) });
    }
    shownPagesRef.current = pages;
    // (styles that are written in the call are other objects with every render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, pageMatches, activeMatch, shownKey]);
  useEffect(() => () => doc?.ephemeral.clear(FIND_ACTOR), [doc]);

  // A flash on the match that was gone to. The document keeps it with its start time, so a page that a virtualized
  // viewer mounts only now joins it. (Once for each jump, not for a re-search that keeps the match.)
  const flashedRef = useRef(0);
  useEffect(() => {
    if (locateToken === flashedRef.current) return;
    flashedRef.current = locateToken;
    const bounds =
      activeMatch && pageMatches.find(({ page }) => page === activeMatch.page)?.matches[activeMatch.matchIndexOnPage]?.bounds[0];
    if (bounds) doc?.effects?.pingBounds(bounds, pdfPageId(activeMatch.page), { type: "locateFlash" });
  }, [doc, locateToken, activeMatch, pageMatches]);

  return {
    query,
    setQuery,
    caseSensitive,
    setCaseSensitive,
    wholeWord,
    setWholeWord,
    matches,
    activeIndex,
    activeMatch,
    locateToken,
    next,
    prev,
    clear,
    getShapesForPage,
    isSearching,
    truncated: truncatedPages.length > 0,
    truncatedPages,
    flush,
    refresh,
  };
}
