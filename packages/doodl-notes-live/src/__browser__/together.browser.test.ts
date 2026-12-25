/** Another person's gesture, typing and view on a real page, over the real overlay. The other person is this test: it says what their browser would. */

import { mount, unmount } from "@n-uf/doodl-notes";
import type { NotesOverlay } from "@n-uf/doodl-notes";
import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { live } from "../index";
import type { RoomEvents } from "../room";

let page: HTMLElement;
let overlay: NotesOverlay;
let root: ShadowRoot;
let events: RoomEvents;
let heard: Record<string, unknown>[];

const press = (text: string): void => [...root.querySelectorAll("button")].find((button) => button.textContent === text)!.click();
const say = (data: object): void => events.message(JSON.parse(JSON.stringify({ v: 1, ...data })), "mira");
const person = (): HTMLElement => root.querySelector<HTMLElement>("button.live-person")!;
const middleOf = (selector: string): number => {
  const { top, height } = document.querySelector(selector)!.getBoundingClientRect();
  return top + height / 2;
};
const gesture = (selector: string, more: object = {}): object => ({
  gesture: { kind: "draw", tool: "rect", noteIds: [], anchor: { selector, width: 600, height: 200 }, shapes: [{ id: "r", type: "rect", style: { stroke: "#e5484d", strokeWidth: 3 }, x: 20, y: 20, width: 200, height: 90 }], cursor: { x: 220, y: 110 }, ...more },
});

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  page = document.createElement("main");
  page.style.cssText = "width:600px;margin:0 auto;font:16px/1.5 system-ui";
  page.innerHTML = `<section id="top" style="height:200px"><h2>Balloons over the bay</h2><p>Forty of them went up at dawn.</p></section>
    <details id="more" style="margin:20px 0"><summary>Prices</summary><p id="price">A flight is 180 dollars.</p></details>
    <div style="height:2000px"></div><section id="far" style="height:200px"><h2>The way there</h2></section><div style="height:2000px"></div>`;
  document.body.prepend(page);
  heard = [];
  const connect = (_key: unknown, given: RoomEvents) => {
    events = given;
    return { self: async () => "me", send: (data: unknown) => void heard.push(data as Record<string, unknown>), leave: () => undefined };
  };
  overlay = mount({ addons: [live({ connect })] });
  root = overlay.host.shadowRoot!;
  press("Live");
  press("Start and copy link");
  await vi.waitFor(() => expect(root.querySelector(".live-people")).not.toBeNull());
  events.joined("mira");
  say({ me: { id: "m", name: "Mira", color: 1, since: 5, away: false }, entries: [], view: { width: 390, height: 800, scrollY: 0, centre: { selector: "#far", y: 0.5 }, disclosures: [{ selector: "#more", open: true }] } });
  await vi.waitFor(() => expect(person()).not.toBeNull());
});
afterEach(() => {
  unmount();
  page.remove();
  window.scrollTo(0, 0);
});

it("someone's mark grows on the page with their tool for a pointer, in place of their arrow", async () => {
  say({ at: "0.5/0.5/0.0" });
  const arrow = (): Element | null => root.querySelector(".live-pointer");
  await vi.waitFor(() => expect(arrow()).not.toBeNull());
  say(gesture("#top"));
  await vi.waitFor(() => expect(arrow()).toBeNull());
  expect(root.querySelector(".peer .pointer")!.textContent).toBe("Mira");
  expect(root.querySelector(".peer .pointer span")).not.toBeNull();
  expect(root.querySelector(".live-cue")).toBeNull();
  say({ gesture: null });
  await vi.waitFor(() => expect([root.querySelector(".peer"), arrow()]).toEqual([null, expect.any(Element)]));
});

it("a mark in a section that is closed here is a line at the top of the window, inside it on a narrow one too", async () => {
  say(gesture("#price", { words: "A flight is 180 dollars." }));
  const cue = (): HTMLElement | null => root.querySelector(".live-cue");
  await vi.waitFor(() => expect(cue()?.textContent).toContain("Mira is drawing on a part of the page that is not shown here: “A flight is 180 dollars.”"));
  expect(root.querySelector(".peer")).toBeNull();
  const box = cue()!.getBoundingClientRect();
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(window.innerWidth);
  expect(person().textContent).toContain("Different view");
  say({ gesture: null });
  await vi.waitFor(() => expect(cue()).toBeNull());
});

it("following goes to their place with their sections open, and any key ends it", async () => {
  person().click();
  await vi.waitFor(() => expect(root.querySelector(".live-follow")).not.toBeNull());
  expect(root.querySelector("[role=dialog]")!.getAttribute("aria-label")).toBe("Following Mira");
  expect(document.querySelector<HTMLDetailsElement>("#more")!.open).toBe(true);
  await vi.waitFor(() => expect(Math.abs(middleOf("#far") - window.innerHeight / 2)).toBeLessThan(3), 3000);
  await vi.waitFor(() => expect(root.querySelector(".live-follow p")!.textContent).toContain("Mira's window is 390 px wide"));
  // (What the card says does not move its button.)
  const stop = root.querySelector<HTMLElement>(".live-follow button")!;
  const before = stop.getBoundingClientRect();
  say({ view: { width: window.innerWidth, height: 800, scrollY: 0, centre: { selector: "#far", y: 0.5 } } });
  await vi.waitFor(() => expect(root.querySelector(".live-follow p")!.textContent).toContain("You see the same part"));
  expect(stop.getBoundingClientRect()).toEqual(before);
  await userEvent.keyboard("{ArrowDown}");
  await vi.waitFor(() => expect(root.querySelector(".live-follow")).toBeNull());
  say({ view: { width: 390, height: 800, scrollY: 0, centre: { selector: "#top", y: 0.5 } } });
  await new Promise((done) => setTimeout(done, 300));
  expect(Math.abs(middleOf("#far") - window.innerHeight / 2)).toBeLessThan(60);
});

it("Stop on the card ends it with a real press", async () => {
  person().click();
  await vi.waitFor(() => expect(root.querySelector(".live-follow button")).not.toBeNull());
  await userEvent.click(root.querySelector(".live-follow button")!);
  await vi.waitFor(() => expect(root.querySelector(".live-follow")).toBeNull());
});

it("this person's view goes out when they open a section, and the page is not gone through all the time", async () => {
  heard.length = 0;
  document.querySelector<HTMLDetailsElement>("#more")!.open = true;
  await vi.waitFor(() => expect(heard.filter(({ view }) => view)).toHaveLength(1));
  expect(heard.find(({ view }) => view)!.view).toMatchObject({ width: expect.any(Number) as number, disclosures: [{ selector: "#more", open: true }] });
  await new Promise((done) => setTimeout(done, 600));
  expect(heard.filter(({ view }) => view)).toHaveLength(1);
});

it("a stroke of this person goes out as it grows, a few times a second, and its end after the note", async () => {
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  [...root.querySelectorAll("button")].find(({ textContent, title }) => /add note/i.test(textContent + title))!.click();
  await wait(100);
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "p", bubbles: true, composed: true }));
  await wait(100);
  const canvas = [...root.querySelectorAll("canvas")].at(-1)!;
  const fire = (type: string, at: number) =>
    canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, clientX: 260 + at * 3, clientY: 60 + at, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 1, isPrimary: true, pointerType: "mouse" }));
  heard.length = 0;
  const start = performance.now();
  fire("pointerdown", 0);
  for (let at = 1; at <= 60; at++) {
    fire("pointermove", at);
    await wait(5);
  }
  const lasted = performance.now() - start;
  fire("pointerup", 60);
  await vi.waitFor(() => expect(heard.some(({ gesture }) => gesture === null)).toBe(true));
  const told = heard.filter(({ gesture }) => gesture);
  expect(told.length).toBeGreaterThan(2);
  expect(told.length).toBeLessThanOrEqual(lasted / 60 + 2);
  expect(told.at(-1)!.gesture).toMatchObject({ kind: "draw", tool: "freehand", shapes: [{ type: "freehand" }] });
  const at = (key: string, value?: null) => heard.findIndex((message) => key in message && (value === undefined || message[key] === value));
  expect(at("entries")).toBeGreaterThan(-1);
  expect(at("entries")).toBeLessThan(at("gesture", null));
});
