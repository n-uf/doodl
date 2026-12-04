/**
 * The words under a note's marks, read with the core's `extractShapeText`.
 *
 * The core reads every text node under the text layer, including the text of a
 * `contenteditable` region and anything a person typed there. A note must
 * never carry that, so the layer is refused when it holds user input.
 */

import { extractShapeText } from "@n-uf/doodl";
import type { DrawShape } from "@n-uf/doodl";
import { isEditableRegion, isFormControl } from "./text-flow";

/** What a person types into: form controls and editable regions. */
const USER_INPUT = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** True when the element is, is inside, or contains something a person types into. */
export function holdsUserInput(element: Element): boolean {
  return isFormControl(element) || isEditableRegion(element) || element.querySelector(USER_INPUT) !== null;
}

/**
 * The words under the marks. The text layer is the anchor element (or its
 * nearest non-inline ancestor), never the whole page, and never a layer that
 * holds user input: then nothing is read and the result is `undefined`.
 *
 * The offset is the text layer's top-left in canvas coordinates:
 * `layerRect - canvasRect`, read now. (The other sign returns nothing, silently.)
 */
export function wordsUnder(
  doc: Document,
  anchor: Element,
  shapes: readonly DrawShape[],
  canvas: HTMLCanvasElement,
): string | undefined {
  const win = doc.defaultView as Window & typeof globalThis;
  let found: Element | null = anchor;
  while (found && found !== doc.documentElement) {
    const display = win.getComputedStyle(found).display;
    if (display !== "inline" && display !== "contents") break;
    found = found.parentElement;
  }
  if (!(found instanceof win.HTMLElement) || found === doc.body) return undefined;
  const layer: HTMLElement = found;
  if (holdsUserInput(layer)) return undefined;
  const layerRect = layer.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  const offset = { x: layerRect.left - canvasRect.left, y: layerRect.top - canvasRect.top };
  const parts: string[] = [];
  for (const shape of shapes) {
    const words = extractShapeText(shape, { textLayer: layer, scale: 1, offset }).content.trim();
    if (words && !parts.includes(words)) parts.push(words);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}
