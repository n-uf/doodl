/**
 * The dock's menu: the ways to hand notes over (download the brief, copy a link, download the notes file), import,
 * delete all, and the switches for the keyboard shortcuts, their captions and dark mode. A `menu` with `menuitem`s (and `menuitemcheckbox`es);
 * ↑ ↓ Home End move through it, Enter and Space act, Esc (read by the overlay) closes it. The listener sits on the
 * menu itself, inside the overlay's shadow root, so it works with the shortcuts turned off.
 */

import { el } from "./dom";
import { icon } from "./icons";
import type { IconName } from "./icons";

export interface MenuItem {
  label: string;
  icon: IconName;
  /** A class to find the item by. */
  name: string;
  run(): void;
  /** A switch: its state. The item stays open when it is pressed. */
  checked?: boolean;
  /** Greyed out, with `note` saying why. */
  disabled?: boolean;
  note?: string;
  /** A tooltip. */
  title?: string;
  /** A divider is drawn above it. */
  separated?: boolean;
}

export interface Menu {
  /** Update a switch item after it changed. */
  setChecked(name: string, checked: boolean): void;
  /** Grey an item out (with `note` saying why) or bring it back, after what it depends on changed. */
  setDisabled(name: string, disabled: boolean, note?: string): void;
  destroy(): void;
}

export function openMenu(options: { doc: Document; root: ParentNode; label: string; items: readonly MenuItem[] }): Menu {
  const { doc } = options;
  const buttons = options.items.map((item) => {
    const button = el<HTMLButtonElement>(doc, "button", { type: "button", className: `item quiet ${item.name}` }, icon(doc, item.icon, 18), el(doc, "span", { textContent: item.label }));
    if (item.title) button.title = item.title;
    if (item.note) button.append(el(doc, "small", { className: "muted", textContent: item.note }));
    button.setAttribute("role", item.checked === undefined ? "menuitem" : "menuitemcheckbox");
    if (item.checked !== undefined) button.setAttribute("aria-checked", String(item.checked));
    if (item.disabled) button.setAttribute("aria-disabled", "true");
    if (item.separated) button.classList.add("sep");
    button.onclick = () => {
      if (button.getAttribute("aria-disabled") !== "true") item.run();
    };
    return button;
  });
  const menu = el<HTMLDivElement>(doc, "div", { className: "menu" }, ...buttons);
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", options.label);
  menu.addEventListener("keydown", (event) => {
    const at = buttons.indexOf((menu.getRootNode() as ShadowRoot).activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const target = buttons[(to + buttons.length) % buttons.length];
    target?.focus({ preventScroll: true });
    // (Not the page's scroll: the menu is fixed. The menu's own, when a low window makes it scroll.)
    target?.scrollIntoView?.({ block: "nearest" });
  });
  options.root.append(menu);
  buttons[0]?.focus({ preventScroll: true });
  return {
    setChecked(name, checked) {
      menu.querySelector(`.${name}`)?.setAttribute("aria-checked", String(checked));
    },
    setDisabled(name, disabled, note) {
      const item = menu.querySelector(`.${name}`);
      if (!item) return;
      if (disabled) item.setAttribute("aria-disabled", "true");
      else item.removeAttribute("aria-disabled");
      item.querySelector("small.muted")?.remove();
      if (disabled && note) item.append(el(doc, "small", { className: "muted", textContent: note }));
    },
    destroy: () => menu.remove(),
  };
}
