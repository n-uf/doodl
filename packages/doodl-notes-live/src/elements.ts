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

// ── Can it be seen? The rules are those of the overlay, which draws nothing where they say no (`visibility.ts` of doodl-notes): change both. ──

type Edges = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

/** Less than this share of it left by what is around it: it cannot be seen. */
const MIN_SHARE = 0.1;
/** A panel that is not higher or wider than this (px) shows nothing. */
const CLOSED_SIZE = 4;
/** (Larger than any page, and finite: it has an area.) */
const ALL: Edges = { left: -1e7, top: -1e7, right: 1e7, bottom: 1e7 };
/** Both the names of the options now, and those of the first browsers that had them. */
const TO_THE_EYE = { opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true };

const areaOf = ({ left, top, right, bottom }: Edges): number => Math.max(0, right - left) * Math.max(0, bottom - top);
const meet = (a: Edges, b: Edges): Edges => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });

/** The part of `box` that a `clip-path` leaves: known for `inset()` and for a circle of no size, else all of it. */
function clippedBox({ left, top, right, bottom }: Edges, clipPath: string): Edges {
  if (/^(circle|ellipse)\(0(px|%)?[\s)]/.test(clipPath)) return { left, top, right: left, bottom };
  const sides = /^inset\(([^)]*?)(?:\s+round\b.*)?\)/.exec(clipPath)?.[1]?.trim().split(/\s+/);
  if (!sides) return { left, top, right, bottom };
  const [up = "0", end = up, down = up, start = end] = sides;
  const px = (side: string, size: number): number => (side.endsWith("%") ? (parseFloat(side) / 100) * size : parseFloat(side)) || 0;
  const [width, height] = [right - left, bottom - top];
  return { left: left + px(start, width), top: top + px(up, height), right: right - px(end, width), bottom: bottom - px(down, height) };
}

/**
 * Can it be seen in the state the page is in? Not in a section that is closed, a tab that is not chosen, or a slide that is
 * not its turn. What only has to be scrolled to can be seen.
 */
export function isSeen(element: Element): boolean {
  if (element.checkVisibility?.(TO_THE_EYE) === false) return false;
  for (let up = element.parentElement?.closest("details:not([open])"); up; up = up.parentElement?.closest("details:not([open])")) {
    if (![...up.children].find(({ localName }) => localName === "summary")?.contains(element)) return false;
  }
  let now: Edges = element.getBoundingClientRect();
  let whole = areaOf(now);
  /** How the element, or the ancestor that holds it, is positioned. */
  let { position } = getComputedStyle(element);
  for (let up = element.parentElement; whole > 0 && up && up !== document.body && up !== document.documentElement; up = up.parentElement) {
    const { position: its, transform, display, overflowX, overflowY, clipPath } = getComputedStyle(up);
    // (One that is positioned out of it is not cut by it. A transform makes it the one that fixed and absolute ones inside it are placed in.)
    const isOut = (position === "fixed" || position === "absolute") && (transform || "none") === "none" && !(position === "absolute" && its && its !== "static");
    if (isOut) continue;
    position = its;
    // (Neither of these has a box to cut with.)
    if (display === "inline" || display === "contents") continue;
    const box = up.getBoundingClientRect();
    let cut = clipPath && clipPath !== "none" ? clippedBox(box, clipPath) : ALL;
    if (overflowX && overflowX !== "visible") cut = meet(cut, { ...ALL, left: box.left, right: box.right });
    if (overflowY && overflowY !== "visible") cut = meet(cut, { ...ALL, top: box.top, bottom: box.bottom });
    if (/auto|scroll/.test(overflowX + overflowY)) {
      // What is scrolled away can be scrolled back: from here on it is the panel that has to be seen. (One that is a few px high is closed.)
      now = meet(cut, ALL);
      whole = Math.min(now.right - now.left, now.bottom - now.top) > CLOSED_SIZE ? areaOf(now) : 0;
    } else now = meet(now, cut);
    if (areaOf(now) < whole * MIN_SHARE) return false;
  }
  return whole > 0;
}

/** Not the page's words: code, what someone typed, and what a screen reader is not told. */
const NO_WORDS = "script,style,template,noscript,input,textarea,select,[contenteditable]:not([contenteditable=false]),[aria-hidden=true]";

/**
 * The first words that can be seen in an element, about `most` characters. Nothing for the page as a whole: its first words say
 * nothing of the place. Nothing either while all of the page is a field to type in (`designMode`).
 */
export function wordsIn(element: Element | undefined, most: number): string | undefined {
  if (!element || element === document.body || element === document.documentElement || document.designMode === "on") return undefined;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let words = "";
  for (let left = 200; left > 0 && words.length < most && walker.nextNode(); left--) {
    const { data, parentElement } = walker.currentNode as Text;
    const line = data.slice(0, most * 4).replace(/\s+/g, " ").trim();
    if (line && parentElement && !parentElement.closest(NO_WORDS) && parentElement.checkVisibility?.(TO_THE_EYE) !== false) words += `${words && " "}${line}`;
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
