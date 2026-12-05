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

  test('contenteditable="plaintext-only" is editable', () => {
    const el = document.createElement("div");
    el.setAttribute("contenteditable", "plaintext-only");
    expect(isEditableKeyboardTarget(el)).toBe(true);
  });
});

describe("text roles and closed shadow roots", () => {
  test("role textbox, searchbox and combobox are editable; other roles are not", () => {
    for (const role of ["textbox", "searchbox", "combobox", "TextBox", " textbox ", "textbox presentation"]) {
      const el = document.createElement("div");
      el.setAttribute("role", role);
      expect(isEditableKeyboardTarget(el), role).toBe(true);
    }
    for (const role of ["button", "link", "dialog", "listbox", "presentation textbox", ""]) {
      const el = document.createElement("div");
      el.setAttribute("role", role);
      expect(isEditableKeyboardTarget(el), role).toBe(false);
    }
  });

  test("a custom element with a closed shadow root is editable, one with an open root or a built-in is not", () => {
    class ClosedHost extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: "closed" }).innerHTML = "<input>";
      }
    }
    class OpenHost extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: "open" }).innerHTML = "<input>";
      }
    }
    customElements.define("closed-host-a", ClosedHost);
    customElements.define("open-host-a", OpenHost);

    expect(isEditableKeyboardTarget(document.createElement("closed-host-a"))).toBe(true);
    expect(isEditableKeyboardTarget(document.createElement("open-host-a"))).toBe(false);
    // a built-in element has a null shadowRoot too, and stays non-editable
    expect(isEditableKeyboardTarget(document.createElement("div"))).toBe(false);
    expect(isEditableKeyboardTarget(document.createElement("a"))).toBe(false);
  });

  test("the closed-shadow rule never applies to the surface or its ancestors, through shadow hosts", () => {
    const board = document.createElement("my-board-a");
    const inner = document.createElement("div");
    const canvas = document.createElement("canvas");
    inner.appendChild(canvas);
    board.appendChild(inner);
    const other = document.createElement("my-board-b");
    document.body.append(board, other);

    // no surface: a light-DOM custom element reads as a hidden field
    expect(isEditableKeyboardTarget(board)).toBe(true);
    expect(isEditableKeyboardTarget(board, canvas)).toBe(false);
    expect(isEditableKeyboardTarget(inner, canvas)).toBe(false);
    // an unrelated one still is
    expect(isEditableKeyboardTarget(other, canvas)).toBe(true);

    // canvas inside an (open) shadow root of a host: the host is an ancestor too
    class Holder extends HTMLElement {}
    customElements.define("holder-a", Holder);
    const holder = document.createElement("holder-a");
    const c2 = document.createElement("canvas");
    holder.attachShadow({ mode: "open" }).appendChild(c2);
    document.body.appendChild(holder);
    expect(isEditableKeyboardTarget(holder, c2)).toBe(false);
  });

  test("Backspace / Escape / Ctrl+Z from an input in a closed shadow root are not prevented", () => {
    class ClosedHost2 extends HTMLElement {
      inner: HTMLInputElement;
      constructor() {
        super();
        this.inner = document.createElement("input");
        this.attachShadow({ mode: "closed" }).appendChild(this.inner);
      }
    }
    customElements.define("closed-host-b", ClosedHost2);
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver({ onCommand }, { target: window });
    const host = document.createElement("closed-host-b") as ClosedHost2;
    document.body.appendChild(host);

    expect(press(host.inner, "Backspace").prevented).toBe(false);
    expect(press(host.inner, "Escape").prevented).toBe(false);
    expect(press(host.inner, "z", { ctrlKey: true }).prevented).toBe(false);
    expect(onCommand).not.toHaveBeenCalled();
    driver.destroy();
  });
});

describe("the drawing surface scope", () => {
  function setup() {
    const container = document.createElement("div");
    const surface = document.createElement("canvas");
    const inside = document.createElement("button");
    container.append(surface, inside);
    const outside = document.createElement("a");
    outside.href = "#z";
    document.body.append(container, outside);
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver({ onCommand }, { target: window, surface });
    return { container, surface, inside, outside, onCommand, driver };
  }

  test("acts on the surface, the page and the container, not on other host elements", () => {
    const { surface, inside, outside, onCommand, driver } = setup();

    expect(press(surface, "Escape").prevented).toBe(true);
    expect(press(inside, "Escape").prevented).toBe(true);
    expect(press(document.body, "Escape").prevented).toBe(true);
    expect(press(document.documentElement, "Escape").prevented).toBe(true);
    expect(onCommand).toHaveBeenCalledTimes(4);

    expect(press(outside, "Escape").prevented).toBe(false);
    expect(press(outside, "Backspace").prevented).toBe(false);
    expect(press(outside, "z", { ctrlKey: true }).prevented).toBe(false);
    expect(onCommand).toHaveBeenCalledTimes(4);
    driver.destroy();
  });

  test("isBusy lets Escape (only) through from other host elements, not from editable ones", () => {
    let busy = false;
    const container = document.createElement("div");
    const surface = document.createElement("canvas");
    container.appendChild(surface);
    const outside = document.createElement("a");
    outside.href = "#q";
    const field = document.createElement("input");
    document.body.append(container, outside, field);
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver(
      { onCommand },
      { target: window, surface, isBusy: () => busy }
    );

    expect(press(outside, "Escape").prevented).toBe(false);
    busy = true;
    expect(press(outside, "Escape").prevented).toBe(true);
    expect(onCommand).toHaveBeenLastCalledWith("escape");
    expect(press(outside, "Delete").prevented).toBe(false);
    expect(press(outside, "z", { ctrlKey: true }).prevented).toBe(false);
    expect(press(field, "Escape").prevented).toBe(false);
    expect(onCommand).toHaveBeenCalledTimes(1);
    driver.destroy();
  });

  test("modifiers still follow keys aimed at other elements", () => {
    const { outside, driver } = setup();
    press(outside, "Shift", { shiftKey: true });
    expect(driver.getModifiers().shift).toBe(true);
    driver.destroy();
  });

  test("a surface straight in the body: only the surface and the page are in scope", () => {
    const surface = document.createElement("canvas");
    const sibling = document.createElement("button");
    document.body.append(surface, sibling);
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver({ onCommand }, { target: window, surface });

    expect(press(sibling, "Delete").prevented).toBe(false);
    expect(press(surface, "Delete").prevented).toBe(true);
    expect(press(document.body, "Delete").prevented).toBe(true);
    expect(onCommand).toHaveBeenCalledTimes(2);
    driver.destroy();
  });

  test("a surface that is the first child of a shadow root: only the surface is in scope", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: "open" });
    const surface = document.createElement("canvas");
    const sibling = document.createElement("button");
    root.append(surface, sibling);
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver({ onCommand }, { target: window, surface });

    expect(press(sibling, "Delete").prevented).toBe(false);
    expect(press(surface, "Delete").prevented).toBe(true);
    driver.destroy();
  });
});
