"use client";

/**
 * usePdfFind - Reusable find-in-PDF state machine
 *
 * Wraps `findTextInTextLayerDetailed` (from `@n-uf/doodl`) with:
 * - debounced multi-page search across whatever text layers the consumer
 *   currently has rendered (single page, exploded/scroll, virtualized, …)
 * - a re-search when the page list changes or a page's text layer renders /
 *   re-renders (a MutationObserver per searched layer), keeping the active
 *   match by identity so a virtualised scroll does not jump back to match 1
 * - ephemeral highlight shapes per match (backdrop behavior: not
 *   persisted/selectable/tracked — safe to merge into a page's shape array
 *   without touching real annotations or undo history)
 * - next/prev navigation with wraparound
 * - a `locateToken` consumers can watch to scroll-into-view + `ping()` the
 *   active match, mirroring the existing locate pattern used for
 *   selection/keyboard navigation elsewhere in these apps
 *
 * This hook does NOT touch the DOM for scrolling and does NOT call
 * `PageAnnotationController.ping()` itself — different consumers have very
 * different scroll containers/strategies (single page vs. virtualized
 * scroll), so that stays the consumer's responsibility. Watch
 * `activeMatch` + `locateToken` in an effect to do so.
 */

import {
  findTextInTextLayerDetailed,
  type DrawShape,
  type RectShape,
  type ShapeStyle,
} from "@n-uf/doodl";
import { useCallback, useEffect, useRef, useState } from "react";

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
  /** Shape id of the match's primary (first-bound) highlight rect — ping target */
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
   * Max matches per page passed to `findTextInTextLayerDetailed`
   * (default: 50). Pages cut short are listed in `truncatedPages`.
   */
  maxMatchesPerPage?: number;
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
   * Watch this (plus `activeMatch`) to scroll-into-view + ping.
   */
  locateToken: number;
  /** Move to the next match (wraps around) */
  next: () => void;
  /** Move to the previous match (wraps around) */
  prev: () => void;
  /** Clear the query, matches, and highlights */
  clear: () => void;
  /** Ephemeral highlight shapes for a page — merge into that page's shapes prop */
  getShapesForPage: (page: number) => DrawShape[];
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
 * quieter than the current match. Avoid DEFAULT_SHAPE_STYLE blue so find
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

/** Ephemeral, non-interactive, not persisted/tracked — safe to merge into any shapes array. */
const FIND_SHAPE_BEHAVIOR = {
  persisted: false,
  selectable: false,
  editable: false,
  tracked: false,
  deletable: false,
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
    bounds: { x: number; y: number; width: number; height: number }[];
  }[];
}

/** Everything one search produced; replaced as a whole. */
interface FindState {
  pageMatches: PageMatches[];
  matches: FindMatchRef[];
  activeIndex: number;
  truncatedPages: number[];
}

const EMPTY_STATE: FindState = {
  pageMatches: [],
  matches: [],
  activeIndex: -1,
  truncatedPages: [],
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

/**
 * Pick the active match of a new result list: the previously active match when
 * it is still there (page + start index), else the nearest match after it
 * (the last one when none follows), else the first.
 */
function pickActiveIndex(
  matches: FindMatchRef[],
  previous: FindMatchRef | null
): number {
  if (matches.length === 0) return -1;
  if (previous === null) return 0;
  const exact = matches.findIndex(
    (m) => m.page === previous.page && m.startIndex === previous.startIndex
  );
  if (exact >= 0) return exact;
  const after = matches.findIndex(
    (m) =>
      m.page > previous.page ||
      (m.page === previous.page && m.startIndex > previous.startIndex)
  );
  return after >= 0 ? after : matches.length - 1;
}

// =============================================================================
// HOOK
// =============================================================================

export function usePdfFind(options: UsePdfFindOptions): UsePdfFindReturn {
  const {
    pages,
    getTextLayer,
    getScale,
    caseSensitive: caseSensitiveProp,
    wholeWord: wholeWordProp,
    debounceMs = DEFAULT_DEBOUNCE_MS,
    maxMatchesPerPage = DEFAULT_MAX_MATCHES_PER_PAGE,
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

  // Everything a (debounced / observer-driven) search reads lives in refs that
  // are written synchronously, so a search that fires later always sees the
  // current pages, query and options — never the ones captured when it was
  // scheduled.
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const getTextLayerRef = useRef(getTextLayer);
  getTextLayerRef.current = getTextLayer;
  const getScaleRef = useRef(getScale);
  getScaleRef.current = getScale;
  const maxMatchesRef = useRef(maxMatchesPerPage);
  maxMatchesRef.current = maxMatchesPerPage;
  const debounceMsRef = useRef(debounceMs);
  debounceMsRef.current = debounceMs;
  const queryRef = useRef("");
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
    if (layerTimerRef.current !== null) {
      clearTimeout(layerTimerRef.current);
      layerTimerRef.current = null;
    }
  }, []);

  /**
   * Search every page in the current list, synchronously.
   *
   * `fresh` (the query changed) lands on the first match and bumps the locate
   * token. Otherwise the active match is kept by identity (page + start index),
   * or moves to the nearest match after it, and the token is bumped only when
   * the active match actually changed.
   */
  const runSearch = useCallback(
    (fresh: boolean) => {
      const searchQuery = queryRef.current;
      if (searchQuery.trim().length === 0) {
        commitState(EMPTY_STATE);
        setIsSearching(false);
        disconnectObservers();
        return;
      }

      const results: PageMatches[] = [];
      const truncatedPages: number[] = [];
      for (const page of pagesRef.current) {
        const layer = getTextLayerRef.current(page);
        if (!layer) continue;
        const scale = getScaleRef.current(page);
        const found = findTextInTextLayerDetailed(searchQuery, layer, {
          scale,
          ignoreCase: !caseSensitiveRef.current,
          maxMatches: maxMatchesRef.current,
          matchMode: wholeWordRef.current ? "word" : "substring",
        });
        if (found.truncated) truncatedPages.push(page);
        if (found.matches.length > 0) {
          results.push({
            page,
            matches: found.matches.map((m) => ({
              text: m.text,
              startIndex: m.startIndex,
              bounds: m.bounds,
            })),
          });
        }
      }

      const previous = stateRef.current;
      const previousActive =
        fresh || previous.activeIndex < 0
          ? null
          : (previous.matches[previous.activeIndex] ?? null);
      const flat = flattenMatches(results);
      const activeIndex = pickActiveIndex(flat, previousActive);
      const nextActive = activeIndex >= 0 ? flat[activeIndex]! : null;
      const activeChanged =
        nextActive !== null &&
        (previousActive === null ||
          nextActive.page !== previousActive.page ||
          nextActive.startIndex !== previousActive.startIndex);

      commitState({
        pageMatches: results,
        matches: flat,
        activeIndex,
        truncatedPages,
      });
      if (activeChanged) setLocateToken((t) => t + 1);
      setIsSearching(false);
    },
    [commitState, disconnectObservers]
  );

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
    (fresh: boolean) => {
      pendingFreshRef.current = pendingFreshRef.current || fresh;
      if (debounceHandleRef.current !== null) {
        clearTimeout(debounceHandleRef.current);
      }
      if (queryRef.current.trim().length > 0) setIsSearching(true);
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
   * Watch the text layer of every searched page: when its spans are added or
   * replaced (first render, zoom, re-render) search again, keeping the active
   * match. A layer that exists but is still empty is retried this way too.
   */
  const syncObservers = useCallback(() => {
    if (typeof MutationObserver === "undefined") return;
    const observers = observersRef.current;
    const wanted = new Set(pagesRef.current);
    for (const [page, entry] of observers) {
      if (!wanted.has(page)) {
        entry.observer.disconnect();
        observers.delete(page);
      }
    }
    for (const page of wanted) {
      const layer = getTextLayerRef.current(page);
      const existing = observers.get(page);
      if (existing !== undefined && existing.layer === layer) continue;
      existing?.observer.disconnect();
      observers.delete(page);
      if (!layer) continue;
      const observer = new MutationObserver(() => {
        if (layerTimerRef.current !== null) clearTimeout(layerTimerRef.current);
        layerTimerRef.current = setTimeout(() => {
          layerTimerRef.current = null;
          if (queryRef.current.trim().length === 0) return;
          // A pending query search will read the new layer itself.
          if (debounceHandleRef.current !== null) return;
          runSearch(false);
        }, LAYER_SETTLE_MS);
      });
      observer.observe(layer, { childList: true });
      observers.set(page, { layer, observer });
    }
  }, [runSearch]);

  const refresh = useCallback(() => {
    if (queryRef.current.trim().length === 0) return;
    syncObservers();
    scheduleSearch(false);
  }, [scheduleSearch, syncObservers]);

  // Re-search (immediately, no debounce) when the set of searchable pages
  // changes and a query is active — e.g. more pages mount during scroll. The
  // active match is kept, so a virtualised scroll does not jump back to 1.
  const pagesKey = pages.join(",");
  useEffect(() => {
    if (queryRef.current.trim().length === 0) return;
    runSearch(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run keyed on pagesKey, not the pages array identity
  }, [pagesKey]);

  // After every result, watch the layers of the searched pages (including
  // ones that mounted since the previous search).
  useEffect(() => {
    if (queryRef.current.trim().length > 0) syncObservers();
  }, [state, pagesKey, syncObservers]);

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
      const index =
        direction === 1
          ? current.activeIndex < 0
            ? 0
            : (current.activeIndex + 1) % count
          : current.activeIndex <= 0
            ? count - 1
            : current.activeIndex - 1;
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
    setQueryState("");
    commitState(EMPTY_STATE);
    setIsSearching(false);
    disconnectObservers();
  }, [commitState, disconnectObservers]);

  const getShapesForPage = useCallback(
    (page: number): DrawShape[] => {
      const pageEntry = pageMatches.find((p) => p.page === page);
      if (!pageEntry) return [];

      const shapes: DrawShape[] = [];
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
