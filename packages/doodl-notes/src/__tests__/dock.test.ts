/** The dock's parts that need no layout, in jsdom: the one pair of undo and redo in the bar that is shown. (Its place, size and turning are in `__e2e__`.) */
import { afterEach, expect, it } from "vitest";
import { mount } from "../overlay";
import type { NotesOverlay } from "../overlay";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
let overlay: NotesOverlay;
afterEach(() => {
  overlay.unmount();
  page.close();
});

const all = <T extends HTMLElement>(selector: string): T[] => [...overlay.host.shadowRoot!.querySelectorAll<T>(selector)];
const one = <T extends HTMLElement>(selector: string): T => {
  const [found, ...more] = all<T>(selector);
  expect([found !== undefined, more.length], selector).toEqual([true, 0]);
  return found!;
};
/** The buttons of the group that is shown, by what they are. */
const row = (): string[] =>
  all<HTMLElement>(".group:not([hidden]):not(.addons) button:not(.swatch)").map((button) => ["launcher", "undo", "redo", "notes-list", "show-text", "share", "handoff", "tool", "done"].find((name) => button.classList.contains(name))!);

function start(): void {
  page = openPage(`<main id="main" data-box="0 0 600 400"><p id="p" data-box="0 0 600 200">Some words here</p></main>`);
  overlay = mount();
}
function draw(): void {
  one('.tool[data-tool="rect"]').click();
  page.drag(
    () => one("canvas.draw"),
    [
      [40, 60],
      [120, 90],
      [220, 120],
    ],
  );
}

it("undo and redo are one pair, after [+] at rest and before [Done] while notes are added", () => {
  start();
  const pair = [one(".undo"), one(".redo")];
  expect(row()).toEqual(["launcher", "undo", "redo", "notes-list", "show-text", "share", "handoff"]);
  overlay.startDrawing();
  expect([one(".undo"), one(".redo")]).toEqual(pair);
  expect(row()).toEqual(["tool", "tool", "tool", "tool", "tool", "undo", "redo", "done"]);
  overlay.stopDrawing();
  expect(row()).toEqual(["launcher", "undo", "redo", "notes-list", "show-text", "share", "handoff"]);
});

it("each is named for its step, off when there is none, and does the same in both bars", () => {
  start();
  const state = () => [one(".undo"), one(".redo")].map((button) => `${button.getAttribute("aria-label")}, ${button.getAttribute("aria-disabled") === "true" ? "off" : "on"}`);
  const count = (): number => overlay.getDocument().notes.length;
  expect(state()).toEqual(["Undo, off", "Redo, off"]);
  overlay.startDrawing();
  draw();
  // (Not while the note's box is open.)
  expect(state()).toEqual(["Undo, off", "Redo, off"]);
  one(".comment textarea").dispatchEvent(new page.win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, composed: true }));
  expect(state()).toEqual(["Undo: add note 1, on", "Redo, off"]);
  one(".undo").click();
  expect([count(), ...state()]).toEqual([0, "Undo, off", "Redo: add note 1, on"]);
  overlay.stopDrawing();
  expect(state()).toEqual(["Undo, off", "Redo: add note 1, on"]);
  one(".redo").click();
  expect([count(), ...state()]).toEqual([1, "Undo: add note 1, on", "Redo, off"]);
});

it("the focus goes to the tool when adding starts from one of them, and to [+] when it ends there", () => {
  start();
  const focused = (): string => overlay.host.shadowRoot!.activeElement!.className;
  one(".undo").focus();
  overlay.startDrawing();
  expect(focused()).toBe("tool");
  one(".redo").focus();
  overlay.stopDrawing();
  expect(focused()).toBe("primary launcher");
});
