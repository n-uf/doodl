"use client";

/**
 * The text under the mark, for every place that shows it (the sidebar, the floating line, the phone panel). The same
 * extraction as the sidebar's Shapes list. `useMarkText` is called once, by the studio, and its result handed down, so
 * all places agree on the mark, the text and the copy state.
 */

import { extractShapeText } from "@n-uf/doodl";
import { getAnnotationTextLayer, getAnnotationTextLayersByPage } from "@n-uf/doodl-react-pdf";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cleanText, countWords, keepOpen, nextRecent, shownMark } from "./mark-text";
import { useMediaQuery } from "./use-media-query";
import type { ShapeEntry, StudioApi } from "./types";

/** Half of the crossfade from one text to another (the old one leaves, then the new one comes). */
const SWAP_MS = 140;
/** How long the Copy button says "Copied". */
const COPIED_MS = 1400;
/** The opening and closing of the text; studio.css uses the same length. */
const OPEN_MS = 340;

export interface MarkText {
  /** There is text to show now. */
  hasText: boolean;
  /** The text to draw: it trails a change by the crossfade, and stays while its box leaves. */
  text: string;
  /** The page of that text (PDF only). */
  page: number | undefined;
  words: number;
  /** The old text is fading out before the new one. */
  swapping: boolean;
  copied: boolean;
  copy: () => void;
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

  const target = shownMark(selected, recent);

  const content = useMemo(() => {
    void textVersion;
    if (!target || typeof document === "undefined") return "";
    const textLayer =
      doc === "pdf"
        ? target.page !== undefined
          ? (getAnnotationTextLayersByPage(textLayerSelector).get(target.page) ?? null)
          : null
        : getAnnotationTextLayer(textLayerSelector);
    try {
      return cleanText(extractShapeText(target.shape, { textLayer, scale: textScale })?.content);
    } catch {
      return "";
    }
  }, [target, doc, textVersion, textScale, textLayerSelector]);
  const page = content ? target?.page : undefined;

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
    latest.current = { text: content, page };
    if (!content) {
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
  }, [content, page, reduced, stopSwap, draw]);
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

  return { hasText: content !== "", text: drawn.text, page: drawn.page, words: countWords(drawn.text), swapping, copied, copy };
}

/**
 * The open / closed state of a one-line text that opens to the whole of it. It closes when its place goes away
 * (`active` false) and on Escape, which then does nothing else.
 */
export function useExpand(
  active: boolean,
  button: RefObject<HTMLButtonElement | null>,
): { up: boolean; moving: boolean; toggle: () => void } {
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
    setMoving(true);
    const t = setTimeout(() => setMoving(false), OPEN_MS);
    return () => clearTimeout(t);
  }, [up]);

  useEscape(up, () => {
    // focus in the text that is about to close goes to the button that opened it
    const controlled = button.current?.getAttribute("aria-controls");
    if (controlled && document.getElementById(controlled)?.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
    setOpen(false);
  });

  return { up, moving, toggle: () => setOpen((o) => !o) };
}

/** While `active`, Escape runs `close` and nothing else (the mark stays selected). */
export function useEscape(active: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // something opened above the text takes Escape first
      if (document.querySelector("#pal, #studio.dr, #studio .panel.on, #studio .modalw:not([hidden])")) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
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
