/**
 * Committed notes on the page.
 *
 * Each note is drawn once into its own small canvas (its marks' box times the
 * device pixel ratio and the note's scale) with the core's `renderShapes`, and
 * placed in document coordinates, so scrolling costs nothing. There is no
 * core instance, no animation loop and no document-tall canvas. Only the
 * `document` placement mode exists in this stage.
 *
 * A note is placed by resolving its target again (`resolveTargets`, one pass
 * for all notes) and projecting its shapes from anchor px onto the anchor's
 * current top-left, scaled by the anchor's current width. Placement runs only
 * on reflow: a `ResizeObserver` on the anchors and on the root element, a
 * `MutationObserver` on the page, and the window's `resize`, each folded into
 * at most one pass a frame. A batch of `style`-only mutations (which a page may
 * animate every frame) starts no frame: one trailing 250 ms check compares the
 * anchors' document positions with the last placement and places only if one
 * moved. With no notes there are no observers and no listeners.
 */

import { renderShapes } from "@n-uf/doodl";
import { resolveTargets } from "./anchor";
import type { Note } from "./notes";
import { anchorScale, anchorToViewport } from "./project";
import { shapesBox, strokePad } from "./shape-geometry";

/** Browsers cap a canvas; stay well under the common 16k limit. */
const MAX_BUFFER = 8192;

/** How long after a `style`-only mutation batch the anchors' positions are compared. */
const SOFT_CHECK_MS = 250;

/** An element's box in document px, to a tenth of a pixel. */
function rectKey(rect: DOMRect, sx: number, sy: number): string {
  return `${(rect.left + sx).toFixed(1)},${(rect.top + sy).toFixed(1)},${rect.width.toFixed(1)},${rect.height.toFixed(1)}`;
}

interface Entry {
  note: Note;
  element: HTMLElement;
  canvas: HTMLCanvasElement;
  badge: HTMLElement;
  /** The marks' box in anchor px, with room for the stroke. */
  bounds: { x: number; y: number; width: number; height: number };
  /** What the canvas was last drawn at, so it is redrawn only when this changes. */
  drawn?: { scale: number; dpr: number };
}

export interface NotesLayer {
  /** Show exactly these notes (new ones are drawn, gone ones removed), then place them. */
  setNotes(notes: readonly Note[]): void;
  /** Place the notes again on the next frame. */
  refresh(): void;
  destroy(): void;
}

export function createNotesLayer(doc: Document, root: ShadowRoot, host: HTMLElement): NotesLayer {
  const win = doc.defaultView as Window & typeof globalThis;
  const container = doc.createElement("div");
  container.className = "notes";
  root.append(container);

  const entries = new Map<string, Entry>();
  let frame = 0;
  let destroyed = false;
  let resizeObserver: ResizeObserver | undefined;
  let mutationObserver: MutationObserver | undefined;
  let watching = false;
  const observed = new Set<Element>();
  /** Each anchor's box in the document, as of the last placement (see `softCheck`). */
  const placed = new Map<Element, string>();
  let softTimer: number | undefined;

  const schedule = (): void => {
    if (frame || destroyed) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      place();
    });
  };

  const startWatching = (): void => {
    if (watching) return;
    watching = true;
    resizeObserver = new win.ResizeObserver(schedule);
    const mutations = new win.MutationObserver((records) => {
      // A batch of nothing but `style` changes may be an animation (a carousel, a marquee) that changes the
      // style every frame: it never starts a frame. It starts one trailing check instead (see `softCheck`).
      if (records.every((record) => record.type === "attributes" && record.attributeName === "style")) {
        if (softTimer === undefined) softTimer = win.setTimeout(softCheck, SOFT_CHECK_MS);
        return;
      }
      schedule();
    });
    mutationObserver = mutations;
    mutations.observe(doc.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden", "open", "src"],
    });
    // The root's size changes when content above an anchor changes (a lazy image loads, a banner opens).
    resizeObserver.observe(doc.documentElement);
    win.addEventListener("resize", schedule, { passive: true });
    win.addEventListener("load", schedule);
    void doc.fonts?.ready.then(schedule);
  };

  /**
   * After a batch of `style`-only mutations: at most once every 250 ms, compare where the anchors are in the
   * document with where the notes were last placed, and place again only if one moved. Lost notes are left out
   * (a style change cannot create a missing element). An animated page costs a few rect reads four times a
   * second, and no animation frame.
   */
  function softCheck(): void {
    softTimer = undefined;
    if (destroyed || !watching) return;
    const sx = win.scrollX;
    const sy = win.scrollY;
    for (const [element, last] of placed) {
      if (!element.isConnected || rectKey(element.getBoundingClientRect(), sx, sy) !== last) {
        schedule();
        return;
      }
    }
  }

  const stopWatching = (): void => {
    if (!watching) return;
    watching = false;
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    if (softTimer !== undefined) win.clearTimeout(softTimer);
    softTimer = undefined;
    observed.clear();
    placed.clear();
    win.removeEventListener("resize", schedule);
    win.removeEventListener("load", schedule);
  };

  function draw(entry: Entry, scale: number): void {
    const dpr = win.devicePixelRatio || 1;
    if (entry.drawn && entry.drawn.scale === scale && entry.drawn.dpr === dpr) return;
    const cssWidth = entry.bounds.width * scale;
    const cssHeight = entry.bounds.height * scale;
    const k = Math.min(dpr * scale, MAX_BUFFER / Math.max(entry.bounds.width, entry.bounds.height, 1));
    const { canvas } = entry;
    canvas.width = Math.max(1, Math.round(entry.bounds.width * k));
    canvas.height = Math.max(1, Math.round(entry.bounds.height * k));
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(k, 0, 0, k, -entry.bounds.x * k, -entry.bounds.y * k);
    renderShapes(ctx, entry.note.shapes);
    entry.drawn = { scale, dpr };
  }

  function place(): void {
    if (destroyed) return;
    const list = [...entries.values()];
    if (list.length === 0) return;

    // Clip the notes' width to the page's own scroll width, measured without them: a note
    // scaled up past the right edge after a reflow must not add a scrollbar. Only the width:
    // the container's height stays 0 (see overlay-css.ts), so the notes add no scroll height
    // of their own and no stale height can outlive a page that got shorter.
    container.hidden = true;
    const pageWidth = doc.documentElement.scrollWidth;
    container.style.width = `${pageWidth}px`;
    container.hidden = false;

    // Read everything first, then write.
    const resolved = resolveTargets(
      list.map((entry) => entry.note.target),
      { document: doc, ignore: host },
    );
    const sx = win.scrollX;
    const sy = win.scrollY;
    // Where the host sits in the document, so placement holds even if <html> is positioned.
    const hostRect = host.getBoundingClientRect();
    const originX = hostRect.left + sx;
    const originY = hostRect.top + sy;

    const nowObserved = new Set<Element>();
    placed.clear();
    list.forEach((entry, index) => {
      const result = resolved[index];
      if (!result || result.status === "lost") {
        // Nothing to compare: only a node, class or attribute change can bring a missing element back, and those
        // schedule a placement by themselves.
        entry.element.hidden = true;
        return;
      }
      const rect = result.element.getBoundingClientRect();
      nowObserved.add(result.element);
      // Zero-size anchors too: the rectangle comparison of `softCheck` sees one that gets a size.
      placed.set(result.element, rectKey(rect, sx, sy));
      if (rect.width === 0 && rect.height === 0) {
        entry.element.hidden = true;
        return;
      }
      const scale = anchorScale(rect.width, entry.note.target.box.width);
      const at = anchorToViewport(
        { x: entry.bounds.x, y: entry.bounds.y },
        { x: rect.left + sx, y: rect.top + sy, width: rect.width },
        scale,
      );
      entry.element.hidden = false;
      entry.element.style.left = `${at.x - originX}px`;
      entry.element.style.top = `${at.y - originY}px`;
      draw(entry, scale);
    });

    if (resizeObserver) {
      for (const element of observed) {
        if (!nowObserved.has(element) && element !== doc.documentElement) resizeObserver.unobserve(element);
      }
      for (const element of nowObserved) if (!observed.has(element)) resizeObserver.observe(element);
      observed.clear();
      for (const element of nowObserved) observed.add(element);
    }
  }

  return {
    setNotes(notes) {
      const keep = new Set(notes.map((note) => note.id));
      for (const [id, entry] of entries) {
        if (!keep.has(id)) {
          entry.element.remove();
          entries.delete(id);
        }
      }
      notes.forEach((note, index) => {
        if (note.kind !== "drawing" || note.mode !== "document") return;
        let entry = entries.get(note.id);
        if (!entry) {
          const box = shapesBox(note.shapes);
          if (!box) return;
          const pad = strokePad(note.shapes);
          const element = doc.createElement("div");
          element.className = "note";
          element.dataset.noteId = note.id;
          element.hidden = true;
          const canvas = doc.createElement("canvas");
          const badge = doc.createElement("span");
          badge.className = "badge";
          element.append(canvas, badge);
          container.append(element);
          entry = {
            note,
            element,
            canvas,
            badge,
            bounds: { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 },
          };
          entries.set(note.id, entry);
        }
        entry.note = note;
        entry.badge.textContent = String(index + 1);
        entry.badge.title = note.comment;
        entry.element.setAttribute("aria-label", note.comment ? `Note ${index + 1}: ${note.comment}` : `Note ${index + 1}`);
      });
      if (entries.size > 0) {
        startWatching();
        schedule();
      } else {
        stopWatching();
        // An empty container must not hold a stale size: it would count toward the page's scroll size.
        container.style.width = "0";
      }
    },
    refresh: schedule,
    destroy() {
      destroyed = true;
      if (frame) win.cancelAnimationFrame(frame);
      stopWatching();
      container.remove();
      entries.clear();
    },
  };
}
