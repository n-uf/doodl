import type { BaseShape, DoodlDocument, KeyboardCommand, KeyboardOptions } from "../contracts";
import { isEditableKeyboardTarget } from "./editable-target";

const ARROWS: Readonly<Record<string, readonly [dx: number, dy: number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * The letter of a key, lower case. On a layout with other letters (я) it is the one at that place. What
 * is not a letter stays what it is: the key at the place of Z types ";" on Dvorak, and Ctrl+; is no undo.
 */
function letterOf({ key, code }: KeyboardEvent): string {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase();
  return /^\p{L}$/u.test(key) && /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : "";
}

/** The command a key stands for. */
function commandOf(event: KeyboardEvent): KeyboardCommand | null {
  const { key, shiftKey } = event;
  // (with Alt it is a character, or the browser's: AltGr is Ctrl and Alt on Windows)
  if (event.altKey) return null;
  if (event.ctrlKey || event.metaKey) {
    const letter = letterOf(event);
    if (letter === "z") return shiftKey ? "redo" : "undo";
    if (shiftKey) return null;
    return letter === "y" ? "redo" : letter === "a" ? "selectAll" : null;
  }
  if (key === "Delete" || key === "Backspace") return "delete";
  if (key === "Escape") return "escape";
  return Object.hasOwn(ARROWS, key) ? "nudge" : null;
}

/**
 * Undo, redo, delete, escape, select all and nudge by keys heard at `target`. Gives back the call that ends it.
 *
 * A key's own effect is prevented only when the command did something. So the page still scrolls by the
 * arrow keys when nothing is selected, and undo stays the host's where the document has no history.
 */
export const bindKeyboard = <TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  target: EventTarget,
  { commands, accept = (event) => !isEditableKeyboardTarget(event), nudgeStep = 1, nudgeStepShift = 10 }: KeyboardOptions = {}
): (() => void) => {
  /** `false`: there was nothing to do. */
  const run = (command: KeyboardCommand, { key, shiftKey, repeat }: KeyboardEvent): boolean => {
    switch (command) {
      case "undo":
      case "redo":
        return doc.hasHistory && doc[command]();
      case "delete":
        return doc.deleteSelection();
      case "escape":
        // (a key that is held down does not go on from the gesture to the selection)
        if (repeat) return false;
        if (doc.cancelGesture()) return true;
        if (!doc.getSelection().ids.length) return false;
        doc.clearSelection();
        return true;
      case "selectAll":
        doc.selectAll();
        return doc.getSelection().ids.length > 0;
      case "nudge": {
        const step = shiftKey ? nudgeStepShift : nudgeStep;
        const [dx, dy] = ARROWS[key]!;
        return doc.nudgeSelection(dx * step, dy * step);
      }
    }
  };
  const onKeyDown = (event: Event): void => {
    const keyEvent = event as KeyboardEvent;
    // (`defaultPrevented`: somebody nearer to the key has used it)
    if (keyEvent.defaultPrevented || keyEvent.isComposing) return;
    const command = commandOf(keyEvent);
    if (!command || (commands && !commands.includes(command)) || !accept(keyEvent)) return;
    if (run(command, keyEvent)) keyEvent.preventDefault();
  };
  target.addEventListener("keydown", onKeyDown);
  return () => target.removeEventListener("keydown", onKeyDown);
};
