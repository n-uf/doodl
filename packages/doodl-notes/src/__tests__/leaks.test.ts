/** What `__e2e__/leaks.ts` counts: a listener is gone when it was removed, or when its signal was aborted, and else it is a leak. */
import { createRequire } from "node:module";
import { afterEach, beforeEach, expect, it } from "vitest";
import { INSTALL_LEAK_COUNTERS } from "../__e2e__/leaks";

const { JSDOM } = createRequire(new URL("../../../doodl/package.json", import.meta.url))("jsdom") as {
  JSDOM: new (html: string, options: object) => { window: Window & typeof globalThis };
};

let win: Window & typeof globalThis;
beforeEach(() => {
  win = new JSDOM("", { runScripts: "outside-only", pretendToBeVisual: true }).window;
  // (jsdom lays nothing out, and has none.)
  Object.assign(win, { ResizeObserver: class {} });
  // As Playwright does it: its source, run in the page.
  win.eval(`(${INSTALL_LEAK_COUNTERS})()`);
});
afterEach(() => win.close());

const listeners = (): string[] => win.__leaks!().listeners.map((key) => key.replace(/:\d+:/, ":"));

it("counts a listener until it is removed", () => {
  const hear = (): void => undefined;
  win.addEventListener("resize", hear);
  win.document.addEventListener("scroll", hear, true);
  expect(listeners()).toEqual(["document:scroll:true", "window:resize:false"]);
  win.removeEventListener("resize", hear);
  // (Not this one: it is another listener without `capture`.)
  win.document.removeEventListener("scroll", hear);
  expect(listeners()).toEqual(["document:scroll:true"]);
});

it("counts a listener with a signal until that is aborted, and not at all after", () => {
  const [one, other] = [new win.AbortController(), new win.AbortController()];
  win.addEventListener("resize", () => undefined, { signal: one.signal });
  win.addEventListener("keydown", () => undefined, { signal: other.signal });
  expect(listeners()).toEqual(["window:keydown:false", "window:resize:false"]);
  one.abort();
  expect(listeners()).toEqual(["window:keydown:false"]);
  win.addEventListener("resize", () => undefined, { signal: one.signal });
  expect(listeners()).toEqual(["window:keydown:false"]);
});
