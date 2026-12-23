// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEASER } from "./geometry";
import { createTeaser } from "./teaser";
import type { TeaserWords } from "./stage";

const words: TeaserWords = {
  title: ["One line.", "And two."],
  text: ["It is ", { bold: "this" }, ", and that."],
  get: "Get it",
  install: { command: "npm i it", copy: "Copy the command", copied: "Copied" },
};
const told: string[] = [];
const written: string[] = [];
let allowed = true;
const teaser = (w: TeaserWords = words) => createTeaser(document, w, "https://example.com/it", (text) => told.push(text));
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  told.length = written.length = 0;
  allowed = true;
  const writeText = (text: string) => (allowed ? Promise.resolve(void written.push(text)) : Promise.reject(new Error("not allowed")));
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => vi.useRealTimers());

describe("the teaser", () => {
  it("has the site's words: the headline's lines, the bold part, the link", () => {
    const { root } = teaser();
    const title = root.querySelector("h2.pp-title")!;
    expect([...title.children].map((s) => s.textContent)).toEqual(["One line.", "And two."]);
    // read out as words, not run together
    expect(title.textContent).toBe("One line. And two.");
    expect(root.querySelector(".pp-quiet p")!.textContent).toBe("It is this, and that.");
    expect(root.querySelector(".pp-quiet b")!.textContent).toBe("this");
    const get = root.querySelector<HTMLAnchorElement>(".pp-get")!;
    expect([get.textContent, get.href, get.rel]).toEqual(["Get it", "https://example.com/it", "noopener"]);
  });

  it("takes a headline of one line, and no command", () => {
    const { root, parts } = teaser({ title: "One line.", text: ["Text."], get: "Get it" });
    expect(root.querySelector(".pp-install")).toBeNull();
    expect(parts()).toMatchObject({ lines: 1, install: false, least: 0 });
  });

  it("folds away what the layout leaves out, and keeps the headline and the button", () => {
    const { root, place } = teaser();
    const at = { x: 1, y: 2, w: 300.6, h: 200, headline: 30 };
    place({ ...at, shown: { text: true, install: false } });
    const off = () => [...root.querySelectorAll(".pp-fold")].map((f) => f.hasAttribute("data-off"));
    expect(off()).toEqual([false, true]);
    expect(root.style.width).toBe("300px");
    place({ ...at, shown: { text: true, install: true } });
    expect(off()).toEqual([false, false]);
  });
});

describe("what folds away", () => {
  const at = { x: 0, y: 0, w: 300, h: 200, headline: 30 };
  it("can't be used from that moment on, and hands its focus to the button that stays", () => {
    const { root, place } = teaser();
    document.body.append(root);
    const button = root.querySelector<HTMLButtonElement>(".pp-install")!;
    const inert = () => [...root.querySelectorAll(".pp-fold")].map((f) => f.hasAttribute("inert"));
    button.focus();
    place({ ...at, shown: { text: true, install: true } });
    expect(document.activeElement).toBe(button);
    place({ ...at, shown: { text: false, install: false } });
    expect(inert()).toEqual([true, true]);
    expect(document.activeElement).toBe(root.querySelector(".pp-get"));
    place({ ...at, shown: { text: true, install: true } });
    expect(inert()).toEqual([false, false]);
    root.remove();
  });
  it("leaves a focus elsewhere where it is", () => {
    const { root, place } = teaser();
    document.body.append(root);
    place({ ...at, shown: { text: false, install: false } });
    expect(document.activeElement).toBe(document.body);
    root.remove();
  });
});

describe("the measures", () => {
  afterEach(() => vi.restoreAllMocks());
  it("are taken at sizes the headline may have, and hold at each", () => {
    // a font that is wider, for its size, the smaller it is
    const width = (size: number) => size * (8 - size / 100);
    const seen: number[] = [];
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      const size = parseFloat(this.style.fontSize);
      if (!size) return this.className === "pp-done" ? 120 : 90;
      seen.push(size);
      return Math.round(width(size));
    });
    const { ratio, least } = teaser().parts();
    expect(Math.min(...seen)).toBe(TEASER.fewest);
    expect(Math.max(...seen)).toBe(TEASER.most);
    for (let size = TEASER.fewest; size <= TEASER.most; size++) expect(ratio * size).toBeGreaterThanOrEqual(width(size));
    // the button is as wide as the wider of its two faces needs
    expect(least).toBeGreaterThan(120);
  });
  it.each([["empty words", ""], ["no lines", [] as string[]], ["an empty line", [""]]])("do without a headline: %s", (_name, title) => {
    const { root, parts } = teaser({ ...words, title });
    expect(parts()).toMatchObject({ ratio: 0, lines: 0 });
    expect(root.querySelector("h2")).toBeNull();
  });
});

describe("the install command", () => {
  it("says nothing more once the teaser is put away", async () => {
    const { root, reset } = teaser();
    const button = root.querySelector<HTMLButtonElement>(".pp-install")!;
    button.click();
    await settle();
    expect(button.hasAttribute("data-copied")).toBe(true);
    reset();
    expect(button.hasAttribute("data-copied")).toBe(false);
    // a copy that ends after that, one way or the other
    for (const may of [true, false]) {
      allowed = may;
      button.click();
      reset();
      await settle();
      expect(button.hasAttribute("data-copied")).toBe(false);
    }
    expect(told).toEqual(["Copied"]);
    // and the old timer does not cut the next one short
    allowed = true;
    button.click();
    await vi.advanceTimersByTimeAsync(1300);
    expect(button.hasAttribute("data-copied")).toBe(true);
  });

  it("is copied by a click, which the button says for a moment and a screen reader is told once", async () => {
    const button = teaser().root.querySelector<HTMLButtonElement>(".pp-install")!;
    expect(button.getAttribute("aria-label")).toBe("Copy the command");
    expect(button.querySelector(".pp-done")!.textContent).toBe("Copied");
    button.click();
    await settle();
    expect(written).toEqual(["npm i it"]);
    expect(button.hasAttribute("data-copied")).toBe(true);
    // again while it says so: copied again, said longer, told no second time
    await vi.advanceTimersByTimeAsync(1000);
    button.click();
    await vi.advanceTimersByTimeAsync(1000);
    expect(button.hasAttribute("data-copied")).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(button.hasAttribute("data-copied")).toBe(false);
    expect(told).toEqual(["Copied"]);
    button.click();
    await settle();
    expect(told).toEqual(["Copied", "Copied"]);
  });

  it("does not say so when nothing was copied", async () => {
    allowed = false;
    const button = teaser().root.querySelector<HTMLButtonElement>(".pp-install")!;
    button.click();
    await settle();
    expect(button.hasAttribute("data-copied")).toBe(false);
    expect(told).toEqual([]);
    expect(document.querySelector("textarea")).toBeNull();
  });
});
