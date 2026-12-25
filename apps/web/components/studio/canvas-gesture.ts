/**
 * Whether a polygon is half drawn on the canvas, which Escape is for then. The canvas does not say so itself, so it is
 * told from the visitor's presses on the document, the tool, and the number of marks, which a finished polygon changes.
 * Wrong once (a polygon taken back by undo), it only leaves one press of Escape to the canvas. A drag under way is not
 * told: Escape in the middle of one is for what is open.
 *
 * A finger that is down in the phone goes before all of this: Escape gives up its press, and the polygon goes on.
 */

import { fingerPressed } from "phone-pocket";

export interface CanvasGesture {
  /** At this press of Escape. The canvas ends the gesture with it, so the next press is no longer for it. */
  under: (escape: Event) => boolean;
  /** Something else used that press: the gesture goes on. */
  goesOn: (escape: Event) => void;
}

const watched = new WeakMap<Window, CanvasGesture>();

/** The one watch of a window; it begins with the first call. */
export function canvasGesture(win: Window): CanvasGesture {
  const known = watched.get(win);
  if (known) return known;
  const { document } = win;
  const tool = () => document.querySelector<HTMLElement>("#bar")?.dataset.t;
  const marks = () => document.querySelector("#count")?.textContent ?? "";
  /** The number of marks when the last corner was set. */
  let corner: string | null = null;
  const answers = new WeakMap<Event, { busy: boolean; corner: string | null }>();

  const down = (e: PointerEvent) => {
    // (the right button sets no corner)
    if (e.button !== 0 || !(e.target as Element | null)?.closest?.("#desk")) return;
    corner = tool() === "polygon" ? marks() : null;
  };
  const under = (e: Event) => {
    const told = answers.get(e);
    if (told) return told.busy;
    const finger = fingerPressed(win);
    const busy = finger || (corner !== null && tool() === "polygon" && marks() === corner);
    answers.set(e, { busy, corner });
    if (!finger) corner = null;
    return busy;
  };
  win.addEventListener("pointerdown", down, true);
  win.addEventListener("keydown", (e) => void (e.key === "Escape" && under(e)), true);

  const gesture: CanvasGesture = {
    under,
    goesOn: (e) => {
      const told = answers.get(e);
      if (told) corner = told.corner;
    },
  };
  watched.set(win, gesture);
  return gesture;
}
