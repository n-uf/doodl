/**
 * Escape in the middle of a drag with the finger ends the drag, and does nothing else. The finger hears the key only from
 * the press on, so what the framed page has open would hear it first and close as well. Attach this as the page is
 * loaded, before anything in it is opened.
 *
 * The finger tells of a drag by the touch events it makes (a real finger's are the browser's, and are left alone).
 */
export function escapeEndsDrag(win: Window, stop: () => void): () => void {
  let dragging = false;
  const onTouch = (e: Event) => {
    if (!e.isTrusted) dragging = e.type === "touchmove";
  };
  const onKey = (e: KeyboardEvent) => {
    if (!dragging || e.key !== "Escape") return;
    dragging = false;
    e.preventDefault();
    e.stopImmediatePropagation();
    stop();
  };
  const types = ["touchstart", "touchmove", "touchend", "touchcancel"];
  for (const type of types) win.addEventListener(type, onTouch, { capture: true, passive: true });
  win.addEventListener("keydown", onKey, true);
  return () => {
    for (const type of types) win.removeEventListener(type, onTouch, true);
    win.removeEventListener("keydown", onKey, true);
  };
}
