"use client";

/**
 * The DOM side of the floating elements (header pill, action pill, PDF bar, find bar, status chip, tools panel and the
 * Data / Marker FX / Shortcuts sheet). Every one can be dragged by its own background and stays inside the card.
 *
 * The geometry (anchors, clamping, keep-clear) lives in floats/float-layout.ts, a pure module. This hook measures,
 * listens to pointers and resize observers, and writes the result as CSS custom properties `--dx`/`--dy`, which
 * studio.css turns into a `translate`. No React state changes while dragging.
 *
 * - A float's home is where the CSS puts it; its offset is only ever "final minus home".
 * - Where the user drops a float is stored as an anchor to the nearest card corner (`{ v: 1, anchors }` in
 *   localStorage `doodl-studio-layout`), so it keeps its corner when the card is resized.
 * - Floats left at home are kept clear of each other by priority; a dropped float stays where it was dropped.
 * - The small phone over the dock is no float: it keeps its place, the bars at home start at its right, and one dropped
 *   on it marks it `data-covered` (phone-view.css fades it out) until the place is free.
 * - The floating line with the text under the mark is no float either: it steps aside for the status chip where the two
 *   share a row (`--line-x`, and `--line-cut` where the card is too narrow for all of it), whether it shows or not.
 * - The card is observed, so a sidebar collapse, a drawer or a document switch re-fits every float (a window `resize`
 *   alone would miss those). Double click on a float's background resets it; `resetLayout()` resets all.
 * - On a phone, upright or sideways (HANDHELD_QUERY), the layout is fixed: the hook does nothing and CSS forces
 *   `translate:none`.
 * - On the server and in the first paint every float is at home; stored anchors apply in a layout effect right after
 *   hydration, before the browser paints that frame.
 */

import { useLayoutEffect, type RefObject } from "react";
import { studioStorage } from "@/lib/preview-frame";
import {
  FLOAT_IDS,
  FLOAT_PRIORITY,
  isCovered,
  parseStore,
  placeLine,
  resolveFloats,
  serializeStore,
  toAnchor,
  type Anchor,
  type FloatId,
  type Rect,
} from "./floats/float-layout";
import { HANDHELD_QUERY } from "./use-media-query";

const KEY = "doodl-studio-layout";
/** The user's orientation per float (`{ addr: 0, tools: 1, ... }`, 1 = vertical, 0 = horizontal), remembered like their positions. No entry: the default. */
const ROT_KEY = "doodl-studio-rot";
/** The floats that can turn into a vertical form. The Data / Marker FX / Shortcuts sheet stays as it is. */
const ROTATABLE: readonly FloatId[] = ["addr", "actions", "pdfbar", "find", "status", "tools"];
/**
 * The default arrangement (owner's): the tools as a dock at the left edge, the document and action pills and the status
 * chip standing up on the right; the PDF bar and the find bar lie flat at the top left. studio.css has the matching
 * homes and the markup carries data-vert for these four, so the first paint is already this layout.
 */
const DEFAULT_VERT: Partial<Record<FloatId, boolean>> = { addr: true, actions: true, status: true, tools: true };
/** Below this window height the old arrangement applies (pills in a top row, the tools bar flat at the bottom): studio.css matches. */
const TALL_QUERY = "(min-height:621px)";
/** A dragged float stands up when the pointer is within ENTER px of a side edge of the card, and lies down again beyond LEAVE px. */
const ROT_ENTER = 70;
const ROT_LEAVE = 200;
/** Pointer travel (px) before a drag may turn a float. */
const ROT_TRAVEL = 40;
/** Dispatched on `window` by `api.resetLayout()`. */
export const RESET_LAYOUT_EVENT = "doodl-studio-reset-layout";
/** Space kept between a float and the card edge, and between floats at home. */
const MARGIN = 8;
/** The floating line closed (studio.css `.mline-bar`), at the bottom of its box. */
const LINE_H = 38;
/** Pointer travel (px) that turns a press into a drag: a finger needs more than a mouse or pen, so a tap with a little slip stays a tap. */
const DRAG_THRESHOLD = { mouse: 4, pen: 4, touch: 8 } as const;
/** id of the element and the part of it that grabs it (default: the whole element) */
const HANDLES: Record<FloatId, { id: string; handle?: string }> = {
  addr: { id: "addrD" },
  actions: { id: "dact" },
  pdfbar: { id: "pdfbar" },
  find: { id: "findhost" },
  status: { id: "chip" },
  tools: { id: "bar" },
  panel: { id: "panel", handle: ".ptabs" },
};
const SELECTOR = FLOAT_IDS.map((f) => `#${HANDLES[f].id}`).join(",");
const SKIP = "button,input,textarea,a,label,select,output,[role=slider],.xr,.pgc,.json,.drow,.brow";

const idOf = (el: Element): FloatId | undefined => FLOAT_IDS.find((f) => HANDLES[f].id === el.id);
const toRect = (r: DOMRect): Rect => ({ x: r.left, y: r.top, w: r.width, h: r.height });

export function useFloatingLayout(rootRef: RefObject<HTMLElement | null>, cardRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const phone = window.matchMedia(HANDHELD_QUERY);
    const tall = window.matchMedia(TALL_QUERY);

    let anchors: Partial<Record<FloatId, Anchor>> = {};
    try {
      anchors = parseStore(JSON.parse(studioStorage().getItem(KEY) ?? "null")).anchors;
    } catch {
      /* no or unreadable store: every float starts at home */
    }
    let rot: Partial<Record<FloatId, 0 | 1>> = {};
    try {
      const raw = JSON.parse(studioStorage().getItem(ROT_KEY) ?? "null") as Record<string, unknown> | null;
      for (const f of ROTATABLE) if (raw && (raw[f] === 1 || raw[f] === 0)) rot[f] = raw[f] as 0 | 1;
      // a visitor who placed floats before orientation existed placed horizontal ones: keep them lying
      if (raw === null) for (const f of ROTATABLE) if (anchors[f]) rot[f] = 0;
    } catch {
      /* no or unreadable store: every float lies flat */
    }
    const persist = () => {
      try {
        const storage = studioStorage();
        if (Object.keys(anchors).length) storage.setItem(KEY, JSON.stringify(serializeStore(anchors)));
        else storage.removeItem(KEY);
        // The orientation store is written whenever there is anything stored, even `{}`: its absence next to a layout
        // store marks a layout saved before orientation existed (those floats were placed lying down).
        if (Object.keys(rot).length || Object.keys(anchors).length) storage.setItem(ROT_KEY, JSON.stringify(rot));
        else storage.removeItem(ROT_KEY);
      } catch {
        /* private mode: positions simply do not stick */
      }
    };

    /** the offset each float has now (the same numbers written to --dx / --dy) */
    const applied: Partial<Record<FloatId, { dx: number; dy: number }>> = {};
    const elOf = (f: FloatId) => root.querySelector<HTMLElement>(`#${HANDLES[f].id}`);
    const smallPhone = () => root.querySelector<HTMLElement>("#smallphone");
    const write = (f: FloatId, dx: number, dy: number) => {
      const e = elOf(f);
      const prev = applied[f];
      if (prev && prev.dx === dx && prev.dy === dy && e?.style.getPropertyValue("--dx")) return;
      applied[f] = { dx, dy };
      if (e) {
        e.style.setProperty("--dx", `${dx}px`);
        e.style.setProperty("--dy", `${dy}px`);
      }
    };
    /** the float's rect at home: where it is drawn now, minus the translate it has right now (mid-glide too) */
    const homeOf = (e: HTMLElement): Rect => {
      const r = toRect(e.getBoundingClientRect());
      const t = getComputedStyle(e).translate;
      const [dx = 0, dy = 0] = t && t !== "none" ? t.split(" ").map((v) => parseFloat(v) || 0) : [];
      return { x: r.x - dx, y: r.y - dy, w: r.w, h: r.h };
    };

    /**
     * Orientation: a float stands up when the user left it standing (`rot`) or when it is wider than the card; a float
     * that stands up only for lack of room lies down again as soon as it fits across. Measuring a standing one means
     * laying it down for a moment (a reflow, no paint).
     */
    const setVert = (e: HTMLElement, v: boolean) => {
      if (e.hasAttribute("data-vert") !== v) e.toggleAttribute("data-vert", v);
    };
    const orient = (card: HTMLElement) => {
      const roomW = card.clientWidth - 2 * MARGIN;
      const roomH = card.clientHeight - 2 * MARGIN;
      for (const f of ROTATABLE) {
        const e = elOf(f);
        if (!e || e.offsetParent === null) continue;
        // the user's choice first, then the room: no room across stands it up, no room down lays it down
        // (the default arrangement needs a card tall enough for the dock and the right-hand columns: not on a landscape phone)
        const wanted = rot[f] === undefined ? !!DEFAULT_VERT[f] && tall.matches : rot[f] === 1;
        setVert(e, wanted);
        let vert = wanted;
        if (!wanted && e.offsetWidth > roomW) vert = true;
        else if (wanted && e.offsetHeight > roomH) vert = false;
        if (vert !== wanted) setVert(e, vert);
      }
    };

    /** Resolve every visible float: anchored ones where they were dropped (clamped), the rest clear of each other. */
    let dragging = false;
    const relayout = () => {
      const card = cardRef.current;
      if (!card || phone.matches || dragging) return;
      orient(card);
      const cardRect = toRect(card.getBoundingClientRect());
      const floats: { id: FloatId; home: Rect; anchor?: Anchor; priority: number }[] = [];
      for (const f of FLOAT_IDS) {
        const e = elOf(f);
        if (!e || e.offsetWidth === 0 || e.offsetHeight === 0) continue;
        floats.push({ id: f, home: homeOf(e), anchor: anchors[f], priority: FLOAT_PRIORITY[f] });
      }
      // not drawn (a narrow window, a framed page): it keeps no place
      const small = smallPhone();
      const kept = small && small.offsetWidth > 0 ? toRect(small.getBoundingClientRect()) : undefined;
      const lineBox = root.querySelector<HTMLElement>(".mline");
      const box = lineBox && lineBox.offsetWidth > 0 ? homeOf(lineBox) : undefined;
      const line = box && { ...box, y: box.y + box.h - LINE_H, h: LINE_H };
      const offsets = resolveFloats({ card: cardRect, margin: MARGIN, floats, kept, line });
      if (lineBox && line) {
        const at = placeLine({ line, card: cardRect, margin: MARGIN, floats, offsets });
        lineBox.style.setProperty("--line-x", `${at.x - line.x}px`);
        lineBox.style.setProperty("--line-cut", `${line.w - at.w}px`);
      }
      for (const [f, o] of offsets) {
        write(f, o.dx, o.dy);
        // a float the user placed is drawn above the others (studio.css), so a drop onto another float stays visible
        elOf(f)?.toggleAttribute("data-moved", !!anchors[f]);
      }
      small?.toggleAttribute("data-covered", !!kept && isCovered(kept, floats, offsets));
    };
    const clearAll = () => {
      for (const f of FLOAT_IDS) {
        const e = elOf(f);
        if (e) {
          e.style.removeProperty("--dx");
          e.style.removeProperty("--dy");
          e.removeAttribute("data-vert");
        }
        delete applied[f];
      }
    };

    let raf = 0;
    const schedule = () => {
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          relayout();
        });
      }
    };

    // First fit right now, before the browser paints the hydrated frame; the glide transition (studio.css) is
    // switched on one frame later so stored positions are not animated in.
    relayout();
    const ready = requestAnimationFrame(() => root.setAttribute("data-floats-ready", ""));

    // resolved right in the observer callback (after layout, before paint), so floats do not trail a resizing card
    const ro = new ResizeObserver(() => relayout());
    const watch = () => {
      if (cardRef.current) ro.observe(cardRef.current);
      for (const f of FLOAT_IDS) {
        const e = elOf(f);
        if (e) ro.observe(e);
      }
      const small = smallPhone();
      if (small) ro.observe(small);
    };
    watch();
    // floats mount and unmount (the tools panel moves into the phone tray, the find bar opens), so watch them too
    const mo = new MutationObserver(() => {
      watch();
      schedule();
    });
    mo.observe(root, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    let abortDrag: (() => void) | null = null;
    const onPhone = () => {
      if (!phone.matches) return schedule();
      // nothing floats there: a drag under way ends, and leaves nothing to remember
      abortDrag?.();
      clearAll();
    };
    phone.addEventListener("change", onPhone);
    tall.addEventListener("change", schedule);

    // ── dragging ───────────────────────────────────────────────────────────
    let justDragged = false;
    const target = (ev: Event): { f: FloatId; e: HTMLElement } | null => {
      const t = ev.target as Element | null;
      const e = t?.closest?.<HTMLElement>(SELECTOR);
      if (!e || !root.contains(e)) return null;
      const f = idOf(e);
      if (!f) return null;
      const h = HANDLES[f].handle;
      if ((h && !t!.closest(h)) || t!.closest(SKIP)) return null;
      return { f, e };
    };
    const down = (ev: PointerEvent) => {
      if (ev.button !== 0 || !ev.isPrimary || phone.matches || abortDrag) return;
      const hit = target(ev);
      const card = cardRef.current;
      if (!hit || !card) return;
      const { f, e } = hit;
      // no native text selection from a drag that starts on a pill's text
      if (ev.pointerType === "mouse") ev.preventDefault();
      const sx = ev.clientX;
      const sy = ev.clientY;
      const start = toRect(e.getBoundingClientRect());
      let home = homeOf(e);
      const rotBefore = rot;
      const threshold = DRAG_THRESHOLD[ev.pointerType as keyof typeof DRAG_THRESHOLD] ?? DRAG_THRESHOLD.mouse;
      let moved = false;
      let rafMove = 0;
      let last: PointerEvent | null = null;
      const frame = () => {
        rafMove = 0;
        if (!last) return;
        // Near a side edge the float stands up, in the open it lies down again; its size (and home) change with it.
        // A nudge of a pill that already lies near an edge must not flip it: the turn needs a real drag (40 px of travel).
        if ((ROTATABLE as readonly FloatId[]).includes(f) && Math.hypot(last.clientX - sx, last.clientY - sy) >= ROT_TRAVEL) {
          const cr = card.getBoundingClientRect();
          const near = Math.min(last.clientX - cr.left, cr.right - last.clientX);
          const up = e.hasAttribute("data-vert");
          if ((!up && near < ROT_ENTER) || (up && near > ROT_LEAVE)) {
            setVert(e, !up);
            rot = { ...rot, [f]: up ? 0 : 1 };
            home = homeOf(e);
            // the new shape is centred on the pointer (the old shape's grab point means nothing on a different shape)
            const nr = e.getBoundingClientRect();
            start.x = sx - nr.width / 2;
            start.y = sy - nr.height / 2;
            start.w = nr.width;
            start.h = nr.height;
          }
        }
        const want: Rect = { ...start, x: start.x + (last.clientX - sx), y: start.y + (last.clientY - sy) };
        // the dragged float alone, clamped into the card: the others re-flow on release
        const a = toAnchor(want, toRect(card.getBoundingClientRect()));
        const o = resolveFloats({
          card: toRect(card.getBoundingClientRect()),
          margin: MARGIN,
          floats: [{ id: f, home, anchor: a, priority: FLOAT_PRIORITY[f] }],
        }).get(f)!;
        write(f, o.dx, o.dy);
      };
      const move = (m: PointerEvent) => {
        if (m.pointerId !== ev.pointerId) return;
        // the button was released where this page could not see it (outside an iframe, a menu): end the drag
        if (m.pointerType === "mouse" && m.buttons === 0) return up();
        if (!moved && Math.hypot(m.clientX - sx, m.clientY - sy) < threshold) return;
        if (!moved) {
          moved = true;
          dragging = true;
          e.setAttribute("data-dragging", "");
          try {
            e.setPointerCapture(ev.pointerId);
          } catch {
            /* the pointer is already gone */
          }
        }
        last = m;
        if (!rafMove) rafMove = requestAnimationFrame(frame);
      };
      const end = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        if (rafMove) cancelAnimationFrame(rafMove);
        abortDrag = null;
      };
      function up() {
        if (!abortDrag) return;
        if (phone.matches) return abortDrag(); // the window is a phone's by now, and is only about to say so
        end();
        if (!moved) return;
        if (last) frame();
        const a = applied[f];
        if (a) {
          // store where it ended up (from the numbers just written, not from a rect that is mid-glide)
          const r: Rect = { x: home.x + a.dx, y: home.y + a.dy, w: home.w, h: home.h };
          anchors = { ...anchors, [f]: toAnchor(r, toRect(card!.getBoundingClientRect())) };
          persist();
        }
        dragging = false;
        justDragged = true;
        setTimeout(() => (justDragged = false), 0);
        relayout();
        e.removeAttribute("data-dragging");
      }
      abortDrag = () => {
        end();
        dragging = false;
        rot = rotBefore;
        try {
          e.releasePointerCapture(ev.pointerId);
        } catch {
          /* it was not captured, or the pointer is gone */
        }
        e.removeAttribute("data-dragging");
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    };
    const dbl = (ev: MouseEvent) => {
      if (phone.matches) return;
      const hit = target(ev);
      if (!hit || !(anchors[hit.f] || rot[hit.f] !== undefined)) return;
      // at tablet widths the header pill is a button that opens the drawer; a double click would only flash it
      if (hit.e.getAttribute("role") === "button") return;
      // back home: position and orientation
      const { [hit.f]: _gone, ...rest } = anchors;
      void _gone;
      anchors = rest;
      rot = Object.fromEntries(Object.entries(rot).filter(([k]) => k !== hit.f));
      persist();
      relayout();
    };
    // a drag that ends on a pill that is also a button (the header pill opens the drawer) must not click it
    const click = (ev: MouseEvent) => {
      if (justDragged) {
        ev.stopPropagation();
        ev.preventDefault();
      }
    };
    const reset = () => {
      anchors = {};
      rot = {};
      persist();
      relayout();
    };
    root.addEventListener("pointerdown", down);
    root.addEventListener("dblclick", dbl);
    root.addEventListener("click", click, true);
    window.addEventListener(RESET_LAYOUT_EVENT, reset);

    return () => {
      abortDrag?.();
      cancelAnimationFrame(ready);
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", schedule);
      phone.removeEventListener("change", onPhone);
      tall.removeEventListener("change", schedule);
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("dblclick", dbl);
      root.removeEventListener("click", click, true);
      window.removeEventListener(RESET_LAYOUT_EVENT, reset);
      root.removeAttribute("data-floats-ready");
    };
  }, [rootRef, cardRef]);
}
