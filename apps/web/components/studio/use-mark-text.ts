"use client";

/**
 * The text under the mark, for every place that shows it (the sidebar, the floating line, the phone panel). The same
 * extraction as the sidebar's Shapes list. `useMarkText` is called once, by the studio, and its result handed down, so
 * all places agree on the mark, the text and the copy state.
 */

import { extractShapeText, getShapeBounds } from "@n-uf/doodl";
import { getAnnotationTextLayer, getAnnotationTextLayersByPage } from "@n-uf/doodl-react-pdf";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { afterDelete, readingOrder } from "./mark-nav";
import { cleanText, countWords, keepOpen, nextRecent, shownMark } from "./mark-text";
import { ABOVE_STUDIO } from "./phone-view";
import { useMediaQuery } from "./use-media-query";
import type { ShapeEntry, StudioApi } from "./types";

/** Half of the crossfade from one text to another (the old one leaves, then the new one comes). */
const SWAP_MS = 140;
/** How long the Copy button says "Copied". */
const COPIED_MS = 1400;
/** The opening and closing of the text; studio.css uses the same length. */
const OPEN_MS = 340;
/** How long a mark asked for is shown before it has been selected (its PDF page may still be drawing). */
const GOING_MS = 2500;

export interface MarkText {
  /** The mark shown: the selected one, else the one just drawn, else none. */
  id: string | null;
  hasMark: boolean;
  /** There is text to show now. */
  hasText: boolean;
  /** Every mark of the document, in reading order. */
  order: string[];
  /** The text to draw: it trails a change by the crossfade, and stays while its box leaves. */
  text: string;
  /** The page of that text (PDF only). */
  page: number | undefined;
  words: number;
  /** The old text is fading out before the new one. */
  swapping: boolean;
  copied: boolean;
  canCopy: boolean;
  copy: () => void;
  /** A mark asked for by `go` and not selected yet: whoever asked selects it. */
  going: string | null;
  go: (id: string) => void;
  /** While true, the text stays on the marks: an empty one is shown as such, and a deleted one gives way to the next. */
  setFollow: (v: boolean) => void;
  /** The texts read so far, by mark id (a PDF page that is not drawn has none to read). */
  known: Map<string, string>;
}

/** Reads the text of marks from the text layers on screen now. `loaded` is false for a PDF page that is not drawn. */
export function markReader({ doc, textLayerSelector, textScale }: Pick<StudioApi, "doc" | "textLayerSelector" | "textScale">) {
  const pages = doc === "pdf" ? getAnnotationTextLayersByPage(textLayerSelector) : null;
  const memo = pages ? null : getAnnotationTextLayer(textLayerSelector);
  return ({ shape, page }: ShapeEntry): { content: string; loaded: boolean } => {
    const textLayer = pages ? (page !== undefined ? (pages.get(page) ?? null) : null) : memo;
    let content = "";
    try {
      content = cleanText(extractShapeText(shape, { textLayer, scale: textScale })?.content);
    } catch {
      /* a shape the extractor cannot read has no text */
    }
    return { content, loaded: !pages || textLayer !== null || content !== "" };
  };
}

export function useMarkText(api: StudioApi): MarkText {
  const { selected, entries, doc, textVersion, textScale, textLayerSelector, toast } = api;

  const [recent, setRecent] = useState<ShapeEntry | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const toolRef = useRef(api.tool);
  useEffect(() => {
    toolRef.current = api.tool;
  }, [api.tool]);
  // the document on screen: switching to another (its marks were not just drawn) starts the count again
  const docKey = `${doc}:${api.activePdfId}`;
  const lastKey = useRef(docKey);
  useEffect(() => {
    const ids = new Set(entries.map((e) => e.shape.id));
    if (lastKey.current !== docKey) {
      lastKey.current = docKey;
      seen.current = ids;
      setRecent(null);
      return;
    }
    const before = seen.current;
    seen.current = ids;
    const drawing = toolRef.current !== "select" && toolRef.current !== "text-unhighlight";
    setRecent((r) => nextRecent(r, before, entries, drawing));
  }, [entries, docKey]);
  const selectedId = selected?.shape.id ?? null;
  useEffect(() => {
    if (selectedId !== null) setRecent(null); // eslint-disable-line react-hooks/set-state-in-effect
  }, [selectedId]);

  const order = useMemo(
    () =>
      readingOrder(
        entries.map(({ shape, page }) => {
          const { x, y, height } = getShapeBounds(shape);
          return { id: shape.id, page, x, y, height };
        }),
      ),
    [entries],
  );

  const [going, setGoing] = useState<string | null>(null);
  const target = (going !== null ? entries.find((e) => e.shape.id === going) : undefined) ?? shownMark(selected, recent);
  const id = target?.shape.id ?? null;
  useEffect(() => {
    if (going === null) return;
    const t = setTimeout(() => setGoing(null), going === selectedId ? 0 : GOING_MS);
    return () => clearTimeout(t);
  }, [going, selectedId]);

  // the mark shown last, and the order it stood in: what follows it if it goes away (decided while rendering, so that
  // there is no frame without a mark)
  const [follow, setFollow] = useState(false);
  const [last, setLast] = useState<{ id: string | null; order: string[] }>({ id: null, order });
  if (follow && last.id !== null && !order.includes(last.id)) {
    const next = afterDelete(last.order, last.id, (other) => order.includes(other));
    setLast({ id: next, order });
    if (next !== null) setGoing(next);
  } else if (last.id !== id || last.order !== order) setLast({ id, order });

  const [known] = useState(() => new Map<string, string>());
  const read = useMemo(() => {
    void textVersion;
    if (!target || typeof document === "undefined") return { content: "", loaded: true };
    const now = markReader({ doc, textLayerSelector, textScale })(target);
    if (now.loaded) {
      known.set(target.shape.id, now.content);
      return now;
    }
    return { content: known.get(target.shape.id) ?? "", loaded: known.has(target.shape.id) };
  }, [target, doc, textVersion, textScale, textLayerSelector, known]);
  const content = read.content;
  const pending = !read.loaded; // its page is being drawn: what is on screen stays until it can be read
  const held = follow && target !== null;
  const page = content || held ? target?.page : undefined;

  // what is drawn: a new text crossfades from the one on screen, the first one is there at once
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [drawn, setDrawn] = useState<{ text: string; page: number | undefined }>({ text: "", page: undefined });
  const [swapping, setSwapping] = useState(false);
  const drawnRef = useRef(drawn);
  const latest = useRef(drawn);
  const present = useRef(false);
  const swapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopSwap = useCallback(() => {
    if (swapTimer.current) clearTimeout(swapTimer.current);
    swapTimer.current = null;
    setSwapping(false);
  }, []);
  const draw = useCallback((next: { text: string; page: number | undefined }) => {
    drawnRef.current = next;
    setDrawn(next);
  }, []);
  useLayoutEffect(() => {
    if (pending) return;
    latest.current = { text: content, page };
    if (!content && !held) {
      present.current = false;
      stopSwap(); // eslint-disable-line react-hooks/set-state-in-effect -- the old text stays in its box while that leaves
      return;
    }
    if (!present.current || reduced) {
      present.current = true;
      stopSwap();
      draw(latest.current);
      return;
    }
    if (swapTimer.current) return; // a swap under way takes the latest text
    if (drawnRef.current.text === content && drawnRef.current.page === page) return;
    setSwapping(true);
    swapTimer.current = setTimeout(() => {
      swapTimer.current = null;
      draw(latest.current);
      setSwapping(false);
    }, SWAP_MS);
  }, [content, page, held, pending, reduced, stopSwap, draw]);
  useEffect(() => stopSwap, [stopSwap]);

  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setCopied(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, [content]);
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );
  const copy = () => {
    const done = () => {
      toast("Copied the selected text");
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), COPIED_MS);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(content).then(done, () => toast("Could not copy"));
    else toast("Could not copy");
  };

  return {
    id,
    hasMark: target !== null,
    hasText: pending ? drawn.text !== "" : content !== "",
    order,
    text: drawn.text,
    page: drawn.page,
    words: countWords(drawn.text),
    swapping,
    copied,
    canCopy: content !== "",
    copy,
    going,
    go: setGoing,
    setFollow,
    known,
  };
}

/**
 * The open / closed state of a one-line text that opens to the whole of it. It closes when its place goes away
 * (`active` false) and on Escape, which then does nothing else.
 */
export function useExpand(
  active: boolean,
  button: RefObject<HTMLButtonElement | null>,
  /** `first` takes an Escape for something inside the opened part; `inside` is where focus counts as in it. */
  { first, inside }: { first?: () => boolean; inside?: RefObject<HTMLElement | null> } = {},
): { up: boolean; moving: boolean; toggle: () => void; open: () => void } {
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const up = keepOpen(open, active);

  useEffect(() => {
    if (!active) setOpen(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, [active]);

  // true while the box grows or shrinks: the line is cut to one line, and scrolls, only once it has settled
  const was = useRef(up);
  useLayoutEffect(() => {
    if (was.current === up) return;
    was.current = up;
    // with reduced motion the box has its new height at once (studio.css), so the text scrolls at once
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setMoving(false);
    setMoving(true);
    const t = setTimeout(() => setMoving(false), OPEN_MS);
    return () => clearTimeout(t);
  }, [up]);

  useEscape(up, () => {
    if (first?.()) return;
    // focus in the text that is about to close goes to the button that opened it
    const controlled = button.current?.getAttribute("aria-controls");
    const focused = document.activeElement;
    if ((controlled && document.getElementById(controlled)?.contains(focused)) || inside?.current?.contains(focused))
      button.current?.focus({ preventScroll: true });
    setOpen(false);
  });

  return { up, moving, toggle: () => setOpen((o) => !o), open: () => setOpen(true) };
}

/** What is open now and waits for Escape, in the order it was opened. */
const waiting: object[] = [];

/** While `active`, Escape runs `close` and nothing else (the mark stays selected). What was opened last closes first. */
export function useEscape(active: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!active) return;
    const own = {};
    waiting.push(own);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || waiting.at(-1) !== own) return;
      // something opened above the text takes Escape first; under the phone view the text is out of sight and takes none
      if (document.querySelector(`#studio[data-pv], ${ABOVE_STUDIO}`)) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      waiting.splice(waiting.indexOf(own), 1);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [active]);
}

/** The height of an element, kept up to date. Set the returned ref on it. */
export function useHeight(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => setHeight(el.offsetHeight);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, height];
}
