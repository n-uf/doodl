/**
 * The keys of a document: what every binding does with a key once it knows the key is
 * the document's. `bindSurfaceKeys` binds them to one canvas (the `createDoodl` facade);
 * `bindDocumentInput` (`input-binder.ts`) binds them to the root of a whole document,
 * with focus, gap clicks and the extended keys, and has the key and Escape tables in its
 * header. It is a file of its own so that the facade's bundle has none of the root's part.
 *
 * Internal: not exported from the package.
 *
 * @internal
 */

import {
  isKeyboardEventInScope,
  KeyboardDriver,
  type KeyboardCommand,
  type KeyboardDriverCallbacks,
} from "../drivers/keyboard-driver";
import { getPageViews, type PageView } from "../page-view";
import { documentKeepsHistory, type DocumentCore } from "./document-core";

export interface DocumentKeysOptions {
  /**
   * The surface for the editable-field rule (a focusable custom element that holds it is
   * not a hidden field), and the press target for the arbiter.
   */
  surface?: Element;
  /** Whether a key is this document's. Asked on every key down, before the command. */
  accept: (event: KeyboardEvent) => boolean;
  /**
   * Levels 4 and 5 of the Escape table: Escape with nothing running and no view-local mode
   * open. Returns whether it did something. Not given: nothing (level 5).
   */
  onIdleEscape?: () => boolean;
  /** Select all and the arrow nudge; not given: those keys are left to the page. */
  onExtendedCommand?: KeyboardDriverCallbacks["onExtendedCommand"];
}

/**
 * Bind a document's keys on develop's key driver. Returns the unbind function.
 *
 * @internal
 */
export function bindDocumentKeys(doc: DocumentCore, options: DocumentKeysOptions): () => void {
  // Whether the key the driver is working on is an auto-repeat (the key is held): a held
  // Delete never falls back to deleting the whole polygon out of vertex editing (the view's
  // `handleKey`). The driver asks `accept` first, on every key down, and calls `onCommand`
  // (which carries no event) right after.
  let keyRepeat = false;

  /** True while a view or the document has a gesture or preview running (Escape level 2). */
  const isBusy = (): boolean =>
    doc.gesture !== null || getPageViews(doc).some((view) => view.isBusy());

  /** The views a key is offered to: those of the active page (view-local work is on that page). */
  const keyViews = (): PageView[] =>
    getPageViews(doc).filter((view) => view.pageId === doc.activePageId);

  const escape = (): boolean => {
    // Level 2: a gesture or preview runs. The shapes go back and no step is made.
    if (isBusy()) {
      for (const view of getPageViews(doc)) if (view.isBusy()) view.cancel();
      doc.gesture?.cancel();
      return true;
    }
    // Level 3: a view-local mode is open (vertex editing): leave it.
    const modifiers = keyboard.getModifiers();
    for (const view of keyViews()) if (view.handleKey("Escape", modifiers)) return true;
    return options.onIdleEscape?.() ?? false;
  };

  /** Keys go to the views first (view-local work), then to the document. */
  const onCommand = (command: KeyboardCommand): boolean => {
    if (command === "escape") return escape();
    if (command === "delete") {
      if (doc.readOnly) return false;
      const modifiers = keyboard.getModifiers();
      for (const view of keyViews()) {
        if (view.handleKey("Delete", modifiers, keyRepeat)) return true;
      }
    }
    // (an open polygon's undo takes back its last point: the document asks its view)
    return doc.command(command);
  };

  const keyboard = new KeyboardDriver(
    { onCommand, onExtendedCommand: options.onExtendedCommand },
    {
      surface: options.surface,
      pressTarget: options.surface,
      accept: (event) => {
        keyRepeat = event.repeat;
        return options.accept(event);
      },
      isBusy,
      // a document made with `history: false` leaves the undo and redo keys to the host
      history: documentKeepsHistory(doc),
    }
  );
  return () => keyboard.destroy();
}

/**
 * Bind a document's keys to one canvas, with develop's surface rule: a key aimed at the
 * canvas, its container, the page itself or a shadow host that holds the canvas. A press on
 * the canvas marks the binding for the key arbiter. Escape never clears the selection, and
 * Ctrl/Cmd+A and the arrows stay the page's. What `bindDocumentInput` does with no root and
 * this `surface`.
 *
 * @internal
 */
export function bindSurfaceKeys(doc: DocumentCore, surface: Element): () => void {
  return bindDocumentKeys(doc, {
    surface,
    accept: (event) => isKeyboardEventInScope(event, surface),
  });
}
