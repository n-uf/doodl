// @vitest-environment jsdom
/**
 * KeyboardDriver against a real DOM: the editable-target guard must look at
 * the event's original target (composedPath()[0]), not the retargeted one a
 * window listener sees for events from inside a shadow root.
 */

import { afterEach, describe, expect, test, vi } from "vitest";
import {
  KeyboardDriver,
  getKeyboardEventTarget,
  isEditableKeyboardTarget,
} from "../keyboard-driver";

afterEach(() => {
  document.body.innerHTML = "";
});

/** Dispatch a bubbling, composed, cancelable keydown; true when NOT prevented. */
function press(
  el: Element,
  key: string,
  init: KeyboardEventInit = {}
): { event: KeyboardEvent; prevented: boolean } {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init,
  });
  el.dispatchEvent(event);
  return { event, prevented: event.defaultPrevented };
}

function shadowHost(inner: string): { host: HTMLElement; inside: Element } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = inner;
  return { host, inside: root.firstElementChild as Element };
}

describe("keyboard guard with shadow roots", () => {
  test("a window listener sees the shadow host as event.target", () => {
    const { inside, host } = shadowHost("<textarea></textarea>");
    let seen: EventTarget | null = null;
    const onKey = (e: Event): void => {
      seen = e.target;
      expect(getKeyboardEventTarget(e)).toBe(inside);
    };
    window.addEventListener("keydown", onKey);
    press(inside, "a");
    window.removeEventListener("keydown", onKey);

    // Retargeted: this is why event.target alone is not enough.
    expect(seen).toBe(host);
    expect(isEditableKeyboardTarget(host)).toBe(false);
  });

  test("Backspace / Escape / Ctrl+Z from a textarea in a shadow root are not prevented", () => {
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver({ onCommand }, { target: window });
    const { inside } = shadowHost("<textarea></textarea>");

    expect(press(inside, "Backspace").prevented).toBe(false);
    expect(press(inside, "Escape").prevented).toBe(false);
    expect(press(inside, "z", { ctrlKey: true }).prevented).toBe(false);
    expect(onCommand).not.toHaveBeenCalled();
    driver.destroy();
  });

  test("the same keys from a non-editable element in a shadow root still run", () => {
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver({ onCommand }, { target: window });
    const { inside } = shadowHost("<div></div>");

    expect(press(inside, "Backspace").prevented).toBe(true);
    expect(onCommand).toHaveBeenCalledWith("delete");
    driver.destroy();
  });
});

describe("editable elements in the light DOM", () => {
  test("select and contenteditable keep their keys", () => {
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver({ onCommand }, { target: window });

    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(select, editable);

    expect(press(select, "Backspace").prevented).toBe(false);
    expect(press(editable, "Backspace").prevented).toBe(false);
    expect(onCommand).not.toHaveBeenCalled();
    driver.destroy();
  });

  test('contenteditable="false" is not editable', () => {
    const el = document.createElement("div");
    el.setAttribute("contenteditable", "false");
    expect(isEditableKeyboardTarget(el)).toBe(false);
  });
});
