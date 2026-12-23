"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { studioStorage } from "@/lib/preview-frame";

const PREFS_KEY = "doodl-studio-prefs";
const MIN = 220;
const MAX = 480;
const DEFAULT = 288;

const clamp = (w: number) => Math.round(Math.max(MIN, Math.min(MAX, w)));

/** Saves the width next to the other studio preferences (the inline script in studio.tsx applies it before the first paint). */
function save(width: number | null): void {
  try {
    const storage = studioStorage();
    const cur = JSON.parse(storage.getItem(PREFS_KEY) ?? "{}") as Record<string, unknown>;
    if (width === null) delete cur.sbw;
    else cur.sbw = width;
    storage.setItem(PREFS_KEY, JSON.stringify(cur));
  } catch {
    /* private mode: the width simply does not stick */
  }
}

/**
 * The sidebar's right edge as a drag handle (a window separator): drag to resize, arrow keys nudge (Shift for more),
 * Home / End jump to the limits, double click or Enter puts it back to the default width. The width is the CSS variable
 * `--sbw` on the studio root; the grid column follows it. Only on a wide screen (CSS hides the handle elsewhere).
 */
export function SidebarGrip(): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT);

  const root = useCallback(() => ref.current?.closest<HTMLElement>("#studio") ?? null, []);
  const apply = useCallback(
    (w: number | null) => {
      const r = root();
      if (!r) return;
      if (w === null) r.style.removeProperty("--sbw");
      else r.style.setProperty("--sbw", `${w}px`);
      setWidth(w ?? DEFAULT);
    },
    [root],
  );

  // the saved width (the inline script in studio.tsx has already applied it to the first paint)
  useEffect(() => {
    try {
      const p = JSON.parse(studioStorage().getItem(PREFS_KEY) ?? "{}") as { sbw?: unknown };
      if (typeof p.sbw === "number") apply(clamp(p.sbw)); // eslint-disable-line react-hooks/set-state-in-effect
    } catch {
      /* ignore */
    }
  }, [apply]);

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const r = root();
    if (!r) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    r.setAttribute("data-resizing", ""); // no grid transition while dragging (studio.css)
    const left = r.getBoundingClientRect().left;
    let last = width;
    const move = (m: globalThis.PointerEvent) => {
      last = clamp(m.clientX - left);
      apply(last);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      r.removeAttribute("data-resizing");
      save(last === DEFAULT ? null : last);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const set = (w: number | null) => {
    apply(w === null ? null : clamp(w));
    save(w === null ? null : clamp(w));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === "ArrowLeft") set(width - step);
    else if (e.key === "ArrowRight") set(width + step);
    else if (e.key === "Home") set(MIN);
    else if (e.key === "End") set(MAX);
    else if (e.key === "Enter") set(null);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={ref}
      className="sbgrip"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize the sidebar (double click: default width)"
      onPointerDown={onDown}
      onDoubleClick={() => set(null)}
      onKeyDown={onKey}
    />
  );
}
