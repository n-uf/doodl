/**
 * The core's `extractTextInShape` over a scrolled page (stage 0 report, check 2).
 *
 * The offset the core wants is the canvas's top-left in the text layer:
 * `{ x: canvasRect.left - layerRect.left, y: canvasRect.top - layerRect.top }`.
 * (Version 1 wanted the opposite.) The other sign returns an empty string
 * without an error. A `position: fixed` canvas at (0, 0) sits over the page, as
 * the overlay's does, so canvas coordinates are viewport coordinates.
 *
 * Three scroll positions x two viewports (1440 and 390 wide), and the whole file
 * runs at a device pixel ratio of 1 and of 2 (see vitest.browser.config.ts):
 * every combination must give the same, non-empty, words over the anchor.
 */

import { createRect } from "@n-uf/doodl/shapes";
import { createTextLayerIndex, extractTextInShape } from "@n-uf/doodl/text-layer";
import { afterEach, describe, expect, inject, it } from "vitest";
import { schema } from "../marks";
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
      const shape = createRect({ x: c.left - 6, y: c.top - 6, width: c.width + 12, height: c.height + 12, style: {} });

      // The anchor is the card; the canvas's top-left, from the card's, is the offset.
      const layer = cta.closest(".plan") as HTMLElement;
      const layerRect = layer.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      const offset = { x: canvasRect.left - layerRect.left, y: canvasRect.top - layerRect.top };

      const read = (at: { x: number; y: number }) => extractTextInShape(createTextLayerIndex(layer, { offset: at }), shape, schema);
      expect(read(offset)).toBe(WORDS);

      // The other way round (the layer's place on the canvas) is the wrong one.
      expect(read({ x: -offset.x, y: -offset.y })).not.toBe(WORDS);
    });
  });
}

describe("the device pixel ratio", () => {
  it("is the one this instance asked for: 1 in dpr1, 2 in dpr2", () => {
    expect(window.devicePixelRatio).toBe(inject("devicePixelRatio"));
  });
});
