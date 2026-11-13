/**
 * Input binder: one keyboard listener per document, and the root element
 * that holds all of its pages (focus and gap clicks).
 *
 * - Keys act while focus is inside the root (`keyTarget: "root"`, the default)
 *   and never while an editable field has focus. `keyTarget: "window"` keeps the
 *   single-canvas behaviour: keys anywhere on the page reach the document.
 * - A press anywhere in the root focuses it (without scrolling), so keys work
 *   right after clicking a page.
 * - A press in the root outside every page (the gap between pages, margins)
 *   clears the selection (Shift keeps it). Presses outside the root are not
 *   seen, so toolbars and side panels can act on the selection.
 *
 * Keys: Delete/Backspace delete the selection (a polygon vertex while editing
 * one); Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo; Escape cancels
 * the gesture, else clears the selection; with `extendedKeys`, Ctrl/Cmd+A
 * selects all marks of the active page and arrows nudge the selection (1 page
 * unit, 10 with Shift), both only when there is something to act on.
 */

import {
  KeyboardDriver,
  type ExtendedKeyboardCommand,
  type KeyboardCommand,
} from "../drivers/keyboard-driver";
import { getPageViews } from "../page-view";
import type { AnnotationDocument } from "./annotation-document";

export interface DocumentInputOptions {
  /** Where keys are heard: the root (default) or the whole window. */
  keyTarget?: "root" | "window";
  /**
   * Ctrl/Cmd+A select-all and arrow nudge. Default: on with `keyTarget: "root"`,
   * off with `"window"` (a window-wide listener would take these keys from the page).
   */
  extendedKeys?: boolean;
}

/** Elements whose presses belong to themselves, not to the document root. */
const INTERACTIVE =
  'input, textarea, select, button, a[href], [contenteditable]:not([contenteditable="false"])';

function isElement(node: unknown): node is Element {
  return typeof Element !== "undefined" && node instanceof Element;
}

/**
 * Bind keyboard, focus and gap clicks of a document. Returns the unbind
 * function. `root` may be null only with `keyTarget: "window"` (keys only).
 */
export function bindDocumentInput(
  doc: AnnotationDocument,
  root: HTMLElement | null,
  options: DocumentInputOptions = {}
): () => void {
  const keyTarget = options.keyTarget ?? "root";
  if (keyTarget === "root" && !root) {
    throw new Error("bindDocumentInput: a root element is required with keyTarget \"root\"");
  }
  const extendedKeys = options.extendedKeys ?? keyTarget === "root";

  let addedTabIndex = false;
  if (root && keyTarget === "root" && !root.hasAttribute("tabindex")) {
    root.tabIndex = 0;
    addedTabIndex = true;
  }

  const onCommand = (command: KeyboardCommand): void => {
    const modifiers = keyboard.getModifiers();
    switch (command) {
      case "undo":
        doc.command("undo");
        return;
      case "redo":
        doc.command("redo");
        return;
      case "delete":
        if (doc.readOnly) return;
        for (const view of getPageViews(doc)) {
          if (view.handleKey("Delete", modifiers)) return;
        }
        doc.command("delete");
        return;
      case "escape":
        if (!doc.gesture) {
          // no gesture: drop view-local modes (vertex editing) before clearing the selection
          for (const view of getPageViews(doc)) view.cancel();
        }
        doc.command("escape");
        return;
    }
  };

  const onExtendedCommand = (command: ExtendedKeyboardCommand): boolean =>
    command === "selectAll"
      ? doc.command("selectAll")
      : doc.command({ nudge: command.nudge });

  const keyboard = new KeyboardDriver(
    {
      onCommand,
      onExtendedCommand: extendedKeys ? onExtendedCommand : undefined,
    },
    { target: keyTarget === "window" ? window : (root as HTMLElement) }
  );

  const onPointerDown = (event: Event): void => {
    if (!root) return;
    const e = event as MouseEvent & { isPrimary?: boolean };
    if (e.isPrimary === false) return;
    const target = e.target;
    if (isElement(target) && target !== root && target.closest(INTERACTIVE)) return;
    const onPage =
      isElement(target) && getPageViews(doc).some((view) => view.containsTarget(target));
    if (!onPage && e.button === 0) doc.click({ kind: "gap" }, { shift: e.shiftKey });
    if (keyTarget === "root" && document.activeElement !== root) {
      root.focus({ preventScroll: true });
    }
  };
  root?.addEventListener("pointerdown", onPointerDown);

  return () => {
    keyboard.destroy();
    root?.removeEventListener("pointerdown", onPointerDown);
    if (addedTabIndex) root?.removeAttribute("tabindex");
  };
}
