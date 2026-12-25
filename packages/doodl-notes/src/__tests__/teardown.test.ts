/** Nothing of the overlay stays on the page's window and document when it goes, whatever was open or under way. (The same in a real browser, with timers, frames and observers: `lifecycle.e2e.test.ts`.) */
import { afterEach, beforeEach, expect, it } from "vitest";
import { mount } from "../overlay";
import type { NotesOverlay } from "../overlay";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
let overlay: NotesOverlay;
/** The listeners on the window and the document now. */
let listening: { target: string; type: string; run: unknown; capture: boolean }[];

beforeEach(() => {
  page = openPage(`<main data-box="0 0 600 400"><p id="p" data-box="0 0 600 200">Some words here</p></main>`);
  listening = [];
  // (jsdom's own selector engine listens to the window from its first use on: before the count.)
  page.doc.body.closest(":focus");
  const proto = page.win.EventTarget.prototype;
  const { addEventListener: add, removeEventListener: remove } = proto;
  const nameOf = (target: EventTarget): string | undefined => (target === page.win ? "window" : target === page.doc ? "document" : undefined);
  const captures = (options: boolean | EventListenerOptions | undefined): boolean => (typeof options === "object" ? options.capture === true : options === true);
  const drop = (target: string | undefined, type: string, run: unknown, capture: boolean): void => {
    listening = listening.filter((each) => !(each.target === target && each.type === type && each.run === run && each.capture === capture));
  };
  proto.addEventListener = function (this: EventTarget, type, run, options) {
    // (jsdom's own window is what `this` is not, when it is called as a global.)
    const target = nameOf(this ?? page.win);
    const { signal = undefined, once = false } = typeof options === "object" ? options : {};
    if (target && run && !signal?.aborted) {
      drop(target, type, run, captures(options));
      listening.push({ target, type, run, capture: captures(options) });
      signal?.addEventListener("abort", () => drop(target, type, run, captures(options)));
      if (once) add.call(this ?? page.win, type, () => drop(target, type, run, captures(options)), { once, capture: captures(options) });
    }
    return add.call(this ?? page.win, type, run, options);
  };
  proto.removeEventListener = function (this: EventTarget, type, run, options) {
    drop(nameOf(this ?? page.win), type, run, captures(options));
    return remove.call(this ?? page.win, type, run, options);
  };
});
afterEach(() => page.close());

const names = (): string[] => listening.map(({ target, type }) => `${target}:${type}`).sort();
const query = <T extends HTMLElement>(selector: string): T => overlay.host.shadowRoot!.querySelector<T>(selector)!;
const canvas = (): HTMLElement => query("canvas.draw");
function draw(): void {
  overlay.startDrawing();
  page.drag(canvas, [
    [40, 60],
    [120, 90],
    [220, 120],
  ]);
}

it("hears the listeners it is to count", () => {
  overlay = mount();
  expect(names()).toContain("window:keydown");
  expect(names()).toContain("document:visibilitychange");
  overlay.unmount();
  expect(names()).toEqual([]);
});

it("with the comment box of a new note open", () => {
  overlay = mount();
  draw();
  expect(query(".comment")).not.toBeNull();
  overlay.unmount();
  expect(names()).toEqual([]);
});

it("in the middle of a stroke, of a drag of a box and of an edit of a note's comment", async () => {
  overlay = mount();
  overlay.startDrawing();
  page.pointer(canvas(), "down", 40, 60);
  page.pointer(canvas(), "move", 120, 90);
  overlay.unmount();
  expect(names()).toEqual([]);

  overlay = mount();
  draw();
  const grip = query(".comment .grip");
  page.pointer(grip, "down", 10, 10);
  page.pointer(grip, "move", 60, 60);
  expect(query(".comment").classList.contains("dragging")).toBe(true);
  expect(names()).toContain("window:wheel");
  overlay.unmount();
  expect(names()).toEqual([]);

  overlay = mount();
  await page.settle();
  query(".badge").click();
  query(".card .text").click();
  expect(query(".card textarea")).not.toBeNull();
  overlay.unmount();
  expect(names()).toEqual([]);
});

it("in the middle of a drag of a mark, with a tool picked for its release", async () => {
  overlay = mount();
  draw();
  const key = (key: string): void =>
    void page.doc.body.dispatchEvent(new page.win.KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true, composed: true }));
  key("Escape");
  key("v");
  await page.settle();
  page.pointer(canvas(), "down", 120, 90);
  page.pointer(canvas(), "move", 140, 110);
  const before = names();
  key("b");
  // (the tool waits for the release)
  expect(names().filter((name) => name === "window:mouseup")).toHaveLength(before.filter((name) => name === "window:mouseup").length + 1);
  overlay.unmount();
  expect(names()).toEqual([]);
});

it("a drag that ends lets go of the pointer, the wheel and the selection, and takes the one click that follows", async () => {
  overlay = mount();
  const before = names();
  const { grip, bar } = { grip: query(".dock .grip"), bar: query(".dock") };
  page.pointer(grip, "down", 10, 10);
  page.pointer(grip, "move", 60, 60);
  expect(bar.classList.contains("dragging")).toBe(true);
  page.pointer(grip, "up", 60, 60);
  expect(bar.classList.contains("dragging")).toBe(false);
  const clicks: string[] = [];
  page.doc.body.addEventListener("click", () => clicks.push("click"));
  page.doc.body.click();
  expect(clicks).toEqual([]);
  page.doc.body.click();
  expect(clicks).toEqual(["click"]);
  await page.settle(80);
  expect(names()).toEqual(before);
  overlay.unmount();
  expect(names()).toEqual([]);
});
