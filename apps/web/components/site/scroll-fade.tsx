"use client";

import { useEffect, useRef, type HTMLAttributes, type ReactNode, type RefObject } from "react";

/**
 * Marks a box that scrolls sideways with `data-more-start` / `data-more-end` while there is more on that side; the
 * `ds-fade` class (site.css) turns the marks into a soft edge. A child with `data-pinned` (a column that stays in view)
 * moves the start edge to its right side. Without JavaScript the box simply scrolls.
 */
export function useScrollFade(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const pinned = el.querySelector<HTMLElement>("[data-pinned]");
    const update = (): void => {
      const left = el.scrollLeft;
      const more = el.scrollWidth - el.clientWidth - left;
      const from = pinned?.offsetWidth ?? 0;
      el.style.setProperty("--fade-from", `${from}px`);
      // a pixel of play: scrollLeft is fractional on zoomed pages, the widths are not
      el.toggleAttribute("data-more-start", left > 1);
      el.toggleAttribute("data-more-end", more > 1);
    };
    const ro = new ResizeObserver(update); // calls back once on observe, so this is the first update too
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [ref]);
}

/** A sideways scroller with soft edges; every prop goes to the scrolling element itself. */
export function ScrollFade({ className = "", children, ...rest }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useScrollFade(ref);
  return (
    <div {...rest} ref={ref} className={`ds-fade ${className}`.trim()}>
      {children}
    </div>
  );
}
