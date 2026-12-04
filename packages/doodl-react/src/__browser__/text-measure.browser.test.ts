/**
 * Text placed with the core's text tool is hit-tested and outlined at its real
 * width, measured on the canvas in real Chromium. Before, hit tests used 0.6 em
 * per character, right only for monospace: a click at the visible end of serif
 * text missed, and a click past narrow cursive text selected it.
 */

import {
  Doodl,
  getShapeBounds,
  registerBuiltinShapes,
  type DrawShape,
} from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

registerBuiltinShapes();

const W = 600;
const H = 200;
const FONT_SIZE = 20;
const TEXT = "twenty characters!!!";
const SELECTION_BLUE = (r: number, g: number, b: number): boolean =>
  b > 180 && r < 130 && g > 90 && g < 180;

let canvas: HTMLCanvasElement;
let doodl: Doodl;
let realPrompt: typeof window.prompt;

beforeEach(() => {
  canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.style.cssText = `position:absolute;left:20px;top:20px;width:${W}px;height:${H}px`;
  document.body.appendChild(canvas);
  realPrompt = window.prompt;
});

afterEach(() => {
  doodl?.destroy();
  canvas.remove();
  window.prompt = realPrompt;
});

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
};

function click(x: number, y: number): void {
  const r = canvas.getBoundingClientRect();
  const init = { clientX: r.left + x, clientY: r.top + y, bubbles: true };
  canvas.dispatchEvent(new MouseEvent("mousedown", init));
  window.dispatchEvent(new MouseEvent("mouseup", init));
}

/** Place text at (30, 60) with the text tool, then go back to select */
function placeText(): DrawShape & { x: number; y: number } {
  window.prompt = () => TEXT;
  doodl.setTool("text");
  click(30, 60);
  doodl.setTool("select");
  doodl.select([]);
  const shape = doodl.getShapes().at(-1);
  if (!shape || shape.type !== "text") throw new Error("no text was placed");
  return shape as DrawShape & { x: number; y: number };
}

for (const family of ["serif", "monospace", "cursive"]) {
  describe(`${family} text`, () => {
    it("hit area, click tolerance and selection outline follow the real width", async () => {
      doodl = new Doodl(canvas, {
        initialTextStyle: {
          fontFamily: family,
          fontSize: FONT_SIZE,
          // Not the selection blue, so the outline is the only blue on the canvas
          color: "#000000",
        },
      });
      const shape = placeText();
      const ctx = canvas.getContext("2d")!;
      ctx.font = `${FONT_SIZE}px ${family}`;
      const measured = ctx.measureText(TEXT).width;

      // The hit width is the measured width, within 5 %
      const bounds = getShapeBounds(shape, ctx);
      expect(Math.abs(bounds.width - measured) / measured).toBeLessThan(0.05);
      expect(bounds.height).toBeCloseTo(FONT_SIZE * 1.2);

      // 10 px past the visible end misses; 4 px inside selects
      const midY = shape.y + bounds.height / 2;
      click(shape.x + measured + 10, midY);
      expect(doodl.getSelectedIds()).toEqual([]);
      click(shape.x + measured - 4, midY);
      expect(doodl.getSelectedIds()).toEqual([shape.id]);

      // The selection outline hugs the text: its top edge spans the measured
      // width plus the corner handles (8 px, centred on the corners)
      await nextFrames();
      const scale = canvas.width / W;
      const row = Math.floor(shape.y * scale);
      const pixels = ctx.getImageData(0, row, canvas.width, 2).data;
      let minX = Infinity;
      let maxX = -Infinity;
      for (let line = 0; line < 2; line++) {
        for (let px = 0; px < canvas.width; px++) {
          const i = (line * canvas.width + px) * 4;
          if (pixels[i + 3]! > 100 && SELECTION_BLUE(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)) {
            minX = Math.min(minX, px / scale);
            maxX = Math.max(maxX, px / scale);
          }
        }
      }
      expect(Number.isFinite(minX)).toBe(true);
      expect(minX).toBeGreaterThan(shape.x - 6);
      expect(minX).toBeLessThan(shape.x - 2);
      expect(maxX).toBeGreaterThan(shape.x + measured + 2);
      expect(maxX).toBeLessThan(shape.x + measured + 6);
    });
  });
}
