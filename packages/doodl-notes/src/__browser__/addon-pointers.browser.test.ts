/** Others' pointers on the page, and the panel: what an add-on says is data, and the overlay draws it. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonHost, AddonPointer } from "../addons";
import { mount, unmount } from "../overlay";

let page: HTMLElement;
let host: AddonHost;
let root: ShadowRoot;

const start = (): void => {
  const overlay = mount({ addons: [{ name: "far", setup: (given) => void (host = given) }] });
  root = overlay.host.shadowRoot!;
};
beforeEach(() => {
  localStorage.clear();
  page = document.createElement("div");
  page.innerHTML = `<p>Secret words</p><section id="part"><p>One</p><p style="width:200px;height:40px;margin:60px 40px">Two secret</p></section>`;
  document.body.prepend(page);
  start();
});
afterEach(() => {
  unmount();
  page.remove();
  localStorage.clear();
});

const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
const two = () => page.querySelectorAll("p")[2]!.getBoundingClientRect();
const drawn = () => [...root.querySelectorAll<HTMLElement>(".pointer")];
// (The page is the first child of `body`: 0.1 is the section in it, 0.1.1 its second paragraph.)
const one = (more: Partial<AddonPointer> = {}): AddonPointer => ({ id: "a", at: "0.5/0.5/0.1.1", label: "Ann", color: "#c2410c", ...more });

/** The place under a point of the window, as the add-on hears it. */
async function placeAt(x: number, y: number): Promise<string> {
  const heard = vi.fn();
  const stop = host.onPointer(heard);
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: y }));
  document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x, clientY: y }));
  stop();
  expect(heard).toHaveBeenCalledWith(expect.any(String), true);
  return heard.mock.calls[0]![0] as string;
}

describe("a place on the page", () => {
  it("is found again, also after the page moved, and says no word of the page", async () => {
    const box = two();
    const place = await placeAt(box.x + 50, box.y + 10);
    expect(place).toBe("0.25/0.25/0.1.1");
    page.style.paddingTop = "100px";
    const now = two();
    const at = host.findPlace(place)!;
    expect(at.x).toBeCloseTo(now.x + 50, 0);
    expect(at.y).toBeCloseTo(now.y + 10, 0);
  });

  it("does not count what is never seen, and is looked up again when the page changes", async () => {
    const place = await placeAt(two().x + 50, two().y + 10);
    page.prepend(document.createElement("script"), document.createElement("style"));
    expect(host.findPlace(place)!.x).toBeCloseTo(two().x + 50, 0);
    page.querySelector("section")!.remove();
    expect(host.findPlace(place)).toBeUndefined();
  });

  it("a place in a list of thousands costs little, however often it is asked for", () => {
    const list = document.createElement("div");
    list.append(...Array.from({ length: 20_000 }, () => document.createElement("i")));
    list.lastElementChild!.textContent = "last";
    page.append(list);
    host.findPlace("0/0/0.2.19999");
    const began = performance.now();
    for (let i = 0; i < 2000; i++) expect(host.findPlace("0/0/0.2.19999")).toBeDefined();
    // (23 ms each before.)
    expect(performance.now() - began).toBeLessThan(2000);
  });

  it("from elsewhere is never a selector, and one that is none is not found", () => {
    for (const bad of [undefined, null, {}, "", "p", "0.5/0.5/part", "0.5/0.5/part/1", "2/0/0", "0.5/0.5/0.1.99", "0.5/0.5/0..1", "0.5/0.5/p:nth-child(1)", `0/0/${"0.".repeat(500)}0`]) expect(host.findPlace(bad)).toBeUndefined();
    expect(host.findPlace("0/0/")).toBeDefined();
    expect(host.findPlace("0/0/0.1")).toBeDefined();
  });
});

describe("pointers", () => {
  it("are drawn where they point, and the ones left out go", async () => {
    host.showPointers([one(), one({ id: "b", label: "Ben", at: "0/0/0.1.0" })]);
    await frames();
    expect(drawn().map((each) => each.textContent)).toEqual(["Ann", "Ben"]);
    const at = drawn()[0]!.getBoundingClientRect();
    expect(at.x).toBeCloseTo(two().x + 100, 0);
    expect(at.y).toBeCloseTo(two().y + 20, 0);
    // (They take no presses: what is under one is the page.)
    expect(document.elementFromPoint(at.x + 2, at.y + 2)).toBe(page.querySelectorAll("p")[2]);
    host.showPointers([one()]);
    await frames();
    expect(drawn()).toHaveLength(1);
    host.showPointers([]);
    await frames();
    expect(root.querySelector(".over")).toBeNull();
  });

  it("a press is a ring, once", async () => {
    host.showPointers([one()]);
    await frames();
    expect(root.querySelector(".pointer i")).toBeNull();
    host.showPointers([one({ presses: 1 })]);
    await frames();
    host.showPointers([one({ presses: 1 })]);
    await frames();
    expect(root.querySelectorAll(".pointer i")).toHaveLength(1);
  });

  it("are limited, whatever someone sends: their number, their name, their colour", async () => {
    const many = Array.from({ length: 500 }, (_, i) => one({ id: `${i}`, label: "x".repeat(10_000) }));
    host.showPointers([one({ color: "red;background:url(https://example.invalid/)" }), one({ id: "gone", at: "0/0/77" }), ...many]);
    await frames();
    expect(drawn()).toHaveLength(50);
    expect(drawn()[0]!.hidden).toBe(true);
    expect(Math.max(...drawn().map((each) => each.textContent!.length))).toBe(40);
  });

  it("go with the overlay", async () => {
    host.showPointers([one()]);
    unmount();
    await frames();
    expect(drawn()).toHaveLength(0);
  });
});

describe("the panel", () => {
  const content = (): HTMLElement => {
    const made = document.createElement("div");
    made.className = "far-panel";
    made.append(Object.assign(document.createElement("input"), { type: "text" }));
    made.querySelector("input")!.dataset.focus = "";
    return made;
  };
  it("has the focus where the add-on wants it, its styles while it is open, and closes by Escape", async () => {
    const onClose = vi.fn();
    const mine = content();
    host.openPanel({ title: "Far", content: mine, styles: ".far-panel{width:123px}", onClose });
    expect(root.activeElement).toBe(mine.querySelector("input"));
    expect(getComputedStyle(mine).width).toBe("123px");
    const sheets = root.adoptedStyleSheets.length;
    root.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true }));
    await frames();
    expect(onClose).toHaveBeenCalledOnce();
    expect(root.querySelector(".panel")).toBeNull();
    expect(root.adoptedStyleSheets).toHaveLength(sheets - 1);
  });
});
