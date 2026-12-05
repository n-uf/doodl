/**
 * The status line: one short message above the dock ("Copied the link", "Note 2 deleted. Undo"). Every message goes
 * away on its own, so none stays on the page until someone clicks it:
 * - a plain message after 4 s and 50 ms for each word of it, at least 5 s and at most 10 s;
 * - a message with a button (Undo, Download notes) after the window the caller gives, the time the button is worth
 *   (the history keeps an undone step, so Undo is still there in the dock and on the keys once the message is gone);
 * - an error after 10 s (an error has no button that needs a choice, so it goes too).
 * Hovering the message or having the focus in it holds the time; when the pointer leaves or the focus does, what was
 * left of it runs on (at least 1.5 s, so a message does not vanish under the pointer that just left). A small × closes it
 * now. A screen reader is told the text once: only the text is the live region, not the buttons.
 */

import { el } from "./dom";
import { icon } from "./icons";
import { action } from "./ui";

export type ToastKind = "info" | "error";

export interface ToastAction {
  label: string;
  run(): void;
}

export interface ToastOptions {
  act?: ToastAction;
  kind?: ToastKind;
  /** How long it stays, when the caller knows (the window of a button); else it comes from the text and the kind. */
  ms?: number;
}

/** 4 s and 50 ms a word, from 5 s to 10 s. */
export const INFO_MIN_MS = 5000;
export const INFO_MAX_MS = 10000;
export const ERROR_MS = 10000;
/** What is left to run when the pointer or the focus leaves, at least. */
const RESUME_MIN_MS = 1500;

/** How long a message stays when the caller names no time. */
export function toastMs(text: string, kind: ToastKind = "info"): number {
  if (kind === "error") return ERROR_MS;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(INFO_MAX_MS, Math.max(INFO_MIN_MS, 4000 + 50 * words));
}

export interface Toast {
  /** The element, for the overlay's stack. */
  readonly element: HTMLElement;
  show(message: string, options?: ToastOptions): void;
  /** Hide it now (a no-op when it is hidden). */
  hide(): void;
  /** Is a message on screen? */
  readonly shown: boolean;
  /** Stop the timer (the overlay is unmounted). */
  destroy(): void;
}

export function createToast(doc: Document, onHide?: () => void): Toast {
  const win = doc.defaultView as Window;
  const text = el<HTMLSpanElement>(doc, "span", { className: "msg" });
  text.setAttribute("role", "status");
  const close = el<HTMLButtonElement>(doc, "button", { type: "button", className: "x", title: "Close" }, icon(doc, "close", 12));
  close.setAttribute("aria-label", "Close message");
  const element = el<HTMLDivElement>(doc, "div", { className: "toast", hidden: true });

  let timer: number | undefined;
  let left = 0;
  let startedAt = 0;
  let held = false;

  const stopTimer = (): void => {
    if (timer !== undefined) win.clearTimeout(timer);
    timer = undefined;
  };
  const hide = (): void => {
    stopTimer();
    held = false;
    if (element.hidden) return;
    element.hidden = true;
    onHide?.();
  };
  const run = (): void => {
    stopTimer();
    startedAt = Date.now();
    timer = win.setTimeout(hide, left);
  };
  const hold = (): void => {
    if (element.hidden || held) return;
    held = true;
    if (timer === undefined) return;
    left -= Date.now() - startedAt;
    stopTimer();
  };
  const release = (): void => {
    if (!held) return;
    held = false;
    if (element.hidden) return;
    left = Math.max(left, RESUME_MIN_MS);
    run();
  };
  /** Is the pointer over it, or the focus in it? (One leaves while the other stays: the time still holds.) */
  let over = false;
  let focused = false;
  const sync = (): void => (over || focused ? hold() : release());
  element.addEventListener("mouseenter", () => ((over = true), sync()));
  element.addEventListener("mouseleave", () => ((over = false), sync()));
  element.addEventListener("focusin", () => ((focused = true), sync()));
  element.addEventListener("focusout", (event) => {
    // (The focus moving from one button of the message to another is not leaving it.)
    if (event.relatedTarget instanceof Node && element.contains(event.relatedTarget)) return;
    focused = false;
    sync();
  });
  close.addEventListener("click", hide);
  // A click anywhere on the message (not on a button, which does its own) closes it, as it always did.
  element.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || !event.target.closest("button")) hide();
  });
  element.append(text, close);

  return {
    element,
    show(message, { act, kind = "info", ms }: ToastOptions = {}) {
      stopTimer();
      over = false;
      focused = false;
      held = false;
      text.textContent = message;
      const button = act ? action(doc, act.label, { name: "act", onclick: () => (act.run(), hide()) }) : undefined;
      element.replaceChildren(text, ...(button ? [button] : []), close);
      element.dataset.kind = kind;
      element.hidden = false;
      left = ms ?? toastMs(message, kind);
      run();
    },
    hide,
    get shown() {
      return !element.hidden;
    },
    destroy() {
      stopTimer();
    },
  };
}
