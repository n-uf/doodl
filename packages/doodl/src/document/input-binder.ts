/**
 * Input binder: one keyboard listener per document, and the root element
 * that holds all of its pages (focus and gap clicks).
 *
 * - Keys act while focus is inside the root (`keyTarget: "root"`, the default)
 *   and never while an editable field has focus. With nothing focused (BODY),
 *   keys also act when the last press was inside the root; a press outside, or
 *   focus in a control outside the root, keeps them away. After a press outside
 *   the root (or in an `outside` part) keys stay away until the next press
 *   inside, or keyboard focus entering the root, even if focus is still on the
 *   root because the pressed part cannot take focus. `keyTarget: "window"`
 *   keeps the single-canvas behaviour: keys anywhere on the page reach the document.
 * - A press anywhere in the root focuses it (without scrolling), so keys work
 *   right after clicking a page. The press is heard in the capture phase, so a
 *   page view that stops it still leaves focus in the root.
 * - `outside` (a selector) marks parts of the root that are not the document's,
 *   such as a side panel in a root that wraps the whole viewer: presses and
 *   keys there are treated as outside the root (`keyTarget: "root"`).
 * - A press in the root outside every page (the gap between pages, margins)
 *   clears the selection (Shift keeps it). Presses outside the root are not
 *   seen, so toolbars and side panels can act on the selection. `gapArea` (a
 *   selector) narrows that to a part of the root, for a root that also holds
 *   toolbars: other presses in the root keep the selection.
 *
 * Keys: Delete/Backspace delete the selection (a polygon vertex while editing
 * one); Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo; Escape cancels
 * the gesture, else clears the selection; with `extendedKeys`, Ctrl/Cmd+A
 * selects all marks of the active page and arrows nudge the selection (1 page
 * unit, 10 with Shift), both only when there is something to act on. A document
 * made with `history: false` keeps no undo: its undo and redo keys are left
 * alone (not prevented, not stopped), so they reach the host.
 */

import {
  KeyboardDriver,
  type ExtendedKeyboardCommand,
  type KeyboardCommand,
} from "../drivers/keyboard-driver";
import { getPageViews } from "../page-view";
import { documentKeepsHistory, type AnnotationDocument } from "./annotation-document";

export interface DocumentInputOptions {
  /** Where keys are heard: the root (default) or the whole window. */
  keyTarget?: "root" | "window";
  /**
   * Ctrl/Cmd+A select-all and arrow nudge. Default: on with `keyTarget: "root"`,
   * off with `"window"` (a window-wide listener would take these keys from the page).
   */
  extendedKeys?: boolean;
  /**
   * CSS selector for parts of the root that do not belong to the document, such
   * as a side panel inside a root that wraps the whole viewer. A press inside a
   * match (`target.closest(outside)`, a match within the root) acts as a press
   * outside the root: it keeps the selection, clears no gap and does not focus
   * the root. Keys while focus is inside a match are ignored.
   */
  outside?: string;
  /**
   * CSS selector for the part of the root where a press outside every page is a
   * gap click (clears the selection). With it set, a press counts as a gap click
   * only inside a match (`target.closest(gapArea)`, a match within the root);
   * any other press in the root, such as on a toolbar background, keeps the
   * selection and still focuses the root (unless it is in `outside`). Default:
   * the whole root.
   */
  gapArea?: string;
}

/** Elements whose presses belong to themselves, not to the document root. */
const INTERACTIVE =
  'input, textarea, select, button, a[href], [contenteditable]:not([contenteditable="false"])';

function isElement(node: unknown): node is Element {
  return typeof Element !== "undefined" && node instanceof Element;
}

function isNode(node: unknown): node is Node {
  return typeof Node !== "undefined" && node instanceof Node;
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

  const outsideSelector = options.outside;
  /** In the root, but in a part that is not the document's (`options.outside`). */
  const inOutsidePart = (target: unknown): boolean => {
    if (!outsideSelector || !root || !isElement(target)) return false;
    const part = target.closest(outsideSelector);
    return part !== null && part !== root && root.contains(part);
  };
  const gapAreaSelector = options.gapArea;
  /** Where a press outside every page counts as a gap click. */
  const inGapArea = (target: unknown): boolean => {
    if (!gapAreaSelector) return true;
    if (!root || !isElement(target)) return false;
    const area = target.closest(gapAreaSelector);
    return area !== null && root.contains(area);
  };
  /** Inside the root and not in an outside part. */
  const inDocumentPart = (target: unknown): boolean =>
    isNode(target) && (root as HTMLElement).contains(target) && !inOutsidePart(target);

  // Where the last primary press, or else the last keyboard focus move, landed:
  // in the document's part of the root, or outside it (outside the root, or in an
  // `outside` part). Null until one happened.
  //  - After an outside one, keys are ignored until the next press in the
  //    document's part or a keyboard focus into it, even while focus is still on
  //    the root (a click on a non-focusable panel leaves it there).
  //  - With nothing focused (BODY: a press on a part that cannot take focus, or a
  //    control that drops it), keys act only after an inside one.
  let lastPlace: "inside" | "outside" | null = null;
  // A press is under way (pointerdown until pointerup): focus moves in it come
  // from the press, not from the keyboard.
  let pressing = false;

  /** Keys with `keyTarget: "root"`: from inside the root, or with nothing focused after a press inside. */
  const acceptKey = (event: KeyboardEvent): boolean => {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) {
      return lastPlace === "inside";
    }
    return lastPlace !== "outside" && inDocumentPart(event.target);
  };

  // A document made with `history: false` leaves the undo and redo keys to the host.
  const history = documentKeepsHistory(doc);
  const keyboard = new KeyboardDriver(
    {
      onCommand,
      onExtendedCommand: extendedKeys ? onExtendedCommand : undefined,
    },
    keyTarget === "window"
      ? { target: window, history }
      : { target: document, accept: acceptKey, history }
  );

  /** Tracks where the last press landed, whether or not it reached the root. */
  const onAnyPointerDown = (event: Event): void => {
    const e = event as MouseEvent & { isPrimary?: boolean };
    if (e.isPrimary === false) return;
    pressing = true;
    lastPlace = inDocumentPart(e.target) ? "inside" : "outside";
  };
  const onPressEnd = (): void => {
    pressing = false;
  };
  /** Focus that moves without a press (Tab, a script) re-evaluates where keys belong. */
  const onFocusIn = (event: Event): void => {
    if (pressing) return;
    lastPlace = inDocumentPart(event.target) ? "inside" : "outside";
  };

  // Capture phase: a page view that stops the press (or captures the pointer)
  // must not keep the root from taking focus.
  const onPointerDown = (event: Event): void => {
    if (!root) return;
    const e = event as MouseEvent & { isPrimary?: boolean };
    if (e.isPrimary === false) return;
    const target = e.target;
    if (inOutsidePart(target)) return;
    if (isElement(target) && target !== root && target.closest(INTERACTIVE)) return;
    const onPage =
      isElement(target) && getPageViews(doc).some((view) => view.containsTarget(target));
    if (!onPage && e.button === 0 && inGapArea(target)) doc.click({ kind: "gap" }, { shift: e.shiftKey });
    if (keyTarget === "root" && document.activeElement !== root) {
      root.focus({ preventScroll: true });
    }
  };
  if (keyTarget === "root") {
    document.addEventListener("pointerdown", onAnyPointerDown, true);
    document.addEventListener("pointerup", onPressEnd, true);
    document.addEventListener("pointercancel", onPressEnd, true);
    document.addEventListener("focusin", onFocusIn, true);
  }
  root?.addEventListener("pointerdown", onPointerDown, true);

  return () => {
    keyboard.destroy();
    document.removeEventListener("pointerdown", onAnyPointerDown, true);
    document.removeEventListener("pointerup", onPressEnd, true);
    document.removeEventListener("pointercancel", onPressEnd, true);
    document.removeEventListener("focusin", onFocusIn, true);
    root?.removeEventListener("pointerdown", onPointerDown, true);
    if (addedTabIndex) root?.removeAttribute("tabindex");
  };
}
