"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const KEY = "doodl-docs-scroll:";
const DESKTOP = "(min-width: 901px)";

/**
 * On desktop the reading panel (`#ds-body`) is the scroller, not the window, and the browser only treats the window
 * as one: this makes up for that. (1) Space, PageUp/PageDown, Home/End and the arrows scroll the panel when nothing
 * is focused, and a link clicked in the navigation lets go of the focus so they keep working after it. (2) Back and
 * Forward, and a reload, put the panel back where the page was left (the browser restores only the window).
 * Renders nothing.
 */
export function PanelScroll(): null {
  const path = usePathname();
  const popped = useRef<string | null>(null); // the path a Back/Forward arrived at
  const first = useRef(true);

  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const body = (): HTMLElement | null => document.getElementById("ds-body");
    const onKey = (e: KeyboardEvent): void => {
      const el = body();
      if (!el || !mq.matches || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target !== document.body && e.target !== document.documentElement) return;
      const page = el.clientHeight * 0.9;
      const dy =
        e.key === "PageDown" ? page
        : e.key === "PageUp" ? -page
        : e.key === " " ? (e.shiftKey ? -page : page)
        : e.key === "ArrowDown" ? 48
        : e.key === "ArrowUp" ? -48
        : 0;
      if (e.key === "Home") el.scrollTo({ top: 0 });
      else if (e.key === "End") el.scrollTo({ top: el.scrollHeight });
      else if (dy) el.scrollBy({ top: dy });
      else return;
      e.preventDefault();
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const el = body();
        if (!el || !mq.matches) return;
        try {
          sessionStorage.setItem(KEY + location.pathname, String(el.scrollTop));
        } catch {
          /* storage blocked: the position is simply not remembered */
        }
      }, 150);
    };
    const onPop = (): void => {
      popped.current = location.pathname;
    };
    const el = body();
    window.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onPop);
    el?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onPop);
      el?.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    const el = document.getElementById("ds-body");
    if (!el || !window.matchMedia(DESKTOP).matches) return;
    // a link in the navigation keeps the focus; hand it to the page's content so the keys scroll the panel
    const a = document.activeElement;
    if (a instanceof HTMLElement && a.closest(".ds-nav")) document.getElementById("main")?.focus({ preventScroll: true });
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const restore = popped.current === location.pathname || (first.current && (nav?.type === "reload" || nav?.type === "back_forward"));
    popped.current = null;
    first.current = false;
    if (!restore || location.hash) return;
    let saved = 0;
    try {
      saved = Number(sessionStorage.getItem(KEY + location.pathname));
    } catch {
      return;
    }
    if (saved > 0) requestAnimationFrame(() => el.scrollTo({ top: saved }));
  }, [path]);

  return null;
}
