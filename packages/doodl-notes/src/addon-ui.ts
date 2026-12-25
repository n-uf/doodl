/**
 * The panel an add-on can open above the dock (see `addons.ts`), framed like the list of notes. The frame, the header,
 * Escape, the focus and the key guard are the overlay's; what is in it is the add-on's.
 */

import type { AddonPanelOptions } from "./addons";
import { guardKeys } from "./comment";
import { el } from "./dom";
import { gripFor, movable } from "./drag";
import { icon } from "./icons";

export interface OpenPanel {
  destroy(): void;
  clamp(): void;
  contains(node: Node | null | undefined): boolean;
}

export function openAddonPanel(root: ParentNode, { title, content }: AddonPanelOptions, onClose: () => void): OpenPanel {
  const grip = gripFor(`Move: ${title}`);
  const close = el<HTMLButtonElement>("button", { type: "button", className: "quiet close-panel", title: "Close", onclick: onClose }, icon("close", 16));
  close.setAttribute("aria-label", "Close");
  const head = el<HTMLDivElement>("div", { className: "head" }, grip, document.createTextNode(title), close);
  const panel = el<HTMLDivElement>("div", { className: "panel" }, head, content);
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", title);
  guardKeys(panel);
  root.append(panel);
  const move = movable(panel, { grip, handles: [head], frame: false });
  (content.querySelector<HTMLElement>("[data-focus]") ?? close).focus({ preventScroll: true });
  return {
    destroy() {
      move.destroy();
      panel.remove();
    },
    clamp: move.clamp,
    contains: (node) => (node ? panel.contains(node) : false),
  };
}
