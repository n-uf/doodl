/**
 * The rules of the studio's phone view (the live site inside a phone frame, at `/phone`): what the address says, what a
 * resize does, what counts as a stroke. No DOM at load, so it runs in Node. The browser's history: phone-address.ts.
 */

/** The address of the home page with the phone view on. */
export const PHONE_VIEW_PATH = "/phone";
/** The narrowest window with a phone view. phone-view.css uses the same number. */
export const PHONE_VIEW_MIN_WIDTH = 1280;
export const PHONE_VIEW_QUERY = `(min-width:${PHONE_VIEW_MIN_WIDTH}px)`;

/**
 * What sits above the desktop studio and takes Escape before the phone view does; so does a name being typed in the
 * sidebar, which stays beside the phone.
 */
export const ABOVE_STUDIO = "#pal, #studio.dr, #studio .panel.on, #studio .docs .ni:focus";
/**
 * The same inside the framed page, which has the phone layout's opened text, the popover of the tools bar and, lying, the
 * strip with a PDF's controls. The small phone's hint stays away from these too.
 */
export const ABOVE_FRAMED = `${ABOVE_STUDIO}, #studio .bar.open, #studio .mfull.up, #studio .pstrip.on`;

export function isPhoneViewPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === PHONE_VIEW_PATH;
}

/** Whether an address shows the phone view in this window. In a narrow window `/phone` is simply the home page. */
export function phoneViewFor(pathname: string, wide: boolean): boolean {
  return wide && isPhoneViewPath(pathname);
}

/** A press that travelled this far (px) before it was let go drew something; a shorter one was a click. */
export const STROKE_PX = 8;
export const isStroke = (from: { x: number; y: number }, to: { x: number; y: number }): boolean => Math.hypot(to.x - from.x, to.y - from.y) >= STROKE_PX;

/** Calls `done` after each stroke on the document in the framed page's window. Returns its end. */
export function listenForStroke(win: Window, done: () => void): () => void {
  let from: { x: number; y: number } | null = null;
  const down = (e: PointerEvent) => {
    from = (e.target as Element | null)?.closest?.("#memo, #pdf") ? { x: e.clientX, y: e.clientY } : null;
  };
  const up = (e: PointerEvent) => {
    if (from && isStroke(from, { x: e.clientX, y: e.clientY })) done();
    from = null;
  };
  const cancel = () => {
    from = null;
  };
  win.addEventListener("pointerdown", down, true);
  win.addEventListener("pointerup", up, true);
  win.addEventListener("pointercancel", cancel, true);
  return () => {
    win.removeEventListener("pointerdown", down, true);
    win.removeEventListener("pointerup", up, true);
    win.removeEventListener("pointercancel", cancel, true);
  };
}

/** The phone view is on and the window became too narrow for it. A window that grows again opens nothing. */
export function leavesOnResize(on: boolean, wide: boolean): boolean {
  return on && !wide;
}

/** A click the page may take over; a modified or middle click stays the browser's (a new tab, a new window). */
export function isPlainClick(e: {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}): boolean {
  return !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
