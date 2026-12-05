/** Small pieces of the overlay's interface that more than one panel uses: action buttons with a shortcut hint, and key labels. */

import { el } from "./dom";

/** True on a Mac or an iPhone or iPad, where the shortcut modifier is ⌘ and keys are drawn as symbols. */
export function isApple(win: Window): boolean {
  const nav = win.navigator as Navigator & { userAgentData?: { platform?: string } };
  return /Mac|iPhone|iPad/.test(nav.userAgentData?.platform ?? nav.platform ?? "");
}

const SYMBOLS: Record<string, string> = { alt: "⌥", option: "⌥", shift: "⇧", ctrl: "⌃", control: "⌃", meta: "⌘", cmd: "⌘", command: "⌘" };

/** A key combination such as "Alt+Shift+D" as a person reads it: `⌥⇧D` on a Mac, as written elsewhere. */
export function comboLabel(spec: string, apple: boolean): string {
  if (!apple) return spec;
  return spec
    .split("+")
    .map((part) => SYMBOLS[part.trim().toLowerCase()] ?? (part.length === 1 ? part.toUpperCase() : part))
    .join("");
}

/** Ctrl+Enter, the key that sends a comment (⌘↵ on a Mac). */
export const sendLabel = (apple: boolean): string => (apple ? "⌘↵" : "Ctrl+Enter");

export interface ActionOptions {
  /** `primary` is the filled button on the right; `quiet` is the dismiss on the left; none is a plain button. */
  kind?: "primary" | "quiet";
  /** The shortcut, drawn small beside the label. */
  hint?: string;
  type?: "button" | "submit";
  /** Another class, to find the button by. */
  name?: string;
  onclick?: () => void;
}

/** A button of the overlay (Cancel/Save, Close/Edit, the dock's): its label, and the shortcut it has, if any. */
export function action(doc: Document, label: string, { kind, hint, type = "button", name, onclick }: ActionOptions = {}): HTMLButtonElement {
  const className = [kind, name].filter(Boolean).join(" ");
  const button = el<HTMLButtonElement>(doc, "button", { type, className, textContent: label });
  if (onclick) button.onclick = onclick;
  if (hint) {
    const key = el<HTMLElement>(doc, "kbd", { textContent: hint });
    key.setAttribute("aria-hidden", "true");
    button.append(key);
    button.title = `${label} (${hint})`;
  }
  return button;
}

const GAP = 8;

/**
 * Put a floating box (`position: fixed`, already on the page, so its height is known) beside `rect` (viewport px):
 * below it, or above when there is no room, and always inside the window. With no rectangle, or an empty one at the
 * corner (a hidden badge), the box goes in the middle of the upper half of the window instead of the top-left.
 */
export function placeNear(doc: Document, box: HTMLElement, rect: { x: number; y: number; width: number; height: number } | undefined, width: number): void {
  const win = doc.defaultView as Window;
  const vw = doc.documentElement.clientWidth || win.innerWidth;
  const vh = doc.documentElement.clientHeight || win.innerHeight;
  const height = box.offsetHeight;
  const known = rect && (rect.width > 0 || rect.height > 0 || rect.x > 0 || rect.y > 0);
  const at = known ? rect : { x: (vw - width) / 2, y: vh / 3 - height / 2, width: 0, height: 0 };
  const below = at.y + at.height + GAP;
  const top = below + height <= vh ? below : at.y - GAP - height;
  box.style.left = `${Math.max(GAP, Math.min(vw - width - GAP, at.x))}px`;
  box.style.top = `${Math.max(GAP, Math.min(vh - height - GAP, top))}px`;
}
