/**
 * The key guard: the rules every shortcut of the overlay follows, so that doodl's keys never get in the way of the
 * site's own inputs.
 *
 * The overlay acts on a key (and only then calls `preventDefault`) when all of these hold; in every other case it does
 * nothing at all, no `preventDefault`, no `stopPropagation`, no state change:
 * 1. Focus is the overlay's or nobody's: the deep active element (followed through open shadow roots) is inside the
 *    overlay's shadow root, or is `body`, `html` or the overlay's host. A key typed while a page element has focus,
 *    editable or not, belongs to the page. (The one exception is the toggle, which also works from a link or a
 *    button, so adding can start from anywhere but a field.)
 * 2. The target is not editable: an `input`, `textarea`, `select`, an editable region, an element with the role
 *    `textbox`, `searchbox` or `combobox`, or a custom element holding the focus with its insides hidden (a closed
 *    shadow root), which cannot be told from one.
 * 3. The key means something in the current state, with no Ctrl, Meta or Alt held (Shift never), and it is not part
 *    of an IME composition or an auto-repeat.
 *
 * Letters are read from `event.key` (so P is where the person's layout has P), digits from `event.code`, so they work
 * on layouts where the top row needs Shift for digits.
 */

import { deepActive } from "./editable-guard";

// (Rule 2 is in a file of its own, which the idle loader has too.)
export { deepActive, isEditable } from "./editable-guard";

/** Rule 1: nobody has the focus, or the overlay does. */
export function focusIsOurs(host: Element, root: ShadowRoot): boolean {
  const active = deepActive();
  return !active || active === document.body || active === document.documentElement || active === host || active.getRootNode() === root;
}

/** Rule 3, the part that does not depend on the state: a bare key, not repeated, not composing. */
export const isBareKey = (event: KeyboardEvent): boolean =>
  !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing || event.repeat);

/** The colour a digit key picks (0 to 5), read from the physical key: `Digit1` to `Digit6`, or the numpad's. */
export function colorIndexOf(event: KeyboardEvent): number {
  const found = /^(?:Digit|Numpad)([1-6])$/.exec(event.code);
  return found ? Number(found[1]) - 1 : -1;
}
