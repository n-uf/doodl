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
  /** `primary` is the filled button on the right; `quiet` is the dismiss on the left. */
  kind: "primary" | "quiet";
  /** The shortcut, drawn small beside the label. */
  hint?: string;
  type?: "button" | "submit";
  /** Another class, to find the button by. */
  name?: string;
  onclick?: () => void;
}

/** A button of a box (Cancel/Save, Close/Edit): its label, and the shortcut it has, if any. */
export function action(doc: Document, label: string, { kind, hint, type = "button", name, onclick }: ActionOptions): HTMLButtonElement {
  const button = el<HTMLButtonElement>(doc, "button", { type, className: name ? `${kind} ${name}` : kind, textContent: label });
  if (onclick) button.onclick = onclick;
  if (hint) {
    const key = el<HTMLElement>(doc, "kbd", { textContent: hint });
    key.setAttribute("aria-hidden", "true");
    button.append(key);
    button.title = `${label} (${hint})`;
  }
  return button;
}
