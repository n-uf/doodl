// @vitest-environment jsdom
/**
 * KeyboardDriver `accept`: the per-event scope filter (engine stage 3, n-uf/doodl#95 section 17). Its default is
 * the surface check, unchanged; a function given replaces it, so a binder can supply its own scope (a root) later.
 */

import { afterEach, describe, expect, test, vi } from "vitest";
import { KeyboardDriver, type KeyboardCommand } from "../keyboard-driver";

afterEach(() => {
  document.body.innerHTML = "";
});

function press(el: EventTarget, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event;
}

function page(): { surface: HTMLCanvasElement; link: HTMLAnchorElement } {
  const container = document.createElement("div");
  const surface = document.createElement("canvas");
  const link = document.createElement("a");
  container.appendChild(surface);
  document.body.append(container, link);
  return { surface, link };
}

describe("the accept filter", () => {
  test("by default the surface check decides: a key aimed at a site link is left alone, one aimed at the page acts", () => {
    const { surface, link } = page();
    const onCommand = vi.fn<(c: KeyboardCommand) => boolean>(() => true);
    const driver = new KeyboardDriver({ onCommand }, { surface });
    expect(press(link, "Delete").defaultPrevented).toBe(false);
    expect(press(document.body, "Delete").defaultPrevented).toBe(true);
    expect(onCommand).toHaveBeenCalledTimes(1);
    driver.destroy();
  });

  test("a function given replaces the surface check, and gets the key event", () => {
    const { surface, link } = page();
    const onCommand = vi.fn<(c: KeyboardCommand) => boolean>(() => true);
    const seen: KeyboardEvent[] = [];
    const driver = new KeyboardDriver(
      { onCommand },
      {
        surface,
        accept: (event) => {
          seen.push(event);
          return event.target === link;
        },
      }
    );
    // the link is outside the surface's container, yet accepted; the body is in the surface's scope, yet refused
    expect(press(link, "Delete").defaultPrevented).toBe(true);
    expect(press(document.body, "Delete").defaultPrevented).toBe(false);
    expect(press(surface, "Delete").defaultPrevented).toBe(false);
    expect(onCommand).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(3);
    driver.destroy();
  });

  test("with no surface and no filter everything is in scope, as before", () => {
    const { link } = page();
    const onCommand = vi.fn<(c: KeyboardCommand) => boolean>(() => true);
    const driver = new KeyboardDriver({ onCommand }, {});
    expect(press(link, "Delete").defaultPrevented).toBe(true);
    driver.destroy();
  });

  test("a refused key is no command, and the editable-field rule still comes first for an accepted one", () => {
    const { surface } = page();
    const field = document.createElement("input");
    document.body.appendChild(field);
    const onCommand = vi.fn<(c: KeyboardCommand) => boolean>(() => true);
    const driver = new KeyboardDriver({ onCommand }, { surface, accept: () => true });
    expect(press(field, "Delete").defaultPrevented).toBe(false);
    expect(onCommand).not.toHaveBeenCalled();
    driver.destroy();
  });

  test("Escape during a gesture is still heard wherever the filter says no", () => {
    const { surface, link } = page();
    const onCommand = vi.fn<(c: KeyboardCommand) => boolean>(() => true);
    const driver = new KeyboardDriver({ onCommand }, { surface, accept: () => false, isBusy: () => true });
    expect(press(link, "Escape").defaultPrevented).toBe(true);
    expect(press(link, "Delete").defaultPrevented).toBe(false);
    expect(onCommand.mock.calls).toEqual([["escape"]]);
    driver.destroy();
  });

  test("the driver never stops propagation", () => {
    const { surface } = page();
    const reached = vi.fn();
    window.addEventListener("keydown", reached);
    const driver = new KeyboardDriver({ onCommand: () => true }, { target: document.body, surface });
    const event = press(surface, "z", { ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(reached).toHaveBeenCalledTimes(1);
    driver.destroy();
    window.removeEventListener("keydown", reached);
  });
});
