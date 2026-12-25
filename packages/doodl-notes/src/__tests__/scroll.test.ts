/** A note's target as it is looked for on a scrolled page. (What holds an anchor in place needs real layout: see `placement.browser.test.ts`.) */
import { afterEach, expect, it } from "vitest";
import type { Note } from "../notes";
import { resolvable } from "../scroll";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
afterEach(() => page.close());

it("moves a fixed note's box (viewport px) by the page's scroll for resolving, and no other note's", () => {
  page = openPage("");
  page.scrollTo(0, 120);
  const target = { selectors: [], fingerprint: "", box: { x: 10, y: 20, width: 30, height: 40 } };
  const note = (mode: string) => ({ mode, target }) as unknown as Note;
  expect(resolvable(note("fixed")).box).toEqual({ x: 10, y: 140, width: 30, height: 40 });
  expect(resolvable(note("document"))).toBe(target);
  expect(resolvable(note("scroller"))).toBe(target);
  expect(target.box.y).toBe(20); // the note's own box is left as it was
});
