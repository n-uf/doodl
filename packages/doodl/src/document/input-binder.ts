/**
 * Input binder: the one key binding of a document, and the root element that
 * holds all of its pages (focus and gap clicks). Engine stage 5; ruling
 * section 3 (keys and Escape).
 *
 * The binding is made on develop's key driver (stage 3): the driver owns the
 * editable-field rule, the key matcher, `history: false` and the arbiter (the
 * binder passes the root as `pressTarget`, so a press anywhere on the root
 * marks this binding as the most recently pressed). Views listen to no keys.
 * The binder offers a key to the views first, for view-local work (deleting a
 * polygon vertex, leaving vertex editing), then runs the document command.
 *
 * - `scope: "root"` (the default when bound to a root): keys act while focus is
 *   inside the root and outside any `outside` part, and never while an editable
 *   field has focus. With nothing focused (BODY), keys act only when the last
 *   press was inside the root. After a press outside the root (or in an
 *   `outside` part) keys stay away until the next press inside, or keyboard
 *   focus entering the root, even if focus is still on the root because the
 *   pressed part cannot take focus. The root takes focus on a press (without
 *   scrolling), also when a page view stops the press: it is heard in the
 *   capture phase.
 * - `scope: "surface"` (the default with no root): develop's rule, applied to
 *   the canvases of the document's views: a key aimed at a canvas, its
 *   container, the page itself (window, document, body, html) or a shadow host
 *   that holds a canvas. With the `surface` option (the facade's canvas) the
 *   rule is develop's, for that one element: it is the driver's `surface` and
 *   `pressTarget` (a press on the surface, not its container, marks the binding;
 *   a closed shadow host that holds it is not a hidden field). A root, when given,
 *   counts too (its own content). The root takes no focus and gets no `tabindex`.
 * - The root may sit in an open shadow tree (a component's template). Membership of a
 *   press, a focus move or a key is read from the event's composed path (the root is on
 *   it), and focus from the root's own tree, because the document sees only the host.
 * - `outside` (a selector) marks parts of the root that are not the document's,
 *   such as a side panel in a root that wraps the whole viewer: presses and keys
 *   there are treated as outside the root.
 * - A press in the root outside every page (the gap between pages, margins)
 *   clears the selection (Shift keeps it). Presses outside the root are not
 *   seen, so toolbars and side panels can act on the selection. `gapArea` (a
 *   selector) narrows that to a part of the root, for a root that also holds
 *   toolbars: other presses in the root keep the selection.
 *
 * Keys: Delete/Backspace delete the selection (a polygon vertex while editing
 * one); Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo; with
 * `extendedKeys`, Ctrl/Cmd+A selects all marks of the active page and arrows
 * nudge the selection (1 page unit, 10 with Shift), both only when there is
 * something to act on. A key's default is prevented only when its command acted
 * (the driver's boolean `onCommand`); doodl never stops propagation. A document
 * made with `history: false` keeps no undo: its undo and redo keys are left
 * alone, so they reach the host.
 *
 * Escape, from the top level down; the first level that applies wins:
 * 1. focus in an editable field: nothing, the key is the field's (the driver);
 * 2. a gesture or preview runs (a press, a drag, a polygon under way, a
 *    text-selection drag): it is cancelled wherever focus is, the shapes go
 *    back and no step is made; the key's default is prevented;
 * 3. a view-local mode is open (vertex editing): it is left; prevented;
 * 4. nothing runs, the selection is not empty, and the binding clears the
 *    selection on Escape (default: `scope: "root"`, with the key's target
 *    inside the root, not the body fallback): the selection is cleared;
 *    prevented;
 * 5. under `scope: "surface"`, nothing: Escape never clears the selection, so
 *    the host's own Escape (closing a panel) works; untouched;
 * 6. otherwise nothing; untouched.
 * `escapeClearsSelection` overrides the default of levels 4 and 5.
 *
 * Internal: not exported from the package (the `createDoodl` bundle does not
 * import it before the swap, stage 6).
 *
 * @internal
 */

import {
  isKeyboardEventInScope,
  KeyboardDriver,
  type ExtendedKeyboardCommand,
  type KeyboardCommand,
} from "../drivers/keyboard-driver";
import { getPageViews, type PageView } from "../page-view";
import { documentKeepsHistory, type AnnotationDocument } from "./annotation-document";

export interface DocumentInputOptions {
  /**
   * Where keys are heard. `"root"` (the default when bound to a root): while
   * focus is inside the root. `"surface"` (the default with no root): develop's
   * rule, on the canvases of the document's views (see the file header).
   */
  scope?: "root" | "surface";
  /**
   * The drawing surface (a canvas) of a binding with no root: develop's key rule
   * for that element, and the element whose press marks the binding for the key
   * arbiter. Without it (and without a root) a binding is not in the arbiter and
   * its editable-field rule has no surface to exempt. With a root, the root is the
   * driver's surface and press target, and this only adds its own scope.
   *
   * @internal
   */
  surface?: Element;
  /**
   * Ctrl/Cmd+A select-all and arrow nudge. Default: on with `scope: "root"`, off
   * with `"surface"` (a page-wide listener would take these keys from the page).
   */
  extendedKeys?: boolean;
  /**
   * Whether Escape with nothing running clears the selection (levels 4 and 5 of
   * the Escape table). Default: `true` with `scope: "root"`, `false` with
   * `"surface"`. With `scope: "root"` a clear still needs the key's target inside
   * the root.
   */
  escapeClearsSelection?: boolean;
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

function isShadowRoot(node: unknown): node is ShadowRoot {
  return typeof ShadowRoot !== "undefined" && node instanceof ShadowRoot;
}

/**
 * Bind keyboard, focus and gap clicks of a document. Returns the unbind
 * function. `root` may be null only with `scope: "surface"` (keys only).
 *
 * @internal
 */
export function bindDocumentInput(
  doc: AnnotationDocument,
  root: HTMLElement | null,
  options: DocumentInputOptions = {}
): () => void {
  const scope = options.scope ?? (root ? "root" : "surface");
  if (scope === "root" && !root) {
    throw new Error('bindDocumentInput: a root element is required with scope "root"');
  }
  const rootScope = scope === "root";
  const extendedKeys = options.extendedKeys ?? rootScope;
  const escapeClears = options.escapeClearsSelection ?? rootScope;

  let addedTabIndex = false;
  if (root && rootScope && !root.hasAttribute("tabindex")) {
    root.tabIndex = 0;
    addedTabIndex = true;
  }

  // Membership is read from the event's composed path, never from `event.target`: a
  // listener on the document sees an event from inside a shadow tree retargeted to its
  // host, so a root that sits in a shadow tree (a component's own template) would
  // always look "outside". The entries of the path before the root are the target and
  // its ancestors up to the root, through every open shadow boundary on the way.
  /** The path from the event's target up to and including the root; null when the root is not on it. */
  const pathToRoot = (event: Event): EventTarget[] | null => {
    if (!root) return null;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    const at = path.indexOf(root);
    return at < 0 ? null : path.slice(0, at + 1);
  };
  const outsideSelector = options.outside;
  /** In the root, but in a part that is not the document's (`options.outside`). */
  const inOutsidePart = (event: Event): boolean => {
    const path = outsideSelector ? pathToRoot(event) : null;
    // (the root itself is not a part of itself)
    return path !== null && path.slice(0, -1).some((n) => isElement(n) && n.matches(outsideSelector!));
  };
  const gapAreaSelector = options.gapArea;
  /** Where a press outside every page counts as a gap click. */
  const inGapArea = (event: Event): boolean => {
    if (!gapAreaSelector) return true;
    const path = pathToRoot(event);
    return path !== null && path.some((n) => isElement(n) && n.matches(gapAreaSelector));
  };
  /** Inside the root and not in an outside part. */
  const inDocumentPart = (event: Event): boolean => pathToRoot(event) !== null && !inOutsidePart(event);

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
  /** The shadow tree the root sits in, when it does (read at bind time). */
  const shadowTree: ShadowRoot | null = (() => {
    const tree = root?.getRootNode();
    return isShadowRoot(tree) ? tree : null;
  })();

  /**
   * The focused element as seen from the root's own tree: `document.activeElement`, or, for
   * a root in a shadow tree, that tree's `activeElement` (the document only sees the host).
   * Null when nothing is focused there: the host itself having focus counts as nothing.
   */
  const focusedAtRoot = (): Element | null => {
    const tree = root?.getRootNode();
    if (isShadowRoot(tree)) {
      const inside = tree.activeElement;
      if (inside) return inside;
      return document.activeElement === tree.host ? null : document.activeElement;
    }
    return document.activeElement;
  };

  /** `scope: "root"`: from inside the root, or with nothing focused after a press inside. */
  const acceptInRoot = (event: KeyboardEvent): boolean => {
    const active = focusedAtRoot();
    if (!active || active === document.body || active === document.documentElement) {
      return lastPlace === "inside";
    }
    return lastPlace !== "outside" && inDocumentPart(event);
  };

  /**
   * `scope: "surface"`: develop's rule for the `surface` option when given, else for each
   * canvas of the document; and the root's own content.
   */
  const acceptOnSurface = (event: KeyboardEvent): boolean => {
    if (inDocumentPart(event)) return true;
    if (options.surface) return isKeyboardEventInScope(event, options.surface);
    const views = getPageViews(doc);
    // with no view yet only the page itself counts
    if (views.length === 0) return isKeyboardEventInScope(event, document.body);
    return views.some((view) => isKeyboardEventInScope(event, view.canvas));
  };

  // The event the driver is working on. The driver asks `accept` first, on every
  // key down, and calls `onCommand` (which carries no event) right after, so this
  // is whether the key a command answers was aimed inside the document's part of the
  // root. Only level 4 of the Escape table reads it, and Escape under way (level 2)
  // skips `accept` and does not need it. It is read from the composed path, like every
  // membership test here, so a key from an open shadow root within the root counts, and
  // so does a key inside a root that sits in a shadow tree.
  let keyInRoot = false;
  // Whether it is an auto-repeat (the key is held): a held Delete never falls back to
  // deleting the whole polygon out of vertex editing (the view's `handleKey`).
  let keyRepeat = false;
  const accept = (event: KeyboardEvent): boolean => {
    keyInRoot = inDocumentPart(event);
    keyRepeat = event.repeat;
    return rootScope ? acceptInRoot(event) : acceptOnSurface(event);
  };

  /** True while a view or the document has a gesture or preview running (Escape level 2). */
  const isBusy = (): boolean =>
    doc.gesture !== null || getPageViews(doc).some((view) => view.isBusy());

  /** The views a key is offered to: those of the active page (view-local work is on that page). */
  const keyViews = (): PageView[] =>
    getPageViews(doc).filter((view) => view.pageId === doc.activePageId);

  const escape = (): boolean => {
    const views = getPageViews(doc);
    // Level 2: a gesture or preview runs. The shapes go back and no step is made.
    if (doc.gesture !== null || views.some((view) => view.isBusy())) {
      for (const view of views) if (view.isBusy()) view.cancel();
      if (doc.gesture !== null) doc.command("escape");
      return true;
    }
    // Level 3: a view-local mode is open (vertex editing): leave it.
    const modifiers = keyboard.getModifiers();
    for (const view of keyViews()) if (view.handleKey("Escape", modifiers)) return true;
    // Levels 4 and 5: the selection. Under a root scope the key must aim at the
    // root, not at the body fallback.
    if (!escapeClears) return false;
    if (rootScope && !keyInRoot) return false;
    return doc.clearSelection("user");
  };

  /** Keys go to the views first (view-local work), then to the document. */
  const onCommand = (command: KeyboardCommand): boolean => {
    switch (command) {
      case "undo":
      case "redo":
        // (an open polygon's undo takes back its last point: the document asks its view)
        return doc.command(command);
      case "delete": {
        if (doc.readOnly) return false;
        const modifiers = keyboard.getModifiers();
        for (const view of keyViews()) {
          if (view.handleKey("Delete", modifiers, keyRepeat)) return true;
        }
        return doc.command("delete");
      }
      case "escape":
        return escape();
    }
  };

  const onExtendedCommand = (command: ExtendedKeyboardCommand): boolean =>
    command === "selectAll"
      ? doc.command("selectAll")
      : doc.command({ nudge: command.nudge });

  const keyboard = new KeyboardDriver(
    { onCommand, onExtendedCommand: extendedKeys ? onExtendedCommand : undefined },
    {
      // the root (else the `surface` option) is the surface for the editable-field
      // rule (a focusable custom element that holds it is not a hidden field), and
      // the press target for the arbiter
      surface: root ?? options.surface,
      pressTarget: root ?? options.surface,
      accept,
      isBusy,
      // a document made with `history: false` leaves the undo and redo keys to the host
      history: documentKeepsHistory(doc),
    }
  );

  /** Tracks where the last press landed, whether or not it reached the root. */
  const onAnyPointerDown = (event: Event): void => {
    const e = event as MouseEvent & { isPrimary?: boolean };
    if (e.isPrimary === false) return;
    pressing = true;
    lastPlace = inDocumentPart(e) ? "inside" : "outside";
  };
  const onPressEnd = (): void => {
    pressing = false;
  };
  /** Focus that moves without a press (Tab, a script) re-evaluates where keys belong. */
  const onFocusIn = (event: Event): void => {
    if (pressing) return;
    lastPlace = inDocumentPart(event) ? "inside" : "outside";
  };

  // Capture phase: a page view that stops the press (or captures the pointer)
  // must not keep the root from taking focus.
  const onPointerDown = (event: Event): void => {
    if (!root) return;
    const e = event as MouseEvent & { isPrimary?: boolean };
    if (e.isPrimary === false) return;
    const target = e.target;
    if (inOutsidePart(e)) return;
    if (isElement(target) && target !== root && target.closest(INTERACTIVE)) return;
    const onPage =
      isElement(target) && getPageViews(doc).some((view) => view.containsTarget(target));
    if (!onPage && e.button === 0 && inGapArea(e)) {
      doc.click({ kind: "gap" }, { shift: e.shiftKey });
    }
    if (rootScope && focusedAtRoot() !== root) {
      root.focus({ preventScroll: true });
    }
  };
  if (rootScope) {
    document.addEventListener("pointerdown", onAnyPointerDown, true);
    document.addEventListener("pointerup", onPressEnd, true);
    document.addEventListener("pointercancel", onPressEnd, true);
    document.addEventListener("focusin", onFocusIn, true);
    // A focus move between two nodes of one shadow tree (a button beside the root, then Tab into the
    // root) is retargeted to the same host on both sides, so it never reaches the document: listen
    // on the root's own shadow tree too.
    if (shadowTree) shadowTree.addEventListener("focusin", onFocusIn, true);
  }
  root?.addEventListener("pointerdown", onPointerDown, true);

  return () => {
    keyboard.destroy();
    document.removeEventListener("pointerdown", onAnyPointerDown, true);
    document.removeEventListener("pointerup", onPressEnd, true);
    document.removeEventListener("pointercancel", onPressEnd, true);
    document.removeEventListener("focusin", onFocusIn, true);
    shadowTree?.removeEventListener("focusin", onFocusIn, true);
    root?.removeEventListener("pointerdown", onPointerDown, true);
    if (addedTabIndex) root?.removeAttribute("tabindex");
  };
}
