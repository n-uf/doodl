/**
 * Watching the page's path, for single-page apps.
 *
 * `popstate` and `hashchange` cover the back button and hash routers, but a
 * router's `history.pushState` fires nothing. So the path is also read every
 * 500 ms while the overlay is mounted. `history` is never patched.
 */

import { pagePath } from "./storage-key";

export const PATH_POLL_MS = 500;

/** Call `onChange(path)` when the page's path changes. Returns the stop function. */
export function watchPath(onChange: (path: string) => void): () => void {
  let last = pagePath(window.location);
  const check = (): void => {
    const now = pagePath(window.location);
    if (now === last) return;
    last = now;
    onChange(now);
  };
  window.addEventListener("popstate", check);
  window.addEventListener("hashchange", check);
  const timer = window.setInterval(check, PATH_POLL_MS);
  return () => {
    window.removeEventListener("popstate", check);
    window.removeEventListener("hashchange", check);
    window.clearInterval(timer);
  };
}
