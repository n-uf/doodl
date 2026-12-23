// @ts-check
/** The name of the phone's frame: the demo knows by it that it is in the phone (a window keeps its name). */
export const FRAME_NAME = "notes-phone";

/**
 * The demo inside the phone's frame. It is what a phone would show, on a computer: shared notes, to read. The frame only
 * is as narrow as a phone, so what the notes ask the browser about touch is answered with yes, and they leave out what
 * needs a mouse. scripts/copy-demo.mjs writes this function into the page's head as it is, before the page's own
 * scripts. It does nothing anywhere else.
 *
 * - The share link is put back when a reload or a step back has opened the page without it: the notes take it off.
 * - What the visitor keeps in the demo itself (their notes, the look of the dock) is neither shown nor changed.
 * - The strip with the instructions is left out, and the page is not counted as a visit to the demo.
 *
 * @param {any} win
 * @param {string} name
 */
export function framed(win, name) {
  let frame = null;
  try {
    frame = win.name === name && win.frameElement;
  } catch {
    // another site's frame
  }
  if (!frame) return;
  if (!win.location.hash.includes("#doodl=")) win.history.replaceState(win.history.state, "", frame.src);

  const kept = new Map();
  const storage = {
    getItem: (/** @type {string} */ key) => kept.get(key) ?? null,
    setItem: (/** @type {string} */ key, /** @type {unknown} */ value) => void kept.set(key, String(value)),
    removeItem: (/** @type {string} */ key) => void kept.delete(key),
  };
  Object.defineProperty(win, "localStorage", { configurable: true, value: storage });

  const touch = (/** @type {string} */ query) => query.replace(/\(hover: ?none\)( and \(pointer: ?coarse\))?|\(pointer: ?coarse\)/g, "all");
  const media = win.matchMedia;
  win.matchMedia = (/** @type {string} */ query) => media.call(win, touch(query));
  const sheets = win.CSSStyleSheet.prototype;
  const replace = sheets.replaceSync;
  sheets.replaceSync = function (/** @type {string} */ css) {
    return replace.call(this, touch(css));
  };

  const style = win.document.createElement("style");
  style.textContent = "[data-strip]{display:none!important}";
  win.document.head.append(style);
  win.vaq = [["beforeSend", () => null]];
}
