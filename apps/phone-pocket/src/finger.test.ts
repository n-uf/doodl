// @vitest-environment jsdom
// What the stage counts on in the library's finger. It is the library's to keep; a new version must not lose it unnoticed.
import { attachFinger, type Finger } from "@n-uf/phone-sim/touch";
import { afterEach, beforeEach, expect, it } from "vitest";
import { framedPage, mouse, type Framed } from "./framed-mouse.testing";

let win: Framed;
let finger: Finger;
/** What lies under the finger. */
let top: string;
const heard: string[] = [];
const $ = (id: string) => win.document.getElementById(id)!;

beforeEach(() => {
  top = "one";
  win = framedPage(`<button id="one"></button><button id="two"></button>`, (doc) => doc.getElementById(top));
  for (const type of ["pointercancel", "touchstart", "touchmove", "touchend", "touchcancel", "mousedown", "mouseup", "click"])
    win.document.body.addEventListener(type, (e) => heard.push(`${type} ${(e.target as Element).id}`));
  finger = attachFinger(win);
});
afterEach(() => {
  finger.destroy();
  document.body.innerHTML = "";
  heard.length = 0;
});

it("is pressed until the button is up, also after stop()", () => {
  const seen = [finger.pressed];
  mouse.down($("one"));
  seen.push(finger.pressed);
  finger.stop();
  seen.push(finger.pressed);
  mouse.up($("one"));
  expect([...seen, finger.pressed]).toEqual([false, true, true, false]);
});

it("taps what is there after the touchend, when the page has put something else in its place", () => {
  $("one").addEventListener("touchend", (e) => {
    top = "two";
    (e.target as Element).remove();
  });
  mouse.down($("one"));
  mouse.up($("one"));
  expect(heard.slice(-3)).toEqual(["mousedown two", "mouseup two", "click two"]);
  expect(win.document.activeElement).toBe($("two"));
});

it("sends no more of a press after destroy() in the middle of it", () => {
  // the stage lets go of a page as it is left, which a listener of that page can bring about
  $("one").addEventListener("pointercancel", () => finger.destroy());
  mouse.down($("one"));
  finger.stop();
  mouse.move($("one"), 100, 180);
  mouse.up($("one"), 100, 180);
  expect(heard).toEqual(["touchstart one", "pointercancel one"]);
});
