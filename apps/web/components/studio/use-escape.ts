"use client";

/**
 * Escape, for what opens inside the studio: the text of a mark, the strips and popovers of the bars, Find. One press
 * closes one thing and does nothing else: the one with the focus in it, else the one opened last.
 */

import { useEffect, useRef } from "react";
import { ABOVE_STUDIO } from "./phone-view";

export interface EscapeOptions {
  /** Its element: with the focus in there it is its turn, whatever was opened after it. */
  place?: () => Element | null | undefined;
  /** It closes only with the focus in it (Find, which stays open beside the work in the document). */
  focusedOnly?: boolean;
}
interface Waiting extends EscapeOptions {
  close: () => void;
}

/** What is open now, in the order it was opened. */
const open: Waiting[] = [];

function next(focused: Element | null): Waiting | undefined {
  const lastFirst = [...open].reverse();
  const holding = focused && lastFirst.find(({ place }) => place?.()?.contains(focused));
  return holding || lastFirst.find((one) => !one.focusedOnly);
}

/** From now on Escape may be for this. Returns its end. */
export function waitForEscape(win: Window, close: () => void, options: EscapeOptions = {}): () => void {
  const own: Waiting = { ...options, close };
  open.push(own);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
    const { document } = win;
    if (next(document.activeElement) !== own) return;
    // something opened above takes Escape first, but for a field that has the focus; under the phone view these are out
    // of sight and take none
    if (document.querySelector(own.focusedOnly ? "#studio[data-pv]" : `#studio[data-pv], ${ABOVE_STUDIO}`)) return;
    e.preventDefault();
    e.stopPropagation();
    own.close();
  };
  win.addEventListener("keydown", onKey, true);
  return () => {
    open.splice(open.indexOf(own), 1);
    win.removeEventListener("keydown", onKey, true);
  };
}

/** The same while `active`. */
export function useEscape(active: boolean, close: () => void, { place, focusedOnly }: EscapeOptions = {}): void {
  const latest = useRef({ close, place });
  useEffect(() => {
    latest.current = { close, place };
  });
  useEffect(() => {
    if (!active) return;
    return waitForEscape(window, () => latest.current.close(), { place: () => latest.current.place?.(), focusedOnly });
  }, [active, focusedOnly]);
}
