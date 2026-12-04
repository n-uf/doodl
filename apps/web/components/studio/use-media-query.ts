"use client";

import { useEffect, useState } from "react";

/** The phone layout: tray at the bottom, drawer, floats fixed. One constant for the controller, the floats and the CSS (studio.css `max-width:640px`). */
export const PHONE_QUERY = "(max-width:640px)";

/** Hydration-safe media query: `false` on the server and on first render, then the live match. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return matches;
}
