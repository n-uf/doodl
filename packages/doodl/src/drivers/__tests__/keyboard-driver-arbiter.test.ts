// @vitest-environment jsdom
/**
 * The key arbiter (engine stage 3, n-uf/doodl#95 section 3 "Several bindings on one page"): one per window; each
 * driver with a surface joins; a press (pointerdown) on a surface marks that driver most recent; a key in the scope
 * of several drivers is acted on only by the most recently pressed of them; with no press, every driver in scope
 * acts, as before; a lone driver behaves as it always did; the window listener lives only while a driver does.
 */

import { afterEach, describe, expect, test, vi } from "vitest";
import {
  KeyboardDriver,
  type KeyboardCommand,
  type KeyboardDriverCallbacks,
  type KeyboardDriverOptions,
} from "../keyboard-driver";

const drivers: KeyboardDriver[] = [];
afterEach(() => {
  for (const d of drivers.splice(0)) d.destroy();
  document.body.innerHTML = "";
});

interface Instance {
  surface: HTMLCanvasElement;
  container: HTMLDivElement;
  commands: KeyboardCommand[];
  driver: KeyboardDriver;
}

/** A canvas in its own container in the body, with a driver on it (the `createDoodl` shape). */
function instance(options: KeyboardDriverOptions = {}, callbacks: KeyboardDriverCallbacks = {}): Instance {
  const container = document.createElement("div");
  const surface = document.createElement("canvas");
  container.appendChild(surface);
  document.body.appendChild(container);
  const commands: KeyboardCommand[] = [];
  const driver = new KeyboardDriver(
    {
      onCommand: (c) => {
        commands.push(c);
        return true;
      },
      ...callbacks,
    },
    { surface, ...options }
  );
  drivers.push(driver);
  return { surface, container, commands, driver };
}

const pressOn = (el: EventTarget): void => {
  el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, composed: true, cancelable: true }));
};

function key(el: EventTarget, k: string, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("the key arbiter", () => {
  test("with no press, every driver in scope acts, as before", () => {
    const a = instance();
    const b = instance();
    expect(key(document.body, "Delete")).toBe(true);
    expect(a.commands).toEqual(["delete"]);
    expect(b.commands).toEqual(["delete"]);
  });

  test("a lone driver acts as always, pressed or not", () => {
    const a = instance();
    expect(key(document.body, "Delete")).toBe(true);
    pressOn(a.surface);
    expect(key(document.body, "Delete")).toBe(true);
    expect(a.commands).toEqual(["delete", "delete"]);
  });

  test("after a press on one surface, a key aimed at the page acts there alone, and a press elsewhere hands it over", () => {
    const a = instance();
    const b = instance();
    pressOn(b.surface);
    key(document.body, "Delete");
    expect(a.commands).toEqual([]);
    expect(b.commands).toEqual(["delete"]);
    pressOn(a.surface);
    key(document.body, "Delete");
    expect(a.commands).toEqual(["delete"]);
    expect(b.commands).toEqual(["delete"]);
  });

  test("a key aimed at the least recent one's own canvas is still its own: only drivers whose scope holds the key compete", () => {
    const a = instance();
    const b = instance();
    pressOn(b.surface);
    expect(key(a.surface, "Delete")).toBe(true);
    expect(a.commands).toEqual(["delete"]);
    expect(b.commands).toEqual([]);
  });

  test("the most recent of the drivers in scope wins, not the most recent overall", () => {
    const a = instance();
    const b = instance();
    const c = instance({ accept: (e) => e.target !== b.surface });
    pressOn(a.surface);
    pressOn(b.surface);
    pressOn(c.surface);
    pressOn(a.surface); // a is the latest of all
    // a key aimed at b's canvas is in b's scope alone (a's scope does not hold it, c's filter refuses it): b acts
    key(b.surface, "Delete");
    expect(a.commands).toEqual([]);
    expect(b.commands).toEqual(["delete"]);
    expect(c.commands).toEqual([]);
    // a key aimed at the page is in all three scopes: a, the latest, acts alone
    key(document.body, "Delete");
    expect(a.commands).toEqual(["delete"]);
    expect(b.commands).toEqual(["delete"]);
    expect(c.commands).toEqual([]);
    // with a out of the way, c (pressed after b) beats b for a key at the page
    a.driver.destroy();
    key(document.body, "Delete");
    expect(c.commands).toEqual(["delete"]);
    expect(b.commands).toEqual(["delete"]);
  });

  test("a destroyed most recent driver is forgotten: the others act again", () => {
    const a = instance();
    const b = instance();
    pressOn(b.surface);
    key(document.body, "Delete");
    expect(a.commands).toEqual([]);
    b.driver.destroy();
    key(document.body, "Delete");
    expect(a.commands).toEqual(["delete"]);
    expect(b.commands).toEqual(["delete"]);
  });

  test("a press on something that is no driver's surface changes nothing", () => {
    const a = instance();
    const b = instance();
    const elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    pressOn(elsewhere);
    key(document.body, "Delete");
    expect(a.commands).toEqual(["delete"]);
    expect(b.commands).toEqual(["delete"]);
  });

  test("a press inside an open shadow root that holds the surface marks that driver", () => {
    const a = instance();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: "open" });
    const surface = document.createElement("canvas");
    root.appendChild(surface);
    const commands: KeyboardCommand[] = [];
    const driver = new KeyboardDriver({ onCommand: (c) => (commands.push(c), true) }, { surface });
    drivers.push(driver);
    pressOn(surface);
    key(document.body, "Delete");
    expect(commands).toEqual(["delete"]);
    expect(a.commands).toEqual([]);
  });

  test("two surfaces in one closed shadow root: a press on page 1's canvas is a press on the host, so both tie and both act", () => {
    const other = instance();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: "closed" });
    const first = document.createElement("canvas");
    const second = document.createElement("canvas");
    root.append(first, second);
    const commands: KeyboardCommand[][] = [[], []];
    [first, second].forEach((surface, i) => {
      drivers.push(new KeyboardDriver({ onCommand: (c) => (commands[i]?.push(c), true) }, { surface }));
    });
    // outside the root the press is retargeted to the host: it cannot tell the two canvases apart
    pressOn(first);
    key(document.body, "Delete");
    expect(commands).toEqual([["delete"], ["delete"]]);
    expect(other.commands).toEqual([]);
  });

  test("a press on a closed shadow host that holds the surface marks that driver (the press is retargeted to the host)", () => {
    const a = instance();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: "closed" });
    const surface = document.createElement("canvas");
    root.appendChild(surface);
    const commands: KeyboardCommand[] = [];
    const driver = new KeyboardDriver({ onCommand: (c) => (commands.push(c), true) }, { surface });
    drivers.push(driver);
    pressOn(host);
    key(document.body, "Delete");
    expect(commands).toEqual(["delete"]);
    expect(a.commands).toEqual([]);
  });

  test("the most recent driver keeps an editable field alone and a disabled one does not block the others", () => {
    const a = instance();
    const b = instance();
    pressOn(b.surface);
    const field = document.createElement("input");
    document.body.appendChild(field);
    expect(key(field, "Delete")).toBe(false);
    expect(a.commands).toEqual([]);
    expect(b.commands).toEqual([]);
    b.driver.setDisabled(true);
    key(document.body, "Delete");
    expect(a.commands).toEqual(["delete"]);
    expect(b.commands).toEqual([]);
  });

  test("the arbiter gates the commands and the extended keys, not the modifier tracking", () => {
    const onExtendedA = vi.fn(() => true);
    const onExtendedB = vi.fn(() => true);
    const onModsA = vi.fn();
    instance({}, { onExtendedCommand: onExtendedA, onModifiersChange: onModsA });
    const b = instance({}, { onExtendedCommand: onExtendedB });
    pressOn(b.surface);
    key(document.body, "ArrowLeft", { shiftKey: true });
    expect(onExtendedA).not.toHaveBeenCalled();
    expect(onExtendedB).toHaveBeenCalledTimes(1);
    expect(onModsA).toHaveBeenCalledTimes(1);
  });

  test("a driver with no surface does not take part: it hears every key, and presses do not silence it", () => {
    const a = instance();
    const onCommand = vi.fn(() => true);
    const bare = new KeyboardDriver({ onCommand }, {});
    drivers.push(bare);
    pressOn(a.surface);
    key(document.body, "Delete");
    expect(onCommand).toHaveBeenCalledTimes(1);
    expect(a.commands).toEqual(["delete"]);
  });

  test("Escape with a gesture under way is the gesture owner's, whoever was pressed last", () => {
    let busy = false;
    const a = instance({ isBusy: () => busy });
    const b = instance();
    pressOn(a.surface);
    busy = true;
    pressOn(b.surface);
    key(document.body, "Escape");
    expect(a.commands).toEqual(["escape"]);
  });

  test("a key the most recent driver hands back (false) is left to the page, and the others stay silent", () => {
    const a = instance();
    const b = instance({}, { onCommand: () => false });
    pressOn(b.surface);
    expect(key(document.body, "Delete")).toBe(false);
    expect(a.commands).toEqual([]);
  });
});

describe("the arbiter's window listener", () => {
  test("one pointerdown listener on the window while any driver is live, none after the last is destroyed", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const presses = (spy: typeof add): number => spy.mock.calls.filter(([type]) => type === "pointerdown").length;
    const a = instance();
    const b = instance();
    const c = instance();
    expect(presses(add)).toBe(1);
    a.driver.destroy();
    b.driver.destroy();
    expect(presses(remove)).toBe(0);
    c.driver.destroy();
    expect(presses(remove)).toBe(1);
    // and a driver destroyed twice, or one that never joined, does not remove it again
    c.driver.destroy();
    expect(presses(remove)).toBe(1);
    const d = instance();
    expect(presses(add)).toBe(2);
    d.driver.destroy();
    add.mockRestore();
    remove.mockRestore();
  });

  test("a driver without a surface adds no pointerdown listener", () => {
    const add = vi.spyOn(window, "addEventListener");
    drivers.push(new KeyboardDriver({}, {}));
    expect(add.mock.calls.filter(([type]) => type === "pointerdown")).toHaveLength(0);
    add.mockRestore();
  });

  test("the arbiter never stops propagation of a key or a press", () => {
    const keys = vi.fn();
    const presses = vi.fn();
    document.addEventListener("keydown", keys);
    document.addEventListener("pointerdown", presses);
    const a = instance();
    pressOn(a.surface);
    key(a.surface, "Delete");
    document.removeEventListener("keydown", keys);
    document.removeEventListener("pointerdown", presses);
    expect(presses).toHaveBeenCalledTimes(1);
    expect(keys).toHaveBeenCalledTimes(1);
  });
});
