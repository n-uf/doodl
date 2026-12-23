// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("the install command", () => {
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
