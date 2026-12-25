// @vitest-environment jsdom
import { attachFinger, type Finger } from "@n-uf/phone-sim/touch";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { answerFor, fingerPressed } from "./finger-pressed";
import { framedPage, mouse, type Framed } from "./framed-mouse.testing";
import { escapeEndsPress } from "./press-escape";

let win: Framed;
let finger: Finger;
const heard: string[] = [];
const words = () => win.document.querySelector("p")!;
const both = () => [fingerPressed(window), fingerPressed(win)];
const ends: (() => void)[] = [];
/** Closes something at Escape, as a page does that asks first; it listens from before the press. */
function closesIn(page: Window) {
  const close = vi.fn();
  const onKey = (e: KeyboardEvent) => void (e.key === "Escape" && !fingerPressed(page) && close());
  page.addEventListener("keydown", onKey, true);
  ends.push(() => page.removeEventListener("keydown", onKey, true));
  return close;
}
const escape = (page: Framed) => page.document.body.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

beforeEach(() => {
  win = framedPage("<p>words</p>", (doc) => doc.querySelector("p"));
  win.frameElement!.className = "pp-frame";
  for (const type of ["touchstart", "touchend", "touchcancel"]) win.addEventListener(type, () => heard.push(type), true);
});
afterEach(() => {
  finger?.destroy();
  ends.splice(0).forEach((end) => end());
  document.body.innerHTML = "";
  heard.length = 0;
});
const attach = () => {
  finger = attachFinger(win);
  answerFor(win.frameElement!, () => finger.pressed);
};

it("is no without a stage that answers; with one it is asked anew each time, in the phone and around it", () => {
  expect(both()).toEqual([false, false]);
  attach();
  expect(both()).toEqual([false, false]);
  mouse.down(words());
  expect(both()).toEqual([true, true]);
  mouse.up(words());
  expect(both()).toEqual([false, false]);
});

it("Escape with the focus outside gives up a press that has not moved, and closes nothing there; the next one does", () => {
  const close = closesIn(window);
  attach();
  mouse.down(words());
  escape(window as Framed);
  expect([heard, close.mock.calls.length]).toEqual([["touchstart", "touchcancel"], 0]);
  mouse.up(words());
  escape(window as Framed);
  expect([heard, close.mock.calls.length]).toEqual([["touchstart", "touchcancel"], 1]);
});

it("Escape in the phone closes nothing that listened there before the finger came", () => {
  const close = closesIn(win);
  attach();
  ends.push(escapeEndsPress(win, finger));
  mouse.down(words());
  escape(win);
  expect([heard, close.mock.calls.length]).toEqual([["touchstart", "touchcancel"], 0]);
  mouse.up(words());
  escape(win);
  expect(close).toHaveBeenCalledOnce();
});
