/**
 * KeyboardDriver - Keyboard input handling
 *
 * Encapsulates keyboard event handling, modifier tracking,
 * and command detection (undo, redo, delete, escape).
 *
 * Commands are never claimed while focus is in an editable field
 * (input / textarea / select / contenteditable / a text role / a closed
 * shadow root) so Backspace, Escape, and Ctrl+Z keep their native
 * text-editing behavior. With a `surface`, keys aimed at other elements of
 * the host page (links, buttons, a site dialog) are left alone too, except
 * Escape while `isBusy()` says a gesture is under way.
 */

import type { DrawModifiers } from "../types/input";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Keyboard command types
 */
export type KeyboardCommand = "undo" | "redo" | "delete" | "escape";

/**
 * Commands detected only when `onExtendedCommand` is set: Ctrl/Cmd+A selects
 * all, arrows nudge by `[dx, dy]` (1, or 10 with Shift).
 */
export type ExtendedKeyboardCommand =
  | "selectAll"
  | { nudge: readonly [number, number] };

/** Arrow nudge step, and with Shift (page units). */
export const KEYBOARD_NUDGE_STEP = 1;
export const KEYBOARD_NUDGE_STEP_SHIFT = 10;

/**
 * Keyboard driver callbacks
 */
export interface KeyboardDriverCallbacks {
  /**
   * Called when a command is detected. Return a boolean: `true` when the
   * command acted, `false` to leave the key to the page (e.g. a read-only
   * instance or nothing to undo). The driver calls preventDefault unless the
   * handler returns exactly `false`, so a handler that returns nothing (void)
   * keeps the earlier behaviour and prevents. It never calls stopPropagation.
   */
  onCommand?: (command: KeyboardCommand) => boolean | void;
  /**
   * Called for select-all and arrow keys. Return true when the command was used:
   * only then is the key's default action prevented, so arrows and Ctrl/Cmd+A
   * stay with the page (scrolling, page navigation, text selection) otherwise.
   */
  onExtendedCommand?: (command: ExtendedKeyboardCommand) => boolean;
  /** Called when modifiers change */
  onModifiersChange?: (modifiers: DrawModifiers) => void;
}

/**
 * Keyboard driver options
 */
export interface KeyboardDriverOptions {
  /** Target element (defaults to window) */
  target?: EventTarget;
  /** Whether keyboard input is disabled */
  disabled?: boolean;
  /**
   * The drawing surface (the canvas). When given, the driver acts only on keys
   * aimed at the surface, the document (window, document, body, html) or an
   * element inside the surface's parent (its container). A key aimed at any
   * other element (a site's link, button, dialog) is left alone: no command,
   * no preventDefault. When the surface's parent is body or html, the surface
   * is the whole scope (the page is not the container).
   */
  surface?: Element;
  /**
   * True while the user is mid-gesture (pointer down, a polygon under way).
   * Escape is then handled wherever focus is (unless the target is editable),
   * since the user is in the middle of interacting with the drawing and focus
   * may still sit on the toolbar button they clicked. Only used with `surface`.
   */
  isBusy?: () => boolean;
  /**
   * Decides per key event whether it is in this driver's scope. The default is
   * the `surface` check described above (everything is in scope with no
   * surface); a function given here replaces it. A host or binder that has its
   * own idea of "where this driver hears keys" supplies it, e.g. a root.
   *
   * Keep it pure and cheap: it takes part in the key arbiter, which calls every
   * driver's `accept` on every key down (to see who else is in scope), not only
   * the driver's own.
   */
  accept?: (event: KeyboardEvent) => boolean;
  /**
   * The element whose press (a `pointerdown` on it or inside it, mouse, touch
   * or pen) marks this driver as the most recently pressed one, for the key
   * arbiter that settles which driver acts when a key is in the scope of
   * several. Defaults to `surface`. A driver with neither takes no part in the
   * arbiter: it hears every key in its scope, whoever was pressed last. Give it
   * where the driver's idea of "its own" is not the canvas, e.g. a root with
   * its own `accept`. Unlike `surface` it has no other meaning: it changes
   * neither the scope nor the editable-field rule.
   */
  pressTarget?: Element;
  /**
   * Whether the undo and redo keys are commands (default `true`). With `false`,
   * for a host that keeps its own undo, every key the matcher calls undo or
   * redo (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y in any spelling) is left
   * alone: no command, and the default is not prevented.
   */
  history?: boolean;
}

/** Roles whose elements take typed text, so keys stay with them. */
const TEXT_ROLES = new Set(["textbox", "searchbox", "combobox"]);

/**
 * True when keyboard events should stay with a text field / form control
 * instead of becoming canvas commands (delete selection, undo shapes, …).
 *
 * Editable: input, textarea, select, contenteditable (also "plaintext-only"),
 * an element with role textbox, searchbox or combobox, and a custom element
 * with a shadow root we cannot see into (a closed one: `shadowRoot` is null),
 * since the event is retargeted to that host and the field inside is hidden.
 * That last rule never applies to the `surface` or one of its ancestors
 * (walking up through shadow hosts): a focusable `<my-board>` that holds the
 * canvas is the drawing's own container, not a hidden field.
 *
 * Duck-typed so unit tests can run without a full DOM implementation.
 */
export function isEditableKeyboardTarget(
  target: EventTarget | null,
  surface?: Element
): boolean {
  if (target === null || typeof target !== "object") return false;
  // The event was retargeted to a shadow host that holds the canvas: the key
  // may have been typed in a field next to the canvas in the same root, so ask
  // the focused element inside.
  if (surface) {
    const inner = focusedInsideHost(target, surface);
    if (inner && isEditableKeyboardTarget(inner, surface)) return true;
  }
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    shadowRoot?: unknown;
    getAttribute?: (name: string) => string | null;
  };
  const tag = el.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (el.isContentEditable === true) return true;
  // Engines without isContentEditable (jsdom): read the attribute. "" and
  // "true" and "plaintext-only" make the element editable, "false" does not.
  const attr = el.getAttribute?.("contenteditable");
  if (attr === "" || attr === "true" || attr === "plaintext-only") return true;
  // ARIA text roles: the first token of the role list is the one that counts.
  const role = el.getAttribute?.("role")?.trim().toLowerCase().split(/\s+/)[0];
  if (role && TEXT_ROLES.has(role)) return true;
  // A custom element whose shadow root is closed (or absent): its inner field
  // is out of sight, so treat the host as the field.
  if (tag === undefined || !tag.includes("-") || el.shadowRoot !== null) {
    return false;
  }
  return !(surface && isSelfOrAncestor(target, surface));
}

/**
 * When `target` is the host of a shadow root on the surface's chain (the roots
 * the core can reach from the canvas, closed ones included), the element that
 * has focus inside it, followed down through the nested roots on the chain and
 * any open ones. Null when the target is no such host, or nothing inside has
 * focus beyond the host itself.
 */
function focusedInsideHost(target: EventTarget, surface: Element): Element | null {
  const roots = new Map<Node, ShadowRoot>();
  for (let n: Node | null = surface; n; n = parentOrHost(n)) {
    if (n.nodeType === 11) {
      const root = n as ShadowRoot;
      if (root.host) roots.set(root.host, root);
    }
  }
  let root = roots.get(target as Node);
  let focused: Element | null = null;
  // the depth is bounded by the number of nested roots
  for (let i = 0; root && i < 32; i++) {
    const active: Element | null = root.activeElement;
    if (!active) break;
    focused = active;
    root = roots.get(active) ?? active.shadowRoot ?? undefined;
  }
  return focused;
}

/** True when `node` is `of` or one of its ancestors, through shadow hosts. */
function isSelfOrAncestor(node: EventTarget, of: Node): boolean {
  for (let cur: Node | null = of; cur; cur = parentOrHost(cur)) {
    if (cur === node) return true;
  }
  return false;
}

/**
 * True when the key event is aimed at something doodl may handle: the
 * drawing surface, the document (window, document, body, html), or an element
 * inside the surface's container (its parent element, unless that is body or
 * html). The path is the composed path, so elements in open shadow roots count.
 *
 * With no surface, everything is in scope (the driver on its own, as before).
 */
export function isKeyboardEventInScope(
  event: Event,
  surface: Element | undefined
): boolean {
  if (!surface) return true;
  const path =
    typeof event.composedPath === "function" ? event.composedPath() : [];
  const target = path[0] ?? event.target;
  if (target === surface) return true;
  const tag = (target as { tagName?: string } | null)?.tagName?.toUpperCase();
  // window and document have no tagName; body and html are "the page"
  if (tag === undefined || tag === "BODY" || tag === "HTML") return true;
  const container = surface.parentElement;
  const containerTag = container?.tagName.toUpperCase();
  if (container && containerTag !== "BODY" && containerTag !== "HTML") {
    if (path.includes(container)) return true;
  }
  // An element whose shadow root holds the canvas (a closed one, say): the key
  // is retargeted to that host, which is the drawing's own.
  return hostsSurface(surface, target);
}

/** True when `target` is the host of a shadow root on the surface's chain. */
function hostsSurface(surface: Element, target: unknown): boolean {
  for (let n: Node | null = surface; n; n = parentOrHost(n)) {
    if (n.nodeType === 11 && (n as ShadowRoot).host === target) return true;
  }
  return false;
}

/**
 * The letter an undo or redo key stands for: "z" or "y" when `e` is one of
 * those keys, else something else. One matcher serves both the commands and
 * what `history: false` lets through.
 *
 * An ASCII-letter `event.key` is matched case-insensitively (Shift+Z reports
 * "Z", and so does Z with Caps Lock). Only a letter outside ASCII ("я" on a
 * Russian layout) falls back to `event.code` ("KeyZ"). A non-letter never
 * falls back: on Dvorak the physical KeyZ gives ";", and Ctrl+; is not undo.
 * Nor does it fall back with Alt held: on Windows AltGr reports Ctrl and Alt
 * together, and AltGr+Z on a Polish layout types "ż", which is not undo.
 */
function historyKeyLetter(e: KeyboardEvent): string {
  const key = e.key;
  if (/^[a-z]$/i.test(key)) return key.toLowerCase();
  return !e.altKey && /^\p{L}$/u.test(key)
    ? (e.code ?? "").slice(3).toLowerCase()
    : "";
}

/** The parent node, or the host when the node is a shadow root. */
function parentOrHost(node: Node): Node | null {
  if (node.parentNode) return node.parentNode;
  return node.nodeType === 11 ? (node as ShadowRoot).host ?? null : null;
}

/**
 * The element a key event really came from.
 *
 * `event.target` is retargeted to the shadow host when the listener sits
 * outside a shadow root, so a textarea inside a component would look like
 * its host `<div>`. `composedPath()[0]` is the original target (for open
 * shadow roots).
 */
export function getKeyboardEventTarget(event: Event): EventTarget | null {
  const path =
    typeof event.composedPath === "function" ? event.composedPath() : [];
  return path[0] ?? event.target;
}

// =============================================================================
// KEY ARBITER
// =============================================================================

/**
 * Several drivers on one page (several `createDoodl` instances, or several
 * pages of a document) all hear the same window keys. The arbiter settles who
 * acts: when a key is in the scope of more than one driver, only the one with
 * the most recent press acts. When none of them has been pressed, every
 * in-scope driver acts. A page with one driver sees no difference.
 *
 * One arbiter per window, module-level by design. A driver with a press
 * target (`pressTarget`, else `surface`) joins it; a press (`pointerdown`,
 * which mouse, touch and pen all send) on the target marks the driver most
 * recent. The window listener exists only while a driver is joined. A driver
 * that leaves is forgotten.
 */
interface ArbiterMember {
  /** the element whose press marks the driver */
  target: Element;
  /** true when the key is in the driver's scope (and the driver is enabled) */
  scoped: (event: KeyboardEvent) => boolean;
  /** the number of the driver's latest press; 0 when never pressed */
  press: number;
}

const arbiterMembers = /* @__PURE__ */ new Map<object, ArbiterMember>();
let arbiterPresses = 0;

function arbiterOnPress(event: Event): void {
  const path = event.composedPath();
  // One number per press: drivers hit by the same press (two canvases in one
  // closed shadow host, nested surfaces) tie, and all act, as before.
  const press = ++arbiterPresses;
  for (const member of arbiterMembers.values()) {
    if (path.includes(member.target) || hostsSurface(member.target, path[0])) {
      member.press = press;
    }
  }
}

function arbiterJoin(driver: object, member: ArbiterMember): void {
  if (!arbiterMembers.size) {
    window.addEventListener("pointerdown", arbiterOnPress, true);
  }
  arbiterMembers.set(driver, member);
}

function arbiterLeave(driver: object): void {
  if (arbiterMembers.delete(driver) && !arbiterMembers.size) {
    window.removeEventListener("pointerdown", arbiterOnPress, true);
  }
}

/** False when another driver, in scope of this key, was pressed more recently. */
function arbiterAllows(driver: object, event: KeyboardEvent): boolean {
  const me = arbiterMembers.get(driver);
  if (!me) return true;
  for (const other of arbiterMembers.values()) {
    if (other.press > me.press && other.scoped(event)) return false;
  }
  return true;
}

// =============================================================================
// KEYBOARD DRIVER
// =============================================================================

/**
 * KeyboardDriver - Handles keyboard input
 */
export class KeyboardDriver {
  private _target: EventTarget;
  private _callbacks: KeyboardDriverCallbacks;
  private _disabled: boolean;
  private _surface: Element | undefined;
  private _isBusy: (() => boolean) | undefined;
  private _history: boolean;
  private _accept: (event: KeyboardEvent) => boolean;
  private _modifiers: DrawModifiers = { shift: false, ctrl: false, alt: false };

  // Bound handlers for cleanup
  private _boundKeyDown: (e: Event) => void;
  private _boundKeyUp: (e: Event) => void;

  constructor(
    callbacks: KeyboardDriverCallbacks,
    options: KeyboardDriverOptions = {}
  ) {
    this._target = options.target ?? window;
    this._callbacks = callbacks;
    this._disabled = options.disabled ?? false;
    this._surface = options.surface;
    this._isBusy = options.isBusy;
    this._history = options.history ?? true;
    const surface = options.surface;
    this._accept =
      options.accept ?? ((event) => isKeyboardEventInScope(event, surface));
    const target = options.pressTarget ?? surface;
    if (target) {
      arbiterJoin(this, {
        target,
        scoped: (event) => !this._disabled && this._accept(event),
        press: 0,
      });
    }

    // Bind handlers
    this._boundKeyDown = this._handleKeyDown.bind(this);
    this._boundKeyUp = this._handleKeyUp.bind(this);

    // Attach events
    this._attach();
  }

  // ===========================================================================
  // LIFECYCLE
  // ===========================================================================

  /**
   * Destroy and cleanup
   */
  destroy(): void {
    this._detach();
    arbiterLeave(this);
  }

  private _attach(): void {
    this._target.addEventListener("keydown", this._boundKeyDown);
    this._target.addEventListener("keyup", this._boundKeyUp);
  }

  private _detach(): void {
    this._target.removeEventListener("keydown", this._boundKeyDown);
    this._target.removeEventListener("keyup", this._boundKeyUp);
  }

  // ===========================================================================
  // PUBLIC API
  // ===========================================================================

  /**
   * Get current modifiers
   */
  getModifiers(): DrawModifiers {
    return { ...this._modifiers };
  }

  /**
   * Set disabled state
   */
  setDisabled(disabled: boolean): void {
    this._disabled = disabled;
  }

  /**
   * Check if disabled
   */
  isDisabled(): boolean {
    return this._disabled;
  }

  // ===========================================================================
  // EVENT HANDLERS
  // ===========================================================================

  private _handleKeyDown(e: Event): void {
    if (this._disabled) return;

    const event = e as KeyboardEvent;
    this._updateModifiers(event);

    // Leave text editing alone — preventDefault on Backspace/Esc/Ctrl+Z here
    // would break find bars and every other input while a canvas is mounted.
    if (isEditableKeyboardTarget(getKeyboardEventTarget(event), this._surface)) {
      return;
    }

    // Keys aimed at the host page's own focused elements (a link, a button, a
    // site dialog) are not ours: no command, no preventDefault.
    // The exception: Escape while a gesture is under way (editable targets
    // were returned above).
    // Escape under way beats the arbiter too: the gesture is this driver's.
    if (!(event.key === "Escape" && this._isBusy?.() === true)) {
      if (!this._accept(event)) return;
      // With several drivers in scope, only the most recently pressed acts.
      if (!arbiterAllows(this, event)) return;
    }

    // Detect commands
    const command = this._detectCommand(event);
    if (command) {
      // Cancel the browser's own handling unless the handler says it did not
      // act, so a read-only instance does not eat Backspace or Ctrl+Z from the
      // page. Only an explicit `false` opts out, so handlers that return
      // nothing keep working as before.
      const handler = this._callbacks.onCommand;
      if (handler && handler(command) !== false) event.preventDefault();
      return;
    }

    if (this._callbacks.onExtendedCommand) {
      const extended = this._detectExtendedCommand(event);
      if (extended && this._callbacks.onExtendedCommand(extended)) {
        event.preventDefault();
      }
    }
  }

  private _detectExtendedCommand(
    e: KeyboardEvent
  ): ExtendedKeyboardCommand | null {
    const isCtrl = e.ctrlKey || e.metaKey;
    if (isCtrl && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "a") {
      return "selectAll";
    }
    if (isCtrl || e.altKey) return null;
    const step = e.shiftKey ? KEYBOARD_NUDGE_STEP_SHIFT : KEYBOARD_NUDGE_STEP;
    switch (e.key) {
      case "ArrowLeft":
        return { nudge: [-step, 0] };
      case "ArrowRight":
        return { nudge: [step, 0] };
      case "ArrowUp":
        return { nudge: [0, -step] };
      case "ArrowDown":
        return { nudge: [0, step] };
      default:
        return null;
    }
  }

  private _handleKeyUp(e: Event): void {
    if (this._disabled) return;

    const event = e as KeyboardEvent;
    this._updateModifiers(event);
  }

  private _updateModifiers(e: KeyboardEvent): void {
    const newModifiers: DrawModifiers = {
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
      alt: e.altKey,
    };

    // Check if changed
    if (
      newModifiers.shift !== this._modifiers.shift ||
      newModifiers.ctrl !== this._modifiers.ctrl ||
      newModifiers.alt !== this._modifiers.alt
    ) {
      this._modifiers = newModifiers;
      this._callbacks.onModifiersChange?.(newModifiers);
    }
  }

  private _detectCommand(e: KeyboardEvent): KeyboardCommand | null {
    const isCtrl = e.ctrlKey || e.metaKey;

    // Undo: Ctrl/Cmd+Z (without Shift). Redo: Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y.
    // With `history: false` these keys are the host's: no command.
    const letter = isCtrl ? historyKeyLetter(e) : "";
    if (letter === "z" || letter === "y") {
      if (!this._history) return null;
      return letter === "z" && !e.shiftKey ? "undo" : "redo";
    }

    // Delete: Delete or Backspace
    if (e.key === "Delete" || e.key === "Backspace") {
      return "delete";
    }

    // Escape
    if (e.key === "Escape") {
      return "escape";
    }

    return null;
  }
}

/**
 * Create a new KeyboardDriver instance
 */
export function createKeyboardDriver(
  callbacks: KeyboardDriverCallbacks,
  options?: KeyboardDriverOptions
): KeyboardDriver {
  return new KeyboardDriver(callbacks, options);
}
