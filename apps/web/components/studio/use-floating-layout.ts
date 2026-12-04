"use client";

/**
 * Every floating element of the card (header pill, action pill, PDF bar, find bar, status chip, tools panel and the
 * Data / Marker FX / Shortcuts panel) can be dragged by its own background. It stays inside the card; a double click
 * on the background puts it back; positions are remembered in localStorage. Off at 640 px and below, where the layout
 * is fixed. One delegated listener serves all of them: the elements are found by id (see studio.css, which turns
 * `--dx`/`--dy` into a CSS `translate`).
 */

import { useEffect, type RefObject } from "react";

const KEY = "doodl-studio-layout";
const MARGIN = 8;
/** id of the element, key it is stored under, and the part that grabs it (default: the whole element) */
const TARGETS: Record<string, { key: string; handle?: string }> = {
  addrD: { key: "addr" },
  dact: { key: "actions" },
  pdfbar: { key: "pdfbar" },
  findhost: { key: "find" },
  chip: { key: "status" },
  bar: { key: "tools" },
  panel: { key: "panel", handle: ".ptabs" },
};
const SELECTOR = Object.keys(TARGETS)
  .map((id) => `#${id}`)
  .join(",");
const SKIP = "button,input,textarea,a,label,select,output,[role=slider],.xr,.pgc,.json,.drow";

type Pos = [number, number];

function readStore(): Record<string, Pos> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out: Record<string, Pos> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "number") out[k] = [v[0], v[1]];
    }
    return out;
  } catch {
    return {};
  }
}

export function useFloatingLayout(rootRef: RefObject<HTMLElement | null>, cardRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const store = readStore();
    const live: Record<string, Pos> = { ...store };
    const persist = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(store));
      } catch {
        /* private mode: positions simply do not stick */
      }
    };
    const el = (id: string) => root.querySelector<HTMLElement>(`#${id}`);
    const paint = (id: string) => {
      const e = el(id);
      const p = live[TARGETS[id]!.key] ?? [0, 0];
      if (e) {
        e.style.setProperty("--dx", `${p[0]}px`);
        e.style.setProperty("--dy", `${p[1]}px`);
      }
    };
    /** Keep an element inside the card: the extra shift (dx, dy) it needs, given where it is drawn now. */
    const fit = (e: HTMLElement, dx: number, dy: number): Pos => {
      const card = cardRef.current;
      if (!card) return [dx, dy];
      const r = e.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      const clamp = (d: number, lo: number, hi: number) => Math.max(Math.min(lo, 0), Math.min(d, Math.max(hi, lo)));
      return [
        clamp(dx, c.left + MARGIN - r.left, c.right - MARGIN - r.right),
        clamp(dy, c.top + MARGIN - r.top, c.bottom - MARGIN - r.bottom),
      ];
    };
    const wide = () => window.innerWidth > 640;

    // Elements mount and unmount (the tools panel moves into the phone tray), so positions are painted after every
    // DOM change that matters, and kept inside the card on resize.
    const paintAll = () => {
      if (!wide()) return;
      for (const id of Object.keys(TARGETS)) {
        paint(id);
        const e = el(id);
        const k = TARGETS[id]!.key;
        if (e && e.offsetWidth > 0 && live[k]) {
          const [sx, sy] = fit(e, 0, 0);
          if (sx || sy) {
            live[k] = [live[k]![0] + sx, live[k]![1] + sy];
            paint(id);
          }
        }
      }
    };
    let raf = 0;
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(() => ((raf = 0), paintAll()));
    };
    schedule();
    const mo = new MutationObserver(schedule);
    mo.observe(root, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);

    let justDragged = false;
    const down = (ev: PointerEvent) => {
      if (ev.button !== 0 || !wide()) return;
      const t = ev.target as Element | null;
      const e = t?.closest?.<HTMLElement>(SELECTOR);
      if (!e || !root.contains(e)) return;
      const cfg = TARGETS[e.id];
      if (!cfg || (cfg.handle && !t!.closest(cfg.handle)) || t!.closest(SKIP)) return;
      const sx = ev.clientX;
      const sy = ev.clientY;
      const o: Pos = live[cfg.key] ?? [0, 0];
      let moved = false;
      const move = (m: PointerEvent) => {
        const dx = m.clientX - sx;
        const dy = m.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        if (!moved) {
          moved = true;
          e.setAttribute("data-dragging", "");
        }
        // measure from where it sits at the start of this drag, so the clamp is on the card, not on the last move
        e.style.setProperty("--dx", `${o[0]}px`);
        e.style.setProperty("--dy", `${o[1]}px`);
        const [fx, fy] = fit(e, dx, dy);
        live[cfg.key] = [o[0] + fx, o[1] + fy];
        paint(e.id);
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        e.removeAttribute("data-dragging");
        if (moved) {
          store[cfg.key] = live[cfg.key]!;
          persist();
          justDragged = true;
          setTimeout(() => (justDragged = false), 0);
        }
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    };
    const dbl = (ev: MouseEvent) => {
      if (!wide()) return;
      const t = ev.target as Element | null;
      const e = t?.closest?.<HTMLElement>(SELECTOR);
      const cfg = e ? TARGETS[e.id] : undefined;
      if (!e || !cfg || (cfg.handle && !t!.closest(cfg.handle)) || t!.closest(SKIP)) return;
      delete live[cfg.key];
      delete store[cfg.key];
      persist();
      paint(e.id);
    };
    // a drag that ends on a pill that is also a button (the header pill opens the drawer) must not click it
    const click = (ev: MouseEvent) => {
      if (justDragged) {
        ev.stopPropagation();
        ev.preventDefault();
      }
    };
    root.addEventListener("pointerdown", down);
    root.addEventListener("dblclick", dbl);
    root.addEventListener("click", click, true);
    return () => {
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("resize", schedule);
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("dblclick", dbl);
      root.removeEventListener("click", click, true);
    };
  }, [rootRef, cardRef]);
}
