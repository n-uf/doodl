// @vitest-environment jsdom
import { attachFinger, type Finger } from "@n-uf/phone-sim/touch";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { framedPage, mouse, type Framed } from "./framed-mouse.testing";
import { escapeEndsPress } from "./press-escape";

let win: Framed;
let finger: Finger;
let end: () => void;
/** Something the page has open: opened after the page was loaded, and before the press. */
const open = vi.fn();
const heard: string[] = [];
const words = () => win.document.querySelector("p")!;
const press = (key = "Escape", repeat = false) => {
  const e = new win.KeyboardEvent("keydown", { key, repeat, bubbles: true, cancelable: true });
  win.document.body.dispatchEvent(e);
  return e.defaultPrevented;
};

beforeEach(() => {
  win = framedPage("<p>words</p><input>", (doc) => doc.querySelector("p"));
  finger = attachFinger(win);
  end = escapeEndsPress(win, finger);
  win.addEventListener("keydown", open, true);
  for (const type of ["touchstart", "touchend", "touchcancel"]) win.addEventListener(type, () => heard.push(type), true);
});
afterEach(() => {
  finger.destroy();
  document.body.innerHTML = "";
  heard.length = 0;
  vi.clearAllMocks();
});

it.each([["that has moved", true], ["that has not", false]])("gives up a press %s, and nothing else hears the key", (_which, moves) => {
  mouse.down(words());
  if (moves) mouse.move(words(), 100, 160);
  expect(press()).toBe(true);
  expect(open).not.toHaveBeenCalled();
  expect(heard).toEqual(["touchstart", "touchcancel"]);
  mouse.up(words(), 100, 160);
  expect(heard).toEqual(["touchstart", "touchcancel"]);
});

it("keeps the key until the button is up, so that holding it down closes nothing; the next one is the page's", () => {
  mouse.down(words());
  press();
  expect([press("Escape", true), press()]).toEqual([true, true]);
  expect(open).not.toHaveBeenCalled();
  expect(heard).toEqual(["touchstart", "touchcancel"]);
  mouse.up(words());
  expect(press()).toBe(false);
  expect(open).toHaveBeenCalledOnce();
});

it("leaves the key to the page without a press, and in one that stays the mouse's own", () => {
  expect(press()).toBe(false);
  mouse.down(win.document.querySelector("input")!);
  expect(press()).toBe(false);
  expect(open).toHaveBeenCalledTimes(2);
});

it("leaves other keys alone, and everything once it has ended", () => {
  mouse.down(words());
  expect(press("a")).toBe(false);
  end();
  press();
  expect(open).toHaveBeenCalledTimes(2);
});
