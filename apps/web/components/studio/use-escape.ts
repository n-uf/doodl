"use client";

/**
 * Escape, for what opens inside the studio: the text of a mark, the strips and popovers of the bars, Find. One press
 * closes one thing and does nothing else: the one with the focus in it, else the one opened last. What the visitor has in
 * hand keeps the key: a text being written elsewhere, a half-drawn polygon, and before all else a finger that is down in
 * the phone.
 */

import { isEditableKeyboardTarget } from "@n-uf/doodl/keyboard";
import { fingerPressed } from "phone-pocket";
import { useEffect, useRef } from "react";
import { canvasGesture } from "./canvas-gesture";
import { ABOVE_STUDIO } from "./phone-view";

export interface EscapeOptions {
  /** Its elements: with the focus in one of them it is its turn, whatever was opened after it. */
  places?: () => readonly (Element | null | undefined)[];
  /** It closes only with the focus in it (Find, which stays open beside the work in the document). */
  focusedOnly?: boolean;
  /** It stays in sight beside the phone view (the sidebar's list), which has the others under it. */
  besidePhone?: boolean;
}
interface Waiting extends EscapeOptions {
  close: () => void;
}

/** What is open now, in the order it was opened. */
const open: Waiting[] = [];

/** A field one writes in. (A slider or a checkbox has no use for Escape.) */
export const isWriting = (el: Element | null): boolean =>
  isEditableKeyboardTarget(el) && !/^(range|checkbox|radio|button|submit|reset|color|file)$/.test((el as HTMLInputElement).type ?? "");

/** Whose this press is; none: it stays with what the visitor has in hand. */
function next(win: Window, e: Event): Waiting | undefined {
  if (fingerPressed(win)) return undefined;
  const focused = win.document.activeElement;
  const writing = isWriting(focused);
  if (!writing && canvasGesture(win).under(e)) return undefined;
  const lastFirst = [...open].reverse();
  const holding = focused && lastFirst.find(({ places }) => places?.().some((place) => place?.contains(focused)));
  return holding || (writing ? undefined : lastFirst.find((one) => !one.focusedOnly));
}

/** From now on Escape may be for this. Returns its end. */
export function waitForEscape(win: Window, close: () => void, options: EscapeOptions = {}): () => void {
  const own: Waiting = { ...options, close };
  open.push(own);
  canvasGesture(win); // hears of each press before any that waits
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
    if (next(win, e) !== own) return;
    // something opened above takes Escape first, but for a field that has the focus; under the phone view these are out
    // of sight and take none
    const above = [...(own.besidePhone ? [] : ["#studio[data-pv]"]), ...(own.focusedOnly ? [] : [ABOVE_STUDIO])].join(", ");
    if (above && win.document.querySelector(above)) return;
    canvasGesture(win).goesOn(e);
    e.preventDefault();
    e.stopPropagation();
    own.close();
  };
  win.addEventListener("keydown", onKey, true);
  return () => {
    const at = open.indexOf(own);
    if (at !== -1) open.splice(at, 1);
    win.removeEventListener("keydown", onKey, true);
  };
}

/** The same while `active`. */
export function useEscape(active: boolean, close: () => void, { places, focusedOnly, besidePhone }: EscapeOptions = {}): void {
  const latest = useRef({ close, places });
  useEffect(() => {
    latest.current = { close, places };
  });
  // from the start: a gesture may begin before anything is open
  useEffect(() => void canvasGesture(window), []);
  useEffect(() => {
    if (!active) return;
    return waitForEscape(window, () => latest.current.close(), { places: () => latest.current.places?.() ?? [], focusedOnly, besidePhone });
  }, [active, focusedOnly, besidePhone]);
}
