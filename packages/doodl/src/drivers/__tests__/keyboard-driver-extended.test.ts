// @vitest-environment jsdom
/**
 * KeyboardDriver `onExtendedCommand`: select-all and arrow nudge, detected only
 * when the callback is set, and the key's default prevented only when the
 * callback says it used the command. The undo/redo keys stay as they were.
 */

import { afterEach, describe, expect, test, vi } from "vitest";
import {
  KEYBOARD_NUDGE_STEP,
  KEYBOARD_NUDGE_STEP_SHIFT,
  KeyboardDriver,
  type ExtendedKeyboardCommand,
  type KeyboardCommand,
} from "../keyboard-driver";
import * as root from "../../../index";

afterEach(() => {
  document.body.innerHTML = "";
});

/** Dispatch a bubbling, composed, cancelable keydown at `el`. */
function press(
  el: Element,
  key: string,
  init: KeyboardEventInit = {}
): { prevented: boolean } {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init,
  });
  el.dispatchEvent(event);
  return { prevented: event.defaultPrevented };
}

function setup(used: boolean | (() => boolean) = true) {
  const container = document.createElement("div");
  const surface = document.createElement("canvas");
  container.appendChild(surface);
  document.body.appendChild(container);
  const onExtendedCommand = vi.fn<(c: ExtendedKeyboardCommand) => boolean>(() =>
    typeof used === "function" ? used() : used
  );
  const onCommand = vi.fn<(c: KeyboardCommand) => boolean>(() => true);
  const driver = new KeyboardDriver(
    { onCommand, onExtendedCommand },
    { target: window, surface }
  );
  return { surface, onExtendedCommand, onCommand, driver };
}

describe("onExtendedCommand: select all", () => {
  test("Ctrl+A and Cmd+A ask for selectAll", () => {
    const { surface, onExtendedCommand, driver } = setup();
    press(surface, "a", { ctrlKey: true });
    press(surface, "a", { metaKey: true });
    expect(onExtendedCommand.mock.calls).toEqual([["selectAll"], ["selectAll"]]);
    driver.destroy();
  });

  test("Caps Lock Ctrl+A ('A' without Shift) is select-all too", () => {
    const { surface, onExtendedCommand, driver } = setup();
    press(surface, "A", { ctrlKey: true });
    expect(onExtendedCommand).toHaveBeenCalledWith("selectAll");
    driver.destroy();
  });

  test("Ctrl+Shift+A is not select-all: not asked, not prevented", () => {
    const { surface, onExtendedCommand, driver } = setup();
    expect(press(surface, "A", { ctrlKey: true, shiftKey: true }).prevented).toBe(false);
    expect(onExtendedCommand).not.toHaveBeenCalled();
    driver.destroy();
  });

  test("Ctrl+Alt+A is not select-all", () => {
    const { surface, onExtendedCommand, driver } = setup();
    press(surface, "a", { ctrlKey: true, altKey: true });
    expect(onExtendedCommand).not.toHaveBeenCalled();
    driver.destroy();
  });
});

describe("onExtendedCommand: nudge", () => {
  test("an arrow nudges by 1 in its direction", () => {
    const { surface, onExtendedCommand, driver } = setup();
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
      press(surface, key);
    }
    expect(onExtendedCommand.mock.calls.map(([c]) => c)).toEqual([
      { nudge: [-1, 0] },
      { nudge: [1, 0] },
      { nudge: [0, -1] },
      { nudge: [0, 1] },
    ]);
    driver.destroy();
  });

  test("Shift nudges by 10", () => {
    const { surface, onExtendedCommand, driver } = setup();
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
      press(surface, key, { shiftKey: true });
    }
    expect(onExtendedCommand.mock.calls.map(([c]) => c)).toEqual([
      { nudge: [-10, 0] },
      { nudge: [10, 0] },
      { nudge: [0, -10] },
      { nudge: [0, 10] },
    ]);
    driver.destroy();
  });

  test("the steps are exported from the package root", () => {
    expect(KEYBOARD_NUDGE_STEP).toBe(1);
    expect(KEYBOARD_NUDGE_STEP_SHIFT).toBe(10);
    expect(root.KEYBOARD_NUDGE_STEP).toBe(KEYBOARD_NUDGE_STEP);
    expect(root.KEYBOARD_NUDGE_STEP_SHIFT).toBe(KEYBOARD_NUDGE_STEP_SHIFT);
  });

  test("an arrow with Ctrl, Cmd or Alt is not a nudge", () => {
    const { surface, onExtendedCommand, driver } = setup();
    press(surface, "ArrowLeft", { ctrlKey: true });
    press(surface, "ArrowLeft", { metaKey: true });
    press(surface, "ArrowLeft", { altKey: true });
    expect(onExtendedCommand).not.toHaveBeenCalled();
    driver.destroy();
  });
});

describe("onExtendedCommand: prevent default", () => {
  test("only when the callback returns true", () => {
    let used = true;
    const { surface, driver } = setup(() => used);
    expect(press(surface, "a", { ctrlKey: true }).prevented).toBe(true);
    expect(press(surface, "ArrowRight").prevented).toBe(true);
    used = false;
    expect(press(surface, "a", { ctrlKey: true }).prevented).toBe(false);
    expect(press(surface, "ArrowRight").prevented).toBe(false);
    driver.destroy();
  });

  test("without the callback arrows and Ctrl+A are left alone and no command is asked", () => {
    const surface = document.createElement("canvas");
    document.body.appendChild(surface);
    const onCommand = vi.fn(() => true);
    const driver = new KeyboardDriver({ onCommand }, { target: window, surface });
    expect(press(surface, "a", { ctrlKey: true }).prevented).toBe(false);
    expect(press(surface, "ArrowLeft").prevented).toBe(false);
    expect(onCommand).not.toHaveBeenCalled();
    driver.destroy();
  });

  test("the four existing commands do not reach onExtendedCommand", () => {
    const { surface, onExtendedCommand, onCommand, driver } = setup();
    press(surface, "z", { ctrlKey: true });
    press(surface, "Delete");
    press(surface, "Escape");
    expect(onCommand.mock.calls.map(([c]) => c)).toEqual(["undo", "delete", "escape"]);
    expect(onExtendedCommand).not.toHaveBeenCalled();
    driver.destroy();
  });
});

describe("onExtendedCommand: targets", () => {
  test("a key typed in an editable element is ignored", () => {
    const { onExtendedCommand, driver } = setup();
    const field = document.createElement("input");
    const area = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(field, area, editable);
    for (const el of [field, area, editable]) {
      expect(press(el, "a", { ctrlKey: true }).prevented).toBe(false);
      expect(press(el, "ArrowLeft").prevented).toBe(false);
    }
    expect(onExtendedCommand).not.toHaveBeenCalled();
    driver.destroy();
  });

  test("a key aimed at a host element outside the drawing's scope is ignored", () => {
    const { onExtendedCommand, driver } = setup();
    const link = document.createElement("a");
    link.href = "#elsewhere";
    document.body.appendChild(link);
    expect(press(link, "a", { ctrlKey: true }).prevented).toBe(false);
    expect(press(link, "ArrowDown", { shiftKey: true }).prevented).toBe(false);
    expect(onExtendedCommand).not.toHaveBeenCalled();
    driver.destroy();
  });

  test("a disabled driver asks nothing", () => {
    const { surface, onExtendedCommand, driver } = setup();
    driver.setDisabled(true);
    expect(press(surface, "ArrowUp").prevented).toBe(false);
    expect(onExtendedCommand).not.toHaveBeenCalled();
    driver.destroy();
  });
});

describe("undo and redo keys", () => {
  // Stage 3 (section 15 item 5): the matcher is case-insensitive for an ASCII letter, so a real Ctrl+Shift+Z
  // (key "Z") is a redo and Ctrl+Z with Caps Lock (key "Z", no Shift) is an undo. Develop matched "z" only.
  test("Ctrl+Shift+Z ('Z') redoes and Caps Lock Ctrl+Z ('Z') undoes", () => {
    const { surface, onCommand, driver } = setup();
    expect(press(surface, "Z", { ctrlKey: true, shiftKey: true }).prevented).toBe(true);
    expect(press(surface, "Z", { ctrlKey: true }).prevented).toBe(true);
    expect(onCommand.mock.calls.map(([c]) => c)).toEqual(["redo", "undo"]);
    driver.destroy();
  });

  test("Ctrl+Z undoes, Ctrl+Y redoes, and Ctrl+Shift+z redoes", () => {
    const { surface, onCommand, driver } = setup();
    press(surface, "z", { ctrlKey: true });
    press(surface, "y", { ctrlKey: true });
    press(surface, "z", { ctrlKey: true, shiftKey: true });
    expect(onCommand.mock.calls.map(([c]) => c)).toEqual(["undo", "redo", "redo"]);
    driver.destroy();
  });
});
