/**
 * KeyboardDriver - Keyboard input handling
 *
 * Encapsulates keyboard event handling, modifier tracking,
 * and command detection (undo, redo, delete, escape).
 *
 * Commands are never claimed while focus is in an editable field
 * (input / textarea / select / contenteditable) so Backspace, Escape,
 * and Ctrl+Z keep their native text-editing behavior.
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
  /** Called when a command is detected (the key's default action is prevented) */
  onCommand?: (command: KeyboardCommand) => void;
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
   * Decides per key event whether this driver hears it (default: every event on
   * the target). Used to listen on the document and still take only the keys
   * that belong to one element.
   */
  accept?: (event: KeyboardEvent) => boolean;
  /**
   * Whether the undo and redo keys are commands (default true). With `false`,
   * for a host that keeps its own undo, Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and
   * Ctrl/Cmd+Y are left alone: no command, not prevented, not stopped.
   */
  history?: boolean;
}

/**
 * True when keyboard events should stay with a text field / form control
 * instead of becoming canvas commands (delete selection, undo shapes, …).
 *
 * Duck-typed so unit tests can run without a full DOM implementation.
 */
export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
  };
  const tag = el.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return el.isContentEditable === true;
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
  private _accept: ((event: KeyboardEvent) => boolean) | undefined;
  private _history: boolean;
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
    this._accept = options.accept;
    this._history = options.history ?? true;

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
    if (this._accept && !this._accept(event)) return;
    this._updateModifiers(event);

    // Leave text editing alone — preventDefault on Backspace/Esc/Ctrl+Z here
    // would break find bars and every other input while a canvas is mounted.
    if (isEditableKeyboardTarget(event.target)) {
      return;
    }

    // Detect commands
    const command = this._detectCommand(event);
    if (command) {
      event.preventDefault();
      this._callbacks.onCommand?.(command);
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
    if (this._accept && !this._accept(event)) return;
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
    // With Shift held most layouts report "Z", not "z".
    const letter = e.key.length === 1 ? e.key.toLowerCase() : e.key;

    if (this._history) {
      // Undo: Ctrl+Z (without Shift)
      if (isCtrl && letter === "z" && !e.shiftKey) {
        return "undo";
      }

      // Redo: Ctrl+Shift+Z or Ctrl+Y
      if ((isCtrl && letter === "z" && e.shiftKey) || (isCtrl && letter === "y")) {
        return "redo";
      }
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
