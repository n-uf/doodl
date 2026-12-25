/** Small pieces of the overlay's interface that more than one panel uses: action buttons with a shortcut hint, and key labels. */

import { attrs, el } from "./dom";
import { SCREEN_MARGIN, clampTo, gripFor, movable, viewportSize } from "./drag";
import type { Movable, MovableOptions } from "./drag";
import { icon } from "./icons";

/** True on a Mac or an iPhone or iPad, where the shortcut modifier is ⌘ and keys are drawn as symbols. */
export function isApple(): boolean {
  return /Mac|iPhone|iPad/.test(window.navigator.platform);
}

/** A device with a finger and nothing finer (a phone, a tablet). A laptop with a touch screen has a mouse or a trackpad too, and is not one. It changes when a tablet gets a mouse. */
export const touchQuery = (): MediaQueryList | undefined => window.matchMedia?.("(hover: none) and (pointer: coarse)");
export const touchOnly = (): boolean => touchQuery()?.matches === true;

/** The window is phone-sized (the style sheet's narrow width), or the device has touch only: what is shown keeps to the little room there is. */
export const smallScreen = (): boolean => touchOnly() || window.matchMedia?.("(max-width: 600px)").matches === true;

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
export function action(label: string, { kind, hint, keys, type = "button", name, onclick }: ActionOptions = {}): HTMLButtonElement {
  const className = [kind, name].filter(Boolean).join(" ");
  const button = el<HTMLButtonElement>("button", { type, className, textContent: label });
  if (onclick) button.onclick = onclick;
  if (hint) button.append(attrs(el("kbd", { textContent: hint }), { "aria-hidden": "true" }));
  return keys ? attrs(button, { "aria-keyshortcuts": keys }) : button;
}

/** What someone else is typing in a note now. */
export interface PeerDraft {
  text: string;
  author: string;
  /** `#rrggbb` */
  color: string;
}

/** A line in a note's box for what someone else is typing in that note. With nothing to show it takes no room, and it opens and closes smoothly. */
export function draftLine(): { readonly element: HTMLElement; show(draft: PeerDraft | undefined): void } {
  const name = el<HTMLElement>("b");
  const words = el<HTMLElement>("span");
  name.dir = words.dir = "auto";
  const element = el<HTMLDivElement>("div", { className: "peer-draft" }, el("p", {}, name, words));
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

// ── Panels: the frame they share, and where a floating one goes ──

/** The × of a panel. `label` says what it closes. */
export const closeButton = (className: string, label: string, onclick: () => void): HTMLButtonElement =>
  attrs(el<HTMLButtonElement>("button", { type: "button", className: `quiet ${className}`, title: label, onclick }, icon("close", 16)), { "aria-label": label });

export interface DialogFrameOptions extends Pick<MovableOptions, "frame" | "moved"> {
  /** The panel, which gets the header as its first child. */
  box: HTMLElement;
  /** Its name for a screen reader. */
  label: string;
  /** What its grip does ("Move this box"). */
  grip: string;
  /** What the header has after the grip. */
  head: readonly (Node | string)[];
}

export interface DialogFrame {
  readonly head: HTMLDivElement;
  readonly move: Movable;
  /** Is this node (an element of the shadow root, such as the focused one) in the panel? */
  contains(node: Node | null | undefined): boolean;
  /** Take the panel off the page; a drag of it that is on is cancelled. */
  destroy(): void;
}

/** What makes an element a panel of the overlay: a name, and a header with a grip, that the person moves it by. */
export function createDialogFrame({ box, label, grip: says, head: parts, ...moving }: DialogFrameOptions): DialogFrame {
  const grip = gripFor(says);
  const head = el<HTMLDivElement>("div", { className: "head" }, grip);
  head.append(...parts);
  box.prepend(head);
  // (A form with a name is a landmark by itself.)
  attrs(box, { role: box.localName === "form" ? null : "dialog", "aria-label": label });
  const move = movable(box, { grip, handles: [head], ...moving });
  return {
    head,
    move,
    contains: (node) => (node ? box.contains(node) : false),
    destroy() {
      move.destroy();
      box.remove();
    },
  };
}

/** A part of the window's height: its top and its bottom (viewport px). */
export type Span = readonly [number, number];
/** The space between a floating box and what it is beside, or the window's edge. */
const GAP = SCREEN_MARGIN;

/** Put a floating box (`position: fixed`, `width` px wide) at (left, top), kept inside the window, and in the part `span` of its height. */
export function putBox(box: HTMLElement, left: number, top: number, width: number, span?: Span): void {
  const { width: vw, height: vh } = viewportSize();
  const [from, to] = span ?? [0, vh];
  box.style.left = `${clampTo(left, GAP, vw - width - GAP)}px`;
  box.style.top = `${clampTo(top, from + GAP, to - box.offsetHeight - GAP)}px`;
}

/**
 * Put a floating box (already on the page, so its height is known) beside `rect` (viewport px):
 * below it, or above when there is no room, and always inside the window. With no rectangle, or an empty one at the
 * corner (a hidden badge), the box goes in the middle of the upper half of the window instead of the top-left.
 * `span`: the part of the window's height to keep to (all of it, unless said).
 */
export function placeNear(box: HTMLElement, rect: { x: number; y: number; width: number; height: number } | undefined, width: number, span?: Span): void {
  const { width: vw, height: vh } = viewportSize();
  const height = box.offsetHeight;
  const at = rect?.width ? rect : { x: (vw - width) / 2, y: vh / 3 - height / 2, width: 0, height: 0 };
  const below = at.y + at.height + GAP;
  putBox(box, at.x, below + height <= (span?.[1] ?? vh) ? below : at.y - GAP - height, width, span);
}

export interface AvoidOptions {
  /** Moves the box to this place (viewport px; `from` is where it is). */
  to(left: number, top: number, from: DOMRect): void;
  /** Places to try first, in this order: the first one that is clear of the rectangle is taken. */
  first?: readonly (readonly [number, number])[];
  /** Above and below the rectangle too, not only to its right and its left. */
  upDown?: boolean;
  /**
   * Take the first side that has room (right, left, above, below), and below when none has. Otherwise the nearest one that
   * has room is taken, and the box stays where it is when there is none.
   */
  inOrder?: boolean;
}

/** Move a floating box off `rect`, a panel or the standing bar that it must not cover. It stays where it is when it does not. */
export function avoidRect(box: HTMLElement, rect: DOMRect | undefined, { to, first = [], upDown = false, inOrder = false }: AvoidOptions): void {
  if (!rect?.width) return;
  const covers = (): boolean => {
    const b = box.getBoundingClientRect();
    return b.left < rect.right && b.right > rect.left && b.top < rect.bottom && b.bottom > rect.top;
  };
  if (!covers()) return;
  const from = box.getBoundingClientRect();
  for (const [left, top] of first) {
    to(left, top, from);
    if (!covers()) return;
  }
  const { width, height } = viewportSize();
  const ways = [
    ...[rect.right + GAP, rect.left - GAP - from.width].map((left) => ({ left, top: from.top, fits: left >= GAP && left + from.width <= width - GAP })),
    ...(upDown ? [rect.top - GAP - from.height, rect.bottom + GAP] : []).map((top) => ({ left: from.left, top, fits: top >= GAP && top + from.height <= height - GAP })),
  ];
  const free = ways.filter(({ fits }) => fits);
  const far = ({ left, top }: { left: number; top: number }): number => Math.abs(left - from.left) + Math.abs(top - from.top);
  const way = inOrder ? (free[0] ?? ways.at(-1)) : free.sort((a, b) => far(a) - far(b))[0];
  if (way) to(way.left, way.top, from);
}
