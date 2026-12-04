/**
 * Watching the page's path, for single-page apps.
 *
 * `popstate` and `hashchange` cover the back button and hash routers, but a
 * router's `history.pushState` fires nothing. So the path is also read every
 * 500 ms while the overlay is mounted. `history` is never patched.
 */

import { pagePath } from "./storage";

export const PATH_POLL_MS = 500;

/** Call `onChange(path)` when the page's path changes. Returns the stop function. */
export function watchPath(win: Window, onChange: (path: string) => void): () => void {
  let last = pagePath(win.location);
  const check = (): void => {
    const now = pagePath(win.location);
    if (now === last) return;
    last = now;
    onChange(now);
  };
  win.addEventListener("popstate", check);
  win.addEventListener("hashchange", check);
  const timer = win.setInterval(check, PATH_POLL_MS);
  return () => {
    win.removeEventListener("popstate", check);
    win.removeEventListener("hashchange", check);
    win.clearInterval(timer);
  };
}
