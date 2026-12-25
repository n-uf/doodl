/**
 * The overlay's keyboard: which key means what, and whose it is.
 *
 * The rule is in `keys.ts`: the overlay acts on a key, and only then calls `preventDefault`, when focus is its own or
 * nobody's, the target is not a field, and the key means something now. Anything else is left to the page.
 *
 * There are two ways in. `onKey` is the one `keydown` listener on the window (capture: before the core's, and before the
 * field's), which is on only while the shortcuts are on and there is something for it to do. The listener on the shadow root
 * reads the keys of the overlay's own parts alone, and is all there is with the shortcuts off.
 */

import { ADD_TOOLS } from "./dock";
import type { AddTool } from "./dock";
import { escapeDrag, nudgeKey } from "./drag";
import type { Hold } from "./hold";
import { colorIndexOf, deepActive, focusIsOurs, isBareKey, isEditable } from "./keys";
import type { NoteLabels } from "./note-label";
import type { OverlayState } from "./overlay-state";
import { COLORS } from "./palette";
import { isApple } from "./ui";

// ── The toggle key ──

export interface KeyCombo {
  alt: boolean;
  shift: boolean;
  ctrl: boolean;
  meta: boolean;
  key: string;
}

export function parseCombo(spec: string): KeyCombo {
  const combo: KeyCombo = { alt: false, shift: false, ctrl: false, meta: false, key: "" };
  for (const part of spec.split("+")) {
    const name = part.trim().toLowerCase();
    if (name === "alt" || name === "option") combo.alt = true;
    else if (name === "shift") combo.shift = true;
    else if (name === "ctrl" || name === "control") combo.ctrl = true;
    else if (name === "meta" || name === "cmd" || name === "command") combo.meta = true;
    else if (name) combo.key = name;
  }
  return combo;
}

/** Letters and digits match by physical key (Alt changes `key` on a Mac); anything else by `key`. */
function matches(event: KeyboardEvent, combo: KeyCombo): boolean {
  if (event.altKey !== combo.alt || event.shiftKey !== combo.shift) return false;
  if (event.ctrlKey !== combo.ctrl || event.metaKey !== combo.meta) return false;
  if (/^[a-z]$/.test(combo.key)) return event.code === `Key${combo.key.toUpperCase()}`;
  if (/^[0-9]$/.test(combo.key)) return event.code === `Digit${combo.key}`;
  return event.key.toLowerCase() === combo.key;
}

// ── What a key is ──

/** (Not during an IME composition, where Esc cancels the composition, and not with a modifier held.) */
const isEscape = (event: KeyboardEvent): boolean => event.key === "Escape" && !event.isComposing && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey);
const isSubmit = (event: KeyboardEvent): boolean => event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing;

/** Ctrl or ⌘ with Z is undo, with Shift too it is redo; Ctrl+Y is redo where that is not a Mac. */
function historyKeyOf(event: KeyboardEvent): "undo" | "redo" | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return undefined;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  return key === "y" && !event.shiftKey && !isApple() ? "redo" : undefined;
}

/** What the keys ask of the overlay. What returns a boolean does the thing if it means something now, and says whether it did. */
export interface KeyHooks {
  host: HTMLElement;
  root: ShadowRoot;
  /** The toggle key, unless the site has none. */
  combo: KeyCombo | undefined;
  /** Hold ⌘ for Select, which hears of every key. */
  hold: Pick<Hold, "keydown" | "keyup">;
  /** The notes' texts on the page, which can be edited there. */
  labels: Pick<NoteLabels, "editing" | "commit" | "cancel">;
  state(): OverlayState;
  /** Notes are being added. */
  adding(): boolean;
  /** Shared notes are only read, by touch: no undo, and no toggle. */
  reading(): boolean;
  /** A field of the overlay is open (the comment box, the import panel, an open note): what is typed there is not the page's, and not the shortcuts'. */
  fieldOpen(): boolean;
  /** Is this node in a panel that has its keys to itself (the list, an add-on's)? */
  inPanel(node: Node): boolean;
  /** Esc: one level back. */
  stepBack(): boolean;
  /** Ctrl/⌘+Enter: the comment box closes, or an edit of a note's comment is left, and the text is kept. */
  submit(): boolean;
  step(kind: "undo" | "redo"): boolean;
  /** Delete the note whose mark is selected with Select. */
  deleteSelected(): boolean;
  pickTool(tool: AddTool): void;
  pickColor(color: string): void;
  /** Start adding, or end what is on. */
  toggle(): void;
}

export interface Keys {
  /** For `keydown` on the window. */
  onKey(event: KeyboardEvent): void;
  /** For `keyup` and `keypress` on the window, while a field is open: those from the field stop here too. */
  onKeyOther(event: KeyboardEvent): void;
}

export function createKeys(hooks: KeyHooks): Keys {
  const { host, root, combo, hold, labels } = hooks;
  /** Events the overlay has acted on (the window listener saw it first: the one on the shadow root must not act twice). */
  const handled = new WeakSet<Event>();
  /** The key is the overlay's, and nobody else's. */
  const take = (event: KeyboardEvent): true => {
    handled.add(event);
    event.preventDefault();
    event.stopPropagation();
    return true;
  };
  /** Rules 1 and 2: the focus is the overlay's or nobody's, and the key is not typed in a field. */
  const isFree = (origin: EventTarget | undefined): boolean => focusIsOurs(host, root) && !isEditable(origin);
  const isInside = (origin: EventTarget | undefined): origin is Node => origin instanceof Node && origin.getRootNode() === root;

  /**
   * The keys of the overlay's own parts: Esc steps back one level, and Ctrl/⌘+Enter saves the comment or the edit. Used by the
   * window listener (while shortcuts are on) and by the one on the shadow root. True when the key was acted on.
   */
  function ownKey(event: KeyboardEvent, inside: boolean): boolean {
    if (handled.has(event)) return true;
    // Esc cancels a drag in progress (and is not a step back); an arrow key on a focused grip moves its piece.
    if (escapeDrag(event) || (inside && nudgeKey(event))) {
      handled.add(event);
      return true;
    }
    // A note's text being edited on the page: Esc drops the edit (it is not a step back), Ctrl/⌘+Enter saves it.
    if (inside && labels.editing && (isEscape(event) || isSubmit(event))) {
      if (isEscape(event)) labels.cancel();
      else labels.commit();
      return take(event);
    }
    return ((isEscape(event) && hooks.stepBack()) || (inside && isSubmit(event) && hooks.submit())) && take(event);
  }

  /**
   * Undo and redo from the keyboard, under the same rule as every other key: focus is the overlay's or nobody's, the target is
   * not a field (not the page's, and not the overlay's own comment fields, where Ctrl+Z stays the text's own), no auto-repeat,
   * and there is a step to undo or redo now. Anything else is left to the page, untouched. One more, the conservative reading
   * of "doodl's keys never interfere with the site": while no adding session is on, the keys act only when the focus is inside
   * the overlay (a site with a Ctrl+Z of its own on the document keeps it whenever doodl is not in use); during a session they
   * also act from the body.
   */
  function historyKey(event: KeyboardEvent, origin: EventTarget | undefined): boolean {
    const kind = historyKeyOf(event);
    if (!kind || event.repeat || hooks.reading() || !isFree(origin)) return false;
    if (!hooks.adding() && deepActive()?.getRootNode() !== root) return false;
    return hooks.step(kind) && take(event);
  }

  /** While adding: V, H, B, O and P pick the tool, 1 to 6 the colour, and Delete or Backspace deletes the note whose mark is selected. */
  function addingKey(event: KeyboardEvent): boolean {
    const state = hooks.state();
    if (state !== "drawing" && state !== "highlighting" && state !== "commenting") return false;
    const found = ADD_TOOLS.find((entry) => entry.key === event.key.toLowerCase());
    // (With a note's box open only the tools: the colour of that note is its own.)
    const color = found || state === "commenting" ? undefined : COLORS[colorIndexOf(event)];
    if (found) hooks.pickTool(found.tool);
    else if (color) hooks.pickColor(color.value);
    else return (event.key === "Delete" || event.key === "Backspace") && hooks.deleteSelected();
    return true;
  }

  // With the shortcuts off this is all the keyboard the overlay reads: keys typed on its own elements.
  root.addEventListener("keydown", (event) => void ownKey(event as KeyboardEvent, true));

  return {
    onKey(event) {
      // (Hold ⌘ for Select watches every key, also those typed in the overlay's fields, which are hidden from what follows.)
      hold.keydown(event);
      if (handled.has(event)) return;
      const origin = event.composedPath()[0];
      const inside = isInside(origin);
      if (inside) {
        const fieldOpen = hooks.fieldOpen();
        // (A key from inside the open list of notes is the overlay's own too, but only from there: the dock's tool and
        // colour keys and the toggle work from the dock while the list is open, and the toggle from a row of it.)
        const inPanel = hooks.inPanel(origin);
        // Keys typed in the overlay's own comment field (or import panel, or open note) are not the page's: not even a
        // capture-phase shortcut sees them. Immediate: also hides it from listeners the page added to the window after the
        // overlay was mounted.
        if (fieldOpen || inPanel) event.stopImmediatePropagation();
        // (With a note's box open the tool keys are the exception: from the dock or the box's buttons, not from its field.)
        const toolKeys = hooks.state() === "commenting" && !inPanel && !isEditable(origin);
        if (ownKey(event, true) || historyKey(event, origin) || (fieldOpen && !toolKeys)) return;
      } else if (event.key === "Escape" && isFree(origin) && ownKey(event, false)) return;
      if (!inside && historyKey(event, origin)) return;
      // (Bare keys, with the focus not in a field: in the box of a note typing is text.)
      if (hooks.adding() && isBareKey(event) && isFree(origin) && addingKey(event)) return void take(event);
      // The toggle (read from the physical key: Option+Shift+D types a letter on a Mac). Never into a field of the page;
      // from a link or a button of the page it works. (Not while shared notes are only read, by touch: nor do undo and redo.)
      if (combo && !hooks.reading() && !event.repeat && matches(event, combo) && !isEditable(origin, false)) {
        take(event);
        hooks.toggle();
      }
    },
    onKeyOther(event) {
      // (A key up of ⌘ from the field or the list is the hold's too, which this listener would hide from it.)
      hold.keyup(event);
      const origin = event.composedPath()[0];
      if (isInside(origin) && (hooks.fieldOpen() || hooks.inPanel(origin))) event.stopImmediatePropagation();
    },
  };
}
