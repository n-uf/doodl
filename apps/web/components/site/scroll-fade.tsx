"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * Marks a box that scrolls sideways with `data-more-start` / `data-more-end` while there is more on that side; the
 * `ds-fade` class (site.css) turns the marks into a soft edge. A child with `data-pinned` (a column that stays in view)
 * moves the start edge to its inner side. Without JavaScript the box simply scrolls.
 * Returns whether the box is to be a keyboard stop: while there is anything to scroll, and until it loses the focus. True
 * until it is measured, so the server's HTML has the stop.
 * The notes site has the same logic as a plain script (apps/notes-site/src/scripts/scroll-fade.ts): keep the two alike.
 */
export function useScrollFade(ref: RefObject<HTMLElement | null>): boolean {
  const [scrolls, setScrolls] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const pinned = el.querySelector<HTMLElement>("[data-pinned]");
    const update = (): void => {
      // distances from the start: scrollLeft runs below zero in a right-to-left box
      const before = Math.abs(el.scrollLeft);
      const room = el.scrollWidth - el.clientWidth;
      el.style.setProperty("--fade-from", `${pinned?.offsetWidth ?? 0}px`);
      // a pixel of play: scrollLeft is fractional on zoomed pages, the widths are not
      el.toggleAttribute("data-more-start", before > 1);
      el.toggleAttribute("data-more-end", room - before > 1);
      // a box that has the focus stays a stop, or the focus would fall back to the page; it is looked at again on blur
      setScrolls(room > 1 || document.activeElement === el);
    };
    const ro = new ResizeObserver(update); // calls back once on observe, so this is the first update too
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    el.addEventListener("scroll", update, { passive: true });
    el.addEventListener("blur", update);
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", update);
      el.removeEventListener("blur", update);
    };
  }, [ref]);
  return scrolls;
}

/**
 * A sideways scroller with soft edges. While it has something to scroll it is a keyboard stop and a region named
 * `label`; when everything fits it is neither.
 */
export function ScrollFade({ className, label, children }: { className: string; label: string; children: ReactNode }): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const scrolls = useScrollFade(ref);
  return (
    <div ref={ref} className={`ds-fade ${className}`} {...(scrolls ? { role: "region", "aria-label": label, tabIndex: 0 } : null)}>
      {children}
    </div>
  );
}
