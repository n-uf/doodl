/**
 * What an add-on can show besides its dock button (see `addons.ts`): one panel above the dock, framed like the list of
 * notes, and things drawn at a point of the page. A point is named the way a note's place is, by the element it is on,
 * so it is the same place in a window of another size.
 */

import type { AddonPanelOptions, PagePoint } from "./addons";
import { cssSelectorFor } from "./anchor";
import { guardKeys } from "./comment";
import { el } from "./dom";
import { gripFor, movable } from "./drag";
import { icon } from "./icons";

export interface OpenPanel {
  destroy(): void;
  clamp(): void;
  contains(node: Node | null | undefined): boolean;
}

export function openAddonPanel(doc: Document, root: ParentNode, { title, body }: AddonPanelOptions, onClose: () => void): OpenPanel {
  const grip = gripFor(doc, `Move: ${title}`);
  const close = el<HTMLButtonElement>(doc, "button", { type: "button", className: "quiet close-panel", title: "Close", onclick: onClose }, icon(doc, "close", 16));
  close.setAttribute("aria-label", "Close");
  const head = el<HTMLDivElement>(doc, "div", { className: "head" }, grip, doc.createTextNode(title), close);
  const panel = el<HTMLDivElement>(doc, "div", { className: "panel" }, head, body);
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", title);
  guardKeys(panel);
  root.append(panel);
  const move = movable(panel, { grip, handles: [head], frame: false });
  (body.querySelector<HTMLElement>("[data-focus]") ?? close).focus({ preventScroll: true });
  return {
    destroy() {
      move.destroy();
      panel.remove();
    },
    clamp: move.clamp,
    contains: (node) => (node ? panel.contains(node) : false),
  };
}

/** A selector from another browser is refused over this length. (The ones made here are a few steps long.) */
const MAX_SELECTOR_CHARS = 1000;

export interface PagePoints {
  at(x: number, y: number): PagePoint | undefined;
  find(point: PagePoint): { x: number; y: number } | undefined;
}

export function createPagePoints(doc: Document, host: Element): PagePoints {
  // (The pointer stays on one element for many moves, and a selector takes a while to find.)
  let last: { element: Element; named: Element; selector: string } | undefined;
  return {
    at(x, y) {
      const element = doc.elementsFromPoint(x, y).find((each) => each !== host);
      if (!element) return undefined;
      if (last?.element !== element || !last.named.isConnected) {
        last = undefined;
        for (let named: Element | null = element; named && !last; named = named.parentElement) {
          const selector = cssSelectorFor(named, { ignore: host });
          if (selector) last = { element, named, selector };
        }
      }
      if (!last) return undefined;
      const box = last.named.getBoundingClientRect();
      return box.width && box.height ? { selector: last.selector, x: (x - box.left) / box.width, y: (y - box.top) / box.height } : undefined;
    },
    find({ selector, x, y }) {
      if (typeof selector !== "string" || selector.length > MAX_SELECTOR_CHARS || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
      try {
        const box = doc.querySelector(selector)?.getBoundingClientRect();
        return box && (box.width || box.height) ? { x: box.left + x * box.width, y: box.top + y * box.height } : undefined;
      } catch {
        return undefined;
      }
    },
  };
}
