/**
 * Whether something is under way on the canvas that Escape is for: a press that has not been let go, or a polygon with
 * its first corners set. The canvas does not say so itself, so it is told from the visitor's presses on the document, the
 * tool, and the number of marks, which a finished polygon changes. Wrong once (a polygon taken back by undo), it only
 * leaves one press of Escape to the canvas.
 */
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
  let pressed = false;
  /** The number of marks when the last corner was set. */
  let corner: string | null = null;
  const answers = new WeakMap<Event, { busy: boolean; corner: string | null }>();

  const down = (e: Event) => {
    if (!(e.target as Element | null)?.closest?.("#desk")) return;
    pressed = true;
    corner = tool() === "polygon" ? marks() : null;
  };
  const up = () => {
    pressed = false;
  };
  const under = (e: Event) => {
    const told = answers.get(e);
    if (told) return told.busy;
    const busy = pressed || (corner !== null && tool() === "polygon" && marks() === corner);
    answers.set(e, { busy, corner });
    corner = null;
    return busy;
  };
  win.addEventListener("pointerdown", down, true);
  for (const type of ["pointerup", "pointercancel", "blur"]) win.addEventListener(type, up, true);
  win.addEventListener("keydown", (e) => void (e.key === "Escape" && under(e)), true);

  const gesture: CanvasGesture = {
    under,
    goesOn: (e) => {
      corner = answers.get(e)?.corner ?? null;
    },
  };
  watched.set(win, gesture);
  return gesture;
}
