/**
 * The pure parts of the studio's phone view (the live site inside a phone frame, at `/phone`): when the button shows,
 * what the address says, and what a resize does. No DOM, so it runs in Node.
 */

/** The address of the home page with the phone view on. */
export const PHONE_VIEW_PATH = "/phone";
/** The narrowest window with a phone view. phone-view.css uses the same number. */
export const PHONE_VIEW_MIN_WIDTH = 1280;
export const PHONE_VIEW_QUERY = `(min-width:${PHONE_VIEW_MIN_WIDTH}px)`;

/** What sits above the desktop studio and takes Escape before the phone view does. */
export const ABOVE_STUDIO = "#pal, #studio.dr, #studio .panel.on, #studio .modalw:not([hidden])";
/** The same inside the framed page, which has the phone layout's opened text and the popover of the tools bar. */
export const ABOVE_FRAMED = `${ABOVE_STUDIO}, #studio .bar.open, #studio .mfull.up`;

export function isPhoneViewPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === PHONE_VIEW_PATH;
}

/** Whether an address shows the phone view in this window. In a narrow window `/phone` is simply the home page. */
export function phoneViewFor(pathname: string, wide: boolean): boolean {
  return wide && isPhoneViewPath(pathname);
}

/** The button: in wide windows only, and never inside a frame. (The width half is CSS, so it needs no script.) */
export function showPhoneButton(width: number, framed: boolean): boolean {
  return !framed && width >= PHONE_VIEW_MIN_WIDTH;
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
