// @vitest-environment jsdom
import { attachFinger } from "@n-uf/phone-sim/touch";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { escapeEndsDrag } from "./drag-escape";

/** What the finger tells the page; events made here are not trusted, as its own are not. */
const touch = (type: string) => document.body.dispatchEvent(new Event(type, { bubbles: true }));
const escape = (key = "Escape") => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  document.body.dispatchEvent(e);
  return e.defaultPrevented;
};
const stop = vi.fn();
/** Something the page has open; it was opened after the page was loaded. */
const open = vi.fn();
let end: () => void;

beforeEach(() => {
  end = escapeEndsDrag(window, stop);
  window.addEventListener("keydown", open, true);
});
afterEach(() => {
  end();
  window.removeEventListener("keydown", open, true);
  vi.clearAllMocks();
});

it("ends the drag, and nothing else hears the key", () => {
  touch("touchstart");
  touch("touchmove");
  expect(escape()).toBe(true);
  expect([stop.mock.calls.length, open.mock.calls.length]).toEqual([1, 0]);
  // the next one is for the page, though the button is still down
  expect(escape()).toBe(false);
  expect([stop.mock.calls.length, open.mock.calls.length]).toEqual([1, 1]);
});

it.each([["before a press", []], ["in a press that has not moved", ["touchstart"]], ["after a drag", ["touchstart", "touchmove", "touchend"]], ["after one taken away", ["touchmove", "touchcancel"]]])("%s the key is the page's", (_when, events) => {
  events.forEach(touch);
  expect(escape()).toBe(false);
  expect([stop.mock.calls.length, open.mock.calls.length]).toEqual([0, 1]);
});

it("leaves other keys alone, and everything once it has ended", () => {
  touch("touchmove");
  expect(escape("a")).toBe(false);
  end();
  expect(escape()).toBe(false);
  expect(stop).not.toHaveBeenCalled();
});

it("the library has the finger this is for", () => {
  const finger = attachFinger(window);
  expect(finger).toMatchObject({ stop: expect.any(Function), destroy: expect.any(Function) });
  finger.destroy();
});
