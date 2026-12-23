"use client";

import { useCallback, useSyncExternalStore } from "react";

/** The phone layout: tray at the bottom, drawer, floats fixed. One constant for the controller, the floats and the CSS (studio.css `max-width:640px`). */
export const PHONE_QUERY = "(max-width:640px)";
/**
 * A phone held sideways: a rail at each side and the document between them. Low and not wide, so a low desktop window
 * beyond it keeps the floating bars. studio.css uses the same words (sideways.test.ts compares them).
 */
export const SIDEWAYS_QUERY = "(min-width:641px) and (max-width:960px) and (max-height:500px)";
/** Both phone layouts: nothing floats, nothing is dragged. */
export const HANDHELD_QUERY = `${PHONE_QUERY},${SIDEWAYS_QUERY}`;
/** The sidebar is a drawer. */
export const NARROW_QUERY = `(max-width:900px),${SIDEWAYS_QUERY}`;

const onServer = () => false;

/**
 * Hydration-safe media query: `false` on the server and while hydrating, then the live match. A change is drawn in the
 * frame it comes in, together with the CSS that follows the same query.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", changed);
      return () => mq.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, onServer);
}
