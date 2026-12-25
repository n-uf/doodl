/**
 * What the person is doing at this moment, said in a way that means the same on another screen (for the add-ons, see
 * `addons.ts`): places are relative to an element of the page that a selector finds again.
 */

import type { LocalEphemeral, ViewportState } from "./addons";
import { cssSelectorFor } from "./anchor";
import { disclosuresOf } from "./disclosure";
import { viewportSize } from "./drag";
import type { LiveGesture } from "./draw-session";
import { moveMark, toNoteShape } from "./marks";
import { noteIdOf } from "./overlay-notes";

/** How many of the page's sections, tabs and panels an add-on is told of. */
const MAX_DISCLOSURES = 100;

export interface Live {
  /** The gesture as the add-ons hear of it. Undefined where no element of the page can be named. */
  gesture(gesture: LiveGesture, colorOf: (noteId: string | undefined) => string): LocalEphemeral | undefined;
  /** What of the page is on the screen, and what is open on it (`hidden` is for the caller to add: the notes that cannot be seen). */
  viewport(): Omit<ViewportState, "hidden">;
}

/** `host` is the overlay's, which is never what is said. */
export function createLive(host: HTMLElement): Live {
  /** The element the gesture under way is said relative to: the one it began on. */
  let on: { element: Element; selector: string; noteIds: string[] } | undefined;
  /** The nearest block at a point of the window that a selector finds again, and that selector. */
  function blockAt(x: number, y: number): { element: Element; selector: string } | undefined {
    let at: Element | null | undefined = document.elementsFromPoint(x, y).find((element) => element !== host);
    for (; at; at = at.parentElement) {
      if (/^(inline|contents)/.test(window.getComputedStyle(at).display)) continue;
      const selector = cssSelectorFor(at, { ignore: host });
      if (selector) return { element: at, selector };
    }
    return undefined;
  }
  return {
    gesture({ phase, kind, tool, shapes, point }, colorOf) {
      if (phase === "start" || !on?.element.isConnected) {
        const block = blockAt(point.x, point.y);
        on = block && { ...block, noteIds: kind === "transform" ? [...new Set(shapes.map(({ id }) => noteIdOf(id)))] : [] };
      }
      if (!on) return undefined;
      const { element, selector, noteIds } = on;
      if (phase === "commit" || phase === "cancel") on = undefined;
      const { left, top, width, height } = element.getBoundingClientRect();
      return {
        phase,
        kind,
        tool,
        color: colorOf(noteIds[0]),
        noteIds,
        anchor: { selector, width, height },
        shapes: shapes.map((mark) => toNoteShape(moveMark(mark, -left, -top))),
        cursor: { x: point.x - left, y: point.y - top },
      };
    },
    viewport() {
      const { width, height } = viewportSize();
      const centre = blockAt(width / 2, height / 2);
      const box = centre?.element.getBoundingClientRect();
      return {
        width,
        height,
        dpr: window.devicePixelRatio || 1,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        ...(centre && box?.height ? { centre: { selector: centre.selector, y: (height / 2 - box.top) / box.height } } : {}),
        disclosures: disclosuresOf(MAX_DISCLOSURES).flatMap(({ element, open }) => {
          const selector = cssSelectorFor(element, { ignore: host });
          return selector ? [{ selector, open }] : [];
        }),
      };
    },
  };
}
