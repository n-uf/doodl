/** Small pieces of the overlay's interface that more than one panel uses: action buttons with a shortcut hint, and key labels. */

import { el } from "./dom";

/** True on a Mac or an iPhone or iPad, where the shortcut modifier is ⌘ and keys are drawn as symbols. */
export function isApple(win: Window): boolean {
  return /Mac|iPhone|iPad/.test(win.navigator.platform);
}

/** A device with a finger and nothing finer (a phone, a tablet). A laptop with a touch screen has a mouse or a trackpad too, and is not one. It changes when a tablet gets a mouse. */
export const touchQuery = (win: Window): MediaQueryList | undefined => win.matchMedia?.("(hover: none) and (pointer: coarse)");
export const touchOnly = (win: Window): boolean => touchQuery(win)?.matches === true;

/** The window is phone-sized (the style sheet's narrow width), or the device has touch only: what is shown keeps to the little room there is. */
export const smallScreen = (win: Window): boolean => touchOnly(win) || win.matchMedia?.("(max-width: 600px)").matches === true;

const SYMBOLS: Record<string, string> = { alt: "⌥", option: "⌥", shift: "⇧", ctrl: "⌃", control: "⌃", meta: "⌘", cmd: "⌘", command: "⌘" };

/** A key combination such as "Alt+Shift+D" as a person reads it: `⌥⇧D` on a Mac, as written elsewhere. */
export function comboLabel(spec: string, apple: boolean): string {
  if (!apple) return spec;
  return spec
    .split("+")
    .map((part) => SYMBOLS[part.trim().toLowerCase()] ?? (part.length === 1 ? part.toUpperCase() : part))
    .join("");
}

/** A key combination as `aria-keyshortcuts` writes it ("Control", "Meta", "Alt"): what a screen reader announces. */
export const ariaKeys = (spec: string): string =>
  spec.replace(/\b(ctrl)\b/gi, "Control").replace(/\b(cmd|command)\b/gi, "Meta").replace(/\boption\b/gi, "Alt");

/** The key that leaves, for `aria-keyshortcuts`. */
export const ESCAPE_KEY = "Escape";

export interface ActionOptions {
  /** `primary` is the filled button on the right; `quiet` is the dismiss on the left; none is a plain button. */
  kind?: "primary" | "quiet";
  /** The shortcut, drawn small beside the label (hidden from a screen reader: `keys` says it). */
  hint?: string;
  /** The same shortcut for a screen reader (`aria-keyshortcuts`): "Escape", "Alt+Shift+D". */
  keys?: string;
  type?: "button" | "submit";
  /** Another class, to find the button by. */
  name?: string;
  onclick?: () => void;
}

/** A button of the overlay (Delete, Close, the dock's, the lists'): its label, and the shortcut it has, if any. */
export function action(doc: Document, label: string, { kind, hint, keys, type = "button", name, onclick }: ActionOptions = {}): HTMLButtonElement {
  const className = [kind, name].filter(Boolean).join(" ");
  const button = el<HTMLButtonElement>(doc, "button", { type, className, textContent: label });
  if (onclick) button.onclick = onclick;
  if (keys) button.setAttribute("aria-keyshortcuts", keys);
  if (hint) {
    const key = el<HTMLElement>(doc, "kbd", { textContent: hint });
    key.setAttribute("aria-hidden", "true");
    button.append(key);
  }
  return button;
}

/** What someone else is typing in a note now. */
export interface PeerDraft {
  text: string;
  author: string;
  /** `#rrggbb` */
  color: string;
}

/** A line in a note's box for what someone else is typing in that note. With nothing to show it takes no room, and it opens and closes smoothly. */
export function draftLine(doc: Document): { readonly element: HTMLElement; show(draft: PeerDraft | undefined): void } {
  const name = el<HTMLElement>(doc, "b");
  const words = el<HTMLElement>(doc, "span");
  name.dir = words.dir = "auto";
  const element = el<HTMLDivElement>(doc, "div", { className: "peer-draft" }, el(doc, "p", {}, name, words));
  return {
    element,
    show(draft) {
      element.classList.toggle("on", draft !== undefined);
      // (The words stay while the line closes.)
      if (!draft) return;
      element.style.setProperty("--peer", draft.color);
      name.textContent = draft.author;
      words.textContent = draft.text || "…";
    },
  };
}

const GAP = 8;

/**
 * Move a floating box (already placed with `placeNear`) sideways off `rect`, a panel or the standing bar it must not
 * cover, to the side where it fits inside the window (the nearer one when both do); it stays where it is when it does
 * not touch `rect`, or when neither side has room.
 */
export function clearOf(doc: Document, box: HTMLElement, rect: DOMRect | undefined): void {
  if (!rect || !rect.width) return;
  const win = doc.defaultView as Window;
  const vw = doc.documentElement.clientWidth || win.innerWidth;
  const b = box.getBoundingClientRect();
  if (!(b.left < rect.right && b.right > rect.left && b.top < rect.bottom && b.bottom > rect.top)) return;
  const ways = [rect.right + GAP, rect.left - GAP - b.width].filter((left) => left >= GAP && left + b.width <= vw - GAP);
  const best = ways.sort((x, y) => Math.abs(x - b.left) - Math.abs(y - b.left))[0];
  if (best !== undefined) box.style.left = `${best}px`;
}

/**
 * Put a floating box (`position: fixed`, already on the page, so its height is known) beside `rect` (viewport px):
 * below it, or above when there is no room, and always inside the window. With no rectangle, or an empty one at the
 * corner (a hidden badge), the box goes in the middle of the upper half of the window instead of the top-left.
 * `span`: the part of the window's height to keep to (all of it, unless said).
 */
export function placeNear(doc: Document, box: HTMLElement, rect: { x: number; y: number; width: number; height: number } | undefined, width: number, span?: Span): void {
  const win = doc.defaultView as Window;
  const vw = doc.documentElement.clientWidth || win.innerWidth;
  const vh = doc.documentElement.clientHeight || win.innerHeight;
  const height = box.offsetHeight;
  const [from, to] = span ?? [0, vh];
  const at = rect?.width ? rect : { x: (vw - width) / 2, y: vh / 3 - height / 2, width: 0, height: 0 };
  const below = at.y + at.height + GAP;
  const top = below + height <= to ? below : at.y - GAP - height;
  box.style.left = `${Math.max(GAP, Math.min(vw - width - GAP, at.x))}px`;
  box.style.top = `${Math.max(from + GAP, Math.min(to - height - GAP, top))}px`;
}

/** A part of the window's height: its top and its bottom (viewport px). */
export type Span = readonly [number, number];
