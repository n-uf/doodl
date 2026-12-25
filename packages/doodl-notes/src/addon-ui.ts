/**
 * The panel an add-on can open above the dock (see `addons.ts`), framed like the list of notes. The frame, the header,
 * Escape, the focus and the key guard are the overlay's; what is in it is the add-on's.
 */

import type { AddonPanelOptions } from "./addons";
import { guardKeys } from "./comment";
import { el } from "./dom";
import { closeButton, createDialogFrame } from "./ui";

export interface OpenPanel {
  destroy(): void;
  clamp(): void;
  contains(node: Node | null | undefined): boolean;
}

export function openAddonPanel(root: ParentNode, { title, content }: AddonPanelOptions, onClose: () => void): OpenPanel {
  const close = closeButton("close-panel", "Close", onClose);
  const box = el<HTMLDivElement>("div", { className: "panel" }, content);
  const { move, contains, destroy } = createDialogFrame({ box, label: title, grip: `Move: ${title}`, head: [title, close], frame: false });
  guardKeys(box);
  root.append(box);
  (content.querySelector<HTMLElement>("[data-focus]") ?? close).focus({ preventScroll: true });
  return { destroy, clamp: move.clamp, contains };
}
