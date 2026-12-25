import type { Finger } from "@n-uf/phone-sim/touch";

/**
 * Escape while the finger is down gives up its press, and does nothing else. The finger hears the key only from the press
 * on, so what the framed page has open would hear it first and close as well. Attach this as the page is loaded, before
 * anything in it is opened. What listens there even earlier, or in the page around the phone, asks `fingerPressed`.
 *
 * The key is the finger's until the button is up, also when the press is given up already: a key held down repeats.
 */
export function escapeEndsPress(win: Window, finger: Pick<Finger, "pressed" | "stop">): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !finger.pressed) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    finger.stop();
  };
  win.addEventListener("keydown", onKey, true);
  return () => win.removeEventListener("keydown", onKey, true);
}
