/**
 * Elements of this page that someone else's browser named: is it here, can it be seen, and scroll to it. A selector is only
 * ever used to look for one element.
 */

/** The one element that matches, if there is one and only one. */
export function elementOf(selector: string): Element | undefined {
  try {
    const found = document.querySelectorAll(selector);
    return found.length === 1 ? found[0] : undefined;
  } catch {
    return undefined;
  }
}

/** Less than this share of it left by what is around it: it cannot be seen. (As in the overlay, which draws nothing there then.) */
const MIN_SHARE = 0.1;

/**
 * Can it be seen in the state the page is in? Not in a section that is closed, a tab that is not chosen, or a slide that is
 * not its turn. What only has to be scrolled to can be seen.
 */
export function isSeen(element: Element): boolean {
  if (element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true }) === false) return false;
  for (let up = element.parentElement?.closest("details:not([open])"); up; up = up.parentElement?.closest("details:not([open])")) {
    if (![...up.children].find(({ localName }) => localName === "summary")?.contains(element)) return false;
  }
  const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
  if (!width || !height) return false;
  const rest = { left, top, right, bottom };
  let { position } = getComputedStyle(element);
  for (let up = element.parentElement; up && up !== document.body && position !== "fixed"; up = up.parentElement) {
    const style = getComputedStyle(up);
    // (One that is positioned out of it is not cut by it.)
    if (position === "absolute" && style.position === "static") continue;
    position = style.position;
    const box = up.getBoundingClientRect();
    if (/hidden|clip/.test(style.overflowX)) [rest.left, rest.right] = [Math.max(rest.left, box.left), Math.min(rest.right, box.right)];
    if (/hidden|clip/.test(style.overflowY)) [rest.top, rest.bottom] = [Math.max(rest.top, box.top), Math.min(rest.bottom, box.bottom)];
  }
  return Math.max(0, rest.right - rest.left) * Math.max(0, rest.bottom - rest.top) >= width * height * MIN_SHARE;
}

/** Not the page's words: code, what someone typed, and what a screen reader is not told. */
const NO_WORDS = "script,style,template,noscript,input,textarea,select,[contenteditable]:not([contenteditable=false]),[aria-hidden=true]";

/** The first words that can be seen in an element, about `most` characters. Nothing for the page as a whole: its first words say nothing of the place. */
export function wordsIn(element: Element | undefined, most: number): string | undefined {
  if (!element || element === document.body || element === document.documentElement) return undefined;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let words = "";
  for (let left = 200; left > 0 && words.length < most && walker.nextNode(); left--) {
    const { data, parentElement } = walker.currentNode as Text;
    const line = data.slice(0, most * 4).replace(/\s+/g, " ").trim();
    if (line && parentElement && !parentElement.closest(NO_WORDS) && parentElement.checkVisibility?.() !== false) words += `${words && " "}${line}`;
  }
  return words.slice(0, most) || undefined;
}

/** (`instant`: `auto` is what the page's own style says, which may be smooth.) */
export const glide = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");

/** A place this near to the middle of the window (px) is there. */
const NEAR = 2;

/**
 * Bring what is `from` px under the middle of the window to the middle: in the panels the element is in first, then
 * the page. False: the element stays where it is in the window, so the page was not scrolled for it.
 */
export function scrollBring(element: Element, from: number): boolean {
  let left = from;
  const behavior = glide();
  const bring = (box: Element, target: Element | Window): void => {
    const go = Math.min(box.scrollHeight - box.clientHeight - box.scrollTop, Math.max(-box.scrollTop, left));
    if (Math.abs(go) < NEAR) return;
    left -= go;
    target.scrollTo({ top: box.scrollTop + go, behavior });
  };
  for (let up: Element | null = element; up && up !== document.body && up !== document.documentElement; up = up.parentElement) {
    const { overflowY, position } = getComputedStyle(up);
    if (up !== element && up.scrollHeight > up.clientHeight && /auto|scroll/.test(overflowY)) bring(up, up);
    if (position === "fixed" || position === "sticky") return false;
  }
  bring(document.scrollingElement ?? document.documentElement, window);
  return true;
}
