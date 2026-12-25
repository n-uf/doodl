/**
 * `wordsUnder` over a scrolled page (stage 0 report, check 2).
 *
 * A mark is in the px of the canvas, and the text is where the browser has it in
 * the window: the canvas's top-left brings the two together. A `position: fixed`
 * canvas at (0, 0) sits over the page, as the overlay's does, so canvas
 * coordinates are viewport coordinates.
 *
 * Three scroll positions x two viewports (1440 and 390 wide), and the whole file
 * runs at a device pixel ratio of 1 and of 2 (see vitest.browser.config.ts):
 * every combination must give the same, non-empty, words over the anchor.
 */

import { createRect } from "@n-uf/doodl/shapes";
import { afterEach, describe, expect, inject, it } from "vitest";
import { wordsUnder } from "../words";
import { boxOf, loadPage, type LoadedPage } from "./harness";
import baseHtml from "./fixtures/fixture.html?raw";

declare module "vitest" {
  export interface ProvidedContext {
    devicePixelRatio: number;
  }
}

let page: LoadedPage | undefined;
afterEach(() => {
  page?.cleanup();
  page = undefined;
});

const WORDS = "Start free trial";

/** Where the button sits in the viewport after the scroll: near the top, in the middle, near the bottom. */
const BUTTON_AT = [0.15, 0.45, 0.75];

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  describe(`${width} px wide`, () => {
    it.each(BUTTON_AT)(`gives the same words with the button at %s of the viewport height`, async (at) => {
      page = await loadPage(baseHtml, width, height);
      const { doc, win } = page;

      // The overlay's canvas: fixed, over the viewport, at (0, 0).
      const canvas = doc.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.style.cssText = "position:fixed;left:0;top:0;pointer-events:none";
      doc.body.appendChild(canvas);

      const cta = page.get('[data-testid="pricing-cta"]');
      await page.scrollTo(Math.max(0, boxOf(cta).y - height * at));
      expect(win.scrollY).toBeGreaterThan(0);

      // A rectangle drawn around the button, in canvas coordinates.
      const c = cta.getBoundingClientRect();
      const box = { x: c.left - 6, y: c.top - 6, width: c.width + 12, height: c.height + 12 };

      // The anchor is the card.
      const card = cta.closest(".plan")!;
      const read = (mark: typeof box) => wordsUnder(doc, card, [createRect({ ...mark, style: {} })], canvas);
      expect(read(box)).toBe(WORDS);

      // The same mark in document px is somewhere else.
      expect(read({ ...box, y: box.y + win.scrollY })).not.toBe(WORDS);
    });
  });
}

describe("the device pixel ratio", () => {
  it("is the one this instance asked for: 1 in dpr1, 2 in dpr2", () => {
    expect(window.devicePixelRatio).toBe(inject("devicePixelRatio"));
  });
});
