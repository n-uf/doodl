/** The others' pointers on a real page, over the real overlay: a place is found again, and what is drawn stays in bounds. */

import { mount, unmount } from "@n-uf/doodl-notes";
import type { AddonHost, NotesOverlay } from "@n-uf/doodl-notes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { live } from "../index";
import { openPointers } from "../pointers";
import type { Pointer, Pointers } from "../pointers";
import { PEOPLE_COLORS } from "../people";

let page: HTMLElement;
let host: AddonHost;
let overlay: NotesOverlay;
let root: ShadowRoot;
let pointers: Pointers;
const heard = vi.fn<(at: string | undefined, pressed: boolean) => void>();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  page = document.createElement("div");
  page.innerHTML = `<p>Secret words</p><section id="part"><p>One</p><p style="width:200px;height:40px;margin:60px 40px">Two secret</p></section>`;
  document.body.prepend(page);
  overlay = mount({ addons: [{ name: "far", setup: (given) => void (host = given) }] });
  root = overlay.host.shadowRoot!;
  pointers = openPointers(host, heard);
});
afterEach(() => {
  pointers.close();
  unmount();
  page.remove();
  heard.mockReset();
});

const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
const two = () => page.querySelectorAll("p")[2]!.getBoundingClientRect();
const drawn = () => [...root.querySelectorAll<HTMLElement>(".live-pointer")];
// (The page is the first child of `body`: 0.1 is the section in it, 0.1.1 its second paragraph.)
const one = (more: Partial<Pointer> = {}): Pointer => ({ id: "a", at: "0.5/0.5/0.1.1", label: "Ann", color: "#c2410c", presses: 0, ...more });
const point = (type: string, x: number, y: number) => document.body.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y }));

/** The place under a point of the window, as the others hear it. */
function placeAt(x: number, y: number): string {
  heard.mockClear();
  point("pointerdown", x, y);
  point("pointerup", x, y);
  expect(heard).toHaveBeenCalledWith(expect.any(String), true);
  return heard.mock.calls[0]![0]!;
}

describe("a place on the page", () => {
  it("is found again, also after the page moved, and says no word of the page", () => {
    const box = two();
    const place = placeAt(box.x + 50, box.y + 10);
    expect(place).toBe("0.25/0.25/0.1.1");
    page.style.paddingTop = "100px";
    const now = two();
    const at = pointers.find(place)!;
    expect(at.x).toBeCloseTo(now.x + 50, 0);
    expect(at.y).toBeCloseTo(now.y + 10, 0);
  });

  it("does not count what is never seen, nor the overlay, and is looked up again when the page changes", () => {
    const place = placeAt(two().x + 50, two().y + 10);
    page.prepend(document.createElement("script"), document.createElement("style"));
    // (One window can have the overlay before the page, and the other after it.)
    document.body.prepend(overlay.host);
    expect(pointers.find(place)!.x).toBeCloseTo(two().x + 50, 0);
    expect(placeAt(two().x + 50, two().y + 10)).toBe(place);
    page.querySelector("section")!.remove();
    expect(pointers.find(place)).toBeUndefined();
  });

  it("is of the page also where a bar of the overlay is over it", () => {
    const { x, y, width, height } = root.querySelector(".dock")!.getBoundingClientRect();
    expect(document.elementFromPoint(x + width / 2, y + height / 2)).toBe(overlay.host);
    expect(placeAt(x + width / 2, y + height / 2)).toMatch(/^[\d.]+\/[\d.]+\/[\d.]*$/);
  });

  it("in a list of thousands costs little, however often it is asked for", () => {
    const list = document.createElement("div");
    list.append(...Array.from({ length: 20_000 }, () => document.createElement("i")));
    list.lastElementChild!.textContent = "last";
    page.append(list);
    pointers.find("0/0/0.2.19999");
    const began = performance.now();
    for (let i = 0; i < 2000; i++) expect(pointers.find("0/0/0.2.19999")).toBeDefined();
    // (23 ms each before.)
    expect(performance.now() - began).toBeLessThan(2000);
  });

  it("from elsewhere is never a selector, and one that is none is not found", () => {
    for (const bad of [undefined, null, {}, "", "p", "0.5/0.5/part", "0.5/0.5/part/1", "2/0/0", "0.5/0.5/0.1.99", "0.5/0.5/0..1", "0.5/0.5/p:nth-child(1)", `0/0/${"0.".repeat(500)}0`]) expect(pointers.find(bad)).toBeUndefined();
    expect(pointers.find("0/0/")).toBeDefined();
    expect(pointers.find("0/0/0.1")).toBeDefined();
  });
});

describe("the person's own pointer", () => {
  it("is told a few times a second at most, and not after it is closed", async () => {
    for (let i = 0; i < 40; i++) point("pointermove", two().x + i, two().y + 10);
    expect(heard).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce());
    expect(heard).toHaveBeenCalledWith("0.195/0.25/0.1.1", false);
    document.documentElement.dispatchEvent(new PointerEvent("pointerleave"));
    expect(heard).toHaveBeenLastCalledWith(undefined, false);
    point("pointermove", two().x, two().y + 10);
    pointers.close();
    heard.mockClear();
    point("pointerdown", two().x, two().y + 10);
    await new Promise((done) => setTimeout(done, 120));
    expect(heard).not.toHaveBeenCalled();
  });
});

describe("pointers", () => {
  it("are drawn where they point, also when the page scrolls, and the ones left out go", async () => {
    page.style.height = "3000px";
    pointers.show([one(), one({ id: "b", label: "Ben", at: "0/0/0.1.0" })]);
    await frames();
    expect(drawn().map((each) => each.textContent)).toEqual(["Ann", "Ben"]);
    const at = drawn()[0]!.getBoundingClientRect();
    expect(at.x).toBeCloseTo(two().x + 100, 0);
    expect(at.y).toBeCloseTo(two().y + 20, 0);
    expect(getComputedStyle(drawn()[0]!.querySelector("svg")!).fill).toBe("rgb(194, 65, 12)");
    // (They take no presses: what is under one is the page.)
    expect(document.elementFromPoint(at.x + 2, at.y + 2)).toBe(page.querySelectorAll("p")[2]);
    scrollTo(0, 50);
    await frames();
    expect(drawn()[0]!.getBoundingClientRect().y).toBeCloseTo(at.y - 50, 0);
    scrollTo(0, 0);
    pointers.show([one()]);
    await frames();
    expect(drawn()).toHaveLength(1);
    pointers.show([]);
    await frames();
    expect(drawn()).toHaveLength(0);
  });

  it("a press is a ring, once", async () => {
    pointers.show([one()]);
    await frames();
    expect(root.querySelector(".live-pointer i")).toBeNull();
    pointers.show([one({ presses: 1 })]);
    await frames();
    pointers.show([one({ presses: 1 })]);
    await frames();
    expect(root.querySelectorAll(".live-pointer i")).toHaveLength(1);
  });

  it("are limited, whatever someone sends: their number, their name, their place", async () => {
    const many = Array.from({ length: 500 }, (_, i) => one({ id: `${i}`, label: "x".repeat(10_000) }));
    pointers.show([one({ id: "gone", at: "0/0/77" }), ...many]);
    await frames();
    expect(drawn()).toHaveLength(50);
    expect(drawn()[0]!.hidden).toBe(true);
    expect(Math.max(...drawn().map((each) => each.textContent!.length))).toBe(40);
    // (The colours are the add-on's own list.)
    expect(PEOPLE_COLORS.every((color) => /^#[0-9a-f]{6}$/i.test(color))).toBe(true);
  });

  it("go when they are closed, with their styles, also before they were drawn", async () => {
    const sheets = root.adoptedStyleSheets.length;
    pointers.show([one()]);
    pointers.close();
    await frames();
    expect(drawn()).toHaveLength(0);
    expect(root.querySelector(".over")).toBeNull();
    expect(root.adoptedStyleSheets).toHaveLength(sheets - 1);
    expect(() => pointers.close()).not.toThrow();
  });

  it("go with the overlay", async () => {
    pointers.show([one()]);
    await frames();
    const [arrow] = drawn();
    unmount();
    await frames();
    expect(arrow!.isConnected).toBe(false);
  });
});

it("a session has its layer on the real overlay from its start to its end", async () => {
  pointers.close();
  overlay.use(live({ connect: () => ({ self: async () => "me", send: () => undefined, leave: () => undefined }) }));
  expect(root.querySelector(".over")).toBeNull();
  const press = (text: string): void => [...root.querySelectorAll("button")].find((button) => button.textContent === text)!.click();
  press("Live");
  press("Start and copy link");
  await vi.waitFor(() => expect(root.querySelector(".over")).not.toBeNull());
  press("Leave");
  await vi.waitFor(() => expect(root.querySelector(".over")).toBeNull());
});
