import type { TextMeasurer } from "../contracts";

/** More widths than a page of text needs: then they are forgotten, so that typing does not fill the memory. */
const MAX_WIDTHS = 5000;

/** Measures with the browser's fonts, on a canvas of its own, so that it changes nothing on the one that is painted. */
export function createMeasurer(page: Document, fallback: CanvasRenderingContext2D): TextMeasurer & { clear(): void } {
  const widths = new Map<string, number>();
  let ctx: CanvasRenderingContext2D | null = null;
  return {
    measureWidth(text, font) {
      const key = `${font}\n${text}`;
      let width = widths.get(key);
      if (width === undefined) {
        ctx ??= page.createElement("canvas").getContext("2d") ?? fallback;
        ctx.font = font;
        ({ width } = ctx.measureText(text));
        if (widths.size >= MAX_WIDTHS) widths.clear();
        widths.set(key, width);
      }
      return width;
    },
    clear: () => widths.clear(),
  };
}
